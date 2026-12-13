/**
 * Machine jobs the host runs (`/api/machine-jobs`, host routes/machine-jobs.ts):
 * machine create, start, stop and remove, and image copies (`load-image`),
 * shared by every view that shows one (the Add machine dialog, the machine's row
 * and page, the Images card, the nav chip). One store per api: the list is read
 * once, then each `machine-job { job }` event moves its job in place. An ended
 * job shows for {@link ENDED_SHOW_MS}; a stopped, failed or unknown one stays
 * until dismissed (dismissals are kept in localStorage).
 */
import { useEffect, useState, useSyncExternalStore } from 'react'
import { HostError, type LayerfsApi } from '../api.ts'

export type MachineJobKind = 'create' | 'start' | 'stop' | 'remove' | 'load-image'

/** One machine job (the host's MachineJob). */
export interface MachineJob {
  id: string
  kind: MachineJobKind
  /** The machine. */
  name: string
  /** What runs; sent again as it is, it is Retry. */
  input: Record<string, unknown>
  started: number
  ended: number | null
  /** `queued`, LayerFS's phases (and `engine`, the host launching the Docker Engine), then `done`, `stopped`, `failed` or `unknown`. */
  step: string
  phases: { phase: string, at: number }[]
  /** Bytes in `send`; LayerFS's phase count elsewhere. */
  progress: { phase: string, done: number | null, total: number | null } | null
  waiting?: { lane: string, running: number } | { store: string } | null
  /** Its CLI process runs now. */
  spawned?: boolean
  /** The pinned CLI stops this call on a signal while it runs; else only while it waits its turn. */
  signalStop?: boolean
  stopping?: boolean
  rev?: number
  outcome: 'succeeded' | 'stopped' | 'failed' | 'unknown' | null
  error: { code: string, message: string, detail?: unknown, fix?: string, transport?: string } | null
  result?: unknown
}

/** Phases where a Stop is refused (the host's MACHINE_NO_STOP). */
export const MACHINE_NO_STOP: Record<MachineJobKind, readonly string[]> = {
  create: ['boot', 'worker'],
  start: ['stop', 'boot', 'worker'],
  stop: ['stop'],
  remove: ['delete'],
  'load-image': ['unpack'],
}

/** The steps each kind reports, in order (`image` only on docker, `lock` only while another copy holds the image). */
const STEPS: Record<MachineJobKind, readonly string[]> = {
  create: ['bundle', 'boot', 'worker'],
  start: ['bundle', 'image', 'boot', 'worker'],
  stop: ['check', 'stop'],
  remove: ['check', 'delete'],
  'load-image': ['inspect', 'lock', 'export', 'send', 'unpack'],
}
/** How many Sandboxes and Stores a remove takes before the machine (`input.sandboxes`, `input.stores`). */
export const heldCount = (j: Pick<MachineJob, 'input'>): number =>
  (Array.isArray(j.input.sandboxes) ? j.input.sandboxes.length : 0) + (Array.isArray(j.input.stores) ? j.input.stores.length : 0)

/** Steps listed only once the job reports them. */
const SEEN_ONLY = new Set(['lock', 'engine'])

/** How long a finished job stays shown. */
export const ENDED_SHOW_MS = 60_000

export const machineJobRunning = (j: Pick<MachineJob, 'ended'>): boolean => !j.ended

/**
 * The job's steps: what it reported so far, then what its kind still has to
 * come (a restart starts with a stop's; a docker start may launch the Engine first).
 */
export function machineJobSteps(j: Pick<MachineJob, 'kind' | 'step' | 'phases' | 'input'>): string[] {
  const base = j.kind === 'start' && j.input.restart === true ? ['check', 'stop', ...STEPS.start]
    : j.kind === 'remove' && heldCount(j) > 0 ? ['held', ...STEPS.remove] : [...STEPS[j.kind]]
  const seen = j.phases.map((p) => p.phase)
  const last = seen.at(-1)
  const from = last ? base.indexOf(last) : -1
  const rest = base.slice(from + 1).filter((s) => !SEEN_ONLY.has(s) && !seen.includes(s))
  return [...new Set([...seen, ...rest])]
}

/**
 * The bar: `pct`, a whole percent when it can be told (bytes in `send`, or the
 * end), else null; `fill`, the share of the steps already done, under the sweep.
 */
export function machineJobPercent(j: MachineJob): { pct: number | null, fill: number } {
  if (j.ended) return { pct: 100, fill: 100 }
  if (j.step === 'queued' || j.waiting) return { pct: 0, fill: 0 }
  const p = j.progress
  // an image copy is its bytes: the bar is what was sent (inspect and export sweep empty, unpack sweeps full)
  if (j.kind === 'load-image') {
    if (j.step === 'send' && p?.total) { const pct = Math.floor(100 * Math.min(1, (p.done ?? 0) / p.total)); return { pct, fill: pct } }
    return { pct: null, fill: j.step === 'unpack' ? 100 : 0 }
  }
  const steps = machineJobSteps(j)
  const at = Math.max(0, steps.indexOf(j.step))
  const share = 100 / Math.max(1, steps.length)
  const fill = Math.floor(at * share)
  // bytes sent, or the Sandboxes and Stores a remove has taken so far, fill their step's share
  if ((j.step === 'send' || j.step === 'held') && p?.total) {
    const pct = Math.floor(fill + share * Math.min(1, (p.done ?? 0) / p.total))
    return { pct, fill: pct }
  }
  return { pct: null, fill }
}

/**
 * Why its Stop is greyed now: the locale key, or null while it can stop. Past
 * the point of no return; or its CLI runs and this LayerFS build stops the call
 * only while it waits its turn (`signalStop` false).
 */
export function machineStopBlocked(j: Pick<MachineJob, 'kind' | 'step' | 'ended' | 'spawned' | 'signalStop'>): 'jobStopBoot' | 'jobStopWorker' | 'jobStopPast' | 'jobStopRunning' | null {
  if (j.ended) return null
  if (MACHINE_NO_STOP[j.kind].includes(j.step)) return j.step === 'boot' ? 'jobStopBoot' : j.step === 'worker' ? 'jobStopWorker' : 'jobStopPast'
  return j.spawned && !j.signalStop ? 'jobStopRunning' : null
}

/** When the job's current step began. */
export const machineStepAt = (j: MachineJob): number => j.phases.findLast((p) => p.phase === j.step)?.at ?? j.started

/** A failed or unknown job's refusal as the error its waiter throws. */
export function machineJobError(j: MachineJob): HostError {
  const e = j.error ?? { code: 'Unknown', message: `The ${j.kind} of ${j.name} ended without an answer` }
  return new HostError(e.code, e.message, j.outcome === 'unknown' ? 500 : 409, e.detail ?? null, false, e.transport ?? (j.outcome === 'unknown' ? 'transport-unknown' : undefined), e.fix)
}

const DISMISSED_KEY = 'dsh-layerfs.machines.dismissed-jobs'
function readDismissed(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(DISMISSED_KEY) ?? '[]')
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch { return [] }
}

class Store {
  private jobs: ReadonlyMap<string, MachineJob> = new Map()
  private readonly dismissed = new Set<string>(readDismissed())
  private readonly listeners = new Set<() => void>()
  private readonly waiters = new Map<string, ((job: MachineJob) => void)[]>()
  private off: (() => void) | null = null

  constructor(private readonly api: LayerfsApi) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    this.follow()
    return () => {
      this.listeners.delete(listener)
      if (!this.listeners.size && !this.waiters.size && this.off) { this.off(); this.off = null }
    }
  }

  snapshot = (): ReadonlyMap<string, MachineJob> => this.jobs

  /** Follows the host's events (and reads the list once) while anything listens or waits. */
  private follow(): void {
    if (this.off) return
    // a page given no host (a preview, a test) has no jobs to follow
    if (typeof this.api?.onEvent !== 'function' || typeof this.api.call !== 'function') { this.off = () => {}; return }
    // the host's event payload is `data` ({ type, job })
    this.off = this.api.onEvent('machine-job', (e) => { const job = (e.data as { job?: MachineJob } | undefined)?.job; if (job && typeof job.id === 'string') this.put(job) })
    this.read()
  }

  read(): void {
    void Promise.resolve().then(() => this.api.call<{ jobs: MachineJob[] }>('GET', '/api/machine-jobs', undefined, { priority: 'background' })).then((answer) => {
      const next = new Map(this.jobs)
      for (const job of Array.isArray(answer?.jobs) ? answer.jobs : []) {
        const known = next.get(job.id)
        if (!known || (job.rev ?? 0) > (known.rev ?? 0)) next.set(job.id, job)
        if (job.ended) this.wake(job)
      }
      this.set(next)
    }, () => {})
  }

  /** A job the page just started or an event carried. */
  put(job: MachineJob): void {
    const known = this.jobs.get(job.id)
    // an older copy never replaces a newer one (an ended job stays ended; the POST's answer can follow its next event)
    if (known?.ended && !job.ended) return
    if (known?.rev != null && job.rev != null && job.rev < known.rev) return
    if (job.ended) this.wake(job)
    if (this.dismissed.has(job.id)) return
    const next = new Map(this.jobs)
    next.set(job.id, job)
    this.set(next)
  }

  /** Resolves with the job once it has ended. */
  ended(job: MachineJob): Promise<MachineJob> {
    const known = this.jobs.get(job.id)
    if (job.ended) return Promise.resolve(job)
    if (known?.ended) return Promise.resolve(known)
    this.follow()
    return new Promise((resolve) => this.waiters.set(job.id, [...(this.waiters.get(job.id) ?? []), resolve]))
  }

  private wake(job: MachineJob): void {
    const list = this.waiters.get(job.id)
    if (!list) return
    this.waiters.delete(job.id)
    for (const w of list) w(job)
  }

  dismiss(id: string): void {
    this.dismissed.add(id)
    try { localStorage.setItem(DISMISSED_KEY, JSON.stringify([...this.dismissed].slice(-100))) } catch { /* the dismissal is just not remembered */ }
    if (!this.jobs.has(id)) return
    const next = new Map(this.jobs)
    next.delete(id)
    this.set(next)
  }

  private set(next: ReadonlyMap<string, MachineJob>): void {
    this.jobs = next
    for (const l of this.listeners) l()
  }
}

const stores = new WeakMap<LayerfsApi, Store>()
/** The store of a page given no host (a preview, a test): always empty. */
const none = new Store(null as unknown as LayerfsApi)
const storeOf = (api: LayerfsApi): Store => {
  if (!api || typeof api !== 'object') return none
  let s = stores.get(api)
  if (!s) { s = new Store(api); stores.set(api, s) }
  return s
}

/** The machine jobs worth showing, newest first: running ones, then ended ones not dismissed (a finished one for a minute). */
export function useMachineJobs(api: LayerfsApi): MachineJob[] {
  const store = storeOf(api)
  const jobs = useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot)
  const now = Date.now()
  // a finished one drops after ENDED_SHOW_MS: wake once then
  const soonest = [...jobs.values()].filter((j) => j.ended && j.outcome === 'succeeded').map((j) => j.ended! + ENDED_SHOW_MS - now).filter((ms) => ms > 0).sort((a, b) => a - b)[0]
  const [, wake] = useState(0)
  useEffect(() => {
    if (soonest === undefined) return
    const id = setTimeout(() => wake((n) => n + 1), soonest + 50)
    return () => clearTimeout(id)
  }, [soonest])
  return [...jobs.values()]
    .filter((j) => !j.ended || j.outcome !== 'succeeded' || Date.now() - j.ended < ENDED_SHOW_MS)
    .sort((a, b) => Number(!!a.ended) - Number(!!b.ended) || b.started - a.started)
}

/** The newest shown job of machine `name` (its create, start, stop or remove; with `copies`, image copies too). */
export function machineJobOf(jobs: readonly MachineJob[], name: string, copies = false): MachineJob | undefined {
  return jobs.find((j) => j.name === name && (copies || j.kind !== 'load-image'))
}

/** The newest shown job of machine `name` that is not an image copy (its create, start, stop or remove). */
export function useMachineJobOf(api: LayerfsApi, name: string): MachineJob | undefined {
  return machineJobOf(useMachineJobs(api), name)
}

/** Records a job the page just started (its POST answer), so it shows before its first event. */
export const takeMachineJob = (api: LayerfsApi, job: MachineJob): void => storeOf(api).put(job)
export const dismissMachineJob = (api: LayerfsApi, job: MachineJob): void => {
  storeOf(api).dismiss(job.id)
  // the host keeps ended jobs for every page: drop it there too (best effort)
  if (job.ended) void api.call('DELETE', `/api/machine-jobs/${encodeURIComponent(job.id)}`).catch(() => {})
}
/** Asks the host to stop a job (refused past its point of no return). */
export const stopMachineJob = (api: LayerfsApi, id: string): Promise<MachineJob> =>
  api.call<MachineJob>('POST', `/api/machine-jobs/${encodeURIComponent(id)}/stop`).then((job) => { if (job?.id) storeOf(api).put(job); return job })

/** Admits a job (`202 { job }`) and shows it at once; null from a host that answered no job. */
export async function startMachineJob(api: LayerfsApi, kind: MachineJobKind, name: string, input: Record<string, unknown> = {}): Promise<MachineJob | null> {
  const answer = await api.call<{ job?: MachineJob } | null>('POST', '/api/machine-jobs', { kind, name, input })
  const job = answer && typeof answer === 'object' && answer.job && typeof answer.job.id === 'string' ? answer.job : null
  if (job) storeOf(api).put(job)
  return job
}

/**
 * Admits a job and waits for its end: answers the ended job when it succeeded
 * or was stopped, throws its refusal when it failed or its outcome is unknown.
 * The job goes on if the caller leaves; every view shows it meanwhile.
 */
export async function runMachineJob(api: LayerfsApi, kind: MachineJobKind, name: string, input: Record<string, unknown> = {}): Promise<MachineJob | null> {
  const job = await startMachineJob(api, kind, name, input)
  if (!job) return null
  const ended = await storeOf(api).ended(job)
  if (ended.outcome === 'failed' || ended.outcome === 'unknown') throw machineJobError(ended)
  return ended
}
