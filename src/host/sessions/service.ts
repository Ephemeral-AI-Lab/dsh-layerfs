/**
 * Sessions bind LayerFS projects by use (docs/specs/sessions-bind-by-use.md).
 *
 * Every conversation is an ordinary DSH session: it belongs to a DSH workspace,
 * runs whatever preset the person picks and keeps DSH's own tools. A session is
 * bound to every LayerFS project its own traced calls used (bindings.ts): the
 * record is `<state>/sessions/<root>/projects.json`, derived from the receipts
 * and rebuildable from them. A subagent's calls bind its root.
 *
 * Checkpoints (§7): at the end of each main-agent turn, every Branch the
 * session's callers wrote in that turn is recorded with its head; restoring an
 * entry forks `<branch>.r<n>` from that head and never moves the original.
 *
 * What a project session of an earlier build left (its binding in
 * `state.json`, its owner, its single-project checkpoints) is read as a session
 * bound to that project with its `dsh.<session>` Branches (§9); nothing of it
 * is removed. The session store (store.ts) still archives those sessions.
 */
import { Service, type Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-workspace'
import type {} from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-agent'
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { CliError, pages, READ_TIMEOUT_MS, sandboxWorkspaces, type Lfs } from '../layerfs/cli.ts'
import { JsonFile } from '../service.ts'
import { initialState, type Binding, type Checkpoint, type CheckpointEntry, type SessionsState } from './state.ts'
import type { SessionStore } from './store.ts'
import { localPersistence, SessionRecords } from './records.ts'
import { withTraceContext, type Invocation } from '../layerfs/tracing.ts'
import { callerFor, callerTreePrefix } from '../layerfs/caller.ts'
import { classifyStore, storeOf, type StoreHealth } from './availability.ts'
import { branchFields, type BranchFields } from '../../shared/session-branch.ts'
import { workspaceProjects } from '../layerfs/sandbox-records.ts'
import { operationOf, receiptOfTag, type CallLine } from '../../shared/logs.ts'
import { readCalls } from '../logs/source.ts'
import {
  applyBranch, applyMention, applyReceipt, checkpointOf, emptyRecord, firstBound, isProjectName, lastRecordedHead, legacyRecord,
  mentionedNames, mergeRecords, normalizeCheckpoint, orderedProjects, readRecord, rebuildRecord, restoreName, sameRecord,
  type LegacySession, type ProjectEntry, type ProjectsRecord, type ReceiptLike, type SessionProjects,
} from './bindings.ts'

/** The Scratch folder's README (`<state>/scratch`). */
const SCRATCH_README = `# Scratch

The DSH x LayerFS Scratch folder: a plain folder workspace for sessions that
need no folder of their own.
`

/**
 * How often the availability poll asks a watched PostgreSQL Store's server
 * itself (`store get --with live`).
 */
export const SERVER_CHECK_MS = 5 * 60_000
/** How long a Store's last health answers `session.projects` before it is read again. */
export const HEALTH_FRESH_MS = 60_000
/** `layerfs-session {projects: true}` events per root session: at most one per this long. */
export const PROJECTS_EVENT_MS = 500
/** How long a session's projects record stays watched for Store health after it was last used. */
const WATCH_MS = 30 * 60_000
/** Receipt ids remembered per root session, so a receipt seen twice binds once. */
const SEEN_RECEIPTS = 4096

declare module '@deepseek-ai/cordis' {
  interface Context {
    layerfsSessions: LayerfsSessions
  }
}

/** Names LayerFS accepts for branches and sandboxes, derived from a session id. */
const compact = (sessionId: string) => sessionId.replace(/^session-/, '').replace(/[^A-Za-z0-9]/g, '').toLowerCase()
/** The session Branch an earlier build made (`dsh.<id>`, `.r<N>` after a restore): read only, for migration. */
export const branchOf = (sessionId: string, generation = 0) => `dsh.${compact(sessionId)}${generation ? `.r${generation}` : ''}`
/** The session Sandbox an earlier build made for each session (`dsh-<id>`, its Workspace `main`): only retired now. */
export const sandboxOf = (sessionId: string) => `dsh-${compact(sessionId).slice(0, 20)}`
/** The Sandbox for commands an earlier build told each conversation to use (`run-<id>`): only cleaned up with its project. */
const legacyRunSandbox = (sessionId: string) => `run-${compact(sessionId).slice(0, 12)}`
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

/** The binding `session.state` describes: the session's FIRST bound project (back-compat for one-project readers). */
export type ViewBinding = Binding & BranchFields

/** The state a session panel shows. */
export interface SessionView {
  /** The root session (a subagent answers its root's). */
  readonly sessionId: string
  readonly binding: ViewBinding | null
  readonly checkpoints: readonly Checkpoint[]
  /** The first bound project, or null. */
  readonly project: string | null
  /** Every project the session is bound to or mentioned (as `session.projects` answers). */
  readonly projects: readonly ProjectEntry[]
  readonly status: unknown
  readonly mirror: unknown
  readonly execution?: { state: 'inactive' | 'activating' | 'active' | 'interrupted', available: boolean, reason?: string, projectId?: string }
  readonly archive: { localCount: number, savedCount: number, updatedAt?: number, error?: string } | null
}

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

/** A call log line as the receipt fields binding reads (a rebuild from LayerFS's own log). */
export function receiptOfLine(line: CallLine): ReceiptLike {
  const tag = typeof line.tag === 'string' ? line.tag : undefined
  const words = line.argv ?? []
  const named = ['file', 'branch', 'commit', 'project', 'workspace'].includes(words[0] ?? '') && isProjectName(words[2]) ? words[2] : undefined
  return {
    id: receiptOfTag(tag) ?? `${line.at}:${words.join(' ')}`,
    origin: tag && !tag.startsWith('host.') ? 'tool' : 'host',
    project: typeof line.project === 'string' && line.project ? line.project : named,
    operation: operationOf(words),
    outcome: line.outcome === 'ok' ? 'success' : line.outcome === 'Unknown' ? 'unknown' : 'refusal',
    argv: words, tag, caller: line.caller, workspace: line.workspace, at: line.at,
  }
}

export class LayerfsSessions extends Service {
  static inject = ['layerfs', 'layerfsRecords', 'layerfsRemote', 'workspaceRegistry', 'sessions']
  readonly state: JsonFile<SessionsState>
  /** One operation at a time per session (a binding change, checkpoint, restore). */
  private readonly lanes = new Map<string, Promise<unknown>>()
  /** The LayerFS session store (archive, discover, import), while the sessions area is up. */
  store: SessionStore | undefined
  private healthMap?: Map<string, StoreHealth>
  private healthAtMap?: Map<string, number>
  private serverCheckedMap?: Map<string, number>
  /** Last observed health of each Store a bound project is in (read-only polling). */
  private get storeHealth(): Map<string, StoreHealth> { return (this.healthMap ??= new Map()) }
  /** When each Store's health was last read. */
  private get healthAt(): Map<string, number> { return (this.healthAtMap ??= new Map()) }
  /** When each PostgreSQL Store's server was last asked (one connection per ask). */
  private get serverChecked(): Map<string, number> { return (this.serverCheckedMap ??= new Map()) }
  private availabilityRun: Promise<void> | undefined

  constructor(ctx: Context) {
    super(ctx, 'layerfsSessions')
    this.state = new JsonFile(join(ctx.layerfs.state, 'sessions', 'state.json'), initialState)
  }

  get lfs(): Lfs { return this.ctx.layerfs.lfs }
  /** A session's LayerFS records, by session id (stateless: built per use, so a swapped ctx is honoured). */
  get records(): SessionRecords { return new SessionRecords(this.ctx) }

  /** Serialize work per session. */
  lane<T>(sessionId: string, run: () => Promise<T>): Promise<T> {
    const next = (this.lanes.get(sessionId) ?? Promise.resolve()).then(run, run)
    this.lanes.set(sessionId, next.catch(() => {}))
    return next
  }

  /** Wait until the session's queued operations finish. */
  async settled(sessionId: string): Promise<void> {
    let current: Promise<unknown> | undefined
    while ((current = this.lanes.get(sessionId))) {
      await current
      if (this.lanes.get(sessionId) === current) return
    }
  }

  // ------------------------------------------------------------- workspaces

  get scratchAnchor(): string { return join(this.ctx.layerfs.state, 'scratch') }

  private writeAnchor(dir: string, text: string): void {
    mkdirSync(dir, { recursive: true })
    const readme = join(dir, 'README.md')
    if (!existsSync(readme) || readFileSync(readme, 'utf8') !== text) writeFileSync(readme, text)
  }

  /**
   * Record a project this install keeps conversations of (`state.projects`: the
   * projects the session store syncs and an open-by-id searches).
   */
  ensureAnchor(project: string): string {
    const [store, name] = project.split('/')
    if (!store || !name || project.split('/').length !== 2) throw new CliError('InvalidInput', `Not a project key: ${project}`)
    const anchor = this.scratchAnchor
    this.writeAnchor(anchor, SCRATCH_README)
    this.state.update((s) => { s.projects[project] ??= { project, anchor, createdAt: Date.now() } })
    return anchor
  }

  /** Ensure the Scratch workspace: a plain folder workspace. */
  async ensureScratchWorkspace(): Promise<{ workspaceId: string, anchor: string }> {
    const anchor = this.scratchAnchor
    this.writeAnchor(anchor, SCRATCH_README)
    const workspace = await this.ctx.workspaceRegistry.create(anchor, 'Scratch')
    if (workspace.title !== 'Scratch') await workspace.setTitle('Scratch')
    return { workspaceId: String(workspace.id), anchor }
  }

  /** List a session under a DSH workspace (DSH checks the folder). Never throws. */
  async attach(workspaceId: string | undefined, sessionId: string): Promise<void> {
    if (!workspaceId) return
    try {
      await this.ctx.workspaceRegistry.get(workspaceId as never)?.attachSession(sessionId as never)
    } catch (error: any) {
      this.ctx.logger('layerfs').warn('session %s not listed in workspace %s: %s', sessionId, workspaceId, error?.message ?? error)
    }
  }

  /**
   * Put project sessions an earlier build took out of DSH's workspace list back
   * (§9): each into the workspace of the folder it was opened in, the Scratch
   * workspace when it was opened in the Scratch folder. A subagent, an archived
   * conversation and one already listed are left as they are; a session whose
   * folder no workspace takes stays unlisted (its folder or workspace is gone).
   * @returns the ids put back.
   */
  async unhide(ids: Iterable<string>): Promise<string[]> {
    const registry = this.ctx.workspaceRegistry as any
    const archived = new Set<string>(Array.isArray(registry?.archivedSessionIds) ? registry.archivedSessionIds : [])
    const back: string[] = []
    const persistence = localPersistence(this.ctx)
    for (const id of new Set(ids)) {
      if (archived.has(id)) continue
      const workspaces: any[] = registry?.list?.() ?? []
      if (workspaces.some((w) => w.sessionIds?.includes(id))) continue
      const header = (this.ctx.sessions?.get?.(id as never) as any)?.header ?? (await Promise.resolve(persistence?.stat?.(id)).catch(() => undefined))?.header
      if (!header || header.origin === 'subagent') continue
      const cwd = typeof header.cwd === 'string' && header.cwd ? real(header.cwd) : undefined
      if (!cwd) continue
      let target = workspaces.find((w) => real(String(w.path)) === cwd)
      if (!target && cwd === real(this.scratchAnchor)) {
        const made = await this.ensureScratchWorkspace().catch(() => undefined)
        target = made ? registry.get?.(made.workspaceId) : undefined
      }
      if (!target) continue
      try { await target.attachSession(id); back.push(id) } catch (error: any) {
        this.ctx.logger('layerfs').warn('session %s not put back in workspace %s: %s', id, target.path, error?.message ?? error)
      }
    }
    return back
  }

  // ------------------------------------------------------------- roots

  /** A project session's binding from an earlier build (state.json), read only. */
  binding(sessionId: string): Binding | undefined { return this.state.read().sessions[sessionId] }

  /** A subagent's parent session: recorded, else its live header, else an earlier build's shared binding. */
  parentOf(sessionId: string): string | undefined {
    const known = this.state.read().parents?.[sessionId]
    if (known) return known
    const header = (this.ctx.sessions?.get?.(sessionId as never) as any)?.header
    if (header?.origin === 'subagent' && typeof header.parentSession === 'string' && header.parentSession) {
      this.noteParent(sessionId, header.parentSession)
      return header.parentSession
    }
    const legacy = this.binding(sessionId)
    return legacy?.kind === 'shared' && legacy.parent ? legacy.parent : undefined
  }

  /** Remember a subagent's parent (its calls bind the root it leads to, after a restart too). */
  noteParent(sessionId: string, parent: string): void {
    if (!parent || parent === sessionId || this.state.read().parents?.[sessionId] === parent) return
    this.state.update((s) => { (s.parents ??= {})[sessionId] = parent })
  }

  /** The root session a session's calls bind (itself, unless it is a subagent). */
  rootOf(sessionId: string): string {
    let id = sessionId
    const seen = new Set([id])
    for (let i = 0; i < 32; i++) {
      const parent = this.parentOf(id)
      if (!parent || seen.has(parent)) return id
      seen.add(parent)
      id = parent
    }
    return id
  }

  /** {@link rootOf}, reading a stored header for a session DSH has not loaded. */
  async resolveRoot(sessionId: string): Promise<string> {
    let id = sessionId
    const seen = new Set([id])
    for (let i = 0; i < 32; i++) {
      let parent = this.parentOf(id)
      if (!parent) {
        const header = (await Promise.resolve(localPersistence(this.ctx)?.stat?.(id)).catch(() => undefined))?.header
        if (header?.origin === 'subagent' && typeof header.parentSession === 'string' && header.parentSession) {
          parent = String(header.parentSession)
          this.noteParent(id, parent)
        }
      }
      if (!parent || seen.has(parent)) return id
      seen.add(parent)
      id = parent
    }
    return id
  }

  /** The sessions below a root (its subagents and theirs), as recorded. */
  private subagentsOf(root: string): string[] {
    const parents = { ...(this.state.read().parents ?? {}) }
    for (const b of Object.values(this.state.read().sessions)) if (b.kind === 'shared' && b.parent) parents[b.sessionId] ??= b.parent
    const out: string[] = []
    let frontier = [root]
    while (frontier.length) {
      const next = Object.entries(parents).filter(([id, parent]) => frontier.includes(parent) && id !== root && !out.includes(id)).map(([id]) => id)
      out.push(...next)
      frontier = next
    }
    return out
  }

  // ------------------------------------------------------------- projects by use

  /** Loaded projects records by root session, with when each was last used. */
  private recordCache?: Map<string, { record: ProjectsRecord, used: number }>
  private get cache(): Map<string, { record: ProjectsRecord, used: number }> { return (this.recordCache ??= new Map()) }
  /** Pending coalesced `layerfs-session {projects: true}` events, by root. */
  private projectEvents?: Map<string, { timer: NodeJS.Timeout | null, last: number }>
  /** The Branches each root's callers wrote in its current turn, by `<project>\0<branch>`, with the last writing receipt. */
  private turnWritesMap?: Map<string, Map<string, { project: string, branch: string, receipt?: string }>>
  private get turnWrites(): Map<string, Map<string, { project: string, branch: string, receipt?: string }>> { return (this.turnWritesMap ??= new Map()) }
  /** Receipt ids each root already applied. */
  private seenMap?: Map<string, Set<string>>

  /** What an earlier build's project session left: its binding, else its owner and sidecar. */
  private async legacyOf(root: string): Promise<LegacySession | undefined> {
    const b = this.binding(root)
    if (b?.kind === 'project' && b.project) return { project: b.project, branch: b.branch, restores: b.restores, createdAt: b.createdAt, checkpoints: this.rawCheckpoints(root) }
    const owner = this.records.ownerOf(root)
    if (!owner?.project) return undefined
    const sidecar = await this.records.readSidecar(root, { cached: true }).catch(() => undefined)
    if (sidecar?.bindingKind === 'shared') return undefined
    return { project: owner.project, branch: typeof sidecar?.codeBranch === 'string' ? sidecar.codeBranch : null, checkpoints: this.rawCheckpoints(root) }
  }

  /** The receipts a root's binding is derived from: its own and its subagents'. */
  private async receiptsOf(root: string): Promise<ReceiptLike[]> {
    const out: ReceiptLike[] = []
    for (const id of [root, ...this.subagentsOf(root)]) {
      const sidecar = await this.records.readSidecar(id, { cached: true }).catch(() => undefined)
      if (Array.isArray(sidecar?.invocations)) out.push(...sidecar.invocations)
    }
    return out
  }

  /**
   * A root session's projects record: the kept one, else built from what an
   * earlier build left (§9: bound to its project with its `dsh.<session>`
   * Branches) merged with its receipts. A session with nothing is an empty
   * record, never written.
   */
  async projectsOf(sessionId: string): Promise<ProjectsRecord> {
    const root = sessionId
    const kept = this.cache.get(root)
    if (kept) { kept.used = Date.now(); return kept.record }
    const stored = this.records.readProjects(root)
    let record: ProjectsRecord
    if (stored !== undefined) record = readRecord(root, stored)
    else {
      const legacy = await this.legacyOf(root)
      record = legacy ? legacyRecord(root, legacy) : emptyRecord(root)
      if (legacy) {
        record = mergeRecords(record, rebuildRecord(root, await this.receiptsOf(root)))
        this.writeRecord(root, record)
      }
    }
    const raced = this.cache.get(root)
    if (raced) return raced.record
    this.cache.set(root, { record, used: Date.now() })
    return record
  }

  private writeRecord(root: string, record: ProjectsRecord): void {
    try { this.records.writeProjects(root, record) } catch (error: any) {
      this.ctx.logger('layerfs').warn('session %s: projects record not saved: %s', root, error?.message ?? error)
    }
  }

  /** Keep a changed record and tell the pages (coalesced). */
  private saveRecord(root: string, record: ProjectsRecord): void {
    this.cache.set(root, { record, used: Date.now() })
    this.writeRecord(root, record)
    this.projectsChanged(root)
  }

  /** `layerfs-session {sessionId: <root>, projects: true}`, at most one per {@link PROJECTS_EVENT_MS} per root (the last change always goes out). */
  projectsChanged(root: string): void {
    const events = (this.projectEvents ??= new Map())
    const entry = events.get(root) ?? { timer: null, last: 0 }
    events.set(root, entry)
    if (entry.timer) return
    const send = () => {
      entry.timer = null
      entry.last = Date.now()
      this.ctx.layerfs.emit('layerfs-session', { sessionId: root, projects: true })
    }
    const wait = PROJECTS_EVENT_MS - (Date.now() - entry.last)
    if (wait <= 0) send()
    else { entry.timer = setTimeout(send, wait); entry.timer.unref?.() }
  }

  /** Stop pending events (the plugin is disposed). */
  disposeEvents(): void {
    for (const entry of this.projectEvents?.values() ?? []) if (entry.timer) clearTimeout(entry.timer)
    this.projectEvents?.clear()
  }

  /**
   * One receipt of a session's own call (an agent's command, from its tagged
   * call log line): bind its project to the root, note the Branch it wrote for
   * the turn's checkpoint. A refusal or a host call changes nothing.
   */
  async noteCall(receipt: Invocation | ReceiptLike): Promise<void> {
    const sessionId = typeof receipt?.sessionId === 'string' ? receipt.sessionId : ''
    if (!sessionId) return
    const root = this.rootOf(sessionId)
    const id = typeof receipt.id === 'string' ? receipt.id : undefined
    if (id) {
      const seen = (this.seenMap ??= new Map())
      let ids = seen.get(root)
      if (!ids) seen.set(root, ids = new Set())
      if (ids.has(id)) return
      ids.add(id)
      if (ids.size > SEEN_RECEIPTS) ids.delete(ids.values().next().value!)
    }
    await this.lane(`projects:${root}`, async () => {
      const before = await this.projectsOf(root)
      const lasts = new Map(before.projects.map((p) => [p.project, p.last]))
      const record = structuredClone(before)
      const applied = applyReceipt(record, receipt)
      if (applied.changed) this.saveRecord(root, record)
      else {
        // A call within the minute is not saved, but its time is the record's now:
        // the project's session list orders callers by their latest call, so the
        // pages still hear of it (the coalesced event, no disk write).
        this.cache.set(root, { record, used: Date.now() })
        if (record.projects.some((p) => p.last !== lasts.get(p.project))) this.projectsChanged(root)
      }
      if (applied.wrote) {
        const writes = this.turnWrites.get(root) ?? new Map()
        this.turnWrites.set(root, writes)
        const key = `${applied.wrote.project}\0${applied.wrote.branch}`
        writes.delete(key)
        writes.set(key, { ...applied.wrote, ...(id ? { receipt: id } : {}) })
      }
    })
  }

  /**
   * The person's message: a `<store>/<project>` it names that is in the home's
   * project catalog and no call bound yet is recorded as mentioned. The
   * catalog's kept rows answer first; a name they do not know costs one
   * project listing (a kept read).
   */
  async noteMessage(sessionId: string, message: string): Promise<void> {
    const names = mentionedNames(message)
    if (!names.length) return
    const root = this.rootOf(sessionId)
    const record = await this.projectsOf(root)
    const fresh = names.filter((n) => !record.projects.some((p) => p.project === n))
    if (!fresh.length) return
    const known = new Set<string>()
    try { for (const row of this.records.catalog?.retained() ?? []) if (row?.key) known.add(row.key) } catch { /* the kept catalog is a hint */ }
    if (fresh.some((n) => !known.has(n))) {
      const listed = await pages((paging) => this.lfs.project.list(paging)).catch(() => [] as any[])
      for (const row of listed) {
        const key = typeof row?.project === 'string' && row.project.includes('/') ? row.project : typeof row?.store === 'string' && typeof row?.name === 'string' ? `${row.store}/${row.name}` : typeof row?.key === 'string' ? row.key : undefined
        if (key) known.add(key)
      }
    }
    const found = fresh.filter((n) => known.has(n))
    if (!found.length) return
    await this.lane(`projects:${root}`, async () => {
      const next = structuredClone(await this.projectsOf(root))
      let changed = false
      for (const name of found) changed = applyMention(next, name) || changed
      if (changed) this.saveRecord(root, next)
    })
  }

  /** Add a Branch the host made for a session (a restore, a branched fork). */
  private async addBranch(root: string, project: string, branch: string): Promise<void> {
    await this.lane(`projects:${root}`, async () => {
      const next = structuredClone(await this.projectsOf(root))
      if (applyBranch(next, project, branch)) this.saveRecord(root, next)
    })
  }

  /**
   * Rebuild a root's record from its receipts (and, with `log`, from LayerFS's
   * call log: `home log --by dsh_<root>_`) and merge it into the kept one: a
   * rebuild never drops a project.
   */
  async rebuild(sessionId: string, options: { log?: boolean } = {}): Promise<ProjectsRecord> {
    const root = await this.resolveRoot(sessionId)
    const receipts = await this.receiptsOf(root)
    if (options.log) {
      const by = callerTreePrefix(root)
      let cursor: string | undefined
      for (let round = 0; round < 20; round++) {
        const page = await readCalls(this.ctx.layerfs, { by, limit: 1000, ...(cursor ? { cursor } : {}) }).catch(() => undefined)
        if (!page) break
        receipts.push(...page.lines.map(receiptOfLine))
        if (!page.has_more || !page.next) break
        cursor = page.next
      }
    }
    return await this.lane(`projects:${root}`, async () => {
      const kept = await this.projectsOf(root)
      const next = mergeRecords(kept, rebuildRecord(root, receipts))
      if (!sameRecord(kept, next)) this.saveRecord(root, next)
      return next
    })
  }

  /**
   * `session.projects`: the root session and every project it is bound to (by
   * first use) or only mentioned, each with the reason its Store or machine was
   * last found unreachable. A Store's health older than {@link HEALTH_FRESH_MS}
   * is read again first (one `store list`, a kept read).
   */
  async projectsView(sessionId: string, options: { rebuild?: boolean } = {}): Promise<SessionProjects> {
    const root = await this.resolveRoot(sessionId)
    const record = options.rebuild ? await this.rebuild(root, { log: true }) : await this.projectsOf(root)
    const stores = new Set(record.projects.map((p) => storeOf(p.project)).filter((s): s is string => !!s))
    if ([...stores].some((s) => Date.now() - (this.healthAt.get(s) ?? 0) >= HEALTH_FRESH_MS)) await this.refreshAvailability().catch(() => {})
    return { sessionId: root, projects: orderedProjects(record).map((p) => this.withHealth(p)) }
  }

  private withHealth(p: ProjectEntry): ProjectEntry {
    const store = storeOf(p.project)
    const health = store ? this.storeHealth.get(store) : undefined
    const down = health && (health.state === 'unavailable' || health.state === 'removed')
    return down ? { ...p, unreachable: health.reason ?? `Store ${store} is unreachable.` } : p
  }

  /** How many sessions are bound to a project (the setup modal's folder tree). */
  projectCount(): number {
    const ids = new Set(this.records.projectSessionIds())
    for (const b of Object.values(this.state.read().sessions)) if (b.kind === 'project' && b.project) ids.add(b.sessionId)
    for (const id of this.records.ownedSessionIds()) ids.add(id)
    for (const [id, kept] of this.cache) if (kept.record.projects.some((p) => !p.mentioned)) ids.add(id)
    return ids.size
  }

  // ------------------------------------------------------------- checkpoints

  /** The one in-memory copy of each session's checkpoint list; `binding.json` is its durable copy. */
  private checkpointCacheMap?: Map<string, Checkpoint[]>
  private get checkpointCache(): Map<string, Checkpoint[]> { return (this.checkpointCacheMap ??= new Map()) }

  /** A session's checkpoints as stored (a legacy list may hold one-Branch checkpoints). */
  private rawCheckpoints(sessionId: string): Checkpoint[] {
    const cached = this.checkpointCache.get(sessionId)
    if (cached) return cached
    // `binding.json` is the one durable checkpoint list (layout 4). Read it
    // synchronously: its writers are this process's synchronous sidecar updates.
    try {
      const path = join(this.ctx.layerfs.state, 'sessions', sessionId, 'binding.json')
      const value = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : undefined
      if (Array.isArray(value?.checkpoints)) {
        const project = this.binding(sessionId)?.project ?? (typeof value.project === 'string' ? value.project : undefined) ?? this.records.ownerOf(sessionId)?.project
        const list = value.checkpoints.map((c: Checkpoint) => normalizeCheckpoint(c, project))
        this.checkpointCache.set(sessionId, list)
        return list
      }
    } catch { /* fall back to a pre-migration in-memory copy */ }
    const project = this.binding(sessionId)?.project
    return (this.state.read().checkpoints[sessionId] ?? []).map((c) => normalizeCheckpoint(c, project))
  }

  /** A session's checkpoints, oldest first, each with its `entries` (a legacy one-Branch checkpoint is one entry). */
  checkpoints(sessionId: string): Checkpoint[] { return this.rawCheckpoints(sessionId) }

  private async record(sessionId: string, checkpoint: Checkpoint): Promise<void> {
    const next = [...this.checkpoints(sessionId), checkpoint]
    this.checkpointCache.set(sessionId, next)
    await this.persistMetadata(sessionId, next)
    this.ctx.layerfs.emit('layerfs-checkpoint', { sessionId, checkpoint })
  }

  private async persistMetadata(sessionId: string, checkpoints?: Checkpoint[]): Promise<void> {
    await this.records.updateSidecar(sessionId, (sidecar: any) => {
      sidecar.checkpoints = checkpoints ?? this.checkpoints(sessionId)
    })
  }

  /**
   * Run host calls in `sessionId`'s trace context: each call gets a receipt
   * (and the log tag `host.<kind>:<receipt>`); `onInvocation` sees each
   * receipt before it is recorded. Host calls never bind a project.
   */
  private hostOperation<T>(sessionId: string, project: string, kind: string, turn: number | undefined, run: () => Promise<T>, onInvocation?: (invocation: Invocation) => void): Promise<T> {
    const root = this.rootOf(sessionId)
    return withTraceContext({
      origin: 'host', sessionId, project, turn, caller: callerFor(sessionId, root), hostKind: kind,
      record: async (invocation) => {
        onInvocation?.(invocation)
        if (this.records.supports('recordInvocation')) {
          await this.records.recordInvocation(invocation)
          this.ctx.layerfs.emit('layerfs-operation', { sessionId })
        }
      },
      // The counter sink is resolved here, through the context, not through
      // tracing.ts's process-wide registration: the persistence plugin is a
      // separate bundle with its own copy of that module.
      aggregate: async (invocation) => { await this.records.aggregateInvocation(invocation) },
      onError: (e) => this.ctx.logger('layerfs').warn('record host operation: %s', String(e)),
    }, run)
  }

  /** One host call in `sessionId`'s trace context, answering its value and the receipt id of its successful `operation` call. */
  private async tracedCall<T>(sessionId: string, project: string, operation: string, run: () => Promise<T>): Promise<{ value: T, receipt?: string }> {
    let receipt: string | undefined
    const value = await this.hostOperation(sessionId, project, 'close', undefined, run, (invocation) => {
      if (invocation.operation === operation && invocation.outcome === 'success') receipt = invocation.id
    })
    return { value, ...(receipt ? { receipt } : {}) }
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

  /**
   * A main-agent turn ended: record one checkpoint whose entries are the
   * Branches the session's callers (subagents included) wrote in the turn, each
   * with its head now, when it moved since the last recorded head. A turn that
   * wrote nothing records none. Never throws: a head that cannot be read is an
   * entry with its error.
   */
  async checkpointTurn(sessionId: string, turn: number, message = `dsh turn ${turn}`): Promise<Checkpoint | undefined> {
    const root = this.rootOf(sessionId)
    // A turn's writes are complete once its calls are noted (noteCall runs in this lane).
    await this.settled(`projects:${root}`)
    const writes = this.turnWrites.get(root)
    this.turnWrites.delete(root)
    if (!writes?.size) return undefined
    const session = this.ctx.sessions?.get?.(root as never) as any
    const seq = session?.seq ?? 0
    const previous = this.checkpoints(root)
    const entries: CheckpointEntry[] = []
    for (const write of writes.values()) {
      const before = lastRecordedHead(previous, write.project, write.branch)
      try {
        const head = await this.hostOperation(root, write.project, 'checkpoint', turn, () => this.headOf(write.project, write.branch, { timeout_ms: READ_TIMEOUT_MS }))
        if (!head || head === before) continue
        const changed = await this.hostOperation(root, write.project, 'checkpoint', turn, () => this.pathsChanged(write.project, before, head))
        entries.push({ project: write.project, branch: write.branch, head, ...(write.receipt ? { receipt: write.receipt } : {}), changed })
      } catch (error: any) {
        entries.push({ project: write.project, branch: write.branch, head: null, ...(write.receipt ? { receipt: write.receipt } : {}), error: errorOf(error) })
      }
    }
    if (!entries.length) return undefined
    const failed = entries.every((e) => !e.head)
    const checkpoint = checkpointOf({ kind: 'turn', turn, seq, message, at: Date.now(), ...(failed ? { error: entries[0]!.error! } : {}) }, entries)
    await this.record(root, checkpoint)
    return checkpoint
  }

  /**
   * A checkpoint now (`checkpoints.create`): the newest Branch of each project
   * the session is bound to, with its head. None when it is bound to nothing.
   */
  async checkpointNow(sessionId: string, message: string, turn = 0): Promise<Checkpoint | undefined> {
    const root = this.rootOf(sessionId)
    const record = await this.projectsOf(root)
    const previous = this.checkpoints(root)
    const entries: CheckpointEntry[] = []
    for (const p of record.projects) {
      const branch = p.branches.at(-1)
      if (p.mentioned || !branch) continue
      try {
        const head = await this.hostOperation(root, p.project, 'checkpoint', turn, () => this.headOf(p.project, branch, { timeout_ms: READ_TIMEOUT_MS }))
        if (!head) continue
        const changed = await this.hostOperation(root, p.project, 'checkpoint', turn, () => this.pathsChanged(p.project, lastRecordedHead(previous, p.project, branch), head))
        entries.push({ project: p.project, branch, head, changed })
      } catch (error: any) {
        entries.push({ project: p.project, branch, head: null, error: errorOf(error) })
      }
    }
    if (!entries.length) return undefined
    const session = this.ctx.sessions?.get?.(root as never) as any
    const failed = entries.every((e) => !e.head)
    const checkpoint = checkpointOf({ kind: 'manual', turn, seq: session?.seq ?? 0, message, at: Date.now(), ...(failed ? { error: entries[0]!.error! } : {}) }, entries)
    await this.record(root, checkpoint)
    return checkpoint
  }

  /** The project of the checkpoint entry whose head is `commit`, if the session recorded one. */
  projectOfCommit(sessionId: string, commit: string): string | undefined {
    for (const c of [...this.checkpoints(sessionId)].reverse()) {
      const entry = c.entries?.find((e) => e.head === commit)
      if (entry) return entry.project
    }
    return undefined
  }

  /** `turn/end` seen: complete the turn's checkpoint with its boundary seq. */
  markTurnEnd(sessionId: string, turn: number, seq: number): void {
    const list = this.checkpoints(sessionId).map((c) => ({ ...c }))
    if (!list.some((c) => c.kind === 'turn' && c.turn === turn && c.endSeq === undefined)) return
    this.checkpointCache.set(sessionId, list)
    for (const c of list) if (c.kind === 'turn' && c.turn === turn && c.endSeq === undefined) c.endSeq = seq
    void this.persistMetadata(sessionId, list).catch((e) => this.ctx.logger('layerfs').warn('persist checkpoint boundary: %s', String(e)))
  }

  /** The newest checkpoint of `sessionId` with an entry at `commit` (optionally of `turn`). */
  private checkpointAt(sessionId: string, commit: string | null, turn?: number): Checkpoint | undefined {
    const list = this.checkpoints(sessionId)
    for (let i = list.length - 1; i >= 0; i--) {
      const c = list[i]!
      if (turn !== undefined && c.turn !== turn) continue
      if (commit === null || c.commit === commit || c.entries?.some((e) => e.head === commit)) return c
    }
    return undefined
  }

  /**
   * Fork `<branch>.r<n>` at an entry's head for `owner` (the next free
   * generation; `Exists` takes the next one). The original Branch never moves.
   */
  private async forkEntry(owner: string, entry: CheckpointEntry, turn: number, taken: Iterable<string>): Promise<{ branch: string, head: string | null, receipt?: string }> {
    const names = new Set(taken)
    for (let attempt = 0; attempt < 20; attempt++) {
      const branch = restoreName(entry.branch, names)
      try {
        const { receipt, head } = await this.tracedFork(owner, entry.project, turn, branch, entry.branch, entry.head)
        return { branch, head: head ?? entry.head, ...(receipt ? { receipt } : {}) }
      } catch (error: any) {
        if (!exists(error)) throw error
        names.add(branch)
      }
    }
    throw new CliError('Exists', `No free restore name for Branch ${entry.branch}`)
  }

  /**
   * Restore a checkpoint: for the entry whose head is `commit` (`all`: every
   * entry of that checkpoint), fork `<branch>.r<n>` at that head. The original
   * Branches never move. The new Branches are bound to the session, recorded as
   * a `restore` checkpoint and named to the agent before its next turn.
   */
  async restore(sessionId: string, commit: string, options: { all?: boolean } = {}): Promise<{ sessionId: string, restored: { project: string, from: string, branch: string, commit: string }[], checkpoint: Checkpoint, binding: ViewBinding | null }> {
    const root = await this.resolveRoot(sessionId)
    return await this.lane(root, async () => {
      // A running turn keeps writing the old Branches and ends with a checkpoint of whatever that mixes.
      if (this.turnRunning(root)) throw new CliError('Busy', 'This conversation is running a turn. Stop it, then restore.')
      const target = this.checkpointAt(root, commit)
      if (!target) throw new CliError('NotFound', 'No such checkpoint in this session')
      const entries = (target.entries ?? []).filter((e) => e.head && (options.all || e.head === commit))
      if (!entries.length) throw new CliError('NotFound', 'No such checkpoint in this session')
      const record = await this.projectsOf(root)
      const turn = this.lastTurn(root)
      const restored: { project: string, from: string, branch: string, commit: string }[] = []
      const made: CheckpointEntry[] = []
      for (const entry of entries) {
        const taken = record.projects.find((p) => p.project === entry.project)?.branches ?? []
        const forked = await this.forkEntry(root, entry, turn, [...taken, ...restored.filter((r) => r.project === entry.project).map((r) => r.branch)])
        await this.addBranch(root, entry.project, forked.branch)
        restored.push({ project: entry.project, from: entry.branch, branch: forked.branch, commit: entry.head! })
        made.push({ project: entry.project, branch: forked.branch, head: forked.head ?? entry.head, ...(forked.receipt ? { receipt: forked.receipt } : {}), changed: 0 })
      }
      const session = this.ctx.sessions?.get?.(root as never) as any
      const where = target.kind === 'base' ? 'the start' : `turn ${target.turn}`
      const checkpoint = checkpointOf({ kind: 'restore', turn: target.turn, seq: session?.seq ?? 0, endSeq: session?.seq ?? 0, changed: 0, at: Date.now(), message: `Restored files to ${where}`, ...(made[0]?.receipt ? { receipt: made[0].receipt } : {}) }, made)
      await this.record(root, checkpoint)
      await this.notify(root, `LayerFS files were restored to the checkpoint of ${target.kind === 'base' ? 'the session start' : `turn ${target.turn}`} on new Branches: ${restored.map((r) => `${r.project} ${r.branch} (from ${r.from} at ${r.commit.slice(0, 12)})`).join('; ')}. The original Branches are unchanged; continue on the new ones.`)
      return { sessionId: root, restored, checkpoint, binding: (await this.view(root)).binding }
    })
  }

  /** Tell a session's agent something before its next turn (best effort). */
  private async notify(sessionId: string, text: string): Promise<void> {
    try {
      let agent = (this.ctx.get?.('agents' as never) as any)?.get?.(sessionId)
      if (!agent) {
        const resolved = await (this.ctx.get?.('sessionController' as never) as any)?.resolveAgent?.(sessionId)
        agent = resolved && !('error' in resolved) ? resolved.agent : undefined
      }
      if (!agent?.inject) return
      const { createUserMessage } = await import('@deepseek-ai/dsh-llm')
      agent.inject(createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'working-directory' } as never }))
    } catch { /* the notice is best effort */ }
  }

  /** A fork of `branch` as a host operation of `sessionId`: the successful fork's receipt id and the new Branch's head. */
  private async tracedFork(sessionId: string, project: string, turn: number, branch: string, from: string, commit: string | null): Promise<{ receipt?: string, head?: string }> {
    let receipt: string | undefined
    const forked = await this.hostOperation(sessionId, project, 'fork', turn, () => this.forkAt(project, branch, from, commit), (invocation) => {
      if (invocation.operation === 'branch.fork' && invocation.outcome === 'success') receipt = invocation.id
    })
    const head = typeof forked.answer?.commit === 'string' ? forked.answer.commit : undefined
    return { ...(receipt ? { receipt } : {}), ...(head ? { head } : {}) }
  }

  /** Fork `branch` at a commit id: from the branch that holds it, else from `main`. */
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
    const session = this.ctx.sessions?.get?.(sessionId as never) as any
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
    const session = this.ctx.sessions?.get?.(sessionId as never) as any
    let turn = 0
    for (const e of session?.snapshotEvents?.(0) ?? []) if (e.type === 'turn/end' || e.type === 'turn/start') turn = Math.max(turn, Number(e.data?.turn ?? 0))
    return turn
  }

  /**
   * Branch the conversation and its files at a checkpoint: a DSH fork of the
   * conversation at the checkpoint's turn end, bound to the source's projects;
   * for each entry (the one at `commit`, else all) a `<branch>.r<n>` forked at
   * its head is the new conversation's Branch. The originals never move.
   */
  async branchAt(sessionId: string, commit: string | null, turn: number): Promise<{ sessionId: string }> {
    const root = await this.resolveRoot(sessionId)
    const target = this.checkpointAt(root, commit, turn)
    if (!target) throw new CliError('NotFound', 'No such checkpoint in this session')
    const controller = (this.ctx as any).get?.('sessionController')
    if (!controller?.fork) throw new CliError('Unavailable', 'DSH session forking is not available in this profile')
    const atSeq = target.kind === 'base' ? undefined : target.endSeq
    if (target.kind !== 'base' && atSeq === undefined) throw new CliError('Busy', 'That turn has not ended yet')
    const title = await this.currentTitle(root)
    const forked = await controller.fork({ sessionId: root, ...(atSeq !== undefined ? { atSeq } : {}) })
    const child = String(forked.sessionId)
    if (title && typeof controller.rename === 'function') {
      await Promise.resolve(controller.rename({ sessionId: child, title: increasedForkTitle(title) }))
        .catch((error: any) => this.ctx.logger('layerfs').warn('session %s: fork not titled: %s', child, error?.message ?? error))
    }
    const inherited = atSeq !== undefined ? atSeq + 1 : 0
    await this.adoptFrom(child, root, inherited, target.at)
    const entries = (target.entries ?? []).filter((e) => e.head && (commit === null || e.head === commit))
    const source = await this.projectsOf(root)
    const made: { project: string, branch: string, from: string }[] = []
    await this.lane(child, async () => {
      for (const entry of entries) {
        const taken = source.projects.find((p) => p.project === entry.project)?.branches ?? []
        const forkedBranch = await this.forkEntry(child, entry, 0, [...taken, ...made.map((m) => m.branch)])
        await this.addBranch(child, entry.project, forkedBranch.branch)
        made.push({ project: entry.project, branch: forkedBranch.branch, from: entry.branch })
      }
    })
    this.ctx.layerfs.emit('layerfs-session', { sessionId: child })
    if (made.length) await this.notify(child, `This conversation was branched from turn ${target.turn}. Its LayerFS files are on new Branches: ${made.map((m) => `${m.project} ${m.branch} (from ${m.from})`).join('; ')}. Work on those; the source conversation's Branches are not yours.`)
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
    const live = this.ctx.sessions?.get?.(sessionId as never) as any
    if (live?.snapshotEvents) return newest(live.snapshotEvents(0))
    const local = localPersistence(this.ctx)
    if (typeof local?.open !== 'function') return null
    const reader = await local.open(sessionId, 'read').catch(() => undefined)
    if (!reader) return null
    try { return newest((await reader.read()).events ?? []) } catch { return null } finally { await reader.close?.()?.catch?.(() => {}) }
  }

  // ------------------------------------------------------------- forks

  /** The session a fork was cut from (its record's `forkOf`, or an earlier build's binding). */
  forkSourceOf(sessionId: string): string | undefined {
    return this.cache.get(sessionId)?.record.forkOf ?? readRecord(sessionId, this.records.readProjects(sessionId)).forkOf ?? this.binding(sessionId)?.from?.session
  }

  /** A fork's copies of the checkpoints its source made inside the inherited prefix (marked with where they came from). */
  private inheritedCheckpoints(parent: string, inherited: number): Checkpoint[] {
    if (!Number.isFinite(inherited)) return []
    return this.checkpoints(parent)
      .filter((c) => c.commit && !c.error && c.kind !== 'base' && (c.endSeq ?? c.seq) < inherited)
      .map((c) => ({ ...c, inherited: c.inherited ?? parent }))
  }

  /**
   * A fork's record: the projects its source was bound to when the copied
   * conversation ended (first use at or before `until`), its source, and the
   * checkpoints its conversation inherited.
   */
  private async adoptFrom(child: string, parent: string, inherited: number, until?: number): Promise<void> {
    const source = await this.projectsOf(parent)
    await this.lane(`projects:${child}`, async () => {
      const next = structuredClone(await this.projectsOf(child))
      next.forkOf ??= parent
      for (const p of source.projects) {
        if (p.mentioned || next.projects.some((e) => e.project === p.project)) continue
        if (until !== undefined && Date.parse(p.at) > until) continue
        next.projects.push({ ...p, branches: [...p.branches] })
      }
      this.saveRecord(child, next)
    })
    if (!this.checkpoints(child).length) {
      const list = this.inheritedCheckpoints(parent, inherited)
      if (list.length) {
        this.checkpointCache.set(child, list)
        await this.persistMetadata(child, list).catch(() => {})
      }
    }
  }

  /**
   * The bound session a DSH fork was cut from. DSH records no source for an
   * ordinary fork, but a fork's log starts with exactly `inheritedEventCount`
   * of its source's events: the source is the live session bound to a project
   * whose log holds the same first and last inherited events. Only a fork that
   * has not run a turn of its own is matched.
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
    const candidates = new Set<string>()
    for (const [root, kept] of this.cache) if (kept.record.projects.some((p) => !p.mentioned)) candidates.add(root)
    for (const b of Object.values(this.state.read().sessions)) if (b.kind === 'project' && b.project) candidates.add(b.sessionId)
    candidates.delete(id)
    for (const candidate of candidates) {
      const live = this.ctx.sessions?.get?.(candidate as never) as any
      if (!live?.snapshotEvents || (live.seq ?? 0) < inherited) continue
      if (sameEvent(live.snapshotEvents(0, 1)[0], first) && sameEvent(live.snapshotEvents(inherited - 1, inherited)[0], last)) return candidate
    }
    return undefined
  }

  /**
   * A new DSH fork (Chat's "Branch into a new conversation") of a bound session
   * starts bound to its source's projects with the checkpoints its conversation
   * inherited. No LayerFS call: the Branches stay the source's until the fork's
   * agent forks its own.
   * @returns whether the fork was matched to a source.
   */
  async adoptFork(agent: any): Promise<boolean> {
    const session = agent?.session
    const id = String(agent?.id ?? '')
    if (!session?.header?.isSeeded || this.forkSourceOf(id)) return false
    const parent = await this.forkParentOf(session)
    if (!parent) return false
    await this.adoptFrom(id, parent, Number(session.inheritedEventCount))
    this.ctx.layerfs.emit('layerfs-session', { sessionId: id })
    return true
  }

  // ------------------------------------------------------------- availability

  /**
   * One read-only pass over the Stores of the projects sessions are bound to
   * (records used in the last half hour): their health answers
   * `session.projects` (`unreachable`). Nothing is interrupted or started: no
   * session's turn waits on a project. Emits `layerfs-availability` and the
   * affected sessions' `layerfs-session {projects: true}` when a health changes.
   */
  refreshAvailability(): Promise<void> {
    this.availabilityRun ??= this.pollAvailability().finally(() => { this.availabilityRun = undefined })
    return this.availabilityRun
  }

  /** The last observed health of each watched Store. */
  availability(): Record<string, StoreHealth> { return Object.fromEntries(this.storeHealth) }

  /** The Stores of projects bound to recently used sessions. */
  private watchedStores(): Set<string> {
    const stores = new Set<string>()
    for (const kept of this.cache.values()) {
      if (Date.now() - kept.used > WATCH_MS) continue
      for (const p of kept.record.projects) { const s = storeOf(p.project); if (s) stores.add(s) }
    }
    return stores
  }

  /** Whether any Store is watched (the poll has something to read). */
  watchesAvailability(): boolean { return this.watchedStores().size > 0 }

  private async pollAvailability(): Promise<void> {
    const stores = this.watchedStores()
    if (!stores.size) return
    let rows: any[]
    try { rows = (await this.lfs.store.list({ detail: true }))?.items ?? [] } catch (error: any) {
      // Not knowing is not evidence of loss.
      this.ctx.logger('layerfs').warn('availability: store list: %s', String(error?.message ?? error))
      return
    }
    const changed = new Set<string>()
    for (const name of stores) {
      const row = rows.find((r) => r?.store === name)
      let live: any
      const askServer = row?.engine === 'postgresql' && Date.now() - (this.serverChecked.get(name) ?? 0) >= SERVER_CHECK_MS
      if (askServer) {
        this.serverChecked.set(name, Date.now())
        live = await this.lfs.store.get(name, { detail: true, with: ['live'] }).catch(() => undefined)
      }
      const previous = this.storeHealth.get(name)
      let health = classifyStore(row, live)
      // A PostgreSQL verdict holds until the server is asked again.
      if (row?.engine === 'postgresql' && !askServer && previous?.state === 'unavailable' && health.state === 'available') health = previous
      if (previous?.state !== health.state || previous?.reason !== health.reason) changed.add(name)
      this.storeHealth.set(name, health)
      this.healthAt.set(name, Date.now())
    }
    if (!changed.size) return
    this.ctx.layerfs.emit('layerfs-availability', { stores: Object.fromEntries([...stores].map((s) => [s, this.storeHealth.get(s)])) })
    for (const [root, kept] of this.cache) if (kept.record.projects.some((p) => changed.has(storeOf(p.project) ?? ''))) this.projectsChanged(root)
  }

  // ------------------------------------------------------------- earlier builds' Sandboxes

  /**
   * End a leftover Workspace before its Sandbox goes. A forced unmount first, and when that is
   * refused (a gone daemon's overlay with changes answers `Dirty`) one with `--discard --force`.
   */
  private async discardLeftover(sessionId: string, project: string, handle: string): Promise<{ value: any, receipt?: string }> {
    return await this.tracedCall(sessionId, project, 'workspace.unmount', () => this.lfs.workspace.unmount(handle, { force: true, discard: false }))
      .catch(() => this.tracedCall(sessionId, project, 'workspace.unmount', () => this.lfs.workspace.unmount(handle, { force: true, discard: true })))
  }

  /**
   * Retire the session Sandbox an earlier build made (`dsh-<id>`, whose `main` Workspace
   * recorded checkpoints): dsh made it, so dsh ends it. `main` is unmounted (the session Branch
   * keeps every checkpoint) and the Sandbox is removed when nothing else is mounted there; a
   * Workspace an agent mounted there stays, with its Sandbox. A failed read leaves it alone.
   * Only on request (the Sandboxes page's close, a project's removal), never by migration.
   */
  async retireLegacySandbox(binding: Binding): Promise<void> {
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

  /** The Sandboxes page's close of an earlier build's session Sandbox: retire it. False when no session made it. */
  async closeSessionSandbox(name: string): Promise<boolean> {
    const owner = Object.values(this.state.read().sessions).find((b) => b.kind === 'project' && b.sandbox === name)
    if (!owner) return false
    await this.retireLegacySandbox(owner)
    this.state.update((s) => { const b = s.sessions[owner.sessionId]; if (b) { delete b.sandbox; delete b.ws; delete b.mount; b.state = 'closed' } })
    return true
  }

  /**
   * Before a project is removed: the Sandboxes an earlier build made for its
   * conversations (`dsh-<id>`, and the `run-<id>` Sandboxes for commands its
   * agents were told to use) keep the Store's daemon running and LayerFS refuses
   * the removal while one runs, so they go, empty or holding only this project's
   * Workspaces.
   */
  async closeProject(project: string): Promise<void> {
    const legacy = Object.values(this.state.read().sessions).filter((b) => b.kind === 'project' && b.project === project)
    for (const b of legacy) if (b.sandbox || b.ws) await this.retireLegacySandbox(b).catch(() => {})
    const conversations = new Set<string>()
    for (const b of legacy) conversations.add(legacyRunSandbox(b.sessionId))
    for (const id of this.records.ownedSessionIds(project)) conversations.add(legacyRunSandbox(id))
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

  /** A project was removed: sessions stay bound to it (history is kept), and the pages hear of it. */
  async forgetProject(project: string): Promise<void> {
    for (const [root, kept] of this.cache) if (kept.record.projects.some((p) => p.project === project)) this.projectsChanged(root)
    this.ctx.layerfs.emit('layerfs-workspaces-changed', { project })
  }

  // ------------------------------------------------------------- conversations of earlier builds

  /**
   * Whether one conversation has never started: it has no user/assistant
   * message, no title and no turn in its log, and no checkpoint, archive or
   * mirror record. False for a subagent, an imported/seeded session and
   * anything that cannot be verified, so a caller may only ever delete what
   * this proves blank.
   */
  async neverStarted(sessionId: string, known: NeverStartedKnown = {}): Promise<boolean> {
    const state = this.state.read()
    const binding = state.sessions[sessionId]
    if (binding?.kind === 'shared' || binding?.from || binding?.base || this.checkpoints(sessionId).length || state.mirror[sessionId]) return false
    const local = localPersistence(this.ctx)
    let unreadable = false
    const unread = (): undefined => { unreadable = true; return undefined }
    const snapshot = 'snapshot' in known ? known.snapshot : await local?.stat?.(sessionId).catch(unread)
    if (snapshot?.header?.origin === 'subagent' || snapshot?.header?.isSeeded === true) return false
    const sidecar = 'sidecar' in known ? known.sidecar : await this.records.readSidecar(sessionId, { cached: true }).catch(unread)
    if (unreadable) return false
    if (realSessionTitle(sidecar?.title) !== null || sidecar?.archive?.count || sidecar?.checkpoints?.length || sidecar?.invocations?.length) return false
    // A missing log cannot be verified: it stays.
    if (!snapshot) return false
    if (Number(snapshot.eventCount) > BLANK_EVENTS_MAX) return false
    const live = (this.ctx.get?.('sessions' as never) as any)?.get?.(sessionId as never) as any
    if (live) return neverStartedLog(live.snapshotEvents?.(0) ?? [])
    const reader = await local?.open?.(sessionId, 'read').catch(() => undefined)
    if (!reader) return false
    try {
      const read = await reader.read(0, BLANK_EVENTS_MAX + 1)
      return neverStartedLog(read?.events ?? [])
    } catch { return false } finally { await reader.close?.().catch(() => {}) }
  }

  /**
   * Delete project conversations an earlier build left that never started. A
   * candidate has a legacy binding and is proven blank by {@link neverStarted};
   * the current selection, loaded, archived and excluded ids are kept.
   * `dryRun` defaults to true. A host that cannot name DSH's archive set refuses
   * a real run.
   */
  async pruneNeverStarted(options: { dryRun?: boolean, project?: string, current?: string | readonly string[], exclude?: string | readonly string[] } = {}): Promise<{ candidates: string[], deleted: string[], archiveKnown: boolean }> {
    const state = this.state.read()
    const only = typeof options.project === 'string' && options.project ? options.project : undefined
    const current = new Set<string>(Array.isArray(options.current) ? options.current : options.current ? [options.current] : [])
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
    for (const id of Object.keys(state.sessions).sort()) {
      if (only && state.sessions[id]?.project !== only) continue
      if (current.has(id) || exclude.has(id) || catalog?.get?.(id as never)) continue
      if (await this.neverStarted(id).catch(() => false)) candidates.push(id)
    }
    if (options.dryRun !== false || !candidates.length) return { candidates, deleted: [], archiveKnown }
    const deleted: string[] = []
    const projects = new Set<string>()
    for (const id of candidates) {
      const removed = await this.lane(id, async () => {
        if (catalog?.get?.(id as never)) return false
        if (!(await this.neverStarted(id).catch(() => false))) return false
        const project = this.state.read().sessions[id]?.project
        await this.records.deleteSessions([id])
        this.store?.forget(id)
        this.state.update((s) => { delete s.sessions[id]; delete s.checkpoints[id]; delete s.mirror[id]; this.checkpointCache.delete(id) })
        if (project) projects.add(project)
        return true
      })
      if (removed) deleted.push(id)
    }
    for (const id of deleted) this.ctx.layerfs.emit('layerfs-session', { sessionId: id, deleted: true })
    for (const project of projects) this.ctx.layerfs.emit('layerfs-workspaces-changed', { project })
    return { candidates, deleted, archiveKnown }
  }

  /**
   * Delete one project's conversations on this DSH that an earlier build owned
   * by it (by identity when one is recorded, else by address). The project
   * itself is not touched.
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
    return this.deleteConversations([...found].map(([id, key]) => ({ id, projects: [key] })).sort((a, b) => a.id.localeCompare(b.id)))
  }

  /**
   * Delete one conversation: any session, bound by use, an earlier build's
   * project conversation or never bound (owner 2026-12-11: a session may be
   * deleted or archived freely). Its records here go; Branches stay.
   * @returns the deleted session ids (this one).
   */
  async deleteConversation(id: string): Promise<string[]> {
    const binding = this.state.read().sessions[id]
    const legacy = (binding && (binding.kind === 'project' || binding.kind === 'shared') ? binding.project : undefined) ?? this.records.ownerOf(id)?.project as string | undefined
    const used = (await this.projectsOf(id).catch(() => undefined))?.projects.filter((p) => !p.mentioned).map((p) => p.project) ?? []
    return this.deleteConversations([{ id, projects: [...new Set([...(legacy ? [legacy] : []), ...used])] }])
  }

  /**
   * A loaded session is archived with its activity stopped first, through DSH's
   * workspace registry; then its log, owner route, binding, checkpoints and
   * store progress are removed, and the session Sandbox an earlier build made
   * for it (`dsh-<id>`) is force-closed. Project files, Branches, other
   * Sandboxes and the copies archived inside Stores are not touched.
   */
  private async deleteConversations(targets: readonly { id: string, projects: readonly string[] }[]): Promise<string[]> {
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
      // The session Sandbox an earlier build made for it goes with it (it was the conversation's own).
      const binding = this.binding(id)
      if (binding?.kind === 'project' && binding.sandbox) await this.lfs.sandbox.remove(binding.sandbox, { force: true }).catch(() => {})
      this.store?.forget(id)
    }
    await this.records.deleteSessions(ids)
    this.state.update((s) => { for (const id of ids) { delete s.sessions[id]; delete s.checkpoints[id]; delete s.mirror[id]; this.checkpointCache.delete(id) } })
    for (const id of ids) this.cache.delete(id)
    for (const id of ids) this.ctx.layerfs.emit('layerfs-session', { sessionId: id, deleted: true })
    for (const project of new Set(targets.flatMap((t) => t.projects))) this.ctx.layerfs.emit('layerfs-workspaces-changed', { project })
    return ids
  }

  // ------------------------------------------------------------- the view

  /**
   * `session.state`: answers for every session, bound or not, never throws for
   * an unbound one and makes no LayerFS call. A subagent answers its root's.
   * `binding`/`project` describe the FIRST bound project (back-compat for
   * one-project readers); `projects` is every one.
   */
  async view(sessionId: string, _options: { observe?: boolean, debug?: boolean } = {}): Promise<SessionView> {
    const root = await this.resolveRoot(sessionId)
    const record = await this.projectsOf(root)
    const first = firstBound(record)
    const projects = orderedProjects(record).map((p) => this.withHealth(p))
    const firstRow = first ? projects.find((p) => p.project === first.project) : undefined
    const branch = first?.branches.at(-1) ?? null
    const at = first ? Date.parse(first.at) || 0 : 0
    const binding: ViewBinding | null = first ? {
      sessionId: root, kind: 'project', project: first.project, ...(branch ? { branch } : {}), anchor: '', scratch: '',
      projectId: this.records.projectIdOf(root), state: 'bound', executionState: 'active', createdAt: at, updatedAt: at,
      ...branchFields(root, branch),
    } : null
    const mirror = this.state.read().mirror[root] ?? null
    const archived = !!mirror || !!this.records.ownerOf(root)
    const live = this.ctx.sessions?.get?.(root as never) as any
    const snapshot = archived && !live ? await Promise.resolve(localPersistence(this.ctx)?.stat?.(root)).catch(() => undefined) : undefined
    return {
      sessionId: root,
      binding,
      checkpoints: this.checkpoints(root),
      project: first?.project ?? null,
      projects,
      execution: first ? { state: 'active', available: !firstRow?.unreachable, ...(firstRow?.unreachable ? { reason: firstRow.unreachable } : {}), ...(binding?.projectId ? { projectId: binding.projectId } : {}) } : undefined,
      status: null,
      mirror,
      archive: archived ? {
        localCount: live ? live.snapshotEvents(0).length : snapshot?.eventCount ?? 0,
        savedCount: mirror?.count ?? 0,
        ...(mirror ? { updatedAt: mirror.updatedAt, ...(mirror.error ? { error: mirror.error } : {}) } : {}),
      } : null,
    }
  }
}
