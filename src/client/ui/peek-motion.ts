/**
 * How the Peek opens and closes (docs/specs/continuous-transitions.md, item 3).
 * Opening from a row, the dock (the Peek's opaque, shadowed surface) grows
 * from that row's box into its own place, the row's name scales up into the
 * Peek's title and the body fades in after about half the way. Closing while
 * the row is still in sight, a visual copy of the dock shrinks back into it;
 * otherwise it slides out. The copy is inert and hidden from assistive
 * technology: the Peek itself unmounts at once, input passes through and
 * focus moves as it always did. A Peek replaced by the next one (↑/↓, another
 * row) only cross-fades its content. Nothing here animates the dragged width,
 * waits for an animation, or touches width, height or position.
 *
 * Built on ui/flip.ts; the reverse box move (`toward`) is local to the Peek.
 */
import { useLayoutEffect, useRef, type RefObject } from 'react'
import { EASE_MOVE, EASE_OPEN, FADE_MS, boxOf, cancelMotion, fade, lastActivated, morph, motionMs, reducedMotion, type Box } from './flip.ts'

/** What can open a Peek: a table row, a row-like card. */
const ROWISH = '[role="row"], tr, [data-machine], [data-sandbox-row], [data-peek-source]'
/** How far the Peek slides when nothing on screen opened it (as before). */
const SLIDE = 24

interface DockMotion {
  /** The row the shown Peek belongs to, for closing back into it. */
  source: Element | null
  /** A Peek that left this dock in the current commit: a close, unless another Peek arrives in the same commit. */
  leaving: Leaving | null
  /** The closing copy, while it shrinks or slides out. */
  ghost: HTMLElement | null
  /** The row's name on its way to the title, and the hold that keeps the real title out of sight meanwhile. */
  title: HTMLElement | null
  hold: Animation | null
}

interface Leaving { panel: HTMLElement, from: Box, opacity: number, source: Element | null }

const docks = new WeakMap<HTMLElement, DockMotion>()

function stateOf(dock: HTMLElement): DockMotion {
  let st = docks.get(dock)
  if (!st) { st = { source: null, leaving: null, ghost: null, title: null, hold: null }; docks.set(dock, st) }
  return st
}

/** The scrolling page beside the dock (rows live there, never in the dock). */
const pageOf = (dock: HTMLElement): Element | null => dock.parentElement?.firstElementChild ?? null

/** The row `el` is in, when it is on this page and shows the Peek's title. */
function rowOf(dock: HTMLElement, el: Element | null, title: string): Element | null {
  const row = el?.closest(ROWISH)
  const page = pageOf(dock)
  if (!row || !page || !page.contains(row) || !(row.textContent ?? '').includes(title)) return null
  return row
}

/** The row marked as peeked now (after ↑/↓ the selection follows the Peek). */
function selectedRow(dock: HTMLElement, title: string): Element | null {
  const page = pageOf(dock)
  if (!page) return null
  for (const el of page.querySelectorAll('[aria-selected="true"], [data-peeked]')) {
    const row = rowOf(dock, el.matches(ROWISH) ? el : el.querySelector(ROWISH) ?? el, title)
    if (row) return row
  }
  return null
}

/** The smallest element in the row whose whole text is the title: the row's name. */
function nameIn(row: Element, title: string): HTMLElement | null {
  let best: HTMLElement | null = null
  let area = Infinity
  for (const el of row.querySelectorAll<HTMLElement>('*')) {
    if (el.textContent?.trim() !== title) continue
    const r = el.getBoundingClientRect()
    if (r.width && r.height && r.width * r.height < area) { best = el; area = r.width * r.height }
  }
  return best
}

/** The row is laid out and at least partly inside the page's visible area. */
function inSight(dock: HTMLElement, row: Element | null): row is Element {
  const page = pageOf(dock)
  if (!row || !row.isConnected || !page) return false
  const r = row.getBoundingClientRect()
  const p = page.getBoundingClientRect()
  return r.width > 0 && r.height > 0 && r.bottom > p.top && r.top < p.bottom && r.right > p.left && r.left < p.right
}

const radiusOf = (el: Element): number => parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0

/** The transform that puts an element laid out at `rest` onto `box`. */
function placeAt(rest: Box, box: Box): Keyframe {
  const sx = box.w / rest.w
  const sy = box.h / rest.h
  const k: Keyframe = { transform: `translate(${box.x - rest.x}px, ${box.y - rest.y}px) scale(${sx}, ${sy})`, transformOrigin: '0 0' }
  const r = box.radius ?? 0
  k.borderRadius = `${r / sx}px / ${r / sy}px`
  return k
}

function dropTitle(st: DockMotion): void {
  st.title?.remove()
  st.title = null
  st.hold?.cancel()
  st.hold = null
}

/**
 * The next item's content in a dock that is already open: a short fade, held
 * back while the dock is still growing so it never shows squeezed.
 */
function swapIn(dock: HTMLElement, panel: HTMLElement): void {
  let wait = 0
  for (const a of dock.getAnimations()) {
    const t = a.effect?.getComputedTiming()
    const total = Number(t?.duration) || 0
    if (a.playState === 'running' && total) wait = Math.max(wait, total * 0.45 - (Number(a.currentTime) || 0))
  }
  fade(panel, 'in', { duration: FADE_MS, delay: Math.round(wait) })
}

function dropGhost(st: DockMotion): void {
  if (!st.ghost) return
  for (const a of st.ghost.getAnimations()) a.cancel()
  st.ghost.remove()
  st.ghost = null
}

/**
 * The row's name, scaled into the Peek's title (a copy above the dock while the
 * dock grows). Measured before the dock starts moving; returns the start.
 */
function titleFlight(st: DockMotion, dock: HTMLElement, panel: HTMLElement, row: Element, title: string): ((ms: number) => void) | null {
  const name = nameIn(row, title)
  const h2 = panel.querySelector<HTMLElement>('h2')
  const frame = dock.parentElement
  if (!name || !h2 || !frame) return null
  const at = h2.getBoundingClientRect()
  const base = frame.getBoundingClientRect()
  const from = boxOf(name)
  if (!at.width || !at.height) return null
  return (ms) => {
    const copy = h2.cloneNode(true) as HTMLElement
    const cs = getComputedStyle(h2)
    copy.removeAttribute('title')
    copy.setAttribute('aria-hidden', 'true')
    copy.dataset.peekTitleGhost = ''
    Object.assign(copy.style, {
      position: 'absolute', left: `${at.left - base.left}px`, top: `${at.top - base.top}px`, width: `${at.width}px`, height: `${at.height}px`,
      margin: '0', zIndex: '21', pointerEvents: 'none', color: cs.color, font: cs.font, letterSpacing: cs.letterSpacing,
    })
    frame.appendChild(copy)
    st.title = copy
    const a = morph(copy, from, { scale: 'text', duration: ms, easing: EASE_OPEN })
    if (!a) { dropTitle(st); return }
    // the real title stays out of sight until the copy lands on it
    st.hold = h2.animate([{ opacity: 0 }, { opacity: 0 }], { duration: ms })
    const done = () => { if (st.title === copy) { st.title.remove(); st.title = null; st.hold = null } }
    a.addEventListener('finish', done)
    a.addEventListener('cancel', done)
  }
}

/** A Peek arrived in the dock: grow from its row, take over from a closing copy, or slide in. */
function opened(dock: HTMLElement, panel: HTMLElement, title: string): void {
  const st = stateOf(dock)
  const leaving = st.leaving
  st.leaving = null
  dropTitle(st)
  if (leaving) {
    // the next row's Peek replaced the last one: the surface stays, the content cross-fades
    st.source = rowOf(dock, lastActivated(), title) ?? selectedRow(dock, title)
    swapIn(dock, panel)
    return
  }
  const ghostBox = st.ghost ? boxOf(st.ghost) : null
  dropGhost(st)
  const row = rowOf(dock, lastActivated(), title)
  st.source = row ?? selectedRow(dock, title)
  cancelMotion(dock)
  if (reducedMotion()) { fade(dock, 'in', { duration: FADE_MS }); return }
  const from = ghostBox ?? (row ? boxOf(row) : null)
  if (!from) {
    // opened from memory or the keyboard without a row: slide in from the edge
    dock.animate([{ opacity: 0, transform: `translateX(${SLIDE}px)` }, { opacity: 1, transform: 'none' }], { duration: motionMs('panel'), easing: EASE_OPEN })
    return
  }
  const ms = motionMs('page')
  const fly = row ? titleFlight(st, dock, panel, row, title) : null
  const grow = morph(dock, from, { scale: 'box', radius: [from.radius ?? 0, radiusOf(dock)], duration: ms, easing: EASE_OPEN })
  if (!grow) return
  // the body (and the width grip beside it) once the surface is about half grown
  for (const el of [panel, dock.querySelector<HTMLElement>('[data-peek-edge]')]) if (el) fade(el, 'in', { delay: Math.round(ms * 0.45), duration: Math.round(ms * 0.5) })
  fly?.(ms)
}

/** A Peek left the dock; unless another arrives in this commit, play its close on a copy. */
function leaving(dock: HTMLElement, panel: HTMLElement): void {
  const st = stateOf(dock)
  dropTitle(st)
  const l: Leaving = { panel, from: boxOf(dock), opacity: Number(getComputedStyle(panel).opacity) || 0, source: st.source }
  st.leaving = l
  queueMicrotask(() => {
    if (st.leaving !== l) return
    st.leaving = null
    st.source = null
    closed(dock, st, l)
  })
}

function closed(dock: HTMLElement, st: DockMotion, l: Leaving): void {
  cancelMotion(dock)
  for (const a of dock.getAnimations()) a.cancel()
  const frame = dock.parentElement
  if (!frame || !dock.isConnected || !l.from.w || !l.from.h) return
  dropGhost(st)
  const ghost = document.createElement('div')
  ghost.className = dock.className
  ghost.dataset.peekGhost = ''
  ghost.setAttribute('aria-hidden', 'true')
  ghost.inert = true
  const copy = l.panel.cloneNode(true) as HTMLElement
  // the copy is only a picture: nothing in it answers queries for the live Peek
  for (const el of [copy, ...copy.querySelectorAll<HTMLElement>('*')]) {
    for (const name of el.getAttributeNames()) if (name.startsWith('data-peek') || name === 'id' || name === 'aria-label') el.removeAttribute(name)
    if (el.hasAttribute('tabindex')) el.removeAttribute('tabindex')
  }
  ghost.appendChild(copy)
  frame.appendChild(ghost)
  st.ghost = ghost
  const rest = boxOf(ghost)
  if (!rest.w || !rest.h) { dropGhost(st); return }
  const start = placeAt(rest, { ...l.from, radius: radiusOf(dock) })
  const done = () => { if (st.ghost === ghost) dropGhost(st) }
  let a: Animation
  if (reducedMotion()) {
    a = ghost.animate([{ ...start, opacity: 1 }, { ...start, opacity: 0 }], { duration: FADE_MS, easing: EASE_MOVE, fill: 'forwards' })
  } else if (inSight(dock, l.source)) {
    // back into the row it came from
    const ms = Math.round(motionMs('panel') * 0.85)
    const to = boxOf(l.source)
    a = ghost.animate([start, placeAt(rest, to)], { duration: ms, easing: EASE_MOVE, fill: 'forwards' })
    copy.animate([{ opacity: l.opacity }, { opacity: 0 }], { duration: Math.round(ms * 0.4), easing: EASE_MOVE, fill: 'forwards' })
  } else {
    const ms = Math.round(motionMs('panel') * 0.75)
    const end: Keyframe = { ...placeAt(rest, { ...l.from, x: l.from.x + SLIDE, radius: radiusOf(dock) }), opacity: 0 }
    a = ghost.animate([{ ...start, opacity: 1 }, end], { duration: ms, easing: EASE_MOVE, fill: 'forwards' })
  }
  a.addEventListener('finish', done)
  a.addEventListener('cancel', done)
}

/**
 * The Peek's motion in its dock: call from the Peek with its panel, its dock
 * (null without one) and the key of the item it shows.
 */
export function usePeekMotion(panel: RefObject<HTMLElement | null>, dock: HTMLElement | null, title: string, itemKey: string): void {
  const shown = useRef<string | null>(null)
  useLayoutEffect(() => {
    const el = panel.current
    if (!dock || !el) return
    shown.current = itemKey
    opened(dock, el, title)
    return () => { shown.current = null; leaving(dock, el) }
    // the mount (or a new dock) only; a new item is the effect below
  }, [dock])
  useLayoutEffect(() => {
    const el = panel.current
    if (!dock || !el || shown.current === null || shown.current === itemKey) return
    shown.current = itemKey
    const st = stateOf(dock)
    dropTitle(st)
    st.source = rowOf(dock, lastActivated(), title) ?? selectedRow(dock, title)
    swapIn(dock, el)
  }, [dock, itemKey, title, panel])
}

/**
 * Cells of a table that keep their place when columns hide or return (a Peek
 * opening beside the table): call `arm()` in the user action, just before the
 * change; the cells that stay slide from where they were, the ones that come
 * back fade in. Only an armed change moves; live refreshes never do.
 */
const COL_MOTION = 'lfs-peek-columns'

export function useColumnFlip(table: RefObject<HTMLElement | null>, change: unknown): { arm: () => void } {
  const before = useRef<{ at: number, cells: Map<string, DOMRect> } | null>(null)
  const keyOf = (cell: Element): string => {
    const row = cell.closest('tr')
    const rowKey = row?.getAttribute('data-sandbox-row') ?? (row?.parentElement?.tagName === 'THEAD' ? 'head' : null)
    const col = cell.getAttribute('data-col') ?? (cell.textContent ?? '').trim()
    return rowKey === null ? '' : `${rowKey}\u0000${col}`
  }
  const cellsOf = (root: HTMLElement) => root.querySelectorAll<HTMLElement>('thead th, tbody td')
  const api = useRef({
    arm: () => {
      const root = table.current
      if (!root || reducedMotion() || document.hidden) return
      const cells = new Map<string, DOMRect>()
      const all = cellsOf(root)
      if (all.length > 1500) return
      for (const c of all) { const k = keyOf(c); if (k) cells.set(k, c.getBoundingClientRect()) }
      before.current = { at: performance.now(), cells }
    },
  })
  useLayoutEffect(() => {
    const b = before.current
    before.current = null
    const root = table.current
    if (!b || !root || performance.now() - b.at > 1000) return
    const ms = motionMs('move')
    for (const c of cellsOf(root)) {
      const k = keyOf(c)
      if (!k) continue
      for (const a of c.getAnimations()) if (a.id === COL_MOTION) a.cancel()
      const prev = b.cells.get(k)
      if (!prev) { const a = fade(c, 'in', { duration: ms }); if (a) a.id = COL_MOTION; continue }
      const now = c.getBoundingClientRect()
      const align = getComputedStyle(c).textAlign
      const dx = align === 'right' || align === 'end' ? prev.right - now.right : prev.left - now.left
      const dy = prev.top - now.top
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue
      c.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: ms, easing: EASE_MOVE, id: COL_MOTION })
    }
  }, [change, table])
  return api.current
}
