/**
 * The project dialog's state (docs/specs/sessions-bind-by-use.md §5): one
 * modal for creating and importing LayerFS projects, opened from the Storage
 * pages (the project inventory).
 *
 * A host renders it (the sidebar foot); only the first mounted one renders,
 * so the modal shows once wherever it opens.
 */
import { createElement, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'

/**
 * Back from Home's Add machine (New machine in the dialog): the form as it was
 * left (`restore`, the shape its form chose) and the machine made, or null when
 * Add machine closed without one.
 */
export interface Returned { restore?: unknown, machine: string | null }

/** `back`: the request the head's Back link returns to. `returned`: see {@link Returned}. */
export type DialogRequest =
  | { mode: 'new', back?: DialogRequest | undefined, returned?: Returned | undefined }
  | { mode: 'import', back?: DialogRequest | undefined, returned?: Returned | undefined }

let current: DialogRequest | null = null
/** The request left for Home's Add machine, with its form; reopened by `resume`. */
let away: { request: DialogRequest, restore: unknown } | null = null
const listeners = new Set<() => void>()
const hosts: symbol[] = []
let render: ((request: DialogRequest) => ReactNode) | null = null
const notify = () => { for (const listener of listeners) listener() }
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }

export const projectDialog = {
  /** Open the dialog in a mode (replaces what it shows). */
  open(request: DialogRequest): void { away = null; current = request; notify() },
  close(): void { if (current) { current = null; notify() } },
  /** New machine: close for Home's Add machine, keeping the request and its form for `resume`. */
  leave(request: DialogRequest, restore: unknown): void { away = { request, restore }; current = null; notify() },
  /**
   * Add machine closed: reopen what `leave` kept, with the machine it made (null: none).
   * False when nothing was left, so the caller does what it does otherwise.
   */
  resume(machine: string | null): boolean {
    if (!away) return false
    const { request, restore } = away
    away = null
    current = { ...request, returned: { restore, machine } }
    notify()
    return true
  },
  get: (): DialogRequest | null => current,
  subscribe,
}

/** Set by the projects area at registration: how the dialog renders a request. */
export function setProjectDialogRenderer(renderer: ((request: DialogRequest) => ReactNode) | null): () => void {
  render = renderer
  notify()
  return () => { if (render === renderer) { render = null; notify() } }
}

/** A place the dialog can render from. Renders the dialog when it is the first mounted host. */
export function ProjectDialogMount(): ReactNode {
  const [me] = useState(() => Symbol('project-dialog-host'))
  useEffect(() => {
    hosts.push(me); notify()
    return () => { hosts.splice(hosts.indexOf(me), 1); notify() }
  }, [me])
  const request = useSyncExternalStore(subscribe, () => (hosts[0] === me ? current : null))
  if (!request || !render) return null
  // The modal portals itself to the document body; the key restarts it per request.
  return createElement(DialogFrame, { key: request.mode, request })
}

function DialogFrame({ request }: { request: DialogRequest }): ReactNode {
  return render ? render(request) : null
}
