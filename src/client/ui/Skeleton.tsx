/**
 * Placeholders while a list or card loads: quiet bars in the shape of what
 * will come, instead of a "Loading…" line. They carry the read's words for
 * assistive technology (role=status) and shimmer only without reduced motion.
 */
import type { CSSProperties, ReactNode } from 'react'
import clsx from 'clsx'
import css from './skeleton.module.css'

/** One bar (`width` in px or a CSS length). */
export function SkeletonBar({ width, height = 10, className }: { width?: number | string, height?: number, className?: string }): ReactNode {
  return <span className={clsx(css.bar, className)} style={{ width: typeof width === 'number' ? `${width}px` : width, height } as CSSProperties} aria-hidden="true" />
}

/** A few rows of a list: a mark, a name and a figure at the end, each row a little shorter. */
export function SkeletonRows({ rows = 3, label, className }: { rows?: number, label: string, className?: string }): ReactNode {
  return (
    <div className={clsx(css.rows, className)} role="status" aria-label={label}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className={css.row}>
          <SkeletonBar width={12} height={12} />
          <SkeletonBar width={`${62 - i * 12}%`} />
          <SkeletonBar width={44} className={css.end} />
        </div>
      ))}
    </div>
  )
}

/** A table's rows while it loads: `columns` bars per row, first one wide. */
export function SkeletonTable({ rows = 4, columns = 4, label, className }: { rows?: number, columns?: number, label: string, className?: string }): ReactNode {
  return (
    <div className={clsx(css.table, className)} role="status" aria-label={label}>
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className={css.tableRow} style={{ '--sk-cols': columns } as CSSProperties}>
          <span className={css.lead}>
            <SkeletonBar width={22} height={22} />
            <span className={css.stack}><SkeletonBar width={`${70 - (r % 3) * 14}%`} /><SkeletonBar width="38%" height={8} /></span>
          </span>
          {Array.from({ length: columns - 1 }, (_, c) => <SkeletonBar key={c} width={`${48 + ((r + c) % 3) * 12}%`} />)}
        </div>
      ))}
    </div>
  )
}
