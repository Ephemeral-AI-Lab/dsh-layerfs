/**
 * Host calls (docs/specs/progress-and-stop.md §3B, §3C): LayerFS calls that stay
 * synchronous requests and that LayerFS can't stop once they run
 * (`machine.update`, `machine.prune`, `store.connect`, `store.attach`,
 * `store.detach`, `backup.connect`), made stoppable while they wait their turn.
 *
 * The page makes an id (`c-…`) and sends it as the request's `call`; while the
 * request runs the host keeps the call here and every change is a
 * `host-call { call }` event (waiting its turn, running, images done of images
 * chosen, stopping, the end). A request without `call` runs as before.
 *
 * Stop (`POST /api/host-calls/:id/stop`): an ended call is `409 Conflict`; one
 * whose LayerFS process runs with nothing after it `409 Busy` with the reason
 * ({@link hostCallBlocked}); otherwise the current call's wait is aborted, so no
 * process starts (it is refused `Stopped`, nothing committed), and a run of
 * several calls (`between`: a prune's images, an attach's machines) starts no
 * further one; the one running finishes. Nothing is ever signalled: LayerFS
 * does not list these calls as stoppable.
 */
import type { JobHooks, JobWait } from './jobs.ts'
import { refuse } from './util.ts'

export type HostCallKind = 'machine-update' | 'machine-prune' | 'store-connect' | 'store-attach' | 'store-detach' | 'bucket-connect'

/** One host call: the event payload and the Stop's answer. */
export interface HostCall {
  /** The id the page made and sent as `call`. */
  id: string
  kind: HostCallKind
  /** What it is about: the machine, the Store or the bucket. */
  subject: string
  started: number
  ended: number | null
  /** Set while its LayerFS call waits its turn: behind its lane's running calls, or behind another call on its Store. */
  waiting: JobWait | null
  /** A LayerFS process of it runs now: it ends on its own. */
  running: boolean
  /** Calls done of calls chosen, in a run of several (images removed, machines attached); null for one call. */
  progress: { done: number, total: number } | null
  /** A Stop was asked. */
  stopping: boolean
  /** `queued`: one call, stoppable only while it waits; `between`: several, a Stop keeps the next one from starting. */
  stoppable: 'queued' | 'between'
  /** Counts the call's updates: a page keeps the copy with the higher one. */
  rev: number
  outcome: 'succeeded' | 'stopped' | 'failed' | 'unknown' | null
}

/** What a registered request's body gets. */
export interface HostCallRun {
  /** Runs one LayerFS call with the hooks: its wait, its spawn, and the signal that drops it from its queue. */
  call<T>(fn: (hooks: Partial<JobHooks>) => Promise<T>): Promise<T>
  /** A Stop was asked: start no further call. */
  readonly stopped: boolean
  /** Calls done of calls chosen. */
  step(done: number, total: number): void
}

/** A page's call id: `c-` and up to 40 lowercase letters, digits and dashes. */
const CALL_ID = /^c-[a-z0-9-]{1,40}$/
/** Ended calls this host keeps (a late Stop answers 409 Conflict, not 404). */
export const HOST_CALL_KEEP = 50

/** The request's `call`, or null when it names none; a malformed one is refused before anything runs. */
export function callIdOf(body: any): string | null {
  const id = body?.call
  if (id === undefined || id === null) return null
  if (typeof id !== 'string' || !CALL_ID.test(id)) throw refuse(400, 'InvalidInput', 'call is c- followed by up to 40 lowercase letters, digits and dashes')
  return id
}

/** LayerFS's answer to a call dropped from its queue: `Stopped` before it started, nothing committed. */
export const unstarted = (error: any): boolean => error?.code === 'Stopped' && error?.detail?.phase === null && error?.detail?.committed === false

/** Why a Stop is refused now (a process runs and nothing comes after it), or null. */
export function hostCallBlocked(c: Pick<HostCall, 'kind' | 'running' | 'stoppable' | 'progress'>): string | null {
  if (!c.running) return null
  if (c.stoppable === 'between' && c.progress && c.progress.done + 1 < c.progress.total) return null
  return c.kind === 'machine-prune' ? 'One call that LayerFS can\'t stop; it ends on its own.' : 'LayerFS can\'t stop this check; it ends on its own.'
}

const copyOf = (c: HostCall): HostCall => ({ ...c, ...(c.waiting ? { waiting: { ...c.waiting } } : {}), ...(c.progress ? { progress: { ...c.progress } } : {}) })
/** A request that names no call: its LayerFS calls run without hooks, as before. */
const PLAIN: HostCallRun = { stopped: false, step() {}, call: (fn) => fn({}) }

export class HostCalls {
  private readonly calls = new Map<string, HostCall>()
  /** The current LayerFS call's wait of each call, until its process starts. */
  private readonly waits = new Map<string, AbortController>()

  constructor(private readonly emit: (type: string, data: unknown) => void) {}

  /** Runs a request's body as call `id` (none: as before); answers what the body answers. A body's answer with `stopped: true` ends it `stopped`. */
  async run<T>(id: string | null, kind: HostCallKind, subject: string, stoppable: HostCall['stoppable'], body: (run: HostCallRun) => Promise<T>): Promise<T> {
    if (!id) return body(PLAIN)
    if (this.calls.get(id)?.ended === null) throw refuse(409, 'Conflict', `A call ${id} is already running`)
    const c: HostCall = { id, kind, subject, started: Date.now(), ended: null, waiting: null, running: false, progress: null, stopping: false, stoppable, rev: 0, outcome: null }
    this.calls.delete(id)
    this.calls.set(id, c)
    this.trim()
    this.send(c)
    const run: HostCallRun = {
      get stopped() { return c.stopping },
      step: (done, total) => { c.progress = { done, total }; this.send(c) },
      call: async (fn) => {
        const wait = new AbortController()
        if (c.stopping) wait.abort()
        this.waits.set(id, wait)
        try {
          return await fn({
            on_wait: (why) => { c.waiting = why; this.send(c) },
            // past this point LayerFS runs it to its end: the wait goes, nothing is signalled
            on_spawn: () => { this.waits.delete(id); c.waiting = null; c.running = true; this.send(c) },
            wait_signal: wait.signal,
          })
        } finally {
          this.waits.delete(id)
          if (c.running || c.waiting) { c.running = false; c.waiting = null; this.send(c) }
        }
      },
    }
    try {
      const answer = await body(run)
      c.outcome = (answer as any)?.stopped === true ? 'stopped' : 'succeeded'
      return answer
    } catch (error: any) {
      const stopped = c.stopping && unstarted(error)
      c.outcome = stopped ? 'stopped' : error?.code === 'Unknown' || (error?.transport && error.transport !== 'refusal') ? 'unknown' : 'failed'
      if (stopped) error.message = 'Stopped before it started. Nothing changed.'
      throw error
    } finally {
      c.ended = Date.now()
      c.running = false
      c.waiting = null
      this.waits.delete(id)
      this.send(c)
    }
  }

  /** Every call this host kept, newest first: `{ calls }`. */
  list(): { calls: HostCall[] } {
    return { calls: [...this.calls.values()].reverse().map(copyOf) }
  }

  get(id: string): HostCall {
    const c = this.calls.get(id)
    if (!c) throw refuse(404, 'NotFound', `no host call ${id}`)
    return copyOf(c)
  }

  /** Stop: the current call leaves its queue (no process starts) and no further call starts; never a signal. */
  stop(id: string): HostCall {
    const c = this.calls.get(id)
    if (!c) throw refuse(404, 'NotFound', `no host call ${id}`)
    if (c.ended) throw refuse(409, 'Conflict', 'The call has already ended')
    const blocked = hostCallBlocked(c)
    if (blocked) throw Object.assign(refuse(409, 'Busy', blocked), { detail: { call: id, kind: c.kind, running: true } })
    if (!c.stopping) {
      c.stopping = true
      this.waits.get(id)?.abort()
      this.send(c)
    }
    return copyOf(c)
  }

  /** Ended calls past {@link HOST_CALL_KEEP} leave, the oldest first. */
  private trim(): void {
    const ended = [...this.calls.values()].filter((c) => c.ended !== null)
    for (const c of ended.slice(0, Math.max(0, ended.length - HOST_CALL_KEEP))) this.calls.delete(c.id)
  }

  private send(c: HostCall): void {
    c.rev++
    this.emit('host-call', { type: 'host-call', call: copyOf(c) })
  }
}
