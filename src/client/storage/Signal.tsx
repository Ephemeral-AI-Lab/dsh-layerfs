import type { ReactNode } from 'react'
import { HoverCard, IconInfoOutlineRegular, IconWarningOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import { StatusDot } from '../ui/StatusDot.tsx'
import css from './Signal.module.css'

export type SignalState = 'ok' | 'warning' | 'error' | 'idle' | 'ongoing'

export function Signal({ state, title, anchorText, detail, action, size = 12, label, fid, dot = false }: {
  state: SignalState
  /** The state in a few words (also the button's accessible name unless `label` names it). */
  title: string
  /** Optional visible text for the anchor button when different from the hover card title. */
  anchorText?: ReactNode
  /** Explicitly opt into a compact icon trigger instead of inline anchor text. */
  dot?: boolean | undefined
  /** The button's accessible name when it says more than `title` (the reason read after the word). */
  label?: string | undefined
  /** A focus key the page restores focus by (`data-fid`). */
  fid?: string | undefined
  /** The longer reason, usually LayerFS's own words. */
  detail?: ReactNode
  /** The fix, as a button inside the hover card. */
  action?: ReactNode
  size?: number
}): ReactNode {
  const iconOnly = dot && anchorText === undefined
  const Icon = state === 'warning' || state === 'error' ? IconWarningOutlineRegular : IconInfoOutlineRegular
  return (
    <span className={css.root} onClick={(e) => e.stopPropagation()}>
      <HoverCard inline fitContent openDelayMs={120}
        anchor={(
          <button type="button" className={css.signal} data-state={state} data-dot={iconOnly ? '' : undefined} aria-label={label ?? title} data-fid={fid}>
            {iconOnly && state === 'ongoing' ? <StatusDot state="ongoing" size={size} />
              : iconOnly ? <Icon size={size} /> : anchorText ?? title}
          </button>
        )}
        content={(
          <span className={css.body}>
            <span className={css.title} data-state={state}>{title}</span>
            {detail ? <span className={css.detail}>{detail}</span> : null}
            {action ? <span className={css.action}>{action}</span> : null}
          </span>
        )} />
    </span>
  )
}
