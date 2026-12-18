/**
 * Shared pieces of the ported Connect host API: the dependencies every route
 * group receives (`RouteHost`), refusals, project keys and the per-Sandbox
 * observation reader (Connect `host/config.js` and `host/layerfs.js`).
 */
import { PAGE, fixOf, pages, withValues, type Discovery, type Lfs } from '../layerfs/cli.ts'
import type { CallLabel } from '../../shared/logs.ts'

export { PAGE, fixOf, pages }

/** What the route groups need from `ctx.layerfs` (tests pass a stand-in). */
export interface RouteHost {
  /** The SDK over the pinned CLI (resolved per call: the pin can change). */
  lfs(): Lfs
  /** The LayerFS home (found in the LayerFS folder, LAYERFS_ROOT). */
  readonly home: string
  /** The plugin root (`$DSH_HOME/layerfs`): this DSH install's own state. */
  readonly root: string
  /** The LayerFS folder (holds the home and the DSH x LayerFS home). */
  readonly folder?: string
  /**
   * Storage state in the LayerFS home, in folders named for no client so any
   * client of the home can use them: `jobs` (`<home>/job`: storage-jobs.json,
   * doctor-jobs.json) and `stats` (`<home>/stat`: storage-observations/,
   * project-storage/, store-sizes.json, project-stats.json). Buckets are LayerFS's own records (`<home>/backup/`).
   */
  readonly jobs: string
  readonly stats: string
  /** The folder entered bucket keys and PostgreSQL passwords are saved in (owner-only files; default `<home>/secret`). */
  readonly secrets: string
  /** The pinned CLI, if any. */
  cli(): string | null
  /** The pinned daemon, if any. */
  daemon(): string | null
  /** The pinned Linux bundle folder (holds bundle.json), if any. */
  bundle?(): string | null
  /** The pinned CLI's discovery (identity, call table, commands). */
  discover(): Promise<Discovery>
  /** Publish a host event. */
  emit(type: string, data?: unknown): void
  /** Log a line (warnings). */
  log(line: string): void
  /** Close a Sandbox a DSH session owns the way the session does (save first); false when no session owns it. */
  closeSessionSandbox?(name: string): Promise<boolean>
  /** Guard a name-based route against a permanent project identity. */
  assertProjectIdentity?(project: string, projectId: string): Promise<unknown>
  /** Before project.delete: close the project's session Sandboxes. */
  projectRemoving?(project: string): Promise<void>
  /**
   * Run host calls for a conversation (its Workspaces tab's Mount): LayerFS records the
   * conversation's caller (`dsh_<root>`), so the Workspace is its agent's; the call is a
   * receipt of the session (`host.mount`). Refuses a session dsh does not know.
   */
  forSession?<T>(session: string, project: string, kind: string, run: () => Promise<T>): Promise<T>
  /** After project.delete: retain history and invalidate execution bindings. */
  projectRemoved?(project: string): Promise<void>
  /** A confirmed machine stop invalidates local mounts without deleting history. */
  machinesStopped?(machines: string[]): Promise<void>
  /** A confirmed Sandbox close invalidates its local mounts. */
  sandboxClosed?(name: string): Promise<void>
  /**
   * The conversation a Sandbox belongs to: a project session binding's
   * `sandbox` names it (a shared subagent binding owns no Sandbox), else
   * undefined. Read from the sessions state; never inferred from the name.
   */
  sessionOf?(name: string): string | undefined
  /**
   * What each running command's caller/tag means to a project session on
   * this host: its title, turn and checkpoint, as the Logs page labels a
   * call. A caller no session here owns is absent. Best effort.
   */
  labelTags?(commands: readonly { tag: string, caller: string | null }[]): Promise<Record<string, CallLabel>>
}

/** An error the routes throw: answered as `{ code, message }` with `status` (or the code's mapped status). */
export const refuse = (status: number | null, code: string, message: string): Error & { status?: number, code: string } =>
  Object.assign(new Error(message), status === null ? { code } : { status, code })

/**
 * The Doctor page's refusal for a bucket's doctor (`backup doctor`) and a
 * remedy that backs up or connects a bucket: buckets are checked and backed up
 * on Home › Buckets and the Store page, where the link's state picks the action.
 */
export const backupsOff = (): Error & { status?: number, code: string } =>
  refuse(410, 'Unsupported', 'Buckets are checked and backed up on Home › Buckets and the Store page, not from the Doctor page.')

/** A project key `<store>/<project>` as its parts; a bare name is refused, as 2.0 refuses it. LayerFS checks the names themselves. */
export function projectRef(key: unknown): { store: string, name: string, key: string } {
  const text = String(key ?? '')
  const at = text.indexOf('/')
  const store = text.slice(0, at)
  const name = text.slice(at + 1)
  if (at <= 0 || !name || name.includes('/') || text.includes('\0')) {
    throw refuse(400, 'InvalidInput', `${JSON.stringify(text)} is not a project key: write it as <store>/<project>`)
  }
  return { store, name, key: `${store}/${name}` }
}

/** The key of a project record (project.list/get: `project`, else `store/name`). */
export const keyOf = (p: any): string => p.project ?? `${p.store}/${p.name}`

/**
 * Optional LayerFS features the pinned CLI may lack (an older or newer call
 * table): each is read from discovery, so the routes refuse or answer without
 * the feature instead of sending a call or option the CLI does not have
 * (docs/specs/sandbox-images.md §4.2). Never read from a version string.
 */
export interface CliFeatures {
  /**
   * Calls (`family.call`) whose entry declares the CLI stops them on its first
   * SIGTERM (`stoppable: true`). The CLI of LayerFS 75615173 declares none and
   * installs its signal handler only for store.move, store.compact,
   * store.upgrade, backup.create, backup.restore, project.init and
   * project.export: a SIGTERM ends any other call at once, with no answer. A
   * running job of a call not listed here is never signalled (its Stop works
   * only while it waits its turn).
   */
  readonly signalStop: readonly string[]
  /** machine.stop takes `force`. */
  readonly forceStop: boolean
  /** machine.images exists (a machine's cached Sandbox images). */
  readonly images: boolean
  /** machine.load_image exists (copy an image to a machine without a Sandbox). */
  readonly imageLoad: boolean
  /** machine.prune exists (remove a machine's cached images). */
  readonly imagePrune: boolean
  /** sandbox.create's `image` option has kind `image`: a digest, Docker reference or Id (not only a digest). */
  readonly imageRefs: boolean
  /** sandbox.create takes `on_progress` (inspect, export, send, unpack, start phases). */
  readonly createProgress: boolean
  /** sandbox.remove takes `on_progress` (`--progress`: cancel, stop, delete phases). */
  readonly removeProgress: boolean
  /**
   * Records layout 4: a Sandbox is an environment bound to no project
   * (`sandbox create <name> [--workspaces K]`), and `workspace mount <project>
   * <branch> --sandbox S` names the project at mount time.
   */
  readonly sandboxEnvironments: boolean
  /** identity feature `sandbox-runtime`: the bundle's runtime layer runs images without glibc or bash. */
  readonly sandboxRuntime: boolean
  /** 1 when every Stage 1 piece is there (images, load, prune, refs, runtime), else 0. */
  readonly imageStage: 0 | 1
  /**
   * Monitoring reads (layerfs-project#178), one per call: a page shows a part
   * only when its call is in the table. `machineLog`: machine.log (a machine's
   * worker log); `sandboxLog`: sandbox.log (a Sandbox's daemon log); `files`:
   * sandbox.files; `machineFiles`: machine.files; `machineStats`: machine.stats
   * (a machine's observed resources, data disk, Store sizes and live Sandbox
   * count, layerfs-project#164).
   */
  readonly inspect: { readonly machineLog: boolean, readonly sandboxLog: boolean, readonly files: boolean, readonly machineFiles: boolean, readonly machineStats: boolean }
  /** workspace.mount takes `host` (records layout 4): a Workspace mounts straight on this host, in the built-in `host` environment. */
  readonly hostMode: boolean
  /** workspace.changes: every uncommitted change of a Workspace, page by page (`workspace status` lists one bounded read). */
  readonly workspaceChanges: boolean
  /** machine.stats takes `--with space`: where a machine's data disk goes, by part, and what of it is not LayerFS's. */
  readonly machineSpace: boolean
  /** store.upgrade exists (#804): an older-format Store to the latest format, in place. */
  readonly storeUpgrade: boolean
  /** store.get and store.list take `--with format` (each Store's format, its latest and status). */
  readonly storeFormat: boolean
  /** The formats this build writes, by engine (`--version --json` `formats`), or null when it does not say. */
  readonly formats: { readonly sqlite: number | null, readonly postgresql: number | null } | null
}

/** The features a discovery (its call table and identity features) has. */
export function featuresOf(discovery: Partial<Pick<Discovery, 'calls' | 'identity'>> | null | undefined): CliFeatures {
  const table: Discovery['calls'] = Array.isArray(discovery?.calls) ? discovery.calls : []
  const tokens: readonly string[] = Array.isArray(discovery?.identity?.features) ? discovery.identity.features : []
  const call = (family: string, name: string) => table.find((c) => c.family === family && c.call === name)
  const optionOf = (family: string, name: string, opt: string) => call(family, name)?.options?.find((o: { name: string }) => o.name === opt)
  const option = (family: string, name: string, opt: string) => !!optionOf(family, name, opt)
  const images = !!call('machine', 'images'), imageLoad = !!call('machine', 'load_image'), imagePrune = !!call('machine', 'prune')
  const imageRefs = optionOf('sandbox', 'create', 'image')?.kind === 'image'
  const sandboxRuntime = tokens.includes('sandbox-runtime')
  return {
    signalStop: table.filter((c) => { const e = c as { stoppable?: unknown, form?: { stoppable?: unknown } }; return e.stoppable === true || e.form?.stoppable === true }).map((c) => `${c.family}.${c.call}`),
    forceStop: option('machine', 'stop', 'force'),
    images, imageLoad, imagePrune, imageRefs,
    createProgress: option('sandbox', 'create', 'on_progress'),
    removeProgress: option('sandbox', 'remove', 'on_progress'),
    sandboxEnvironments: option('workspace', 'mount', 'sandbox') && !call('sandbox', 'create')?.args?.some((a: { kind?: string }) => a.kind === 'project'),
    sandboxRuntime,
    imageStage: images && imageLoad && imagePrune && imageRefs && sandboxRuntime ? 1 : 0,
    inspect: { machineLog: !!call('machine', 'log'), sandboxLog: !!call('sandbox', 'log'), files: !!call('sandbox', 'files'), machineFiles: !!call('machine', 'files'), machineStats: !!call('machine', 'stats') },
    machineSpace: withValues(call('machine', 'stats')).includes('space'),
    hostMode: option('workspace', 'mount', 'host'),
    workspaceChanges: !!call('workspace', 'changes'),
    storeUpgrade: !!call('store', 'upgrade'),
    storeFormat: withValues(call('store', 'get')).includes('format') && withValues(call('store', 'list')).includes('format'),
    formats: formatsOf((discovery?.identity as { formats?: unknown } | undefined)?.formats),
  }
}

/** `--version --json` `formats` ({ sqlite: 3, postgresql: 4 }), or null without it. */
function formatsOf(f: unknown): CliFeatures['formats'] {
  if (!f || typeof f !== 'object') return null
  const n = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : null)
  const { sqlite, postgresql } = f as { sqlite?: unknown, postgresql?: unknown }
  return n(sqlite) === null && n(postgresql) === null ? null : { sqlite: n(sqlite), postgresql: n(postgresql) }
}

/** The pinned CLI's features; none when discovery fails (its calls fail too). */
export async function cliFeatures(host: Pick<RouteHost, 'discover'>): Promise<CliFeatures> {
  try { return featuresOf(await host.discover()) } catch { return featuresOf(null) }
}

/** A route answer with a status other than 200 (e.g. `202` for a background job's admission). */
export class Answer {
  constructor(readonly status: number, readonly body: unknown) {}
}

/** How long a Sandbox's `Busy` refusal answers its reads before it is asked again. */
export const BUSY_MS = 30_000
/** How long a Sandbox's sandbox.get answer serves every tab that asks (layerfs-project#182 D2): two tabs on one Sandbox cost what one does. */
export const SANDBOX_KEEP_MS = 10_000
type Read = Promise<any> & { started?: number }
const reads = new WeakMap<object, { flying: Map<string, Read>, busy: Map<string, { at: number, error: unknown }>, kept: Map<string, { at: number, value: any }> }>()

/**
 * Forget what {@link sandboxObservation} holds for `sandbox` (a cached `Busy`
 * refusal, a read in flight): a write on the Sandbox (mount, unmount, commit,
 * close) changed it, so the next read asks LayerFS again.
 */
export function invalidateSandbox(lfs: object, sandbox: string): void {
  const state = reads.get(lfs)
  if (!state) return
  state.busy.delete(sandbox)
  state.flying.delete(sandbox)
  state.kept.delete(sandbox)
}

/**
 * A Sandbox and its Workspaces: one `sandbox get --detail` (2.0: unpaged, at
 * most 16 Workspaces). One read per Sandbox at a time: callers share
 * the one in flight, so polls never stack 60 s admission waits. A `Busy`
 * refusal answers again for BUSY_MS without a call, and a good answer for
 * SANDBOX_KEEP_MS (shared by every tab; a write on the Sandbox drops it,
 * {@link invalidateSandbox}). With `wait` (ms) the caller gives up first,
 * refused `Timeout`; the read goes on and the next caller shares it.
 */
/** A sandbox.get answer's state word (`state`, or the 2.0 `{ state: { state } }` shape). */
const stateOf = (all: any): string | null => (typeof all?.state === 'string' ? all.state : typeof all?.state?.state === 'string' ? all.state.state : null)

export function sandboxObservation(lfs: Lfs, sandbox: string, { wait = null as number | null } = {}): Promise<any> {
  if (!reads.has(lfs)) reads.set(lfs, { flying: new Map(), busy: new Map(), kept: new Map() })
  const { flying, busy, kept } = reads.get(lfs)!
  const refused = busy.get(sandbox)
  if (refused && Date.now() - refused.at < BUSY_MS) return Promise.reject(refused.error)
  const good = kept.get(sandbox)
  if (good && Date.now() - good.at < SANDBOX_KEEP_MS) return Promise.resolve(good.value)
  let read = flying.get(sandbox)
  if (!read) {
    // a kept answer's age counts from when its read began, so a page that
    // polls every 5 s while a command runs still gets a new answer every 10 s
    const began = Date.now()
    // only the read still current settles the cache: one an invalidation dropped leaves it alone
    const current = () => flying.get(sandbox) === read
    read = (lfs.sandbox.get(sandbox, { detail: true, with: ['stats'] }) as Promise<any>).then(
      (all) => {
        if (current()) {
          busy.delete(sandbox)
          if (kept.size >= 256) kept.delete(kept.keys().next().value!)
          // an answer mid-operation (a Sandbox being made or started: `busy` with its `op`) is not kept:
          // it changes within seconds, and the Mount dialog waited up to 10 s past ready (2026-12-11)
          if (stateOf(all) !== 'busy' && !all?.op) kept.set(sandbox, { at: began, value: all })
          else kept.delete(sandbox)
        }
        return all
      },
      (error) => {
        if (current()) kept.delete(sandbox)
        if (error?.code === 'Busy' && current()) busy.set(sandbox, { at: Date.now(), error })
        throw error
      },
    ).finally(() => { if (current()) flying.delete(sandbox) }) as Read
    read.started = began
    flying.set(sandbox, read)
  }
  if (!wait) return read
  // a read already past the wait is not waited for again
  const left = wait - (Date.now() - (read.started ?? Date.now()))
  let timer: NodeJS.Timeout | undefined
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(refuse(null, 'Timeout', `Sandbox ${sandbox} did not answer in ${wait / 1000} s`)), Math.max(0, left))
  })
  return Promise.race([read, late]).finally(() => clearTimeout(timer))
}

/** JSON for the wire, Connect's convention: unsafe integers become `{ $layerfs: 'i64-v1', decimal }` (renderer `exact-count.ts`). */
export function wire<T>(value: T): T {
  if (value === undefined) return value
  return JSON.parse(JSON.stringify(value, (_k, v) => typeof v === 'bigint' ? { $layerfs: 'i64-v1', decimal: String(v) } : v))
}

/** Same as {@link wire}, as a string (persisted job files). */
export const stringify = (value: unknown): string => JSON.stringify(value, (_k, v) => typeof v === 'bigint' ? { $layerfs: 'i64-v1', decimal: String(v) } : v)
