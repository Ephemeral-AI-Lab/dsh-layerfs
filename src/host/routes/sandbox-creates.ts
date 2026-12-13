/**
 * Sandbox creations the host runs in the background (docs/specs/sandbox-images.md
 * §4.1, D10): `POST /api/sandboxes { …, background: true }` (or a project's
 * `POST /api/projects/:key/sandboxes`, which also mounts its Branch)
 * answers `202 { creation }` at once and the create runs here, in memory.
 * Every phase change is a `sandbox-progress { creation }` event at once; byte
 * updates within a phase (and steps within the image copy once its bytes are
 * known) are coalesced per job to one event every 500 ms. Within the copy the
 * last known bytes carry over ({@link bytesAfter}).
 *
 * `GET /api/sandbox-creates` lists the running jobs and the failed ones
 * (for 10 minutes, or until the same name is created again);
 * a done job leaves the list. `DELETE /api/sandbox-creates/:id` dismisses a
 * failed job. Retry is the client re-sending `input` (a new job). Closing the
 * dialog cancels nothing: the job belongs to the host.
 *
 * Stop (`POST /api/sandbox-creates/:id/stop`, docs/specs/progress-and-stop.md
 * §3A), as an Init's: refused `409 Conflict` once ended and `409 Busy` with the
 * reason outside {@link CREATE_STOP_WINDOWS} (`start`, `mount`); a create still
 * waiting its turn has its wait aborted (no process starts); a running CLI gets
 * ONE SIGTERM to its process group, never a second; a CLI spawned after the Stop
 * was asked gets it from `on_spawn`. In `machine` (the host waits for the
 * machine's start job, which has its own Stop) the start goes on and the create
 * never runs. LayerFS's clean stop ends the job in phase `stopped` with no
 * error, listed like a failed one until dismissed: Retry re-sends `input`
 * (LayerFS takes over the record it left, `last_op` stopped), Remove removes that
 * record. `Unknown` or a lost reply ends `failed` with outcome `unknown`.
 *
 * Sandbox removes run here too, as jobs ({@link SandboxRemoves}):
 * `POST /api/sandbox-removes { name, force }` answers `202 { removal }`, each
 * change is a `sandbox-remove { removal }` event, `GET /api/sandbox-removes`
 * lists them (`{ removals }`, newest first), `POST /api/sandbox-removes/:id/stop`
 * stops one within {@link REMOVE_STOP_WINDOWS} and `DELETE /api/sandbox-removes/:id`
 * dismisses an ended one.
 */
import { randomBytes } from 'node:crypto'
import { CREATE_STOP_WINDOWS, REMOVE_STOP_WINDOWS, createStopBlocked, removeStopBlocked } from '../../shared/sandbox-jobs.ts'
import type { JobHooks, JobWait } from './jobs.ts'
import { machineJobOutcome } from './machine-jobs.ts'
import { killGroup } from './project-exports.ts'
import { fixOf, refuse } from './util.ts'

export { CREATE_STOP_WINDOWS, REMOVE_STOP_WINDOWS }

export type CreationPhase = 'queued' | 'machine' | 'inspect' | 'lock' | 'export' | 'send' | 'unpack' | 'start' | 'mount' | 'done' | 'failed' | 'stopped'

/** One creation job: the admission answer, a list row and the event payload. */
export interface Creation {
  /** `c-<base36 time>-<4 random>`. */
  id: string
  /** `project` and `mount`: the Branch mounted once it runs (records layout 4 binds no Sandbox to a project). */
  input: { project?: string, name: string, machine: string, image?: string, workspaces?: number, mount?: string, start?: boolean }
  phase: CreationPhase
  /** Bytes, only while a phase reports them. */
  done?: number
  total?: number
  /** Set while its CLI waits its turn: behind the host's running machine calls (`lane`), or behind another call on its Store. */
  waiting?: JobWait | null
  /** A Stop was asked: SIGTERM went (or goes, once the CLI is spawned) to its CLI; in `machine`, the create never runs. */
  stopping?: boolean
  /** Its `sandbox.create` CLI was spawned: a stopped create may have left a record (`last_op` stopped) to Remove. */
  spawned?: boolean
  /** The pinned CLI stops `sandbox.create` on a SIGTERM while it runs (util.ts CliFeatures `signalStop`); else only while it waits its turn. */
  signalStop?: boolean
  /** How it ended: phase `failed` is a refusal (`failed`) or a lost answer (`unknown`); phase `stopped` LayerFS's clean stop. */
  outcome?: 'succeeded' | 'stopped' | 'failed' | 'unknown'
  /** Phase `failed`: the refusal. */
  error?: { code: string, message: string, detail?: unknown, fix?: string, transport?: string }
  startedAt: number
  updatedAt: number
}

/** What a job's body reports: a phase, with bytes while the phase has them. */
export type Report = (update: { phase: CreationPhase, done?: number, total?: number }) => void

/** Why a create's Stop is refused in `phase`, or null while it can stop ({@link CREATE_STOP_WINDOWS}). */
export function createStopReason(phase: string): string | null {
  const why = createStopBlocked(phase)
  if (why === 'start') return 'The Sandbox is starting. LayerFS can\'t stop that; once it is made you can remove it.'
  if (why === 'mount') return 'Past the point where it can stop: the Branch is being mounted.'
  return why ? 'Past the point where it can stop.' : null
}

/** LayerFS's clean stop, as the host says it for a create stopped before its CLI ran (in `queued` or `machine`). */
export const stoppedBefore = (phase: string | null): Error => Object.assign(new Error('Stopped before the Sandbox was created'), { code: 'Stopped', transport: 'refusal', detail: { phase, committed: false } })

/** The image copy's phases: bytes reported in one carry over to the next while the copy goes on. */
const COPY = new Set<CreationPhase>(['inspect', 'lock', 'export', 'send'])

/**
 * A job's bytes after an update (§4.1): what the update reports; within the
 * copy (inspect, export, send), a report without bytes keeps the last known
 * ones and `done` never goes back for the same `total`, so the row never
 * flickers back to a bare "Copying image" nor its bar backwards. Any other
 * phase (unpack, start) has only its own bytes.
 */
export function bytesAfter(job: Pick<Creation, 'phase' | 'done' | 'total'>, u: { phase: CreationPhase, done?: number, total?: number }): { done?: number, total?: number } {
  const carry = COPY.has(u.phase) && COPY.has(job.phase)
  const total = typeof u.total === 'number' ? u.total : carry ? job.total : undefined
  let done = typeof u.done === 'number' ? u.done : carry ? job.done : undefined
  if (carry && done !== undefined && job.done !== undefined && total === job.total && done < job.done) done = job.done
  return { ...(done !== undefined ? { done } : {}), ...(total !== undefined ? { total } : {}) }
}

/** Phases a job ends in; `failed` and `stopped` stay listed until dismissed (or {@link FAILED_KEEP_MS}). */
const ENDED = new Set<CreationPhase>(['done', 'failed', 'stopped'])
const KEPT = new Set<CreationPhase>(['failed', 'stopped'])

/** How long a failed job stays listed. */
export const FAILED_KEEP_MS = 10 * 60_000
/** Byte updates within a phase: at most one event per job this often. */
export const BYTES_EVERY_MS = 500

const newId = () => `c-${Date.now().toString(36)}-${randomBytes(2).toString('hex')}`
const copyOf = (j: Creation): Creation => ({ ...j, input: { ...j.input } })
/** A refusal as a job keeps it. */
const errorOf = (error: any) => {
  const detail = error?.detail && typeof error.detail === 'object' ? error.detail : undefined
  // a refusal's transport goes without saying; a lost answer's is kept (outcome unknown)
  return { code: typeof error?.code === 'string' ? error.code : 'Unknown', message: error?.message ?? String(error), ...(detail ? { detail } : {}), ...fixOf(error), ...(error?.transport && error.transport !== 'refusal' ? { transport: String(error.transport) } : {}) }
}

/** Why a running job's Stop is refused when the pinned CLI does not stop its call on a signal (LayerFS 75615173's CLI dies from it). */
const RUNNING = 'This LayerFS build can\'t stop it once it runs; it ends on its own.'

/** A running job's CLI: its pid once spawned, whether its one SIGTERM went, and the wait a Stop aborts. */
interface Run { pid: number | null, signalled: boolean, wait: AbortController }

/** Signals a running job's CLI once: ONE SIGTERM to its process group, never a second. */
function signalOnce(run: Run | undefined, kill: (pid: number, signal: NodeJS.Signals) => void): void {
  if (!run?.pid || run.signalled) return
  try {
    kill(run.pid, 'SIGTERM')
    run.signalled = true
  } catch (error: any) {
    // gone already: never signalled again
    if (error?.code === 'ESRCH') run.signalled = true
  }
}

export class SandboxCreates {
  private readonly jobs = new Map<string, Creation>()
  /** Per job: a byte update held back, and when the last event went out. */
  private readonly pending = new Map<string, { timer: NodeJS.Timeout | null, last: number }>()
  private readonly runs = new Map<string, Run>()

  /**
   * @param emit - publishes a host event (`sandbox-progress`).
   * @param settled - after a job ends, done, stopped or failed (the machines view reads anew).
   * @param kill - signals a CLI's process group (tests pass a recorder).
   */
  constructor(private readonly emit: (type: string, data: unknown) => void, public settled: () => void = () => {}, public kill: (pid: number, signal: NodeJS.Signals) => void = killGroup) {}

  /**
   * Admits a job and starts `run` in the background; answers the `queued`
   * entry. A failed or stopped job for the same name leaves the list (a
   * Sandbox name is unique in the home). `run` passes `hooks` to its CLI call.
   */
  admit(input: Creation['input'], run: (report: Report, hooks: JobHooks) => Promise<unknown>, { signalStop = false }: { signalStop?: boolean } = {}): Creation {
    this.forgetFailed(input.name)
    const now = Date.now()
    const job: Creation = { id: newId(), input: { ...input }, phase: 'queued', signalStop, startedAt: now, updatedAt: now }
    this.jobs.set(job.id, job)
    const state: Run = { pid: null, signalled: false, wait: new AbortController() }
    this.runs.set(job.id, state)
    this.send(job)
    const admitted = copyOf(job)
    const report: Report = (u) => this.update(job.id, u)
    const hooks: JobHooks = {
      on_spawn: (pid) => {
        state.pid = pid
        job.spawned = true
        job.waiting = null
        this.send(job)
        if (job.stopping && job.signalStop) signalOnce(state, this.kill)
      },
      // waiting its turn (the machines lane runs 4 at once; one CLI per Store): the row says so, and a Stop takes it out of the queue
      on_wait: (why) => { job.waiting = why; this.send(job) },
      wait_signal: state.wait.signal,
    }
    void (async () => {
      try {
        await Promise.resolve()
        await run(report, hooks)
        this.finish(job.id, 'done')
      } catch (error: any) {
        // LayerFS's own reply decides, never the phase it was in
        const outcome = machineJobOutcome(error)
        if (outcome === 'stopped') this.finish(job.id, 'stopped', undefined, 'stopped')
        else this.finish(job.id, 'failed', errorOf(error), outcome)
      }
    })()
    return admitted
  }

  /**
   * Stop: before the CLI starts, its wait is aborted (no process starts; in
   * `machine` the create never runs); once it runs, one SIGTERM to its process
   * group. Refused once ended and outside {@link CREATE_STOP_WINDOWS}.
   */
  stop(id: string): Creation {
    const job = this.jobs.get(id)
    if (!job) throw refuse(404, 'NotFound', 'The Sandbox creation is no longer listed. Read the Sandboxes again to see its result.')
    if (ENDED.has(job.phase)) throw refuse(409, 'Conflict', `Creating ${job.input.name} has already ended`)
    const blocked = createStopReason(job.phase)
    if (blocked) throw Object.assign(refuse(409, 'Busy', blocked), { detail: { phase: job.phase } })
    const run = this.runs.get(id)
    // its CLI runs and this LayerFS build does not stop it on a signal: a SIGTERM would end it at once, outcome unknown
    if (run?.pid && !job.signalStop) throw Object.assign(refuse(409, 'Busy', RUNNING), { detail: { phase: job.phase, running: true } })
    const first = !job.stopping
    job.stopping = true
    if (run && !run.pid) run.wait.abort()
    if (job.signalStop) signalOnce(run, this.kill)
    if (first) { job.updatedAt = Date.now(); this.send(job) }
    return copyOf(job)
  }

  /** Running jobs and failed or stopped ones younger than {@link FAILED_KEEP_MS}. */
  list(): { creations: Creation[] } {
    this.expire()
    return { creations: [...this.jobs.values()].map(copyOf) }
  }

  /** Dismisses a failed or stopped job; a running one is refused (closing cancels nothing). */
  dismiss(id: string): { creations: Creation[] } {
    const job = this.jobs.get(id)
    if (!job) throw refuse(404, 'NotFound', `no Sandbox creation ${id}`)
    if (!KEPT.has(job.phase)) throw refuse(409, 'Busy', `Sandbox ${job.input.name} is still being created`)
    this.jobs.delete(id)
    return this.list()
  }

  /** A create of `name` succeeded anywhere (also without `background`): its failed jobs go. */
  created(name: string): void { this.forgetFailed(name) }

  private forgetFailed(name: string): void {
    for (const [id, j] of this.jobs) if (KEPT.has(j.phase) && j.input.name === name) this.jobs.delete(id)
  }

  private expire(): void {
    const now = Date.now()
    for (const [id, j] of this.jobs) if (KEPT.has(j.phase) && now - j.updatedAt >= FAILED_KEEP_MS) this.jobs.delete(id)
  }

  /** A phase change goes out at once; bytes within the same phase at most every {@link BYTES_EVERY_MS}. */
  private update(id: string, u: { phase: CreationPhase, done?: number, total?: number }): void {
    const job = this.jobs.get(id)
    if (!job || ENDED.has(job.phase)) return
    const bytes = bytesAfter(job, u)
    // a step within the copy once bytes are known reads the same ("Copying image x of y"): coalesced like bytes
    const changed = u.phase !== job.phase && !(COPY.has(u.phase) && COPY.has(job.phase) && job.total !== undefined)
    job.phase = u.phase
    if (job.waiting) job.waiting = null
    if (bytes.done !== undefined) job.done = bytes.done; else delete job.done
    if (bytes.total !== undefined) job.total = bytes.total; else delete job.total
    job.updatedAt = Date.now()
    if (changed) { this.send(job); return }
    const p = this.pending.get(id) ?? { timer: null, last: 0 }
    this.pending.set(id, p)
    if (p.timer) return
    const wait = BYTES_EVERY_MS - (Date.now() - p.last)
    if (wait <= 0) { this.send(job); return }
    p.timer = setTimeout(() => { p.timer = null; const now = this.jobs.get(id); if (now && !ENDED.has(now.phase)) this.send(now) }, wait)
  }

  private finish(id: string, phase: 'done' | 'failed' | 'stopped', error?: Creation['error'], outcome: NonNullable<Creation['outcome']> = 'succeeded'): void {
    const job = this.jobs.get(id)
    this.runs.delete(id)
    if (!job) return
    job.phase = phase
    job.outcome = outcome
    delete job.done
    delete job.total
    if (job.waiting) job.waiting = null
    if (error) job.error = error
    job.updatedAt = Date.now()
    this.send(job)
    const p = this.pending.get(id)
    if (p?.timer) clearTimeout(p.timer)
    this.pending.delete(id)
    if (phase === 'done') {
      this.jobs.delete(id)
      this.forgetFailed(job.input.name)
    }
    try { this.settled() } catch {}
  }

  private send(job: Creation): void {
    const p = this.pending.get(job.id)
    if (p) {
      if (p.timer) { clearTimeout(p.timer); p.timer = null }
      p.last = Date.now()
    } else this.pending.set(job.id, { timer: null, last: Date.now() })
    this.emit('sandbox-progress', { type: 'sandbox-progress', creation: copyOf(job) })
  }
}

/** One Sandbox remove: the admission answer, a list row and the event payload. */
export interface SandboxRemoval {
  /** `r-<base36 time>-<4 random>`. */
  id: string
  /** The Sandbox. */
  name: string
  /** What runs; sent again as it is, it is Retry. */
  input: { name: string, force: boolean }
  started: number
  ended: number | null
  /** `queued`, then LayerFS's phases (`cancel` with force, `stop`, `delete`), then `done`, `stopped`, `failed` or `unknown`. */
  step: string
  /** When each phase began, in order (a step's elapsed time; the bar's steps). */
  phases: { phase: string, at: number }[]
  /** Set while its CLI waits its turn: behind the host's running machine calls (`lane`), or behind another call on its Store. */
  waiting: JobWait | null
  /** A Stop was asked: SIGTERM went (or goes, once the CLI is spawned) to its CLI. */
  stopping?: boolean
  /** Its CLI process runs now. */
  spawned?: boolean
  /** The pinned CLI stops `sandbox.remove` on a SIGTERM while it runs; else only while it waits its turn. */
  signalStop?: boolean
  /** Counts the job's updates: a page keeps the copy with the higher one. */
  rev: number
  outcome: 'succeeded' | 'stopped' | 'failed' | 'unknown' | null
  error: { code: string, message: string, detail?: unknown, fix?: string, transport?: string } | null
  /** LayerFS's answer once it succeeded (`unmounted`: the Workspaces a forced remove ended; `session`: a session's Sandbox closed as the session does). */
  result: unknown
}

/** What a remove's body gets: the CLI hooks and its progress sink (LayerFS's `{ phase }`). */
export type RemoveHooks = JobHooks & { on_progress: (progress: unknown) => void }

/** Why a remove's Stop is refused in `step`, or null while it can stop ({@link REMOVE_STOP_WINDOWS}). */
export const removeStopReason = (step: string): string | null => (removeStopBlocked(step) ? 'Past the point where it can stop: the Sandbox is being stopped and deleted.' : null)

/** Ended removes this host keeps listed (the oldest leave first). */
export const REMOVE_KEEP = 50
const REMOVE_PHASES = new Set(['cancel', 'stop', 'delete'])
const newRemoveId = () => `r-${Date.now().toString(36)}-${randomBytes(2).toString('hex')}`
const removalCopy = (j: SandboxRemoval): SandboxRemoval => ({ ...j, input: { ...j.input }, phases: [...j.phases], ...(j.error ? { error: { ...j.error } } : {}) })

/**
 * Sandbox removes run by the host in the background, modelled on machine jobs
 * (machine-jobs.ts): one remove of a Sandbox at a time; Stop exactly as there,
 * within {@link REMOVE_STOP_WINDOWS}.
 */
export class SandboxRemoves {
  readonly jobs = new Map<string, SandboxRemoval>()
  private readonly runs = new Map<string, Run & { done: Promise<SandboxRemoval> }>()

  /**
   * @param emit - publishes a host event (`sandbox-remove`).
   * @param kill - signals a CLI's process group (tests pass a recorder).
   * @param settled - after a job ends, whatever its outcome (the machines view reads anew).
   */
  constructor(
    private readonly emit: (type: string, data: unknown) => void,
    public kill: (pid: number, signal: NodeJS.Signals) => void = killGroup,
    public settled: (job: SandboxRemoval) => void = () => {},
  ) {}

  /** Whether a remove is running (for runtime admission). */
  busy(): boolean { return [...this.jobs.values()].some((j) => !j.ended) }

  /** Admits a remove and starts `run` in the background; answers the `queued` entry. A second remove of the same Sandbox is refused `Busy`, naming the running one. */
  admit(input: SandboxRemoval['input'], run: (hooks: RemoveHooks) => Promise<unknown>, { signalStop = false }: { signalStop?: boolean } = {}): SandboxRemoval {
    const busy = [...this.jobs.values()].find((j) => !j.ended && j.name === input.name)
    if (busy) throw Object.assign(refuse(409, 'Busy', `Sandbox ${input.name} is already being deleted.`), { detail: { removal: busy.id } })
    const job: SandboxRemoval = { id: newRemoveId(), name: input.name, input: { ...input }, started: Date.now(), ended: null, step: 'queued', phases: [], waiting: null, spawned: false, signalStop, rev: 0, outcome: null, error: null, result: null }
    this.jobs.set(job.id, job)
    const ended = [...this.jobs.values()].filter((j) => j.ended)
    for (const j of ended.slice(0, Math.max(0, ended.length - REMOVE_KEEP))) this.jobs.delete(j.id)
    const state = { pid: null, signalled: false, wait: new AbortController(), done: Promise.resolve(job) } as Run & { done: Promise<SandboxRemoval> }
    this.runs.set(job.id, state)
    const hooks: RemoveHooks = {
      on_progress: (p: any) => {
        const phase = p && typeof p === 'object' && typeof p.phase === 'string' && REMOVE_PHASES.has(p.phase) ? p.phase : null
        if (!phase || job.ended || phase === job.phases.at(-1)?.phase) return
        job.phases.push({ phase, at: Date.now() })
        job.step = phase
        job.waiting = null
        this.send(job)
      },
      on_spawn: (pid) => {
        state.pid = pid
        job.spawned = true
        job.waiting = null
        this.send(job)
        if (job.stopping && job.signalStop) signalOnce(state, this.kill)
      },
      on_wait: (why) => { job.waiting = why; this.send(job) },
      wait_signal: state.wait.signal,
    }
    state.done = Promise.resolve()
      .then(() => run(hooks))
      .then(
        (result) => Object.assign(job, { step: 'done', outcome: 'succeeded', result: result ?? null }),
        (error: any) => {
          const outcome = machineJobOutcome(error)
          Object.assign(job, { step: outcome, outcome, error: outcome === 'stopped' ? null : errorOf(error) })
        },
      )
      .then(() => {
        job.ended = Date.now()
        job.waiting = null
        job.spawned = false
        this.runs.delete(job.id)
        this.send(job)
        try { this.settled(removalCopy(job)) } catch { /* a listener's failure never changes the job */ }
        return removalCopy(job)
      })
    this.send(job)
    return removalCopy(job)
  }

  /** The job's end: resolves with its ended copy (never rejects). */
  done(id: string): Promise<SandboxRemoval> {
    const run = this.runs.get(id)
    if (run) return run.done
    const job = this.jobs.get(id)
    return job ? Promise.resolve(removalCopy(job)) : Promise.reject(refuse(404, 'NotFound', `no Sandbox remove ${id}`))
  }

  /** Every remove this host kept, newest first: `{ removals }`. */
  list(): { removals: SandboxRemoval[] } {
    return { removals: [...this.jobs.values()].reverse().map(removalCopy) }
  }

  /** Dismisses an ended remove; a running one is refused (closing a view stops nothing). */
  dismiss(id: string): { removals: SandboxRemoval[] } {
    const job = this.jobs.get(id)
    if (!job) throw refuse(404, 'NotFound', `no Sandbox remove ${id}`)
    if (!job.ended) throw refuse(409, 'Busy', `Sandbox ${job.name} is still being deleted`)
    this.jobs.delete(id)
    return this.list()
  }

  /**
   * Stop: before the CLI starts, its wait is aborted (no process starts; it
   * ends stopped); once it runs, one SIGTERM to its process group. Refused once
   * ended and outside {@link REMOVE_STOP_WINDOWS}.
   */
  stop(id: string): SandboxRemoval {
    const job = this.jobs.get(id)
    if (!job) throw refuse(404, 'NotFound', 'The Sandbox delete is no longer listed. Read the Sandboxes again to see its result.')
    if (job.ended) throw refuse(409, 'Conflict', `Deleting ${job.name} has already ended`)
    const blocked = removeStopReason(job.step)
    if (blocked) throw Object.assign(refuse(409, 'Busy', blocked), { detail: { phase: job.step } })
    const run = this.runs.get(job.id)
    if (run?.pid && !job.signalStop) throw Object.assign(refuse(409, 'Busy', RUNNING), { detail: { phase: job.step, running: true } })
    const first = !job.stopping
    job.stopping = true
    if (run && !run.pid) run.wait.abort()
    if (job.signalStop) signalOnce(run, this.kill)
    if (first) this.send(job)
    return removalCopy(job)
  }

  private send(job: SandboxRemoval): void {
    job.rev++
    this.emit('sandbox-remove', { type: 'sandbox-remove', removal: removalCopy(job) })
  }
}
