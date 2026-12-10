/**
 * Focus back to the menu button after a dialog it opened closes.
 *
 * A dialog opened from a plain button gets focus back from DSH's Modal. One
 * opened from a menu item does not: the item unmounts with its menu before the
 * Modal records where focus was, so on Esc, ✕ or Cancel focus fell to <body>
 * (verification pass 2026-12-11: every Add / ⋯ menu dialog and Jump to).
 *
 * One listener for the whole page: the last pressed button that opens a menu
 * or dialog (aria-haspopup) is remembered; when a dialog leaves the page and
 * focus is left on <body> with no dialog open, focus goes back to it.
 */

const KEY = '__lfsFocusReturn'

/** The element to give focus back to, or null; exported for tests. */
export function returnTarget(active: Element | null, body: Element, dialogOpen: boolean, trigger: HTMLElement | null): HTMLElement | null {
  if (dialogOpen) return null
  if (active && active !== body) return null
  return trigger && trigger.isConnected ? trigger : null
}

const opener = (target: EventTarget | null): HTMLElement | null =>
  target instanceof Element ? (target.closest('[aria-haspopup]:not([aria-haspopup="false"])') as HTMLElement | null) : null

const holdsDialog = (node: Node): boolean =>
  node instanceof Element && (node.matches('[role="dialog"], [role="alertdialog"]') || node.querySelector('[role="dialog"], [role="alertdialog"]') !== null)

/** Installs the listener once per page. */
export function installFocusReturn(doc: Document = document): void {
  const win = doc.defaultView as (Window & { [KEY]?: true }) | null
  if (!win || win[KEY]) return
  win[KEY] = true
  let trigger: HTMLElement | null = null
  const remember = (e: Event) => { const el = opener(e.target); if (el) trigger = el }
  doc.addEventListener('pointerdown', remember, true)
  doc.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') remember(e) }, true)
  const restore = () => {
    const open = doc.querySelector('[role="dialog"], [role="alertdialog"]') !== null
    const el = returnTarget(doc.activeElement, doc.body, open, trigger)
    if (el) el.focus({ preventScroll: true })
  }
  new MutationObserver((records) => {
    for (const r of records) {
      for (const n of r.removedNodes) {
        if (holdsDialog(n)) { win.requestAnimationFrame(restore); return }
      }
    }
  }).observe(doc.body, { childList: true, subtree: true })
}
