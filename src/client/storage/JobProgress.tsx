/** A Storage job on its Store: what it does, its step, bytes and a bar; how it ended, with Retry and Dismiss. */
import { useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
import { StatusDot } from '../ui/StatusDot.tsx'
import { ago, bytes, when } from '../files/format.ts'
import type { Translate } from '../files/types.ts'
import type { StorageT } from './locale.ts'
import { Collapse, useLeave } from '../ui/motion-kit.tsx'
import { doingWords, elapsedWords, stopBlocked, stopTip, endedWords, failedAt, holderTab, inUseLine, jobEnd, jobPercent, jobStepWords, kindWords, movePushFailed, placeWords, stepStartedAt, stepsOf, stepWords, waitWords } from './model.ts'
import type { StorageJob, StoreRow } from './types.ts'
import { ExplainedButton, FixAction, FixContext, resolveFix } from '../ui/index.tsx'
import { refusalLabels } from './parts.tsx'
import { useMachinesMaybe, type MachinesContext } from '../machines/context.tsx'
import type { MachineSandbox as Sandbox } from '../machines/model.ts'
import { ProgressBar } from '../ui/ProgressBar.tsx'
import css from './Storage.module.css'
import { UpgradePanel } from './UpgradePanel.tsx'

type JobPanelProps = {
  job: StorageJob, t: StorageT, compact?: boolean, onRetry?: (() => void) | undefined, onDismiss?: (() => void) | undefined
  /** An upgrade's Cancel (SIGTERM to its CLI; the reply decides) and its Check after an unknown end (#804). */
  onStop?: (() => Promise<unknown> | void) | undefined
  onCheck?: (() => Promise<unknown> | void) | undefined
  /** Words in place of "Backing up to <bucket>" (the bucket page names the Store). */
  label?: string | undefined
}

/** A clock that ticks once a second while `on` (a running job's step time). */
export function useSecond(on: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!on) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [on])
  return on ? Math.max(now, Date.now() - 1000) : now
}

/** Bytes a second over the last few seconds of the current step's samples; null until there are two seconds of them. */
export function useRate(j: { id: string, half?: string | null, phase: string | null, done: number | null, total: number | null, ended: number | null }): number | null {
  const key = `${j.id}:${j.half ?? ''}:${j.phase ?? ''}`
  const samples = useRef<{ key: string, list: { at: number, done: number }[] }>({ key, list: [] })
  if (samples.current.key !== key) samples.current = { key, list: [] }
  const list = samples.current.list
  if (!j.ended && typeof j.done === 'number' && j.total && list.at(-1)?.done !== j.done) {
    list.push({ at: Date.now(), done: j.done })
    // the last eight seconds, and never fewer than two samples
    while (list.length > 2 && list.at(-1)!.at - list[0]!.at > 8000) list.shift()
  }
  const first = list[0], last = list.at(-1)
  if (!first || !last || last.at - first.at < 2000 || last.done <= first.done) return null
  return (last.done - first.done) / ((last.at - first.at) / 1000)
}

/** A job on its Store; where the page knows the Sandboxes (the Machines context), an in-use refusal names what holds the Store. */
export function JobPanel(props: JobPanelProps): ReactNode {
  // an upgrade has its own panel: a phase stepper, elapsed time and Cancel, then one signal for how it ended
  if (props.job.kind === 'upgrade') return <UpgradePanel {...props} />
  const mc = useMachinesMaybe()
  return mc ? <FleetJobPanel {...props} mc={mc} /> : <JobPanelView {...props} sandboxes={[]} />
}

function FleetJobPanel({ mc, ...props }: JobPanelProps & { mc: MachinesContext }): ReactNode {
  const sandboxes = mc.useMachines((s) => (s.data?.available ? s.data.sandboxes : NONE))
  return <JobPanelView {...props} sandboxes={sandboxes} onOpen={mc.openStorageTab} />
}

const NONE: readonly Sandbox[] = []

function JobPanelView({ job: j, t, compact, onRetry, onStop, onDismiss: dismissNow, sandboxes, onOpen, label: named }: JobPanelProps & { sandboxes: readonly Sandbox[], onOpen?: (id: string) => void }): ReactNode {
  const fixes = useContext(FixContext)
  // Dismiss folds the banner away first (ui/motion-kit.tsx), then drops it
  const [leaving, onDismiss] = useLeave(dismissNow)
  const running = !j.ended
  // a Stop LayerFS honoured is its own end: nothing changed, nothing to retry
  const stopped = !!j.ended && j.outcome === 'stopped'
  const failed = !!j.ended && !stopped && (!!j.error || j.outcome === 'failed' || j.outcome === 'unknown' || j.outcome === 'interrupted')
  const steps = stepsOf(j)
  const at = Math.max(0, steps.findIndex((s) => s.state === 'now' || s.state === 'failed')) + 1
  const pct = jobPercent(j)
  // still waiting its turn: say why, with a still, empty bar (nothing has started)
  const waiting = !j.ended ? waitWords(j.waiting, t) : null
  const stepText = waiting ?? (j.kind === 'move'
    ? t(j.half === 'push' ? 'jobMovePushStep' : 'jobMovePullStep', { at, of: steps.length, step: stepWords(j.phase, t) })
    : t('jobStep', { at, of: steps.length, step: jobStepWords(j, t) }))
  const bytesText = waiting ? null : j.total ? t('jobBytes', { done: bytes(j.done ?? 0), total: bytes(j.total) }) : null
  // a step with bytes: its speed and the time it has left; a step without (a snapshot): how long it has run, and the bar sweeps
  const tick = useSecond(running)
  const rate = useRate(j)
  const left = rate && j.total ? ((j.total - (j.done ?? 0)) / rate) * 1000 : null
  const paceText = running && rate ? [t('jobRate', { rate: bytes(rate) }), left !== null && left >= 1000 ? t('jobLeft', { time: elapsedWords(left) }) : null].filter(Boolean).join(' · ') : null
  const busyStep = running && !j.total && !waiting
  const stepTime = busyStep && j.phase ? t('jobStepTime', { time: elapsedWords(tick - stepStartedAt(j)) }) : null
  // the same tip and one action as Home's notice (UI pass 3 F10): the fix where the page runs it, else Open <holder> while in use, else Retry
  const { holders: [holder], tip } = jobEnd(j, sandboxes, t, fixes ? (line) => fixes.tip(line) : undefined)
  const resolved = failed && fixes ? resolveFix(fixes, j.error?.fix) : null
  const pushOnlyRetry = movePushFailed(j)
  const action = !failed ? null
    : resolved?.fix && fixes ? <FixAction line={resolved.line} fix={resolved.fix} runner={fixes} labels={refusalLabels(t)} />
      : holder && onOpen ? <Button variant="outline" size="sm" onClick={() => onOpen(holderTab(holder))}>{t('jobOpenSandbox', { name: holder.name })}</Button>
        : onRetry ? (
          <Button variant="outline" size="sm" title={pushOnlyRetry ? t('jobRetryPushTip', { place: placeWords(j.target) }) : undefined} onClick={onRetry}>
            {t(pushOnlyRetry ? 'jobRetryPush' : 'jobRetry')}
          </Button>
        ) : null
  // Stop on a running job (an upgrade's Cancel is its own panel): LayerFS stops at its next safe point (the button waits for its answer)
  const [asking, setAsking] = useState(false)
  const stopping = running && (!!j.stopping || asking)
  const stopWhy = stopBlocked(j, t)
  const stop = () => {
    if (!onStop || stopping || stopWhy) return
    setAsking(true)
    void Promise.resolve(onStop()).catch(() => {}).finally(() => setAsking(false))
  }
  const stopButton = running && onStop && j.kind !== 'upgrade' ? (
    <ExplainedButton variant="outline" size="sm" disabled={stopping || stopWhy !== null} disabledReason={stopWhy ?? undefined}
      title={stopWhy ? undefined : stopTip(j, t)} data-job-stop={stopping ? 'stopping' : stopWhy ? 'blocked' : 'ready'} onClick={stop}>
      {stopping ? t('upgradeStopping') : t('jobStop')}
    </ExplainedButton>
  ) : null
  const label = named && !(j.ended && j.outcome === 'stopped') ? named : running ? doingWords(j, t) : endedWords(j, t, bytes)
  const heldBy = failed ? inUseLine(j, t, failedAt(j.ended)) : null
  return (
    <Collapse leaving={leaving}>
    <div className={css.job} data-state={running ? 'running' : failed ? 'failed' : stopped ? 'stopped' : 'done'} data-compact={compact || undefined} role="status">
      <div className={css.jobLine}>
        <StatusDot state={running ? 'ongoing' : failed ? 'error' : stopped ? 'idle' : 'done'} size={running ? 13 : 10} />
        {/* how it ended is the word; what holds the Store, LayerFS's code, words and fix are its tip (UI pass 3 F10: no raw refusal under it) */}
        <span className={css.jobTitle} title={tip ?? (compact ? label : undefined)}>{label}</span>
        {running && !compact ? <span className={css.jobMeta}>{stepText}</span> : null}
        {running && !compact && bytesText ? <span className={css.jobMeta}>{bytesText}</span> : null}
        {running && !compact && (paceText ?? stepTime) ? <span className={css.jobMeta} data-job-pace="">{paceText ?? stepTime}</span> : null}
        <span className={css.jobEnd}>
          {running && !waiting ? <span className={css.jobPct}>{`${pct}%`}</span> : null}
          {stopButton}
          {action}
          {!running && onDismiss ? <Button variant="ghost" size="sm" onClick={onDismiss}>{t('dismiss')}</Button> : null}
        </span>
      </div>
      {running && compact ? (
        <div className={css.jobCompactMeta} title={[stepText, bytesText, paceText ?? stepTime].filter(Boolean).join(' · ')}>
          <span>{stepText}</span>
          {bytesText ? <span>{bytesText}</span> : null}
          {paceText ?? stepTime ? <span data-job-pace="">{paceText ?? stepTime}</span> : null}
        </div>
      ) : null}
      {running ? <ProgressBar percent={pct} sweep={busyStep} label={label} /> : null}
      {/* no running Sandbox explains an in-use refusal: its own holders, in words (UI pass 2026-12-10) */}
      {failed && !holder && !compact && heldBy ? <div className={css.jobCompactMeta} data-job-held-by>{heldBy}</div> : null}
    </div>
    </Collapse>
  )
}

/** An operation another client runs on the Store (store.list's `op`). */
export function OpPanel({ store, t, compact }: { store: StoreRow, t: StorageT, compact?: boolean }): ReactNode {
  if (!store.op) return null
  const label = t('opRunning', { op: `${store.op.name} · ${store.op.phase}` })
  return (
    <div className={css.job} data-state="running" data-compact={compact || undefined} role="status">
      <div className={css.jobLine}>
        <StatusDot state="ongoing" size={compact ? 11 : 13} />
        <span className={css.jobTitle} title={label}>{label}</span>
      </div>
    </div>
  )
}

/** This session's jobs on a Store, newest first. */
export function JobList({ jobs, t, now }: { jobs: readonly StorageJob[], t: StorageT, now: number }): ReactNode {
  return (
    <ul className={css.rows}>
      {jobs.map((j) => (
        <li key={j.id} className={css.row}>
          <StatusDot state={!j.ended ? 'ongoing' : j.error ? 'error' : 'done'} size={!j.ended ? 13 : 10} />
          <span className={css.rowMain}>
            <span className={css.rowTitle}>{j.ended ? endedWords(j, t, bytes) : doingWords(j, t)}</span>
            <span className={css.rowSub}>{kindWords(j.kind, t)} {j.target} · <span title={when(j.ended ?? j.started)}>{ago(j.ended ?? j.started, now, t as Translate)}</span></span>
          </span>
        </li>
      ))}
    </ul>
  )
}
