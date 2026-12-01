/**
 * Keyed list moves for changes the user caused (docs/specs/continuous-transitions.md,
 * proposal 7), over useFlipList. A sort or a search arms in its handler; an
 * add or a delete finishes later, after a host read, so it is armed when the
 * row the user asked for appears or leaves: a key named by `expectGone`, any
 * new key after `expectNew`, or a row `own` marks as the user's (a Sandbox
 * being created or deleted from here, a machine being made from here). A
 * live refresh that only re-sorts or rewrites rows never moves them.
 */
import { useLayoutEffect, useRef, type RefObject } from 'react'
import { useFlipList, type FlipListOptions } from './flip.ts'

/** How long an add or a delete the user started waits for its row (a dialog may stay open a while). */
const EXPECT_MS = 120_000

export interface UserFlipOptions extends FlipListOptions {
  /** A row that is the user's own (being created or deleted from here): its appearing or leaving moves the list. */
  own?: (key: string) => boolean
  /** Also move when a row stops or starts being the user's own (a creation finishing, a delete starting). */
  ownChanges?: boolean
}

export interface UserFlip {
  /** Move on the next change: call in a user's handler, just before the state change. */
  arm: () => void
  /** The user started deleting `key`: the list closes the gap when it leaves. */
  expectGone: (key: string) => void
  /** The user started adding a row: the list moves when the next new key appears. */
  expectNew: () => void
}

/**
 * `keys`: every row the list holds (not only those a filter shows, so a
 * filter or a tab switch alone is not an add or a delete). The items in
 * `ref` carry their key in `o.attr` (default `data-flip-key`).
 */
export function useUserFlip(ref: RefObject<HTMLElement | null>, keys: readonly string[], o: UserFlipOptions = {}): UserFlip {
  const gone = useRef(new Map<string, number>())
  const fresh = useRef(0)
  const prev = useRef<Map<string, boolean> | null>(null)
  const own = useRef(o.own)
  own.current = o.own
  // declared before useFlipList, so it runs first in the same commit and arms the move it measures
  useLayoutEffect(() => {
    const now = performance.now()
    const next = new Map(keys.map((k) => [k, own.current?.(k) ?? false]))
    const before = prev.current
    prev.current = next
    if (!before) return
    let cause = false
    for (const [k, mine] of next) {
      const was = before.get(k)
      if (was === undefined) {
        if (mine || fresh.current > now) { cause = true; fresh.current = 0 }
      } else if (o.ownChanges && was !== mine) cause = true
    }
    for (const [k, mine] of before) {
      if (next.has(k)) continue
      const until = gone.current.get(k)
      if (until !== undefined) gone.current.delete(k)
      if (mine || (until !== undefined && until > now)) cause = true
    }
    if (cause) arm()
  })
  const flip = useFlipList(ref, o)
  const armedAt = useRef(0)
  const arm = () => { armedAt.current = performance.now(); flip.arm() }
  // after useFlipList started its moves: each moving row opaque and above its neighbours until it lands
  useLayoutEffect(() => {
    const root = ref.current
    if (!root || !armedAt.current || performance.now() - armedAt.current > 1600) return
    armedAt.current = 0
    for (const el of root.querySelectorAll<HTMLElement>(`[${o.attr ?? 'data-flip-key'}]`)) {
      const moves = el.getAnimations().filter((a) => a.effect instanceof KeyframeEffect && String(a.effect.getKeyframes()[0]?.transform ?? '').startsWith('translate('))
      if (moves.length) lift(el, moves)
    }
  })
  const api = useRef<UserFlip>({
    arm: () => arm(),
    expectGone: (key) => { gone.current.set(key, performance.now() + EXPECT_MS) },
    expectNew: () => { fresh.current = performance.now() + EXPECT_MS },
  })
  return api.current
}

const lifted = new WeakMap<HTMLElement, () => void>()

/** Paint `el` over the first opaque background behind it, above its neighbours, until `moves` end. */
function lift(el: HTMLElement, moves: readonly Animation[]): void {
  lifted.get(el)?.()
  const { background, position, zIndex } = el.style
  const style = getComputedStyle(el)
  const under = behind(el)
  if (under) {
    const own = style.backgroundColor
    el.style.background = opaque(own) ? own : clear(own) ? under : `linear-gradient(${own}, ${own}), ${under}`
  }
  if (style.position === 'static') el.style.position = 'relative'
  el.style.zIndex = '1'
  let left = moves.length
  const done = () => {
    if (lifted.get(el) !== done) return
    lifted.delete(el)
    el.style.background = background; el.style.position = position; el.style.zIndex = zIndex
    if (el.getAttribute('style') === '') el.removeAttribute('style')
  }
  lifted.set(el, done)
  for (const a of moves) {
    const end = () => { if (--left === 0) done() }
    a.addEventListener('finish', end, { once: true })
    a.addEventListener('cancel', end, { once: true })
  }
}

const alpha = (color: string): number => {
  if (color === 'transparent') return 0
  const m = /rgba?\(([^)]+)\)/.exec(color)
  if (!m) return 1
  const parts = m[1]!.split(/[\s,/]+/).filter(Boolean)
  return parts.length > 3 ? parseFloat(parts[3]!) : 1
}
const opaque = (color: string): boolean => alpha(color) >= 1
const clear = (color: string): boolean => alpha(color) === 0

/** The nearest ancestor background that is opaque (the card or page the row sits on). */
function behind(el: HTMLElement): string | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const color = getComputedStyle(p).backgroundColor
    if (opaque(color)) return color
  }
  return null
}
