/**
 * Compute's machines (LayerFS 2.0, layerfs#533): `GET /api/machines` and the
 * calls the Machines page makes. Port of Connect `host/machines.js`.
 *
 * A LayerFS 2.0 home's compute is a set of machines: the host machine
 * (`macos-host` / `linux-host`, platform `host`) and `docker`
 * built in, and VMs it creates (apple-container, microsandbox, lima).
 * LayerFS's ssh hosts and Firecracker machines are turned off (OFF): the
 * platforms list leaves them out and machine.create refuses them. A
 * machine holds sqlite Stores; a project's Sandboxes run on its Store's
 * machine. Power is manual (#535 D11): a machine runs between machine.start
 * and machine.stop, and no call starts one on demand.
 *
 * The 2.0 machine family (call-surface-2-0 `machine` rows): `machine list
 * --detail` (records only: each machine's six-state `state` with its
 * companion `op`, `reason` and `fix`, never guessed here), with
 * store.list() and sandbox.list(): one read for the page, and none of it
 * starts a machine. The platforms come from `home get --with platforms`.
 * One answer serves every tab for {@link VIEW_KEEP_MS}.
 *
 * Liveness is sampled, not awaited (layerfs-project#B4). The live probe
 * (`machine get <m> --detail --with live`: the state it finds, free disk, tool
 * version, worker; the host's is its free disk, `machine_state` and worker health) runs in the metrics sampler's
 * machine turns (metrics.ts), which is also where a Docker machine that died
 * is noticed. `GET /api/machines` answers from the last probe with its
 * timestamp, so the read no longer pays the 200+ ms probe; `?fresh=1` (the
 * page's Refresh and Check again, the user's explicit ask) probes every
 * readable machine now. Whether a listed Sandbox's daemon runs (`live`,
 * layerfs-project#164) comes from the same sampler's newest stats point
 * (metrics.ts, #182 D2): the sampler reads each machine once per 15 s,
 * whoever looks.
 */
import { join } from 'node:path'
import { computer } from './computer.ts'
import { readArchive, type ImageProblem } from '../images/archive.ts'
import { InspectReads, filesQuery, logQuery, refusalOf, type FilesView, type LogView } from './inspect.ts'
import { MetricsSampler, STOPPED, type Clock } from './metrics.ts'
import { liveOf, spaceAnswer, type MachineSpace, type MachineSpaceView, type MachineStatsView } from './observed.ts'
import { Answer, cliFeatures, featuresOf, fixOf, pages, refuse, type CliFeatures, type RouteHost } from './util.ts'
import { MACHINE_JOB_KINDS, MachineJobs, jobError, type MachineJobHooks, type MachineJobKind } from './machine-jobs.ts'
import { HostCalls, callIdOf, unstarted } from './host-calls.ts'
import { createPhase, legacySandbox, workspaceProjects } from './projects.ts'
import { attachedOf, companionsOf, HOST_MACHINE, isHostName, machineOf, opOf, unreadableRecord, probedRecord } from '../layerfs/machine-records.ts'
import { HOST_ENVIRONMENT } from '../layerfs/sandbox-records.ts'
import { PROBE_TIMEOUT_MS } from '../layerfs/cli.ts'
import { sealedHash } from '../layerfs/build.ts'
import { outdatedRefusal, recordOfOtherBuild, workerOfOtherBuild } from '../layerfs/worker-build.ts'

export { machineOf, opOf, STATES } from '../layerfs/machine-records.ts'
import { engineSocket, realEngineDeps, startEngine, type EngineDeps } from './docker-engine.ts'

/** Platforms LayerFS has that are turned off here: not offered, not created or connected. */
export const OFF = new Set(['ssh', 'firecracker'])
/** Create options only Firecracker used (a nested Lima machine hosts it): not offered either. */
const OFF_OPTIONS = new Set(['nested', 'host'])
/** How long one machines view answers every tab (a write reads anew at once). */
export const VIEW_KEEP_MS = 5000

const list = (value: any): any[] => (Array.isArray(value) ? value : Array.isArray(value?.items) ? value.items : [])
const DIGEST = /^sha256:[a-f0-9]{64}$/
/** The bundle's image has no RepoTags: what to call it. */
const BUNDLE_NAME = 'LayerFS default'
/** LayerFS's own copy of the bundle image in Docker (`layerfs-cache/sandbox:<config digest hex>`): never shown as a name. */
const CACHE_REF = /^layerfs-cache\//
/** Refusals of one image in a prune: answered in `refused`, the request goes on. */
const PRUNE_PER_IMAGE = new Set(['InUse', 'NotFound', 'InvalidInput'])

/** Why a listed image cannot run (docs/specs/sandbox-images.md §4.1). */
export interface ImageReason { kind: 'arch' | 'os' | ImageProblem, value?: string }

/** One ready row of `GET /api/machines/:id/sandbox-images`: an image a Sandbox on the machine starts at once. */
export interface ReadyImage {
  /** The config digest for bundle and VM-archive images; the Docker image Id for imported ones (D1). */
  id: string
  /** The ref ending `:latest`, else the first ref, or "LayerFS default" for the bundle's image. */
  name: string
  refs: string[]
  size: number | null
  source: 'bundle' | 'machine' | 'imported'
  /** Sandboxes on the machine whose record names this image. */
  sandboxes: number
  lastUsed: string | null
  usable: boolean
  reason?: ImageReason
  /**
   * The item's 2.0 state (spec v19): absent when ready; `busy` while a copy
   * holds it (`op`: load_image and its phase); `broken` with `reason: partial`
   * and the `fix` (`layerfs machine load-image …`) that resumes it. Not usable
   * then.
   */
  state?: 'busy' | 'broken'
  op?: { name: string, phase: string, started: number | null } | null
  partial?: boolean
  /** A broken partial copy's bytes staged so far (`staged_bytes`). */
  staged?: number
  fix?: string
}

/** `GET /api/machines/:id/sandbox-images` (§4.1): the New Sandbox menu, the Images section and Free space. */
export interface SandboxImagesView {
  machine: string
  platform: string | null
  state: string
  stage: 0 | 1
  /** `host`: the macOS host machine (`process` backend), no Image row. */
  mode: 'images' | 'host'
  /** The machine's Linux architecture. */
  architecture: string | null
  /** Data-disk bytes (machine.images `free`); null at Stage 0. */
  free: number | null
  /** The id of the preselected ready row (D7). */
  default: string | null
  observedAt: number
  /** The ready rows are the last good answer kept in memory (this read failed: `code`, `message`; `WorkerOutdated`: the worker runs another LayerFS build). */
  stale: false | { at: number, code: string, message?: string }
  ready: ReadyImage[]
  /** The "From Docker" group: null at Stage 0 and on the macOS host machine. */
  docker: null | { available: false, reason: 'not-installed' | 'not-running' | 'error', message?: string } | { available: true, images: DockerImage[] }
}

/** One row of the "From Docker" group (Stage 1): an image of this computer's Docker, copied to the machine once. */
export interface DockerImage {
  /** Docker's image Id (D1). */
  id: string
  /** The ref ending `:latest`, else the first ref. */
  name: string
  refs: string[]
  size: number
  architecture: string
  os: string
  /** Bytes the copy needs on the machine (D8). */
  need: number
  /** `free` is unknown, or `need` fits in it. */
  fits: boolean
  usable: boolean
  reason?: ImageReason
}

/**
 * `POST /api/machines/:id/prune-images`: what went, the bytes freed, and the images LayerFS kept (InUse, …);
 * after a Stop (host-calls.ts) `stopped` and the images not tried.
 */
export interface PruneAnswer { removed: string[], freed: number, refused: { id: string, code: string, message: string }[], stopped?: true, untried?: string[] }

/** The Linux architecture a machine on this host runs (Lima, Apple containers and Docker Desktop run the host's). */
export const linuxArchitecture = (arch: string = process.arch): string => (arch === 'x64' ? 'amd64' : arch)
const text = (value: unknown): string | null => (typeof value === 'string' && value ? value : null)
const count = (value: unknown): number => (typeof value === 'number' ? value : Array.isArray(value) ? value.length : 0)
const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null)

const refsOf = (value: unknown): string[] => (Array.isArray(value) ? value.filter((r): r is string => typeof r === 'string' && !!r) : [])
/** An ISO time from LayerFS's `last_used` (ISO text, or epoch seconds or ms). */
const isoOf = (value: unknown): string | null => {
  if (typeof value === 'string' && value && Number.isFinite(Date.parse(value))) return value
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return new Date(value < 1e12 ? value * 1000 : value).toISOString()
  return null
}

/**
 * Whether a LayerFS refusal says the machine's worker is of another build
 * (layerfs/worker-build.ts): `Unavailable`, no `fix`, and in the long form
 * (`--detail`, as machine.images is called) a `detail` naming both sides of
 * the worker hello, `worker` and `expected`, each `{ protocol, bundle }`.
 * Never keyed on words or `fix`.
 */
export { workerOfOtherBuild }

/**
 * Why a machine.images read failed, as the answer's `stale` (§4.1): the
 * refusal's code, message and `fix`; a worker of another LayerFS build is
 * `WorkerOutdated` (the machine runs, restarting its worker fixes it),
 * not a stopped machine.
 */
export function staleOf(error: any, at: number): { at: number, code: string, message: string, fix?: string } {
  const message = error instanceof Error ? error.message : typeof error?.message === 'string' ? error.message : String(error)
  const code = typeof error?.code === 'string' ? error.code : 'Unknown'
  const fix = typeof error?.fix === 'string' && error.fix ? error.fix : null
  return { at, code: workerOfOtherBuild(error) ? 'WorkerOutdated' : code, message, ...(fix ? { fix } : {}) }
}

/** An image's name (§5.1.1): the ref ending `:latest` if it has one (what people pick), else its first ref. */
export const imageName = (refs: readonly string[]): string | undefined => refs.find((r) => r.endsWith(':latest')) ?? refs[0]

/**
 * One `machine images --detail` item as a row; null without an id. A ready
 * item (no `state`) is usable. A `busy` one (a copy holds it, `op`) and a
 * `broken` one (`reason: partial`, a part no copy holds, with the `fix` that
 * resumes it, and `staged_bytes` copied so far) are listed but not usable (spec v19).
 */
export function readyOf(i: any): ReadyImage | null {
  const id = text(i?.image)
  if (!id) return null
  const refs = refsOf(i.refs).filter((r) => !CACHE_REF.test(r))
  const source = i.source === 'bundle' || i.source === 'machine' ? i.source : 'imported'
  const row: ReadyImage = {
    id, name: imageName(refs) ?? (source === 'bundle' ? BUNDLE_NAME : id.replace(/^sha256:/, '').slice(0, 12)),
    refs, size: num(i.size), source, sandboxes: num(i.sandboxes_count) ?? count(i.sandboxes), lastUsed: isoOf(i.last_used_at), usable: true,
  }
  if (i.state === 'busy') return { ...row, usable: false, state: 'busy', op: opOf(i.op) }
  if (i.state === 'broken') return { ...row, usable: false, state: 'broken', partial: i.reason === 'partial', ...(text(i.fix) ? { fix: i.fix } : {}), ...(num(i.staged_bytes) !== null ? { staged: num(i.staged_bytes)! } : {}) }
  return row
}

/**
 * `machine images --with docker`'s `docker` section as the "From Docker"
 * group (§4.1): the host's Docker images the machine does not hold (D3), each
 * `{image, refs, size, os, architecture, usable, needed_bytes, fits,
 * unusable}`; `reason` and `message` say why Docker did not answer (then
 * `images` is empty). Null when LayerFS gives no section (the macOS host machine).
 */
export function dockerOf(answer: any): SandboxImagesView['docker'] {
  const d = answer?.docker
  if (!d || typeof d !== 'object') return null
  if (text(d.reason)) {
    const reason = d.reason === 'not_installed' ? 'not-installed' : d.reason === 'not_running' || d.reason === 'engine_down' ? 'not-running' : 'error'
    return { available: false, reason, ...(text(d.message) ? { message: d.message } : {}) }
  }
  const images: DockerImage[] = []
  for (const r of Array.isArray(d.images) ? d.images : []) {
    const id = text(r?.image)
    const refs = refsOf(r?.refs)
    if (!id) continue
    const u = r.unusable
    const reason: ImageReason | undefined = u && typeof u === 'object' && typeof u.kind === 'string'
      ? { kind: u.kind, ...(text(u.value) ? { value: u.value } : {}) } : undefined
    images.push({
      id, name: imageName(refs) ?? id.replace(/^sha256:/, '').slice(0, 12), refs, size: num(r.size) ?? 0,
      architecture: text(r.architecture) ?? '', os: text(r.os) ?? '', need: num(r.needed_bytes) ?? 0, fits: r.fits !== false,
      usable: r.usable !== false, ...(reason ? { reason } : {}),
    })
  }
  return { available: true, images }
}

/** An ISO time as epoch ms, or null; the record's and the probe's `observed_at` are compared this way. */
const isoMs = (value: unknown): number | null => {
  if (typeof value !== 'string') return null
  const at = Date.parse(value)
  return Number.isFinite(at) ? at : null
}

/**
 * Whether a probe's answer predates the record read beside it: a Stop or a
 * Start since the probe means the record's state is the newer word, and the
 * probe must not overwrite it. Either side without a time cannot tell, so the
 * probe stands (as before timestamps were compared).
 */
const probeOlderThan = (got: any, record: any): boolean => {
  const probed = isoMs(got?.observed_at), saw = isoMs(record?.observed_at)
  return probed !== null && saw !== null && probed < saw
}

/** The timestamp of the last known liveness: the probe's own `observed_at`, else when this host got the answer. */
const livenessAt = (probe: { at: number, got?: any } | undefined): string | null => {
  const seen = isoMs(probe?.got?.observed_at)
  if (seen !== null) return new Date(seen).toISOString()
  return probe?.at ? new Date(probe.at).toISOString() : null
}

/** A machine's `--with live` section (`machine get`): free disk, the provider tool's version, its worker; or why the probe was not made. */
export function machineLive(name: string, got: any, error?: any) {
  const live = got?.live && typeof got.live === 'object' ? got.live : null
  const totalDisk = num(live?.disk_total_bytes)
  return {
    name,
    freeDisk: num(live?.disk_free_bytes),
    ...(totalDisk != null ? { totalDisk } : {}),
    toolVersion: text(live?.tool_version),
    worker: live?.worker && typeof live.worker === 'object' ? { protocol: live.worker.protocol == null ? null : String(live.worker.protocol), bundle: text(live.worker.bundle) } : null,
    ...(error ? { error: { code: typeof error?.code === 'string' ? error.code : 'Unknown', message: String(error?.message ?? error), ...fixOf(error) } } : {}),
  }
}

/** One `home get --with platforms` item (`platforms.items`), as the SDK answers it. */
export const platformOf = (p: any) => ({
  platform: String(p.platform),
  how: String(p.how ?? ''),
  backend: text(p.backend),
  route: text(p.route),
  sqlite: text(p.sqlite),
  postgresql: { store_calls: String(p.postgresql?.store_calls ?? ''), sandbox: p.postgresql?.sandbox === true, reason: text(p.postgresql?.reason) },
  ready: p.ready === true,
  missing: list(p.missing).map(String),
  version: text(p.version),
  options: list(p.options).map((o: any) => ({ option: String(o.option), kind: String(o.kind), ...(o.default !== undefined && o.default !== null ? { default: o.default } : {}) })),
  description: String(p.description ?? ''),
  // docker's socket and the ones it could use
  ...(p.socket && typeof p.socket === 'object' ? { socket: { path: text(p.socket.path), source: text(p.socket.source), state: text(p.socket.state) } } : {}),
  ...(Array.isArray(p.candidates) ? { candidates: p.candidates.map((c: any) => ({ path: text(c?.path), source: text(c?.source), ...(text(c?.host) ? { host: text(c.host) } : {}), ...(c?.usable === false ? { usable: false } : {}) })) } : {}),
})

/** One `store list --detail` item, when it is a sqlite Store on a machine: the six-state `state` with its companions. */
export function storeOf(s: any) {
  const machine = text(s.machine)
  if (!machine || s.engine === 'postgresql') return null
  const names = Array.isArray(s.projects) ? s.projects.map(String) : []
  return { name: String(s.store), machine, projects: num(s.projects_count) ?? names.length, names, size: null, state: text(s.state) ?? 'ready', op: opOf(s.op), ...companionsOf(s) }
}

/**
 * One store.list() item, when it is a PostgreSQL Store (on no machine: Sandboxes
 * reach its database). `attached`: the machines attached to it ({@link attachedOf}),
 * each with the word of its last reach.
 */
export function pgStoreOf(s: any) {
  if (s.engine !== 'postgresql') return null
  const names = Array.isArray(s.projects) ? s.projects.map(String) : []
  const attached = attachedOf(s).map((c) => ({ machine: c.machine, reached: c.reached }))
  return { name: String(s.store), projects: num(s.projects_count) ?? names.length, names, state: text(s.state) ?? 'ready', op: opOf(s.op), ...companionsOf(s), attached }
}

/**
 * One `sandbox list --detail` row: the six-state `state` with its companions,
 * its Workspace count (null where the machine's worker keeps them,
 * `workspaces_not_listed`, or when blocked). Whether its daemon runs now is
 * the metrics sampler's `live` (withLive), not a list read. Records layout 4:
 * `stores` are the Stores its daemons serve, `projects` those of its
 * Workspaces (`projects`, a `workspace list --detail` read; the list row names
 * none), `mounts` each Workspace with its Branch and project (null when not listed), and `project` only an earlier build's single project; `legacy` marks
 * that earlier build's Sandbox, which only Remove clears.
 */
/**
 * A machine's Sandbox names trimmed to those the home's Sandbox list holds, when its
 * name list is complete (LayerFS cuts it at 20, with the count beside); a cut list
 * is left as it is.
 */
export function reconcileSandboxes<M extends { sandboxes: string[], sandboxesCount: number | null }>(m: M, listed: ReadonlySet<string>): M {
  const complete = m.sandboxesCount == null || m.sandboxesCount === m.sandboxes.length
  if (!complete) return m
  const kept = m.sandboxes.filter((b) => listed.has(b))
  return kept.length === m.sandboxes.length ? m : { ...m, sandboxes: kept, sandboxesCount: kept.length }
}

export function sandboxOf(b: any, named?: ReadonlyMap<string, string> | null) {
  const name = String(b.sandbox ?? b.name)
  const workspaces = Array.isArray(b.workspaces) ? b.workspaces : null
  const branches = workspaces
    ? [...new Set(workspaces.map((w: any) => text(w?.branch)).filter((x: string | null): x is string => x !== null))].sort()
    : null
  const stores = Array.isArray(b.stores) ? [...new Set<string>(b.stores.filter((x: unknown): x is string => typeof x === 'string' && !!x))].sort() : []
  const projects = new Set<string>()
  if (named) for (const [ws, project] of named) if (ws.startsWith(`${name}:`)) projects.add(project)
  // each mounted Workspace with the project it was mounted from (its own record: a Sandbox is bound to none)
  const mountOf = (ws: string, branch: string | null, project: string | null) => ({ ws, name: ws.slice(ws.indexOf(':') + 1), branch, project: project ?? named?.get(ws) ?? null })
  const mounts = workspaces
    ? workspaces.filter((w: any) => typeof w?.workspace === 'string').map((w: any) => mountOf(w.workspace, text(w.branch), text(w.project)))
    : named && [...named.keys()].some((ws) => ws.startsWith(`${name}:`))
      ? [...named.keys()].filter((ws) => ws.startsWith(`${name}:`)).sort().map((ws) => mountOf(ws, null, null))
      : null
  return {
    // the host environment (host mode) is the host machine's; a plain list row names no machine
    name, machine: text(b.machine) ?? (name === HOST_ENVIRONMENT ? HOST_MACHINE : null), project: text(b.project), stores, projects: [...projects].sort(),
    ...(name === HOST_ENVIRONMENT ? { builtin: true } : {}),
    workspaces: workspaces ? workspaces.length : null, branches, mounts, state: text(b.state) ?? 'ready', op: opOf(b.op), ...companionsOf(b), image: text(b.image), platform: text(b.platform),
    ...(legacySandbox(b) ? { legacy: true } : {}),
  }
}

/** One Sandbox's disk bytes and overlays on a machine (`GET /api/machines/:id/sandbox-space`). */
export interface SandboxSpaceEntry {
  name: string
  bytes: number | null
  overlays: number | null
  reason?: string
}

/** `GET /api/machines/:id/sandbox-space`: per-Sandbox space on a running machine, or `unread` when not read. */
export type SandboxSpaceView =
  | { machine: string, observedAt: number | null, sandboxes: SandboxSpaceEntry[], stale?: false | { at: number | null, code: string, message: string } }
  | { machine: string, unread: string, stale?: { at: number | null, code: string, message: string } }

/** How long a `machine stats --with space` answer (or refusal) stands before a page's read asks LayerFS again. */
export const SPACE_KEEP_MS = 60_000

const noCall = (call: string, what: string) => Object.assign(refuse(501, 'Unsupported', `The pinned LayerFS CLI cannot read ${what} (it has no ${call}).`), { detail: { need: call } })

/** The options a call takes, without empty ones. */
function pick(body: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const key of keys) if (body[key] !== undefined && body[key] !== null && body[key] !== '') out[key] = body[key]
  return out
}

type PlatformsView = { host: string, platforms: ReturnType<typeof platformOf>[] }

/** The machines view and its calls. */
export class Machines {
  private lastView: any = null
  /** The MachinesView read in flight, shared by concurrent GETs; `changed()` (any write) makes later GETs read anew. */
  private viewing: { promise: ReturnType<Machines['readView']>, generation: number } | null = null
  private generation = 0
  /** When `lastView` was read, and in which generation: within VIEW_KEEP_MS of the same generation it answers again without a call. */
  private lastViewAt: { at: number, generation: number } | null = null
  private platformAnswer: { at: number, value: PlatformsView } | null = null
  private platformRead: Promise<PlatformsView> | null = null
  /** Each machine's last live probe (the sampler's, or a fresh read's): the view's last known liveness, never waited on for a plain read. */
  private readonly lastProbe = new Map<string, { at: number, got?: any, error?: any }>()
  /** A live probe under way, by machine: the sampler and a fresh read share it. */
  private readonly probing = new Map<string, Promise<void>>()

  /**
   * @param host - the route dependencies.
   * @param place - puts a Store on a machine as a job in Storage's table (push, pull, or pull then push).
   * @param options.clock - the sampler's clock (tests); the real one when absent.
   */
  constructor(private readonly host: RouteHost, private readonly place: ((store: string, machine: string, made?: boolean) => Promise<unknown>) | null = null, options: { clock?: Clock } = {}) {
    this.metrics = new MetricsSampler({
      list: async () => {
        return list((await this.lfs.machine.list({ detail: true })).items).map((m: any) => ({
          name: String(m?.machine ?? ''), state: text(m?.state) ?? 'ready',
          readable: !unreadableRecord({ state: m?.state, reason: m?.reason, platform: m?.platform }),
        }))
      },
      // the abort signal is an SDK-side option of monitoring reads (cli.ts), never a CLI flag
      stats: (name, signal) => { const stats = { signal, detail: true }; return this.lfs.machine.stats(name, stats) },
      // the only read that notices a Docker machine died: sampled in the machine's turns, never waited on by a page read
      probe: (name) => this.probeNow(name),
      offered: async () => (await cliFeatures(this.host)).inspect.machineStats,
      ...(options.clock ? { clock: options.clock } : {}),
    })
  }

  get lfs() { return this.host.lfs() }

  /** The pinned CLI's version, commit and the optional features its call table has. */
  private async identity(): Promise<{ version: string | null, commit: string | null, features: CliFeatures }> {
    try {
      const d = await this.host.discover()
      return { version: d.identity?.version ?? null, commit: d.identity?.commit ?? null, features: featuresOf(d) }
    } catch { return { version: null, commit: null, features: featuresOf(null) } }
  }

  /**
   * The build dsh's CLI starts a worker from (the view's `build`): its commit
   * and the sealed hash of the Linux bundle beside it (bundle.json `hash`,
   * read from the file, kept by its size and time), which LayerFS's worker
   * hello names as `bundle`. A machine whose worker is of another build
   * shows both builds; Start with this build's confirm names this one.
   */
  private cliBuild(commit: string | null): { commit: string | null, bundle: string | null } {
    return { commit, bundle: sealedHash(this.host.bundle?.() ?? null) }
  }

  /** A write somewhere (the router calls this on every non-GET): the next view() reads anew. */
  changed(): void { this.generation++ }

  /**
   * The metrics sampler (metrics.ts, layerfs-project#182 D1, #B4): one
   * `machine.stats` and one live probe at a time across the machines, each
   * once per 15 s, kept as an hour of history in memory. Started by the routes
   * plugin (index.ts) for as long as dsh runs; `GET /api/metrics` and the
   * stats route answer from it without a LayerFS call, and the machines view
   * answers its liveness from the probes it took.
   */
  readonly metrics: MetricsSampler

  /**
   * One machine's live probe, shared while it runs: its answer, or its
   * refusal, is the view's last known liveness from then on. The sampler
   * calls it on its turns; only `fresh=1` awaits it on a read.
   */
  private probeNow(name: string, fresh = false): Promise<void> {
    const running = this.probing.get(name)
    if (running && !fresh) return running
    // `fresh` (Check again, Refresh) never joins a probe that started earlier, and
    // its own budget skips the SDK client's kept `machine.get` answer (cli.ts).
    let asked = Date.now()
    const ask = () => { asked = Date.now(); return this.lfs.machine.get(name, { detail: true, with: ['live'], ...(fresh ? { timeout_ms: PROBE_TIMEOUT_MS } : {}) }) }
    // a probe asked before this host's last start or stop of the machine says nothing now (forgetProbe)
    const stale = () => (this.wrote.get(name) ?? -Infinity) >= asked
    const run: Promise<void> = (running ? running.then(ask) : ask()).then(
      (got: any) => { if (!stale()) this.probed(name, { at: Date.now(), got }) },
      (error: any) => { if (!stale()) this.probed(name, { at: Date.now(), error }) },
    ).finally(() => { if (this.probing.get(name) === run) this.probing.delete(name) })
    this.probing.set(name, run)
    return run
  }

  /**
   * Record a probe. One whose word differs from what the view shows (the last
   * probe's, else the kept view's state) makes the next read build anew and
   * tells the pages (`machine-progress`, kind `probe`), so a machine that died
   * does not read ready from the kept view until the next poll.
   */
  private probed(name: string, probe: { at: number, got?: any, error?: any }): void {
    const word = (p: { got?: any, error?: any }) => p.got ? `state:${text(p.got.state) ?? ''}` : `error:${p.error?.code ?? 'Unknown'}`
    const before = this.lastProbe.get(name)
    const shown = Array.isArray(this.lastView?.machines) ? this.lastView.machines.find((m: any) => m?.name === name) : undefined
    const was = before ? word(before) : shown ? `state:${shown.state ?? ''}` : undefined
    this.lastProbe.set(name, probe)
    if (was === undefined || was === word(probe)) return
    this.changed()
    this.host.emit('machine-progress', { type: 'machine-progress', name, kind: 'probe', progress: { stage: 'probe', state: text(probe.got?.state) ?? null } })
  }

  /** The view with each Sandbox's `live` and each ready machine's observed disk totals/free fallback from cached stats/space. */
  private withLive(answer: any): any {
    if (!answer || typeof answer !== 'object') return answer
    const nextSandboxes = Array.isArray(answer.sandboxes)
      ? answer.sandboxes.map((b: any) => ({ ...b, ...this.metrics.liveOf(b.name) }))
      : answer.sandboxes
    const states = new Map<string, string>(
      Array.isArray(answer.machines) ? answer.machines.map((m: any) => [String(m?.name ?? ''), String(m?.state ?? '')]) : [],
    )
    const nextLive = answer.live && typeof answer.live === 'object'
      ? Object.fromEntries(Object.entries(answer.live).map(([name, entry]) => {
          if (states.get(name) !== 'ready') return [name, entry]
          const e = (entry ?? {}) as Record<string, any>
          const spaceDisk = this.spaceKept.get(name)?.space?.disk
          const res = this.metrics.machine(name)?.latest?.stats?.resources
          const totalDisk = e.totalDisk ?? spaceDisk?.total ?? res?.diskTotal ?? null
          const freeDisk = e.freeDisk ?? spaceDisk?.free ?? res?.diskFree ?? null
          if (totalDisk === (e.totalDisk ?? null) && freeDisk === e.freeDisk) return [name, entry]
          return [name, { ...e, ...(totalDisk != null ? { totalDisk } : {}), freeDisk }]
        }))
      : answer.live
    return { ...answer, sandboxes: nextSandboxes, live: nextLive }
  }

  /**
   * MachinesView: concurrent GETs (the sidebar, the machines store, a dialog)
   * share one read. `fresh`: probe every readable machine now (the page's
   * Refresh and Check again, the user's explicit ask) and the platforms
   * again, not within their caches; a plain read never waits on a probe and
   * answers from the sampler's last answer.
   */
  async view(fresh = false): Promise<any> {
    if (fresh) { this.platformAnswer = null; this.generation++ }
    const kept = this.lastViewAt
    if (kept && kept.generation === this.generation && Date.now() - kept.at < VIEW_KEEP_MS && this.lastView) return this.withLive(this.lastView)
    if (this.viewing && this.viewing.generation === this.generation) return this.withLive(await this.viewing.promise)
    const generation = this.generation
    const promise = this.readView(fresh).finally(() => { if (this.viewing?.promise === promise) this.viewing = null })
    this.viewing = { promise, generation }
    const answer = await promise
    this.lastViewAt = { at: Date.now(), generation }
    return this.withLive(answer)
  }

  private async readView(fresh = false) {
    const lfs = this.lfs
    const rows = list((await lfs.machine.list({ detail: true })).items)
    const readErrors: Record<string, unknown> = {}
    const failed = (name: string) => (e: any) => { readErrors[name] = { error: { code: e?.code ?? 'Unknown', message: e?.message ?? String(e), ...fixOf(e) }, at: Date.now() }; return [] as any[] }
    let host: string | null = null
    const { version, commit, features } = await this.identity()
    const readable = (m: any) => !unreadableRecord({ state: m?.state, reason: m?.reason, platform: m?.platform })
    // A fresh read (the page's Refresh / Check again) asks each readable machine now. A plain read
    // never waits on the probe: the sampler's last answer is the liveness it reports (with its timestamp).
    const probing = fresh ? Promise.all(rows.filter(readable).map((m: any) => this.probeNow(String(m.machine), true))) : Promise.resolve()
    // whether each daemon runs is the metrics sampler's (withLive), one machine.stats per machine per 15 s
    const listSandboxes = (p: { limit: number, cursor?: string }) => lfs.sandbox.list({ ...p, detail: true })
    const [platforms, listedStores, sandboxes] = await Promise.all([
      this.platforms().then((p) => { host = p.host || null; return p.platforms }, failed('platforms')),
      lfs.store.list({ detail: true }).then((a: any) => list(a?.items), failed('stores')),
      // records only: a row's Workspaces where the home keeps them
      pages(listSandboxes).then(async (rows) => {
        // the projects of their Workspaces: one `workspace list --detail` (list rows name none), only when one lists any
        const named = rows.some((r: any) => (Array.isArray(r?.workspaces) && r.workspaces.length > 0) || r?.workspaces_not_listed === true) ? await workspaceProjects(lfs) : null
        return rows.map((r: any) => sandboxOf(r, named))
      }, failed('sandboxes')),
    ])
    await probing
    const probed = new Map<string, { at: number, got?: any, error?: any }>()
    for (const m of rows) {
      const name = String(m.machine)
      const probe = this.lastProbe.get(name)
      if (probe) probed.set(name, probe)
    }
    // a machine removed since its last probe: its liveness goes with it
    const names = new Set(rows.map((m: any) => String(m.machine)))
    for (const name of [...this.lastProbe.keys()]) if (!names.has(name)) this.lastProbe.delete(name)
    // a probe that answered is the newer word on the machine; one that failed leaves its record's;
    // a probe older than the record (a Stop or a Start since) must not overwrite its newer state;
    // a record that is broken itself (outdated, unreadable…) keeps its state, reason and fix over any probe
    const machines = rows.map((m: any) => {
      const probe = probed.get(String(m.machine))
      // a probe older than the record says nothing now: its state, time and live section all go
      if (probe?.got && probeOlderThan(probe.got, m)) { probed.delete(String(m.machine)); return machineOf(m) }
      const merged = machineOf(probedRecord(m, probe?.got))
      // the timestamp of the last known liveness, not of this read
      const at = livenessAt(probe)
      return at ? { ...merged, observedAt: at } : merged
    })
    // every readable machine has a `live` section, the last probe's or an unobserved one (the same fields)
    const live = Object.fromEntries(rows.filter(readable).map((m: any) => {
      const name = String(m.machine), probe = probed.get(name)
      return [name, machineLive(name, probe?.got, probe?.error)]
    }))
    // a machine's Sandbox names from an older probe (taken before a Sandbox was deleted or made)
    // lose to this read's Sandbox list: a deleted Sandbox stayed on Home as "Unknown · Not listed"
    // for minutes (verification pass 2026-12-11). Only a complete name list is trimmed.
    const listedNames = readErrors.sandboxes ? null : new Set(sandboxes.map((b: any) => String(b.name)))
    const reconciled = listedNames ? machines.map((m: any) => reconcileSandboxes(m, listedNames)) : machines
    machines.splice(0, machines.length, ...reconciled)
    const stores = listedStores.map(storeOf).filter(Boolean)
    const postgresql = listedStores.map(pgStoreOf).filter(Boolean)
    // features: what the pinned CLI can do (force stop, the image stage and its parts); the page offers only those;
    // build: what its Start with this build runs (a worker of another build shows `live[m].worker` beside it)
    const answer: any = { available: true, readErrors, layerfs: version, build: this.cliBuild(commit), features, computer: computer(host), machines, platforms, stores, postgresql, sandboxes, live }
    for (const [part, fields] of Object.entries({ stores: ['stores', 'postgresql'], sandboxes: ['sandboxes'], platforms: ['platforms'] })) {
      if (readErrors[part] && this.lastView) for (const field of fields) answer[field] = this.lastView[field]
    }
    this.lastView = answer
    return answer
  }

  /** `home get --with platforms`: each platform on this host but the ones turned off; starts nothing (PlatformsView). */
  async platforms(): Promise<PlatformsView> {
    const now = Date.now()
    if (this.platformAnswer && now - this.platformAnswer.at < 30000) return this.platformAnswer.value
    if (this.platformRead) return this.platformRead
    this.platformRead = this.readPlatforms().then((value) => { this.platformAnswer = { at: Date.now(), value }; return value }).finally(() => { this.platformRead = null })
    return this.platformRead
  }

  private async readPlatforms(): Promise<PlatformsView> {
    const answer = (await this.lfs.home.get({ detail: true, with: ['platforms'] }))?.platforms ?? {}
    const rows = list(answer.items).map(platformOf).filter((p) => !OFF.has(p.platform))
    return { host: String(answer.host ?? ''), platforms: rows.map((p) => ({ ...p, options: p.options.filter((o: any) => !OFF_OPTIONS.has(o.option)) })) }
  }

  /**
   * `machine get <m> --detail --with live`, with the machine's own broken
   * record state kept over it ({@link probedRecord}). The record is read now
   * (`machine get <m> --detail`, beside the live read), never taken from the
   * last listing: a record fixed outside the page since then must not read
   * broken again (RV4 NOTE 5). A record read that fails leaves the live answer.
   */
  async inspect(name: string) {
    const [record, got] = await Promise.all([
      this.lfs.machine.get(name, { detail: true }).then((r: any) => (r && typeof r === 'object' ? r : null), () => null),
      this.lfs.machine.get(name, { detail: true, with: ['live'] }),
    ])
    return { ...probedRecord(record, got), observedAt: Date.now() }
  }

  /** The monitoring reads' shared state: one read per key, last good answers, page requests that can be cancelled. */
  readonly reads = new InspectReads()

  /**
   * `GET /api/machines/:id/log?before=&limit=&rid=`: the machine's worker log
   * (`machine log`), its last lines without `before`. A 2.0 log pages
   * backwards only (`next_cursor` is `before`): a page that follows it reads
   * the tail again, so a forward `cursor` is refused here. Its own read:
   * never part of the machines view. A refusal (a stopped machine
   * `Unavailable`, a machine without a worker `Unsupported`, a replaced log's
   * cursor `InvalidInput`, a full inspect lane `Busy`, no answer in time
   * `Timeout`) is answered as `stale` with the last good tail, not as an
   * error. 501 while the pinned CLI has no machine.log (the page hides the tab).
   */
  async machineLog(name: string, query: URLSearchParams, outer?: AbortSignal): Promise<LogView> {
    if (!name) throw refuse(400, 'InvalidInput', 'name the machine')
    if (!(await cliFeatures(this.host)).inspect.machineLog) throw noCall('machine.log', 'a machine\'s worker log')
    if (query.get('cursor')) throw refuse(400, 'InvalidInput', 'A machine\'s log pages backwards only: read its tail again, or earlier lines with before.')
    const lfs = this.lfs
    const request = this.reads.request(query.get('rid'), outer)
    try {
      return await this.reads.log(`machine:${name}`, logQuery(query), (o) => lfs.machine.log(name, { ...(o.before ? { cursor: o.before } : {}), ...(o.limit ? { limit: o.limit } : {}), signal: o.signal, detail: true }), request.signal)
    } finally { request.done() }
  }

  /**
   * `GET /api/sandboxes/:name/log?before=&limit=&rid=`: the Sandbox's
   * daemon log (`sandbox log`), as {@link machineLog}. It never waits on
   * sandbox.get and never dials the daemon; a lost or unresolved Sandbox's
   * refusal is answered as `stale`.
   */
  async sandboxLog(name: string, query: URLSearchParams, outer?: AbortSignal): Promise<LogView> {
    if (!name) throw refuse(400, 'InvalidInput', 'name the Sandbox')
    if (!(await cliFeatures(this.host)).inspect.sandboxLog) throw noCall('sandbox.log', 'a Sandbox\'s daemon log')
    if (query.get('cursor')) throw refuse(400, 'InvalidInput', 'A Sandbox\'s log pages backwards only: read its tail again, or earlier lines with before.')
    const lfs = this.lfs
    const request = this.reads.request(query.get('rid'), outer)
    try { return await this.reads.log(`sandbox:${name}`, logQuery(query), (o) => lfs.sandbox.log(name, { ...(o.before ? { cursor: o.before } : {}), ...(o.limit ? { limit: o.limit } : {}), signal: o.signal, detail: true }), request.signal) } finally { request.done() }
  }

  /**
   * `GET /api/machines/:id/files?path=&depth=&cursor=&limit=&offset=&length=&rid=`:
   * the machine's files (machine.files). Without a path, its roots: LayerFS's
   * own folders by role, then `/` where the machine has that view. With one, a
   * folder page (by `cursor`) or a file window (by `offset`). Its own read, as
   * {@link machineLog}: a refusal (`Unavailable`, `InvalidInput`, `Busy`,
   * `Unsupported`, `Timeout`) is answered inside the view (`stale` on a kept
   * folder page, else `refused`), not as an error. 501 while the pinned CLI
   * has no machine.files (the page hides the tab).
   */
  async machineFiles(name: string, query: URLSearchParams, outer?: AbortSignal): Promise<FilesView> {
    if (!name) throw refuse(400, 'InvalidInput', 'name the machine')
    if (!(await cliFeatures(this.host)).inspect.machineFiles) throw noCall('machine.files', 'a machine\'s files')
    const lfs = this.lfs
    const request = this.reads.request(query.get('rid'), outer)
    // 2.0: a file window is `byte_offset` / `byte_length`, and the answer is read in the long form
    const call = (path: string | undefined, { offset, length, ...o }: Record<string, unknown>) => lfs.machine.files(name, path, { ...o, ...(offset != null ? { byte_offset: offset } : {}), ...(length != null ? { byte_length: length } : {}), detail: true })
    try { return await this.reads.files(`machine:${name}`, filesQuery(query), call, request.signal) } finally { request.done() }
  }

  /**
   * `GET /api/sandboxes/:name/files?…`: the Sandbox's files (sandbox.files),
   * as {@link machineFiles}. Without a path, its roots: one per Workspace,
   * its home and its log, then `/` where its commands' root can be read. It
   * never waits on sandbox.get and never dials the daemon.
   */
  async sandboxFiles(name: string, query: URLSearchParams, outer?: AbortSignal): Promise<FilesView> {
    if (!name) throw refuse(400, 'InvalidInput', 'name the Sandbox')
    if (!(await cliFeatures(this.host)).inspect.files) throw noCall('sandbox.files', 'a Sandbox\'s files')
    const lfs = this.lfs
    const request = this.reads.request(query.get('rid'), outer)
    // the shape of machine files: a file window is `byte_offset` / `byte_length`, read in the long form
    const call = (path: string | undefined, { offset, length, ...o }: Record<string, unknown>) => lfs.sandbox.files(name, path, { ...o, ...(offset != null ? { byte_offset: offset } : {}), ...(length != null ? { byte_length: length } : {}), detail: true })
    try { return await this.reads.files(`sandbox:${name}`, filesQuery(query), call, request.signal) } finally { request.done() }
  }

  /**
   * `GET /api/machines/:id/stats`: what the machine has and uses now
   * (machine.stats, layerfs-project#164), as the metrics sampler last read it
   * (#182 D1): no LayerFS call. When the sampler's newest point is a gap (a
   * refusal, or a machine that is not running), it is answered as `stale`
   * with the last good values (none: `stats: null`). 501 while the pinned CLI
   * has no machine.stats.
   */
  async machineStats(name: string): Promise<MachineStatsView> {
    if (!name) throw refuse(400, 'InvalidInput', 'name the machine')
    if (!(await cliFeatures(this.host)).inspect.machineStats) throw noCall('machine.stats', 'a machine\'s observed resources')
    const now = Date.now()
    const kept = this.metrics.machine(name)
    const at = kept?.latest?.at ?? null, stats = kept?.latest?.stats ?? null
    const last = kept?.last
    if (last && !last.values) {
      const code = last.code ?? 'Unknown'
      return { machine: name, readAt: now, at, stats, stale: { at, code: code === STOPPED ? 'Unavailable' : code, message: last.message ?? (code === STOPPED ? 'The machine is not running; it is not asked.' : code) } }
    }
    return { machine: name, readAt: now, at, stats, stale: false }
  }

  /** Each machine's last good `machine stats --with space` answer and when it was read (this host's clock). */
  private readonly spaceKept = new Map<string, { at: number, space: MachineSpace }>()
  /** Each machine's last `machine stats --with space` attempt, good or refused: one read per {@link SPACE_KEEP_MS} unless asked `fresh`. */
  private readonly spaceTried = new Map<string, { at: number, stale: false | { at: number | null, code: string, message: string } }>()

  /**
   * `GET /api/machines/:id/space?fresh=1`: where the machine's data disk goes
   * (`machine stats --with space`): LayerFS's parts, each Sandbox's run folder and what the
   * disk holds that is not LayerFS's. One bounded walk where the machine's
   * data is, so it is read at most once per {@link SPACE_KEEP_MS} per machine
   * (concurrent callers share one read) unless `fresh=1` (the page's Refresh).
   * A refusal (a stopped machine `Unavailable`, an older worker
   * `InvalidInput`, a full lane `Busy`) is answered as `stale` with the last
   * good answer. 501 while the pinned CLI's machine.stats has no `--with space`.
   */
  async machineSpace(name: string, query: URLSearchParams = new URLSearchParams()): Promise<MachineSpaceView> {
    if (!name) throw refuse(400, 'InvalidInput', 'name the machine')
    if (!(await cliFeatures(this.host)).machineSpace) throw noCall('machine.stats --with space', 'where a machine\'s disk goes')
    const tried = this.spaceTried.get(name)
    const answer = (): MachineSpaceView => {
      const kept = this.spaceKept.get(name)
      const last = this.spaceTried.get(name)
      return { machine: name, readAt: Date.now(), at: kept?.at ?? null, space: kept?.space ?? null, stale: last?.stale ?? false }
    }
    if (tried && query.get('fresh') !== '1' && Date.now() - tried.at < SPACE_KEEP_MS) return answer()
    const lfs = this.lfs
    try {
      const raw = await this.reads.read(`space:${name}`, (signal) => { const options = { signal, detail: true, with: ['space'] }; return lfs.machine.stats(name, options) })
      const at = Date.now()
      this.spaceKept.set(name, { at, space: spaceAnswer(raw) })
      this.spaceTried.set(name, { at, stale: false })
    } catch (error: any) {
      this.spaceTried.set(name, { at: Date.now(), stale: refusalOf(error, this.spaceKept.get(name)?.at ?? null) })
    }
    return answer()
  }

  /** Current machine state from the kept view when fresh, else from `machine list --detail` (records only). */
  private async machineStateOf(name: string): Promise<string | null> {
    const kept = this.lastViewAt
    if (kept && kept.generation === this.generation && Date.now() - kept.at < VIEW_KEEP_MS && Array.isArray(this.lastView?.machines)) {
      const known = this.lastView.machines.find((m: any) => m.name === name)
      if (known) return text(known.state) ?? 'unknown'
    }
    const rows = list((await this.lfs.machine.list({ detail: true })).items)
    const row = rows.find((m: any) => String(m?.machine ?? '') === name)
    return row ? (text(row.state) ?? 'ready') : null
  }

  /**
   * `GET /api/machines/:id/sandbox-space?fresh=1`: each Sandbox's `bytes` and
   * `overlays` on `name`, reusing {@link machineSpace} and its
   * {@link SPACE_KEEP_MS} cache. Stopped or non-ready machines are never asked
   * and answer `{ machine, unread }` instead of zeros.
   */
  async sandboxSpace(name: string, query: URLSearchParams = new URLSearchParams()): Promise<SandboxSpaceView> {
    if (!name) throw refuse(400, 'InvalidInput', 'name the machine')
    if (!(await cliFeatures(this.host)).machineSpace) throw noCall('machine.stats --with space', 'where a machine\'s disk goes')
    const state = await this.machineStateOf(name)
    if (state === null) throw refuse(404, 'NotFound', `No machine named ${name}`)
    if (state !== 'ready') return { machine: name, unread: state === 'stopped' ? 'machine_stopped' : `machine_${state}` }
    const view = await this.machineSpace(name, query)
    if (!view.space) {
      const code = view.stale ? view.stale.code : 'Unknown'
      const unread = code === 'Unavailable' ? 'unavailable' : code === 'Busy' ? 'busy' : code === 'Timeout' ? 'timeout' : code.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase()
      return { machine: name, unread, ...(view.stale ? { stale: view.stale } : {}) }
    }
    return {
      machine: name,
      observedAt: view.space.observedAt ?? view.at,
      ...(view.stale ? { stale: view.stale } : {}),
      sandboxes: view.space.sandboxes.map((s) => ({
        name: s.name,
        bytes: s.bytes,
        overlays: s.overlays,
        ...(s.reason ? { reason: s.reason } : {}),
      })),
    }
  }

  /**
   * `GET /api/machines/:id/sandbox-images` (docs/specs/sandbox-images.md
   * §4.1). Never starts a machine or pulls an image. At Stage 0 (the pinned
   * CLI has no machine.images) the ready rows come from the archive a Sandbox
   * on the machine would run, read on this host ({@link archiveRows}), so a
   * stopped machine answers too; `docker` is null and `free` unknown.
   * Default (D7 at Stage 0): the record's digest, else the archive's only
   * image, else the first usable row.
   */
  async sandboxImages(name: string): Promise<SandboxImagesView> {
    if (!name) throw refuse(null, 'InvalidInput', 'name the machine')
    const lfs = this.lfs
    let record: any = null
    try { record = await lfs.machine.get(name, { detail: true }) } catch (error: any) { if (error?.code === 'NotFound') throw error }
    const state = text(record?.state)
    const platform = text(record?.platform) ?? (name === 'docker' ? name : isHostName(name) ? 'host' : null)
    const stage = (await cliFeatures(this.host)).imageStage
    const base = { machine: name, platform, state: state ?? 'unknown', stage: 0 as const, free: null, docker: null, observedAt: Date.now() }
    // a host Sandbox off Linux (the `process` backend) runs on the computer itself: no image
    if (platform === 'host' && process.platform !== 'linux') return { ...base, stage, mode: 'host', architecture: null, default: null, stale: false, ready: [] }
    // Stage 1: everything from machine.images (ready images, free space, and the Docker images LayerFS can copy)
    if (stage === 1) return this.stage1Images(name, base)
    const architecture = linuxArchitecture()
    const own = platform === 'docker' ? null : text(record?.image)
    const pinned = own && DIGEST.test(own) ? own : null
    let rows: ReadyImage[]
    try {
      rows = this.archiveRows(record, platform, architecture)
    } catch (error: any) {
      // an unreadable archive: the last good rows for this machine, marked stale; none kept, an empty group
      const kept = this.keptImages.get(name)
      const stale = staleOf(error, kept?.at ?? Date.now())
      const ready = kept?.ready ?? []
      return { ...base, mode: 'images', architecture, default: defaultOf(ready, pinned), stale, ready }
    }
    if (rows.length) {
      const counts = await this.sandboxCounts(name)
      rows = rows.map((r) => ({ ...r, sandboxes: counts.get(r.id) ?? 0 }))
    }
    this.keptImages.set(name, { at: base.observedAt, ready: rows })
    return { ...base, mode: 'images', architecture, default: defaultOf(rows, pinned), stale: false, ready: rows }
  }

  /** The last good answer per machine (memory only): a later failed read answers it as `stale`. */
  private readonly keptImages = new Map<string, { at: number, ready: ReadyImage[], free?: number | null, default?: string | null, docker?: SandboxImagesView['docker'] }>()

  /**
   * Stage 1 (§4.1): one machine.images read (a kept read, 5 s) answers it
   * all: `images` are the ready rows, `free` the data disk, `default`, and
   * `docker` + `available` the "From Docker" group, which LayerFS lists,
   * dedupes and sizes itself. The plugin never reads Docker. A machine that
   * cannot answer (stopped: `Unavailable`) answers the last good answer kept
   * for it, marked `stale`, or none.
   */
  private async stage1Images(name: string, base: { machine: string, platform: string | null, state: string, observedAt: number }): Promise<SandboxImagesView> {
    let ready: ReadyImage[]
    let free: number | null
    let own: string | null
    let docker: SandboxImagesView['docker']
    let architecture = linuxArchitecture()
    let stale: SandboxImagesView['stale'] = false
    try {
      const answer = await this.lfs.machine.images(name, { detail: true, with: ['docker'] })
      if (answer?.mode === 'host') return { ...base, stage: 1, free: null, docker: null, mode: 'host', architecture: null, default: null, stale: false, ready: [] }
      const items = Array.isArray(answer?.items) ? answer.items : []
      ready = items.map(readyOf).filter((r: ReadyImage | null): r is ReadyImage => !!r)
      free = num(answer?.disk_free_bytes)
      own = text(items.find((i: any) => i?.default === true)?.image)
      docker = dockerOf(answer)
      architecture = text(answer?.architecture) ?? architecture
      this.keptImages.set(name, { at: base.observedAt, ready, free, default: own, docker })
    } catch (error: any) {
      if (error?.code === 'NotFound') throw error
      const kept = this.keptImages.get(name)
      stale = staleOf(error, kept?.at ?? base.observedAt)
      ready = kept?.ready ?? []
      free = kept?.free ?? null
      own = kept?.default ?? null
      docker = kept?.docker ?? null
    }
    return { ...base, stage: 1, mode: 'images', architecture, free, default: defaultOf(ready, own), stale, ready, docker }
  }

  /**
   * The Stage-1 disk precheck of a create (§4.1, D8): `{ need, free }` when
   * `image` is a Docker image that is not ready on `machine` and its copy
   * does not fit in the machine's free space; null when it fits, is ready,
   * or anything is unknown (LayerFS's own Capacity refusal is the real answer).
   */
  async spaceFor(machine: string, image: string): Promise<{ need: number, free: number } | null> {
    try {
      const view = await this.sandboxImages(machine)
      if (view.stage !== 1 || view.stale || view.free == null) return null
      if (view.ready.some((r) => r.id === image || r.refs.includes(image))) return null
      const row = view.docker?.available ? view.docker.images.find((r) => r.id === image || r.refs.includes(image)) : undefined
      return row && row.need > view.free ? { need: row.need, free: view.free } : null
    } catch { return null }
  }

  /** Sandboxes on `machine` per recorded image id (`sandbox list --machine --detail`: `machine` and `image` are long-only; 0 each when it cannot be read). */
  private async sandboxCounts(machine: string): Promise<Map<string, number>> {
    const counts = new Map<string, number>()
    try {
      for (const b of (await pages((p) => this.lfs.sandbox.list({ machine, ...p, detail: true }))).map((r) => sandboxOf(r))) {
        if (b.machine === machine && b.image) counts.set(b.image, (counts.get(b.image) ?? 0) + 1)
      }
    } catch {}
    return counts
  }

  /**
   * The Stage-0 ready rows: the images of the archive LayerFS picks a
   * Sandbox's root from (layerfs-sandbox `deploy::choose`) — the machine's
   * own archive (`image_archive`, or an `image` path; never on docker), else
   * the pinned Linux bundle's `sandbox-image.tar`. Read through the archive
   * memo (path, size, mtime), so no GET parses a tar again. An image the
   * archive shows LayerFS cannot run is `usable: false` with the reason.
   * Throws when the archive cannot be read; no archive at all is no rows.
   */
  private archiveRows(record: any, platform: string | null, architecture: string): ReadyImage[] {
    const own = platform === 'docker' ? null : text(record?.image)
    const mine = platform === 'docker' ? null : text(record?.image_archive) ?? (own?.startsWith('/') ? own : null)
    const bundle = this.host.bundle?.() ?? null
    const archive = mine ?? (bundle ? join(bundle, 'sandbox-image.tar') : null)
    if (!archive) return []
    const source = mine ? 'machine' as const : 'bundle' as const
    return readArchive(archive).map((i) => {
      const reason: ImageReason | undefined = i.os && i.os !== 'linux' ? { kind: 'os', value: i.os }
        : i.architecture && i.architecture !== architecture ? { kind: 'arch', value: i.architecture }
        : i.problem ? { kind: i.problem } : undefined
      return {
        id: i.digest,
        name: imageName(i.tags) ?? (source === 'bundle' ? BUNDLE_NAME : i.digest.slice(7, 19)),
        refs: i.tags, size: i.size, source, sandboxes: 0, lastUsed: null,
        usable: !reason, ...(reason ? { reason } : {}),
      }
    })
  }

  /**
   * `POST /api/machines/:id/prune-images { images?: id[], unused?: boolean }`
   * (§4.1): `machine prune` once per id, or once with `--unused`, in the long
   * form (`removed`, `freed_bytes`). An image LayerFS keeps (InUse, gone) is
   * listed in `refused`, not an error of the request. 501 while the pinned
   * CLI has no machine.prune. With a `call` id the page can Stop it
   * (host-calls.ts, §3B): per image between images (no further call starts,
   * the running one finishes; the answer says `stopped` and lists the images
   * `untried`), progress images done of images chosen; `--unused` only while
   * it waits its turn.
   */
  async pruneImages(name: string, body: any): Promise<PruneAnswer> {
    if (!name) throw refuse(null, 'InvalidInput', 'name the machine')
    if (!(await cliFeatures(this.host)).imagePrune) {
      throw Object.assign(refuse(501, 'Unsupported', 'The pinned LayerFS CLI cannot remove a machine\'s images (it has no machine.prune).'), { detail: { need: 'image-prune' } })
    }
    const unused = body?.unused === true
    const ids = [...new Set(refsOf(body?.images))]
    if (!unused && !ids.length) throw refuse(400, 'InvalidInput', 'Name the images to remove, or ask for the unused ones.')
    const call = callIdOf(body)
    const answer: PruneAnswer = { removed: [], freed: 0, refused: [] }
    const take = (r: any) => {
      for (const id of refsOf(r?.removed)) if (!answer.removed.includes(id)) answer.removed.push(id)
      answer.freed += num(r?.freed_bytes) ?? 0
      // `--unused` keeps an image a Sandbox uses or a copy holds: `skipped` items `{ image, message }`
      for (const k of Array.isArray(r?.skipped) ? r.skipped : []) if (text(k?.image)) answer.refused.push({ id: k.image, code: 'Skipped', message: text(k.message) ?? 'kept' })
    }
    const stopped = (i: number): PruneAnswer => ({ ...answer, stopped: true, untried: ids.slice(i) })
    return this.calls.run(call, 'machine-prune', name, ids.length ? 'between' : 'queued', async (run) => {
      if (unused) {
        try { take(await run.call((hooks) => this.lfs.machine.prune(name, { unused: true, detail: true, ...hooks }))) } catch (error: any) { if (run.stopped && unstarted(error)) return stopped(0); throw error }
      }
      for (const [i, id] of ids.entries()) {
        if (run.stopped) return stopped(i)
        run.step(i, ids.length)
        try { take(await run.call((hooks) => this.lfs.machine.prune(name, id, { detail: true, ...hooks }))) } catch (error: any) {
          if (run.stopped && unstarted(error)) return stopped(i)
          if (!PRUNE_PER_IMAGE.has(error?.code)) throw error
          answer.refused.push({ id, code: error.code, message: error?.message ?? String(error), ...fixOf(error) })
        }
      }
      if (ids.length) run.step(ids.length, ids.length)
      return answer
    })
  }

  /**
   * Machine create, start, stop and remove, and image copies, run as host jobs
   * (machine-jobs.ts, `machine-job` events). A job that ends reads the machines
   * view anew; a copy that ends drops the machine's kept images answer.
   */
  readonly jobs = new MachineJobs((type, data) => this.host.emit(type, data), undefined, (job) => {
    if (job.kind === 'load-image') this.keptImages.delete(job.name)
    this.changed()
  })

  /** Synchronous calls a page can stop while they wait (host-calls.ts, `host-call` events): prune-images and update here, Storage's connects, attaches and detaches (createGroups shares this table). */
  calls = new HostCalls((type, data) => this.host.emit(type, data))

  /**
   * `POST /api/machine-jobs { kind, name, input }` (docs/specs/progress-and-stop.md §3A):
   * checks what can be checked before anything runs (a create's platform and
   * options, a forced stop's support, a copy's image), then admits the job and
   * answers `202 { job }`. A copy of an image already being copied to the
   * machine answers that copy instead of a second one.
   */
  async admitJob(body: any): Promise<Answer> {
    const kind = body?.kind as MachineJobKind
    const name = text(body?.name)
    const input: Record<string, unknown> = body?.input && typeof body.input === 'object' && !Array.isArray(body.input) ? body.input : {}
    if (!MACHINE_JOB_KINDS.includes(kind)) throw refuse(400, 'InvalidInput', `kind is one of ${MACHINE_JOB_KINDS.join(', ')}`)
    if (!name) throw refuse(400, 'InvalidInput', 'name the machine')
    let run: (hooks: MachineJobHooks) => Promise<unknown>
    if (kind === 'create') {
      const plan = await this.createPlan({ ...input, name })
      run = (hooks) => this.create(plan, hooks)
    } else if (kind === 'start') run = input.restart === true ? (hooks) => this.restart(name, hooks) : (hooks) => this.start(name, hooks)
    else if (kind === 'stop') {
      const force = input.force === true
      if (force && !(await cliFeatures(this.host)).forceStop) throw refuse(501, 'Unsupported', 'The pinned LayerFS CLI has no forced stop (machine.stop takes no force option). Stop the machine normally, or pin a CLI that has it.')
      run = (hooks) => this.stop(name, { force }, hooks)
    } else if (kind === 'remove') {
      const held = heldOf(input)
      if (held.sandboxes.length || held.stores.length) await this.checkHeld(name, held)
      run = (hooks) => this.removeWithHeld(name, held, hooks)
    }
    else {
      const image = text(input.image)
      if (!image || image.includes('\0')) throw refuse(400, 'InvalidInput', 'name the Docker image to copy (its Id or a ref)')
      if (!(await cliFeatures(this.host)).imageLoad) {
        throw Object.assign(refuse(501, 'Unsupported', 'The pinned LayerFS CLI cannot copy an image to a machine (it has no machine.load_image).'), { detail: { need: 'image-load' } })
      }
      const running = this.jobs.running(name, 'load-image', image)
      if (running) return new Answer(202, { job: running })
      run = (hooks) => this.loadImage(name, image, hooks)
    }
    return new Answer(202, { job: this.jobs.admit(kind, name, input, run, { signalStop: await this.signalStop(kind, input.restart === true) }) })
  }

  /** Whether the pinned CLI stops a running job of `kind` on its first SIGTERM (every call the job makes declares it). */
  private async signalStop(kind: MachineJobKind, restart = false): Promise<boolean> {
    const declared = (await cliFeatures(this.host)).signalStop
    const calls = kind === 'load-image' ? ['machine.load_image'] : restart ? ['machine.stop', 'machine.start'] : [`machine.${kind}`]
    return calls.every((c) => declared.includes(c))
  }

  /**
   * `machine load-image <m> <image> --progress`: copies one image of this
   * computer's Docker (its Id or a ref) to the machine without creating a
   * Sandbox (phases inspect, lock, export, send with bytes, unpack); answers
   * whether LayerFS already had it and how many paths it left out. Never starts
   * the machine (a stopped one is refused by LayerFS).
   */
  private async loadImage(name: string, image: string, hooks: MachineJobHooks): Promise<{ reused: boolean, dropped: number }> {
    // lock: a plain `{ phase: "lock" }` each second while another copy holds the image
    const on_progress = (p: unknown) => { const u = createPhase(p); if (u && u.phase !== 'start' && u.phase !== 'mount') hooks.on_progress(u) }
    const answer: any = await this.lfs.machine.load_image(name, image, { detail: true, ...cliHooks(hooks), on_progress })
    const dropped = typeof answer?.dropped_count === 'number' ? answer.dropped_count : Array.isArray(answer?.dropped) ? answer.dropped.length : 0
    return { reused: answer?.reused === true, dropped }
  }

  /**
   * `machine start <m> --progress`: a stopped machine and its worker, waited
   * for (phases bundle, image, boot, worker); a running one answers
   * `{ unchanged: true }` at once. A lost reply leaves it `broken`,
   * `unresolved`, which the next view's live read settles. A job passes its
   * hooks (progress, the spawn, the wait and its stop).
   */
  async start(name: string, hooks: Partial<MachineJobHooks> = {}) {
    if (!name) throw refuse(null, 'InvalidInput', 'name the machine to start')
    const report = hooks.on_progress ?? (() => {})
    await this.engineFirst(name, report)
    try { return await this.lfs.machine.start(name, { ...cliHooks(hooks), on_progress: report, detail: true }) } finally { this.platformsChanged(); this.metrics.relist(); this.forgetProbe(name) }
  }

  /**
   * A placement's start as a machine job, waited for: every view shows it with
   * its Stop, as a start from the Machines page. A start of the machine already
   * running is waited for instead. Its refusal, or `Stopped`, is thrown.
   */
  private async startJob(name: string): Promise<unknown> {
    const running = this.jobs.running(name)
    const job = running?.kind === 'start' ? running : this.jobs.admit('start', name, {}, (hooks) => this.start(name, hooks), { signalStop: await this.signalStop('start') })
    const ended = await this.jobs.done(job.id)
    if (ended.outcome !== 'succeeded') throw jobError(ended)
    return ended.result
  }

  /**
   * A start or stop of `name` ended: its last live probe no longer says what
   * runs (a start replaces a worker of another build, so a kept `outdated`
   * probe would show "LayerFS out of date" over the record the start wrote:
   * LayerFS's start leaves the record's `observed_at` as it was, so the probe
   * does not read older). The view shows the record until the sampler's next
   * probe (asked at once by the relist's state change); a probe asked before
   * this moment that answers later is not kept either.
   */
  private forgetProbe(name: string): void {
    this.lastProbe.delete(name)
    this.wrote.set(name, Date.now())
    this.changed()
  }

  /** When this host last started or stopped each machine: a live probe asked before that is not kept ({@link forgetProbe}). */
  private readonly wrote = new Map<string, number>()

  /**
   * A placement's start (a Sandbox create with `start: true`, the "Start and
   * create" press on a stopped machine): `machine start` only a machine that is
   * *stopped*. A ready one is used as it is (`{ unchanged: true }`). Any other
   * (a broken or busy one) is refused `Unavailable` with LayerFS's own reason
   * (and fix, only when LayerFS gives one): starting it would replace its worker and
   * close every Sandbox on it (other sessions' and the lab's), so a person does
   * that from the Machines page. Never `--force`. A machine whose worker is of
   * another build (#92) is refused naming both builds and the person's Start
   * with this build: one whose record a live probe of this build marked
   * `broken` `outdated` here ({@link outdatedRefusal}); one whose record still
   * reads `ready` (no probe of this build since) by the Sandbox call after it,
   * whose LayerFS refusal the create rewords (projects.ts). Nothing here runs a
   * start for it.
   * The read and the start are two calls (LayerFS has no "start only if
   * stopped"): a machine another CLI starts between them, with another build,
   * is replaced by this start, closing the Sandboxes just made on it; a start
   * by a CLI of this build answers `unchanged`.
   */
  async startStopped(name: string) {
    if (!name) throw refuse(null, 'InvalidInput', 'name the machine to start')
    const m: any = await this.lfs.machine.get(name, { detail: true })
    const state = text(m?.state) ?? 'ready'
    if (state === 'stopped' && !m?.op) return this.startJob(name)
    if (state === 'ready' && !m?.op) return { unchanged: true }
    if (!m?.op && recordOfOtherBuild(m)) throw await outdatedRefusal(this.lfs, name, m, sealedHash(this.host.bundle?.() ?? null))
    const reason = text(m?.reason) ?? text(m?.message)
    // only LayerFS's own fix, never one made up here: a start that closes Sandboxes is a person's press
    const fix = text(m?.fix)
    throw Object.assign(
      refuse(409, 'Unavailable', `Machine ${name} is ${m?.op ? `busy (${text(m.op?.kind) ?? text(m.op) ?? 'an operation runs'})` : state}${reason ? `: ${reason}` : ''}. Starting it replaces its worker and closes every Sandbox on it, so it is not started from here: start it on the Machines page.`),
      fix ? { fix } : {},
    )
  }

  /**
   * A fix `machine stop <m> && machine start <m>`, when LayerFS gives one:
   * one attempt each. Refused before anything runs while Sandboxes are on the
   * machine: the stop closes them (one root: a stop is never refused for
   * Sandboxes), and a fix never closes Sandboxes on its own; a person stops or
   * starts the machine on the Machines page, behind a confirm naming them. A
   * worker of another build, one that does not answer or one that failed has
   * no runnable fix (LayerFS review F5): the person's Start with this build
   * ({@link start}) replaces it and closes the Sandboxes on it.
   */
  async restart(name: string, hooks: Partial<MachineJobHooks> = {}) {
    if (!name) throw refuse(null, 'InvalidInput', 'name the machine to restart')
    const m = machineOf(await this.lfs.machine.get(name, { detail: true }))
    if (m.sandboxes.length) throw refuse(409, 'InUse', `${m.sandboxes.length} Sandbox${m.sandboxes.length === 1 ? ' is' : 'es are'} on ${name} and its stop closes them, so this fix does not run; stop or start it on the Machines page`)
    await this.stop(name, {}, hooks)
    // between the two calls a Stop keeps the start from starting (the machine stays stopped)
    hooks.idle?.()
    return this.start(name, hooks)
  }

  /** The Docker Engine launch in flight, shared by concurrent starts. */
  private engine: Promise<unknown> | null = null
  /** What the Engine launch reaches outside (fakes in tests). */
  engineDeps: () => EngineDeps = realEngineDeps

  /**
   * A docker machine on macOS whose platform is not ready only because the
   * Docker Engine does not answer at its socket: launch the Engine and wait
   * for it (docker-engine.ts), then read the platforms anew. Any other machine,
   * OS or missing need goes straight to machine.start, which refuses as before.
   */
  private async engineFirst(name: string, report: (progress: any) => void): Promise<void> {
    const socket = await this.engineSocketOf(name)
    if (!socket) return
    this.engine ??= startEngine(socket, this.engineDeps(), report).finally(() => {
      this.engine = null
      // the platform row said the socket did not answer: probe it again now, and the page reads anew
      this.platformsChanged()
      this.changed()
    })
    await this.engine
  }

  /** The socket whose Engine must be started before `name` can start, or null; a read that fails is null (machine.start answers as before). */
  private async engineSocketOf(name: string): Promise<string | null> {
    try {
      const known = Array.isArray(this.lastView?.machines) ? this.lastView.machines.find((m: any) => m.name === name) : undefined
      const platform = known?.platform ?? text((await this.lfs.machine.get(name, { detail: true }))?.platform)
      if (platform !== 'docker') return null
      const view = await this.platforms()
      if (computer(view.host).os !== 'macos') return null
      return engineSocket(view.platforms.find((p) => p.platform === 'docker'))
    } catch { return null }
  }

  /** Normal stop preserves InUse refusals; explicit force ends running work (phases check, stop). */
  async stop(name: string, { force = false } = {}, hooks: Partial<MachineJobHooks> = {}) {
    if (!name) throw refuse(null, 'InvalidInput', 'name the machine to stop')
    if (force && !(await cliFeatures(this.host)).forceStop) throw refuse(501, 'Unsupported', 'The pinned LayerFS CLI has no forced stop (machine.stop takes no force option). Stop the machine normally, or pin a CLI that has it.')
    const result = await this.lfs.machine.stop(name, { ...(force ? { force: true } : {}), ...cliHooks(hooks), on_progress: hooks.on_progress ?? (() => {}), detail: true }).finally(() => { this.platformsChanged(); this.forgetProbe(name) })
    this.metrics.relist()
    await this.host.machinesStopped?.([name])
    return result
  }

  /** The options `platform` declares for machine.create (`home get --with platforms`), or null when unknown. */
  async declared(platform: string): Promise<string[] | null> {
    const row = (await this.platforms().catch(() => null))?.platforms.find((p) => p.platform === platform)
    return row ? row.options.map((o) => o.option) : null
  }

  /** A VM to create, checked: { name, platform, cpus?, memory?, disk?, image? (its Sandbox image), os_image? }. */
  async createPlan(body: any): Promise<{ name: string, platform: string, given: Record<string, unknown> }> {
    const { name, platform, ...rest } = body ?? {}
    if (!name || !platform) throw refuse(null, 'InvalidInput', 'a machine needs a name and a platform')
    if (OFF.has(platform)) throw refuse(null, 'Unsupported', `${platform} machines are turned off`)
    // the options this platform declares (its platforms row); one it does not take is refused here, not sent
    const declared = (await this.declared(platform)) ?? ['cpus', 'memory', 'disk', 'image']
    const given = pick(rest, Object.keys(rest))
    const extra = Object.keys(given).filter((k) => !declared.includes(k))
    if (extra.length) throw refuse(null, 'InvalidInput', `${platform} takes no ${extra.join(', ')} (its options: ${declared.join(', ') || 'none'})`)
    return { name, platform, given }
  }

  /** `machine create <name> <platform> --progress` (phases bundle, boot, worker) of a checked plan ({@link createPlan}). */
  async create(plan: { name: string, platform: string, given: Record<string, unknown> }, hooks: Partial<MachineJobHooks> = {}) {
    try { return await this.lfs.machine.create(plan.name, plan.platform, { ...plan.given, ...cliHooks(hooks), on_progress: hooks.on_progress ?? (() => {}), detail: true }) } finally { this.platformsChanged(); this.metrics.relist() }
  }

  /**
   * Removes a VM; LayerFS refuses InUse while it holds Stores or running
   * Sandboxes. A built-in is LayerFS's to refuse: it removes one only as the
   * fix of a record with no vm_name (`layerfs machine remove docker`: its
   * record goes and the built-in comes back fresh), so the page only sends it
   * as that fix.
   */
  /**
   * What a machine's guided Remove takes first, in order (router.ts wires
   * them): a Sandbox on it (a forced remove, as the Sandbox page's), a Store
   * on it (with every project in it). Unset, a remove that names any refuses.
   */
  removeHeld: { sandbox: (name: string) => Promise<unknown>, store: (name: string) => Promise<unknown> } | null = null

  /**
   * The guided Remove as one job: the Sandboxes and Stores the page named
   * (phase `held`, one at a time, `{ done, total }` counting them), then
   * `machine remove`. A Stop before the machine's own remove starts ends it
   * between two of them (the one running finishes; the machine stays); the
   * machine's `check` and `delete` are as a plain remove's.
   */
  /**
   * A remove job's held names, each on `name`: a Store whose record puts it
   * there (or that the machine's record lists), a Sandbox whose record does.
   * Anything else is refused before the job runs: a machine remove closes or
   * deletes only what that machine holds (DELETE /api/stores keeps its typed confirm).
   */
  private async checkHeld(name: string, held: { sandboxes: string[], stores: string[] }): Promise<void> {
    const none = Promise.resolve([] as any[])
    const [machines, stores, sandboxes] = await Promise.all([
      held.stores.length ? this.lfs.machine.list({ detail: true }).then((a: any) => list(a?.items)) : none,
      held.stores.length ? this.lfs.store.list({ detail: true }).then((a: any) => list(a?.items)) : none,
      held.sandboxes.length ? pages((p) => this.lfs.sandbox.list({ machine: name, ...p, detail: true })) : none,
    ])
    const listed = new Set<string>(list(machines.find((m: any) => String(m?.machine) === name)?.stores).map(String))
    const onIt = new Set<string>(stores.map(storeOf).filter((s: any) => s?.machine === name).map((s: any) => s.name))
    const there = new Set<string>(sandboxes.map((r: any) => sandboxOf(r)).filter((b) => b.machine === name).map((b) => b.name))
    const strangers = [
      ...held.stores.filter((s) => !onIt.has(s) && !listed.has(s)).map((s) => `Store ${s}`),
      ...held.sandboxes.filter((b) => !there.has(b)).map((b) => `Sandbox ${b}`),
    ]
    if (strangers.length) throw refuse(400, 'InvalidInput', `${strangers.join(', ')} ${strangers.length === 1 ? 'is' : 'are'} not on ${name}: a machine remove closes or deletes only what that machine holds`)
  }

  async removeWithHeld(name: string, held: { sandboxes: string[], stores: string[] }, hooks: Partial<MachineJobHooks> = {}) {
    const items = [...held.sandboxes.map((n) => ['sandbox', n] as const), ...held.stores.map((n) => ['store', n] as const)]
    if (items.length && !this.removeHeld) throw refuse(501, 'Unsupported', 'this host cannot remove what a machine holds')
    for (let i = 0; i < items.length; i++) {
      // a Stop between two of them: nothing more is removed and the machine stays
      if (hooks.wait_signal?.aborted) throw Object.assign(new Error(`Stopped after ${i} of ${items.length}: ${name} stays`), { code: 'Stopped', transport: 'refusal', detail: { phase: 'held', committed: false, where: name, removed: items.slice(0, i).map(([k, n]) => `${k} ${n}`) } })
      const [kind, item] = items[i]!
      hooks.on_progress?.({ phase: 'held', done: i, total: items.length, item: `${kind} ${item}` })
      await (kind === 'sandbox' ? this.removeHeld!.sandbox(item) : this.removeHeld!.store(item))
    }
    return this.remove(name, hooks)
  }

  async remove(name: string, hooks: Partial<MachineJobHooks> = {}) {
    const lfs = this.lfs
    try { return await lfs.machine.remove(name, { ...cliHooks(hooks), on_progress: hooks.on_progress ?? (() => {}), detail: true }) } finally { this.platformsChanged(); this.metrics.relist() }
  }

  /**
   * A built-in's settings ({ image, docker, wsl }); a VM's `cpus`/`memory` are refused `Unsupported` by LayerFS 2.0 (no resizing; there is no `disk`).
   * With a `call` id the page can Stop it while it waits its turn (host-calls.ts, §3C); once it runs it ends on its own.
   */
  async update(name: string, body: any) {
    const changes = pick(body ?? {}, ['cpus', 'memory', 'image', 'docker', 'wsl'])
    if (body?.disk != null) throw refuse(400, 'InvalidInput', 'A machine\'s disk cannot be changed (LayerFS 2.0 resizes nothing).')
    // `docker: ""` clears docker's recorded socket (automatic until its next start records one)
    if (body?.docker === '') changes.docker = ''
    const call = callIdOf(body)
    try { return await this.calls.run(call, 'machine-update', name, 'queued', (run) => run.call((hooks) => this.lfs.machine.update(name, { ...changes, detail: true, ...hooks }))) } finally { this.platformsChanged() }
  }

  /** A machine write or an Engine start: the platforms (docker's socket, a VM tool) are probed again on the next read. */
  platformsChanged(): void { this.platformAnswer = null }

  /** Puts a sqlite Store on `machine`: a job in the host's table (its progress shows on Storage). */
  /** @param made - the Store was just made by a New Store dialog (the job's words say so). */
  async moveStore(store: string, machine: string, made = false) {
    if (!store || !machine) throw refuse(null, 'InvalidInput', 'name the Store and the machine')
    if (!this.place) throw refuse(null, 'Unsupported', 'this host has no Storage job table to push or pull with')
    return this.place(store, machine, made)
  }
}

/** A remove job's `input.sandboxes` and `input.stores` (names), checked. */
function heldOf(input: Record<string, unknown>): { sandboxes: string[], stores: string[] } {
  const names = (v: unknown, what: string): string[] => {
    if (v === undefined || v === null) return []
    if (!Array.isArray(v) || !v.every((n) => typeof n === 'string' && n && !n.includes('\0'))) throw refuse(400, 'InvalidInput', `${what} is a list of names`)
    return [...new Set(v as string[])]
  }
  return { sandboxes: names(input.sandboxes, 'sandboxes'), stores: names(input.stores, 'stores') }
}

/** A job's CLI hooks (its spawn, its wait and the signal that stops it while it waits), the ones it has. */
function cliHooks(hooks: Partial<MachineJobHooks>): Partial<Pick<MachineJobHooks, 'on_spawn' | 'on_wait' | 'wait_signal'>> {
  return {
    ...(hooks.on_spawn ? { on_spawn: hooks.on_spawn } : {}),
    ...(hooks.on_wait ? { on_wait: hooks.on_wait } : {}),
    ...(hooks.wait_signal ? { wait_signal: hooks.wait_signal } : {}),
  }
}

/**
 * The preselected ready row (D7): the usable row used last (`lastUsed`,
 * Stage 1), else the machine's own default when it is a usable row, else the
 * only row when usable, else the first usable row; none without rows.
 */
export function defaultOf(rows: readonly Pick<ReadyImage, 'id' | 'usable' | 'lastUsed'>[], pinned: string | null): string | null {
  const usable = rows.filter((r) => r.usable)
  const used = usable.filter((r) => r.lastUsed && Number.isFinite(Date.parse(r.lastUsed))).sort((a, b) => Date.parse(b.lastUsed!) - Date.parse(a.lastUsed!))
  if (used.length) return used[0].id
  if (pinned && usable.some((r) => r.id === pinned)) return pinned
  if (rows.length === 1 && rows[0].usable) return rows[0].id
  return usable[0]?.id ?? null
}
