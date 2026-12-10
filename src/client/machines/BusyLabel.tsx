/**
 * A button's words that keep its width when it goes busy: the idle word, or a
 * spinner and the busy word; the other one is reserved, unseen (`data-alt`),
 * so the button never jumps.
 */
import type { ReactNode } from 'react'
import { StatusDot } from '../ui/StatusDot.tsx'
import css from './terminal.module.css'

/** Called as a function (`{busyLabel(…)}`), so the button's own text stays its text. */
export function busyLabel(busy: boolean, idle: string, working: string): ReactNode {
  return (
    <span className={css.busyLabel} data-busy={busy || undefined} data-alt={busy ? idle : `${working}…`}>
      <span className={css.busyText}>{busy ? <><StatusDot state="ongoing" size={12} />{`${working}…`}</> : idle}</span>
    </span>
  )
}
