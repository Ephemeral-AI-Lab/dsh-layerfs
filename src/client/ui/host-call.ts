/**
 * A synchronous host call the page can stop while it waits its turn
 * (docs/specs/progress-and-stop.md §3B, §3C; the host's `routes/host-calls.ts`):
 * machine update, image prune, store connect, attach and detach, bucket connect.
 * The page makes the id, sends it as the request's `call`, and follows the
 * `host-call` events for it until the answer comes. `POST
 * /api/host-calls/:id/stop` drops the call from its queue (no process starts)
 * or, in a run of several (a prune's images, an attach's machines), keeps the
 * next one from starting; once the last one runs it ends on its own.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { enc, type LayerfsApi } from '../api.ts'

/** The host's `host-call` record (routes/host-calls.ts `HostCall`). */
export interface HostCall {
  id: string
  kind: 'machine-update' | 'machine-prune' | 'store-connect' | 'store-attach' | 'store-detach' | 'bucket-connect'
  subject: string
  started: number
  ended: number | null
  /** Waiting its turn: behind its lane's running calls, or behind another call on its Store. */
  waiting: { lane: string, running: number } | { store: string } | null
  /** A LayerFS process of it runs now. */
  running: boolean
  /** Calls done of calls chosen, in a run of several. */
  progress: { done: number, total: number } | null
  stopping: boolean
  stoppable: 'queued' | 'between'
  rev: number
  outcome: 'succeeded' | 'stopped' | 'failed' | 'unknown' | null
}

/** One call the page follows: its id while the request runs (send it as `call`), when it began, and the host's last word on it. */
export interface HostCallState {
  id: string | null
  began: number | null
  call: HostCall | null
  /** Makes a new id and follows it: send the answer as the request's `call`. */
  begin: () => string
  /** The answer came: stop following. */
  end: () => void
}

export const newCallId = (): string => `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

export const stopHostCall = (api: LayerfsApi, id: string): Promise<HostCall> => api.call<HostCall>('POST', `/api/host-calls/${enc(id)}/stop`)

/**
 * Whether a Stop can't help now: a process runs and nothing comes after it (the host answers 409 Busy),
 * or the call ended while its request goes on (a connection's check after its save).
 */
export const hostCallBlocked = (c: Pick<HostCall, 'ended' | 'running' | 'stoppable' | 'progress'> | null): boolean =>
  !!c && (c.ended !== null || (c.running && !(c.stoppable === 'between' && !!c.progress && c.progress.done + 1 < c.progress.total)))

/** Which call of a run is going ("2 of 5"), or null for a single call. */
export const callAt = (c: Pick<HostCall, 'progress'> | null): { at: number, of: number } | null =>
  c?.progress && c.progress.total > 1 ? { at: Math.min(c.progress.done + 1, c.progress.total), of: c.progress.total } : null

/** The page's side of one call at a time; the events are followed from `begin`, so none sent before the first render is missed. */
export function useHostCall(api: LayerfsApi): HostCallState {
  const [state, setState] = useState<{ id: string, began: number, call: HostCall | null } | null>(null)
  const off = useRef<(() => void) | null>(null)
  useEffect(() => () => { off.current?.(); off.current = null }, [])
  const begin = useCallback(() => {
    off.current?.()
    const id = newCallId()
    setState({ id, began: Date.now(), call: null })
    off.current = api.onEvent('host-call', (e) => {
      const call = (e.data as { call?: HostCall } | undefined)?.call
      if (call?.id !== id) return
      // a page keeps the copy with the higher rev (an event can overtake another)
      setState((s) => (s?.id === id && (!s.call || s.call.rev < call.rev) ? { ...s, call } : s))
    })
    return id
  }, [api])
  const end = useCallback(() => { off.current?.(); off.current = null; setState(null) }, [])
  return { id: state?.id ?? null, began: state?.began ?? null, call: state?.call ?? null, begin, end }
}
