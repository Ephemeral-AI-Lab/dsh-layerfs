/**
 * The Stop beside a progress bar (a Home row, the nav chip, an Add project
 * line): a small icon button that asks the host to stop the job and waits for
 * its answer. Disabled with the reason as its tip past the job's point of no
 * return; "Stopping…" once asked, until the job ends.
 */
import { useState, type ReactNode } from 'react'
import { IconStopFillRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import css from './StopIcon.module.css'

export interface StopIconProps {
  /** What it stops, as its name and tip ("Stop the backup of ex378"). */
  label: string
  /** Why it can't stop now (past the point of no return), else null. */
  blocked: string | null
  /** The job already has a Stop on its way (`stopping`). */
  stopping: boolean
  /** Its tip while stopping. */
  stoppingLabel: string
  onStop: () => Promise<unknown> | void
}

export function StopIcon({ label, blocked, stopping, stoppingLabel, onStop }: StopIconProps): ReactNode {
  const [asking, setAsking] = useState(false)
  const busy = stopping || asking
  const tip = busy ? stoppingLabel : blocked ?? label
  return (
    <button type="button" className={css.stop} disabled={busy || blocked !== null} aria-label={tip} title={tip}
      data-job-stop={busy ? 'stopping' : blocked ? 'blocked' : 'ready'}
      onClick={(e) => {
        // rows open their page on a click: the Stop is its own press
        e.stopPropagation()
        if (busy || blocked) return
        setAsking(true)
        void Promise.resolve(onStop()).catch(() => {}).finally(() => setAsking(false))
      }}>
      <IconStopFillRegular size={12} />
    </button>
  )
}
