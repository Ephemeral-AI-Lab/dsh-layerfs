/**
 * Small shared transitions (ui/motion.css tokens: 120 / 160 / 200 ms, one
 * ease-out): a banner that collapses its height when dismissed, and rows that
 * fade in when they arrive after the list first drew. Reduced motion skips
 * both (the tokens are 0 ms and `leave` runs at once).
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { prefersReducedMotion } from '../storage/motion.tsx'
import css from './motion-kit.module.css'

/** How long a dismissed banner takes to fold away (--lfs-dur-base). */
export const LEAVE_MS = 200

/**
 * A dismiss that lets its banner fold first: `leave()` marks it leaving, and
 * `done` runs once the fold has played (at once under reduced motion).
 */
export function useLeave(done: (() => void) | undefined): [boolean, (() => void) | undefined] {
  const [leaving, setLeaving] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  if (!done) return [false, undefined]
  return [leaving, () => {
    if (leaving) return
    if (prefersReducedMotion()) { done(); return }
    setLeaving(true)
    timer.current = setTimeout(done, LEAVE_MS)
  }]
}

/** A banner's box that folds its height to nothing while `leaving`. */
export function Collapse({ leaving, children, className }: { leaving: boolean, children: ReactNode, className?: string }): ReactNode {
  return (
    <div className={clsx(css.collapse, className)} data-leaving={leaving || undefined} aria-hidden={leaving || undefined}>
      <div className={css.collapseInner}>{children}</div>
    </div>
  )
}

/**
 * The keys that arrived since the list last drew (none on its first draw), so
 * a new row can fade in while the rows already there stay still.
 */
export function useArrived(keys: readonly string[]): ReadonlySet<string> {
  const seen = useRef<Set<string> | null>(null)
  const fresh = useRef<ReadonlySet<string>>(new Set())
  const joined = keys.join('\u0000')
  const last = useRef<string | null>(null)
  if (last.current !== joined) {
    last.current = joined
    const before = seen.current
    fresh.current = before ? new Set(keys.filter((k) => !before.has(k))) : new Set()
    seen.current = new Set(keys)
  }
  return fresh.current
}

/** The class a newly arrived row carries (a 160 ms fade and a 2 px rise). */
export const arrivedClass = css.arrived
