/**
 * A synchronous host call's progress (docs/specs/progress-and-stop.md §1, §3B,
 * §3C), in the dialog or row that started it: nothing for the first second;
 * then the one bar (a sweep while nothing is measurable; images done of images
 * chosen in a run of several), the step in words, the elapsed time, and the
 * Stop beside the bar: ready while the call waits its turn or between a run's
 * calls; greyed with why once LayerFS runs it with nothing after it;
 * "Stopping…" once asked, until the answer comes.
 */
import type { ReactNode } from 'react'
import clsx from 'clsx'
import type { LayerfsApi } from '../api.ts'
import { useSecond } from '../storage/JobProgress.tsx'
import { elapsedWords } from '../storage/model.ts'
import { StopIcon } from '../storage/StopIcon.tsx'
import { ProgressBar } from './ProgressBar.tsx'
import { hostCallBlocked, stopHostCall, type HostCallState } from './host-call.ts'
import css from './CallProgress.module.css'

/** The words a view gives, from its own locale. */
export interface CallWords {
  /** While the call waits its turn. */
  waiting: string
  /** The Stop's name and tip ("Stop saving the settings of docker"). */
  stop: string
  stopping: string
  /** Why it can't stop once LayerFS runs it. */
  cantStop: string
  /** "{time} elapsed". */
  elapsed: (time: string) => string
}

/** Busy this long before anything shows: a call that answers at once draws nothing. */
export const CALL_SHOW_MS = 1000

export function CallProgress({ api, call: hc, step, words, className }: { api: LayerfsApi, call: HostCallState, /** The step in words ("Checking the connection…"). */ step: string, words: CallWords, className?: string | undefined }): ReactNode {
  const now = useSecond(hc.id !== null)
  if (!hc.id || hc.began === null || now - hc.began < CALL_SHOW_MS) return null
  const id = hc.id, c = hc.call
  const p = c?.progress && c.progress.total > 1 ? c.progress : null
  const percent = p ? Math.round((p.done / p.total) * 100) : null
  const stopping = !!c?.stopping
  return (
    <div className={clsx(css.call, className)} data-host-call={c?.kind ?? 'pending'} data-call-waiting={c?.waiting ? '' : undefined}>
      <div className={css.line}>
        <ProgressBar className={css.bar} percent={percent} sweep={percent === null || !!c?.running} muted={stopping} label={step} />
        <StopIcon label={words.stop} blocked={hostCallBlocked(c) ? words.cantStop : null} stopping={stopping} stoppingLabel={words.stopping} onStop={() => stopHostCall(api, id)} />
      </div>
      <span className={css.words} role="status">{c?.waiting ? words.waiting : step} · {words.elapsed(elapsedWords(now - hc.began))}</span>
    </div>
  )
}
