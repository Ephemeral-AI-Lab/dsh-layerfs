/**
 * Sandbox removes the host runs as jobs (`/api/sandbox-removes`, host
 * routes/sandbox-creates.ts `SandboxRemoves`), shared by every view that shows
 * one (the Sandbox lists' rows, the Delete dialog, the nav chip). One store per
 * api, in the style of storage/inits.ts and machine-jobs.ts: the list is read
 * once, then each `sandbox-remove { removal }` event moves its job in place. An
 * ended job shows for {@link ENDED_SHOW_MS}; a stopped, failed or unknown one
 * stays until dismissed (dismissals are kept in localStorage).
 */
import { useEffect, useState, useSyncExternalStore } from 'react'
import { HostError, enc, type LayerfsApi } from '../api.ts'
import { REMOVE_STOP_WINDOWS, removeStopBlocked } from '../../shared/sandbox-jobs.ts'

export { REMOVE_STOP_WINDOWS }

/** One Sandbox remove (the host's SandboxRemoval). */
export interface SandboxRemoval {
  id: string
  /** The Sandbox. */
  name: string
  /** What runs; sent again as it is, it is Retry. */
  input: { name: string, force: boolean }
  started: number
  ended: number | null
  /** `queued`, LayerFS's phases (`cancel` with force, `stop`, `delete`), then `done`, `stopped`, `failed` or `unknown`. */
  step: string
  phases: { phase: string, at: number }[]
  waiting?: { lane: string, running: number } | { store: string } | null
  stopping?: boolean
  /** Its CLI process runs now. */
  spawned?: boolean
  /** The pinned CLI stops sandbox.remove on a signal while it runs; else only while it waits its turn. */
  signalStop?: boolean
  rev?: number
  outcome: 'succeeded' | 'stopped' | 'failed' | 'unknown' | null
  error: { code: string, message: string, detail?: unknown, fix?: string, transport?: string } | null
  /** LayerFS's answer once it succeeded (`unmounted`: the Workspaces a forced remove ended). */
  result?: unknown
}

/** How long a finished remove stays shown. */
export const ENDED_SHOW_MS = 60_000

export const removalRunning = (r: Pick<SandboxRemoval, 'ended'>): boolean => !r.ended

/** The steps a remove reports, in order: a forced one cancels its commands first. */
export function removalSteps(r: Pick<SandboxRemoval, 'input' | 'phases'>): string[] {
  const base = r.input.force ? ['cancel', 'stop', 'delete'] : ['stop', 'delete']
  return [...new Set([...r.phases.map((p) => p.phase), ...base])].sort((a, b) => base.indexOf(a) - base.indexOf(b))
}

/** The bar: no bytes, so `pct` only at the end; `fill`, the share of the steps already done, under the sweep. */
export function removalPercent(r: SandboxRemoval): { pct: number | null, fill: number } {
  if (r.ended) return { pct: 100, fill: 100 }
  if (r.step === 'queued' || r.waiting) return { pct: null, fill: 0 }
  const steps = removalSteps(r)
  return { pct: null, fill: Math.floor((Math.max(0, steps.indexOf(r.step)) * 100) / Math.max(1, steps.length)) }
}

/** Whether its Stop is greyed now (past the point), else null while it can stop. */
export const removalStopBlocked = (r: Pick<SandboxRemoval, 'step' | 'ended' | 'spawned' | 'signalStop'>): 'past' | 'running' | null =>
  (r.ended ? null : removeStopBlocked(r.step) ?? (r.spawned && !r.signalStop ? 'running' : null))

/** A failed or unknown remove's refusal as the error its waiter throws. */
export function removalError(r: SandboxRemoval): HostError {
  const e = r.error ?? { code: 'Unknown', message: `Deleting ${r.name} ended without an answer` }
  return new HostError(e.code, e.message, r.outcome === 'unknown' ? 500 : 409, e.detail ?? null, false, e.transport ?? (r.outcome === 'unknown' ? 'transport-unknown' : undefined), e.fix)
}

const DISMISSED_KEY = 'dsh-layerfs.machines.dismissed-removes'
function readDismissed(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(DISMISSED_KEY) ?? '[]')
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch { return [] }
}

class Store {
  private jobs: ReadonlyMap<string, SandboxRemoval> = new Map()
  private readonly dismissed = new Set<string>(readDismissed())
  private readonly listeners = new Set<() => void>()
  private readonly waiters = new Map<string, ((job: SandboxRemoval) => void)[]>()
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

  snapshot = (): ReadonlyMap<string, SandboxRemoval> => this.jobs

  /** Follows the host's events (and reads the list once) while anything listens or waits. */
  private follow(): void {
    if (this.off) return
    // the host's event payload is `data` ({ type, removal })
    this.off = this.api.onEvent('sandbox-remove', (e) => { const job = (e.data as { removal?: SandboxRemoval } | undefined)?.removal; if (job && typeof job.id === 'string') this.put(job) })
    void Promise.resolve().then(() => this.api.call<{ removals: SandboxRemoval[] }>('GET', '/api/sandbox-removes', undefined, { priority: 'background' })).then((answer) => {
      const next = new Map(this.jobs)
      for (const job of Array.isArray(answer?.removals) ? answer.removals : []) {
        const known = next.get(job.id)
        if (job.ended) this.wake(job)
        if (this.dismissed.has(job.id)) continue
        if (!known || (job.rev ?? 0) > (known.rev ?? 0)) next.set(job.id, job)
      }
      this.set(next)
    }, () => {})
  }

  /** A job the page just started or an event carried. */
  put(job: SandboxRemoval): void {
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
  ended(job: SandboxRemoval): Promise<SandboxRemoval> {
    const known = this.jobs.get(job.id)
    if (job.ended) return Promise.resolve(job)
    if (known?.ended) return Promise.resolve(known)
    this.follow()
    return new Promise((resolve) => this.waiters.set(job.id, [...(this.waiters.get(job.id) ?? []), resolve]))
  }

  private wake(job: SandboxRemoval): void {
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

  private set(next: ReadonlyMap<string, SandboxRemoval>): void {
    this.jobs = next
    for (const l of this.listeners) l()
  }
}

const stores = new WeakMap<LayerfsApi, Store>()
const storeOf = (api: LayerfsApi): Store => {
  let s = stores.get(api)
  if (!s) { s = new Store(api); stores.set(api, s) }
  return s
}

/** The removes worth showing, newest first: running ones, then ended ones not dismissed (a finished one for a minute). */
export function useSandboxRemoves(api: LayerfsApi): SandboxRemoval[] {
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

/** The running remove of Sandbox `name`, if any. */
export const sandboxRemoveOf = (removals: readonly SandboxRemoval[], name: string): SandboxRemoval | undefined =>
  removals.find((r) => r.name === name && !r.ended)

export const dismissSandboxRemove = (api: LayerfsApi, job: SandboxRemoval): void => {
  storeOf(api).dismiss(job.id)
  // the host keeps ended jobs for every page: drop it there too (best effort)
  if (job.ended) void api.call('DELETE', `/api/sandbox-removes/${enc(job.id)}`).catch(() => {})
}

/** Asks the host to stop a remove (refused past its point of no return). */
export const stopSandboxRemove = (api: LayerfsApi, id: string): Promise<SandboxRemoval> =>
  api.call<SandboxRemoval>('POST', `/api/sandbox-removes/${enc(id)}/stop`).then((job) => { if (job?.id) storeOf(api).put(job); return job })

/** Admits a remove (`202 { removal }`) and shows it at once; null from a host that answered no job. */
export async function startSandboxRemove(api: LayerfsApi, name: string, force = false): Promise<SandboxRemoval | null> {
  const answer = await api.call<{ removal?: SandboxRemoval } | null>('POST', '/api/sandbox-removes', { name, force })
  const job = answer && typeof answer === 'object' && answer.removal && typeof answer.removal.id === 'string' ? answer.removal : null
  if (job) storeOf(api).put(job)
  return job
}

/**
 * Admits a remove and waits for its end: answers the ended job when it
 * succeeded or was stopped, throws its refusal when it failed or its outcome is
 * unknown. The job goes on if the caller leaves; every view shows it meanwhile.
 */
export async function runSandboxRemove(api: LayerfsApi, name: string, force = false): Promise<SandboxRemoval | null> {
  const job = await startSandboxRemove(api, name, force)
  if (!job) return null
  const ended = await storeOf(api).ended(job)
  if (ended.outcome === 'failed' || ended.outcome === 'unknown') throw removalError(ended)
  return ended
}
