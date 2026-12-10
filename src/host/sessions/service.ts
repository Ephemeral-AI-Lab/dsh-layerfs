/**
 * Project-owned sessions use a private LayerFS execution context and a selected
 * local folder as scratch. Normal sessions retain stock DSH behavior.
 *
 * Explicit bindings, pending choices, and durable persistence ownership select
 * the project.
 * Host-machine and remote projects both use scratch as the local working directory.
 * Subagents share their parent's project execution context and scratch folder.
 * Conversation forks start project files from the matching saved checkpoint.
 *
 * A project session is its Branch: dsh creates no Sandbox or Workspace for it
 * (agents mount their own where they choose). A turn's checkpoint records the
 * session Branch's head when it moved. Saved-version annotations retain exact
 * tool/host provenance alongside the original native DSH conversation.
 */
import { Service, type Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-workspace'
import type {} from '@deepseek-ai/dsh-working-directory'
import type {} from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-agent'
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { CliError, pages, READ_TIMEOUT_MS, sandboxWorkspaces, type Lfs } from '../layerfs/cli.ts'
import { JsonFile } from '../service.ts'
import { initialState, type Binding, type Checkpoint, type SessionsState } from './state.ts'
import type { SessionStore } from './store.ts'
import { localPersistence, SessionRecords } from './records.ts'
import { withTraceContext, type Invocation } from '../layerfs/tracing.ts'
import { callerFor } from '../layerfs/caller.ts'
import { classifyStore, storeOf, type StoreHealth } from './availability.ts'
import type { SessionFailure } from '../../shared/pg-failure.ts'
import { branchFields, type BranchFields } from '../../shared/session-branch.ts'
import { attachedFrom, lastUsed, pgPlacement } from '../placement.ts'
import { HOST_MACHINE, machineRows } from '../layerfs/machine-records.ts'
import { workspaceProjects } from '../layerfs/sandbox-records.ts'
import { outdatedRefusal, recordOfOtherBuild } from '../layerfs/worker-build.ts'
import { sealedHash } from '../layerfs/build.ts'
import { sessionSandboxName } from './prompt.ts'

/** The Scratch folder's README (`<state>/scratch`). */
const SCRATCH_README = `# Scratch

The DSH x LayerFS Scratch folder. Project sessions start here, and each gets
its own scratch folder inside it (\`session-<id>/\`) unless you pick another
folder for it. Scratch files are never saved into the project.
`

/** How long a passed identity and readiness check stands for pre-step checks. */
const IDENTITY_FRESH_MS = 15_000
/**
 * How often the availability poll asks a watched PostgreSQL Store's server
 * itself (`store get --with live`). A conversation's own calls fail at once when
 * the server is gone; this clears or sets the interruption for idle ones.
 */
export const SERVER_CHECK_MS = 5 * 60_000

/**
 * How long a successful observed identity check (project.get + branch.list)
 * stands while the views poll. They read `session.state {observe: true}` every
 * SESSION_POLL_MS (10 s, src/client/views/model.ts) through a 500 ms coalescing
 * timer, so consecutive polls are ~10.5 s apart; 12 s clears that cadence with
 * margin for scheduling jitter. Each observed read that reuses the check renews
 * this window, so a steady poll pays only the Workspace status read instead of
 * re-reading identity every time.
 */
const OBSERVED_IDENTITY_MS = 12_000

/**
 * The longest a renewed identity check may stand without a fresh read. A poll
 * renewing OBSERVED_IDENTITY_MS would otherwise leave an identity branch
 * changed by another installation unread for as long as a view stays open; one
 * real check a minute bounds it. Identity changes this host sees (a save, bind,
 * mount, detach, restore or interrupt) clear the memo at once regardless.
 */
const OBSERVED_IDENTITY_FULL_MS = 60_000

/**
 * How long a successful observed machine + Store readiness check stands when a
 * poll does not follow. Both change rarely and every change this host sees
 * clears it (`machinesStopped`, a Store health transition, a save or interrupt).
 * An observed read that reuses the check renews this window, so a steady poll
 * keeps it instead of re-reading the machine and Store every 30 s.
 */
const OBSERVED_READY_MS = 30_000

/**
 * The longest a renewed readiness check may stand without a fresh read. A
 * machine stopped or a Store lost from outside this host is the change no local
 * invalidation sees, and this bounds how long a polling view may show it as
 * ready; the first check still stands only this long regardless of renewals.
 * Identity shares this ceiling. A steady poll renews both checks, so their hard
 * re-checks are deliberately allowed to fall on the same poll: one 5-CLI full
 * pass a minute rather than two separate 3-CLI passes. Do not lengthen either
 * window; 60 s is the freshness bound.
 */
const OBSERVED_READY_FULL_MS = 60_000

/**
 * How long an observed answer stands while the session's local revision does
 * not change. Kept under the views' 10 s poll: a repeat inside the window costs
 * no CLI call, while the poll still reads the Workspace status and the mount, so
 * an unsaved file or a lost mount shows within one poll as before.
 */
const OBSERVED_MEMO_MS = 8_000

declare module '@deepseek-ai/cordis' {
  interface Context {
    layerfsSessions: LayerfsSessions
  }
}

/** Names LayerFS accepts for branches and sandboxes, derived from a session id. */
const compact = (sessionId: string) => sessionId.replace(/^session-/, '').replace(/[^A-Za-z0-9]/g, '').toLowerCase()
export const branchOf = (sessionId: string, generation = 0) => `dsh.${compact(sessionId)}${generation ? `.r${generation}` : ''}`
/** The session Sandbox an earlier build made for each session (`dsh-<id>`, its Workspace `main`): only retired now. */
export const sandboxOf = (sessionId: string) => `dsh-${compact(sessionId).slice(0, 20)}`
const WS_NAME = 'main'

const real = (path: string): string => { try { return realpathSync(path) } catch { return path } }
const errorOf = (error: any) => ({ code: String(error?.code ?? 'Failed'), message: String(error?.message ?? error) })
const exists = (error: any) => error?.code === 'Exists'
/**
 * A fork's title as DSH numbers its own forks (dsh-api-session-controller's
 * `increasedForkTitle`): a trailing "(n)" (or full-width "（n）") goes up by one,
 * otherwise " (1)" is added.
 */
export function increasedForkTitle(title: string): string {
  const ascii = /^(.*?)\((\d+)\)$/u.exec(title)
  if (ascii?.[1] !== undefined && ascii[2] !== undefined) return `${ascii[1]}(${BigInt(ascii[2]) + 1n})`
  const fullWidth = /^(.*?)（(\d+)）$/u.exec(title)
  if (fullWidth?.[1] !== undefined && fullWidth[2] !== undefined) return `${fullWidth[1]}（${BigInt(fullWidth[2]) + 1n}）`
  return `${title} (1)`
}
/** Whether two log events are the same event (a fork's copy of its source's): kind, place, time and data. */
export const sameEvent = (a: any, b: any): boolean => !!a && !!b && a.type === b.type && a.seq === b.seq && a.time === b.time && JSON.stringify(a.data ?? null) === JSON.stringify(b.data ?? null)

/** Where a session works: a LayerFS project, its parent's Workspace, or a plain folder (stock DSH). */
export type Place =
  | { readonly kind: 'project', readonly project: string, readonly anchor: string }
  | { readonly kind: 'shared', readonly parent: string, readonly anchor: string }
  | { readonly kind: 'folder', readonly cwd: string }

/** A binding as the views read it: the host also names the branch kind. */
export type ViewBinding = Binding & BranchFields

/** Where one observed read spent its time, for `session.state {debug: true}`. */
export interface SessionViewTiming {
  /** Wall time in ms by step; `other` is the host-side remainder of `total`. */
  readonly phases: Record<string, number>
  /** CLI calls this read issued by step (0 when a remembered pass answered). */
  readonly calls: { readonly identity: number, readonly readiness: number, readonly status: number }
  /** Whether the answer came from the memo (no CLI call at all). */
  readonly memo: boolean
}

/** The state a session panel shows. */
export interface SessionView {
  readonly sessionId: string
  readonly binding: ViewBinding | null
  readonly checkpoints: readonly Checkpoint[]
  readonly project: string | null
  readonly status: unknown
  readonly mirror: unknown
  readonly execution?: { state: 'inactive' | 'activating' | 'active' | 'interrupted', available: boolean, reason?: string, projectId?: string }
  readonly archive: { localCount: number, savedCount: number, updatedAt?: number, error?: string } | null
  /** Opt-in (`debug: true`): where an observed read spent its time. */
  readonly timing?: SessionViewTiming
}

/** Whether a session has not started its first turn (its preset can still change). */
const isFresh = (agent: any): boolean => !agent.session.snapshotEvents(0).some((e: any) => e.type === 'turn/start')

/**
 * The events a conversation's log may hold when it has never started: the
 * header `session` line and creation/opening metadata. Any message, turn,
 * title, request or tool event means it has started and is never pruned.
 */
const BLANK_EVENTS = new Set(['session', 'permission/preset', 'sandbox/mode', 'approval/policy', 'agent-preset/selected', 'session/end-seed'])
/** A blank log holds a handful of those events; a longer one is a conversation (and is never read in full). */
const BLANK_EVENTS_MAX = 64

/** Whether a log's events are only creation metadata: no message, title or turn (conservative: unknown events mean started). */
export function neverStartedLog(events: readonly any[]): boolean {
  if (events.length > BLANK_EVENTS_MAX) return false
  for (const event of events) if (!BLANK_EVENTS.has(String(event?.type ?? ''))) return false
  return true
}

/** A real title: a non-empty string. "New session" is a client display fallback, never a stored title. */
export function realSessionTitle(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null
}

/**
 * What {@link LayerfsSessions.neverStarted} was given by a caller that already
 * read the snapshot and sidecar (a list reads both anyway).
 */
export interface NeverStartedKnown { snapshot?: any, sidecar?: any }

export class LayerfsSessions extends Service {
  static inject = ['layerfs', 'layerfsRecords', 'layerfsRemote', 'workspaceRegistry', 'workingDirectory', 'sessions']
  readonly state: JsonFile<SessionsState>
  /** One operation at a time per session (bind, checkpoint, restore). */
  private readonly lanes = new Map<string, Promise<unknown>>()
  /** The LayerFS session store (archive, discover, import), while the sessions area is up. */
  store: SessionStore | undefined
  /** Last observed health of each Store a project conversation uses (read-only polling). */
  private readonly storeHealth = new Map<string, StoreHealth>()
  /** When each PostgreSQL Store's server was last asked (one connection per ask). */
  private readonly serverChecked = new Map<string, number>()
  private availabilityRun: Promise<void> | undefined
  /** Successful observed identity checks by owner, with the row facts they answered. */
  private freshIdentity?: Map<string, { at: number, checkedAt: number, project: string, machine?: string, row: { kind?: string | null, machine?: string | null, store: string } }>
  /** Successful observed machine + Store readiness checks by owner. */
  private freshReadiness?: Map<string, { at: number, checkedAt: number, project: string, machine: string, store: string }>
  /** The last observed answer per requested session, keyed by the revision it answered. */
  private observedAnswers?: Map<string, { at: number, revision: string, ownerId: string, project: string, machine?: string, view: SessionView }>
  /** Project ids read for sessions.places, reused for the same window. */
  private freshProjectIds?: Map<string, { at: number, id?: string }>

  constructor(ctx: Context) {
    super(ctx, 'layerfsSessions')
    this.state = new JsonFile(join(ctx.layerfs.state, 'sessions', 'state.json'), initialState)
  }

  get lfs(): Lfs { return this.ctx.layerfs.lfs }
  /** A project session's LayerFS records, by session id (stateless: built per use, so a swapped ctx is honoured). */
  get records(): SessionRecords { return new SessionRecords(this.ctx) }

  /** Serialize work per session. */
  lane<T>(sessionId: string, run: () => Promise<T>): Promise<T> {
    const next = (this.lanes.get(sessionId) ?? Promise.resolve()).then(run, run)
    this.lanes.set(sessionId, next.catch(() => {}))
    return next
  }

  /** Wait until the session's queued operations (an owner choice, a bind) finish. */
  async settled(sessionId: string): Promise<void> {
    let current: Promise<unknown> | undefined
    while ((current = this.lanes.get(sessionId))) {
      await current
      if (this.lanes.get(sessionId) === current) return
    }
  }

  // ------------------------------------------------------------- workspaces

  /**
   * The parent of a project session's default scratch folder: the Scratch
   * folder `<state>/scratch` for every project (docs/specs/layerfs-folder.md
   * §4).
   */
  anchorOf(project: string): string {
    const [store, name] = project.split('/')
    if (!store || !name || project.split('/').length !== 2) throw new CliError('InvalidInput', `Not a project key: ${project}`)
    return this.scratchAnchor
  }

  get scratchAnchor(): string { return join(this.ctx.layerfs.state, 'scratch') }

  private writeAnchor(dir: string, text: string): void {
    mkdirSync(dir, { recursive: true })
    const readme = join(dir, 'README.md')
    if (!existsSync(readme) || readFileSync(readme, 'utf8') !== text) writeFileSync(readme, text)
  }

  /**
   * Record a project this install works in (`state.projects`: the projects an
   * open-by-id searches) and make the Scratch folder its sessions' default
   * scratch folders go in; answers that folder.
   */
  ensureAnchor(project: string): string {
    const anchor = this.anchorOf(project)
    this.writeAnchor(anchor, SCRATCH_README)
    this.state.update((s) => { s.projects[project] ??= { project, anchor, createdAt: Date.now() } })
    return anchor
  }

  /** List a session (an imported one) under a DSH workspace. Never throws. */
  async attach(workspaceId: string | undefined, sessionId: string): Promise<void> {
    if (this.placeOfId(sessionId)?.project) { await this.detach(sessionId); return }
    if (!workspaceId) return
    try {
      await this.ctx.workspaceRegistry.get(workspaceId as never)?.attachSession(sessionId as never)
    } catch (error: any) {
      this.ctx.logger('layerfs').warn('session %s not listed in workspace %s: %s', sessionId, workspaceId, error?.message ?? error)
    }
  }

  /** Project ownership is independent of the folder selected as local scratch. */
  async detach(sessionId: string): Promise<void> {
    for (const workspace of this.ctx.workspaceRegistry?.list?.() ?? []) {
      if (workspace.sessionIds.includes(sessionId as never)) await workspace.detachSession(sessionId as never)
    }
  }

  /**
   * After a start: a project session that has run is kept out of the folder
   * workspaces. One still waiting for its first turn stays in the workspace it
   * was opened in (DSH locks the composer of a session in none), and is put
   * back when an earlier start took it out: only the workspace at its own
   * folder accepts it.
   */
  async recoverMembership(owned: Iterable<string>): Promise<void> {
    const { sessions, pending } = this.state.read()
    for (const id of new Set([...Object.keys(sessions), ...Object.keys(pending), ...owned])) {
      if (!pending[id]) { await this.detach(id); continue }
      await this.reattach(id)
    }
  }

  /** Put a waiting project session back in the workspace of the folder it was opened in. False: no workspace takes it. */
  async reattach(sessionId: string): Promise<boolean> {
    const workspaces = this.ctx.workspaceRegistry?.list?.() ?? []
    if (workspaces.some((w) => w.sessionIds.includes(sessionId as never))) return true
    for (const workspace of workspaces) {
      // attachSession refuses a session whose folder is not the workspace's
      if (await workspace.attachSession(sessionId as never).then(() => true, () => false)) return true
    }
    return false
  }

  /** Change the local folder's scratch role without moving project ownership. */
  async selectScratch(sessionId: string, cwd: string): Promise<void> {
    if (!this.placeOfId(sessionId)?.project) throw new CliError('InvalidInput', 'Select a LayerFS project before choosing its scratch folder')
    if (!isAbsolute(cwd) || !existsSync(cwd) || !statSync(cwd).isDirectory()) throw new CliError('ScratchUnavailable', 'Select an existing absolute local directory')
    const agent = (this.ctx.get?.('agents' as never) as any)?.get?.(sessionId)
    if (!agent) throw new CliError('Unavailable', 'Open this project session before changing its scratch folder')
    const binding = this.binding(sessionId)
    if (binding?.kind === 'shared') throw new CliError('InvalidInput', 'Choose the scratch folder on the parent project session')
    if (binding?.mount && (real(cwd) === real(binding.mount) || real(cwd).startsWith(`${real(binding.mount)}/`))) {
      throw new CliError('InvalidInput', 'Choose a local scratch folder outside the project mount')
    }
    await this.moveTo(agent, real(cwd))
    if (binding) this.save({ ...binding, scratch: real(cwd), scratchManaged: false })
    // Not bound yet: the pick waits on the pending placement and wins over a new folder at the first bind.
    else this.state.update((s) => { const pending = s.pending[sessionId]; if (pending) pending.scratch = real(cwd) })
    for (const child of Object.values(this.state.read().sessions)) {
      if (child.kind !== 'shared' || child.parent !== sessionId) continue
      const childAgent = (this.ctx.get?.('agents' as never) as any)?.get?.(child.sessionId)
      if (childAgent) await this.moveTo(childAgent, real(cwd))
      this.save({ ...child, scratch: real(cwd), scratchManaged: false })
    }
    this.ctx.layerfs.emit('layerfs-session', { sessionId })
  }

  /** Ensure the Scratch workspace: a plain folder workspace for sessions without a project. */
  async ensureScratchWorkspace(): Promise<{ workspaceId: string, anchor: string }> {
    const anchor = this.scratchAnchor
    this.writeAnchor(anchor, SCRATCH_README)
    const workspace = await this.ctx.workspaceRegistry.create(anchor, 'Scratch')
    if (workspace.title !== 'Scratch') await workspace.setTitle('Scratch')
    return { workspaceId: String(workspace.id), anchor }
  }

  /**
   * Record the project a session works in — the New Session control or a
   * Projects page names the blank/folder session it belongs to. `project`
   * `null` clears the choice; a recorded binding always outranks the pending
   * one, so a bound session cannot be re-placed this way.
   */
  async choose(sessionId: string, project: string | null, projectId?: string, machine?: string): Promise<void> {
    // The choice runs in the session's lane, and pre-step waits for the lane
    // before resolving the place: a first message sent while the choice is in
    // flight runs under the chosen owner, never as the previous one.
    await this.lane(sessionId, () => this.chooseNow(sessionId, project, projectId, machine))
  }

  private async chooseNow(sessionId: string, project: string | null, projectId?: string, machine?: string): Promise<void> {
    const live = this.ctx.sessions.get(sessionId as never) as any
    const bound = this.binding(sessionId)
    const records = this.records
    // The DSH log itself (never imports a missing session).
    const local = localPersistence(this.ctx)
    const previous = bound?.project ?? this.state.read().pending[sessionId]?.project ?? records.ownerOf(sessionId)?.project ?? null
    let started = live?.snapshotEvents(0).some((e: any) => e.type === 'turn/start') ?? false
    if (!live && typeof local?.stat === 'function' && await local.stat(sessionId)) {
      const reader = await local.open(sessionId, 'read')
      try { started = (await reader.read()).events.some((e: any) => e.type === 'turn/start') } finally { await reader.close() }
    }
    if (previous !== project && (bound || started)) {
      throw new CliError('SessionStarted', 'Start a new session to change its project or switch to normal workspace mode')
    }
    if (!project && previous && live) {
      const original = live.header?.cwd
      if (!original || !isAbsolute(original) || !existsSync(original) || !statSync(original).isDirectory()) {
        throw new CliError('WorkspaceUnavailable', 'Start a normal session in an existing local workspace')
      }
      const agent = (this.ctx.get?.('agents' as never) as any)?.get?.(sessionId)
      if (agent) await this.moveTo(agent, original)
    }
    if (project) {
      // Choosing places the session: the one place an unclaimed project is claimed.
      if (projectId) await records.catalog?.assert(project, projectId, { claim: true })
      await this.lfs.project.get(project); this.ensureAnchor(project)
    }
    const ownerBefore = records.ownerOf(sessionId)?.project ?? null
    await records.migrateProject(live ?? sessionId, project)
    const written = project ? { project, ...(machine ? { machine } : {}) } : undefined
    // A placement change can change the place (and with it identity/readiness).
    this.forgetFreshReads(sessionId)
    this.state.update((s) => {
      // A scratch folder picked before the first turn stays picked across project changes.
      const picked = s.pending[sessionId]?.scratch
      if (written) s.pending[sessionId] = picked ? { ...written, scratch: picked } : written
      else delete s.pending[sessionId]
    })
    try {
      // The New Session row's preset chip follows the choice before the first
      // turn: a project session runs the `layerfs` preset, a plain one the default.
      const agent = live ? (this.ctx.get?.('agents' as never) as any)?.get?.(sessionId) : undefined
      if (agent && previous !== project) await this.selectPreset(agent, !project)
      // DSH reuses a blank session only while it remains a candidate of the
      // selected workspace. Remove membership at pre-step, after materialization.
      if (project && bound) await this.detach(sessionId)
      else if (!project && live?.header?.cwd) {
        const workspace = this.ctx.workspaceRegistry?.list?.().find((w) => real(w.path) === real(live.header.cwd))
        if (workspace) await workspace.attachSession(sessionId as never)
      }
      this.ctx.layerfs.emit('layerfs-session', { sessionId })
    } catch (error) {
      // A choice that fails after writing its pending placement leaves no half
      // placement behind, so a retry starts clean. A claimed project identity
      // stays: it is intentional and shared by every conversation of the project.
      if (written) this.state.update((s) => {
        const pending = s.pending[sessionId]
        if (pending && pending.project === written.project && (pending.machine ?? undefined) === (written.machine ?? undefined)) delete s.pending[sessionId]
      })
      // The owner route moved with the choice: move it back, or the draft stays
      // owned by a project no pending placement names (pruneNeverStarted skips it).
      if ((records.ownerOf(sessionId)?.project ?? null) !== ownerBefore) {
        await records.migrateProject(live ?? sessionId, ownerBefore).catch((undo: any) => this.ctx.logger('layerfs').warn('session %s: owner not restored after a failed choice: %s', sessionId, undo?.message ?? undo))
      }
      throw error
    }
  }

  /**
   * Read-only check of what placing a new conversation in `project` needs: the
   * identity the client listed (`projectId`, when it has one), the project
   * itself, and the machine and Store its Sandbox would use. Nothing is
   * claimed or written and no session is touched. Throws the same refusal the
   * placement would, so the client can stop before creating a session.
   */
  async checkPlacement(project: string, projectId?: string, machine?: string): Promise<{ ok: true }> {
    const records = this.records
    // The same two checks `chooseNow` makes before it writes anything: the
    // listed identity still names this project, and the project is readable.
    const row = projectId ? await records.catalog?.assert(project, projectId, { claim: false }) : undefined
    const info: any = await this.lfs.project.get(project, { detail: true })
    const kind = row?.kind ?? info?.engine ?? null
    // A PostgreSQL project's machine is chosen per session when it is bound
    // (`machineFor`, as `mount` does): the picked one, else its last Sandbox's.
    const effective = kind === 'postgresql' ? await this.machineFor(project, machine) : undefined
    // A PostgreSQL project's machine is per session: when none is picked and the
    // Store has no single attached machine, say so here rather than checking a
    // machine (the host machine) that nothing attached to this Store.
    if (kind === 'postgresql' && !effective) throw this.unplaced(project)
    await this.assertReady({
      kind,
      machine: row?.machine ?? info?.machine ?? null,
      store: row?.store ?? info?.store ?? storeOf(project)!,
    }, effective)
    return { ok: true }
  }

  /**
   * Where a session works. In order: its existing binding; a bound parent's
   * Workspace (a subagent); the project it was placed in (`state.pending`);
   * a project anchor's `cwd` (a legacy project workspace or an imported
   * session); the place of the session it was forked from; otherwise a plain
   * folder (stock DSH).
   */
  placeOf(session: any): Place {
    const sessionId = String(session.id)
    const header = session.header ?? {}
    const existing = this.binding(sessionId)
    if (existing?.kind === 'shared' && existing.parent) return { kind: 'shared', parent: existing.parent, anchor: existing.anchor }
    if (existing?.project) return { kind: 'project', project: existing.project, anchor: existing.anchor }
    if (existing) return { kind: 'folder', cwd: existing.anchor }
    const parent = header.parentSession ? this.binding(String(header.parentSession)) : undefined
    if (header.origin === 'subagent' && parent) return { kind: 'shared', parent: String(header.parentSession), anchor: header.cwd }
    const pending = this.state.read().pending[sessionId]
    if (pending?.project) return { kind: 'project', project: pending.project, anchor: this.anchorOf(pending.project) }
    const owner = this.records.ownerOf(sessionId)
    if (owner?.project) return { kind: 'project', project: owner.project, anchor: this.anchorOf(owner.project) }
    if (parent?.project) return { kind: 'project', project: parent.project, anchor: parent.anchor }
    return { kind: 'folder', cwd: String(header.cwd ?? '') }
  }

  /**
   * The project a session works in, for the New Session control and the sidebar
   * row mark. A live session is asked for its place; one that is only
   * persisted answers from its recorded binding or its pending choice.
   */
  placeOfId(sessionId: string): { project: string | null, scratch?: string, draft?: boolean } | null {
    const persisted = this.binding(sessionId)
    const session = this.ctx.sessions.get(sessionId as never) as any
    if (!session) {
      if (persisted?.kind === 'shared') return { project: this.binding(String(persisted.parent))?.project ?? persisted.project ?? null }
      if (persisted) return { project: persisted.project ?? null, ...(persisted.project ? { scratch: persisted.scratch } : {}), ...(persisted.project && this.neverRan(sessionId) ? { draft: true } : {}) }
      const pending = this.state.read().pending[sessionId]?.project
      const owner = this.records.ownerOf(sessionId)
      return pending || owner?.project ? { project: (pending ?? owner?.project)!, ...(pending ? { draft: true } : {}) } : null
    }
    const place = this.placeOf(session)
    if (place.kind === 'shared') return { project: this.binding(place.parent)?.project ?? null }
    if (place.kind === 'folder') return { project: null }
    // Only a recorded or picked folder: a session that has not run has none yet
    // (its own new one is made at the first message), whatever folder DSH opened it in.
    return { project: place.project, scratch: persisted?.scratch ?? this.state.read().pending[sessionId]?.scratch, ...(this.neverRan(sessionId) && isFresh({ session }) ? { draft: true } : {}) }
  }

  /** Placed and still waiting for its first turn (a draft): the New Session row may replace it. */
  private neverRan(sessionId: string): boolean {
    return !!this.state.read().pending[sessionId] && !this.checkpoints(sessionId).length
  }

  /** The one in-memory copy of each session's checkpoint list; `binding.json` is its durable copy. */
  private checkpointCacheMap?: Map<string, Checkpoint[]>
  private get checkpointCache(): Map<string, Checkpoint[]> { return (this.checkpointCacheMap ??= new Map()) }

  // ------------------------------------------------------------- binding

  binding(sessionId: string): Binding | undefined { return this.state.read().sessions[sessionId] }

  /**
   * Whether an in-memory record (a binding, a pending choice, a live session)
   * names this id. `sessions.places` uses it to skip ids no session can know
   * before asking the ownership index.
   */
  knows(sessionId: string): boolean {
    const state = this.state.read()
    return !!state.sessions[sessionId] || !!state.pending[sessionId] || !!this.ctx.sessions?.get?.(sessionId as never)
  }
  checkpoints(sessionId: string): Checkpoint[] {
    const cached = this.checkpointCache.get(sessionId)
    if (cached) return cached
    // `binding.json` is the one durable checkpoint list (layout 4). Read it
    // synchronously: its writers are this process's synchronous sidecar updates.
    try {
      const path = join(this.ctx.layerfs.state, 'sessions', sessionId, 'binding.json')
      const value = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : undefined
      if (Array.isArray(value?.checkpoints)) {
        this.checkpointCache.set(sessionId, value.checkpoints)
        return value.checkpoints
      }
    } catch { /* fall back to a pre-migration in-memory copy */ }
    return this.state.read().checkpoints[sessionId] ?? []
  }

  /**
   * Clear an owner's remembered reads: a saved binding (a mount, a detach, an
   * interrupt, an activation) can change what identity+readiness would answer.
   * A memo of the owner or of a subagent placed under it goes too.
   */
  private forgetFreshReads(sessionId: string): void {
    this.freshIdentity?.delete(sessionId)
    this.freshReadiness?.delete(sessionId)
    this.freshProjectIds?.delete(sessionId)
    for (const [id, entry] of this.observedAnswers ?? []) {
      if (id === sessionId || entry.ownerId === sessionId) this.observedAnswers!.delete(id)
    }
  }

  /** Clear remembered reads whose project or machine a transition may have invalidated. */
  private clearFreshReads(test: (entry: { project: string, machine?: string }) => boolean): void {
    for (const [sessionId, entry] of this.freshIdentity ?? []) if (test(entry)) this.freshIdentity!.delete(sessionId)
    for (const [sessionId, entry] of this.freshReadiness ?? []) if (test(entry)) this.freshReadiness!.delete(sessionId)
    for (const [sessionId, entry] of this.observedAnswers ?? []) if (test(entry)) this.forgetFreshReads(sessionId)
  }

  /**
   * The row a successful observed identity pass returned, while it still stands
   * for this binding. A reuse renews the poll window; the first check still
   * stands only OBSERVED_IDENTITY_FULL_MS.
   */
  private observedIdentity(ownerId: string, binding: Binding | null | undefined): { kind?: string | null, machine?: string | null, store: string } | undefined {
    const entry = (this.freshIdentity ??= new Map()).get(ownerId)
    if (!entry) return undefined
    const now = Date.now()
    if (now - entry.at >= OBSERVED_IDENTITY_MS || now - entry.checkedAt >= OBSERVED_IDENTITY_FULL_MS) { this.freshIdentity.delete(ownerId); return undefined }
    if (!binding?.project || entry.project !== binding.project || entry.machine !== binding.machine) return undefined
    entry.at = now
    return entry.row
  }

  /** Remember a successful observed identity pass; a refused pass never reaches here. */
  private rememberObservedIdentity(ownerId: string, binding: Binding | null | undefined, row: { kind?: string | null, machine?: string | null, store: string }): void {
    if (!binding?.project) return
    const now = Date.now()
    ;(this.freshIdentity ??= new Map()).set(ownerId, { at: now, checkedAt: now, project: binding.project, machine: binding.machine, row: { kind: row.kind, machine: row.machine, store: row.store } })
  }

  /** The machine and Store a readiness check reads for one identity row (assertReady's own rule). */
  private readyTargets(row: { kind?: string | null, machine?: string | null, store: string }, placed?: string | null): { machine: string, store: string } {
    return { machine: row.kind === 'postgresql' ? (placed ?? HOST_MACHINE) : (row.machine ?? HOST_MACHINE), store: row.store }
  }

  /**
   * Whether a successful observed readiness check still stands for this binding
   * and identity row. A reuse renews the poll window; the check still stands at
   * most OBSERVED_READY_FULL_MS after it was read.
   */
  private observedReadiness(ownerId: string, binding: Binding | null | undefined, row: { kind?: string | null, machine?: string | null, store: string }): boolean {
    const entry = (this.freshReadiness ??= new Map()).get(ownerId)
    if (!entry) return false
    const now = Date.now()
    if (now - entry.at >= OBSERVED_READY_MS || now - entry.checkedAt >= OBSERVED_READY_FULL_MS) { this.freshReadiness.delete(ownerId); return false }
    const target = this.readyTargets(row, binding?.machine)
    if (!binding?.project || entry.project !== binding.project || entry.machine !== target.machine || entry.store !== target.store) return false
    entry.at = now
    return true
  }

  /** Remember a successful observed readiness check; a refused pass never reaches here. */
  private rememberObservedReadiness(ownerId: string, binding: Binding | null | undefined, row: { kind?: string | null, machine?: string | null, store: string }): void {
    if (!binding?.project) return
    const target = this.readyTargets(row, binding.machine)
    const now = Date.now()
    ;(this.freshReadiness ??= new Map()).set(ownerId, { at: now, checkedAt: now, project: binding.project, machine: target.machine, store: target.store })
  }

  /**
   * What an observed answer depends on, from local state only: the binding and
   * checkpoints it shows, the live log length, the mirror and the Store health.
   * Equal revisions answer identically, so a repeat can reuse the answer.
   */
  private observedRevision(sessionId: string, ownerId: string, binding: Binding | null | undefined): string {
    const records = this.records
    const state = this.state.read()
    const checkpoints = this.checkpoints(ownerId)
    const last = checkpoints[checkpoints.length - 1]
    const mirror = state.mirror[ownerId]
    const live = this.ctx.sessions?.get?.(sessionId as never) as any
    const seq = typeof live?.seq === 'number' ? live.seq : live?.snapshotEvents ? live.snapshotEvents(0).length : ''
    const store = binding?.project ? storeOf(binding.project) : undefined
    const health = store ? this.storeHealth?.get(store) : undefined
    return [
      binding?.updatedAt ?? '', binding?.state ?? '', binding?.executionState ?? '', binding?.branch ?? '',
      binding?.ws ?? '', binding?.mount ?? '', binding?.restores ?? '', binding?.error ?? '', binding?.interruption?.at ?? '',
      seq, checkpoints.length,
      last ? `${last.kind}:${last.turn}:${last.endSeq ?? ''}:${last.commit ?? ''}:${last.changed}` : '',
      mirror ? `${mirror.count}:${mirror.updatedAt}:${mirror.error ?? ''}` : '',
      health ? `${health.state}:${health.reason ?? ''}` : '',
      records.projectIdOf(sessionId) ?? '', records.projectIdOf(ownerId) ?? '',
    ].join('|')
  }

  /**
   * The project id recorded for a session, for sessions.places. It is local
   * routing metadata (no CLI call), but a batch asks for many at once and each
   * lookup re-reads the ownership index, so a second batch inside the window
   * reuses it. A missing id is remembered as missing.
   */
  projectIdFor(sessionId: string): string | undefined {
    const cache = (this.freshProjectIds ??= new Map())
    const entry = cache.get(sessionId)
    if (entry && Date.now() - entry.at < OBSERVED_READY_MS) return entry.id
    const id = this.records.projectIdOf(sessionId) as string | undefined
    cache.set(sessionId, { at: Date.now(), id })
    return id
  }

  private save(binding: Binding): Binding {
    // a classified failure belongs to the error it was read from: a binding saved with another error (or none)
    // drops the failure it carried over (`...binding`), unless the caller set a new one with it
    const prior = this.binding(binding.sessionId)
    if (binding.failure && prior !== binding && prior?.failure === binding.failure && prior.error !== binding.error) delete binding.failure
    if (!binding.error) delete binding.failure
    binding.updatedAt = Date.now()
    this.state.update((s) => { s.sessions[binding.sessionId] = binding })
    this.forgetFreshReads(binding.sessionId)
    this.ctx.layerfs.emit('layerfs-session', { sessionId: binding.sessionId })
    return binding
  }

  private async record(sessionId: string, checkpoint: Checkpoint): Promise<void> {
    const next = [...this.checkpoints(sessionId), checkpoint]
    this.checkpointCache.set(sessionId, next)
    await this.persistMetadata(sessionId, next)
    this.ctx.layerfs.emit('layerfs-checkpoint', { sessionId, checkpoint })
  }

  private async persistMetadata(sessionId: string, checkpoints?: Checkpoint[]): Promise<void> {
    const records = this.records
    await records.updateSidecar(sessionId, (sidecar: any) => {
      const binding = this.binding(sessionId)
      sidecar.codeBranch = binding?.kind === 'shared' && binding.parent ? this.binding(binding.parent)?.branch : binding?.branch
      sidecar.bindingKind = binding?.kind
      sidecar.sharedParent = binding?.kind === 'shared' ? binding.parent : undefined
      sidecar.checkpoints = checkpoints ?? this.checkpoints(sessionId)
    })
  }

  /**
   * Run host calls in `sessionId`'s trace context: each call gets a receipt
   * (and the log tag `host.<kind>:<receipt>`); `onInvocation` sees each
   * receipt before it is recorded, even when recording fails.
   */
  private hostOperation<T>(sessionId: string, project: string, kind: string, turn: number | undefined, run: () => Promise<T>, onInvocation?: (invocation: Invocation) => void): Promise<T> {
    const bound = this.binding(sessionId)
    const root = bound?.kind === 'shared' && bound.parent ? bound.parent : sessionId
    return withTraceContext({
      origin: 'host', sessionId, project, workspace: bound?.ws, turn, caller: callerFor(sessionId, root), hostKind: kind,
      record: async (invocation) => {
        onInvocation?.(invocation)
        if (this.records.supports('recordInvocation')) {
          await this.records.recordInvocation(invocation)
          this.ctx.layerfs.emit('layerfs-operation', { sessionId })
        }
      },
      // The counter sink is resolved here, through the context, not through
      // tracing.ts's process-wide registration: the persistence plugin is a
      // separate bundle with its own copy of that module, so a registration
      // made there never reaches the CLI calls this plugin makes.
      aggregate: async (invocation) => {
        await this.records.aggregateInvocation(invocation)
      },
      onError: (e) => this.ctx.logger('layerfs').warn('record host operation: %s', String(e)),
    }, run)
  }

  /**
   * One host call in `sessionId`'s trace context, answering its value and the
   * receipt id of its successful `operation` call (the event it makes names it).
   */
  private async tracedCall<T>(sessionId: string, project: string, operation: string, run: () => Promise<T>): Promise<{ value: T, receipt?: string }> {
    let receipt: string | undefined
    const value = await this.hostOperation(sessionId, project, 'close', undefined, run, (invocation) => {
      if (invocation.operation === operation && invocation.outcome === 'success') receipt = invocation.id
    })
    return { value, ...(receipt ? { receipt } : {}) }
  }

  /** The refusal a PostgreSQL placement without a single attached machine gets (nothing is guessed). */
  private unplaced(project: string): CliError {
    return new CliError('InvalidInput', `Choose the machine this session runs on: Store ${storeOf(project)} has no single attached machine`, null, 'refusal', null)
  }

  /**
   * The machine a project's Sandboxes run on: a sqlite Store's machine; for a
   * PostgreSQL Store `preferred` (the session's own machine) when it has one,
   * else placement.ts's order: the project's last machine while attached, the
   * only machine attached to its Store, else null (the session's machine is
   * the person's pick: none attached, or several).
   */
  private async machineFor(project: string, preferred?: string | null): Promise<string | null> {
    const info: any = await this.lfs.project.get(project, { detail: true })
    if (info?.engine !== 'postgresql') return info?.machine ?? HOST_MACHINE
    if (preferred) return preferred
    const [machines, store, sandboxes] = await Promise.all([
      machineRows(this.lfs),
      this.lfs.store.get(storeOf(project)!, { detail: true }).catch(() => null),
      this.lfs.sandbox.list({ project, detail: true }).then((r: any) => r?.items ?? [], () => []),
    ])
    return pgPlacement(machines, { last: lastUsed(sandboxes), attached: attachedFrom(store) })
  }

  /**
   * End a leftover Workspace before its Sandbox goes. A forced unmount first, and when that is
   * refused (a gone daemon's overlay with changes answers `Dirty`) one with `--discard --force`.
   */
  private async discardLeftover(sessionId: string, project: string, handle: string): Promise<{ value: any, receipt?: string }> {
    return await this.tracedCall(sessionId, project, 'workspace.unmount', () => this.lfs.workspace.unmount(handle, { force: true, discard: false }))
      .catch(() => this.tracedCall(sessionId, project, 'workspace.unmount', () => this.lfs.workspace.unmount(handle, { force: true, discard: true })))
  }


  /**
   * Recompose a project session's Agent under the `layerfs` preset while the
   * session is still blank. `leaving` instead moves a blank session that
   * leaves its project off `layerfs` (see {@link enforceFolderPreset}).
   */
  private async selectPreset(agent: any, leaving = false): Promise<void> {
    if (leaving) return this.enforceFolderPreset(agent)
    const presets = (this.ctx.get?.('agentPresets' as never) as any)
    if (!presets?.select || !isFresh(agent)) return
    try { await presets.select(agent, 'layerfs') } catch (error: any) {
      this.ctx.logger('layerfs').warn('session %s: layerfs preset not applied: %s', String(agent.id), error?.message ?? error)
    }
  }

  /**
   * Retire the session Sandbox an earlier build made (`dsh-<id>`, whose `main` Workspace
   * recorded checkpoints): dsh made it, so dsh ends it. `main` is unmounted (the session Branch
   * keeps every checkpoint) and the Sandbox is removed when nothing else is mounted there; a
   * Workspace an agent mounted there stays, with its Sandbox. A failed read leaves it alone.
   */
  private async retireLegacySandbox(binding: Binding): Promise<void> {
    const { sessionId, project } = binding
    if (!project) return
    const sandbox = binding.sandbox ?? sandboxOf(sessionId)
    let observed: any
    try { observed = await sandboxWorkspaces(this.lfs, sandbox) } catch { return }
    const handle = `${sandbox}:${WS_NAME}`
    const mounted: any[] = observed?.workspaces ?? []
    if (mounted.some((w) => w?.workspace === handle)) {
      await this.discardLeftover(sessionId, project, handle).catch(() => undefined)
    }
    if (mounted.every((w) => w?.workspace === handle)) await this.tracedCall(sessionId, project, 'sandbox.remove', () => this.lfs.sandbox.remove(sandbox, { force: true })).catch(() => undefined)
  }

  async keepProjectPreset(agent: any): Promise<void> {
    if (agent?.session && this.placeOf(agent.session).kind === 'project') await this.selectPreset(agent)
  }

  /**
   * A preset other than `layerfs` was selected on a session (`agent-preset/selected`).
   * On a placed draft, a blank that only a pending placement puts in a project, it
   * means the blank is now used as a plain session: DSH's New Session reuses a
   * workspace's blank under the default preset (the Scratch workspace's blank can be
   * a draft placed earlier and left unused), or the person picked another preset.
   * The draft leaves its project, so a placement nobody chose for this conversation
   * never carries into it. Any other project session keeps `layerfs`.
   */
  async presetChanged(agent: any): Promise<void> {
    if (!agent?.session) return
    if (this.placedDraft(agent)) return await this.choose(String(agent.id), null)
    await this.keepProjectPreset(agent)
  }

  /** A blank placed in a project and nothing more: a pending placement, no Branch or checkpoint, no history (not a fork). */
  private placedDraft(agent: any): boolean {
    const id = String(agent.id)
    const pending = this.state.read().pending[id]
    return !!pending?.project && !pending.session && !this.binding(id) && !this.checkpoints(id).length
      && agent.session.header?.isSeeded !== true && isFresh(agent)
  }

  /**
   * The `layerfs` preset belongs to project sessions only. A blank session with
   * no project that ends up on it (picked in the New Session row, the configured
   * default, or left from a cleared project) moves to the default preset, or to
   * the first other working preset when `layerfs` is the default. A started
   * session keeps the composition its history was produced under.
   */
  async enforceFolderPreset(agent: any): Promise<void> {
    const presets = (this.ctx.get?.('agentPresets' as never) as any)
    if (!presets?.select || !agent?.session || !isFresh(agent)) return
    if (this.placeOf(agent.session).kind !== 'folder') return
    if (presets.presetForSession?.(agent.session) !== 'layerfs') return
    let wanted: string | undefined = presets.defaultId
    if (!wanted || wanted === 'layerfs') {
      const roster: any[] = await presets.list?.().catch(() => []) ?? []
      wanted = roster.find((p) => p.id !== 'layerfs' && !p.broken)?.id
    }
    if (!wanted) return
    try { await presets.select(agent, wanted) } catch (error: any) {
      this.ctx.logger('layerfs').warn('session %s: %s preset not applied: %s', String(agent.id), wanted, error?.message ?? error)
    }
  }

  /**
   * Bind a session's Agent to its place and move it into its Workspace.
   * With `strict` a failure throws (the step must not run outside the
   * Workspace); otherwise it is recorded on the binding and shown in the panel.
   */
  async bindAgent(agent: any, source: string, strict = false): Promise<void> {
    const sessionId = String(agent.id)
    const records = this.records
    // A DSH fork (Chat's "Branch into a new conversation", or the row's Fork) of a
    // project session becomes a project session of its own, placed like checkpoints.branch.
    // In the session's lane: a first message sent while the match runs waits for it (pre-step settles the lane).
    if (!strict) await this.lane(sessionId, () => this.adoptFork(agent)).catch((error: any) => this.ctx.logger('layerfs').warn('session %s: fork not adopted: %s', sessionId, error?.message ?? error))
    if (!this.binding(sessionId) && records.ownerOf(sessionId)) {
      const metadata = await records.readSidecar(sessionId)
      if (metadata?.bindingKind === 'shared' && metadata.sharedParent) {
        this.save({ sessionId, kind: 'shared', project: metadata.project, parent: metadata.sharedParent, anchor: this.anchorOf(metadata.project), scratch: '', state: 'closed', createdAt: Date.now(), updatedAt: Date.now() })
      }
    }
    const place = this.placeOf(agent.session)
    if (place.kind === 'folder') return void await this.enforceFolderPreset(agent)
    if (!strict) {
      // Opening a log only prepares local ownership metadata. Workspace setup
      // happens at pre-step, never in response to navigation or polling.
      // One still waiting for its first turn keeps its folder: no binding, no new scratch folder.
      const waiting = this.state.read().pending[sessionId]
      if (place.kind === 'project' && !this.binding(sessionId) && !waiting) {
        const metadata = await records.readSidecar(sessionId).catch(() => undefined)
        const anchor = this.ensureAnchor(place.project)
        const selected = this.selectedScratch(agent, anchor)
        this.save({ sessionId, kind: 'project', project: place.project, projectId: records.projectIdOf(sessionId), anchor, ...selected,
          branch: metadata?.codeBranch,
          state: 'closed', executionState: 'inactive', createdAt: Date.now(), updatedAt: Date.now() })
        // `binding.json` is the one checkpoint list (layout 4): what the sidecar read holds is the in-memory copy.
        if (Array.isArray(metadata?.checkpoints) && !this.checkpointCache.has(sessionId)) this.checkpointCache.set(sessionId, metadata.checkpoints)
      }
      if (place.kind === 'project') await this.selectPreset(agent)
      return
    }
    await this.lane(sessionId, async () => {
      try {
        await this.validateExecutionIdentity(sessionId)
        if (place.kind === 'shared') return await this.bindShared(agent, place.parent, place.anchor, strict)
        await this.hostOperation(sessionId, place.project, 'bind', undefined, () => this.bindProject(agent, place.project, place.anchor, source))
      } catch (error: any) {
        const previous = this.binding(sessionId)
        this.ctx.logger('layerfs').warn('session %s: bind failed: %s', sessionId, error?.message ?? error)
        if (place.kind === 'project') {
          this.save({
            ...(previous ?? { sessionId, kind: 'project', anchor: place.anchor, scratch: join(this.scratchAnchor, sessionId), createdAt: Date.now(), updatedAt: Date.now() }),
            // a classified failure (a machine of another build, #92) travels with the words, so the row names it without parsing text
            project: place.project, executionState: 'interrupted', state: 'failed', error: String(error?.message ?? error), failure: error?.failure,
          } as Binding)
        }
        if (strict) throw error
      }
    })
  }

  /**
   * Whether a session may run now: bound, else it throws. At pre-step (a new
   * message) a closed or interrupted context is re-activated; a tool call passes
   * `rebind: false` so access returning mid-turn never restarts execution.
   */
  async ensureBound(agent: any, options: { rebind?: boolean } = {}): Promise<void> {
    const sessionId = String(agent.id)
    // An owner choice in flight decides this step's place; wait for it.
    await this.settled(sessionId)
    const place = this.placeOf(agent.session ?? { id: sessionId })
    // Normal sessions are stock DSH: no LayerFS lock, identity or binding applies.
    if (place.kind === 'folder') return
    // From here on every LayerFS call is this session's host work, so run it in
    // the session's trace context: successful reads fold into its receipt
    // counter (no receipt), writes and refusals keep theirs, and each call
    // names the session's caller and a `host.bind:` tag rather than going untagged as `dsh-admin`.
    const project = this.binding(sessionId)?.project ?? (place.kind === 'project' ? place.project : undefined)
    if (!project) return await this.ensureBoundNow(agent, options)
    await this.hostOperation(sessionId, project, 'bind', undefined, () => this.ensureBoundNow(agent, options))
  }

  /** {@link ensureBound} once the session's place and project are known. */
  private async ensureBoundNow(agent: any, options: { rebind?: boolean } = {}): Promise<void> {
    const sessionId = String(agent.id)
    await this.validateExecutionIdentity(sessionId, { recent: true })
    let b = this.binding(sessionId)
    if (b?.kind === 'shared' && b.parent) b = this.binding(b.parent)
    // A bound session is its Branch: nothing of dsh's has to be running for it (identity passed above).
    if (b?.state === 'bound' && b.branch) { await this.detach(sessionId); return }
    if (options.rebind === false) {
      const owner = b ? this.binding(b.sessionId) : undefined
      throw new CliError('Unavailable', owner?.error ?? 'Project execution is not active. Send a new message to activate it.')
    }
    await this.bindAgent(agent, 'pre-step', true)
  }

  /** When each bound session's identity and readiness last passed (pre-step checks reuse it briefly). */
  private identityChecked?: Map<string, number>

  /**
   * The session's Store, project and latest checkpoint are still its own, and its machine
   * and Store are ready. `recent`: a bound session that passed within `IDENTITY_FRESH_MS`
   * passes again without reads (every agent step of a team run calls this; each check is
   * five Store and machine reads queued behind that Store's other work).
   */
  private async validateExecutionIdentity(sessionId: string, options: { recent?: boolean } = {}): Promise<void> {
    const records = this.records
    let binding = this.binding(sessionId)
    while (binding?.kind === 'shared' && binding.parent) binding = this.binding(binding.parent)
    const id = binding?.sessionId ?? sessionId
    const checked = this.identityChecked ??= new Map()
    const passed = checked.get(id)
    if (options.recent && passed && binding?.state === 'bound' && Date.now() - passed < IDENTITY_FRESH_MS) return
    checked.delete(id)
    try {
      const row = await records.assertSessionIdentity(id)
      if (row) {
        // a PostgreSQL session keeps the machine it was placed on
        const machine = row.kind === 'postgresql' ? (binding?.machine ?? HOST_MACHINE) : (row.machine ?? HOST_MACHINE)
        await this.assertReady(row, machine)
        if (binding?.branch) {
          const latest = [...this.checkpoints(id)].reverse().find((checkpoint) => checkpoint.commit && !checkpoint.error)
          if (latest?.commit) await this.lfs.file.list(row.key, latest.branch ?? binding.branch, '/', { at: latest.commit, limit: 1 }).catch(() => { throw new CliError('CheckpointUnavailable', 'The latest saved file checkpoint is unavailable in this Store. History and checkpoint references are retained; recover that checkpoint before continuing.') })
        }
        if (binding && binding.machine && binding.machine !== machine) this.save({ ...binding, machine, state: 'closed', executionState: 'inactive', mount: undefined, ws: undefined })
      }
      checked.set(id, Date.now())
    } catch (error: any) {
      const message = String(error?.message ?? error)
      const kind = error?.code === 'Unavailable' ? 'availability' : 'blocked'
      const current = binding ? this.binding(binding.sessionId) : undefined
      // A readiness read that fails under host load (a machine status timing out) must
      // not stop a running team: when the session Branch still reads, its Store is up.
      // Keep running; the next check reads again (Quarry v2 FIX-LOG F21).
      if (kind === 'availability' && current?.state === 'bound' && current.project && current.branch
        && await this.lfs.file.list(current.project, current.branch, '/', { limit: 1 }).then(() => true, () => false)) {
        this.ctx.logger('layerfs').warn('session %s: readiness check failed while its Branch reads; keeping execution: %s', current.sessionId, message)
        checked.set(id, Date.now())
        return
      }
      // An active context is deactivated; an inactive one only records why it cannot start.
      // the Store's classified failure (assertReady) travels with its reason, so the row names it without parsing text
      const failure: SessionFailure | undefined = error?.failure
      if (current?.state === 'bound') this.interrupt(current.sessionId, message, kind, failure ? { ...failure, interrupted: true } : undefined)
      else if (current) this.save({ ...current, error: message, failure, interruption: { kind, at: Date.now() } })
      throw error
    }
  }

  /** Whether `dir` is in a scratch folder dsh made for one session other than `self` (`<state>/scratch/<session>`; the Scratch workspace's own folder is none). */
  private privateScratchOf(dir: string, self: string): boolean {
    const here = real(dir)
    const anchor = real(this.scratchAnchor)
    if (!here.startsWith(`${anchor}/`)) return false
    const owner = here.slice(anchor.length + 1).split('/')[0]
    return !!owner && owner !== self
  }

  /** `<state>/scratch/<session>`: a project session's own new scratch folder. */
  private scratchFor(sessionId: string): string {
    const dir = join(this.scratchAnchor, sessionId)
    mkdirSync(dir, { recursive: true })
    return dir
  }

  /**
   * A project session's scratch folder: the one it already has (a folder the
   * user picked, `sessions.scratch`, or one made earlier), else a new folder of
   * its own. The folder it was created in never becomes its scratch.
   */
  private selectedScratch(agent: any, _anchor: string, previous?: Binding): { scratch: string, scratchManaged: boolean } {
    if (previous?.scratch && existsSync(previous.scratch) && statSync(previous.scratch).isDirectory()) return { scratch: previous.scratch, scratchManaged: previous.scratchManaged === true }
    const picked = this.state.read().pending[String(agent.id)]?.scratch
    if (picked && existsSync(picked) && statSync(picked).isDirectory()) return { scratch: picked, scratchManaged: false }
    return { scratch: this.scratchFor(String(agent.id)), scratchManaged: true }
  }

  /** Move the session's working directory: silently before its first turn, with DSH's notice afterwards. */
  private async moveTo(agent: any, dir: string): Promise<void> {
    const wd = this.ctx.workingDirectory
    if (wd.get(agent.session) === dir) return
    const fresh = !agent.session.snapshotEvents(0).some((e: any) => e.type === 'turn/start')
    if (fresh) agent.session.append('working-directory/change', { cwd: dir })
    else await wd.set(agent, dir)
  }

  private async bindShared(agent: any, parent: string, anchor: string, strict: boolean): Promise<void> {
    const sessionId = String(agent.id)
    // A subagent of a subagent follows the root binding.
    let root = this.binding(parent)
    while (root?.kind === 'shared' && root.parent) root = this.binding(root.parent)
    if (!root || root.state !== 'bound' || !(root.mount ?? root.scratch)) {
      if (strict) throw new CliError('Unavailable', 'The parent session\'s LayerFS Workspace is not bound')
      return
    }
    await this.records.migrateProject(agent.session, root.project as string | null)
    this.save({ sessionId, kind: 'shared', anchor, parent: root.sessionId, scratch: root.scratch, project: root.project, mount: root.mount, projectId: this.records.projectIdOf(sessionId), executionState: 'active', state: 'bound', createdAt: Date.now(), updatedAt: Date.now() })
    await this.persistMetadata(sessionId)
    await this.moveTo(agent, root.scratch)
    await this.detach(sessionId)
  }

  private async bindProject(agent: any, project: string, anchor: string, source: string): Promise<void> {
    const sessionId = String(agent.id)
    const header = agent.session.header
    let existing = this.binding(sessionId)
    const records = this.records
    if (!existing && records.ownerOf(sessionId)) {
      const metadata = await records.readSidecar(sessionId)
      if (!metadata?.codeBranch && !this.state.read().pending[sessionId] && agent.session.snapshotEvents(0).some((e: any) => e.type === 'turn/end')) {
        throw new CliError('RecoveryRequired', 'This project conversation has no saved file-context metadata; recover its LayerFS annotations before continuing')
      }
      if (Array.isArray(metadata?.checkpoints)) this.checkpointCache.set(sessionId, metadata.checkpoints)
      if (metadata?.codeBranch) {
        existing = {
          sessionId, kind: 'project', project, anchor, scratch: '', branch: metadata.codeBranch,
          machine: (await this.machineFor(project)) ?? undefined,
          state: 'closed', createdAt: Date.now(), updatedAt: Date.now(),
        }
      }
    }
    if (!existing?.branch && records.ownerOf(sessionId) && !this.state.read().pending[sessionId] && agent.session.snapshotEvents(0).some((e: any) => e.type === 'turn/end')) {
      throw new CliError('RecoveryRequired', 'This conversation has no confirmed saved file context. Recover its annotations before continuing; execution cannot start from the current project files.')
    }
    const selected = this.selectedScratch(agent, anchor, existing)
    const { scratch } = selected
    await records.migrateProject(agent.session, project)
    // The row says Starting while the session's identity and Branch are made ready.
    // This binding is replaced by the same one saved Active below; a failure
    // leaves it Interrupted (bindAgent's catch), never stuck starting. A normal
    // step on a live session returns from ensureBound before reaching this.
    if (existing?.state !== 'bound') {
      this.save({
        ...(existing ?? { sessionId, kind: 'project', project, anchor, ...selected, state: 'closed', createdAt: Date.now(), updatedAt: Date.now() }),
        executionState: 'activating',
      })
    }
    let binding: Binding
    let forkReceipt: string | undefined
    if (existing?.branch) {
      const resolved = await records.assertSessionIdentity(sessionId)
      // A PostgreSQL project has no Store-wide machine: keep the recorded one and
      // never fall back to the host machine. With none recorded (and the identity resolver
      // silent), the project's own row says the kind; then the person picks one.
      const kind = resolved?.kind ?? (existing.machine ? null : ((await this.lfs.project.get(project, { detail: true }))?.engine ?? null))
      const machine = kind === 'postgresql'
        ? existing.machine
        : resolved?.machine ?? existing.machine ?? (resolved ? HOST_MACHINE : undefined)
      if (kind === 'postgresql' && !machine) throw this.unplaced(project)
      binding = { ...existing, ...selected, machine, state: existing.state }
    } else {
      const machine = await this.machineFor(project, existing?.machine ?? this.state.read().pending[sessionId]?.machine)
      // no machine named and none (or several) attached: the person picks one; nothing is guessed
      if (!machine) throw this.unplaced(project)
      const branch = branchOf(sessionId)
      const start = this.forkSource(sessionId, header, project)
      let head: string | undefined
      try {
        ;({ receipt: forkReceipt, head } = await this.tracedFork(sessionId, project, 0, branch, start.branch ?? 'main', start.commit ?? null))
      } catch (error: any) {
        if (!exists(error)) throw error
      }
      binding = {
        sessionId, kind: 'project', project, anchor, ...selected, machine, branch,
        ...(head ? { base: head } : {}),
        state: 'bound', createdAt: existing?.createdAt ?? Date.now(), updatedAt: Date.now(),
        ...(start.session ? { from: { session: start.session, commit: start.commit, turn: start.turn } } : {}),
      }
    }
    // dsh creates no Sandbox or Workspace for a session; one an earlier build made goes now.
    if (binding.sandbox || binding.ws) await this.retireLegacySandbox(binding)
    delete binding.sandbox
    delete binding.ws
    delete binding.mount
    binding.base ??= await this.headOf(project, binding.branch!)
    this.state.update((s) => { delete s.pending[sessionId] })
    binding.state = 'bound'
    binding.executionState = 'active'
    binding.projectId = records.projectIdOf(sessionId)
    delete binding.error
    delete binding.failure
    delete binding.interruption
    this.save(binding)
    if (!this.checkpoints(sessionId).some((c) => !c.inherited)) {
      await this.record(sessionId, {
        kind: 'base', turn: 0, seq: agent.session.seq, endSeq: agent.session.seq, commit: binding.from?.commit ?? binding.base ?? null, branch: binding.branch!,
        changed: 0, at: Date.now(), message: binding.from ? `Forked from turn ${binding.from.turn ?? '?'}` : `Started from ${project}`,
        ...(forkReceipt ? { receipt: forkReceipt } : {}),
      })
    }
    await this.persistMetadata(sessionId)
    await this.selectPreset(agent)
    await this.moveTo(agent, scratch)
    await this.detach(sessionId)
    void source
  }

  /** Where a new session's files start: a pending fork, a DSH fork's checkpoint, or `main`. */
  private forkSource(sessionId: string, header: any, project: string): { branch?: string | null, commit?: string | null, session?: string, turn?: number } {
    const pending = this.state.read().pending[sessionId]
    if (pending && pending.project === project) return { branch: pending.branch, commit: pending.commit, session: pending.session, turn: pending.turn }
    const parent = header.parentSession ? String(header.parentSession) : undefined
    if (!parent || this.binding(parent)?.project !== project) return {}
    const inherited = Number(header.inheritedEventCount ?? this.ctx.sessions.get(sessionId as never)?.inheritedEventCount ?? Infinity)
    return this.startInside(parent, inherited)
  }

  /**
   * Where a fork's files start: the last good checkpoint of `parent` inside the
   * first `inherited` events of its log (a DSH fork copies exactly that prefix),
   * else the parent Branch's start.
   */
  private startInside(parent: string, inherited: number): { branch?: string | null, commit?: string | null, session: string, turn: number } {
    const binding = this.binding(parent)
    const point = this.checkpoints(parent).filter((c) => c.commit && !c.error && (c.endSeq ?? c.seq) < inherited).at(-1)
    if (!point) return { branch: binding?.branch ?? null, commit: binding?.base ?? null, session: parent, turn: 0 }
    return { branch: point.branch, commit: point.commit, session: parent, turn: point.turn }
  }

  /** The session a fork was cut from (its binding's `from`, or its pending placement before the first turn). */
  forkSourceOf(sessionId: string): string | undefined {
    return this.binding(sessionId)?.from?.session ?? this.state.read().pending[sessionId]?.session
  }

  /** A fork's copies of the checkpoints its source made inside the inherited prefix (marked with where they came from). */
  private inheritedCheckpoints(parent: string, inherited: number): Checkpoint[] {
    if (!Number.isFinite(inherited)) return []
    return this.checkpoints(parent)
      .filter((c) => c.commit && !c.error && c.kind !== 'base' && (c.endSeq ?? c.seq) < inherited)
      .map((c) => ({ ...c, inherited: c.inherited ?? parent }))
  }

  /** Give a fork that has no checkpoints yet the ones its conversation inherited. */
  private async seedInherited(child: string, parent: string, inherited: number): Promise<void> {
    if (this.checkpoints(child).length) return
    const list = this.inheritedCheckpoints(parent, inherited)
    if (!list.length) return
    this.checkpointCache.set(child, list)
    await this.persistMetadata(child, list)
  }

  /**
   * The project session a DSH fork was cut from. DSH records no source for an
   * ordinary fork (its header has no `parentSession`, and no event names the
   * cut), but a fork's log starts with exactly `inheritedEventCount` of its
   * source's events: the source is the project session whose log holds the same
   * first and last inherited events. Only a fork that has not run a turn of its
   * own is matched (an older copy that already ran as a folder session stays one).
   * Candidates: live project sessions, and any project session whose scratch
   * folder is the fork's working directory (the copy starts where its source was).
   */
  async forkParentOf(session: any): Promise<string | undefined> {
    const id = String(session?.id ?? '')
    if (!session?.header?.isSeeded || session.header.origin === 'subagent') return undefined
    const inherited = Number(session.inheritedEventCount)
    if (!Number.isSafeInteger(inherited) || inherited <= 0) return undefined
    const own = session.snapshotEvents?.(inherited) ?? []
    if (own.some((e: any) => e?.type === 'turn/start')) return undefined
    const first = session.snapshotEvents?.(0, 1)?.[0]
    const last = session.snapshotEvents?.(inherited - 1, inherited)?.[0]
    if (!first || !last) return undefined
    const cwd = this.ctx.workingDirectory?.get?.(session)
    const here = cwd ? real(cwd) : undefined
    // the source's own folder first: a fork starts in its source's working directory
    // (one realpath per session, not per comparison: a home can hold thousands)
    const owners = Object.values(this.state.read().sessions)
      .filter((b) => b.kind === 'project' && b.project && b.sessionId !== id)
      .map((b) => ({ b, inFolder: !!here && !!b.scratch && real(b.scratch) === here }))
      .sort((a, b) => Number(b.inFolder) - Number(a.inFolder))
    for (const { b: owner, inFolder } of owners) {
      const live = this.ctx.sessions.get(owner.sessionId as never) as any
      let events: readonly any[] | undefined
      if (live?.snapshotEvents) {
        if ((live.seq ?? 0) < inherited) continue
        events = [live.snapshotEvents(0, 1)[0], live.snapshotEvents(inherited - 1, inherited)[0]]
      } else if (inFolder) {
        const local = localPersistence(this.ctx)
        if (typeof local?.open !== 'function') continue
        const reader = await local.open(owner.sessionId, 'read').catch(() => undefined)
        if (!reader) continue
        try {
          const all: readonly any[] = (await reader.read()).events ?? []
          events = [all[0], all[inherited - 1]]
        } catch { continue } finally { await reader.close?.()?.catch?.(() => {}) }
      } else continue
      if (sameEvent(events[0], first) && sameEvent(events[1], last)) return owner.sessionId
    }
    return undefined
  }

  /**
   * Place a new DSH fork of a project session: its own pending placement (the
   * shape checkpoints.branch writes) naming the source's project, machine and the
   * checkpoint the copied conversation ends at, so its first message binds a new
   * Branch forked there with a scratch folder of its own. A fork of a project
   * session that cannot be matched is moved out of its source's scratch folder
   * into a new one of its own, so it can never write into another session's scratch.
   * @returns whether the fork was placed in a project.
   */
  async adoptFork(agent: any): Promise<boolean> {
    const session = agent?.session
    const id = String(agent?.id ?? '')
    if (!session?.header?.isSeeded || this.binding(id) || this.state.read().pending[id] || this.records.ownerOf(id)) return false
    const parent = await this.forkParentOf(session)
    const parentBinding = parent ? this.binding(parent) : undefined
    if (!parent || !parentBinding?.project) {
      // Only a scratch folder dsh made for one session (`<state>/scratch/<session>`) is
      // that session's alone. A folder the person picked as scratch is a folder like
      // any other, possibly a workspace of plain sessions: their forks stay in it.
      const cwd = this.ctx.workingDirectory?.get?.(session)
      if (cwd && this.privateScratchOf(cwd, id)) await this.moveTo(agent, this.scratchFor(id))
      return false
    }
    const project = parentBinding.project
    const start = this.startInside(parent, Number(session.inheritedEventCount))
    this.ensureAnchor(project)
    this.state.update((s) => {
      s.pending[id] ??= { project, ...(parentBinding.machine ? { machine: parentBinding.machine } : {}), branch: start.branch ?? null, commit: start.commit ?? null, session: parent, turn: start.turn }
    })
    // The owner entry lists the fork under its project at once; the first bind writes it again if this read fails.
    await this.records.migrateProject(session, project).catch((error: any) => this.ctx.logger('layerfs').warn('session %s: fork owner not recorded yet: %s', id, error?.message ?? error))
    // Its Trajectory shows the inherited turns' checkpoints, and Fork/Restore can use them.
    await this.seedInherited(id, parent, Number(session.inheritedEventCount)).catch(() => {})
    this.ctx.layerfs.emit('layerfs-session', { sessionId: id })
    return true
  }

  // ------------------------------------------------------------- checkpoints

  /**
   * Record a checkpoint: the session Branch's head now. Agents change files with `file` calls
   * and their own Workspaces' Commits, so the head already holds the turn's work; nothing is
   * saved here. A `turn` checkpoint of a turn that moved nothing records none.
   */
  async checkpoint(sessionId: string, kind: Checkpoint['kind'], turn: number, message: string): Promise<Checkpoint | undefined> {
    const binding = this.binding(sessionId)
    if (!binding || binding.kind !== 'project' || binding.state !== 'bound' || !binding.project || !binding.branch) return undefined
    const session = this.ctx.sessions.get(sessionId as never) as any
    const seq = session?.seq ?? 0
    const branch = binding.branch
    let checkpoint: Checkpoint
    try {
      const head = await this.hostOperation(sessionId, binding.project, 'checkpoint', turn, async () => {
        await this.records.assertSessionIdentity(sessionId)
        return await this.headOf(binding.project!, branch, { timeout_ms: READ_TIMEOUT_MS })
      })
      // what the last checkpoint on this Branch (else the session's start) recorded
      const previous = [...this.checkpoints(sessionId)].reverse().find((c) => c.commit && !c.error && (c.branch ?? branch) === branch)?.commit ?? binding.base ?? null
      if (kind === 'turn' && head && head === previous) return undefined
      const changed = head ? await this.hostOperation(sessionId, binding.project, 'checkpoint', turn, () => this.pathsChanged(binding.project!, previous, head)) : 0
      checkpoint = { kind, turn, seq, commit: head, branch, changed, message, at: Date.now() }
    } catch (error: any) {
      // An unreadable Branch or an uncertain outcome: never retry blindly; the panel shows it.
      checkpoint = { kind, turn, seq, commit: null, branch, changed: 0, message, at: Date.now(), error: errorOf(error) }
    }
    await this.record(sessionId, checkpoint)
    return checkpoint
  }

  /** A Branch's head Commit (or the publication it stands on); null when it names none. */
  private async headOf(project: string, branch: string, options: { timeout_ms?: number } = {}): Promise<string | null> {
    const row: any = await this.lfs.branch.get(project, branch, options)
    return typeof row?.commit === 'string' && row.commit ? row.commit : null
  }

  /** Files that differ between two saved versions (one page, so at most 1000); 1 when unknown. */
  private async pathsChanged(project: string, from: string | null | undefined, to: string): Promise<number> {
    if (!from || from === to) return from ? 0 : 1
    try {
      const page: any = await this.lfs.commit.diff(project, to, { from, limit: 1000, detail: true })
      const files = (page?.items ?? []).filter((item: any) => item?.type !== 'dir').length
      return Math.max(files, page?.items?.length ? 1 : 0)
    } catch { return 1 }
  }

  /** `turn/end` seen: complete the turn's checkpoint with its boundary seq. */
  markTurnEnd(sessionId: string, turn: number, seq: number): void {
    const list = this.checkpoints(sessionId).map((c) => ({ ...c }))
    this.checkpointCache.set(sessionId, list)
    if (!list.some((c) => c.kind === 'turn' && c.turn === turn && c.endSeq === undefined)) return
    for (const c of list) if (c.kind === 'turn' && c.turn === turn && c.endSeq === undefined) c.endSeq = seq
    void this.persistMetadata(sessionId, list).catch((e) => this.ctx.logger('layerfs').warn('persist checkpoint boundary: %s', String(e)))
  }

  /**
   * Restore the session's files to a checkpoint: record where the Branch is, then
   * fork a new session Branch from the checkpoint; the session works on it from here.
   */
  async restore(sessionId: string, commit: string): Promise<Binding> {
    return await this.lane(sessionId, async () => {
      const binding = this.binding(sessionId)
      const pending = this.state.read().pending[sessionId]
      if (!binding && pending) {
        // A fork that has not run yet has no Branch: its files will start at the chosen checkpoint instead.
        const target = this.checkpoints(sessionId).find((c) => c.commit === commit)
        if (!target) throw new CliError('NotFound', 'No such checkpoint in this session')
        this.state.update((s) => { const p = s.pending[sessionId]; if (p) Object.assign(p, { branch: target.branch, commit: target.commit, turn: target.turn }) })
        this.ctx.layerfs.emit('layerfs-session', { sessionId })
        return { sessionId, kind: 'project', project: pending.project, anchor: this.anchorOf(pending.project), scratch: '', state: 'closed', createdAt: Date.now(), updatedAt: Date.now() } as Binding
      }
      if (!binding || binding.kind !== 'project' || !binding.project || !binding.branch) throw new CliError('InvalidInput', 'This session has no LayerFS Branch')
      // A running turn keeps writing (its Workspaces commit to the old Branch, its next
      // calls to the new one) and ends with a checkpoint of whatever that mixes.
      if (this.turnRunning(sessionId)) throw new CliError('Busy', 'This conversation is running a turn. Stop it, then restore.')
      await this.validateExecutionIdentity(sessionId)
      const target = this.checkpoints(sessionId).find((c) => c.commit === commit)
      if (!target) throw new CliError('NotFound', 'No such checkpoint in this session')
      const session = this.ctx.sessions.get(sessionId as never) as any
      if (binding.state === 'bound') {
        const saved = await this.checkpoint(sessionId, 'manual', this.lastTurn(sessionId), 'Saved before restore')
        if (saved?.error) throw new CliError(saved.error.code, saved.error.message)
      }
      const generation = (binding.restores ?? 0) + 1
      const branch = branchOf(sessionId, generation)
      const { receipt, head } = await this.tracedFork(sessionId, binding.project, this.lastTurn(sessionId), branch, target.branch ?? binding.branch ?? 'main', commit)
      // The fork is durable: the binding names the restored branch from here, so a
      // retry forks the next generation (never `Exists`).
      const next: Binding = { ...binding, branch, restores: generation, base: head ?? commit, mount: undefined, ws: undefined, sandbox: undefined, state: 'bound', executionState: 'active', error: undefined, interruption: undefined }
      this.save(next)
      await this.record(sessionId, {
        kind: 'restore', turn: target.turn, seq: session?.seq ?? 0, endSeq: session?.seq ?? 0, commit,
        branch, changed: 0, at: Date.now(), message: `Restored files to ${target.kind === 'base' ? 'the start' : `turn ${target.turn}`}`,
        ...(receipt ? { receipt } : {}),
      })
      const agent = (this.ctx.get('agents' as never) as any)?.get?.(sessionId)
      if (agent) {
        await this.moveTo(agent, next.scratch)
        try {
          const { createUserMessage } = await import('@deepseek-ai/dsh-llm')
          agent.inject(createUserMessage({ content: [{ type: 'text', text: `The project files were restored to the checkpoint of ${target.kind === 'base' ? 'the session start' : `turn ${target.turn}`}. Changes made after it are not on the session Branch ${branch}; Workspaces mounted on the old Branch still show them.` }], source: { kind: 'working-directory' } as never }))
        } catch { /* notice is best effort */ }
      }
      return next
    })
  }

  /** {@link forkAt} as a host operation of `sessionId`: answers the successful fork's receipt id and the new Branch's head. */
  private async tracedFork(sessionId: string, project: string, turn: number, branch: string, from: string, commit: string | null): Promise<{ receipt?: string, head?: string }> {
    let receipt: string | undefined
    const forked = await this.hostOperation(sessionId, project, 'fork', turn, () => this.forkAt(project, branch, from, commit), (invocation) => {
      if (invocation.operation === 'branch.fork' && invocation.outcome === 'success') receipt = invocation.id
    })
    const head = typeof forked.answer?.commit === 'string' ? forked.answer.commit : undefined
    return { ...(receipt ? { receipt } : {}), ...(head ? { head } : {}) }
  }

  /** Fork `branch` at a commit (or base Layer) id: from the branch that holds it, else from `main`. */
  private async forkAt(project: string, branch: string, from: string, commit: string | null): Promise<{ from: string, answer: any }> {
    if (!commit) return { from, answer: await this.lfs.branch.fork(project, branch, from) }
    try {
      return { from, answer: await this.lfs.branch.fork(project, branch, from, { at: commit }) }
    } catch (error: any) {
      if (from === 'main' || exists(error)) throw error
      return { from: 'main', answer: await this.lfs.branch.fork(project, branch, 'main', { at: commit }) }
    }
  }

  /** Whether the session's live log has a turn open (started, not ended). */
  turnRunning(sessionId: string): boolean {
    const session = this.ctx.sessions.get(sessionId as never) as any
    if (!session) return false
    const agents = this.ctx.get?.('agents' as never) as any
    const boundary = typeof agents?.turnBoundaryOf === 'function' ? agents.turnBoundaryOf(session) : undefined
    if (boundary && 'openTurnStartSeq' in boundary) return boundary.openTurnStartSeq !== null && boundary.openTurnStartSeq !== undefined
    let open = false
    for (const e of session.snapshotEvents?.(0) ?? []) {
      if (e?.type === 'turn/start') open = true
      else if (e?.type === 'turn/end') open = false
    }
    return open
  }

  private lastTurn(sessionId: string): number {
    const session = this.ctx.sessions.get(sessionId as never) as any
    let turn = 0
    for (const e of session?.snapshotEvents?.(0) ?? []) if (e.type === 'turn/end' || e.type === 'turn/start') turn = Math.max(turn, Number(e.data?.turn ?? 0))
    return turn
  }

  /**
   * Branch the conversation and its files at a checkpoint: a DSH session fork
   * at the checkpoint's turn end, whose files start from the checkpoint.
   */
  async branchAt(sessionId: string, commit: string | null, turn: number): Promise<{ sessionId: string }> {
    const pending = this.state.read().pending[sessionId]
    const binding: Pick<Binding, 'project' | 'machine'> | undefined = this.binding(sessionId) ?? (pending ? { project: pending.project, ...(pending.machine ? { machine: pending.machine } : {}) } : undefined)
    if (!binding?.project) throw new CliError('InvalidInput', 'This session has no LayerFS project')
    if (this.binding(sessionId)) await this.validateExecutionIdentity(sessionId)
    const target = this.checkpoints(sessionId).find((c) => c.turn === turn && (commit === null || c.commit === commit))
    if (!target) throw new CliError('NotFound', 'No such checkpoint in this session')
    const controller = (this.ctx as any).get?.('sessionController')
    if (!controller?.fork) throw new CliError('Unavailable', 'DSH session forking is not available in this profile')
    const atSeq = target.kind === 'base' ? undefined : target.endSeq
    if (target.kind !== 'base' && atSeq === undefined) throw new CliError('Busy', 'That turn has not ended yet')
    const start = { project: binding.project!, commit: target.kind === 'base' ? (target.commit ?? null) : target.commit, branch: target.branch, session: sessionId, turn: target.turn }
    const title = await this.currentTitle(sessionId)
    const forked = await controller.fork({ sessionId, ...(atSeq !== undefined ? { atSeq } : {}) })
    const child = String(forked.sessionId)
    this.state.update((s) => { s.pending[child] = { ...(s.pending[child] ?? {}), ...start, ...(binding.machine ? { machine: binding.machine } : {}) } })
    await this.records.migrateProject(child, start.project).catch(() => {})
    // Titled as DSH's own Chat fork titles its copy: the source's current title, numbered.
    if (title && typeof controller.rename === 'function') {
      await Promise.resolve(controller.rename({ sessionId: child, title: increasedForkTitle(title) }))
        .catch((error: any) => this.ctx.logger('layerfs').warn('session %s: fork not titled: %s', child, error?.message ?? error))
    }
    // agent/created already gave it the inherited checkpoints (adoptFork); a profile that skipped that gets them here
    await this.seedInherited(child, sessionId, atSeq !== undefined ? atSeq + 1 : 0).catch(() => {})
    this.ctx.layerfs.emit('layerfs-session', { sessionId: child })
    // The fork may already have entered (and bound) its Agent: point its files at the checkpoint.
    await this.lane(child, async () => {
      const bound = this.binding(child)
      if (!bound || bound.kind !== 'project' || !bound.branch) return
      if (bound.from?.session === sessionId && bound.from.turn === target.turn) return
      const branch = branchOf(child, (bound.restores ?? 0) + 1)
      const { receipt, head } = await this.tracedFork(child, start.project, 0, branch, start.branch ?? 'main', start.commit)
      const next: Binding = { ...bound, branch, restores: (bound.restores ?? 0) + 1, base: head ?? start.commit ?? undefined, from: { session: sessionId, commit: start.commit, turn: target.turn }, mount: undefined, ws: undefined, sandbox: undefined, state: 'bound', executionState: 'active', error: undefined, interruption: undefined }
      this.save(next)
      this.state.update((s) => { delete s.pending[child] })
      const baseCheckpoints = [...this.inheritedCheckpoints(sessionId, atSeq !== undefined ? atSeq + 1 : 0), { kind: 'base' as const, turn: 0, seq: 0, endSeq: 0, commit: start.commit ?? next.base ?? null, branch, changed: 0, at: Date.now(), message: `Forked from turn ${target.turn}`, ...(receipt ? { receipt } : {}) }]
      this.checkpointCache.set(child, baseCheckpoints)
      await this.persistMetadata(child, baseCheckpoints)
      const agent = (this.ctx.get('agents' as never) as any)?.get?.(child)
      if (agent) await this.moveTo(agent, next.scratch)
    })
    return { sessionId: child }
  }

  /** A session's current title: its newest `session/title` event (a rename included). */
  async currentTitle(sessionId: string): Promise<string | null> {
    const newest = (events: readonly any[]): string | null => {
      for (let i = events.length - 1; i >= 0; i--) {
        const event = events[i]
        if (event?.type === 'session/title') return realSessionTitle(event.data?.title)
      }
      return null
    }
    const live = this.ctx.sessions.get(sessionId as never) as any
    if (live?.snapshotEvents) return newest(live.snapshotEvents(0))
    const local = localPersistence(this.ctx)
    if (typeof local?.open !== 'function') return null
    const reader = await local.open(sessionId, 'read').catch(() => undefined)
    if (!reader) return null
    try { return newest((await reader.read()).events ?? []) } catch { return null } finally { await reader.close?.()?.catch?.(() => {}) }
  }

  // ------------------------------------------------------------- lifecycle

  /**
   * Deactivate an owner's execution and its subagents' shared bindings: drop the
   * mount and Workspace handles, keep the Sandbox name, branch, checkpoints and
   * ownership. Nothing is closed, saved or replayed; the next message re-activates
   * (re-mounting the retained branch, or recreating a gone Sandbox).
   */
  private interrupt(ownerId: string, reason: string, kind: NonNullable<Binding['interruption']>['kind'], failure?: SessionFailure): void {
    const bindings = this.state.read().sessions
    for (const binding of Object.values(bindings)) {
      if (binding.sessionId !== ownerId && !(binding.kind === 'shared' && binding.parent === ownerId)) continue
      this.save({ ...binding, state: 'closed', executionState: 'interrupted', mount: undefined, ws: undefined, error: reason, failure, interruption: { kind, at: Date.now() } })
    }
  }

  /** How many project conversations this host owns (the setup modal's folder tree). */
  projectCount(): number {
    return this.owners(() => true).length
  }

  /** Owner bindings (not subagents' shared ones) matching `test`. */
  private owners(test: (binding: Binding) => boolean): Binding[] {
    return Object.values(this.state.read().sessions).filter((b) => b.kind === 'project' && test(b))
  }

  /** A confirmed stop invalidates mounts, never conversation ownership.
   * No checkpoint or worker call is possible after its machine has stopped. */
  machinesStopped(machines: readonly string[]): void {
    const stopped = new Set(machines)
    // A stopped machine changes readiness even for a session whose binding is
    // already closed (no save would clear its entry).
    this.clearFreshReads((entry) => stopped.has(entry.machine ?? HOST_MACHINE))
    // Only an earlier build's session ran something of dsh's on its machine (its Sandbox); a
    // session now is its Branch, and its Store's health is watched apart (pollAvailability).
    for (const owner of this.owners((b) => !!b.sandbox && stopped.has(b.machine ?? HOST_MACHINE) && (b.state === 'bound' || !!b.ws))) {
      this.interrupt(owner.sessionId, `Machine ${owner.machine ?? HOST_MACHINE} was stopped. Execution was interrupted; send a new message after it is started again.`, 'availability')
    }
  }

  /** A forced Sandbox close releases only its own execution handles. */
  sandboxClosed(sandbox: string): void {
    for (const owner of this.owners((b) => b.sandbox === sandbox)) {
      this.interrupt(owner.sessionId, 'The session Sandbox was closed. Execution was interrupted; a new message starts it again.', 'sandbox')
    }
  }

  /**
   * One read-only availability pass over the Stores of project conversations.
   * An active conversation whose Store is unavailable or removed is deactivated
   * (`interrupted`); once the Store answers again its stale error is cleared, and
   * execution waits for a new message. Never starts a machine, mounts or replays.
   * Emits `layerfs-availability` when any watched Store's health changes.
   */
  refreshAvailability(): Promise<void> {
    this.availabilityRun ??= this.pollAvailability().finally(() => { this.availabilityRun = undefined })
    return this.availabilityRun
  }

  /** The last observed health of each watched Store. */
  availability(): Record<string, StoreHealth> { return Object.fromEntries(this.storeHealth) }

  /** Whether any conversation needs availability polling (active, or waiting to clear an availability error). */
  watchesAvailability(): boolean {
    return this.owners((b) => !!b.project && (b.state === 'bound' || (b.interruption?.kind === 'availability' && !!b.error))).length > 0
  }

  private async pollAvailability(): Promise<void> {
    const watched = this.owners((b) => !!b.project && (b.state === 'bound' || (b.interruption?.kind === 'availability' && !!b.error)))
    const stores = new Set(watched.map((b) => storeOf(b.project)).filter((s): s is string => !!s))
    if (!stores.size) return
    let rows: any[]
    try { rows = (await this.lfs.store.list({ detail: true }))?.items ?? [] } catch (error: any) {
      // Not knowing is not evidence of loss: never deactivate on a failed list.
      this.ctx.logger('layerfs').warn('availability: store list: %s', String(error?.message ?? error))
      return
    }
    let changed = false
    for (const name of stores) {
      const row = rows.find((r) => r?.store === name)
      let live: any
      // a PostgreSQL Store's server is asked every SERVER_CHECK_MS (`store get --with live`, from this computer); records answer the rest
      const askServer = row?.engine === 'postgresql' && Date.now() - (this.serverChecked.get(name) ?? 0) >= SERVER_CHECK_MS
      if (askServer) {
        this.serverChecked.set(name, Date.now())
        live = await this.lfs.store.get(name, { detail: true, with: ['live'] }).catch(() => undefined)
      }
      const previous = this.storeHealth.get(name)
      let health = classifyStore(row, live)
      // A PostgreSQL verdict holds until the server is asked again.
      if (row?.engine === 'postgresql' && !askServer && previous?.state === 'unavailable' && health.state === 'available') health = previous
      if (previous?.state !== health.state || previous?.reason !== health.reason) {
        changed = true
        // A Store transition invalidates observed readiness for its projects.
        this.clearFreshReads((entry) => storeOf(entry.project) === name)
      }
      this.storeHealth.set(name, health)
      for (const owner of watched) {
        if (storeOf(owner.project) !== name) continue
        if ((health.state === 'unavailable' || health.state === 'removed') && owner.state === 'bound') {
          // Queued behind the session's own work (a bind or save in flight), never blocking the next poll.
          const reason = `${health.reason ?? 'The project Store is unavailable.'} Execution was interrupted; history is retained and a new message re-activates it after access returns.`
          const failure = health.failure ? { ...health.failure, interrupted: true } : undefined
          void this.lane(owner.sessionId, async () => {
            if (this.binding(owner.sessionId)?.state === 'bound') this.interrupt(owner.sessionId, reason, 'availability', failure)
          }).catch((error) => this.ctx.logger('layerfs').warn('availability: interrupt %s: %s', owner.sessionId, String(error?.message ?? error)))
        } else if (health.state === 'available' && owner.state !== 'bound' && owner.interruption?.kind === 'availability' && owner.error) {
          const current = this.binding(owner.sessionId)
          if (current && current.state !== 'bound' && current.interruption?.kind === 'availability') this.save({ ...current, error: undefined, failure: undefined })
        }
      }
    }
    if (changed) this.ctx.layerfs.emit('layerfs-availability', { stores: Object.fromEntries([...stores].map((s) => [s, this.storeHealth.get(s)])) })
  }

  /** The machine and Store a project executes on must be ready now (read-only; starts nothing). */
  private async assertReady(row: { kind?: string | null, machine?: string | null, store: string }, placed?: string | null): Promise<void> {
    const { machine, store: storeName } = this.readyTargets(row, placed)
    // records only (the 2.0 six states): `ready` with no op is ready; anything else is named with its fix
    const status = await this.lfs.machine.get(machine, { detail: true })
    // a worker of another build (a live probe of this build marked it): both builds and the person's Start with this build (#92)
    if (!status?.op && recordOfOtherBuild(status)) throw await outdatedRefusal(this.lfs, machine, status, sealedHash(this.ctx.layerfs.bundle ?? null))
    if ((status?.state ?? 'ready') !== 'ready' || status?.op) {
      throw new CliError('Unavailable', `Machine ${machine} is not ready (${status?.state ?? 'unknown'}${status?.reason ? `: ${status.reason}` : ''}). Start or repair it, then send the message again.`, null, 'refusal', typeof status?.fix === 'string' ? status.fix : null)
    }
    const store = await this.lfs.store.get(storeName, { detail: true })
    const health = classifyStore(store)
    this.storeHealth.set(storeName, health)
    if (health.state !== 'available') {
      throw Object.assign(new CliError('Unavailable', health.reason ?? 'The project Store is not ready. Restore access, then send the message again.'), health.failure ? { failure: health.failure } : {})
    }
  }

  /** Record where the Branch is and deactivate the session; a new message activates it again. */
  async close(sessionId: string, reason: 'idle' | 'user' | 'project-close' = 'user'): Promise<void> {
    await this.lane(sessionId, async () => {
      const binding = this.binding(sessionId)
      if (!binding || binding.kind !== 'project' || binding.state !== 'bound') return
      const saved = await this.checkpoint(sessionId, 'idle', this.lastTurn(sessionId), reason === 'idle' ? 'Saved when the session went idle' : 'Saved before closing')
      if (saved?.error) throw new CliError(saved.error.code, saved.error.message)
      // an earlier build's session Sandbox goes with the close
      if (binding.sandbox || binding.ws) await this.retireLegacySandbox(binding)
      this.save({ ...binding, state: 'closed', executionState: 'inactive', mount: undefined, ws: undefined, sandbox: undefined })
      this.store?.schedule(sessionId, 0)
    })
  }

  /** Forget a binding without deleting the user's selected folder or local history. */
  async forget(sessionId: string): Promise<void> {
    const binding = this.binding(sessionId)
    if (!binding) return
    if (binding.kind === 'project' && binding.sandbox) await this.lfs.sandbox.remove(binding.sandbox, { force: true }).catch(() => {})
    // Scratch is a user-selected folder and may be shared with normal sessions.
    // Even legacy generated scratch can hold evidence; release it separately.
    this.state.update((s) => { delete s.sessions[sessionId]; delete s.pending[sessionId] })
    this.forgetFreshReads(sessionId)
  }

  /** Save and close every session Sandbox of a project (before the project is removed). */
  async closeProject(project: string): Promise<void> {
    for (const b of Object.values(this.state.read().sessions)) {
      if (b.project !== project || b.kind !== 'project') continue
      if (b.state === 'bound') await this.close(b.sessionId, 'project-close').catch(() => {})
      if (b.sandbox) await this.lfs.sandbox.remove(b.sandbox, { force: true }).catch(() => {})
    }
    // Session Sandboxes another DSH on this LayerFS home made (same naming) block removal too.
    // Records layout 4: `--project` lists every Sandbox running a daemon of the project's Store,
    // other projects' sessions included, so only a Sandbox whose Workspaces all come from this
    // project (`workspace list --detail` names each one's) is removed.
    // The Sandboxes for commands of this project's conversations (`run-<id>`, $DSH_LAYERFS_SANDBOX)
    // keep the Store's daemon running after their Workspaces are unmounted, and LayerFS
    // refuses the removal while one runs (`Busy`): they go too, empty or holding only this
    // project's Workspaces.
    const conversations = new Set<string>()
    for (const b of Object.values(this.state.read().sessions)) if (b.project === project && b.kind === 'project') conversations.add(sessionSandboxName(b.sessionId))
    for (const id of this.records.ownedSessionIds(project)) conversations.add(sessionSandboxName(id))
    const listed = await pages((paging) => this.lfs.sandbox.list({ project, ...paging })).catch(() => [] as any[])
    const sessionBoxes = listed.filter((s: any) => typeof s?.sandbox === 'string' && (s.sandbox.startsWith('dsh-') || conversations.has(s.sandbox)))
    if (!sessionBoxes.length) return
    const named = await workspaceProjects(this.lfs)
    for (const s of sessionBoxes) {
      const own = [...named].filter(([ws]) => ws.startsWith(`${s.sandbox}:`))
      const ours = typeof s.project === 'string' ? s.project === project
        : conversations.has(s.sandbox) ? own.every(([, p]) => p === project)
          : own.length > 0 && own.every(([, p]) => p === project)
      if (ours) await this.lfs.sandbox.remove(s.sandbox, { force: true }).catch(() => {})
    }
  }

  /**
   * Whether one conversation has never started: it has no user/assistant
   * message, no title and no turn in its log, and no checkpoint, archive or
   * mirror record. It is also false for a subagent, an imported/seeded session
   * and anything that cannot be verified (a missing log that is not a pending
   * choice), so a caller may only ever delete what this proves blank.
   * `known` lets a caller that already read the snapshot and sidecar pass them
   * in (sessions.list does); without it they are read here.
   *
   * A read is not usage: the sidecar's receipt counter also folds the draft's
   * own placement/identity reads (`project.get`, `branch.list`, `machine.get`,
   * `store.get`), so it is deliberately not consulted. Content in the log (a
   * message, turn or title event) or a title/checkpoint/archive record starts
   * the conversation and keeps it.
   */
  async neverStarted(sessionId: string, known: NeverStartedKnown = {}): Promise<boolean> {
    const state = this.state.read()
    const binding = state.sessions[sessionId]
    // A subagent, a fork, or anything with a checkpoint/mirror record has history that is not this cleanup's.
    if (binding?.kind === 'shared' || binding?.from || binding?.base || this.checkpoints(sessionId).length || state.mirror[sessionId]) return false
    const records = this.records
    // DSH's log; never imports on a miss.
    const local = localPersistence(this.ctx)
    // A read that fails is not a miss: what cannot be read cannot be proven
    // blank, so it stays (when in doubt, skip).
    let unreadable = false
    const unread = (): undefined => { unreadable = true; return undefined }
    const snapshot = 'snapshot' in known ? known.snapshot : await local?.stat?.(sessionId).catch(unread)
    if (snapshot?.header?.origin === 'subagent' || snapshot?.header?.isSeeded === true) return false
    const sidecar = 'sidecar' in known ? known.sidecar : await records.readSidecar(sessionId, { cached: true }).catch(unread)
    if (unreadable) return false
    // Receipts are not consulted: `sidecar.receipts.readsTotal` counts the
    // draft's own placement reads and is kept for the trajectory's OBSERVATION.
    if (realSessionTitle(sidecar?.title) !== null || sidecar?.archive?.count || sidecar?.checkpoints?.length || sidecar?.invocations?.length) return false
    // A pending choice with no log yet has nothing to keep; any other missing
    // log cannot be verified and stays (when in doubt, skip).
    if (!snapshot) return state.pending[sessionId] !== undefined
    // The header cache's event count is a cheap reject: a log past the blank
    // bound is a conversation, and is not opened here.
    if (Number(snapshot.eventCount) > BLANK_EVENTS_MAX) return false
    const live = (this.ctx.get?.('sessions' as never) as any)?.get?.(sessionId as never) as any
    if (live) return neverStartedLog(live.snapshotEvents?.(0) ?? [])
    // A draft's log is a handful of metadata lines: read only the short prefix
    // that can still prove blank (the list already has the snapshot/sidecar).
    const reader = await local?.open?.(sessionId, 'read').catch(() => undefined)
    if (!reader) return false
    try {
      const read = await reader.read(0, BLANK_EVENTS_MAX + 1)
      return neverStartedLog(read?.events ?? [])
    } catch { return false } finally { await reader.close?.().catch(() => {}) }
  }

  /**
   * Delete this home's conversations that never started (an empty New Session
   * that was placed in a project but never received a message). A candidate is
   * pending (or bound) and proven blank by {@link neverStarted}; the current
   * selection and every loaded conversation are always kept. An id the person
   * archived in DSH is never a draft to prune, and `exclude` keeps further ids
   * for a caller that already knows them. `dryRun` defaults to true, so only
   * `{ dryRun: false }` deletes; a real run deletes each candidate through the
   * records service (the same path a conversation's Delete uses: DSH archives a log, records go),
   * its binding/pending choice and checkpoint/mirror rows, and emits one
   * `layerfs-session {deleted: true}` per id. Safe to re-run: a second run finds
   * no candidates.
   *
   * Only an array at `workspaceRegistry.archivedSessionIds` proves the archive
   * set; a missing field means **unknown**, not empty. A dry run still answers
   * (with `archiveKnown: false`) so an operator can inspect the candidates, but
   * a real run refuses: without the set, an archived draft looks like a draft.
   * @returns the candidates the scan proved blank, the ids actually deleted,
   * and whether the host could name DSH's archive set.
   */
  async pruneNeverStarted(options: { dryRun?: boolean, project?: string, current?: string | readonly string[], exclude?: string | readonly string[] } = {}): Promise<{ candidates: string[], deleted: string[], archiveKnown: boolean }> {
    const state = this.state.read()
    const only = typeof options.project === 'string' && options.project ? options.project : undefined
    const current = new Set<string>(Array.isArray(options.current) ? options.current : options.current ? [options.current] : [])
    // Archived conversations are an explicit keep, not drafts: the person put
    // them in DSH's archive. `exclude` is the caller's own keep list for an id
    // that is not archived (the CLI's --exclude).
    const claimed = (this.ctx.workspaceRegistry as any)?.archivedSessionIds
    const archiveKnown = Array.isArray(claimed)
    if (options.dryRun === false && !archiveKnown) {
      throw new CliError('InvalidInput',
        'Refusing to delete: this host cannot verify DSH\'s archived conversations (workspaceRegistry.archivedSessionIds is not available), so an archived draft could be mistaken for a candidate. Nothing was deleted; a dry run still lists candidates. Restart DSH to apply.',
        { archiveKnown: false, reason: 'archive-unknown' }, 'refusal',
        'Restart DSH so the host exposes workspaceRegistry.archivedSessionIds, then run again with dryRun: false')
    }
    const archived = new Set<string>(archiveKnown ? claimed : [])
    const exclude = new Set<string>([...archived, ...(Array.isArray(options.exclude) ? options.exclude : options.exclude ? [options.exclude] : [])])
    const catalog = this.ctx.get?.('sessions' as never) as any
    const candidates: string[] = []
    for (const id of [...new Set([...Object.keys(state.pending), ...Object.keys(state.sessions)])].sort()) {
      const project = state.pending[id]?.project ?? state.sessions[id]?.project
      if (only && project !== only) continue
      // The conversation open under a cursor never vanishes; nor does one that is loaded and may be running, archived, or explicitly excluded.
      if (current.has(id) || exclude.has(id) || catalog?.get?.(id as never)) continue
      if (await this.neverStarted(id).catch(() => false)) candidates.push(id)
    }
    if (options.dryRun !== false || !candidates.length) return { candidates, deleted: [], archiveKnown }
    const records = this.records
    // Each candidate is checked again and deleted inside its own lane, after
    // its in-flight work (a bind, a choice): the scan above awaited I/O per
    // session, so a draft the person opened or wrote to since then is kept.
    // Candidates are never loaded, so no activity is stopped and nothing is
    // archived first.
    const deleted: string[] = []
    const projects = new Set<string>()
    for (const id of candidates) {
      const removed = await this.lane(id, async () => {
        if (catalog?.get?.(id as never)) return false
        if (!(await this.neverStarted(id).catch(() => false))) return false
        const binding = this.state.read().sessions[id]
        const project = this.state.read().pending[id]?.project ?? binding?.project
        await records.deleteSessions([id])
        this.store?.forget(id)
        this.state.update((s) => { delete s.sessions[id]; delete s.checkpoints[id]; delete s.mirror[id]; delete s.pending[id]; this.checkpointCache.delete(id) })
        this.forgetFreshReads(id)
        if (project) projects.add(project)
        // The log is gone first, so the slow Sandbox removal cannot widen the
        // window in which the draft could start.
        if (binding?.kind === 'project' && binding.sandbox) {
          try { await this.lfs.sandbox.remove(binding.sandbox, { force: true }) } catch { /* an empty Sandbox may already be gone */ }
        }
        return true
      })
      if (removed) deleted.push(id)
    }
    for (const id of deleted) this.ctx.layerfs.emit('layerfs-session', { sessionId: id, deleted: true })
    for (const project of projects) this.ctx.layerfs.emit('layerfs-workspaces-changed', { project })
    return { candidates, deleted, archiveKnown }
  }

  /**
   * Delete one project's conversations on this DSH (the sidebar's Remove):
   * every conversation routed, bound or pending to it. With a project identity
   * a conversation belongs by that identity (a renamed project's old address
   * included), and by address only when it records no identity, so a
   * different project that reused the address keeps its conversations. The
   * project itself (files, Branches, Store) is not touched; the deletion is
   * {@link deleteConversations}'s.
   * @returns the deleted session ids.
   */
  async deleteConversationsOfProject(project: string, projectId?: string): Promise<string[]> {
    const records = this.records
    const state = this.state.read()
    const found = new Map<string, string>()
    const mine = (id: string, key: string) => {
      const recorded = projectId ? records.projectIdOf(id) as string | undefined : undefined
      return recorded ? recorded === projectId : key === project
    }
    for (const id of records.ownedSessionIds() ?? []) {
      const key = records.ownerOf(id)?.project
      if (key && mine(id, key)) found.set(id, key)
    }
    for (const b of Object.values(state.sessions)) if (b.project && (b.kind === 'project' || b.kind === 'shared') && mine(b.sessionId, b.project)) found.set(b.sessionId, b.project)
    for (const [id, p] of Object.entries(state.pending)) if (p.project && mine(id, p.project)) found.set(id, p.project)
    return this.deleteConversations([...found].map(([id, key]) => ({ id, project: key })).sort((a, b) => a.id.localeCompare(b.id)))
  }

  /**
   * Delete one project conversation on this DSH (a conversation row's Delete),
   * as {@link deleteConversationsOfProject} does. A conversation that is not a
   * LayerFS project's is refused: DSH's own conversations are DSH's to delete.
   * @returns the deleted session ids (this one).
   */
  async deleteConversation(id: string): Promise<string[]> {
    const records = this.records
    const state = this.state.read()
    const binding = state.sessions[id]
    const project = (binding && (binding.kind === 'project' || binding.kind === 'shared') ? binding.project : undefined)
      ?? state.pending[id]?.project ?? records.ownerOf(id)?.project as string | undefined
    if (!project) throw new CliError('NotFound', `Conversation ${id} is not a LayerFS project conversation on this DSH`)
    return this.deleteConversations([{ id, project }])
  }

  /**
   * A loaded session is archived with its activity stopped first, through DSH's
   * workspace registry, so it cannot start another turn; then its log, owner
   * route, binding, checkpoints and store progress are removed. Sandboxes are
   * force-closed; project files and the copies archived inside Stores are not
   * touched (a deletion record keeps store sync from importing them back).
   * @returns the deleted session ids.
   */
  private async deleteConversations(targets: readonly { id: string, project: string }[]): Promise<string[]> {
    if (!targets.length) return []
    const ids = targets.map((t) => t.id)
    for (const id of ids) {
      if (!this.ctx.sessions.get(id as never)) continue
      await this.ctx.workspaceRegistry.archiveSession(id as never, { stopActivity: true }).catch((error: any) => {
        this.ctx.logger('layerfs').warn('delete: could not stop session %s: %s', id, String(error?.message ?? error))
      })
    }
    await Promise.all(ids.map((id) => this.lane(id, async () => {})))
    for (const id of ids) {
      const binding = this.binding(id)
      if (binding?.kind === 'project' && binding.sandbox) await this.lfs.sandbox.remove(binding.sandbox, { force: true }).catch(() => {})
      this.store?.forget(id)
    }
    await this.removeConversationSandboxes(ids.filter((id) => this.binding(id)?.kind !== 'shared'))
    const records = this.records
    await records.deleteSessions(ids)
    this.state.update((s) => { for (const id of ids) { delete s.sessions[id]; delete s.checkpoints[id]; delete s.mirror[id]; delete s.pending[id]; this.checkpointCache.delete(id) } })
    for (const id of ids) this.forgetFreshReads(id)
    for (const id of ids) this.ctx.layerfs.emit('layerfs-session', { sessionId: id, deleted: true })
    for (const project of new Set(targets.map((t) => t.project))) this.ctx.layerfs.emit('layerfs-workspaces-changed', { project })
    return ids
  }

  /**
   * The Sandboxes for commands (`$DSH_LAYERFS_SANDBOX`, {@link sessionSandboxName}) of
   * deleted conversations: kept for a conversation's whole life, so they go with it.
   * One listing finds which exist; each goes without `force`, so a Workspace still
   * mounted there (uncommitted work) keeps its Sandbox. A refusal or a failed read
   * leaves them (the Sandboxes page still lists them).
   */
  private async removeConversationSandboxes(ids: readonly string[]): Promise<void> {
    if (!ids.length) return
    const wanted = new Set(ids.map(sessionSandboxName))
    const listed = await pages((paging) => this.lfs.sandbox.list(paging)).catch(() => [] as any[])
    for (const row of listed) {
      const name = typeof row?.sandbox === 'string' ? row.sandbox : undefined
      if (name && wanted.has(name)) await this.lfs.sandbox.remove(name).catch((error: any) => this.ctx.logger('layerfs').warn('delete: Sandbox %s kept: %s', name, error?.message ?? error))
    }
  }

  /** Removal invalidates execution, not conversation ownership or checkpoints. */
  async forgetProject(project: string): Promise<void> {
    for (const binding of Object.values(this.state.read().sessions)) if (binding.project === project) {
      this.save({ ...binding, state: 'failed', executionState: 'interrupted', mount: undefined, ws: undefined,
        error: 'The project was removed. Conversation history and checkpoint references are retained.', interruption: { kind: 'removed', at: Date.now() } })
    }
    this.ctx.layerfs.emit('layerfs-workspaces-changed', { project })
  }

  /**
   * Everything the session panel shows. `observe` (every poll and
   * effect-driven read from the views) changes nothing: a refused machine,
   * Store or Workspace check is answered as unavailable, but the binding is
   * neither interrupted nor saved; that stays with an explicit action or the
   * host's own availability poll.
   *
   * An observed read is cheap when nothing moved: a successful identity check
   * stands for OBSERVED_IDENTITY_MS since the poll that last used it (and at
   * most OBSERVED_IDENTITY_FULL_MS since it was read), machine and Store
   * readiness for OBSERVED_READY_MS since the poll that last used it (and at
   * most OBSERVED_READY_FULL_MS since it was read), and an answer whose local
   * revision is unchanged (inside OBSERVED_MEMO_MS) is returned with no CLI call
   * at all. Every other observed read still reads the Workspace status and the
   * mount, so the unsaved count and a lost mount stay current. `debug` adds
   * `timing`, the per-step split.
   */
  async view(sessionId: string, options: { observe?: boolean, debug?: boolean } = {}): Promise<SessionView> {
    // The panel polls and effect reads are the session's own host work: every
    // LayerFS call below runs in its trace context, so a successful poll folds
    // into that session's counter (and names its caller with a `host.view:` tag)
    // instead of disappearing as an untagged host call. A session with no
    // project (a plain folder or a not-yet-placed draft) makes no project call.
    const binding = this.binding(sessionId)
    const effective = binding?.kind === 'shared' && binding.parent ? this.binding(binding.parent) ?? binding : binding
    const project = effective?.project ?? this.placeOfId(sessionId)?.project
    if (!project) return this.viewNow(sessionId, options)
    return await this.hostOperation(sessionId, project, 'view', undefined, () => this.viewNow(sessionId, options))
  }

  /** {@link view} in the session's trace context (see there). */
  private async viewNow(sessionId: string, options: { observe?: boolean, debug?: boolean } = {}): Promise<SessionView> {
    const observe = options.observe === true
    const profile = options.debug === true
      ? { at: performance.now(), phases: {} as Record<string, number>, calls: { identity: 0, readiness: 0, status: 0 }, memo: false }
      : undefined
    /** Time one awaited step into the opt-in phase split. */
    const time = async <T,>(name: string, run: () => Promise<T> | T): Promise<T> => {
      if (!profile) return await run()
      const at = performance.now()
      try { return await run() } finally { profile.phases[name] = +((profile.phases[name] ?? 0) + (performance.now() - at)).toFixed(1) }
    }
    const timing = (): SessionViewTiming | undefined => {
      if (!profile) return undefined
      const total = +(performance.now() - profile.at).toFixed(1)
      if (profile.memo) return { phases: { total }, calls: { identity: 0, readiness: 0, status: 0 }, memo: true }
      const named = Object.values(profile.phases).reduce((sum, ms) => sum + ms, 0)
      return { phases: { ...profile.phases, total, other: +Math.max(0, total - named).toFixed(1) }, calls: profile.calls, memo: false }
    }
    let binding = this.binding(sessionId) ?? null
    let effective = binding
    if (binding?.kind === 'shared' && binding.parent) effective = this.binding(binding.parent) ?? binding
    const records = this.records
    const ownerId = effective?.sessionId ?? sessionId
    // The cheap path first: while this session's own revision holds, the last
    // answer still stands, and answering it costs no CLI call at all. Memos are
    // only kept for a placed session (an archived row has no local binding).
    if (observe && binding?.project) {
      const kept = this.observedAnswers?.get(sessionId)
      if (kept && kept.revision === this.observedRevision(sessionId, ownerId, effective) && Date.now() - kept.at < OBSERVED_MEMO_MS) {
        if (profile) profile.memo = true
        return profile ? { ...kept.view, timing: timing() } : kept.view
      }
    }
    let archivedCheckpoints: Checkpoint[] = []
    if (!effective) {
      const project = this.placeOfId(sessionId)?.project
      if (project) {
        const metadata = await records.readSidecar(sessionId).catch(() => undefined)
        archivedCheckpoints = metadata?.checkpoints ?? []
        effective = { sessionId, kind: 'project', project, projectId: records.projectIdOf(sessionId), branch: metadata?.codeBranch,
          anchor: this.anchorOf(project), scratch: '', state: 'closed', executionState: 'inactive', createdAt: 0, updatedAt: 0 }
      }
    }
    let available = true
    let reason: string | undefined
    let refusal: string | undefined
    try {
      // Observed reads (the views' polls) reuse a successful identity check and a
      // successful readiness check; a refusal is never cached, and the
      // non-observe path always reads afresh.
      if (observe) {
        let row = this.observedIdentity(ownerId, effective)
        if (!row) {
          row = await time('identity', () => records.assertSessionIdentity(ownerId))
          if (row) {
            if (profile) profile.calls.identity = 2
            this.rememberObservedIdentity(ownerId, effective, row)
          }
        }
        if (row && !this.observedReadiness(ownerId, effective, row)) {
          await time('readiness', () => this.assertReady(row!, effective?.machine))
          if (profile) profile.calls.readiness = 2
          this.rememberObservedReadiness(ownerId, effective, row)
        }
      } else {
        const row = await records.assertSessionIdentity(ownerId)
        if (row) await this.assertReady(row, effective?.machine)
      }
    } catch (error: any) {
      available = false
      reason = String(error?.message ?? error)
      refusal = error?.code
      // A refusal is never cached: the next observed read checks identity and
      // readiness again, and no older answer may stand in for this one.
      if (observe) { this.freshIdentity?.delete(ownerId); this.freshReadiness?.delete(ownerId); this.observedAnswers?.delete(sessionId) }
    }
    let status: unknown = null
    if (available && effective?.kind === 'project' && effective.state === 'bound' && effective.ws) {
      const ws = effective.ws
      if (profile) profile.calls.status = 1
      status = await time('status', () => this.lfs.workspace.status(ws, { detail: true }).catch((error: any) => {
        available = false
        reason = String(error?.message ?? error)
        refusal = error?.code
        // A failed status is never answered from an older successful memo.
        this.observedAnswers?.delete(sessionId)
        return { error: errorOf(error) }
      }))
    }
    const stored = effective && !observe ? this.binding(effective.sessionId) : undefined
    if (!available && stored?.state === 'bound') {
      // Same deactivation as the background poll: the panel just noticed first.
      this.interrupt(stored.sessionId, reason ?? 'The project is unavailable.', refusal === 'Unavailable' ? 'availability' : 'blocked')
    } else if (available && stored && stored.state !== 'bound' && stored.interruption?.kind === 'availability' && stored.error) {
      // Access returned: availability changes, execution still waits for a new message.
      this.save({ ...stored, error: undefined })
    }
    if (stored) {
      effective = this.binding(stored.sessionId) ?? effective
      binding = this.binding(sessionId) ?? binding
    }
    const project = effective?.project ?? this.placeOfId(sessionId)?.project ?? null
    const live = this.ctx.sessions?.get?.(sessionId as never) as any
    const snapshot = project ? await localPersistence(this.ctx)?.stat(sessionId) : undefined
    const mirror = effective ? this.state.read().mirror[effective.sessionId] ?? null : null
    const view: SessionView = {
      sessionId,
      // A new object: the persisted binding never gains these fields.
      binding: effective ? { ...effective, ...branchFields(effective.sessionId, effective.branch) } : null,
      checkpoints: effective ? this.checkpoints(effective.sessionId).length ? this.checkpoints(effective.sessionId) : archivedCheckpoints : [],
      project,
      execution: project ? { state: effective?.executionState ?? (effective?.state === 'bound' ? 'active' : effective?.state === 'failed' ? 'interrupted' : 'inactive'), available, reason, projectId: records.projectIdOf(sessionId) } : undefined,
      status,
      mirror,
      archive: project ? {
        localCount: live ? live.snapshotEvents(0).length : snapshot?.eventCount ?? 0,
        savedCount: mirror?.count ?? 0,
        ...(mirror ? { updatedAt: mirror.updatedAt, ...(mirror.error ? { error: mirror.error } : {}) } : {}),
      } : null,
    }
    // A successful observed answer stands while its revision holds: the revision
    // is read again now, after the awaits, so a state change during the read is
    // never answered stale.
    if (observe && available && binding?.project) {
      const kept = (this.observedAnswers ??= new Map())
      kept.set(sessionId, { at: Date.now(), revision: this.observedRevision(sessionId, ownerId, effective), ownerId, project: effective?.project ?? project ?? '', machine: effective?.machine, view })
      while (kept.size > 256) kept.delete(kept.keys().next().value!)
    }
    return profile ? { ...view, timing: timing() } : view
  }
}
