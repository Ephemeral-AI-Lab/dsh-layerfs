/**
 * The one progress bar (docs/specs/progress-and-stop.md §1): a 4 px track whose
 * fill slides in from the left. `percent` is the measured share when LayerFS
 * reports bytes or the steps are known; `sweep` runs a light band along the
 * track while nothing in the current step is measurable (over `fill`, the share
 * already done); `muted` greys it while a Stop is on its way. Every view of a
 * long operation draws this bar and nothing else (`role="progressbar"`); one
 * without a `label` is decoration beside words that say the same (aria-hidden).
 */
import type { CSSProperties, ReactNode } from 'react'
import clsx from 'clsx'
import css from './ProgressBar.module.css'

export interface ProgressBarProps {
  /** Whole percent when it can be told, else null. */
  percent: number | null
  /** What the bar fills, percent: `percent` when left out (0 while it is null). */
  fill?: number | undefined
  /** The band sweeps the track: nothing in the current step is measurable. Default: while `percent` is null. */
  sweep?: boolean | undefined
  /** A Stop was asked: the fill greys and the band stops. */
  muted?: boolean | undefined
  /** What it measures, for assistive technology; none: decoration (aria-hidden). */
  label?: string | undefined
  className?: string | undefined
}

export function ProgressBar({ percent, fill, sweep, muted, label, className }: ProgressBarProps): ReactNode {
  const value = Math.max(0, Math.min(100, fill ?? percent ?? 0))
  const sweeping = (sweep ?? percent === null) && !muted
  const style = { ['--lfs-fill' as string]: value / 100 } as CSSProperties
  const aria = label
    ? { role: 'progressbar', 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': percent ?? undefined }
    : { 'aria-hidden': true }
  return (
    <span className={clsx(css.bar, className)} data-progress-bar="" data-sweep={sweeping || undefined} data-muted={muted || undefined} {...aria}>
      <span className={css.fill} style={style} />
    </span>
  )
}
