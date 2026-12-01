/**
 * History's inspector card in motion (docs/specs/continuous-transitions.md, 5):
 * it grows out of the Commit the user picked, its contents cross-fade when
 * another Commit is picked while it is open, and a ghost of it shrinks back
 * into the Commit on close while the real card is already gone. Transforms
 * and opacity only; every call reads where the card is on screen now, so a
 * new action takes over mid-way.
 */
import { boxOf, cancelMotion, EASE_MOVE, EASE_OPEN, fade, FADE_MS, morph, motionMs, reducedMotion, type Box } from '../ui/flip.ts'

/** The selected Commit's ring in the graph (HistoryGraph marks it). */
const RING = '[data-history-selected]'
const GHOST = 'data-history-ghost'

/** Parts of the card that ride with the frame from the first frame: the close button's row, eyebrow and title. */
const isHead = (el: Element): boolean => el.tagName === 'H3' || el.hasAttribute('data-inspector-head')

/**
 * Where the card grows from: the pressed fork-point row, else the selected
 * Commit's ring, when it is on screen inside the graph. A small box of the
 * card's own shape centred there, so the frame scales evenly and the title
 * keeps its line of type.
 */
export function inspectorSource(root: HTMLElement, card: Box, pressed: Element | null): Box | null {
  const from = (pressed && root.contains(pressed) ? pressed : null) ?? root.querySelector(RING)
  if (!from || !card.w || !card.h) return null
  const b = boxOf(from)
  // In view: inside the graph's canvas (the ring) or the History view (the fork-point row).
  const graph = (from.closest('svg') ?? root).getBoundingClientRect()
  const cx = b.x + b.w / 2
  const cy = b.y + b.h / 2
  if (cx < graph.left || cx > graph.right || cy < graph.top || cy > graph.bottom) return null
  const h = Math.min(Math.max(b.h, 16), 36)
  const w = h * (card.w / card.h)
  return { x: cx - w / 2, y: cy - h / 2, w, h, radius: h / 2 }
}

/** Drop any closing ghost (a new card takes over). */
export function dropGhosts(root: HTMLElement): void {
  for (const g of root.querySelectorAll(`[${GHOST}]`)) g.remove()
}

/** The card was just opened by the user: grow it from `src` (or fade it in where there is none). */
export function growInspector(root: HTMLElement, el: HTMLElement, pressed: Element | null): void {
  dropGhosts(root)
  for (const c of el.children) cancelMotion(c)
  cancelMotion(el)
  const src = inspectorSource(root, boxOf(el), pressed)
  if (reducedMotion() || !src) { fade(el, 'in', { duration: FADE_MS, rise: src ? 0 : 6 }); return }
  const ms = motionMs('panel')
  // Opaque and elevated (its own shadow, z-index 4 over the graph) from the first frame.
  morph(el, src, { duration: ms, scale: 'box', radius: [src.radius ?? 0, boxOf(el).radius ?? 0] })
  for (const c of el.children) {
    if (!isHead(c) && c instanceof HTMLElement) fade(c, 'in', { duration: Math.round(ms * 0.5), delay: Math.round(ms * 0.5) })
  }
}

/** Another Commit while the card is open: the frame stays, the contents cross-fade. */
export function swapInspector(el: HTMLElement): void {
  for (const c of el.children) {
    if (!(c instanceof HTMLElement)) continue
    cancelMotion(c)
    fade(c, 'in', { duration: FADE_MS })
  }
}

/**
 * The user is closing the card: leave a ghost of it where it is on screen now
 * and shrink that into the selected Commit when it is in view (else fade it).
 * Call just before the state change; the real card unmounts at once and
 * nothing waits for the ghost.
 */
export function shrinkInspector(root: HTMLElement, el: HTMLElement | null): void {
  dropGhosts(root)
  if (!el?.parentElement || typeof el.animate !== 'function') return
  const visual = boxOf(el)
  for (const c of el.children) cancelMotion(c)
  cancelMotion(el)
  const rest = boxOf(el)
  if (!rest.w || !rest.h) return
  const ghost = el.cloneNode(true) as HTMLElement
  ghost.setAttribute(GHOST, '')
  ghost.setAttribute('aria-hidden', 'true')
  ghost.removeAttribute('aria-label')
  ghost.inert = true
  ghost.style.pointerEvents = 'none'
  el.after(ghost)
  ghost.scrollTop = el.scrollTop
  const r = rest.radius ?? 0
  const frame = (b: Box, radius: number): Keyframe => {
    const sx = b.w / rest.w
    const sy = b.h / rest.h
    return { transform: `translate(${b.x - rest.x}px, ${b.y - rest.y}px) scale(${sx}, ${sy})`, transformOrigin: '0 0', borderRadius: `${radius / sx}px / ${radius / sy}px` }
  }
  const start = frame(visual, r)
  const to = reducedMotion() ? null : inspectorSource(root, rest, null)
  const a = to
    ? ghost.animate([{ ...start, opacity: 1 }, { opacity: 1, offset: 0.8 }, { ...frame(to, to.radius ?? 0), opacity: 0 }], { duration: Math.round(motionMs('panel') * 6 / 7), easing: EASE_OPEN, fill: 'forwards' })
    : ghost.animate([{ ...start, opacity: 1 }, { ...start, opacity: 0 }], { duration: FADE_MS, easing: EASE_MOVE, fill: 'forwards' })
  const done = () => ghost.remove()
  a.addEventListener('finish', done)
  a.addEventListener('cancel', done)
}
