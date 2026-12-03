/**
 * The Doctor page's controller: reads the records tree and what the host
 * holds (`/api/doctor/…`), follows the events `doctor-run`, `doctor-remedy`
 * and `doctor-verify`, and starts what the page's buttons ask for. The state
 * itself is `model.ts`.
 *
 * Opening the page runs no doctor. Every call is one attempt: a failure is
 * shown where it belongs, and the next try is the person's.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { HostError, LayerfsApi } from '../api.ts'
import { useHostEvents } from '../storage/hooks.ts'
import { parseId, TREE_KINDS, type DoctorResults, type DoctorRun, type Kind, type Node, type Remedy, type RemedyRun, type TreeAnswer, type VerifyKind, type VerifyRun } from '../../shared/doctor.ts'
import { emptyState, markStopping, onRemedy, onRun, onVerify, seed, setPlace, setTree, viewOf, type DoctorState, type View } from './model.ts'

/** A call the host would not start, by the place or row it was pressed on. */
export interface Refused { code: string, message: string }

export interface Doctor {
  state: DoctorState
  view: View
  /** The tree could not be read (a HostError; `Unsupported` on a runtime without these calls). */
  error: unknown
  loading: boolean
  /** Refusals of the last press, by node id (`verify:<kind>:<name>` for a Verify). */
  refused: Readonly<Record<string, Refused>>
  reload(): void
  /** Reads one place's own tree (a machine, Store or Sandbox), keeping what is shown if it fails. */
  readPlace(id: string): void
  check(id: string): void
  stop(runId: string): void
  /** Runs a remedy; `confirm` is its safety word when it asks for one. */
  remedy(node: string, remedy: Remedy, confirm?: string): void
  verify(kind: VerifyKind, name: string): void
  cancelVerify(id: string): void
}

const newId = (): string => {
  const c = globalThis.crypto
  return typeof c?.randomUUID === 'function' ? c.randomUUID().replaceAll('-', '') : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`.padEnd(16, '0')
}

/** The last state each host's Doctor page showed: reopening the page draws it at once, then reads anew. */
const KEPT = new WeakMap<object, DoctorState>()
export const keptState = (api: object): DoctorState | undefined => KEPT.get(api)

const refusalOf = (e: unknown): Refused => ({ code: (e as HostError)?.code ?? 'Unknown', message: (e as HostError)?.message ?? String(e) })
export const verifyKey = (kind: string, name: string): string => `verify:${kind}:${name}`

/** `refreshKey`: bumped by the page's Refresh; each new value reads the tree and the host's results again. */
export function useDoctor(api: LayerfsApi, refreshKey = 0): Doctor {
  const [state, setState] = useState<DoctorState>(() => keptState(api) ?? emptyState())
  const [error, setError] = useState<unknown>(undefined)
  const [loading, setLoading] = useState(true)
  const [refused, setRefused] = useState<Record<string, Refused>>({})
  const ref = useRef(state)
  ref.current = state
  useEffect(() => { if (state.tree) KEPT.set(api, state) }, [api, state])
  const alive = useRef(true)

  const refuse = useCallback((key: string, why: Refused | null) => {
    setRefused((r) => {
      if (!why && !(key in r)) return r
      const next = { ...r }
      if (why) next[key] = why
      else delete next[key]
      return next
    })
  }, [])

  const readTree = useCallback(async (): Promise<void> => {
    const tree = await api.call<TreeAnswer>('GET', '/api/doctor/tree')
    if (alive.current) setState((s) => setTree(s, tree))
  }, [api])

  const resync = useCallback(async (): Promise<void> => {
    const held = await api.call<DoctorResults>('GET', '/api/doctor/results')
    if (alive.current) setState((s) => seed(s, held))
  }, [api])

  // one load at a time; a load asked for meanwhile runs once after it (a refresh is never dropped)
  const inFlight = useRef(false)
  const queued = useRef(false)
  const load = useCallback(async (): Promise<void> => {
    if (inFlight.current) { queued.current = true; return }
    inFlight.current = true
    setLoading(true)
    try {
      do {
        queued.current = false
        await Promise.all([readTree(), resync()])
      } while (alive.current && queued.current)
      if (alive.current) setError(undefined)
    } catch (e) {
      if (alive.current) setError(e)
    } finally {
      inFlight.current = false
      if (alive.current) setLoading(false)
    }
  }, [readTree, resync])

  useEffect(() => {
    alive.current = true
    void load()
    return () => { alive.current = false }
  }, [load])

  const lastKey = useRef(refreshKey)
  useEffect(() => {
    if (lastKey.current === refreshKey) return
    lastKey.current = refreshKey
    void load()
  }, [refreshKey, load])

  /** The places whose own tree the page read: read again when the records change. */
  const placesRead = useRef(new Set<string>())
  const placeReads = useRef(new Map<string, Promise<void>>())
  const readPlace = useCallback((id: string): void => {
    const at = parseId(id)
    if (!at || !TREE_KINDS.includes(at.kind)) return
    placesRead.current.add(id)
    if (placeReads.current.has(id)) return
    const read = api.call<{ node: Node }>('GET', `/api/doctor/tree/${at.kind}/${encodeURIComponent(at.name)}`)
      .then((answer) => { if (alive.current && answer?.node) setState((s) => setPlace(s, id, answer.node)) })
      // the place's rows stay as the home's tree has them
      .catch(() => {})
      .finally(() => placeReads.current.delete(id))
    placeReads.current.set(id, read)
  }, [api])

  /** The records again, quietly: the tree and the places the page read. A failure keeps what is shown. */
  const refresh = useCallback(() => {
    void readTree().catch(() => {})
    for (const id of placesRead.current) readPlace(id)
  }, [readTree, readPlace])

  useHostEvents(api, ['doctor-run'], (e) => {
    const run = e.data as DoctorRun | undefined
    if (!run || typeof run.id !== 'string') return
    setState((s) => onRun(s, run))
  })
  // a run's end may follow a change of records (a remedy, a machine started elsewhere): one tree read per burst
  useHostEvents(api, ['doctor-run'], (e) => {
    const run = e.data as DoctorRun | undefined
    if (run?.state === 'done') refresh()
  }, { coalesceMs: 400 })
  useHostEvents(api, ['doctor-remedy'], (e) => {
    const run = e.data as RemedyRun | undefined
    if (!run || typeof run.id !== 'string') return
    setState((s) => onRemedy(s, run))
    if (run.state !== 'running') refresh()
  })
  useHostEvents(api, ['doctor-verify'], (e) => {
    const run = e.data as VerifyRun | undefined
    if (!run || typeof run.id !== 'string') return
    setState((s) => onVerify(s, run))
  })
  useHostEvents(api, ['connection'], (e) => {
    if ((e.data as { connected?: boolean } | undefined)?.connected === false) return
    void load()
  })
  useHostEvents(api, ['storage', 'projects-changed'], () => { if (ref.current.tree) refresh() }, { coalesceMs: 1500 })

  const check = useCallback((id: string): void => {
    const at = parseId(id)
    if (!at) return
    const runId = newId()
    const kind: Kind = at.kind
    // drawn at once; the host's events follow it (the id is the page's, so none can outrun the POST)
    const queued: DoctorRun = { id: runId, kind, name: kind === 'home' ? null : at.name, group: null, state: 'queued', started: Date.now(), ended: null }
    setState((s) => onRun(s, queued))
    refuse(id, null)
    api.call<{ runs: DoctorRun[], already: string[] }>('POST', '/api/doctor/runs', { runs: [{ id: runId, kind, ...(kind === 'home' ? {} : { name: at.name }) }] })
      .then((answer) => {
        // already being checked: the running one's events are followed instead
        if (answer.already?.includes(runId)) setState((s) => onRun(s, { ...queued, state: 'stopped', ended: Date.now() }))
      })
      .catch((e) => {
        setState((s) => onRun(s, { ...queued, state: 'stopped', ended: Date.now() }))
        refuse(id, refusalOf(e))
      })
  }, [api, refuse])

  const stop = useCallback((runId: string): void => {
    setState((s) => markStopping(s, runId))
    // a call that already ended answers NotFound: its end is on its way as an event
    void api.call('POST', `/api/doctor/runs/${runId}/stop`).catch(() => {})
  }, [api])

  const remedy = useCallback((node: string, remedy: Remedy, confirm?: string): void => {
    if (Object.values(ref.current.remedies).some((r) => r.node === node && r.state === 'running')) return
    const id = newId()
    const steps = remedy.steps.map((s) => String((s.args as { action?: unknown })?.action ?? s.call.slice(s.call.indexOf('.') + 1)))
    setState((s) => onRemedy(s, { id, node, remedy: remedy.id, step: 0, steps, state: 'running' }))
    refuse(node, null)
    api.call('POST', '/api/doctor/remedies', { id, node, remedy: remedy.id, ...(confirm ? { confirm } : {}) })
      .catch((e) => {
        setState((s) => onRemedy(s, { id, node, remedy: remedy.id, step: 0, steps, state: 'refused', refusal: refusalOf(e) }))
      })
  }, [api, refuse])

  const verify = useCallback((kind: VerifyKind, name: string): void => {
    const id = newId()
    const key = verifyKey(kind, name)
    setState((s) => onVerify(s, { id, kind, name, state: 'queued', started: Date.now(), ended: null }))
    refuse(key, null)
    api.call<{ verify: VerifyRun, already: boolean }>('POST', '/api/doctor/verifies', { id, kind, name })
      .then((answer) => { if (answer?.already && answer.verify) setState((s) => onVerify(s, answer.verify)) })
      .catch((e) => {
        setState((s) => onVerify(s, { id, kind, name, state: 'stopped', started: Date.now(), ended: Date.now() }))
        refuse(key, refusalOf(e))
      })
  }, [api, refuse])

  const cancelVerify = useCallback((id: string): void => {
    void api.call('POST', `/api/doctor/verifies/${id}/stop`).catch(() => {})
  }, [api])

  const view = useMemo(() => viewOf(state), [state])
  return { state, view, error, loading, refused, reload: () => { void load() }, readPlace, check, stop, remedy, verify, cancelVerify }
}
