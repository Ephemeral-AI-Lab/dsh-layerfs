import { useState, type ReactNode } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
import { StatusDot } from '../ui/StatusDot.tsx'
import { downReason, otherBuildOf, sandboxProjects, workerDown, type AvailableView, type MachineInfo, type MachineSandbox, type SandboxMount } from '../machines/model.ts'
import { machineBlock } from '../machines/needs.ts'
import { usePressGuard } from '../ui/index.tsx'
import type { StorageT } from './locale.ts'
import { blockedWords, brokenWords, doingWords, jobPercent, stopBlocked, storeStateWords, storeTip, waitWords, type RowSignal } from './model.ts'
import { StopIcon } from './StopIcon.tsx'
import { brokenBlock, MachineRepair, StoreFixAction } from './StoreCard.tsx'
import type { StorageJob, StorageView, StoreRow } from './types.ts'
import css from './HomeCards.module.css'

export type Place = (machine: string | null | undefined) => string

/** A Store's trouble, short; `detail` is LayerFS's full words, `restart` the machine whose worker would fix it, `store` the broken Store whose fix is the one action. */
/** `other`: the machine's worker is of another LayerFS build (#92), so `restart` is a person's Start with this build behind its confirm. */
export type Trouble = RowSignal & { detail?: string, restart?: MachineInfo, other?: boolean, store?: StoreRow, repair?: { machine: string, record: MachineInfo | null } }

/** "Worker <x>, dsh's CLI <y>. …" for a machine whose worker is of another build. */
export const buildsText = (b: { worker: string | null, cli: string | null }, t: StorageT): string =>
  t('ovBuilds', { worker: b.worker ?? t('ovBuildUnknown'), cli: b.cli ?? t('ovBuildUnknown') })

export function storeTrouble(s: StoreRow, view: StorageView, t: StorageT, place: Place, fleet?: AvailableView | null): Trouble | null {
  // its machine's worker does not answer: say that, and offer the fix, instead of LayerFS's long refusal
  const host = s.kind === 'sqlite' ? fleet?.machines.find((m) => m.name === s.machine) : undefined
  // its machine cannot run here at all (Docker quit, Lima removed): say so; a restart would only fail
  if (host && fleet && machineBlock(host, fleet)) return { state: 'warning', reason: t('machineUnavailable', { machine: place(host.name) }) }
  // its machine's worker is of another LayerFS build (#92): say so with both builds, not "not answering"
  const other = host ? otherBuildOf(host, fleet?.live[host.name], fleet?.build) : null
  if (host && other) return { state: 'error', reason: t('ovStoreOtherBuild', { machine: place(host.name) }), detail: buildsText(other, t), restart: host, other: true }
  if (host && workerDown(host, fleet?.live[host.name])) {
    return { state: 'error', reason: t('ovStoreWorkerDown', { machine: place(host.name) }), detail: downReason(host, fleet?.live[host.name]) ?? undefined, restart: host }
  }
  // the six-state word and its reason; `detail` is LayerFS's sentence (else its fix line), the fix the one action
  if (s.state === 'broken') {
    const tip = storeTip(s, t)
    return { state: 'error', reason: brokenWords(s, t), ...(tip ? { detail: tip } : {}), store: s }
  }
  // blocked by a broken machine (F3): the word, that machine's sentence as the tip, its fix (else Repair <m>) as the one action
  const repair = brokenBlock(s)
  if (repair) {
    const record = fleet?.machines.find((m) => m.name === repair) ?? null
    const tip = record?.message ?? record?.fix ?? s.blockedBy?.reason
    return { state: 'warning', reason: blockedWords(s.blockedBy!, t, place), ...(tip ? { detail: tip } : {}), repair: { machine: repair, record } }
  }
  if (s.state === 'blocked') return { state: 'warning', reason: s.blockedBy?.machine ? blockedWords(s.blockedBy, t, place) : storeStateWords(s.state, t, s.blockedBy?.reason) }
  if (s.state === 'unknown') return { state: 'warning', reason: storeStateWords(s.state, t) }
  // an older format this LayerFS does not open until it is upgraded (#804): its state reads `ready`, its projects `blocked … outdated`
  if (s.format?.status === 'outdated') return { state: 'error', reason: t('spOutdated'), ...(s.format.fix ? { detail: s.format.fix } : {}) }
  if (s.kind === 'sqlite' && view.machines.find((m) => m.name === s.machine)?.state === 'stopped') return { state: 'warning', reason: t('machineStopped', { machine: place(s.machine) }) }
  return null
}

/** A trouble's one action: Restart worker, else the broken Store's fix where Center runs it. */
export function troubleAction(trouble: Trouble | null, t: StorageT, onRestart?: (m: MachineInfo) => Promise<unknown>): ReactNode {
  if (trouble?.restart && onRestart) return <RestartButton m={trouble.restart} t={t} onRestart={onRestart} other={trouble.other} />
  if (trouble?.repair) return <MachineRepair machine={trouble.repair.machine} record={trouble.repair.record} t={t} />
  return trouble?.store ? <StoreFixAction store={trouble.store} t={t} /> : undefined
}

/** Restart <machine>'s worker inside a signal's hover card (a press that names the machine it starts): busy while it runs, LayerFS's refusal as its tooltip. */
/** `other`: a worker of another build, whose start is Start with this build (`onRestart` opens its confirm). */
export function RestartButton({ m, t, onRestart, other }: { m: MachineInfo, t: StorageT, onRestart: (m: MachineInfo) => Promise<unknown>, other?: boolean | undefined }): ReactNode {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  // click safety (UI pass 3 F6): keyed to this machine, dropped while the card has just appeared or changed under the pointer
  const guard = usePressGuard(`restart:${m.name}:${m.state}:${m.reason ?? ''}`)
  return (
    <Button variant="outline" size="sm" disabled={busy || guard.settling} aria-disabled={guard.settling || undefined} title={failed ?? t(other ? 'ovStartWithBuildTitle' : 'ovRestartWorkerTitle', { machine: m.name })} data-machine={m.name}
      onClick={guard(() => { setBusy(true); setFailed(null); void onRestart(m).catch((e: unknown) => setFailed(String((e as Error)?.message ?? e))).finally(() => setBusy(false)) })}>
      {busy ? t('ovRestarting') : failed ? t('ovRestartFailed') : t(other ? 'ovStartWithBuild' : 'ovRestartWorker', { machine: m.name })}
    </Button>
  )
}

/** A running job (push, pull, move, backup, restore, compaction, upgrade), with its progress and, given `onStop`, its Stop. */
export function JobLine({ job, t, label, onStop }: { job: StorageJob, t: StorageT, label?: string, onStop?: (() => Promise<unknown> | void) | undefined }): ReactNode {
  const share = jobPercent(job)
  // still waiting its turn: "Waiting" for the percent, and why on hover
  const waiting = waitWords(job.waiting, t)
  return (
    <span className={css.job} title={waiting ?? undefined} data-job-waiting={waiting ? '' : undefined}>
      <span className={css.jobLine}>
        <StatusDot state="ongoing" size={10} /><span className={css.statusText}>{label ?? doingWords(job, t)}</span><span className={css.num}>{waiting ? t('jobWaiting') : `${share}%`}</span>
        {onStop && job.kind !== 'upgrade' ? (
          <StopIcon label={t('jobStopOf', { what: doingWords(job, t) })} blocked={stopBlocked(job, t)} stopping={!!job.stopping} stoppingLabel={t('upgradeStopping')} onStop={onStop} />
        ) : null}
      </span>
      <span className={css.bar}><span style={{ ['--lfs-fill' as string]: share / 100 }} /></span>
    </span>
  )
}

/** A Workspace mounted from a project, with the Sandbox it is mounted in. */
export interface ProjectMount extends SandboxMount { sandbox: MachineSandbox }

/**
 * The Workspaces mounted from `store/project`, by each Workspace's own record
 * (`MachineSandbox.mounts`): a Sandbox is bound to no project, its Workspaces
 * each name theirs. Those in running Sandboxes first, then by Sandbox and name.
 */
export function mountsOfProject(sandboxes: readonly MachineSandbox[], stores: readonly StoreRow[], store: string, project: string, runs: (b: MachineSandbox) => boolean): ProjectMount[] {
  const unique = stores.filter((x) => x.projects.includes(project)).length === 1
  const mine = (p: string | null) => !!p && (p === `${store}/${project}` || (unique && p === project))
  const out: ProjectMount[] = []
  for (const b of sandboxes) for (const m of b.mounts ?? []) if (mine(m.project)) out.push({ ...m, sandbox: b })
  return out.sort((a, b) => Number(runs(b.sandbox)) - Number(runs(a.sandbox)) || a.sandbox.name.localeCompare(b.sandbox.name) || a.name.localeCompare(b.name))
}

export function sandboxesOfProject(sandboxes: readonly MachineSandbox[], stores: readonly StoreRow[], store: string, project: string): MachineSandbox[] {
  const unique = stores.filter((x) => x.projects.includes(project)).length === 1
  // records layout 4: a Sandbox holds Workspaces of any project (`projects`); an earlier build's had one `project`
  return sandboxes.filter((b) => sandboxProjects(b).some((p) => p === `${store}/${project}` || (unique && p === project)))
}
