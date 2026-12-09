/** The Usage card's row, shared by the machine and Sandbox Overviews (Overview.tsx, SandboxOverview.tsx). */
import type { ReactNode } from 'react'
import css from './machines.module.css'

/**
 * One row of the Usage card: its label (with what it is of as the tip), the
 * figure, a bar and what is under it, then the figure's context at the end.
 */
export function Row({ label, aside, value, bar, below, context, ...data }: { label: string, aside?: string | null, value: ReactNode, bar?: ReactNode, below?: ReactNode, context?: ReactNode } & Record<`data-${string}`, string | undefined>): ReactNode {
  return (
    <div className={css.muRow} {...data}>
      <span className={css.muLabel} title={aside ? `${label} · ${aside}` : undefined}>{label}</span>
      <span className={css.muValue}>{value}</span>
      <span className={css.muBar}>{bar}{below ? <span className={css.muBelow}>{below}</span> : null}</span>
      <span className={css.muContext}>{context}</span>
    </div>
  )
}
