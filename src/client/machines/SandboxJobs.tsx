/**
 * A Sandbox create's and a Sandbox remove's progress line
 * (docs/specs/progress-and-stop.md §1, §3A): the one bar (`ProgressBar`: the
 * copy's measured share while it reports bytes, a sweep otherwise, muted while
 * stopping), the step in words with its elapsed time, and its Stop (`StopIcon`:
 * greyed with the reason past the point of no return, "Stopping…" once asked).
 * The Sandbox lists' rows, the Machines board's create rows, the New Sandbox
 * dialog and the Delete dialog draw these; the job is the host's, so every view
 * shows the same one and a Stop from any of them stops it.
 */
import type { ReactNode } from 'react'
import { createStopBlocked } from '../../shared/sandbox-jobs.ts'
import { useSecond } from '../storage/JobProgress.tsx'
import { StopIcon } from '../storage/StopIcon.tsx'
import { elapsedWords } from '../storage/model.ts'
import { ProgressBar } from '../ui/ProgressBar.tsx'
import type { Translate } from './context.tsx'
import { phaseShare, phaseWords } from './images.ts'
import type { Creation } from './model.ts'
import { removalPercent, removalStopBlocked, type SandboxRemoval } from './sandbox-removes.ts'
import css from './sandbox-jobs.module.css'

type Wait = { lane: string, running: number } | { store: string } | null | undefined

/** Why a job waits its turn, in words; null once it runs. */
export function waitWords(w: Wait, t: Translate): string | null {
  if (!w) return null
  return 'store' in w ? t('jobWaitStore', { store: w.store }) : t('jobWaitLane', { n: String(w.running) })
}

/** A create's bar: the copy's (or unpack's) measured share while it reports bytes, else none (the bar sweeps). */
export function creationBar(c: Pick<Creation, 'phase' | 'done' | 'total' | 'waiting'>): number | null {
  const share = c.waiting ? null : phaseShare(c)
  return share === null ? null : Math.floor(share * 100)
}

/** Why a create's Stop is greyed now (the locale key), or null while it can stop. */
export function creationStopKey(c: Pick<Creation, 'phase' | 'spawned' | 'signalStop'>): 'sbStopStart' | 'sbStopMount' | 'jobStopPast' | 'jobStopRunning' | null {
  const why = createStopBlocked(c.phase)
  if (why) return why === 'start' ? 'sbStopStart' : why === 'mount' ? 'sbStopMount' : 'jobStopPast'
  // its CLI runs and this LayerFS build stops sandbox.create only while it waits its turn
  return c.spawned && !c.signalStop && c.phase !== 'machine' ? 'jobStopRunning' : null
}

/** A remove's step in words: why it waits, else its phase. */
export function removalStepWords(r: Pick<SandboxRemoval, 'step' | 'waiting'>, t: Translate): string {
  return waitWords(r.waiting, t) ?? t(r.step === 'cancel' ? 'sbRemoveCancel' : r.step === 'stop' ? 'sbRemoveStop' : r.step === 'delete' ? 'sbRemoveDelete' : 'sbRemoveQueued')
}

/** How a remove ended, in words (the nav chip's and a list's ended line). */
export function removalEndWords(r: SandboxRemoval, t: Translate): string {
  if (r.outcome === 'stopped') return t('sbRemoveStopped', { name: r.name })
  if (r.outcome === 'succeeded') return t('sbRemoveDone', { name: r.name })
  return t('sbRemoveFailed', { name: r.name, reason: r.error?.message ?? r.error?.code ?? '' })
}

const at = (phases: { phase: string, at: number }[], step: string, started: number): number => phases.findLast((p) => p.phase === step)?.at ?? started

/** A running create: its bar, the step in words and how long it has run, and Stop. `named` puts the Sandbox's name first (a line with no name column). */
export function CreationProgress({ c, t, onStop, named, stacked }: { c: Creation, t: Translate, onStop: (id: string) => Promise<unknown>, named?: boolean, /** A narrow column: the bar on a line of its own, the words under it. */ stacked?: boolean }): ReactNode {
  const tick = useSecond(true)
  const pct = creationBar(c)
  const words = waitWords(c.waiting, t) ?? t(phaseWords(c).key, phaseWords(c).values)
  const blocked = creationStopKey(c)
  return (
    <span className={css.job} data-sandbox-job="create" data-phase={c.phase} data-stacked={stacked || undefined}>
      {named && <span className={css.name}>{c.input.name}</span>}
      <ProgressBar percent={pct} muted={!!c.stopping} label={`${c.input.name}: ${words}`} className={css.bar} />
      <span className={css.words}>{words}</span>
      <span className={css.time}>{elapsedWords(tick - c.startedAt)}</span>
      <StopIcon label={t('sbStopCreate', { name: c.input.name })} blocked={blocked ? t(blocked) : null} stopping={!!c.stopping}
        stoppingLabel={t('jobStopping')} onStop={() => onStop(c.id)} />
    </span>
  )
}

/** A running remove: its bar (steps done, then a sweep), the step in words and how long it has run, and Stop. */
export function RemovalProgress({ r, t, onStop, named }: { r: SandboxRemoval, t: Translate, onStop: (id: string) => Promise<unknown>, named?: boolean }): ReactNode {
  const tick = useSecond(!r.ended)
  const { pct, fill } = removalPercent(r)
  const words = removalStepWords(r, t)
  return (
    <span className={css.job} data-sandbox-job="remove" data-phase={r.step}>
      {named && <span className={css.name}>{r.name}</span>}
      <ProgressBar percent={pct} fill={fill} muted={!!r.stopping} label={`${r.name}: ${words}`} className={css.bar} />
      <span className={css.words}>{words}</span>
      <span className={css.time}>{elapsedWords(tick - at(r.phases, r.step, r.started))}</span>
      <StopIcon label={t('sbStopRemove', { name: r.name })} blocked={removalStopBlocked(r) === 'running' ? t('jobStopRunning') : removalStopBlocked(r) ? t('sbStopRemovePast') : null} stopping={!!r.stopping}
        stoppingLabel={t('jobStopping')} onStop={() => onStop(r.id)} />
    </span>
  )
}

/** The New Sandbox dialog's line of the creates running on its machine, each with its bar and Stop. */
export function CreationList({ creations, t, onStop }: { creations: readonly Creation[], t: Translate, onStop: (id: string) => Promise<unknown> }): ReactNode {
  if (!creations.length) return null
  return (
    <ul className={css.list} aria-label={t('creatingSandboxes')} data-new-creating>
      {creations.map((c) => <li key={c.id}><CreationProgress c={c} t={t} onStop={onStop} named /></li>)}
    </ul>
  )
}
