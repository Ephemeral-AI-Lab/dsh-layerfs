/**
 * Add project (project init) jobs the host runs (`/api/project-inits`, host
 * routes/projects.ts), shared by every view that shows one: the nav chip, the
 * Store page's card and its "Adding…" row, the Home project table. One store
 * per api: the list is read once, then each `project-init { job }` event moves
 * its job in place. An ended job shows for {@link ENDED_SHOW_MS}, or until
 * dismissed; a stopped or failed one stays until dismissed.
 */
import { useEffect, useState, useSyncExternalStore } from 'react'
import type { LayerfsApi } from '../api.ts'
import type { ProjectInitJob, StoreRow } from './types.ts'

const DISMISSED_INITS_KEY = 'dsh-layerfs.storage.dismissed-inits'
function readDismissedInits(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(DISMISSED_INITS_KEY) ?? '[]')
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch { return [] }
}

/** How long a finished Add project stays shown. */
export const ENDED_SHOW_MS = 60_000
/** Phases where a Stop is refused (the host's INIT_NO_STOP): `record` writes the project into the home. */
export const INIT_NO_STOP = ['record']

export const initRunning = (j: ProjectInitJob): boolean => !j.ended
export const initStoppable = (j: ProjectInitJob): boolean => !j.ended && !j.stopping && !INIT_NO_STOP.includes(j.step)

/**
 * Whole percent of the job, when it can be told: only `send` counts bytes, so
 * a copy to a machine fills the first two thirds (its measured share of an
 * Add project); `install` reports none and shows no percent (the bar sweeps).
 */
export function initPercent(j: ProjectInitJob): number | null {
  if (j.ended) return 100
  const p = j.progress
  if (j.step === 'send' && p?.total) return Math.min(66, Math.floor((Math.min(p.done ?? 0, p.total) / p.total) * 66))
  if (j.step === 'check') return 0
  return null
}

/** When the job's current step began. */
export const initStepAt = (j: ProjectInitJob): number => j.phases?.findLast((p) => p.phase === j.step)?.at ?? j.started

/** The `<project>` of a `<store>/<project>`. */
export const initProject = (j: ProjectInitJob): string => j.name.slice(j.name.indexOf('/') + 1)

/**
 * The view with each Store's running Add project named (`adding`): its
 * other actions (move, backup, restore, compact, upgrade, remove) wait for it.
 * The same view when nothing is being added.
 */
export function withAdding<V extends { stores: StoreRow[] } | null | undefined>(view: V, jobs: readonly ProjectInitJob[]): V {
  const running = jobs.filter(initRunning)
  if (!view || (!running.length && !view.stores.some((s) => s.adding))) return view
  return { ...view, stores: view.stores.map((s) => {
    const adding = running.find((j) => j.store === s.name)
    const name = adding ? initProject(adding) : null
    return (s.adding ?? null) === name ? s : { ...s, adding: name }
  }) }
}

class Store {
  private jobs: ReadonlyMap<string, ProjectInitJob> = new Map()
  /** Dismissed jobs, kept across reloads (the host lists a stopped one until it restarts). */
  private readonly dismissed = new Set<string>(readDismissedInits())
  private readonly listeners = new Set<() => void>()
  private off: (() => void) | null = null

  constructor(private readonly api: LayerfsApi) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    if (!this.off) {
      // the host's event payload is `data` ({ type, job })
      this.off = this.api.onEvent('project-init', (e) => { const job = (e.data as { job?: ProjectInitJob } | undefined)?.job; if (job && typeof job.id === 'string') this.put(job) })
      this.read()
    }
    return () => {
      this.listeners.delete(listener)
      if (!this.listeners.size && this.off) { this.off(); this.off = null }
    }
  }

  snapshot = (): ReadonlyMap<string, ProjectInitJob> => this.jobs

  read(): void {
    void this.api.call<ProjectInitJob[]>('GET', '/api/project-inits', undefined, { priority: 'background' }).then((list) => {
      const next = new Map(this.jobs)
      for (const job of Array.isArray(list) ? list : []) if (!this.dismissed.has(job.id) && !next.has(job.id)) next.set(job.id, job)
      this.set(next)
    }, () => {})
  }

  /** A job the page just started or an event carried. */
  put(job: ProjectInitJob): void {
    if (this.dismissed.has(job.id)) return
    const known = this.jobs.get(job.id)
    // an older answer never replaces a newer state (an ended job stays ended)
    if (known?.ended && !job.ended) return
    // nor does an older copy (the POST's answer arriving after the job's next event)
    if (known?.rev != null && job.rev != null && job.rev < known.rev) return
    const next = new Map(this.jobs)
    next.set(job.id, job)
    this.set(next)
  }

  dismiss(id: string): void {
    this.dismissed.add(id)
    try { localStorage.setItem(DISMISSED_INITS_KEY, JSON.stringify([...this.dismissed].slice(-100))) } catch { /* the dismissal is just not remembered */ }
    if (!this.jobs.has(id)) return
    const next = new Map(this.jobs)
    next.delete(id)
    this.set(next)
  }

  private set(next: ReadonlyMap<string, ProjectInitJob>): void {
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

/** The Add project jobs worth showing, newest first: running ones, then ended ones not dismissed (a finished one for a minute). */
export function useInits(api: LayerfsApi): ProjectInitJob[] {
  const now = Date.now()
  const store = storeOf(api)
  const jobs = useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot)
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

/** Starts nothing: records a job the page just started (its POST answer), so it shows before its first event. */
export const takeInit = (api: LayerfsApi, job: ProjectInitJob): void => storeOf(api).put(job)
export const dismissInit = (api: LayerfsApi, id: string): void => storeOf(api).dismiss(id)
/** Asks the host to stop an Add project (refused while it records). */
export const stopInit = (api: LayerfsApi, id: string): Promise<ProjectInitJob> =>
  api.call<ProjectInitJob>('POST', `/api/project-inits/${encodeURIComponent(id)}/stop`).then((job) => { if (job?.id) storeOf(api).put(job); return job })
