/**
 * The plugin's tab bar (the Overview's tabs and the Doctor page's): each tab's
 * label, its count and a dot when something in it needs you, with the
 * selected tab's actions at the right end. It stays at the top of the scroll;
 * when the tabs do not fit (a phone) the tabs scroll sideways and a fade marks
 * each edge that cuts tabs off. Arrow keys, Home and End move between the tabs,
 * as a tablist does; only the selected tab is in the tab order. One indicator
 * under the tabs slides to the tab the user picks (its leading edge leaves
 * first, the trailing edge follows), and `useTabEnter` lets a page's panel come
 * in from that side (docs/specs/continuous-transitions.md, proposal 2).
 */
import { useCallback, useEffect, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { StatusDot } from './StatusDot.tsx'
import { prefersReducedMotion } from '../storage/motion.tsx'
import clsx from 'clsx'

import css from './TabBar.module.css'

const TONE = { warning: 'warning', danger: 'error', idle: 'idle', ongoing: 'ongoing' } as const

export interface TabItem {
  key: string
  label: string
  count?: ReactNode
  /** A dot when something in this tab needs you (`idle`: something in it is stopped; `ongoing`: a check runs). */
  tone?: 'warning' | 'danger' | 'idle' | 'ongoing' | undefined
  /** A glyph before the label. */
  icon?: ReactNode
  /** What the tab's dot says, in words: its tip, and read after its name. */
  hint?: string | undefined
  /** The tab's own id (for a panel's `aria-labelledby`). */
  id?: string
  /** The id of the panel it shows (`aria-controls`). */
  controls?: string
  /** A focus key the page restores focus by (`data-fid`). */
  fid?: string
}

/** A tab's accessible name: its label, its count and what its dot says ("Sandboxes, 2"). */
export function tabName(x: Pick<TabItem, 'label' | 'count' | 'hint'>): string {
  const count = typeof x.count === 'number' || typeof x.count === 'string' ? String(x.count) : null
  return [x.label, count, x.hint].filter(Boolean).join(', ')
}

/**
 * Where the bar scrolls so the selected tab is in sight (28 px of room past its
 * edge), or null when it already is: a tab left of the view, or right of it.
 */
export function keptInSight(tab: { left: number, width: number }, bar: { scrollLeft: number, clientWidth: number }): number | null {
  const right = tab.left + tab.width
  if (tab.left < bar.scrollLeft) return Math.max(0, tab.left - 28)
  if (right > bar.scrollLeft + bar.clientWidth) return right - bar.clientWidth + 28
  return null
}

// The motion scale of ui/flip.ts (EASE_OPEN, FADE_MS, motionMs('tab')), kept here so that importing
// the bar never runs flip.ts's document listeners (unit tests render it with a stub document).
const EASE_OPEN = 'cubic-bezier(0.32, 0.72, 0, 1)'
const FADE_MS = 150
/** A slide's length: 280 ms, 420 ms on a phone or touch layout, 70% when the arrow keys drive it. */
const slideMs = (keyboard: boolean): number => {
  const touch = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse), (max-width: 834px)').matches
  return Math.round((touch ? 420 : 280) * (keyboard ? 0.7 : 1))
}
const stillMotion = (): boolean => prefersReducedMotion() || typeof Element === 'undefined' || !('animate' in Element.prototype)

/** Where the indicator sits under a tab: the old underline's box (8 px in from each side), in the track's coordinates. */
interface Span { x: number, w: number }

/** A frame of the indicator, which rests at `base`: a span is a translate and a horizontal scale from there (corners kept round). */
function frame(s: Span, base: Span, offset?: number): Keyframe {
  const sx = base.w > 0 ? s.w / base.w : 1
  return { transform: `translateX(${s.x - base.x}px) scaleX(${sx})`, borderRadius: `${1 / sx}px / 1px`, ...(offset === undefined ? {} : { offset }) }
}

/**
 * The indicator's way from one span to the next: the leading edge leaves
 * first, the trailing edge follows, and halfway it is stretched by at most
 * 15% of the tabs' width (less for a short move), then settles.
 */
export function indicatorFrames(from: Span, to: Span): Keyframe[] {
  const dx = to.x - from.x
  const dir = Math.sign(dx) || 1
  const avg = (from.w + to.w) / 2
  const extra = 0.15 * avg * Math.min(1, Math.abs(dx) / Math.max(avg, 1))
  const left = (from.x + to.x) / 2, right = (from.x + from.w + to.x + to.w) / 2
  // the leading edge is ahead of the even pace, the trailing one behind it
  const lead = 0.6 * extra, trail = 0.4 * extra
  const l = dir > 0 ? left - trail : left - lead
  const r = dir > 0 ? right + lead : right + trail
  return [frame(from, to), frame({ x: l, w: r - l }, to, 0.45), frame(to, to)]
}

// The last tab change a user made in a bar (for `useTabEnter`): +1 to a tab on the right, -1 to the left.
let lastMove: { dir: 1 | -1, at: number, ms: number } | null = null

/**
 * The panel a tab shows, coming in from the side of the chosen tab: call it in
 * the page with the panel element and the selected tab's key. It plays only
 * right after a user picked a tab in a TabBar (a restored or remote change
 * lands still); reduced motion fades without the shift. Nothing waits for it.
 */
export function useTabEnter(ref: RefObject<HTMLElement | null>, key: string): void {
  const first = useRef(true)
  useLayoutEffect(() => {
    if (first.current) { first.current = false; return }
    const el = ref.current
    const move = lastMove
    if (!el || !move || performance.now() - move.at > 600 || typeof el.animate !== 'function') return
    const still = stillMotion()
    el.animate(still ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: `translateX(${8 * move.dir}px)` }, { opacity: 1, transform: 'none' }],
      { duration: still ? FADE_MS : move.ms, easing: still ? 'linear' : EASE_OPEN, fill: 'backwards' })
  }, [key])
}

export function TabBar({ tabs, active, onSelect, label, actions, className }: {
  tabs: readonly TabItem[]
  active: string
  onSelect: (key: string) => void
  label: string
  /** The selected tab's actions, at the right end of the bar. */
  actions?: ReactNode
  /** The bar's own spacing on a page (its top inset). */
  className?: string | undefined
}): ReactNode {
  const scroll = useRef<HTMLDivElement | null>(null)
  const fades = useCallback(() => {
    const bar = scroll.current
    if (!bar) return
    const max = bar.scrollWidth - bar.clientWidth
    bar.toggleAttribute('data-fade-l', bar.scrollLeft > 6)
    bar.toggleAttribute('data-fade-r', bar.scrollLeft < max - 6)
  }, [])
  // the selected tab is kept in sight (one restored from before, or picked off-screen), without scrolling the page
  const activeRef = useRef(active)
  activeRef.current = active
  const inSight = useCallback(() => {
    const bar = scroll.current
    const el = bar?.querySelector<HTMLElement>(`[data-key="${CSS.escape(activeRef.current)}"]`)
    if (!bar || !el) return
    const at = el.getBoundingClientRect(), box = bar.getBoundingClientRect()
    const scrolled = keptInSight({ left: at.left - box.left + bar.scrollLeft, width: at.width }, { scrollLeft: bar.scrollLeft, clientWidth: bar.clientWidth })
    if (scrolled !== null) bar.scrollLeft = scrolled
    fades()
  }, [fades])
  useLayoutEffect(() => {
    // the bar or its tabs change width (a count lands, the pane narrows, the window is resized):
    // the selected tab is brought back in sight and the fades follow
    inSight()
    window.addEventListener('resize', inSight)
    const bar = scroll.current
    const watch = typeof ResizeObserver === 'function' && bar ? new ResizeObserver(inSight) : null
    if (watch && bar) { watch.observe(bar); if (bar.firstElementChild) watch.observe(bar.firstElementChild) }
    return () => { window.removeEventListener('resize', inSight); watch?.disconnect() }
  }, [inSight, tabs.length])
  useEffect(() => { inSight() }, [active, inSight])

  // the one indicator: placed under the selected tab without motion (first draw, a resize, a font
  // landing, a count arriving), and slid there only when the user picked the tab in this bar
  const mark = useRef<HTMLSpanElement | null>(null)
  const rest = useRef<{ key: string, span: Span } | null>(null)
  const moving = useRef<{ anim: Animation, to: Span, ghost?: HTMLElement } | null>(null)
  const keys = tabs.map((x) => x.key).join('\n')
  const picked = useRef({ at: 0, key: false })
  const pick = (key: string, keyboard = false) => { if (key !== active) picked.current = { at: performance.now(), key: keyboard }; onSelect(key) }
  const spanOf = useCallback((key: string): Span | null => {
    const bar = scroll.current
    const el = bar?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)
    if (!bar || !el) return null
    const at = el.getBoundingClientRect(), box = bar.getBoundingClientRect()
    return { x: at.left - box.left - bar.clientLeft + bar.scrollLeft + 8, w: Math.max(0, at.width - 16) }
  }, [])
  /** Where the indicator is drawn now (mid-slide included), in the track's coordinates. */
  const drawn = (): Span | null => {
    const bar = scroll.current, el = mark.current
    if (!bar || !el || !rest.current) return null
    const at = el.getBoundingClientRect(), box = bar.getBoundingClientRect()
    return { x: at.left - box.left - bar.clientLeft + bar.scrollLeft, w: at.width }
  }
  const stop = () => {
    const m = moving.current
    moving.current = null
    if (m) { m.anim.cancel(); m.ghost?.remove() }
  }
  const put = (key: string, span: Span) => {
    const el = mark.current
    if (!el) return
    rest.current = { key, span }
    // at rest it is laid out where the old underline was (left and width, so it rasterises the same); only a slide transforms it
    el.style.left = `${span.x}px`
    el.style.width = `${span.w}px`
  }
  const slide = (key: string, from: Span, to: Span, ms: number) => {
    const el = mark.current, bar = scroll.current
    stop()
    put(key, to)
    if (!el || !bar || ms < 40 || !to.w || !from.w) return
    let anim: Animation, ghost: HTMLElement | undefined
    if (stillMotion()) {
      // no movement: the old mark fades out where it was while the new one fades in
      ghost = el.cloneNode() as HTMLElement
      ghost.style.left = `${from.x}px`
      ghost.style.width = `${from.w}px`
      bar.appendChild(ghost)
      ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE_MS, easing: 'linear', fill: 'forwards' })
      anim = el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE_MS, easing: 'linear' })
    } else {
      anim = el.animate(indicatorFrames(from, to), { duration: ms, easing: EASE_OPEN })
    }
    const m = { anim, to, ...(ghost ? { ghost } : {}) }
    moving.current = m
    anim.addEventListener('finish', () => { if (moving.current === m) { moving.current = null; ghost?.remove() } })
  }
  /** Keep the indicator under the selected tab; `animate` when the user just picked it. */
  const follow = (animate: boolean, keyboard = false) => {
    const to = spanOf(active)
    if (!to) { stop(); rest.current = null; if (mark.current) mark.current.style.width = '0px'; return }
    const was = rest.current
    const same = (a: Span, b: Span) => Math.abs(a.x - b.x) < 0.5 && Math.abs(a.w - b.w) < 0.5
    if (animate && was && was.key !== active && !document.hidden) {
      const from = moving.current ? drawn() ?? was.span : was.span
      const dir = to.x >= was.span.x ? 1 : -1
      const ms = slideMs(keyboard)
      lastMove = { dir, at: performance.now(), ms }
      scroll.current?.parentElement?.setAttribute('data-tab-dir', dir > 0 ? 'next' : 'prev')
      slide(active, from, to, ms)
      return
    }
    const m = moving.current
    if (m && was?.key === active) {
      // the tabs moved under a running slide (a count landed): it heads for the new place in the time left
      if (same(m.to, to)) return
      const left = Math.max(0, Number(m.anim.effect?.getComputedTiming().duration ?? 0) - Number(m.anim.currentTime ?? 0))
      const from = drawn() ?? to
      if (m.ghost) { stop(); put(active, to); return }
      slide(active, from, to, left)
      return
    }
    stop()
    if (!was || was.key !== active || !same(was.span, to)) put(active, to)
  }
  const followRef = useRef(follow)
  followRef.current = follow
  useLayoutEffect(() => {
    const { at, key } = picked.current
    const armed = at > 0 && performance.now() - at < 1000
    if (rest.current?.key !== active) picked.current = { at: 0, key: false }
    followRef.current(armed, key)
  })
  useLayoutEffect(() => {
    const track = scroll.current?.firstElementChild
    if (!track || typeof ResizeObserver !== 'function') return
    const again = () => followRef.current(false)
    const watch = new ResizeObserver(again)
    watch.observe(track)
    for (const el of track.children) watch.observe(el)
    const fonts = typeof document !== 'undefined' ? document.fonts : undefined
    fonts?.addEventListener?.('loadingdone', again)
    return () => { watch.disconnect(); fonts?.removeEventListener?.('loadingdone', again) }
  }, [keys])
  useEffect(() => () => stop(), [])

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const at = tabs.findIndex((x) => x.key === active)
    const to = e.key === 'ArrowRight' ? at + 1 : e.key === 'ArrowLeft' ? at - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : null
    if (to === null || !tabs.length) return
    e.preventDefault()
    const next = tabs[(to + tabs.length) % tabs.length]!
    if (next.key !== active) pick(next.key, true)
    const el = scroll.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(next.key)}"]`)
    el?.focus()
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    fades()
  }
  return (
    <div className={clsx(css.bar, className)}>
      <div className={css.scroll} ref={scroll} onScroll={fades} data-tip-keep="">
        <div className={css.tabs} role="tablist" aria-label={label} onKeyDown={onKey}>
          {tabs.map((x) => {
            const on = x.key === active
            return (
              <button type="button" key={x.key} id={x.id} data-key={x.key} data-fid={x.fid} className={css.tab} data-active={on || undefined}
                role="tab" aria-selected={on} aria-controls={x.controls} tabIndex={on ? 0 : -1} title={x.hint} aria-label={tabName(x)} onClick={() => pick(x.key)}>
                {x.icon ? <span className={css.icon} aria-hidden="true">{x.icon}</span> : null}
                <span className={css.label} data-text={x.label}><span>{x.label}</span></span>
                {x.count != null ? <span className={css.count}>{x.count}</span> : null}
                {/* a tab's own mark (Doctor: a problem, a notice, a stopped machine or a check running in it); the reason is the hint */}
                {x.tone ? <span className={css.dot} aria-hidden="true"><StatusDot state={TONE[x.tone]} size={x.tone === 'ongoing' ? 9 : 6} /></span> : null}
                {x.hint ? <span className={css.sr}>, {x.hint}</span> : null}
              </button>
            )
          })}
        </div>
        <span className={css.indicator} ref={mark} aria-hidden="true" />
      </div>
      {actions ? <div className={css.actions}>{actions}</div> : null}
    </div>
  )
}
