/**
 * Whether hover tips should stay down because a dialog is open or has just
 * closed (finding K: after Remove Store a tab's tip stayed open over the next
 * page). A tip raised while a dialog covered the page, or by the pointer or
 * focus landing on a tab as the dialog went away, is withdrawn: DSH's Tooltip
 * drops its bubble and its triggers whenever `disabled` turns on.
 *
 * One shared MutationObserver watches the body's portals for DSH modals
 * (`[role=dialog][aria-modal]`), so every dialog counts, ours or DSH's.
 */
import { useSyncExternalStore } from 'react'

/** How long tips stay down after the last dialog closes. */
export const QUIET_AFTER_MS = 700

let quiet = false
let timer: ReturnType<typeof setTimeout> | undefined
let observer: MutationObserver | null = null
const listeners = new Set<() => void>()

const set = (next: boolean) => {
  if (next === quiet) return
  quiet = next
  for (const l of listeners) l()
}

function scan(): void {
  const open = !!document.querySelector('[role="dialog"][aria-modal="true"]')
  clearTimeout(timer)
  if (open) set(true)
  else if (quiet) timer = setTimeout(() => set(false), QUIET_AFTER_MS)
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  if (!observer && typeof MutationObserver !== 'undefined' && typeof document !== 'undefined') {
    observer = new MutationObserver(scan)
    observer.observe(document.body, { childList: true })
    scan()
  }
  return () => {
    listeners.delete(listener)
    if (!listeners.size && observer) { observer.disconnect(); observer = null; clearTimeout(timer); quiet = false }
  }
}

/** True while a modal is open and for {@link QUIET_AFTER_MS} after the last one closes. */
export function useModalQuiet(): boolean {
  return useSyncExternalStore(subscribe, () => quiet, () => false)
}
