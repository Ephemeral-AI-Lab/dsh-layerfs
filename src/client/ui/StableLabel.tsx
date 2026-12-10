/**
 * A button's words that never change its width: every state's words (with
 * their own mark) share one grid cell and the widest sets the size, so
 * Check → Checking… → Checked, or Copy → Copied, never makes the row jump.
 */
import type { ReactNode } from 'react'
import css from './ui.module.css'

export function StableLabel({ states, shown }: { states: Readonly<Record<string, ReactNode>>, shown: string }): ReactNode {
  return (
    <span className={css.busyLabel}>
      {Object.entries(states).map(([key, node]) => (
        <span key={key} aria-hidden={key !== shown || undefined} data-shown={key === shown || undefined}>{node}</span>
      ))}
    </span>
  )
}
