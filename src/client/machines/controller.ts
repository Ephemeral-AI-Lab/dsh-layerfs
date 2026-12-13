/**
 * The Machines page's owner: the machines view (`GET /api/machines`), polled
 * while the page is shown, and the pinned LayerFS runtime. Machine create,
 * start, stop and remove run as host jobs (machine-jobs.ts), shown by every
 * view from the job store. The page reads these through the slot inject `hooks` (bound by the DSH
 * renderer as `useMachines`, `useRuntime`) and acts through
 * the face's callbacks. One controller per registration; nothing here is a
 * module-level singleton.
 *
 * Power is manual: nothing here starts or stops a machine on its own, and no
 * read starts one. A Start, Stop, Create or Remove re-reads the view after
 * success and after refusal (a refusal can follow a real side effect).
 */
import { HostError, enc, q, type HostEvent, type HostPriority, type LayerfsApi } from '../api.ts'
import { afterFirstPaint } from '../ui/first-paint.ts'
import { changeTouches, LAYERFS_CHANGED } from '../changes.ts'
import {
  staleView,
  type Creation, type MachineSandboxSpaceView, type MachinesView, type NewMachine, type PruneAnswer, type ProjectSummary, type RuntimeStatus, type SandboxActivity, type SandboxImagesView, type SandboxInfo,
} from './model.ts'
import { MetricsPoller, type MetricsSnapshot, type MetricsView } from './metrics.ts'
import { runSandboxRemove, startSandboxRemove } from './sandbox-removes.ts'
import { runMachineJob, startMachineJob, type MachineJob, type MachineJobKind } from './machine-jobs.ts'

/** A snapshot source the DSH slot renderer binds to a `use<Name>` hook. */
export interface Source<T> {
  getSnapshot(): T
  subscribe(listener: () => void): () => void
}

class Cell<T> implements Source<T> {
  private readonly listeners = new Set<() => void>()
  constructor(private value: T) {}
  getSnapshot = (): T => this.value
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
  set(next: T): void {
    if (Object.is(next, this.value)) return
    this.value = next
    for (const l of [...this.listeners]) l()
  }
}

/** A read's state: the last observation stays while a refresh runs or fails. */
export interface ReadState<T> {
  readonly status: 'idle' | 'loading' | 'ready' | 'error'
  readonly data: T | null
  readonly error: unknown
  readonly observedAt: number | null
}

const idle = <T>(): ReadState<T> => ({ status: 'idle', data: null, error: null, observedAt: null })

/** A machine action, as the page asks it. */
/**
 * `background`: answer once the host admitted the job (a dialog closes then; the
 * machine's row, page and the nav chip show the rest). A remove's `sandboxes` and
 * `stores` go first, in the same job.
 */
export type MachineAction =
  | { kind: 'create', input: NewMachine }
  | { kind: 'remove', name: string, sandboxes?: string[], stores?: string[], background?: boolean }
  | { kind: 'start', name: string, platform: string, background?: boolean }
  /** A broken machine's fix `machine stop <m> && machine start <m>` (a worker that does not answer; no Sandbox on it). */
  | { kind: 'restart', name: string, platform: string, background?: boolean }
  | { kind: 'stop', name: string, force?: boolean, background?: boolean }
  /** `call`: a host call id (ui/host-call.ts), so a Stop drops the save while it waits its turn. */
  | { kind: 'update', name: string, changes: { image?: string, docker?: string, wsl?: string, call?: string } }

/**
 * Machine and Sandbox metrics (metrics.ts `MetricsPoller`, layerfs-project#182):
 * a page watches the machines it shows; one `GET /api/metrics` per 15 s
 * covers them all, from the host's memory, only while the page is on screen.
 */
export interface MetricsFace extends Source<MetricsSnapshot> {
  watch: (name: string) => () => void
}

/** What the page receives through its slot `inject`. */
export interface MachinesFace {
  hooks: {
    machines: Source<ReadState<MachinesView>>
    runtime: Source<ReadState<RuntimeStatus>>
    connected: Source<boolean>
    /** Background Sandbox creates by job id: running, and failed ones until dismissed (host-kept, D10). */
    creations: Source<Readonly<Record<string, Creation>>>
  }
  /** Machine and Sandbox metrics from the host's sampler, for the machines a page watches. */
  metrics: MetricsFace
  /** The page is shown: read now and poll every 15 s while the window is visible. Returns the release. */
  activate: () => () => void
  reload: () => void
  /** Probe the platforms again now (Check again after an install or a start), then show the answer. */
  recheck: () => Promise<void>
  reloadRuntime: () => void
  /** Runs an action; a create, start, stop or remove answers its ended job (succeeded or stopped) and throws its refusal. */
  act: (action: MachineAction) => Promise<MachineJob | null | void>
  inspectMachine: (name: string) => Promise<{ state?: string, observedAt?: number }>
  /** What a Sandbox on this machine can start from (GET /api/machines/<name>/sandbox-images). */
  sandboxImages: (machine: string) => Promise<SandboxImagesView>
  /** Removes cached images from a machine (POST /api/machines/<name>/prune-images, Stage 1); `call`: a host call id (ui/host-call.ts), so a Stop keeps the next image from going. */
  pruneImages: (machine: string, ids: string[], call?: string) => Promise<PruneAnswer>
  projects: () => Promise<ProjectSummary[]>
  readSandbox: (name: string) => Promise<SandboxInfo>
  /** Per-Sandbox disk bytes and overlays on `machine` (reuses the machine space cache; stopped machines answer `unread`). */
  sandboxSpace: (machine: string, fresh?: boolean) => Promise<MachineSandboxSpaceView>
  /** On-demand running commands and uncommitted file counts for the Sandboxes currently on screen. */
  sandboxActivity: (names: readonly string[], options?: { rid?: string }) => Promise<SandboxActivity[]>
  /** Drop a pending inspect/activity read on the host by its request id (`rid`). */
  cancelInspect: (rid: string) => void
  /** Starts a background create (`background: true`); resolves on admission with its job, or null from a host that created it at once. */
  createSandbox: (project: string | null, input: NewSandbox) => Promise<Creation | null>
  /** Sends a failed create's input again (a new job). */
  retryCreation: (creation: Creation) => Promise<Creation | null>
  /** Dismisses a failed or stopped create (DELETE /api/sandbox-creates/<id>). */
  dismissCreation: (id: string) => Promise<void>
  /** Stops a running create (POST /api/sandbox-creates/<id>/stop): refused past its point of no return. */
  stopCreation: (id: string) => Promise<Creation>
  /** A stopped create's Remove: removes the Sandbox record LayerFS left (`last_op` stopped) as a remove job, and dismisses the create. */
  removeCreation: (creation: Creation) => Promise<void>
  /** Deletes a Sandbox through its remove job and waits for its end: the Workspaces a forced delete ended; throws `Stopped` when it was stopped (the Sandbox stays). */
  closeSandbox: (name: string, force: boolean) => Promise<string[]>
  /** Settings → Runtime: the CLI (or its build folder) to use; the daemon and bundle are the ones beside it. */
  saveRuntime: (pin: { cli: string | null, cacheHome?: string | null }) => Promise<RuntimeStatus>
  /** Open another dsh-layerfs page (Storage) by its panel id. */
  openPanel: (id: string) => void
}

/**
 * What New Sandbox sends: `image` is the picked row's id; `workspaces` is K (each daemon's
 * Workspaces); `mount` mounts a side Branch of the create's project once it runs (records
 * layout 4: create, then mount); `start` starts a stopped machine first (D5).
 */
export interface NewSandbox { name: string, machine: string, image?: string, workspaces?: number, mount?: string, start?: boolean }

const POLL_MS = 15_000
/** How long a press waits for the fresh machines read after its action (the read goes on). */
const FRESH_WAIT_MS = 2000
/** How long progress events settle before the machines view is read again (the data-loading rule). */
const SETTLE_MS = 500

const ended = (c: Creation): boolean => c.phase === 'done' || c.phase === 'failed' || c.phase === 'stopped'

export class MachinesController {
  readonly machines = new Cell<ReadState<MachinesView>>(idle())
  readonly runtime = new Cell<ReadState<RuntimeStatus>>(idle())
  readonly connected: Cell<boolean>
  readonly creations = new Cell<Readonly<Record<string, Creation>>>({})
  /** Finished creates, by id, with when they finished: dropped once a machines read that began after it lands. */
  private readonly finished = new Map<string, number>()
  private settleTimer: ReturnType<typeof setTimeout> | undefined
  private active = 0
  /** The visit's token: one machines read serves the visit; a panel focus that begins a new visit reads again. */
  private visit = 0
  /** The visit whose view a read has started for (`-1`: none yet). */
  private readVisit = -1
  private timer: ReturnType<typeof setInterval> | undefined
  private reading: Promise<void> | null = null
  private again = false
  private readonly off: (() => void)[] = []
  /** A first-screen activation's deferred reads are dropped if the page went away first. */
  private paintEpoch = 0
  /** The sampler's metrics for the machines a page watches; polls only while the window is visible and a reading page is the one shown. */
  readonly metrics: MetricsPoller

  /**
   * @param api - the dsh-layerfs host API.
   * @param shown - whether the Machines panel is the page shown now (polls run only then).
   */
  constructor(private readonly api: LayerfsApi, private readonly shown: () => boolean = () => true) {
    this.connected = new Cell(api.connected())
    const onScreen = () => (typeof document === 'undefined' || document.visibilityState === 'visible') && this.shown()
    this.metrics = new MetricsPoller((query) => this.api.call<MetricsView>('GET', `/api/metrics${query}`, undefined, { priority: 'background' }), onScreen)
    if (typeof document !== 'undefined') {
      const seen = () => { if (onScreen()) this.metrics.wake() }
      document.addEventListener('visibilitychange', seen)
      this.off.push(() => document.removeEventListener('visibilitychange', seen))
    }
    this.off.push(api.onEvent('connection', (e) => {
      const up = !!e.data?.connected
      this.connected.set(up)
      if (up && this.active) { this.reload(); this.reloadRuntime(); this.readCreations() }
    }))
    this.off.push(api.onEvent('sandbox-progress', (e) => this.creationEvent(e)))
    this.off.push(api.onEvent('runtime-changed', () => { this.reloadRuntime(); if (this.active) this.reload() }))
    // a live probe found a machine's state changed: a shown page reads the view again
    this.off.push(api.onEvent('machine-progress', (e) => { if (e.data?.kind === 'probe' && this.active) this.reload() }))
    // a machine job that ended (from any page or tab), or a create or remove that moved on (its record now shows or goes): one read after it settles
    const steps = new Map<string, string>()
    this.off.push(api.onEvent('machine-job', (e) => {
      const job = e.data?.job
      if (!job || typeof job.id !== 'string') return
      // heartbeats and bytes repeat the step: only a new one reads
      const moved = steps.get(job.id) !== job.step
      steps.set(job.id, job.step)
      if (job.ended) steps.delete(job.id)
      if (this.active && moved && (job.ended || ((job.kind === 'create' || job.kind === 'remove') && job.step !== 'queued'))) this.settleRead()
    }))
    // a machine, Sandbox or Workspace changed through any LayerFS client: a shown page reads the view again
    this.off.push(api.onEvent(LAYERFS_CHANGED, (e) => { if (this.active && changeTouches(e, ['machine', 'sandbox', 'workspace', 'store'])) this.reload() }))
  }

  /** The face handed to the page; callbacks are stable for the controller's life. */
  face(): MachinesFace {
    const api = this.api
    return {
      hooks: { machines: this.machines, runtime: this.runtime, connected: this.connected, creations: this.creations },
      metrics: { getSnapshot: this.metrics.getSnapshot, subscribe: this.metrics.subscribe, watch: (name) => this.metrics.watch(name) },
      activate: () => this.activate(),
      reload: () => this.reload(),
      recheck: () => this.readFresh(),
      reloadRuntime: () => this.reloadRuntime(),
      act: (action) => this.act(action),
      inspectMachine: (name) => api.call('GET', `/api/machines/${enc(name)}/inspect`),
      sandboxImages: (machine) => api.call('GET', `/api/machines/${enc(machine)}/sandbox-images`),
      pruneImages: async (machine, ids, call) => {
        try { return await api.call<PruneAnswer>('POST', `/api/machines/${enc(machine)}/prune-images`, { images: ids, ...(call ? { call } : {}) }) } finally { this.reload() }
      },
      projects: () => api.call('GET', '/api/projects'),
      readSandbox: (name) => api.call('GET', `/api/sandboxes/${enc(name)}`),
      sandboxSpace: (machine, fresh = false) => api.call<MachineSandboxSpaceView>('GET', `/api/machines/${enc(machine)}/sandbox-space${fresh ? '?fresh=1' : ''}`),
      sandboxActivity: (names, options) => {
        const list = [...new Set(names.map((n) => n.trim()).filter(Boolean))]
        if (!list.length) return Promise.resolve([])
        return api.call<SandboxActivity[]>('GET', `/api/sandbox-activity${q({ names: list.join(','), rid: options?.rid })}`)
      },
      cancelInspect: (rid) => { if (rid) void api.op('inspect.cancel', { rid }).catch(() => {}) },
      createSandbox: (project, input) => this.create(project, input),
      retryCreation: async (creation) => {
        const { project, ...input } = creation.input
        const next = await this.create(project ?? null, input)
        this.drop(creation.id)
        return next
      },
      dismissCreation: async (id) => {
        try { await api.call('DELETE', `/api/sandbox-creates/${enc(id)}`) } catch (error) {
          // already gone on the host (expired, or created again): nothing left to dismiss
          if ((error as { status?: number }).status !== 404) throw error
        }
        this.drop(id)
      },
      stopCreation: async (id) => {
        const creation = await api.call<Creation>('POST', `/api/sandbox-creates/${enc(id)}/stop`)
        if (creation && typeof creation.id === 'string') this.put(creation)
        return creation
      },
      removeCreation: async (creation) => {
        await startSandboxRemove(api, creation.input.name, false)
        try { await api.call('DELETE', `/api/sandbox-creates/${enc(creation.id)}`) } catch { /* already gone on the host */ }
        this.drop(creation.id)
      },
      closeSandbox: async (name, force) => {
        try {
          const ended = await runSandboxRemove(api, name, force)
          if (ended?.outcome === 'stopped') throw new HostError('Stopped', `Deleting ${name} was stopped: the Sandbox stays as it was.`, 409, { phase: ended.phases.at(-1)?.phase ?? null, committed: false }, false, 'refusal')
          const unmounted = (ended?.result as { unmounted?: unknown } | null | undefined)?.unmounted
          return Array.isArray(unmounted) ? unmounted.filter((w): w is string => typeof w === 'string') : []
        } finally { this.reload() }
      },
      saveRuntime: async (pin) => {
        const status = await api.op<RuntimeStatus>('runtime.save', pin)
        this.runtime.set({ status: 'ready', data: status, error: null, observedAt: Date.now() })
        this.reload()
        return status
      },
      openPanel: (id) => api.openPanel(id),
    }
  }

  private activate(): () => void {
    this.active++
    if (this.active === 1) {
      this.visit++
      this.reload()
      // The pinned runtime and the background-creates list decorate the first
      // screen; the machines view itself draws it. A later page (after paint)
      // finds `afterFirstPaint` settled and reads at once.
      const epoch = ++this.paintEpoch
      void afterFirstPaint().then(() => {
        if (this.active === 0 || this.paintEpoch !== epoch) return
        this.reloadRuntime('background')
        this.readCreations()
      })
      this.timer = setInterval(() => {
        if ((typeof document === 'undefined' || document.visibilityState === 'visible') && this.shown()) this.reload()
      }, POLL_MS)
    }
    let released = false
    return () => {
      if (released) return
      released = true
      this.active--
      if (this.active === 0 && this.timer) { clearInterval(this.timer); this.timer = undefined }
    }
  }

  /**
   * The panel came back into view while a page was already showing it: read
   * again. A fresh mount reads through {@link activate}, so a focus that
   * arrives before or just after that mount adds no second read.
   */
  refocus(): void {
    if (this.active > 0 && this.readVisit !== this.visit) this.reload()
  }

  /** The panel left: the next focus is a return, not this visit's mount. */
  hide(): void {
    this.readVisit = -1
  }

  /** One read at a time; a reload asked during a read runs once after it. */
  reload(): void {
    // A reload during a read still belongs to this visit: the queued read is
    // that visit's answer, so a focus arriving after it does not add a third.
    this.readVisit = this.visit
    if (this.reading) { this.again = true; return }
    const current = this.machines.getSnapshot()
    if (current.status === 'idle') this.machines.set({ ...current, status: 'loading' })
    const began = Date.now()
    this.reading = (async () => {
      try {
        // One answer per visit: the sidebar and the board read the same view,
        // and a recheck/focus inside the share's short age joins that answer.
        const data = await this.api.call<MachinesView>('GET', '/api/machines', undefined, { share: true })
        this.machines.set({ status: 'ready', data, error: null, observedAt: Date.now() })
        this.forgetFinished(began)
      } catch (error) {
        const prev = this.machines.getSnapshot()
        // a record that cannot be read shows as such, never as the Running it was (UI pass 3 F9)
        this.machines.set({ status: prev.data ? 'ready' : 'error', data: staleView(prev.data, error), error, observedAt: prev.observedAt })
      } finally {
        this.reading = null
        if (this.again) { this.again = false; this.reload() }
      }
    })()
  }

  reloadRuntime(priority: HostPriority = 'interactive'): void {
    const prev = this.runtime.getSnapshot()
    if (prev.status === 'idle') this.runtime.set({ ...prev, status: 'loading' })
    this.api.op<RuntimeStatus>('runtime.status', undefined, { priority }).then(
      (data) => this.runtime.set({ status: 'ready', data, error: null, observedAt: Date.now() }),
      (error) => { const p = this.runtime.getSnapshot(); this.runtime.set({ status: p.data ? 'ready' : 'error', data: p.data, error, observedAt: p.observedAt }) },
    )
  }

  private async act(action: MachineAction): Promise<MachineJob | null | void> {
    const api = this.api
    // a job admitted and left to the host's views, or waited for to its end
    const job = (kind: MachineJobKind, name: string, input: Record<string, unknown>, background = false) =>
      (background ? startMachineJob(api, kind, name, input) : runMachineJob(api, kind, name, input))
    try {
      switch (action.kind) {
        case 'create': {
          const { name, ...input } = action.input
          return await runMachineJob(api, 'create', name, input)
        }
        case 'start':
        case 'restart': {
          const started = await job('start', action.name, action.kind === 'restart' ? { restart: true } : {}, action.background)
          // a started machine's facts changed: read its stats now (F14)
          if (started?.outcome === 'succeeded') this.metrics.refresh()
          return started
        }
        case 'stop':
          return await job('stop', action.name, action.force ? { force: true } : {}, action.background)
        case 'remove': {
          const held = { ...(action.sandboxes?.length ? { sandboxes: action.sandboxes } : {}), ...(action.stores?.length ? { stores: action.stores } : {}) }
          return await job('remove', action.name, held, action.background)
        }
        case 'update':
          await api.call('POST', `/api/machines/${enc(action.name)}/update`, action.changes)
          return
      }
    } finally {
      // the button keeps its Stopping…/Starting… until the machine list says what happened:
      // a plain reload let it fall back to the old state for a beat ("Running Stop" after a
      // stop; verification pass 2026-12-11). A machine that does not answer can hold that read
      // for its whole probe budget: the press waits two seconds at most, the read lands when it lands
      // an action left to the host's views (`background`) waits for none of it
      const fresh = this.readFresh()
      if (!('background' in action && action.background)) await Promise.race([fresh, new Promise((resolve) => setTimeout(resolve, FRESH_WAIT_MS))])
    }
  }

  /** Reads the machines without the shared cache and publishes the answer; a failed read keeps the last view, marked stale. */
  private async readFresh(): Promise<void> {
    try {
      const data = await this.api.call<MachinesView>('GET', '/api/machines?fresh=1', undefined, { fresh: true })
      this.machines.set({ status: 'ready', data, error: null, observedAt: Date.now() })
    } catch (error) {
      const prev = this.machines.getSnapshot()
      this.machines.set({ status: prev.data ? 'ready' : 'error', data: staleView(prev.data, error), error, observedAt: prev.observedAt })
    }
  }


  // ---------- background Sandbox creates ----------

  /**
   * POST the create in the background; the job's row shows at once, before its first event.
   * Records layout 4: a Sandbox is bound to no project (`POST /api/sandboxes`); with a project
   * (Continue in a new Sandbox) its route places it on the project's machine and mounts `mount`.
   */
  private async create(project: string | null, input: NewSandbox): Promise<Creation | null> {
    try {
      const path = project ? `/api/projects/${enc(project)}/sandboxes` : '/api/sandboxes'
      const answer = await this.api.call<{ creation?: Creation } | null>('POST', path, { ...input, background: true })
      const creation = answer && typeof answer === 'object' && answer.creation && typeof answer.creation.id === 'string' ? answer.creation : null
      // the job's first events can arrive before this answer: the admission (`queued`) never moves a row back
      if (creation && !this.creations.getSnapshot()[creation.id] && !this.finished.has(creation.id)) this.put(creation)
      return creation
    } finally { this.reload() }
  }

  /** GET /api/sandbox-creates: the host's running and failed creates replace what this page knew. */
  private readCreations(): void {
    this.api.call<{ creations: Creation[] }>('GET', '/api/sandbox-creates', undefined, { priority: 'background' }).then((answer) => {
      const next: Record<string, Creation> = {}
      for (const c of answer.creations) if (c && typeof c.id === 'string' && c.phase !== 'done') next[c.id] = c
      this.creations.set(next)
    }, () => { /* a failed read: rows come from admissions and events */ })
  }

  /** A `sandbox-progress { creation }` event: the job's row moves in place; an end reads the machines again. */
  private creationEvent(event: HostEvent): void {
    const creation = (event.data as { creation?: Creation } | undefined)?.creation
    if (!creation || typeof creation.id !== 'string') return
    const known = this.creations.getSnapshot()[creation.id]
    // an event older than what is shown (the admission answer can overtake it) changes nothing
    if (known && known.updatedAt > creation.updatedAt) return
    this.put(creation)
    if (ended(creation)) this.settle(creation)
  }

  /** Shows a job; as on the host, a new job for the same name replaces that name's failed ones. */
  private put(creation: Creation): void {
    const next: Record<string, Creation> = {}
    for (const [id, c] of Object.entries(this.creations.getSnapshot())) {
      if (id !== creation.id && (c.phase === 'failed' || c.phase === 'stopped') && c.input.name === creation.input.name) continue
      next[id] = c
    }
    next[creation.id] = creation
    this.creations.set(next)
  }

  private drop(id: string): void {
    const all = this.creations.getSnapshot()
    if (!all[id]) return
    const { [id]: _gone, ...rest } = all
    this.creations.set(rest)
  }

  /** One machines read 500 ms after the last ended create; a done row leaves once that read shows its Sandbox. */
  private settle(creation: Creation): void {
    if (creation.phase === 'done') this.finished.set(creation.id, Date.now())
    this.settleRead()
  }

  /** One machines read {@link SETTLE_MS} after the last of a burst of ends. */
  private settleRead(): void {
    if (this.settleTimer) return
    this.settleTimer = setTimeout(() => { this.settleTimer = undefined; this.reload() }, SETTLE_MS)
  }

  private forgetFinished(began: number): void {
    for (const [id, at] of this.finished) {
      if (at > began) continue
      this.finished.delete(id)
      this.drop(id)
    }
  }

  dispose(): void {
    for (const off of this.off) off()
    this.metrics.dispose()
    if (this.timer) clearInterval(this.timer)
    if (this.settleTimer) clearTimeout(this.settleTimer)
  }
}
