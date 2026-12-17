/**
 * The host's project reads and changes on LayerFS 2.0. Port of Connect
 * `host/projects.js` and `host/project-reads.js` (without demo-run coupling:
 * a project's `demo`/`run` are always null here).
 *
 * Every project is `<store>/<project>` and every call names it.
 *   status        the linked LayerFS, the home, its machines and Stores
 *   list          project.list(), each with its Store's state
 *   create/init   project.init(key, folder, { on_progress }) into an existing
 *                 Store; the host keeps its own table of the Inits it started
 *   state         branch.list metadata, sandbox.list and store.get: the
 *                 Store's facts, no Sandbox asked
 *   sandboxes     sandbox.list; Workspaces are not read (`unread`), the client asks
 *                 GET /api/sandboxes/:name (sandbox.get) for each it shows
 *   createSandbox the project's Sandbox: createEnvironment on the machine its
 *                 Store's Sandboxes run on, then (`mount`) workspace.mount of
 *                 the Branch into it (records layout 4: no Sandbox is bound to
 *                 a project; LayerFS before it: sandbox.create(key, name))
 *   createEnvironment sandbox.create(name, { machine, image, workspaces }),
 *                 after machine.start with `start`, as a job with `background`
 *   closeSandbox  sandbox.remove(name, { force }), run as a remove job (removeSandbox)
 *   commits       commit.list, newest first, each Commit's changed paths from
 *                 commit.diff against its parent
 *   listDir/file  file.list, file.stat and file.read (pinned with --at)
 *   fileQuery     file.blame (+ file.read for the lines), file.history, and
 *                 commit.diff for a path or a Branch
 *   remove        project.delete
 * Every LayerFS call is made once; a refusal passes through with its code.
 * Saved reads are pinned (`--at`) and paged by cursor. Store allocation and
 * project tree statistics are independent queries with separate scopes.
 */
import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, statSync } from 'node:fs'
import { isAbsolute, join, relative, sep } from 'node:path'
import { StorageObservations } from './storage-observations.ts'
import { ProjectStorageLedgers } from './project-storage.ts'
import { attachedFrom, lastUsed, pgPlacement } from '../placement.ts'
import { READ_TIMEOUT_MS } from '../layerfs/cli.ts'
import { HOST_MACHINE, companionsOf, isHostName, machineRows, msAt, opOf } from '../layerfs/machine-records.ts'
import { Answer, PAGE, cliFeatures, fixOf, invalidateSandbox, keyOf, pages, projectRef, refuse, sandboxObservation, type RouteHost } from './util.ts'
import { processOf, usageOf, type Usage } from './observed.ts'
import { SandboxCreates, SandboxRemoves, stoppedBefore, type RemoveHooks, type Report } from './sandbox-creates.ts'
import { HOST_ENVIRONMENT, legacySandbox, unheldWorkspaces, workspaceProjects, workspaceRecords, type WorkspaceRecord } from '../layerfs/sandbox-records.ts'
import { namedOtherBuild } from '../layerfs/worker-build.ts'
import type { BackgroundExecs } from './background-execs.ts'
import { killGroup } from './project-exports.ts'
import type { JobHooks, JobWait } from './jobs.ts'

export { legacySandbox, workspaceProjects, workspaceRecords }

/** Calls in flight at once for one answer (stats, diffs). */
const WIDTH = 4
/** Maximum concurrent CLI processes for on-demand Sandbox activity reads across the host. */
const ACTIVITY_CONCURRENCY = 4
/** Maximum Sandboxes accepted in one on-demand activity request (visible screen rows). */
export const ACTIVITY_LIMIT = 50
/** Commits whose changed paths are kept: a Commit never changes. */
const KEEP_CHANGES = 5000
/** Default and largest Commits per answer. */
const LIMIT = 200
/** Init jobs kept after they end. */
const KEEP_INITS = 50
/** Saved-query replies have a byte budget as well as an item limit. */
export const HISTORY_PAGE_SIZE = 20
/** History pages kept per host (Projects.historyPages). */
const HISTORY_PAGES_KEPT = 512
/** A wide page (Load all, counting) asks for this many (2.0 pages take up to 1000; one attempt, no shrinking retry). */
const HISTORY_WIDE_PAGE = 100
/** Branch Commit counts kept per host (Projects.historyCounts). */
const HISTORY_COUNTS_KEPT = 2048
/** Commits whose Branch is kept (`Projects.madeOn`). */
const MADE_ON_KEPT = 20000
/** Source Commit times kept (`Projects.sourceAt`). */
const SOURCE_AT_KEPT = 20000
/** How many of a Branch's newest Commits one `commit list` reads to name the authors of file history and blame rows. */
const AUTHOR_SEED = 200

/** A project's Size: the packed bytes it holds in its Store; `estimate` when the Store holds other projects too. */
export interface StoredSize { bytes: number, estimate: boolean }

/**
 * Each project's Size from its Store's packed bytes (`stored_bytes`, metadata
 * packs included). A Store's only project holds all of them. With several,
 * LayerFS counts per project only what its saves packed (the ledger's
 * `stored`); the rest (Inits, publications, Commits whose chunks were packed
 * before) is shared out by the raw size of each project's main, evenly when
 * none is known. Null for every project while the packed bytes are unknown.
 */
export function storedSizes(packed: number | null, projects: readonly { name: string, saves: number | null, raw: number | null }[]): Map<string, StoredSize | null> {
  const out = new Map<string, StoredSize | null>(projects.map((p) => [p.name, null]))
  if (packed === null || !projects.length) return out
  if (projects.length === 1) return out.set(projects[0]!.name, { bytes: packed, estimate: false })
  const saved = projects.reduce((a, p) => a + Math.max(0, p.saves ?? 0), 0)
  const rest = Math.max(0, packed - saved)
  const raw = projects.reduce((a, p) => a + Math.max(0, p.raw ?? 0), 0)
  for (const p of projects) {
    const weight = raw > 0 ? Math.max(0, p.raw ?? 0) / raw : 1 / projects.length
    out.set(p.name, { bytes: Math.round(Math.max(0, p.saves ?? 0) + rest * weight), estimate: true })
  }
  return out
}

/** Tagged ids: a Layer's first byte is 0x32. */
const isLayer = (id: unknown) => typeof id === 'string' && id.startsWith('32')
/** A full image digest: what the pinned CLI takes as `sandbox.create --image` before Stage 1. */
const DIGEST = /^sha256:[a-f0-9]{64}$/

/** The create phases `sandbox.create --progress` reports (2.0 spec v19: `lock` while another copy holds the image). */
const CREATE_PHASES = new Set(['inspect', 'lock', 'export', 'send', 'unpack', 'start', 'mount'])
const byteCount = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined)

/** One `sandbox.create` progress event `{ phase, done?, total? }` as a job update; anything else is no update. */
export function createPhase(progress: unknown): { phase: 'inspect' | 'lock' | 'export' | 'send' | 'unpack' | 'start' | 'mount', done?: number, total?: number } | null {
  if (!progress || typeof progress !== 'object') return null
  const p = progress as { phase?: unknown, done?: unknown, total?: unknown }
  if (typeof p.phase !== 'string' || !CREATE_PHASES.has(p.phase)) return null
  const done = byteCount(p.done), total = byteCount(p.total)
  return { phase: p.phase as 'inspect', ...(done !== undefined ? { done } : {}), ...(total !== undefined ? { total } : {}) }
}

/** A Sandbox a remove may name: any but the built-in host environment. */
function closable(name: unknown): asserts name is string {
  if (typeof name !== 'string' || !name) throw refuse(400, 'InvalidInput', 'Name the Sandbox to close.')
  if (name === HOST_ENVIRONMENT) throw Object.assign(refuse(400, 'InvalidInput', 'host is the built-in host environment and is never removed: unmount its Workspaces.'), { fix: 'layerfs workspace list --sandbox host' })
}

function checkBranch(branch: unknown): asserts branch is string {
  if (typeof branch !== 'string' || !branch || branch.includes('\0')) throw refuse(400, 'InvalidInput', 'branch must be a Branch name, main or a saved id')
}

/** Runs `fn` over `items`, `width` at a time. */
async function each<T>(items: T[], width: number, fn: (item: T, index: number) => Promise<void>): Promise<void> {
  let next = 0
  const lane = async () => {
    while (next < items.length) {
      const index = next++
      await fn(items[index], index)
    }
  }
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, lane))
}

/** Sets `key` as the newest entry of `map`, dropping the oldest past `most`. */
function keep<K, V>(map: Map<K, V>, key: K, value: V, most: number): void {
  map.delete(key)
  map.set(key, value)
  while (map.size > most) map.delete(map.keys().next().value as K)
}

/** A saved id as the file views name it: a publication on main is a Layer, else a Commit. */
export const savedRef = (id: string | null | undefined, branch?: string | null) => id ? { id, kind: isLayer(id) ? 'Layer' : 'Commit', branch: branch ?? null } : null
/**
 * A 2.0 Commit row (`commit list --detail`, `commit get --detail`) ->
 * CommitInfo: `commit`, `created_at`, `size`, `new_*_bytes`; a publication on
 * main carries `source_branch`/`source_commit` and no message.
 */
/** A Commit row's `caller`, or null (none recorded, or not a name). */
export const callerOf = (c: any): string | null => typeof c?.caller === 'string' && c.caller ? c.caller : null

export const commitInfo = (c: any, branch?: string | null): any => {
  const id = c.commit ?? c.id
  const at = msAt(c.created_at)
  return {
    id,
    branch: c.branch ?? branch ?? '',
    message: c.message ?? '',
    /** Who made it (`commit list`/`commit get` `caller`): null for a Commit made before LayerFS recorded callers, and for a publication of main. */
    caller: callerOf(c),
    at,
    parent: c.parent ?? null,
    merged: c.second_parent ?? null,
    kind: c.via ?? null,
    base: c.base ?? null,
    sourceCommit: c.source_commit ?? null,
    sourceBranch: c.source_branch ?? null,
    sourceTime: null,
    logical: c.size ?? null,
    savedKind: c.source_branch || isLayer(id) ? 'layer' : 'commit',
    ref: savedRef(id, c.branch ?? branch),
    parentRef: savedRef(c.parent ?? c.base, c.branch ?? branch),
    sourceRef: savedRef(c.source_commit, c.source_branch),
    timeStatus: at !== null ? 'recorded' : 'unavailable',
    newCanonical: c.new_canonical_bytes ?? null,
    newStored: c.new_stored_bytes ?? null,
    newMetadata: c.new_metadata_bytes ?? null,
  }
}

/** A 2.0 diff row's `change` (added, removed, modified) as the views' kind word. */
const changeKind = (change: unknown): string => { const c = String(change ?? ''); return c ? c[0]!.toUpperCase() + c.slice(1) : 'Modified' }

/** A 2.0 `op` companion as the page's operation (machine-records.ts). */
export { companionsOf, msAt, opOf }

/** A LayerFS refusal as the UI shows it: code, the SDK's text, and its detail (entity, phase, op, related). */
export const refusalOf = (error: any) => ({ code: error?.code ?? 'Failed', message: error?.message ?? String(error), detail: error?.detail ?? null, ...fixOf(error) })

/** Refusals a Store's operation gives every Store call: the page still renders what the home's records say. */
export const STORE_REFUSALS = new Set(['Busy', 'Unresolved', 'Unavailable'])

/**
 * The conversation a Sandbox belongs to, from the sessions state's bindings:
 * a project binding's `sandbox` names it. A `shared` subagent binding owns no
 * Sandbox (it follows its parent's), so it never answers, even when its
 * inherited fields name one. Never inferred from the Sandbox's name.
 */
export function sessionOfSandbox(name: string, sessions: Record<string, any> | undefined | null): string | undefined {
  for (const binding of Object.values(sessions ?? {})) {
    if (binding?.kind === 'project' && binding?.sandbox === name) return typeof binding.sessionId === 'string' ? binding.sessionId : undefined
  }
  return undefined
}

/**
 * A 2.0 Sandbox (a `sandbox list --detail` row, or `sandbox get --detail
 * --with stats`) -> SandboxInfo. `state` is one of the six with its
 * companions; `workspaces` are read only from `sandbox get` (a list row
 * leaves them `unread`). Each Workspace is `{ workspace: "<sandbox>:<name>",
 * branch, running, state, op, path, commit, base_layer, branch_moved,
 * pending_merge, commands }`; `stats.workspaces` adds its overlay and usage.
 * `sessionOf` names the conversation that owns this Sandbox, when one does
 * (`sessionId`); it is passed in so the function stays a pure row shaper.
 *
 * Records layout 4: a Sandbox is bound to no project. `stores` are the Stores
 * its daemons serve (list and get), `daemons` one row per daemon (get only),
 * and each Workspace's `project` comes from `projects` (a `workspace list
 * --detail` read, {@link workspaceProjects}); `projects` are those of its
 * Workspaces. `project` is only an earlier build's (layout 3) single project.
 * `legacy` marks a layout-3 Sandbox: this LayerFS never runs it, and removing
 * it (its records only) is the one fix.
 */
export function sandboxInfo(s: any, workspaces: any[] | null = null, sessionOf?: (name: string) => string | undefined, projects?: ReadonlyMap<string, string> | null) {
  const name = String(s.sandbox ?? s.name)
  const sessionId = sessionOf?.(name)
  const stores = Array.isArray(s.stores) ? [...new Set<string>(s.stores.filter((x: unknown): x is string => typeof x === 'string' && !!x))] : []
  const projectOf = (handle: string): string | null => projects?.get(handle) ?? null
  const known = new Set<string>()
  if (projects) for (const [handle, project] of projects) if (handle.startsWith(`${name}:`)) known.add(project)
  const stats = s.stats && typeof s.stats === 'object' ? s.stats : null
  const perWorkspace = new Map<string, any>((Array.isArray(stats?.workspaces) ? stats.workspaces : []).map((w: any) => [String(w?.workspace), w]))
  return {
    id: name,
    name,
    ...(sessionId ? { sessionId } : {}),
    state: typeof s.state === 'string' ? s.state : 'ready',
    op: opOf(s.op),
    ...companionsOf(s),
    backend: s.backend ?? null,
    route: s.route ?? null,
    project: typeof s.project === 'string' && s.project ? s.project : null,
    stores,
    projects: [...known].sort(),
    ...(Array.isArray(s.daemons) ? { daemons: s.daemons.filter((d: any) => typeof d?.store === 'string').map(daemonOf) } : {}),
    ...(legacySandbox(s) ? { legacy: true } : {}),
    image: s.image ?? null,
    // `sandbox get host` names no machine: the host environment is the host machine's
    machine: s.machine ?? (name === HOST_ENVIRONMENT ? HOST_MACHINE : null),
    ...(name === HOST_ENVIRONMENT ? { builtin: true } : {}),
    created: msAt(s.created_at),
    // the daemon's control admission and retained failures (`--with stats`, best effort)
    daemonCapacity: stats?.daemon_capacity ?? null,
    ...(s.platform ? { platform: s.platform } : {}),
    workspaces: (workspaces ?? []).filter((w) => typeof w?.workspace === 'string').map((w) => {
      const handle = String(w.workspace)
      return {
        ws: handle, name: handle.slice(handle.indexOf(':') + 1), branch: w.branch ?? '', project: (typeof w.project === 'string' && w.project) || projectOf(handle), path: w.path ?? null,
        state: typeof w.state === 'string' ? w.state : 'ready', op: opOf(w.op), ...companionsOf(w),
        // `sandbox get` names no Commit for a fork that has none of its own; its Layer is the base, as `workspace status` names it
        base: w.commit ?? w.base_layer ?? null, baseLayer: w.base_layer ?? null, headMovedSinceMount: w.branch_moved ?? null, pendingMerge: w.pending_merge ?? null,
        mountedAt: msAt(w.mounted_at), ...(typeof w.caller === 'string' && w.caller ? { caller: w.caller as string } : {}),
        ...runningOf(w), ...overlayBytesOf(perWorkspace.get(handle), !!stats), ...workspaceUsageOf(perWorkspace.get(handle), !!stats),
      }
    }),
    // the daemon process and the Sandbox's cgroup usage (`--with stats`): absent when not asked, null when not observed
    ...processOf(s),
    ...(Number.isSafeInteger(s.workspace_capacity) && s.workspace_capacity > 0 ? { workspaceCapacity: s.workspace_capacity as number } : {}),
    ...(workspaces ? {} : { unread: true }),
  }
}

/** One daemon of a layout-4 Sandbox (`sandbox get --detail` `daemons[]`): its Store, its K, and whether it runs. */
export interface SandboxDaemon {
  store: string
  /** K: the Workspaces it holds at most, as recorded when it started. */
  workspaces: number | null
  /** False while a mount starts it. */
  started: boolean
  /** Workspaces mounted when it answered. */
  mounted: number | null
  /** A host daemon that ended itself idle. */
  ended: boolean
  /** Why it did not answer. */
  message: string | null
}

const daemonOf = (d: any): SandboxDaemon => ({
  store: String(d.store),
  workspaces: Number.isSafeInteger(d.workspaces) ? d.workspaces : null,
  started: d.started !== false,
  mounted: Number.isSafeInteger(d.mounted) ? d.mounted : null,
  ended: d.ended === true,
  message: typeof d.message === 'string' && d.message ? d.message : null,
})

/** One command LayerFS says is running in a Workspace (sandbox.get `running`), whoever started it. */
export interface RunningCommand {
  execId: string
  /** When it started, epoch ms. */
  started: number
  /** The log tag of the call that started it; null when it had none. */
  tag: string | null
  /** The caller of the call that started it; null when LayerFS recorded none. */
  caller?: string | null
  /** The command's first word; null when LayerFS did not record it. */
  program: string | null
  /** This host started it from a Sandbox page (its terminal shows it). */
  own?: boolean
  /** The project session its tag names, as the Logs page labels a call. */
  session?: unknown
}

/** One Workspace's live activity (`GET /api/sandbox-activity`): running commands and uncommitted file count. */
export interface WorkspaceActivity {
  name: string
  ws?: string
  /** The project this Workspace was mounted from (`<store>/<project>`), from its own record: a Sandbox is bound to none. */
  project?: string
  branch?: string
  /** The Commit it was mounted at (`sandbox get`'s `commit`, else its base Layer). */
  commit?: string
  running: { program: string | null, started: number }[] | null
  changes: { files: number } | null
}

/** One Sandbox's activity (`GET /api/sandbox-activity`): `workspaces` is null when stopped or unreadable. */
export interface SandboxActivity {
  name: string
  state?: string | null
  workspaces: WorkspaceActivity[] | null
  error?: { code: string, message: string, detail?: unknown, fix?: string }
}

function activityRunningOf(w: any, background: (exec: string) => boolean = () => false): { program: string | null, started: number }[] | null {
  if (!w || (!('commands' in w) && !('running' in w))) return null
  const source = Array.isArray(w.commands) ? w.commands : Array.isArray(w.running) ? w.running : null
  if (!source) return null
  const running: { program: string | null, started: number }[] = []
  for (const r of source) {
    if (typeof r === 'string') {
      if (r && !background(r)) running.push({ program: null, started: 0 })
      continue
    }
    if (!r || typeof r !== 'object' || (typeof r.exec === 'string' && background(r.exec))) continue
    const started = typeof r.started === 'number' && Number.isFinite(r.started) ? r.started : (msAt(r.started_at) ?? 0)
    const program = typeof r.program === 'string' && r.program ? r.program : null
    if ((typeof r.exec === 'string' && r.exec) || program !== null || started > 0) {
      running.push({ program, started })
    }
  }
  return running.sort((a, b) => a.started - b.started)
}

function activityChangesOf(status: any): { files: number } | null {
  if (!status || typeof status !== 'object') return null
  if (typeof status.changes_count === 'number' && Number.isFinite(status.changes_count) && status.changes_count >= 0) {
    return { files: status.changes_count }
  }
  if (Array.isArray(status.changes)) return { files: status.changes.length }
  return null
}

const cancelledActivity = () => refuse(null, 'Cancelled', 'The read was dropped: nobody waits for its answer')

/** A Workspace's running commands (2.0 `sandbox get --detail`: `commands`,
 * each `{ exec, started_at, program, tag }`; the short form's `running` holds
 * the exec ids alone), oldest first; absent when LayerFS listed neither.
 */
function runningOf(w: any): { running?: RunningCommand[] | null } {
  if (!w || !('commands' in w || 'running' in w)) return {}
  const source = Array.isArray(w.commands) ? w.commands : Array.isArray(w.running) ? w.running.map((exec: unknown) => ({ exec })) : null
  if (!source) return { running: [] }
  const running: RunningCommand[] = []
  for (const r of source) {
    if (!r || typeof r.exec !== 'string' || !r.exec) continue
    running.push({
      execId: r.exec, started: msAt(r.started_at) ?? 0,
      tag: typeof r.tag === 'string' && r.tag ? r.tag : null, caller: typeof r.caller === 'string' && r.caller ? r.caller : null, program: typeof r.program === 'string' && r.program ? r.program : null,
    })
  }
  return { running: running.sort((a, b) => a.started - b.started) }
}

/** A Workspace's `overlay_bytes` (`--with stats` row): absent when stats were not read, `null` when not observed. */
function overlayBytesOf(w: any, read: boolean): { overlayBytes?: number | null } {
  if (!read) return {}
  return { overlayBytes: typeof w?.overlay_bytes === 'number' && Number.isFinite(w.overlay_bytes) && w.overlay_bytes >= 0 ? w.overlay_bytes : null }
}

/**
 * A Workspace item's `usage` (its `ws-<workspace>` cgroup: `{ cpu_usec,
 * memory_current, memory_peak, pids }`, as the Sandbox's own) and
 * `usage_reason`, by presence: absent from a worker that does not report
 * usage per Workspace (the page shows a dash), `null` with the reason when
 * there was nothing to read (no command runs, so LayerFS has removed the group).
 */
function workspaceUsageOf(w: any, read: boolean): { usage?: Usage | null, usageReason?: string } {
  if (!read) return {}
  if (!w) return { usage: null }
  const reason = typeof w.usage_reason === 'string' && w.usage_reason ? w.usage_reason : null
  return { usage: usageOf(w.usage), ...(reason ? { usageReason: reason } : {}) }
}

/** BranchInfo[] from branch.list records and the Commits read (by id). */
/**
 * BranchInfo[] from 2.0 `branch list --detail` rows (`branch`, `commit`,
 * `forked_from`, `base`) and the Commits read (by id). A Branch with no
 * Commit of its own answers the Commit it was forked at as `commit`.
 */
export function branchInfos(listed: any[], byId: Map<string, any> | null = null) {
  const merges = byId ? [...byId.values()].filter((c) => c.via === 'merge') : []
  return listed.map((b) => {
    const name = String(b.branch ?? b.name)
    if (name === 'main') return { name: 'main', head: b.commit ?? null, parent: null, forkedFrom: null, state: 'open', commits: 0 }
    const head = b.commit && b.commit !== b.forked_from ? b.commit : null
    const parent = b.forked_from ? (isLayer(b.forked_from) ? 'main' : (byId?.get(b.forked_from)?.branch ?? null)) : null
    let commits: number | null = byId ? 0 : null
    if (byId) for (const c of byId.values()) if (c.branch === name) commits!++
    // which Branches were published has no 2.0 read (§9 Q3): a Branch is open or merged
    const merged = !!head && merges.some((c) => c.branch !== name && (c.parent === head || c.second_parent === head || c.merged_from === head))
    return { name, head: b.commit ?? null, parent, forkedFrom: b.forked_from ?? null, state: merged ? 'merged' : 'open', commits }
  })
}

// ---------- saved reads (project-reads.js) ----------

const fail = (message: string) => refuse(400, 'InvalidInput', message)
const integer = (q: URLSearchParams, k: string, fallback: number, max = 2000) => {
  const n = Number(q.get(k) ?? fallback)
  if (!Number.isSafeInteger(n) || n < 1 || n > max) throw fail(`${k} must be an integer from 1 to ${max}`)
  return n
}
/** A Branch's saved pin: 2.0 `commit` (its head, or the Commit it was forked at). */
const pinOf = (b: any) => b.commit
const validate = (branch: unknown, path: unknown) => {
  if (typeof branch !== 'string' || !branch || branch.includes('\0')) throw fail('Name a Branch.')
  if (typeof path !== 'string' || !path.startsWith('/') || path.includes('\0') || path.split('/').includes('..')) throw fail('Use an absolute path.')
}

/**
 * One Init job (Connect's ProjectInitJob). Every change is a `project-init
 * { job }` event (byte steps at most one per {@link INIT_EVERY_MS}).
 */
export interface ProjectInitJob {
  id: string
  /** `<store>/<project>`. */
  name: string
  store: string
  source: string | null
  started: number
  ended: number | null
  /** LayerFS's phase (check, send, install, record), then `done`, `stopped` or `failed`. */
  step: string
  /** When each phase began, in order (a step's elapsed time; the bar's weights). */
  phases: { phase: string, at: number }[]
  /** Bytes copied of the total: only `send` (to a machine's worker) counts them. */
  progress: { phase: string | null, done: number | null, total: number | null } | null
  /** A Stop was asked: SIGTERM went (or goes, once the CLI is spawned) to its CLI. */
  stopping?: boolean
  /** Set while its call waits its turn: behind the host's running long calls (`lane`, how many run at once), or behind another call on its Store. */
  waiting?: JobWait | null
  /** Counts the job's updates: a page keeps the copy with the higher one (the POST's answer can arrive after a newer event). */
  rev?: number
  outcome: 'succeeded' | 'stopped' | 'failed' | null
  /** The new project's size in bytes (`project stats`), once it is made. */
  size: number | null
  project: any
  error: any
}

/** Init phases where a Stop is refused: `record` writes the project into the home. */
export const INIT_NO_STOP = ['record']
/** Byte updates of a running Init: at most one event per job this often. */
export const INIT_EVERY_MS = 500

export class Projects {
  /** Commit id -> its changed paths, or null when LayerFS cannot compare it. */
  readonly changes = new Map<string, any[] | null>()
  /**
   * History pages read at a named Commit (`at`/`head`), newest last: a Branch's
   * Commits before a given Commit never change, so reopening History rereads
   * only the Branches that moved.
   */
  readonly historyPages = new Map<string, unknown>()
  /**
   * Each Branch's Commit count at its last counted head: a head that moved is
   * counted only back to that head, so a live Branch costs one read per refresh.
   */
  readonly historyCounts = new Map<string, { head: string, count: number }>()
  readonly counting = new Map<string, Promise<{ head: string | null, count: number }>>()
  /**
   * `<project> <commit>` -> the Branch the Commit was made on (`commit get`
   * answers it; file history and blame do not). A Commit never moves, so the
   * answer is kept, the oldest dropped past {@link MADE_ON_KEPT}.
   */
  readonly madeOn = new Map<string, string | null>()
  /**
   * `<project> <source commit>` -> that Commit's time (null when it records none), for the
   * Layer published from it ({@link sourceTimes}). A Commit never changes, so every answer
   * is kept, the oldest dropped past {@link SOURCE_AT_KEPT}; a refused read is not kept.
   */
  readonly sourceAt = new Map<string, number | null>()
  /**
   * `<project> <commit>` -> who made it (`caller`, null when LayerFS recorded none): every
   * `commit list` and `commit get` answer names it, file history and blame do not. A Commit
   * never changes, so it is kept as {@link madeOn} is.
   */
  readonly callers = new Map<string, string | null>()
  /** Init job id -> ProjectInitJob: the Inits this host started (2.0 keeps no job registry). */
  readonly inits = new Map<string, ProjectInitJob>()
  readonly creations = new Map<string, Promise<unknown>>()
  readonly emptySources: string
  readonly storageObservations: StorageObservations
  readonly storageLedgers: ProjectStorageLedgers
  /** Sandbox creations run in the background (`background: true`), with their progress events. */
  readonly sandboxCreates: SandboxCreates
  /** Sandbox removes run as jobs (`POST /api/sandbox-removes`), with their progress events. */
  readonly sandboxRemoves: SandboxRemoves
  /** Store name -> { state, op }: set by the host (Storage.projectJoin). */
  storeJoin: (() => Promise<Map<string, { state: string, op: unknown }>>) | null = null
  /** Called when an Add project made a project (set by the host: the Storage view is read again). */
  initEnded: (() => void) | null = null

  /** Init job id -> its CLI's pid and whether its SIGTERM went. */
  private readonly initRuns = new Map<string, { pid: number | null, signalled: boolean, last: number, wait: AbortController }>()

  constructor(private readonly host: RouteHost, private readonly kill: (pid: number, signal: NodeJS.Signals) => void = killGroup) {
    this.emptySources = join(host.root, 'tmp', 'sources')
    this.sandboxCreates = new SandboxCreates((type, data) => host.emit(type, data), () => {}, kill)
    this.sandboxRemoves = new SandboxRemoves((type, data) => host.emit(type, data), kill)
    // statistics journals and ledgers describe this home's Stores: they live in it
    this.storageObservations = new StorageObservations(host.stats, host.home)
    this.storageLedgers = new ProjectStorageLedgers(host.stats, host.home, () => host.lfs(), (line) => host.log(line))
  }

  get lfs() { return this.host.lfs() }

  /** The conversation that owns a Sandbox, from the host's sessions state (none: undefined). */
  private readonly sessionOf = (name: string): string | undefined => this.host.sessionOf?.(name)

  private log(line: string): void { this.host.log(line) }

  /**
   * The Branch each of `ids` was made on: those in `own` are `branch`'s own;
   * the rest are asked once each (`commit get`, at most 4 at a time) and kept.
   * A Commit LayerFS cannot read answers null (the view names no Branch).
   */
  private async branchesOf(project: string, ids: readonly string[], branch: string): Promise<Map<string, string | null>> {
    const out = new Map<string, string | null>()
    const ask: string[] = []
    for (const id of new Set(ids)) {
      if (this.madeOn.has(`${project} ${id}`)) out.set(id, this.madeOn.get(`${project} ${id}`)!)
      else ask.push(id)
    }
    for (let i = 0; i < ask.length; i += 4) {
      await Promise.all(ask.slice(i, i + 4).map(async (id) => {
        let made: string | null = null
        try { const c: any = await this.lfs.commit.get(project, id); made = typeof c?.branch === 'string' && c.branch ? c.branch : null; this.keepCaller(project, id, c) } catch { out.set(id, null); return }
        out.set(id, made)
        this.madeOn.set(`${project} ${id}`, made)
        if (this.madeOn.size > MADE_ON_KEPT) this.madeOn.delete(this.madeOn.keys().next().value!)
      }))
    }
    return out
  }

  /** Keeps the caller a `commit list`/`commit get` row of `id` names (an answer without one: none recorded). */
  private keepCaller(project: string, id: unknown, row: any): void {
    if (typeof id !== 'string' || !id || !row || typeof row !== 'object') return
    keep(this.callers, `${project} ${id}`, callerOf(row), MADE_ON_KEPT)
  }

  /**
   * Who made each of `ids` (file history and blame rows name no author): kept answers first,
   * then one `commit list` of `branch` at `at` (its newest {@link AUTHOR_SEED} Commits), then
   * `commit get` for each still unknown, at most 4 at a time; every answer is kept. A Commit
   * LayerFS cannot read is left out (the view names no author for it).
   */
  private async callersOf(project: string, ids: readonly string[], branch: string, at: string): Promise<Map<string, string | null>> {
    const out = new Map<string, string | null>()
    const unknown = () => [...new Set(ids)].filter((id) => !out.has(id))
    const fromKept = () => { for (const id of unknown()) if (this.callers.has(`${project} ${id}`)) out.set(id, this.callers.get(`${project} ${id}`)!) }
    fromKept()
    if (unknown().length) {
      await this.commitPage(project, branch, at, AUTHOR_SEED).catch(() => null)
      fromKept()
    }
    const ask = unknown()
    for (let i = 0; i < ask.length; i += 4) {
      await Promise.all(ask.slice(i, i + 4).map(async (id) => {
        try {
          const c: any = await this.lfs.commit.get(project, id)
          this.keepCaller(project, id, c)
          out.set(id, callerOf(c))
          if (typeof c?.branch === 'string' && c.branch && !this.madeOn.has(`${project} ${id}`)) keep(this.madeOn, `${project} ${id}`, c.branch, MADE_ON_KEPT)
        } catch { /* unreadable: no author named */ }
      }))
    }
    return out
  }

  private async saved(project: string, branch: string, pin: string | null | undefined): Promise<string> {
    if (pin) {
      if (!/^[0-9a-f]{66}$/.test(pin)) throw fail('A saved pin must be a full 66-hex id.')
      return pin
    }
    return pinOf(await this.lfs.branch.get(project, branch))
  }

  // ---------- status ----------

  /**
   * HostStatus: the linked LayerFS, the home and what it holds, plus the
   * runtime facts (`runtime`, from `ctx.layerfs.status()`).
   */
  async status(runtime: any) {
    const platform = process.platform === 'darwin' ? 'macos' : process.platform === 'win32' ? 'windows' : 'linux'
    const base = {
      platform,
      mode: 'real',
      layerfs: runtime?.version ?? null,
      settings: { state: this.host.root, home: this.host.home, cli: this.host.cli() },
      runtime,
    }
    const [machines, stores] = await Promise.all([machineRows(this.lfs), this.lfs.store.list()])
    return {
      ...base,
      daemon: await this.daemonStatus(),
      machines: machines.map((m) => ({ name: m.name, platform: m.platform, state: m.state })),
      stores: (stores.items ?? []).length,
    }
  }

  /** macOS: whether the host machine (`macos-host`) has its daemon recorded (null elsewhere). */
  private async daemonStatus(): Promise<{ recorded: boolean, why: string | null } | null> {
    if (process.platform !== 'darwin') return null
    try {
      const recorded = (await this.lfs.machine.get(HOST_MACHINE, { detail: true }))?.daemon ?? null
      return recorded ? { recorded: true, why: null } : { recorded: false, why: this.host.daemon() ? 'the host daemon was not recorded' : 'no configured CLI or daemon' }
    } catch (error: any) {
      return { recorded: false, why: `the host daemon was not recorded: ${error?.message ?? error}` }
    }
  }

  // ---------- projects ----------

  /** ProjectSummary of a project.list/get record. `join` (Store name -> { state, op }) adds the Store's state. */
  summary(p: any, join: Map<string, { state: string, op: unknown }> | null = null) {
    const key = keyOf(p)
    return {
      name: key.slice(key.indexOf('/') + 1),
      key,
      store: p.store ?? key.split('/')[0],
      kind: p.engine ?? null,
      machine: p.machine ?? null,
      created: msAt(p.created_at),
      // the project's own 2.0 state (busy init/delete, broken unresolved), when not ready
      ...(typeof p.state === 'string' && p.state !== 'ready' ? { state: p.state, op: opOf(p.op), ...companionsOf(p) } : {}),
      demo: null,
      run: null,
      ...(join ? { storeState: join.get(p.store)?.state ?? null, storeOp: join.get(p.store)?.op ?? null } : {}),
    }
  }

  /**
   * Starts an Init of `<store>/<name>` from a folder or an empty source, into
   * the existing Store `store` (2.0 never makes a Store at Init). Answers the
   * job; Init goes on while the window that asked stops polling.
   */
  async create(input: any) {
    const { name, source, store } = input ?? {}
    if (typeof store !== 'string' || !store) throw refuse(400, 'InvalidInput', 'Choose the Store the project goes into.')
    if (typeof name !== 'string' || !/^[a-z0-9](?:[a-z0-9_.-]{0,61}[a-z0-9])?$/.test(name)) throw refuse(400, 'InvalidInput', 'Project names use lowercase letters, numbers, dots, underscores and hyphens, with a letter or number at each end (maximum 63 characters).')
    const { key } = projectRef(`${store}/${name}`)
    if ([...this.inits.values()].some((j) => j.name === key && !j.ended)) throw refuse(409, 'Exists', `${key} is being created`)
    if (source !== undefined) this.checkSource({ source })
    let emptySource: string | undefined
    if (source === undefined) {
      mkdirSync(this.emptySources, { recursive: true, mode: 0o700 })
      emptySource = mkdtempSync(join(this.emptySources, 'empty-'))
    }
    const job: ProjectInitJob = { id: randomUUID(), name: key, store, source: source ?? null, started: Date.now(), ended: null, step: 'check', phases: [], progress: null, outcome: null, size: null, project: null, error: null }
    keep(this.inits, job.id, job, KEEP_INITS)
    const run = { pid: null as number | null, signalled: false, last: 0, wait: new AbortController() }
    this.initRuns.set(job.id, run)
    const on_progress = (p: any) => {
      const phase = typeof p?.phase === 'string' ? p.phase : null
      const moved = !!phase && phase !== job.phases.at(-1)?.phase
      if (moved) job.phases.push({ phase: phase!, at: Date.now() })
      if (phase) job.step = phase
      job.progress = { phase, done: typeof p?.done === 'number' ? p.done : null, total: typeof p?.total === 'number' && p.total > 0 ? p.total : null }
      // a new phase at once; byte steps and keep-alives at most every INIT_EVERY_MS
      if (moved || Date.now() - run.last >= INIT_EVERY_MS) this.sendInit(job)
    }
    const on_spawn = (pid: number) => { run.pid = pid; if (job.waiting) { job.waiting = null; this.sendInit(job) } if (job.stopping) this.signalInit(job) }
    // waiting its turn (4 long calls run at once; one CLI per Store): the card says so, and a Stop takes it out of the queue
    const on_wait = (why: JobWait) => { job.waiting = why; this.sendInit(job) }
    const completion = Promise.resolve()
      .then(() => this.lfs.project.init(key, source ?? emptySource, { on_progress, on_spawn, on_wait, wait_signal: run.wait.signal }))
      .then(
        async (made) => {
          // the size the end words name; a Store that can't answer leaves it out
          const stats: any = await Promise.resolve().then(() => this.lfs.project.stats(key)).catch(() => null)
          const size = typeof stats?.size === 'number' ? stats.size : null
          Object.assign(job, { step: 'done', outcome: 'succeeded', size, project: this.summary({ ...made, project: made?.project ?? key }) })
          this.initEnded?.()
        },
        (error: any) => {
          // LayerFS's clean stop (exit 130, `Stopped`, nothing committed): the project was never made
          const stopped = error?.code === 'Stopped' && error?.detail?.committed !== true && (!error?.transport || error.transport === 'refusal')
          Object.assign(job, { step: stopped ? 'stopped' : 'failed', outcome: stopped ? 'stopped' : 'failed', error: stopped ? null : { ...refusalOf(error), ...(error?.transport ? { transport: error.transport } : {}) } })
          if (!stopped) this.log(`[host] creating ${key}: ${error?.message ?? error}`)
        },
      )
      .finally(() => {
        job.ended = Date.now()
        job.waiting = null
        if (emptySource) rmSync(emptySource, { recursive: true, force: true })
        this.creations.delete(job.id)
        this.initRuns.delete(job.id)
        this.sendInit(job)
      })
    this.creations.set(job.id, completion)
    this.sendInit(job)
    return { ...job }
  }

  /**
   * Stop of a running Init: SIGTERM to its CLI, which LayerFS turns into a
   * stop before or during install (`Stopped`, nothing committed: the project
   * is never made). Refused in `record`, where it writes the project into the
   * home ({@link INIT_NO_STOP}), and for an Init that has ended. A Stop before
   * the CLI is spawned takes it out of its queue (it never starts: stopped).
   */
  stopInit(id: string) {
    const job = this.inits.get(id)
    if (!job) throw refuse(404, 'NotFound', 'The project creation task is no longer available. Refresh Projects to check its result.')
    if (job.ended) throw refuse(409, 'Conflict', `Adding ${job.name} has already ended`)
    if (INIT_NO_STOP.includes(job.step)) throw refuse(409, 'Busy', `${job.name} is being recorded and can no longer be stopped`)
    const first = !job.stopping
    job.stopping = true
    const run = this.initRuns.get(job.id)
    if (run && !run.pid) run.wait.abort()
    this.signalInit(job)
    if (first) this.sendInit(job)
    return { ...job }
  }

  private signalInit(job: ProjectInitJob): void {
    const run = this.initRuns.get(job.id)
    if (!run?.pid || run.signalled || job.ended) return
    try {
      this.kill(run.pid, 'SIGTERM')
      run.signalled = true
    } catch (error: any) {
      if (error?.code === 'ESRCH') run.signalled = true
      else this.log(`[host] stopping ${job.name}: SIGTERM to ${run.pid} failed: ${error?.code ?? ''} ${error?.message ?? error}`)
    }
  }

  private sendInit(job: ProjectInitJob): void {
    const run = this.initRuns.get(job.id)
    if (run) run.last = Date.now()
    job.rev = (job.rev ?? 0) + 1
    this.host.emit('project-init', { type: 'project-init', job: { ...job } })
  }

  /**
   * A folder an Init may copy from: an existing absolute directory outside the
   * LayerFS home. Reads no file in it; answers
   * `{ source }` (the real path) or refuses. The dialog calls it before it
   * makes a Store, so a wrong folder leaves no empty Store behind.
   */
  checkSource(input: any): { source: string } {
    const source = input?.source
    if (typeof source !== 'string' || !isAbsolute(source) || source.includes('\0') || !statSync(source, { throwIfNoEntry: false })?.isDirectory()) {
      throw refuse(400, 'InvalidInput', 'Choose an existing absolute source folder.')
    }
    const real = realpathSync(source)
    // the home holds the Stores: copying it into one of them is never meant
    const home = safeReal(this.host.home)
    const rel = home ? relative(home, real) : '..'
    if (!(rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel))) throw refuse(400, 'InvalidInput', `Choose a folder outside the LayerFS home (${this.host.home}).`)
    return { source: real }
  }

  /** One of this host's Init jobs. */
  async init(id: string) {
    const job = this.inits.get(id)
    if (!job) throw refuse(404, 'NotFound', 'The project creation task is no longer available. Refresh Projects to check its result.')
    return { ...job }
  }

  /** The Inits this host started, newest first. */
  initJobs() {
    return [...this.inits.values()].reverse().map((j) => ({ ...j }))
  }

  /** Whether an Init is running (for runtime admission). */
  busy(): boolean { return [...this.inits.values()].some((j) => !j.ended) || this.creations.size > 0 || this.sandboxRemoves.busy() }

  /** ProjectSummary[]. */
  async list(fresh = false) {
    const records = await pages((p) => this.lfs.project.list({ ...p, detail: true, ...(fresh ? { timeout_ms: READ_TIMEOUT_MS } : {}) }))
    // set by the host (Storage.projectJoin); a failure leaves the field out
    const join = this.storeJoin ? await this.storeJoin().catch(() => null) : null
    return records.map((p) => this.summary(p, join))
  }

  /** `project get --detail` of a key (the long form names the project, its engine, machine and created_at). */
  async record(key: string): Promise<any> {
    const project = projectRef(key).key
    const got: any = await this.lfs.project.get(project, { detail: true })
    return { ...got, project: got?.project ?? project }
  }

  /**
   * ProjectState from the Store alone: its Branch metadata, its Sandbox
   * records and the Store's state. No Sandbox is asked. While its Store is
   * busy or broken, Store calls are refused (Busy, Unresolved, Unavailable);
   * while it is blocked (its machine is not ready) none is made (U3): the
   * page then gets what the home's records say, the Store's state and its
   * companions, and the refusal in `refusal`, with no Branches.
   */
  async state(key: string) {
    const record = await this.record(key)
    const project = keyOf(record)
    // store.get first (records only): on a stopped machine no Store call is made (U3); the banner offers Start
    const status = await this.lfs.store.get(record.store, { detail: true }).catch(() => null)
    const down = status?.state === 'blocked'
    const [listed, sandboxes] = await Promise.all([
      down
        ? { refused: null }
        : pages((p) => this.lfs.branch.list(project, { ...p, detail: true })).catch((error: any) => {
            if (STORE_REFUSALS.has(error?.code)) return { refused: refusalOf(error) }
            throw error
          }),
      pages((p) => this.lfs.sandbox.list({ project, ...p, detail: true })).catch((error: any) => (this.log(`[host] sandbox.list of ${project}: ${error?.message ?? error}`), [] as any[])),
    ])
    const named = await this.namedWorkspaces(sandboxes)
    const facts = companionsOf(status)
    const storeFacts = { storeState: status?.state ?? null, storeOp: opOf(status?.op), storeBlockedBy: facts.blockedBy ?? null, storeReason: facts.reason ?? null, storeFix: facts.fix ?? null }
    // the Store's size is `store get --with stats` (it opens the Store): the Storage tab reads it
    const store = { path: null, bytes: null }
    if (!Array.isArray(listed)) {
      return {
        project: { ...this.summary(record), ...storeFacts, refusal: listed.refused },
        branches: [],
        layers: [],
        sandboxes: sandboxes.map((s) => sandboxInfo(s, null, this.sessionOf, named)),
        last: null,
        commits: null,
        store,
        storage: null,
      }
    }
    // Every project tab needs this shell. History must never gate Files,
    // Storage or Sandboxes; load saved revisions through their paged routes.
    const main = listed.find((b: any) => b.branch === 'main')
    return {
      project: { ...this.summary(record), ...storeFacts },
      branches: branchInfos(listed),
      // 2.0 lists none of main's Layers but its newest (§9 Q3)
      layers: main?.commit ? [{ id: main.commit, message: '', at: null, from: null }] : [],
      sandboxes: sandboxes.map((s) => sandboxInfo(s, null, this.sessionOf, named)),
      last: null,
      commits: null,
      store,
      // the Store's totals have no 2.0 call (§9 Q4)
      storage: null,
    }
  }

  /**
   * What mounts the project now, grouped by Sandbox: one `workspace list
   * --project --detail` read (records layout 4). Rows are shaped like the
   * earlier Sandbox records answer; a Sandbox with no matching mount is not in
   * the answer, and a mount's own `caller` stays on its Workspace row.
   */
  async sandboxes(key: string, query?: URLSearchParams) {
    const { key: project } = projectRef(key)
    const by = query?.get('by')
    // each Sandbox's machine from sandbox.list --detail (workspace.list has none; a plain list names no machine): a PostgreSQL project's Workspaces may sit on several machines
    const [rows, boxes] = await Promise.all([
      pages((p) => this.lfs.workspace.list({ project, detail: true, ...(by ? { by } : {}), ...p })),
      pages((p) => this.lfs.sandbox.list({ ...p, detail: true })).catch(() => [] as any[]),
    ])
    const machineOf = new Map<string, string>(boxes.flatMap((b: any) => {
      const name = typeof b?.sandbox === 'string' && b.sandbox ? b.sandbox : typeof b?.name === 'string' ? b.name : ''
      return name && typeof b?.machine === 'string' && b.machine ? [[name, b.machine] as [string, string]] : []
    }))
    const grouped = new Map<string, any[]>()
    for (const row of rows as any[]) {
      const handle = typeof row?.workspace === 'string' ? row.workspace : ''
      if (!handle.includes(':')) continue
      const sandbox = typeof row.sandbox === 'string' && row.sandbox ? row.sandbox : handle.slice(0, handle.indexOf(':'))
      if (!grouped.has(sandbox)) grouped.set(sandbox, [])
      grouped.get(sandbox)!.push({
        workspace: handle, branch: row.branch ?? '', project: row.project ?? project, path: row.path ?? null,
        mounted_at: row.mounted_at, caller: row.caller ?? null, commands: row.commands ?? row.running ?? [], running: row.running ?? [],
      })
    }
    return [...grouped].map(([name, workspaces]) => {
      const info = sandboxInfo({ sandbox: name, state: 'ready', machine: machineOf.get(name) ?? (name === HOST_ENVIRONMENT ? HOST_MACHINE : null) }, workspaces, this.sessionOf, new Map())
      for (const w of info.workspaces) this.background?.strip(w)
      return info
    })
  }

  /** The projects of the Workspaces `rows` list ({@link workspaceProjects}); none read when no row lists a Workspace. */
  private async namedWorkspaces(rows: any[]): Promise<Map<string, string>> {
    if (!rows.some((r) => Array.isArray(r?.workspaces) ? r.workspaces.length > 0 : r?.workspaces_not_listed === true)) return new Map()
    return workspaceProjects(this.lfs)
  }

  /**
   * A new Sandbox for the project: `{ name, machine?, image?, workspaces?, mount?, start?, background? }`
   * (docs/specs/sandbox-images.md §4.1). A sqlite project's Sandboxes run on
   * its Store's machine (another is Unsupported); a PostgreSQL project's on
   * `machine` when one is named (any machine whose platform runs PostgreSQL
   * Sandboxes; LayerFS refuses the rest), else placement.ts's order (its
   * last machine, a machine its database was reached from, the host machine; never a
   * broken or stopped one). Records layout 4 binds no Sandbox to the project:
   * this is {@link createEnvironment} on that machine, then `mount` (a side
   * Branch) mounted from the project into it ("Continue in a new Sandbox").
   */
  async createSandbox(key: string, body: any = {}) {
    const record = await this.record(key)
    const project = keyOf(record)
    // a sqlite project's Sandboxes run on its Store's machine (LayerFS's default); a PostgreSQL one's on the machine named, else placement.ts's
    // (null: none named, and LayerFS's refusal, with its attach fix or `next.machines`, is the answer)
    const storeName = String(record.store ?? project.split('/')[0])
    const storeRecord: any = await this.lfs.store.get(storeName, { detail: true }).catch(() => null)
    const postgresql = (storeRecord?.engine ?? record.engine) === 'postgresql'
    let machine: string | null = storeRecord?.machine ?? record.machine ?? null
    if (postgresql) {
      const named = typeof body?.machine === 'string' && body.machine ? body.machine : null
      if (!named) {
        const sandboxes = await this.lfs.sandbox.list({ project, detail: true }).then((r: any) => r?.items ?? [], () => [])
        machine = pgPlacement(await machineRows(this.lfs), { last: lastUsed(sandboxes), attached: attachedFrom(storeRecord) })
      } else machine = named
    }
    return this.createEnvironment({ ...(body ?? {}), project, machine, legacyMachine: postgresql && machine ? machine : null })
  }

  /**
   * A new Sandbox: `{ name, machine?, image?, workspaces?, start?, background?, project?, mount? }`
   * (`POST /api/sandboxes`). Records layout 4: an environment on `machine`
   * (default: this host's machine) bound to no project; its first mount from a
   * Store starts that Store's daemon in it. `workspaces` is K, the Workspaces
   * each of its daemons holds (1 to 256; default: the machine's, else 16).
   * With `project` and `mount` (a side Branch), the Branch is mounted into it
   * once it runs (phase `mount`).
   *
   * `image` is a string. Until the pinned CLI declares references (Stage 1,
   * `imageRefs`), only a full `sha256:` digest is taken: anything else is
   * refused 501 `Unsupported` with `detail.need: 'image-refs'`, since the CLI
   * would drop it silently. `start: true` runs machine.start first (the
   * "Start and create" button). `background: true` answers `202 { creation }`
   * and runs the create as a job ({@link SandboxCreates}); without it the
   * route waits and answers sandbox.create's result.
   */
  async createEnvironment(body: any = {}) {
    const { name, image, mount: rawMount } = body ?? {}
    if (typeof name !== 'string' || !name) throw refuse(400, 'InvalidInput', 'A Sandbox needs a name.')
    const project = typeof body.project === 'string' && body.project ? projectRef(body.project).key : undefined
    let mount: string | undefined
    if (rawMount !== undefined && rawMount !== null && rawMount !== '') {
      checkBranch(rawMount)
      if (rawMount === 'main') throw refuse(400, 'InvalidInput', 'Only side Branches are mounted: fork a Branch from main and mount that.')
      if (!project) throw refuse(400, 'InvalidInput', 'Name the project whose Branch is mounted.')
      mount = rawMount
    }
    let workspaces: number | undefined
    if (body.workspaces !== undefined && body.workspaces !== null && body.workspaces !== '') {
      const k = Number(body.workspaces)
      if (!Number.isSafeInteger(k) || k < 1 || k > 256) throw refuse(400, 'InvalidInput', 'Workspaces per daemon is a whole number from 1 to 256.')
      workspaces = k
    }
    const machine: string | null = typeof body.machine === 'string' && body.machine ? body.machine : null
    if (image !== undefined && image !== null && image !== '' && typeof image !== 'string') throw refuse(400, 'InvalidInput', 'Name the image as a string: its id (a sha256 digest) or a reference.')
    const picked = typeof image === 'string' && image ? image : undefined
    const features = await cliFeatures(this.host)
    if (picked && !DIGEST.test(picked) && features.imageStage < 1) {
      throw Object.assign(refuse(501, 'Unsupported', `The pinned LayerFS CLI takes a Sandbox image only by its full sha256 digest, not ${JSON.stringify(picked)}. Pick an image from the list, or pin a LayerFS that takes image references.`), { detail: { need: 'image-refs' } })
    }
    if (!features.sandboxEnvironments) {
      if (!project) throw Object.assign(refuse(501, 'Unsupported', 'The pinned LayerFS CLI binds each Sandbox to one project: pin a LayerFS whose Sandboxes take Workspaces from any project.'), { detail: { need: 'sandbox-environments' } })
      if (workspaces !== undefined) throw Object.assign(refuse(501, 'Unsupported', 'The pinned LayerFS CLI takes no Workspaces per daemon.'), { detail: { need: 'sandbox-environments' } })
    }
    // Stage 1: a Docker image whose copy cannot fit is refused before the export starts (D8), in LayerFS's own `Capacity` shape (its refusal is the real answer)
    const target = machine ?? HOST_MACHINE
    if (picked && features.imageStage === 1) {
      const short = await this.spaceFor(target, picked)
      if (short) throw Object.assign(refuse(507, 'Capacity', `${picked} needs ${short.need} bytes on ${target}; it has ${short.free} free.`), { detail: { needed_bytes: short.need, free_bytes: short.free, path: null }, fix: `layerfs machine prune ${target} --unused` })
    }
    const start = body.start === true
    const input = { ...(project ? { project } : {}), name, machine: machine ?? '', ...(picked ? { image: picked } : {}), ...(workspaces ? { workspaces } : {}), ...(mount ? { mount } : {}), ...(start ? { start: true } : {}) }
    const legacyMachine: string | null = typeof body.legacyMachine === 'string' && body.legacyMachine ? body.legacyMachine : null
    // `hooks` (a background job's): its CLI call waits its turn with them, and a Stop before the CLI runs aborts `wait_signal`
    const run = async (report: Report, hooks?: JobHooks) => {
      if (hooks?.wait_signal.aborted) throw stoppedBefore(null)
      if (start && input.machine) {
        report({ phase: 'machine' })
        // the start is a machine job with its own Stop: a Stop of the create never signals it, the create just never runs
        try { await this.startMachine(input.machine) } catch (error) {
          if (hooks?.wait_signal.aborted) throw stoppedBefore('machine')
          throw error
        }
        if (hooks?.wait_signal.aborted) throw stoppedBefore('machine')
        report({ phase: 'queued' })
      }
      // the CLI's create phases (inspect, lock, export, send, unpack, start) as the job's, bytes while a phase reports them
      const progress = { ...(features.createProgress ? { on_progress: (p: unknown) => { const u = createPhase(p); if (u) report(u) } } : {}), ...(hooks ?? {}) }
      let made: any
      try {
        // the long form: a refusal keeps its `detail`, so a worker of another build is told apart (#92)
        if (features.sandboxEnvironments) {
          // the host machine is LayerFS's default: named only when it is another
          const on = machine && !isHostName(machine) ? { machine } : {}
          made = await this.lfs.sandbox.create(name, { ...on, ...(picked ? { image: picked } : {}), ...(workspaces ? { workspaces } : {}), ...progress, detail: true })
        } else {
          made = await this.lfs.sandbox.create(project, name, { ...(legacyMachine ? { machine: legacyMachine } : {}), ...(picked ? { image: picked } : {}), ...(mount ? { mount } : {}), ...progress, detail: true })
        }
      } catch (error: any) {
        // a machine whose worker is of another build: both builds and the person's Start with this build, not LayerFS's bare refusal
        throw await namedOtherBuild(error, this.lfs, legacyMachine ?? target)
      }
      this.sandboxCreates.created(name)
      this.sandboxMade(name)
      if (mount && project && features.sandboxEnvironments) {
        report({ phase: 'mount' })
        try { await this.lfs.workspace.mount(project, mount, { sandbox: name }) } finally { this.forget(name) }
      }
      return made
    }
    if (body.background === true) return new Answer(202, { creation: this.sandboxCreates.admit(input, run, { signalStop: features.signalStop.includes('sandbox.create') }) })
    return run(() => {})
  }

  /** Stage 1's disk precheck of a create; the router wires Machines.spaceFor (none: no precheck). */
  spaceFor: (machine: string, image: string) => Promise<{ need: number, free: number } | null> = async () => null

  /** A Sandbox was made: the router wires the metrics sampler's `created` (no stale "daemon not running" point). */
  sandboxMade: (name: string) => void = () => {}

  /**
   * machine.start of `name` before a create (`start: true`), only when it is
   * stopped: Machines.startStopped, the one placement rule, which the router
   * wires (a start job, machine-jobs.ts). There is no default of its own.
   */
  startMachine!: (name: string) => Promise<unknown>

  /** One Sandbox with its Workspaces (sandbox.get). */
  async sandbox(name: string) {
    if (typeof name !== 'string' || !name) throw refuse(400, 'InvalidInput', 'Name the Sandbox.')
    const callers = new Map<string, string>()
    const rows = new Map<string, WorkspaceRecord>()
    const [record, records] = await Promise.all([sandboxObservation(this.lfs, name), workspaceRecords(this.lfs, name, callers, rows)])
    const named = new Map([...records].filter((e): e is [string, string] => !!e[1]))
    // an earlier build's Sandbox: `sandbox get` asks it nothing (no daemons), its Workspace records remain
    const legacy = legacySandbox(record, [...records.keys()].filter((ws) => ws.startsWith(`${name}:`)).length)
    const info = sandboxInfo({ ...record, sandbox: record?.sandbox ?? name, ...(legacy ? { legacy: true } : {}) }, Array.isArray(record?.workspaces) ? record.workspaces : [], this.sessionOf, named)
    // running commands: which ones this host's Sandbox pages started (by exact exec id), and whose session a tag names
    const tags = new Map<string, string | null>()
    for (const w of info.workspaces) for (const r of w.running ?? []) if (r.tag) tags.set(r.tag, r.caller ?? null)
    let labels: Record<string, unknown> = {}
    if (tags.size) { try { labels = await this.host.labelTags?.([...tags].map(([tag, caller]) => ({ tag, caller }))) ?? {} } catch { /* a label is optional */ } }
    for (const w of info.workspaces) {
      // who mounted it (workspace list names it, sandbox get does not)
      if (!w.caller && callers.has(w.ws)) w.caller = callers.get(w.ws)!
      this.background?.strip(w)
      for (const r of w.running ?? []) {
        r.own = this.ownExec?.(w.ws, r.execId) ?? false
        if (r.tag && labels[r.tag]) r.session = labels[r.tag]
      }
    }
    // mounted in LayerFS's records, not held by the Sandbox now: listed apart (every reader of `workspaces` takes those as live)
    const unheld = legacy ? [] : unheldWorkspaces(rows, name, info.workspaces.map((w: { ws: string }) => w.ws))
    return unheld.length ? { ...info, unheld } : info
  }

  /** Whether this host's Sandbox pages started command `execId` in Workspace `ws` (set by the router from commands.ts). */
  ownExec?: (ws: string, execId: string) => boolean
  /** The plugin's own background reads in a Workspace (background-execs.ts): left out of every `running` (set by the router). */
  background?: BackgroundExecs

  /**
   * Mounts a Workspace in Sandbox `name`: `{ project, branch, fork?, name? }`.
   * Records layout 4: the mount names the project (`workspace mount <project>
   * <branch> --sandbox S`), and its first mount from a Store starts that
   * Store's daemon in the Sandbox. Only side Branches are mounted (owner D14:
   * mounting main is refused), so `fork: true` first forks `branch` from main.
   * An earlier LayerFS (one project per Sandbox) takes no `project`. Answers
   * workspace.mount's result.
   */
  async mount(sandbox: string, body: any = {}) {
    // `session`: mounted from a conversation's Workspaces tab, for its agent (the conversation's caller);
    // without it (a machine's or project's page) the app mounts it (dsh-admin) and no agent owns it
    const session = body?.session
    if (session === undefined || session === null || session === '') return this.mountAs(sandbox, body)
    if (typeof session !== 'string') throw refuse(400, 'InvalidInput', 'session names a conversation.')
    if (!this.host.forSession) throw refuse(501, 'Unsupported', 'This host mounts for no conversation.')
    const project = typeof body.project === 'string' && body.project ? projectRef(body.project).key : ''
    return this.host.forSession(session, project, 'mount', () => this.mountAs(sandbox, body))
  }

  private async mountAs(sandbox: string, { project: rawProject, branch, fork = false, from, at, name, path, host = false }: any = {}) {
    if (typeof sandbox !== 'string' || !sandbox) throw refuse(400, 'InvalidInput', 'Name the Sandbox.')
    checkBranch(branch)
    if (branch === 'main') throw refuse(400, 'InvalidInput', 'Only side Branches are mounted: fork a Branch from main and mount that.')
    // fork: `branch` is the new Branch, forked from `from` (main when left out) at its head, or at Commit `at`
    if (from !== undefined && from !== null) checkBranch(from)
    if (at !== undefined && at !== null && (typeof at !== 'string' || !/^[0-9a-f]{4,128}$/i.test(at))) throw refuse(400, 'InvalidInput', 'at is a Commit id.')
    if (!fork && (from || at)) throw refuse(400, 'InvalidInput', 'from and at name where a forked Branch starts: send fork: true.')
    const forkFrom = typeof from === 'string' && from ? from : 'main'
    const forkOpts = typeof at === 'string' && at ? { at } : {}
    const lfs = this.lfs
    const features = await cliFeatures(this.host)
    const environments = features.sandboxEnvironments
    // host mode: the built-in `host` environment (or `host: true`) mounts on this host, `--host [--path P]`
    if (host === true || sandbox === HOST_ENVIRONMENT) {
      if (!features.hostMode) throw refuse(501, 'Unsupported', 'The pinned LayerFS mounts Workspaces only in Sandboxes: pin one with host mode to mount on this host.')
      if (path !== undefined && path !== null && (typeof path !== 'string' || !isAbsolute(path))) throw refuse(400, 'InvalidInput', 'The host path is an absolute folder (an empty one of yours).')
      const key = typeof rawProject === 'string' && rawProject ? projectRef(rawProject).key : null
      if (!key) throw refuse(400, 'InvalidInput', 'Name the project whose Branch is mounted.')
      if (fork) { await this.assertRoom(HOST_ENVIRONMENT, key); await lfs.branch.fork(key, branch, forkFrom, forkOpts) }
      try {
        return await this.forkedMount(fork, key, branch, () => lfs.workspace.mount(key, branch, { host: true, ...(path ? { path } : {}), ...(name ? { name } : {}) }))
      } finally { invalidateSandbox(lfs, HOST_ENVIRONMENT) }
    }
    let project = typeof rawProject === 'string' && rawProject ? projectRef(rawProject).key : null
    // an earlier LayerFS's Sandbox has one project: read only to fork a Branch of it
    if (!environments && fork && !project) project = (await lfs.sandbox.get(sandbox, { detail: true }))?.project ?? null
    if (!project && (environments || fork)) throw refuse(400, 'InvalidInput', 'Name the project whose Branch is mounted.')
    if (fork) { if (environments) await this.assertRoom(sandbox, project!); await lfs.branch.fork(project!, branch, forkFrom, forkOpts) }
    try {
      return await this.forkedMount(fork, project, branch, () => environments
        ? lfs.workspace.mount(project, branch, { sandbox, ...(name ? { name } : {}) })
        : lfs.workspace.mount(sandbox, branch, name ? { name } : {}))
    } finally { invalidateSandbox(lfs, sandbox) }
  }

  /**
   * Records layout 4: a Sandbox runs one daemon per Store, each holding at most
   * K Workspaces. Before a fork, a full daemon for `project`'s Store is refused
   * in LayerFS's own Capacity shape, so the refusal leaves no new Branch behind.
   * A read that fails, or a Store with no daemon yet, leaves the answer to the mount.
   */
  private async assertRoom(sandbox: string, project: string): Promise<void> {
    let record: any
    try { record = await this.lfs.sandbox.get(sandbox, { detail: true, timeout_ms: READ_TIMEOUT_MS }) } catch { return }
    const store = projectRef(project).store
    const daemon = Array.isArray(record?.daemons) ? record.daemons.find((d: any) => d?.store === store) : null
    if (!daemon || daemon.ended || !Number.isSafeInteger(daemon.workspaces) || !Number.isSafeInteger(daemon.mounted)) return
    if (daemon.mounted < daemon.workspaces) return
    throw Object.assign(refuse(507, 'Capacity', `Sandbox ${sandbox}'s daemon of Store ${store} already holds ${daemon.workspaces} Workspaces. Unmount one you are done with, or mount in another Sandbox.`),
      { detail: { sandbox, store, workspaces: daemon.workspaces, mounted: daemon.mounted }, fix: `layerfs workspace list --sandbox ${sandbox}` })
  }

  /** The mount after a fork: when LayerFS refuses it, the Branch just forked for it is removed again (best effort; its name stays taken until compaction). */
  private async forkedMount<T>(fork: boolean, project: string | null, branch: string, mount: () => Promise<T>): Promise<T> {
    try { return await mount() } catch (error: any) {
      if (fork && project && error?.transport === 'refusal') await this.lfs.branch.remove(project, branch).catch(() => {})
      throw error
    }
  }

  /** workspace.unmount(ws, { discard, force }): refused while it has changes unless discarded, and while busy unless forced. */
  async unmount(ws: string, { discard = false, force = false } = {}) {
    if (typeof ws !== 'string' || !ws.includes(':')) throw refuse(400, 'InvalidInput', 'A Workspace is named <sandbox>:<name or path>.')
    const lfs = this.lfs
    try { return await lfs.workspace.unmount(ws, { ...(discard ? { discard: true } : {}), ...(force ? { force: true } : {}) }) } finally { invalidateSandbox(lfs, ws.slice(0, ws.indexOf(':'))) }
  }

  /**
   * A Sandbox remove as a job (`POST /api/sandbox-removes { name, force }`):
   * checked before admission, answers `202 { removal }`; the job runs
   * {@link closeSandbox} with its hooks (docs/specs/progress-and-stop.md §3A).
   */
  async removeSandbox(body: any = {}) {
    const name = body?.name
    closable(name)
    if (body.force !== undefined && typeof body.force !== 'boolean') throw refuse(400, 'InvalidInput', 'force is true or false.')
    const force = body.force === true
    const signalStop = (await cliFeatures(this.host)).signalStop.includes('sandbox.remove')
    return new Answer(202, { removal: this.sandboxRemoves.admit({ name, force }, (hooks) => this.closeSandbox(name, { force }, hooks), { signalStop }) })
  }

  /**
   * sandbox.remove(name, { force }); answers its long form (`unmounted`: the Workspaces a forced removal ended).
   * `hooks` (a remove job's) go with the CLI call: its `--progress` phases (cancel, stop, delete), its pid, its wait.
   */
  async closeSandbox(name: string, { force = false } = {}, hooks?: RemoveHooks) {
    closable(name)
    // a Stop while it waited its turn: nothing runs, not even a session's save
    if (hooks?.wait_signal.aborted) throw stoppedBefore(null)
    // A session's Sandbox holds its mounted Workspace: save a checkpoint and close it as the session does.
    // An earlier build's Sandbox (records layout 3) runs nothing here, so nothing can be saved from it:
    // its refusal (`Unsupported`, "earlier build") falls through to removing its records.
    if (!force) {
      let closed = false
      try { closed = !!await this.host.closeSessionSandbox?.(name) } catch (error: any) {
        if (!legacySandbox(error)) throw error
        force = true
      } finally { this.forget(name) }
      if (closed) {
        this.sandboxClosedHook?.(name)
        return { ok: true, outcome: 'removed', sandbox: name, unmounted: [], session: true }
      }
    }
    const { on_progress, ...calls } = hooks ?? {}
    const progress = on_progress && (await cliFeatures(this.host)).removeProgress ? { on_progress } : {}
    const result = await this.lfs.sandbox.remove(name, { detail: true, ...(force ? { force: true } : {}), ...calls, ...progress }).finally(() => this.forget(name))
    await this.host.sandboxClosed?.(name)
    this.sandboxClosedHook?.(name)
    return result
  }

  /** A write on `sandbox` (its outcome known or not): its next read asks LayerFS again. */
  private forget(sandbox: string) {
    try { invalidateSandbox(this.lfs, sandbox) } catch { /* no CLI pinned: nothing is cached for it */ }
  }

  /** Called after each successful close (the router drops the Sandbox's command logs). */
  sandboxClosedHook?: (name: string) => void

  /** Closes every Sandbox of the project (`force` passes on); answers each close. */
  async closeSandboxes(key: string, { force = false } = {}) {
    const { key: project } = projectRef(key)
    const listed = await pages((p) => this.lfs.sandbox.list({ project, ...p }))
    const out = []
    for (const s of listed) out.push(await this.closeSandbox(String(s.sandbox), { force }))
    return out
  }

  /**
   * project.delete: refused while a mount of the project is live; the project's data stays in its Store until
   * store.compact collects it.
   */
  async remove(key: string) {
    const { key: project } = projectRef(key)
    // DSH sessions of the project hold Sandboxes and mounts: save and close them first.
    await this.host.projectRemoving?.(project)
    await this.lfs.project.delete(project)
    await this.host.projectRemoved?.(project)
    return { removed: true }
  }

  // ---------- Store statistics ----------

  /**
   * A Store's statistics: `store get --with stats` (it opens the Store where it
   * lives), its engine and the `stats` section. The observation journal needs
   * a Store identity 2.0 does not answer, so its append is refused and the
   * answer says why (`observationError`).
   */
  async storeStats(name: string) {
    const record: any = await this.lfs.store.get(name, { detail: true, with: ['stats'] })
    const stats = { engine: record?.engine ?? null, ...(record?.stats ?? {}) }
    try {
      await this.storageObservations.record(name, stats, record)
      return stats
    } catch (error: any) {
      // Measurement success remains visible even if local observation persistence fails.
      return { ...stats, observationError: String(error?.message ?? error) }
    }
  }

  async storeObservations(name: string) { return this.storageObservations.read(name) }

  /**
   * StoreProjects (the Store page's Projects tab and Overview): every project of
   * a Store with its ledger totals (project-storage.ts), its newest Commit, and
   * main's file count (project.stats). Ledgers refresh in the background as for
   * one project; reads go one project at a time, as the Store takes them. A
   * project.stats answer is reused while main's head is unchanged, so a reread
   * walks no tree again.
   */
  async storeProjects(name: string) {
    // every project of the Store, page by page (`store get`'s `projects` is cut at 20)
    const records = await pages((p) => this.lfs.project.list({ store: name, ...p, detail: true }))
    const rows = [...new Map(records.map((r: any) => [keyOf(r), r])).entries()]
      .map(([project, record]) => ({ short: project.slice(project.indexOf('/') + 1), record }))
      .sort((a, b) => (a.short < b.short ? -1 : a.short > b.short ? 1 : 0))
    const projects = []
    // A Store that can't be reached (a PostgreSQL server down, its machine stopped) would fail three
    // reads per project on every listing: once a project's read has failed, one live check of the
    // Store stands for them, and while it says broken or blocked the rows keep what was last counted.
    let checked = this.unreachable.has(name)
    let down = checked ? await this.storeDown(name) : null
    for (const { short, record } of rows) {
      const project = keyOf(record), created = msAt(record.created_at)
      const view = await this.storageLedgers.view(project, created, { quiet: !!down })
      if (!checked && view.error) { checked = true; down = await this.storeDown(name) }
      const last = view.recent.length ? view.recent[view.recent.length - 1] : null
      projects.push({ name: short, created, totals: view.totals, last, files: down ? null : await this.mainFiles(project), partial: view.partial, building: view.building, error: down ?? view.error })
    }
    const packed = down ? null : await Promise.resolve().then(() => this.lfs.store.get(name, { with: ['stats'] })).then((r: any) => (typeof r?.stats?.stored_bytes === 'number' ? r.stats.stored_bytes as number : null), () => null)
    const sizes = storedSizes(packed, projects.map((p) => ({ name: p.name, saves: p.totals?.stored ?? null, raw: p.files?.bytes ?? null })))
    this.storedByStore.set(name, { at: Date.now(), sizes })
    return { store: name, projects: projects.map((p) => ({ ...p, size: sizes.get(p.name) ?? null })) }
  }

  /** Each Store's project Sizes (storedSizes) from its last listing, by project name. */
  private readonly storedByStore = new Map<string, { at: number, sizes: Map<string, StoredSize | null> }>()
  private readonly storedReads = new Map<string, Promise<unknown>>()
  /** A project's Size from its Store's listing, listed again (once at a time) past a minute: Home asks every row's size on each refresh. */
  private async storedSize(store: string, project: string): Promise<StoredSize | null> {
    const kept = this.storedByStore.get(store)
    if (!kept || Date.now() - kept.at >= 60_000) {
      let read = this.storedReads.get(store)
      if (!read) {
        read = this.storeProjects(store).catch(() => null).finally(() => this.storedReads.delete(store))
        this.storedReads.set(store, read)
      }
      await read
    }
    return this.storedByStore.get(store)?.sizes.get(project.slice(store.length + 1)) ?? null
  }

  /** Stores a listing found unreachable: each listing checks them again once (`store get --with live`). */
  private readonly unreachable = new Set<string>()
  /** The Store's refusal while its live check says broken or blocked, else null (and it is no longer skipped). */
  private async storeDown(name: string): Promise<any> {
    const live: any = await this.lfs.store.get(name, { with: ['live'] }).catch(() => null)
    const state = live?.state
    if (state !== 'broken' && state !== 'blocked') { this.unreachable.delete(name); return null }
    this.unreachable.add(name)
    const why = live?.reason ?? live?.blocked_by?.reason ?? state
    return { code: 'Unavailable', message: `${name} can’t be reached (${why}).`, detail: null }
  }

  /**
   * main's file count and the raw size of its files (`project.stats` `size`), by
   * main's head (one project.stats walk per head). The size stands in for the
   * row's Size while no side-Branch Commit counted packed bytes (a project that
   * is only its Init: main's Layers carry no `new_stored_bytes`).
   */
  private readonly filesByHead = new Map<string, { head: string, files: number | null, bytes: number | null, complete: boolean }>()
  private async mainFiles(project: string): Promise<{ files: number | null, bytes: number | null, complete: boolean } | null> {
    const head = await this.lfs.branch.get(project, 'main').then((b: any) => String(b?.commit ?? ''), () => '')
    const known = this.filesByHead.get(project)
    if (head && known?.head === head) return { files: known.files, bytes: known.bytes, complete: known.complete }
    const stats = await this.lfs.project.stats(project, head ? { at: head } : {}).catch(() => null)
    if (!stats) return null
    const row = { head, files: typeof stats.file_count === 'number' ? stats.file_count : null, bytes: typeof stats.size === 'number' ? stats.size : null, complete: stats.partial !== true }
    if (head) this.filesByHead.set(project, row)
    return { files: row.files, bytes: row.bytes, complete: row.complete }
  }

  /**
   * LayerFS's call log showed writes to these projects (`all`: to any): their
   * ledgers count again and main's size is read again on the next view, so a
   * page that rereads on the change shows the new Commit (Stats, Size).
   */
  historyWritten(projects: readonly string[] | 'all'): void {
    this.storageLedgers.changed(projects)
    if (projects === 'all') this.storedByStore.clear()
    else for (const project of projects) this.storedByStore.delete(project.slice(0, project.indexOf('/')))
  }

  // ---------- a project's own storage ----------

  /**
   * ProjectStorage: this project's saves summed from their Commit counters
   * (the ledger, refreshed in the background), its Store's totals for the
   * share, and main's latest tree. `?refresh=1` starts a refresh now.
   */
  async projectStorage(key: string, q: URLSearchParams) {
    const record = await this.record(key)
    const project = keyOf(record), created = msAt(record.created_at)
    // One `store get --with stats` opens the Store once: it answers the counters and the projects.
    const [view, storeRead, main, size] = await Promise.all([
      this.storageLedgers.view(project, created, { refresh: q.get('refresh') === '1' }),
      this.lfs.store.get(record.store, { with: ['stats'] }).then((r: any) => ({ record: r ?? null, refusal: null }), (error: any) => ({ record: null, refusal: refusalOf(error) })),
      this.lfs.project.stats(project).catch(() => null),
      this.storedSize(record.store, project).catch(() => null),
    ])
    const store: any = storeRead.record?.stats ?? {}
    // `projects_count` sits beside a list cut at 20
    const projects = typeof storeRead.record?.projects_count === 'number' ? storeRead.record.projects_count : Array.isArray(storeRead.record?.projects) ? new Set(storeRead.record.projects).size : null
    return {
      ...view,
      store: { name: record.store, projects, ...(storeRead.refusal ? { refusal: storeRead.refusal } : { historyLogical: store.logical_bytes ?? null, canonical: store.canonical_bytes ?? null, stored: store.stored_bytes ?? null, metadata: store.metadata_bytes ?? null, file: store.file_bytes ?? null, size: store.size ?? null }) },
      main: main ? { logical: main.size ?? null, files: main.file_count ?? null, directories: main.dir_count ?? null, complete: main.partial !== true } : null,
      size,
    }
  }

  /**
   * A project's Size, the one figure every page shows for it (Home's table,
   * the Store page's rows, the project page's head): the packed bytes it holds
   * in its Store (storedSizes), exact for a Store's only project and an
   * `estimate` beside others, from the Store's listing (kept a minute).
   */
  async projectSize(key: string, _q: URLSearchParams) {
    const { store: storeName, key: project } = projectRef(key)
    // a Store the last listing found unreachable keeps no figure: no read per row
    const size = this.unreachable.has(storeName) ? null : await this.storedSize(storeName, project)
    return { project, bytes: size?.bytes ?? null, estimate: size?.estimate ?? false }
  }

  async history(key: string, q: URLSearchParams) {
    const project = projectRef(key).key
    const branch = q.get('branch')
    if (!branch) {
      const page = await this.branchPage(project, q.get('pos'))
      return { branches: page.items.map((b: any) => ({ name: String(b.branch), head: pinOf(b), base: b.base ?? null, forkedFrom: b.forked_from ?? null })), next: page.next }
    }
    const commit = q.get('commit')
    if (commit) {
      const head = await this.lfs.commit.get(project, commit, { branch, detail: true })
      const id = String(head?.commit ?? commit)
      const item = commitInfo({ ...head, commit: id }, branch)
      if (branch === 'main') await this.sourceTimes(project, [item])
      // `?changes=0`: the caller reads the Commit's header only (a fork point named by
      // `source_branch`), so its diff is not read; the answer keeps the same shape.
      if (q.get('changes') === '0') return { item, changes: [], nextChanges: null }
      const from = q.get('from') ?? head.parent ?? head.base
      if (!from) return { item, changes: [], nextChanges: null }
      const diff = await this.lfs.commit.diff(project, id, { from, limit: 100, ...(q.get('cursor') ? { cursor: q.get('cursor') } : {}) })
      return { item, changes: (diff.items ?? []).map(({ path, change }: any) => ({ path, kind: String(change) })), nextChanges: diff.next_cursor ?? null }
    }
    // Resume from the immutable last parent, rather than re-reading a moving head.
    const at = q.get('at') ?? q.get('head')
    // the caller's fork point from the Branch list (`fork`) saves a branch.get per Branch
    const fork = branch === 'main' ? null : q.get('fork') || (await this.lfs.branch.get(project, branch, { detail: true })).forked_from
    if (q.get('count')) return this.historyCount(project, branch, at, fork)
    const wide = !!q.get('wide')
    const cacheKey = at ? JSON.stringify([project, branch, at, fork, wide]) : null
    const cached = cacheKey ? this.historyPages.get(cacheKey) : undefined
    if (cached) { this.historyPages.delete(cacheKey!); this.historyPages.set(cacheKey!, cached); return cached }
    const page = await this.commitPage(project, branch, at, wide ? HISTORY_WIDE_PAGE : HISTORY_PAGE_SIZE)
    const all: any[] = page.items
    const boundary = fork ? all.findIndex((c) => c.id === fork) : -1
    const items = boundary < 0 ? all : all.slice(0, boundary)
    const parent = items.at(-1)?.parent
    const answer = { items: items.map((c) => commitInfo(c, branch)), head: at ?? items[0]?.id ?? null, next: page.more && boundary < 0 && parent !== fork ? parent ?? null : null }
    // a page whose source read was refused is not kept: its next read tries again
    const complete = branch === 'main' ? await this.sourceTimes(project, answer.items) : true
    if (cacheKey && complete) {
      this.historyPages.set(cacheKey, answer)
      if (this.historyPages.size > HISTORY_PAGES_KEPT) this.historyPages.delete(this.historyPages.keys().next().value!)
    }
    return answer
  }

  /**
   * How many Commits a side Branch has from `head` back to its fork (`main` has Layers, not
   * Commits: null). Counted once in wide pages, then kept: a moved head reads back only to
   * the head it was last counted at. One count runs at a time per Branch and head.
   */
  async historyCount(project: string, branch: string, head: string | null, fork: string | null): Promise<{ head: string | null, count: number | null }> {
    if (branch === 'main') return { head, count: null }
    if (!head || head === fork) return { head, count: 0 }
    const key = JSON.stringify([project, branch])
    const known = this.historyCounts.get(key)
    if (known?.head === head) return known
    const flight = JSON.stringify([project, branch, head])
    const running = this.counting.get(flight)
    if (running) return running
    const run = (async () => {
      let count = 0
      let at: string = head
      for (;;) {
        const page = await this.commitPage(project, branch, at, HISTORY_WIDE_PAGE)
        const rows: any[] = page.items
        let done = false
        for (const c of rows) {
          if (fork && c.id === fork) { done = true; break }
          if (known && c.id === known.head) { count += known.count; done = true; break }
          count++
        }
        const parent = rows.at(-1)?.parent
        if (done || !page.more || !rows.length || !parent || parent === fork || parent === at) break
        at = parent
      }
      const answer = { head, count }
      this.historyCounts.delete(key)
      this.historyCounts.set(key, answer)
      if (this.historyCounts.size > HISTORY_COUNTS_KEPT) this.historyCounts.delete(this.historyCounts.keys().next().value!)
      return answer
    })()
    this.counting.set(flight, run)
    try { return await run } finally { this.counting.delete(flight) }
  }

  /**
   * A Layer records no time (a publication to main answers `created_at` null), and the
   * Branch it was published from is often gone (a sync Branch is plumbing), so the tree
   * never loads its source Commit. Each Layer's `sourceTime` is that source Commit's own
   * time: one `commit get` per source not yet in {@link sourceAt} (they queue on the Store's
   * one CLI process like every read; about 15 ms each), then kept. A refused read leaves
   * `sourceTime` null and answers false, so the caller keeps no page made with it.
   */
  async sourceTimes(project: string, items: any[]): Promise<boolean> {
    let complete = true
    await each(items.filter((c) => c.at === null && c.sourceCommit), WIDTH, async (c) => {
      const key = `${project} ${c.sourceCommit}`
      if (!this.sourceAt.has(key)) {
        try {
          const source = await this.lfs.commit.get(project, c.sourceCommit, { detail: true })
          keep(this.sourceAt, key, msAt(source?.created_at), SOURCE_AT_KEPT)
        } catch {
          complete = false
          return
        }
      }
      c.sourceTime = this.sourceAt.get(key) ?? null
    })
    return complete
  }

  /**
   * One page of a Branch's Commits from `at` (2.0 `commit list --at --detail`),
   * newest first, each row with its `id`; `more` when LayerFS has another page.
   * Pages after the first resume at the last row's parent, so each is an
   * immutable read the host can keep.
   */
  async commitPage(project: string, branch: string, at: string | null, limit: number): Promise<{ items: any[], more: boolean }> {
    const page: any = await this.lfs.commit.list(project, branch, { limit, ...(at ? { at } : {}), detail: true })
    for (const c of page?.items ?? []) {
      this.keepCaller(project, c?.commit, c)
      // a `--detail` row names the Branch its Commit was made on: keep it for file history and blame
      if (typeof c?.commit === 'string' && typeof c?.branch === 'string' && c.branch) keep(this.madeOn, `${project} ${c.commit}`, c.branch, MADE_ON_KEPT)
    }
    return { items: (page?.items ?? []).map((c: any) => ({ ...c, id: c.commit })), more: !!page?.next_cursor }
  }

  /** One bounded immutable directory page (2.0 `file list --at`, by cursor); metadata is read only for opened files. */
  async listDir(key: string, branch: string, path: string, pin: string | null, pos: string | number = 0) {
    validate(branch, path)
    const project = projectRef(key).key
    const at = await this.saved(project, branch, pin)
    const cursor = pos === 0 || pos === '0' || pos === '' ? null : String(pos)
    const page: any = await this.lfs.file.list(project, branch, path, { at, limit: 1000, ...(cursor ? { cursor } : {}) })
    const items = (page?.items ?? []).map((i: any) => ({ name: String(i.path).split('/').filter(Boolean).at(-1) ?? String(i.path), path: i.path, kind: i.type ?? 'file', size: null, mode: null }))
    return { items, next: page?.next_cursor ?? null, at: { id: at } }
  }

  /** A window of a saved file (`file stat` and `file read --at --line --limit --detail`; a file that is not text answers `binary`). */
  async file(key: string, branch: string, path: string | null, pin: string | null, line: string | number = 1) {
    validate(branch, path)
    const project = projectRef(key).key
    const at = await this.saved(project, branch, pin)
    if (!Number.isSafeInteger(Number(line)) || Number(line) < 1) throw fail('line must be a positive integer')
    const stat: any = await this.lfs.file.stat(project, branch, path, { at })
    const window: any = await this.lfs.file.read(project, branch, path, { at, line: Number(line), limit: 1000, detail: true })
    if (window?.binary === true) return { path, size: stat.size, binary: true, text: null, at: { id: at } }
    return {
      path, size: stat.size, mode: stat.mode, binary: false, text: typeof window?.text === 'string' ? window.text : '',
      next_line: window?.next_line ?? null, line_truncated: window?.line_truncated === true, at: { id: at },
    }
  }

  /**
   * The saved-file queries: `blame` (file blame's ranges with file read's
   * lines for the same window), `revisions` (file history), `compare` (commit
   * diff of one path, `--with patch`) and `branch-diff` (commit diff under a
   * path). 2.0 has no line ownership across a diff: `attribution` answers the
   * comparison with its attribution unavailable (file blame names owners).
   */
  async fileQuery(key: string, q: URLSearchParams) {
    const project = projectRef(key).key, branch = q.get('branch') ?? 'main', path = q.get('path')
    validate(branch, path)
    const at = await this.saved(project, branch, q.get('pin'))
    const kind = q.get('kind'), pageSize = integer(q, 'size', 50, 1000)
    if (kind === 'blame') {
      const line = integer(q, 'line', 1, Number.MAX_SAFE_INTEGER)
      const [window, blame]: any[] = await Promise.all([
        this.lfs.file.read(project, branch, path, { at, line, limit: 1000, detail: true }),
        this.lfs.file.blame(project, branch, path, { at, line, limit: 1000, detail: true }),
      ])
      const messages = new Map<string, string | null>((Array.isArray(blame?.commits) ? blame.commits : []).map((c: any) => [String(c.commit), c.message ?? null]))
      const ranges: any[] = Array.isArray(blame?.ranges) ? blame.ranges : []
      const owners = ranges.map((r) => r.commit).filter(Boolean).map(String)
      // callers first: their `commit list` also names the Branch of each Commit on this line
      const callers = await this.callersOf(project, owners, branch, at)
      const madeOn = await this.branchesOf(project, owners, branch)
      const text: string = typeof window?.text === 'string' ? window.text : ''
      const rows = text === '' ? [] : text.replace(/\n$/, '').split('\n')
      const lines = rows.map((t, i) => {
        const n = line + i
        const owner = ranges.find((r) => n >= r.start && n <= r.end)?.commit
        return { n, text: t, owner: owner ? { ref: savedRef(owner, madeOn.get(String(owner)))!, message: messages.get(String(owner)) ?? null, caller: callers.get(String(owner)) ?? null } : null }
      })
      return { at: savedRef(at, branch), lines, coverage: { status: blame?.partial ? 'partial' : 'complete' }, next_line: blame?.next_line ?? window?.next_line ?? null }
    }
    if (kind === 'revisions') {
      const traversal = q.get('traversal') ?? 'provenance'
      const continuation = q.get('continuation')
      const page: any = await this.lfs.file.history(project, branch, path, { at, traversal, limit: pageSize, ...(continuation ? { cursor: continuation } : {}), detail: true })
      const listed: any[] = page?.items ?? []
      // Who made each version first: that `commit list` of the Branch (--detail) also names the
      // Branch each of its Commits was made on, so `branchesOf` asks `commit get` only for versions
      // from other lines (a provenance page follows a copy or move into them). Both answers are kept.
      const callers = await this.callersOf(project, listed.map((r) => String(r.commit)), branch, at)
      const madeOn = await this.branchesOf(project, listed.map((r) => String(r.commit)), branch)
      // LayerFS's `branch` traversal still lists the Commits before the fork (they are this Branch's
      // past too): "other branches" off keeps only the versions made on this Branch itself. A Commit
      // whose Branch LayerFS could not name stays listed.
      // That traversal walks this Branch's own line newest first, so the first version made on another
      // Branch is the fork: everything older is before it, and there is no further page to read.
      const elsewhere = (r: any) => { const on = madeOn.get(String(r.commit)); return on != null && on !== branch }
      const items = traversal === 'branch' ? listed.filter((r) => !elsewhere(r)) : listed
      const ended = traversal === 'branch' && listed.some(elsewhere)
      return {
        items: items.map((r: any) => {
          const on = madeOn.get(String(r.commit))
          return {
            ref: savedRef(r.commit, on), compared_to: savedRef(r.parent, on), kind: changeKind(r.change), message: r.message ?? null, caller: callers.get(String(r.commit)) ?? null,
            recorded_at: msAt(r.created_at), after: typeof r.size === 'number' ? { size: r.size } : null,
            changes: { content: r.content ?? undefined, metadata: r.metadata ?? undefined, identity: r.identity ?? undefined },
          }
        }),
        has_more: !ended && !!page?.next_cursor, continuation: ended ? null : page?.next_cursor ?? null,
      }
    }
    if (kind === 'compare' || kind === 'attribution') {
      const rightBranch = q.get('rightBranch') ?? branch
      const leftPin = await this.saved(project, rightBranch, q.get('left'))
      const diff: any = await this.lfs.commit.diff(project, at, { from: leftPin, path, with: ['patch'], limit: 1, detail: true })
      const item = (diff?.items ?? []).find((i: any) => i.path === path) ?? diff?.items?.[0] ?? null
      let left = 0, right = 0
      const rows = (Array.isArray(item?.hunks) ? item.hunks : []).map((h: any) => {
        const op = h.op === '+' || h.op === '-' ? h.op : ' '
        if (op !== '+') left++
        if (op !== '-') right++
        return { op, text: String(h.text ?? ''), ...(op !== '+' ? { left_line: left } : {}), ...(op !== '-' ? { right_line: right } : {}) }
      })
      // `--with patch` lists every line of a changed text file (kept ones too); its sides are
      // what the change says: an added path has no before, a removed one no after. A changed
      // file with no lines and none omitted is not text: its sides' sizes say what changed.
      const change = String(item?.change ?? '')
      const binary = !!item && !Array.isArray(item.hunks) && item.hunks_omitted !== true && item.content !== false && (item.type ?? 'file') === 'file'
      const sizeAt = async (onBranch: string, pin: string) => {
        if (!binary) return {}
        try { const s: any = await this.lfs.file.stat(project, onBranch, path, { at: pin }); return typeof s?.size === 'number' ? { size: s.size } : {} } catch { return {} }
      }
      const [before, after] = await Promise.all([
        change === 'added' ? null : sizeAt(rightBranch, leftPin),
        change === 'removed' ? null : sizeAt(branch, at),
      ])
      return {
        rows, has_more: item?.hunks_omitted === true, change_kind: item ? changeKind(item.change) : 'Unchanged',
        before, after,
        changes: item ? { content: item.content, metadata: item.metadata, identity: item.identity, attribution: null } : undefined,
        ...(kind === 'attribution' ? { attribution_coverage: { status: 'unavailable', reasons: ['LayerFS 2.0 names line owners with file blame, not across a diff'] } } : {}),
      }
    }
    if (kind === 'branch-diff') {
      const left = await this.saved(project, q.get('rightBranch') ?? branch, q.get('left'))
      const diff: any = await this.lfs.commit.diff(project, at, { from: left, ...(path && path !== '/' ? { path } : {}), limit: pageSize, ...(q.get('continuation') ? { cursor: q.get('continuation') } : {}), detail: true })
      return {
        from: savedRef(diff?.from ?? left), to: savedRef(diff?.to ?? at, branch),
        items: (diff?.items ?? []).map((i: any) => ({ path: i.path, kind: changeKind(i.change), type: i.type ?? 'file', content: i.content, metadata: i.metadata, attribution: null, changed_owner_lines: null })),
        has_more: !!diff?.next_cursor, continuation: diff?.next_cursor ?? null, coverage: { complete: true },
      }
    }
    throw fail('Unknown saved-file query.')
  }

  async branches(key: string, q: URLSearchParams) {
    const project = projectRef(key).key
    if (q.get('branch')) {
      const branch = q.get('branch')!
      const info: any = await this.lfs.branch.get(project, branch, { detail: true })
      // `with=commit`: the head's header (message, time) in the same answer. The Export
      // dialog needs both and used to read the Commit detail in a second round trip.
      if (q.get('with') !== 'commit') return info
      const head = typeof info?.commit === 'string' ? info.commit : null
      // A header that cannot be read leaves the Branch answer intact (the dialog then
      // reads the Commit itself, as it always did).
      const item = head
        ? await this.lfs.commit.get(project, head, { branch, detail: true }).then((c: any) => commitInfo({ ...c, commit: head }, branch), () => null)
        : null
      return { ...info, item }
    }
    const page = await this.branchPage(project, q.get('pos'))
    return { items: page.items.map((b: any) => ({ name: String(b.branch), head: pinOf(b), parent: null, forkedFrom: b.forked_from ?? null, state: 'open', commits: null })), next: page.next }
  }

  /**
   * One page of a project's Branches (`branch list --detail`, 100 at a time,
   * by cursor; `pos` is the cursor, `0` or none the first page), main first:
   * main is read on its own for the first page and left out of every listed
   * page, since name order puts it on any page (`dsh.*` sorts before it). The
   * first page is never empty, so a client that hides internal Branches still
   * has one to show.
   */
  private async branchPage(project: string, pos: string | null): Promise<{ items: any[], next: string | null }> {
    const cursor = pos && pos !== '0' ? pos : null
    const [page, main]: any[] = await Promise.all([
      this.lfs.branch.list(project, { limit: 100, ...(cursor ? { cursor } : {}), detail: true }),
      cursor ? null : this.lfs.branch.get(project, 'main', { detail: true }),
    ])
    const items = (page?.items ?? []).filter((b: any) => b.branch !== 'main')
    return { items: main ? [{ ...main, branch: 'main' }, ...items] : items, next: page?.next_cursor ?? null }
  }

  /** `project stats --branch --at`: main's (or a Branch's) tree at a pin, in the view's words. */
  async projectStats(key: string, q: URLSearchParams) {
    const project = projectRef(key).key, branch = q.get('branch') ?? 'main'
    const at = await this.saved(project, branch, q.get('pin'))
    const s: any = await this.lfs.project.stats(project, { branch, at })
    return { files: s?.file_count ?? null, directories: s?.dir_count ?? null, symlinks: s?.symlink_count ?? null, logical: s?.size ?? null, complete: s?.partial !== true, projectKey: project }
  }

  // ---------- Commits ----------

  async commits(key: string, branch: string, limitText: string | null) {
    checkBranch(branch)
    const limit = limitText == null || limitText === '' ? LIMIT : Number(limitText)
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > PAGE) throw refuse(400, 'InvalidInput', `limit must be a whole number from 1 to ${PAGE}`)
    const { key: project } = projectRef(key)
    // main's rows are its publications: the Commits list reads side Branches
    if (branch === 'main') return []
    const b: any = await this.lfs.branch.get(project, branch, { detail: true })
    return this.withChanges(project, branch, await this.ownCommits(project, { name: branch, forked_from: b?.forked_from ?? null }, limit))
  }

  /** `{ [branch]: CommitInfo[] }` for several Branches (main's are []); a Branch gone since the caller saw it is left out. */
  async branchCommits(key: string, branches: string[]) {
    const { key: project } = projectRef(key)
    if (!Array.isArray(branches) || branches.length === 0) return {}
    if (branches.length > PAGE) throw refuse(400, 'InvalidInput', `at most ${PAGE} Branches at once`)
    for (const b of branches) checkBranch(b)
    const wanted = [...new Set(branches)]
    const out: Record<string, unknown> = Object.fromEntries(wanted.filter((b) => b === 'main').map((b) => [b, []]))
    const listed = new Map((await pages((p) => this.lfs.branch.list(project, { ...p, detail: true }))).map((b: any) => [String(b.branch), b]))
    await each(wanted.filter((b) => b !== 'main' && listed.has(b)), WIDTH, async (branch) => {
      try {
        out[branch] = await this.withChanges(project, branch, await this.ownCommits(project, { name: branch, forked_from: listed.get(branch).forked_from ?? null }, LIMIT))
      } catch (error: any) {
        if (error?.code !== 'NotFound') throw error
      }
    })
    return out
  }

  /** A Branch's own Commits (records), newest first: the walk stops at the fork. */
  async ownCommits(project: string, branch: { name: string, forked_from: string | null }, limit: number) {
    const items: any[] = []
    let at: string | null = null
    while (items.length < limit) {
      const page = await this.commitPage(project, branch.name, at, Math.min(HISTORY_PAGE_SIZE, limit - items.length))
      const rows = page.items.map((c: any) => ({ ...c, branch: c.branch ?? branch.name }))
      const boundary = rows.findIndex((c: any) => c.id === branch.forked_from)
      items.push(...(boundary < 0 ? rows : rows.slice(0, boundary)))
      const parent = rows.at(-1)?.parent
      if (!page.more || boundary >= 0 || !parent || parent === branch.forked_from || parent === at || !rows.length) break
      at = parent
    }
    return items
  }

  /** CommitInfo[] of records, each with its changed paths. */
  async withChanges(project: string, branch: string, records: any[]) {
    const commits = records.map((c) => commitInfo(c, branch))
    await each(records, WIDTH, async (c, index) => {
      const changes = await this.changesOf(project, c)
      if (changes) commits[index].changes = changes
    })
    return commits
  }

  /**
   * One Commit's changed paths: `commit diff <commit> --from <parent>`, or for
   * a Branch's first Commit from its base (as history() reads it). A failed
   * diff is logged.
   */
  async changesOf(project: string, c: any) {
    if (this.changes.has(c.id)) return this.changes.get(c.id)
    const from = c.parent ?? c.base
    if (!from) return null
    try {
      const items: any[] = []
      for (let cursor: string | null = null; ;) {
        const page: any = await this.lfs.commit.diff(project, c.id, { from, limit: PAGE, ...(cursor ? { cursor } : {}) })
        items.push(...(page.items ?? []).map(({ path, change }: any) => ({ path, kind: String(change) })))
        if (page.next_cursor) cursor = page.next_cursor
        else break
      }
      keep(this.changes, c.id, items, KEEP_CHANGES)
      return items
    } catch (error: any) {
      this.log(`[host] changes of ${c.id}: ${error?.message ?? error}`)
      return null
    }
  }

  /** Lets active Inits finish. */
  async close() {
    await Promise.all([...this.creations.values(), this.storageLedgers.close()])
  }

  private activityActive = 0
  private readonly activityQueue: { run: () => void }[] = []

  /** Run one CLI read through the host-wide 4-slot activity queue; queued items drop immediately on abort. */
  private runActivityTask<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    if (signal?.aborted) return Promise.reject(cancelledActivity())
    if (this.activityActive < ACTIVITY_CONCURRENCY) {
      this.activityActive++
      return Promise.resolve().then(fn).finally(() => this.releaseActivitySlot())
    }
    return new Promise<T>((resolve, reject) => {
      const onAbort = () => {
        const idx = this.activityQueue.indexOf(entry)
        if (idx >= 0) this.activityQueue.splice(idx, 1)
        reject(cancelledActivity())
      }
      const entry = {
        run: () => {
          signal?.removeEventListener('abort', onAbort)
          if (signal?.aborted) {
            reject(cancelledActivity())
            return
          }
          this.activityActive++
          Promise.resolve().then(fn).then(resolve, reject).finally(() => this.releaseActivitySlot())
        },
      }
      this.activityQueue.push(entry)
      signal?.addEventListener('abort', onAbort, { once: true })
    })
  }

  private releaseActivitySlot(): void {
    this.activityActive--
    while (this.activityActive < ACTIVITY_CONCURRENCY && this.activityQueue.length > 0) {
      this.activityQueue.shift()!.run()
    }
  }

  /**
   * `GET /api/sandbox-activity?names=a,b`: reads `sandbox get --detail` for
   * each Sandbox (each Workspace's `running`) and, for running Sandboxes,
   * `workspace status --detail` (uncommitted file count). Capped at
   * {@link ACTIVITY_CONCURRENCY} concurrent CLI calls across the host.
   */
  async sandboxActivity(names: readonly string[], signal?: AbortSignal): Promise<SandboxActivity[]> {
    const unique = [...new Set(names.map((n) => String(n ?? '').trim()).filter(Boolean))]
    if (!unique.length) return []
    if (unique.length > ACTIVITY_LIMIT) throw refuse(400, 'InvalidInput', `at most ${ACTIVITY_LIMIT} Sandboxes at once`)
    if (signal?.aborted) throw cancelledActivity()
    const callOpts = signal ? { detail: true, signal } : { detail: true }
    const readOne = async (name: string): Promise<SandboxActivity> => {
      let record: any
      try {
        record = await this.runActivityTask(() => this.lfs.sandbox.get(name, callOpts), signal)
      } catch (error: any) {
        if (signal?.aborted || error?.code === 'Cancelled') throw error
        return { name, workspaces: null, error: refusalOf(error) }
      }
      if (signal?.aborted) throw cancelledActivity()
      const state = typeof record?.state === 'string' ? record.state : null
      if (!Array.isArray(record?.workspaces)) {
        return { name, state, workspaces: null }
      }
      const isRunning = state === 'ready'
      // each Workspace's project from its own record: `sandbox get` names it, else `workspace list --detail` (kept answers)
      const named = record.workspaces.some((w: any) => !(typeof w?.project === 'string' && w.project))
        ? await this.runActivityTask(() => workspaceProjects(this.lfs, name), signal).catch(() => new Map<string, string>())
        : new Map<string, string>()
      const workspaces = await Promise.all(record.workspaces.map(async (w: any): Promise<WorkspaceActivity> => {
        const handle = typeof w?.workspace === 'string' ? w.workspace : ''
        const wsName = handle.includes(':') ? handle.slice(handle.indexOf(':') + 1) : handle
        const running = activityRunningOf(w, (exec) => !!handle && !!this.background?.has(handle, exec))
        const project = (typeof w?.project === 'string' && w.project) || named.get(handle) || null
        const commit = [w?.commit, w?.base_layer].find((c): c is string => typeof c === 'string' && !!c) ?? null
        let changes: { files: number } | null = null
        if (isRunning && handle && !signal?.aborted) {
          try {
            const status = await this.runActivityTask(() => this.lfs.workspace.status(handle, callOpts), signal)
            changes = activityChangesOf(status)
          } catch (error: any) {
            if (signal?.aborted || error?.code === 'Cancelled') throw error
            changes = null
          }
        }
        return {
          name: wsName,
          ...(handle ? { ws: handle } : {}),
          ...(project ? { project } : {}),
          ...(typeof w?.branch === 'string' ? { branch: w.branch } : {}),
          ...(commit ? { commit } : {}),
          running,
          changes,
        }
      }))
      return { name, state, workspaces }
    }
    const work = Promise.all(unique.map((name) => readOne(name)))
    if (!signal) return work
    work.catch(() => {})
    return new Promise<SandboxActivity[]>((resolve, reject) => {
      const onAbort = () => reject(cancelledActivity())
      if (signal.aborted) { onAbort(); return }
      signal.addEventListener('abort', onAbort, { once: true })
      work.then(
        (res) => { signal.removeEventListener('abort', onAbort); resolve(res) },
        (err) => { signal.removeEventListener('abort', onAbort); reject(err) },
      )
    })
  }
}

/** A path's real path, or null when it does not exist. */
function safeReal(path: string): string | null {
  try { return realpathSync(path) } catch { return null }
}
