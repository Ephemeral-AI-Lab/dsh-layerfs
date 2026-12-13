/**
 * Machine jobs (docs/specs/progress-and-stop.md §3A): machine create, start,
 * stop and remove, and an image copy to a machine (`load-image`), run by the
 * host in the background, modelled on Init jobs (projects.ts). The job belongs
 * to the host, not to the page or dialog that started it: closing a dialog never
 * stops or loses it, and every view of the machine shows the same job.
 *
 * `POST /api/machine-jobs { kind, name, input }` answers `202 { job }` at once;
 * every change is a `machine-job { job }` event (a new phase at once, bytes and
 * heartbeats at most every {@link MACHINE_EVERY_MS}). `GET /api/machine-jobs`
 * lists them newest first (running, then the ended ones this host kept),
 * `GET /api/machine-jobs/:id` one, `DELETE /api/machine-jobs/:id` dismisses an
 * ended one. Retry is the client sending the same `{ kind, name, input }` again.
 *
 * Stop (`POST /api/machine-jobs/:id/stop`), exactly as an Init's: an ended job
 * is `409 Conflict`; one past its point of no return ({@link MACHINE_NO_STOP})
 * `409 Busy` with the reason; a job still waiting its turn has its wait aborted,
 * so no process starts; a running one gets ONE SIGTERM to its CLI's process
 * group, never a second (a second signal makes LayerFS exit 3, outcome unknown);
 * a CLI spawned after the Stop was asked gets it from `on_spawn`. A running
 * call is signalled only when the pinned CLI declares it stoppable
 * (`signalStop`, util.ts CliFeatures): otherwise its Stop is `409 Busy` once
 * its process runs (LayerFS 75615173's CLI dies from a SIGTERM on these calls). LayerFS's
 * clean stop (exit 130, `Stopped`, `committed: false`) ends the job `stopped`
 * with no error; `Unknown` or a lost reply `unknown`; any other refusal `failed`.
 */
import { randomBytes } from 'node:crypto'
import type { JobHooks, JobWait } from './jobs.ts'
import { killGroup } from './project-exports.ts'
import { fixOf, refuse } from './util.ts'

export type MachineJobKind = 'create' | 'start' | 'stop' | 'remove' | 'load-image'
export const MACHINE_JOB_KINDS: readonly MachineJobKind[] = ['create', 'start', 'stop', 'remove', 'load-image']

/** One machine job: the admission answer, a list row and the event payload. */
export interface MachineJob {
  /** `m-<base36 time>-<4 random>`. */
  id: string
  kind: MachineJobKind
  /** The machine. */
  name: string
  /** What runs; sent again as it is, it is Retry (create: platform and sizes; start: restart; stop: force; load-image: image). */
  input: Record<string, unknown>
  started: number
  ended: number | null
  /** `queued`, then LayerFS's phases (and the host's own `engine`, a Docker Engine launch before a start), then `done`, `stopped`, `failed` or `unknown`. */
  step: string
  /** When each phase began, in order (a step's elapsed time; the bar's weights). */
  phases: { phase: string, at: number }[]
  /** The last progress LayerFS reported in this phase: bytes in `send`, its phase count elsewhere. */
  progress: { phase: string, done: number | null, total: number | null } | null
  /** Set while its call waits its turn: behind the host's running machine calls (`lane`), or behind another call on its Store. */
  waiting: JobWait | null
  /** A Stop was asked: SIGTERM went (or goes, once the CLI is spawned) to its CLI. */
  stopping?: boolean
  /** Its CLI process runs now (spawned, not yet ended). */
  spawned: boolean
  /** The pinned CLI stops this call on a SIGTERM while it runs (else only a job waiting its turn can stop). */
  signalStop: boolean
  /** Counts the job's updates: a page keeps the copy with the higher one. */
  rev: number
  outcome: 'succeeded' | 'stopped' | 'failed' | 'unknown' | null
  error: { code: string, message: string, detail?: unknown, fix?: string, transport?: string } | null
  /** LayerFS's answer once it succeeded (a start's `message` and `closed`, a copy's `reused` and `dropped`). */
  result: unknown
}

/**
 * The phases where a job can no longer stop (LayerFS 2.0 `Stopped`:
 * `machine.create`/`machine.start` before `boot`, `machine.stop` before `stop`,
 * `machine.remove` before `delete`, `machine.load_image` in `send` and before
 * `unpack`). A restart is a start whose stop runs first: its `stop` phase is
 * past the point too.
 */
export const MACHINE_NO_STOP: Record<MachineJobKind, readonly string[]> = {
  create: ['boot', 'worker'],
  start: ['stop', 'boot', 'worker'],
  stop: ['stop'],
  remove: ['delete'],
  'load-image': ['unpack'],
}

/** Why a Stop is refused in `step`, or null when it can stop there. */
export function machineStopBlocked(kind: MachineJobKind, step: string): string | null {
  if (!MACHINE_NO_STOP[kind].includes(step)) return null
  if (step === 'boot') return 'The VM is booting. LayerFS can\'t stop a boot; when it ends you can stop or remove the machine.'
  if (step === 'worker') return 'Almost done: the worker is starting.'
  return 'Past the point where it can stop.'
}

/** How a job's refusal ended it: LayerFS's own reply decides, never the phase it was in. */
export function machineJobOutcome(error: any): 'stopped' | 'failed' | 'unknown' {
  if (error?.code === 'Stopped' && error?.detail?.committed !== true && (!error?.transport || error.transport === 'refusal')) return 'stopped'
  if (error?.code === 'Unknown' || (error?.transport && error.transport !== 'refusal')) return 'unknown'
  return 'failed'
}

/** Bytes and heartbeats of a running job: at most one event per job this often (a new phase goes at once). */
export const MACHINE_EVERY_MS = 500
/** Ended jobs this host keeps listed (the oldest leave first). */
export const MACHINE_KEEP = 50

/** What a job's body gets: the CLI hooks and its progress sink (LayerFS's `{ phase, done, total }`, or the Engine launch's `{ stage, state }`). */
export type MachineJobHooks = JobHooks & {
  on_progress: (progress: unknown) => void
  /** One CLI call of the job ended and the next has not started (a restart's stop, then its start): a Stop now keeps the next one from starting. */
  idle: () => void
}

const ENDED = new Set(['done', 'stopped', 'failed', 'unknown'])
const newId = () => `m-${Date.now().toString(36)}-${randomBytes(2).toString('hex')}`
const copyOf = (j: MachineJob): MachineJob => ({ ...j, input: { ...j.input }, phases: [...j.phases], ...(j.progress ? { progress: { ...j.progress } } : {}), ...(j.error ? { error: { ...j.error } } : {}) })
const count = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null)

/** The phase a progress report names: LayerFS's `phase`, or `engine` for the host's Docker Engine launch. */
function phaseOf(p: any): string | null {
  if (p && typeof p === 'object' && typeof p.phase === 'string' && p.phase) return p.phase
  if (p && typeof p === 'object' && p.stage === 'docker-engine') return 'engine'
  return null
}

interface Run { pid: number | null, signalled: boolean, last: number, timer: NodeJS.Timeout | null, wait: AbortController, done: Promise<MachineJob> }

export class MachineJobs {
  readonly jobs = new Map<string, MachineJob>()
  private readonly runs = new Map<string, Run>()

  /**
   * @param emit - publishes a host event (`machine-job`).
   * @param kill - signals a CLI's process group (tests pass a recorder).
   * @param settled - after a job ends, whatever its outcome (the machines view reads anew).
   */
  constructor(
    private readonly emit: (type: string, data: unknown) => void,
    public kill: (pid: number, signal: NodeJS.Signals) => void = killGroup,
    public settled: (job: MachineJob) => void = () => {},
  ) {}

  /** The running job of `name`, if any (a copy: only one for the same image). */
  running(name: string, kind?: MachineJobKind, image?: string): MachineJob | undefined {
    for (const j of this.jobs.values()) {
      if (j.ended || j.name !== name) continue
      if (kind === 'load-image' ? j.kind === 'load-image' && j.input.image === image : j.kind !== 'load-image') return copyOf(j)
    }
    return undefined
  }

  /**
   * Admits a job and starts `run` in the background; answers the `queued`
   * entry. One create, start, stop or remove of a machine at a time (another is
   * refused `Busy`, naming the running one); copies run beside them.
   */
  admit(kind: MachineJobKind, name: string, input: Record<string, unknown>, run: (hooks: MachineJobHooks) => Promise<unknown>, { signalStop = false }: { signalStop?: boolean } = {}): MachineJob {
    if (kind !== 'load-image') {
      const busy = this.running(name)
      if (busy) throw Object.assign(refuse(409, 'Busy', `Machine ${name} is busy: a ${busy.kind} of it is running.`), { detail: { job: busy.id, kind: busy.kind } })
    }
    const now = Date.now()
    const job: MachineJob = { id: newId(), kind, name, input: { ...input }, started: now, ended: null, step: 'queued', phases: [], progress: null, waiting: null, spawned: false, signalStop, rev: 0, outcome: null, error: null, result: null }
    this.jobs.set(job.id, job)
    this.trim()
    const state: Run = { pid: null, signalled: false, last: 0, timer: null, wait: new AbortController(), done: Promise.resolve(job) }
    this.runs.set(job.id, state)
    const hooks: MachineJobHooks = {
      on_progress: (p) => this.progress(job, p),
      on_spawn: (pid) => {
        state.pid = pid
        job.spawned = true
        job.waiting = null
        this.send(job)
        if (job.stopping) this.signal(job)
      },
      // waiting its turn (the machines lane runs 4 at once; one CLI per Store): the views say so, and a Stop takes it out of the queue
      on_wait: (why) => { job.waiting = why; this.send(job) },
      wait_signal: state.wait.signal,
      // between a restart's stop and its start: no process runs, and a Stop now drops the start from its queue
      // a Stop already asked (its SIGTERM may have reached the stop call, which finished anyway): the start never starts
      idle: () => {
        if (job.ended) return
        state.pid = null
        if (job.stopping || state.signalled) { state.wait.abort(); return }
        job.spawned = false; job.step = 'queued'; this.send(job)
      },
    }
    state.done = Promise.resolve()
      .then(() => run(hooks))
      .then(
        (result) => Object.assign(job, { step: 'done', outcome: 'succeeded', result: result ?? null }),
        (error: any) => {
          const outcome = machineJobOutcome(error)
          const detail = error?.detail && typeof error.detail === 'object' ? { detail: error.detail } : {}
          Object.assign(job, {
            step: outcome === 'failed' ? 'failed' : outcome, outcome,
            error: outcome === 'stopped' ? null : { code: typeof error?.code === 'string' ? error.code : 'Unknown', message: error?.message ?? String(error), ...detail, ...fixOf(error), ...(error?.transport ? { transport: error.transport } : {}) },
          })
        },
      )
      .then(() => {
        job.ended = Date.now()
        job.waiting = null
        job.spawned = false
        if (state.timer) clearTimeout(state.timer)
        this.runs.delete(job.id)
        this.send(job)
        try { this.settled(copyOf(job)) } catch { /* a listener's failure never changes the job */ }
        return copyOf(job)
      })
    this.send(job)
    return copyOf(job)
  }

  /** The job's end: resolves with its ended copy (never rejects). */
  done(id: string): Promise<MachineJob> {
    const run = this.runs.get(id)
    if (run) return run.done
    const job = this.jobs.get(id)
    if (!job) return Promise.reject(refuse(404, 'NotFound', `no machine job ${id}`))
    return Promise.resolve(copyOf(job))
  }

  /** Every job this host kept, newest first: `{ jobs }`. */
  list(): { jobs: MachineJob[] } {
    return { jobs: [...this.jobs.values()].reverse().map(copyOf) }
  }

  get(id: string): MachineJob {
    const job = this.jobs.get(id)
    if (!job) throw refuse(404, 'NotFound', 'The machine task is no longer available. Refresh Machines to check its result.')
    return copyOf(job)
  }

  /** Dismisses an ended job; a running one is refused (closing a view stops nothing). */
  dismiss(id: string): { jobs: MachineJob[] } {
    const job = this.jobs.get(id)
    if (!job) throw refuse(404, 'NotFound', `no machine job ${id}`)
    if (!job.ended) throw refuse(409, 'Busy', `The ${job.kind} of ${job.name} is still running`)
    this.jobs.delete(id)
    return this.list()
  }

  /**
   * Stop: before the CLI starts, its wait is aborted (no process starts; it ends
   * stopped); once it runs, one SIGTERM to its process group. Refused once ended
   * and past the point of no return.
   */
  stop(id: string): MachineJob {
    const job = this.jobs.get(id)
    if (!job) throw refuse(404, 'NotFound', 'The machine task is no longer available. Refresh Machines to check its result.')
    if (job.ended) throw refuse(409, 'Conflict', `The ${job.kind} of ${job.name} has already ended`)
    const blocked = machineStopBlocked(job.kind, job.step)
    if (blocked) throw Object.assign(refuse(409, 'Busy', blocked), { detail: { phase: job.step } })
    const run = this.runs.get(job.id)
    // its CLI runs and this LayerFS build does not stop it on a signal: a SIGTERM would end it at once, outcome unknown
    if (run?.pid && !job.signalStop) throw Object.assign(refuse(409, 'Busy', 'This LayerFS build can\'t stop it once it runs; it ends on its own.'), { detail: { phase: job.step, running: true } })
    const first = !job.stopping
    job.stopping = true
    if (run && !run.pid) run.wait.abort()
    this.signal(job)
    if (first) this.send(job)
    return copyOf(job)
  }

  /** Ended jobs past {@link MACHINE_KEEP} leave, the oldest first. */
  private trim(): void {
    const ended = [...this.jobs.values()].filter((j) => j.ended)
    for (const j of ended.slice(0, Math.max(0, ended.length - MACHINE_KEEP))) this.jobs.delete(j.id)
  }

  private progress(job: MachineJob, p: any): void {
    if (job.ended) return
    const phase = phaseOf(p)
    if (!phase) return
    const moved = phase !== job.phases.at(-1)?.phase
    if (moved) job.phases.push({ phase, at: Date.now() })
    job.step = phase
    if (job.waiting) job.waiting = null
    job.progress = phase === 'engine' ? null : { phase, done: count(p?.done), total: count(p?.total) }
    const run = this.runs.get(job.id)
    if (moved || !run) { this.send(job); return }
    // bytes and heartbeats within a phase: at most one event per MACHINE_EVERY_MS, the last one kept
    if (run.timer) return
    const wait = MACHINE_EVERY_MS - (Date.now() - run.last)
    if (wait <= 0) { this.send(job); return }
    run.timer = setTimeout(() => { run.timer = null; if (!job.ended) this.send(job) }, wait)
  }

  private signal(job: MachineJob): void {
    const run = this.runs.get(job.id)
    if (!run?.pid || run.signalled || job.ended || !job.signalStop) return
    try {
      this.kill(run.pid, 'SIGTERM')
      run.signalled = true
    } catch (error: any) {
      // gone already: never signalled again
      if (error?.code === 'ESRCH') run.signalled = true
    }
  }

  private send(job: MachineJob): void {
    const run = this.runs.get(job.id)
    if (run) {
      run.last = Date.now()
      if (run.timer) { clearTimeout(run.timer); run.timer = null }
    }
    job.rev++
    this.emit('machine-job', { type: 'machine-job', job: copyOf(job) })
  }
}

/** A job's end as the error its waiter throws (a placement's start): its own refusal, or `Stopped` when it was stopped. */
export function jobError(job: MachineJob): Error & { code: string } {
  if (job.outcome === 'stopped') return Object.assign(new Error(`The ${job.kind} of ${job.name} was stopped`), { code: 'Stopped', transport: 'refusal', detail: { phase: job.phases.at(-1)?.phase ?? null, committed: false, where: job.name } })
  const e = job.error ?? { code: 'Unknown', message: `The ${job.kind} of ${job.name} ended without an answer` }
  return Object.assign(new Error(e.message), { code: e.code, ...(e.detail !== undefined ? { detail: e.detail } : {}), ...(e.fix ? { fix: e.fix } : {}), ...(e.transport ? { transport: e.transport } : {}) })
}

export const machineJobEnded = (j: Pick<MachineJob, 'step'>): boolean => ENDED.has(j.step)
