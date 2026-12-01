/**
 * Continuous transitions (docs/specs/continuous-transitions.md): FLIP with the
 * Web Animations API. Measure where an element starts, let the state change,
 * measure where it lands (before paint, in useLayoutEffect), then animate the
 * inverse transform back to identity. Transforms and opacity only; nothing
 * here touches width, height, top or margin. Every call is reduced-motion
 * aware (a short cross-fade instead of movement) and interruptible: a new
 * call on the same element reads where it is on screen now, cancels the
 * running animation and starts from there. Nothing waits for an animation.
 */
import { useLayoutEffect, useRef, type RefObject } from 'react'
import { prefersReducedMotion } from '../storage/motion.tsx'

/** Mirrors ui/motion.css. */
export const EASE_OPEN = 'cubic-bezier(0.32, 0.72, 0, 1)'
export const EASE_MOVE = 'cubic-bezier(0.4, 0, 0.2, 1)'
export const FADE_MS = 150

const TOUCH_QUERY = '(pointer: coarse), (max-width: 834px)'
const DURATIONS = {
  page: [380, 560],
  panel: [280, 420],
  tab: [280, 420],
  move: [220, 300],
} as const
export type MotionKind = keyof typeof DURATIONS

export const isTouchLayout = (): boolean => typeof window !== 'undefined' && window.matchMedia(TOUCH_QUERY).matches

// The last input: keyboard-driven changes run shorter.
let lastInput: 'key' | 'pointer' = 'pointer'
let lastTarget: { el: Element, at: number } | null = null
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('pointerdown', (e) => {
    lastInput = 'pointer'
    if (e.target instanceof Element) lastTarget = { el: e.target, at: performance.now() }
  }, true)
  document.addEventListener('keydown', (e) => {
    lastInput = 'key'
    if ((e.key === 'Enter' || e.key === ' ') && e.target instanceof Element) lastTarget = { el: e.target, at: performance.now() }
  }, true)
}

/** True when the last input was the keyboard (⌘K, arrows, Enter, Esc). */
export const fromKeyboard = (): boolean => lastInput === 'key'

/** The element the user last pressed or activated with Enter/Space, if recent and still in the document. */
export function lastActivated(maxAgeMs = 800): Element | null {
  if (!lastTarget || performance.now() - lastTarget.at > maxAgeMs || !lastTarget.el.isConnected) return null
  return lastTarget.el
}

/** Duration for a kind of move on the current layout; keyboard-driven moves run at 70%. */
export function motionMs(kind: MotionKind, keyboard = fromKeyboard()): number {
  const ms = DURATIONS[kind][isTouchLayout() ? 1 : 0]
  return Math.round(keyboard ? ms * 0.7 : ms)
}

export const reducedMotion = (): boolean => prefersReducedMotion() || typeof Element === 'undefined' || !('animate' in Element.prototype)

export interface Box { x: number, y: number, w: number, h: number, radius?: number }

/** Where the element is on screen now, transforms included (so mid-animation is the visual box). */
export function boxOf(el: Element): Box {
  const r = el.getBoundingClientRect()
  const radius = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0
  return { x: r.left, y: r.top, w: r.width, h: r.height, radius }
}

const running = new WeakMap<Element, Animation[]>()

function track(el: Element, a: Animation): Animation {
  const list = running.get(el) ?? []
  list.push(a)
  running.set(el, list)
  const drop = () => { const l = running.get(el); if (l) running.set(el, l.filter((x) => x !== a)) }
  a.addEventListener('finish', drop)
  a.addEventListener('cancel', drop)
  return a
}

/** Stop whatever this module started on `el`; it snaps to its real state. */
export function cancelMotion(el: Element): void {
  for (const a of running.get(el) ?? []) a.cancel()
}

/** True while an animation from this module runs on `el`. */
export const isMoving = (el: Element): boolean => (running.get(el)?.length ?? 0) > 0

export interface MorphOptions {
  kind?: MotionKind
  duration?: number
  easing?: string
  delay?: number
  /** 'box': scale x and y independently (frames, tiles). 'text': one uniform scale from the height ratio, so type never stretches. 'none': translate only. */
  scale?: 'box' | 'text' | 'none'
  /** Corner radius at the start and end, in px; corrected for the scale so corners stay round. */
  radius?: readonly [number, number]
  /** Start from this opacity (an element that only the end state has). */
  fromOpacity?: number
  /** Lift above neighbours while moving (position: relative; z-index) and return on landing. */
  lift?: boolean
}

/**
 * Animate `el` from the box `from` to where it is now. Call after the change
 * has laid out (useLayoutEffect). Returns the Animation, or null when there is
 * nothing to do. Reduced motion: a 150 ms fade-in instead.
 */
export function morph(el: HTMLElement, from: Box, o: MorphOptions = {}): Animation | null {
  cancelMotion(el)
  if (reducedMotion()) return fade(el, 'in', { duration: FADE_MS })
  const to = boxOf(el)
  if (!to.w || !to.h || !from.w || !from.h) return null
  const mode = o.scale ?? 'box'
  let sx = mode === 'none' ? 1 : from.w / to.w
  let sy = mode === 'none' ? 1 : from.h / to.h
  if (mode === 'text') sx = sy
  const dx = from.x - to.x
  const dy = from.y - to.y
  if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(sx - 1) < 0.005 && Math.abs(sy - 1) < 0.005) return null
  const first: Keyframe = { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, transformOrigin: '0 0' }
  const last: Keyframe = { transform: 'none', transformOrigin: '0 0' }
  if (o.radius) {
    const [r0, r1] = o.radius
    first.borderRadius = `${r0 / sx}px / ${r0 / sy}px`
    last.borderRadius = `${r1}px`
  }
  if (o.fromOpacity !== undefined) { first.opacity = o.fromOpacity; last.opacity = 1 }
  const restore = o.lift ? liftUp(el) : null
  const a = el.animate([first, last], {
    duration: o.duration ?? motionMs(o.kind ?? 'page'),
    easing: o.easing ?? EASE_OPEN,
    delay: o.delay ?? 0,
    fill: 'backwards',
  })
  if (restore) { a.addEventListener('finish', restore); a.addEventListener('cancel', restore) }
  return track(el, a)
}

function liftUp(el: HTMLElement): () => void {
  const { position, zIndex } = el.style
  if (getComputedStyle(el).position === 'static') el.style.position = 'relative'
  el.style.zIndex = '2'
  return () => { el.style.position = position; el.style.zIndex = zIndex }
}

export interface FadeOptions { duration?: number, delay?: number, easing?: string, /** A small rise (px) on the way in, dropped under reduced motion. */ rise?: number, /** Horizontal shift (px) on the way in, dropped under reduced motion. */ shift?: number, /** The opacity a fade in starts from (default 0); content replacing content on screen starts high so nothing blanks. */ from?: number }

/** Fade an element in (content only the end state has) or out. */
export function fade(el: HTMLElement, dir: 'in' | 'out', o: FadeOptions = {}): Animation | null {
  if (typeof el.animate !== 'function') return null
  const still = reducedMotion()
  const offset = still ? 'none' : `translate(${o.shift ?? 0}px, ${o.rise ?? 0}px)`
  const frames: Keyframe[] = dir === 'in'
    ? [{ opacity: o.from ?? 0, transform: offset }, { opacity: 1, transform: 'none' }]
    : [{ opacity: 1 }, { opacity: 0 }]
  return track(el, el.animate(frames, {
    duration: o.duration ?? FADE_MS,
    delay: still ? 0 : o.delay ?? 0,
    easing: o.easing ?? EASE_MOVE,
    fill: dir === 'in' ? 'backwards' : 'forwards',
  }))
}

/** Opacity a swapped-in content starts from: low enough to mark the change, high enough not to flicker. */
export const SWAP_FROM = 0.6
const SWAP_MS = 120

/**
 * New content in a frame that stays (the next item in an open Peek, another
 * tab's panel, another Commit or step): a short settle from SWAP_FROM, never
 * from blank, and the last one wins when they come quickly.
 */
export function refresh(el: HTMLElement, o: Pick<FadeOptions, 'shift' | 'delay'> = {}): Animation | null {
  cancelMotion(el)
  return fade(el, 'in', { from: SWAP_FROM, duration: SWAP_MS, ...o })
}

// Shared-element boxes passed across a page change, keyed by a stable id (a
// Storage tab string plus a part name: "store:main#title"). The source
// unmounts when the page switches, so its box is kept here for a moment.
const handoffs = new Map<string, { box: Box, at: number, data?: unknown }>()
const HANDOFF_MS = 1500

/** Remember where `el` is now under `key`, for the next page to grow from. */
export function handOff(key: string, el: Element | Box, data?: unknown): void {
  handoffs.set(key, { box: el instanceof Element ? boxOf(el) : el, at: performance.now(), data })
}

/** Take (and forget) a recent hand-off. */
export function takeHandOff(key: string): { box: Box, data?: unknown } | null {
  const h = handoffs.get(key)
  handoffs.delete(key)
  if (!h || performance.now() - h.at > HANDOFF_MS) return null
  return h
}

/** Forget every hand-off whose key starts with `prefix` (a new navigation took over). */
export function dropHandOffs(prefix = ''): void {
  for (const k of [...handoffs.keys()]) if (k.startsWith(prefix)) handoffs.delete(k)
}

export interface FlipListOptions {
  /** Children to track, each carrying a stable key in this attribute. Default `data-flip-key`. */
  attr?: string
  /** Fade/scale in items that were not there before. Default true. */
  enter?: boolean
  stagger?: number
}

/**
 * Keyed FLIP over the rendered items in `ref` (never a windowed list). Items
 * move only after `arm()`: call it in the handler of a user action (a sort, a
 * search, an add or delete), just before the state change. A live refresh
 * that was not armed settles without motion; an arm expires after 1.5 s and
 * moves at most once per 500 ms, and never while the page is hidden.
 */
export function useFlipList(ref: RefObject<HTMLElement | null>, o: FlipListOptions = {}): { arm: () => void } {
  const attr = o.attr ?? 'data-flip-key'
  const rects = useRef(new Map<string, DOMRect>())
  const armedAt = useRef(0)
  const lastPlay = useRef(0)
  const api = useRef({ arm: () => { armedAt.current = performance.now() } })
  useLayoutEffect(() => {
    const root = ref.current
    if (!root) return
    const base = root.getBoundingClientRect()
    const now = performance.now()
    const play = armedAt.current > 0 && now - armedAt.current < 1500 && now - lastPlay.current >= 500 && !document.hidden && !reducedMotion()
    const next = new Map<string, DOMRect>()
    let entering = 0
    for (const el of root.querySelectorAll<HTMLElement>(`[${attr}]`)) {
      const key = el.getAttribute(attr)!
      if (play) cancelMotion(el)
      const r = el.getBoundingClientRect()
      const rel = new DOMRect(r.left - base.left, r.top - base.top, r.width, r.height)
      next.set(key, rel)
      if (!play) continue
      const prev = rects.current.get(key)
      if (prev) {
        const dx = prev.left - rel.left
        const dy = prev.top - rel.top
        if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
          track(el, el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: motionMs('move'), easing: EASE_MOVE }))
        }
      } else if (o.enter !== false) {
        const a = el.animate([{ opacity: 0.35, transform: 'scale(0.98)' }, { opacity: 1, transform: 'none' }], {
          duration: motionMs('move'), delay: Math.min(entering++, 8) * (o.stagger ?? 25), easing: EASE_MOVE, fill: 'backwards',
        })
        track(el, a)
      }
    }
    if (play) { lastPlay.current = now; armedAt.current = 0 }
    rects.current = next
  })
  return api.current
}
