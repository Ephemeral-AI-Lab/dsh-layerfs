/**
 * An Add project (project init) job as a card, the same shape as a Store
 * job's (JobProgress.tsx): what it does, its step, bytes, speed and time left
 * while it copies to a machine, how long the current step has run while it
 * imports (LayerFS counts no bytes there: the bar sweeps), and Stop. Once
 * ended: what it added, its size and time, and Open; or that it stopped and
 * added nothing; or LayerFS's refusal.
 */
import { useState, type ReactNode } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
import { StatusDot } from '../ui/StatusDot.tsx'
import { ExplainedButton } from '../ui/index.tsx'
import { bytes } from '../files/format.ts'
import type { LayerfsApi } from '../api.ts'
import type { StorageT } from './locale.ts'
import { elapsedWords, waitWords } from './model.ts'
import { dismissInit, initPercent, initRunning, initProject, initStepAt, initStoppable, INIT_NO_STOP, stopInit } from './inits.ts'
import { useRate, useSecond } from './JobProgress.tsx'
import { StopIcon } from './StopIcon.tsx'
import type { ProjectInitJob } from './types.ts'
import { ProgressBar } from '../ui/ProgressBar.tsx'
import css from './Storage.module.css'

const STEPS_LOCAL = ['check', 'install', 'record'] as const
const STEPS_REMOTE = ['check', 'send', 'install', 'record'] as const

export interface InitPanelProps {
  api: LayerfsApi
  job: ProjectInitJob
  t: StorageT
  /** One line, for a row or a list (Home, the nav). */
  compact?: boolean
  /** Name the Store too ("Adding web to shop"). */
  showStore?: boolean
  /** The Store is on another machine: the folder is copied there first (a `send` step). */
  remote?: boolean
  onOpen?: ((project: string) => void) | undefined
}

/** The step words, and where it is among the steps. */
export function initStepText(j: ProjectInitJob, t: StorageT, remote?: boolean): string {
  const steps: readonly string[] = remote || j.phases?.some((p) => p.phase === 'send') ? STEPS_REMOTE : STEPS_LOCAL
  const at = Math.max(0, steps.indexOf(j.step)) + 1
  const key = `initStep_${steps.includes(j.step) ? j.step : 'check'}` as 'initStep_check'
  return t('initStepOf', { at, of: steps.length, step: t(key) })
}

/** How it ended, in words. */
export function initEndWords(j: ProjectInitJob, t: StorageT): string {
  const name = initProject(j)
  if (j.outcome === 'stopped') return t('initStopped', { name })
  if (j.outcome !== 'succeeded') return t('initFailed', { name })
  const time = elapsedWords((j.ended ?? j.started) - j.started)
  return typeof j.size === 'number' ? t('initAdded', { name, size: bytes(j.size), time }) : t('initAddedNoSize', { name, time })
}

export function InitPanel({ api, job: j, t, compact, showStore, remote, onOpen }: InitPanelProps): ReactNode {
  const running = !j.ended
  const stopped = j.outcome === 'stopped'
  const failed = !!j.ended && !stopped && j.outcome !== 'succeeded'
  const name = initProject(j)
  const tick = useSecond(running)
  const p = j.progress
  // still waiting its turn: why, with a still, empty bar (nothing has started)
  const waiting = running ? waitWords(j.waiting, t) : null
  const sending = running && !waiting && j.step === 'send' && !!p?.total
  const rate = useRate({ id: j.id, phase: j.step, done: sending ? p!.done : null, total: sending ? p!.total : null, ended: j.ended })
  const left = rate && sending ? ((p!.total! - (p!.done ?? 0)) / rate) * 1000 : null
  const bytesText = sending ? t('jobBytes', { done: bytes(p!.done ?? 0), total: bytes(p!.total!) }) : null
  const paceText = sending && rate ? [t('jobRate', { rate: bytes(rate) }), left !== null && left >= 1000 ? t('jobLeft', { time: elapsedWords(left) }) : null].filter(Boolean).join(' · ') : null
  const stepTime = running && !sending && !waiting ? t('jobStepTime', { time: elapsedWords(tick - initStepAt(j)) }) : null
  const pct = waiting ? null : initPercent(j)
  // past a send the copy's share stays filled while install sweeps
  const fill = pct ?? (j.phases?.some((x) => x.phase === 'send') ? 66 : 0)
  const stepText = running ? waiting ?? initStepText(j, t, remote) : null
  const label = running ? t(showStore ? 'initAddingTo' : 'initAdding', { name, store: j.store }) : initEndWords(j, t)
  const blocked = running && INIT_NO_STOP.includes(j.step) ? t('initStopRecording') : null
  const stop = () => stopInit(api, j.id)
  const tip = failed ? [j.error?.message, j.error?.fix].filter(Boolean).join('\n') || undefined : undefined
  const meta = [stepText, bytesText, paceText ?? stepTime].filter(Boolean) as string[]
  return (
    <div className={css.job} data-state={running ? 'running' : failed ? 'failed' : stopped ? 'stopped' : 'done'} data-compact={compact || undefined} role="status" data-init-job={j.name}>
      <div className={css.jobLine}>
        <StatusDot state={running ? 'ongoing' : failed ? 'error' : stopped ? 'idle' : 'done'} size={running && !compact ? 13 : 10} />
        <span className={css.jobTitle} title={tip ?? (compact ? [label, ...meta].join(' · ') : undefined)}>{label}</span>
        {running && !compact ? meta.map((m, i) => <span key={i} className={css.jobMeta} data-job-pace={i === meta.length - 1 ? '' : undefined}>{m}</span>) : null}
        <span className={css.jobEnd}>
          {running && pct !== null ? <span className={css.jobPct}>{`${pct}%`}</span> : null}
          {running && compact ? (
            <StopIcon label={t('initStopTitle', { name })} blocked={blocked} stopping={!!j.stopping} stoppingLabel={t('upgradeStopping')} onStop={stop} />
          ) : running ? (
            <ExplainedButton variant="outline" size="sm" disabled={!!j.stopping || !initStoppable(j)} disabledReason={blocked ?? undefined}
              title={blocked ? undefined : t('initStopTip')} data-job-stop={j.stopping ? 'stopping' : blocked ? 'blocked' : 'ready'} onClick={() => { void stop().catch(() => {}) }}>
              {j.stopping ? t('upgradeStopping') : t('jobStop')}
            </ExplainedButton>
          ) : null}
          {!running && j.outcome === 'succeeded' && onOpen ? <Button variant="outline" size="sm" onClick={() => onOpen(j.name)}>{t('initOpen')}</Button> : null}
          {!running ? <Button variant="ghost" size="sm" onClick={() => dismissInit(api, j.id)}>{t('dismiss')}</Button> : null}
        </span>
      </div>
      {running && compact ? <div className={css.jobCompactMeta} title={meta.join(' · ')}>{meta.map((m, i) => <span key={i}>{m}</span>)}</div> : null}
      {failed && !compact && j.error?.message ? <div className={css.jobCompactMeta}>{j.error.message}</div> : null}
      {running ? <ProgressBar percent={pct} fill={fill} sweep={pct === null && !waiting} label={label} /> : null}
    </div>
  )
}

/** Running rows a list shows before "Show all". */
export const LIST_MAX = 3

/**
 * Several Add projects at once, as one compact panel instead of a card each
 * (cards pushed Home's sections down): a head line (how many, how many wait,
 * Show all, Clear), one line per running job (name, step, bar, percent, Stop),
 * at most {@link LIST_MAX} until expanded, a line per failed one (its reason
 * on hover, Dismiss), and the finished and stopped ones folded into one
 * count. One job keeps its own card ({@link InitPanel}).
 */
export function InitList({ api, jobs, t, showStore, remote, onOpen }: { api: LayerfsApi, jobs: readonly ProjectInitJob[], t: StorageT, showStore?: boolean, remote?: boolean, onOpen?: (project: string) => void }): ReactNode {
  const [open, setOpen] = useState(false)
  if (!jobs.length) return null
  if (jobs.length === 1) return <InitPanel api={api} job={jobs[0]!} t={t} compact={showStore} showStore={showStore} remote={remote} onOpen={onOpen} />
  // oldest running first: the ones under way lead, those still waiting follow
  const running = jobs.filter(initRunning).sort((a, b) => Number(!!a.waiting) - Number(!!b.waiting) || a.started - b.started)
  const failed = jobs.filter((j) => j.ended && j.outcome !== 'succeeded' && j.outcome !== 'stopped')
  const added = jobs.filter((j) => j.ended && j.outcome === 'succeeded')
  const stopped = jobs.filter((j) => j.ended && j.outcome === 'stopped')
  const waiting = running.filter((j) => j.waiting).length
  const shown = open ? running : running.slice(0, LIST_MAX)
  const ended = [...added, ...stopped, ...failed]
  const summary = [added.length ? t('initListAdded', { n: added.length }) : null, stopped.length ? t('initListStopped', { n: stopped.length }) : null].filter(Boolean).join(' · ')
  return (
    <div className={css.initList} role="group" aria-label={t('initListLabel')} data-init-list={running.length}>
      <div className={css.initListHead}>
        {running.length ? <StatusDot state="ongoing" size={10} /> : null}
        <span className={css.initListTitle}>{running.length ? t('initListAdding', { n: running.length }) : t('initListDone')}</span>
        {waiting ? <span className={css.jobMeta}>{t('initListWaiting', { n: waiting })}</span> : null}
        {summary ? <span className={css.jobMeta} title={[...added, ...stopped].map((j) => initEndWords(j, t)).join('\n')}>{summary}</span> : null}
        <span className={css.jobEnd}>
          {running.length > LIST_MAX ? (
            <Button variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? t('initListFewer') : t('initListMore', { n: running.length })}</Button>
          ) : null}
          {ended.length ? <Button variant="ghost" size="sm" onClick={() => { for (const j of ended) dismissInit(api, j.id) }}>{t('initListClear')}</Button> : null}
        </span>
      </div>
      {shown.length || failed.length ? (
        <ul className={css.initRows}>
          {shown.map((j) => <InitRow key={j.id} api={api} job={j} t={t} showStore={showStore} remote={remote} />)}
          {failed.map((j) => <InitRow key={j.id} api={api} job={j} t={t} showStore={showStore} remote={remote} />)}
        </ul>
      ) : null}
    </div>
  )
}

/** One job of {@link InitList}: a single line. */
function InitRow({ api, job: j, t, showStore, remote }: { api: LayerfsApi, job: ProjectInitJob, t: StorageT, showStore?: boolean | undefined, remote?: boolean | undefined }): ReactNode {
  const running = !j.ended
  const name = initProject(j)
  const waiting = running ? waitWords(j.waiting, t) : null
  const p = j.progress
  const sending = running && !waiting && j.step === 'send' && !!p?.total
  const pct = waiting ? null : initPercent(j)
  const fill = pct ?? (j.phases?.some((x) => x.phase === 'send') ? 66 : 0)
  const status = !running ? initEndWords(j, t)
    : waiting ?? [initStepText(j, t, remote), sending ? t('jobBytes', { done: bytes(p!.done ?? 0), total: bytes(p!.total!) }) : null].filter(Boolean).join(' · ')
  const blocked = running && INIT_NO_STOP.includes(j.step) ? t('initStopRecording') : null
  const tip = !running ? [j.error?.message, j.error?.fix].filter(Boolean).join('\n') || undefined : status
  return (
    <li className={css.initRow} data-init-job={j.name} data-state={running ? 'running' : 'failed'} role="status">
      <span className={css.initRowName} title={showStore ? `${name} · ${j.store}` : name}>
        {name}{showStore ? <span className={css.initRowStore}>{j.store}</span> : null}
      </span>
      <span className={css.initRowStatus} title={tip}>{status}</span>
      {running ? (
        <span className={css.initRowBar}><ProgressBar percent={pct} fill={fill} sweep={pct === null && !waiting} label={name} /></span>
      ) : <span />}
      <span className={css.jobPct}>{running ? (waiting ? t('jobWaiting') : pct !== null ? `${pct}%` : '') : ''}</span>
      {running ? (
        <StopIcon label={t('initStopTitle', { name })} blocked={blocked} stopping={!!j.stopping} stoppingLabel={t('upgradeStopping')} onStop={() => stopInit(api, j.id)} />
      ) : (
        <Button variant="ghost" size="sm" onClick={() => dismissInit(api, j.id)}>{t('dismiss')}</Button>
      )}
    </li>
  )
}
