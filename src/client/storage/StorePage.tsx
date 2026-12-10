/**
 * One Store, SQLite or PostgreSQL, laid out like a machine page: its head
 * (glyph, name, state, family and place, checks and the Store menu), alerts
 * and a job in flight, then three tabs. Overview: tiles, a PostgreSQL Store's
 * connection, what fills the database, how the Store grew, which projects
 * wrote it, its health and details. Projects: one card per project. Machines
 * (PostgreSQL: where its Sandboxes run).
 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Button, IconCheckOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import { enc, type LayerfsApi } from '../api.ts'
import { DoctorAction } from '../doctor/Doctor.tsx'
import type { DoctorT } from '../doctor/locale.ts'
import { useDetailTab } from '../machines/detail-tabs.ts'
import { useProjectMachines } from '../projects/hooks.ts'
import { useQuery } from '../ui/use-query.ts'
import { DangerButton, Empty, Notice, PageHead, StateChip } from '../ui/index.tsx'
import { StatusDot } from '../ui/StatusDot.tsx'
import { StableLabel } from '../ui/StableLabel.tsx'
import { TabBar, useTabEnter } from '../ui/TabBar.tsx'
import { useHostEvents } from './hooks.ts'
import { JobPanel, OpPanel } from './JobProgress.tsx'
import type { StorageT } from './locale.ts'
import { brokenBlock, canAddProject, canUpgrade, formatChip, formatTip, stoppedBlock, storeFix, storeNoticeTone, storeStateWords, storeTone, storeWaitsFor, tipLine } from './model.ts'
import { Signal } from './Signal.tsx'
import { StoreGlyph } from './parts.tsx'
import { Location, MachineStartAction, StoreAction, StoreMenu, storePageNotice, useStoreTip, type StoreActions } from './StoreCard.tsx'
import { PgMachinesPanel } from './PgPanels.tsx'
import { bytes } from '../files/format.ts'
import { StoreProjects } from './StoreProjects.tsx'
import type { OpenWorkspace } from './ProjectTable.tsx'
import type { TabId } from './tabs.ts'
import { stillCounting, storeTabs, storeUnread, type StoreProjectsView, type StoreStats, type StoreTab } from './store-page.ts'
import type { ProjectSummary, StorageJob, StorageView, StoreRow } from './types.ts'
import css from './Storage.module.css'
import tabCss from './StorePage.module.css'

/** While a project's ledger is still on its first read, the Projects answer is asked again this often. */
const COUNTING_POLL_MS = 2000

export interface StorePageProps {
  refreshKey?: number
  name: string
  view: StorageView
  t: StorageT
  api: LayerfsApi
  doctorT: DoctorT
  now: number
  job: StorageJob | undefined
  jobs: readonly StorageJob[]
  catalog: ReadonlyMap<string, ProjectSummary>
  on: StoreActions | undefined
  onOpenProject: (key: string) => void
  /** A project row's Workspace chip opens that Workspace. */
  onOpenWorkspace?: OpenWorkspace | undefined
  /** Open any page by its id (a Store, a Sandbox, a project), for the project table's links. */
  onOpen?: (id: TabId) => void
}

/** The notice's words: the state word and its reason, with LayerFS's sentence (or the blocking machine's) as the tip. */
function StoreNoticeWords({ s, t, notice }: { s: StoreRow, t: StorageT, notice: string }): ReactNode {
  const tip = useStoreTip(s, t)
  // the reason shows, not only on hover: with Doctor off this line is the diagnosis (UI pass 2026-12-10)
  return (
    <span className={tabCss.noticeWords} title={tip}>
      <span>{notice}</span>
      {tip ? <span className={tabCss.noticeDetail} data-store-notice-detail>{tipLine(tip)}</span> : null}
    </span>
  )
}

/** The page head's format signal: the dot and word, "Format 2 · latest 3" as its tip, Upgrade… as its action when offered. */
function FormatSignal({ s, t, chip, onUpgrade, onRemove }: { s: StoreRow, t: StorageT, chip: NonNullable<ReturnType<typeof formatChip>>, onUpgrade: (() => void) | undefined, onRemove?: (() => void) | undefined }): ReactNode {
  const state = chip.tone === 'danger' ? 'error' : 'warning'
  return (
    <span data-store-format={s.format?.status}>
      <Signal state={state} title={chip.label} label={[chip.label, formatTip(s.format, t)].filter(Boolean).join(': ')}
        anchorText={<span className={tabCss.unreadWord}><StatusDot state={state} size={8} />{chip.label}</span>}
        detail={formatTip(s.format, t) ?? undefined}
        action={onUpgrade ? <Button variant="outline" size="sm" onClick={onUpgrade}>{t('upgradeStore')}</Button>
          : onRemove ? <DangerButton appearance="outline" size="sm" onClick={onRemove}>{s.kind === 'postgresql' ? t('disconnect') : t('remove')}</DangerButton> : undefined} />
    </span>
  )
}

export function StorePage({ refreshKey = 0, name, view, t, api, doctorT, now, job, on, onOpenProject, onOpen, onOpenWorkspace }: StorePageProps): ReactNode {
  const ids = useId()
  const s = view.stores.find((x) => x.name === name)
  const kind = s?.kind ?? 'sqlite'
  const tabs = storeTabs(kind)
  const [tab, setTab] = useDetailTab<StoreTab>('store', name, tabs, 'projects')
  const tabPanel = useRef<HTMLDivElement | null>(null)
  useTabEnter(tabPanel, tab)
  const [eventTick, setTick] = useState(0)
  const tick = eventTick + refreshKey
  useHostEvents(api, ['storage', 'storage-job', 'layerfs-workspaces-changed'], () => setTick((n) => n + 1), { coalesceMs: 2000 })
  const projects = useQuery(() => api.call<StoreProjectsView>('GET', `/api/stores/${enc(name)}/projects`), [api, name], { refresh: [tick, s?.projects.length], cache: `store-projects:${name}` })
  const counting = projects.data?.projects.some(stillCounting) ?? false
  useEffect(() => {
    if (!counting) return
    const timer = setTimeout(projects.reload, COUNTING_POLL_MS)
    return () => clearTimeout(timer)
  }, [counting, projects.data, projects.reload])
  const machines = useProjectMachines(api)
  const stats = useQuery(() => api.call<StoreStats>('GET', `/api/stores/${enc(name)}/stats`), [api, name], { refresh: [tick], cache: `store-stats:${name}` })
  // a PostgreSQL Store's Check: this computer, then every attached machine
  const [checking, setChecking] = useState(false)
  const [checkedAt, setCheckedAt] = useState<number | null>(null)
  const [justChecked, setJustChecked] = useState(false)
  useEffect(() => {
    if (checkedAt === null) return
    setJustChecked(true)
    const id = setTimeout(() => setJustChecked(false), 1600)
    return () => clearTimeout(id)
  }, [checkedAt])
  if (!s || !on) return <><PageHead title={name} /><Empty title={t('storeMissing', { name })}>{t('storeMissingBody')}</Empty></>
  const pg = s.kind === 'postgresql'
  const machineState = view.machines.find((m) => m.name === s.machine)?.state
  const notice = storePageNotice(s, machineState, t)
  const noticeTone = storeNoticeTone(s, machineState)
  // A job of an earlier Store that had this name (over before this one was created) is not this Store's.
  const current = job && (s.created == null || (job.ended ?? Infinity) >= s.created) ? job : undefined
  const runningJob = !!current && !current.ended
  const addDisabledReason = storeWaitsFor(s, t, runningJob)
  const labels: Record<StoreTab, string> = {
    projects: t('tabProjects'),
    machines: t('spTabMachines'),
  }
  const counts: Partial<Record<StoreTab, number>> = {
    projects: s.projects.length,
    machines: (s.attached ?? []).length,
  }
  // a Store of an older format, as its stats read found it (its records still say ready)
  const outdated = !stats.data && storeUnread(stats.error)?.outdated
  // the Store's format (`--with format`, #804): Outdated in red with its tip and Upgrade…, or Newer format
  const chip = formatChip(s.format, t)
  // Check says Checking… for at least a beat, then Checked with a mark for a moment (finding M); the
  // result itself shows on the page (the connection card's "Checked from this computer", the chips)
  const check = () => {
    if (checking) return
    setChecking(true)
    setCheckedAt(null)
    const started = Date.now()
    void Promise.resolve(on.check())
      .then(() => new Promise((r) => setTimeout(r, Math.max(0, 450 - (Date.now() - started)))))
      .finally(() => { setChecking(false); setCheckedAt(Date.now()) })
  }
  const badge = s.state !== 'ready' ? <StateChip tone={storeTone(s.state, s.blockedBy)} label={stoppedBlock(s) ? t('stateMachineStopped') : storeStateWords(s.state, t)} live={s.state === 'busy'} />
    : chip ? <FormatSignal s={s} t={t} chip={chip} onUpgrade={runningJob || !canUpgrade(s, view) ? undefined : on.upgrade}
      onRemove={s.format?.status === 'unsupported' && !runningJob ? (pg ? on.disconnect : on.remove) : undefined} />
      : outdated ? <StateChip tone="danger" label={t('spOutdated')} /> : undefined
  const actions = (
    <>
      {pg ? (
        <Button variant="outline" size="sm" disabled={checking} aria-busy={checking || undefined} onClick={check}
          title={checkedAt !== null ? t('checkedAtTip', { when: new Date(checkedAt).toLocaleTimeString() }) : undefined}>
          <StableLabel shown={checking ? 'busy' : justChecked ? 'done' : 'idle'} states={{
            idle: t('pgCheck'),
            busy: <><StatusDot state="ongoing" size={12} />{t('stChecking')}</>,
            done: <><IconCheckOutlineRegular size={13} />{t('checkedJustNow')}</>,
          }} />
        </Button>
      ) : null}
      <DoctorAction api={api} t={doctorT} target="store.integrity" name={s.name} label={doctorT('checkIntegrity')} />
      <StoreMenu store={s} on={on} t={t} runningJob={runningJob} />
    </>
  )
  const size = typeof stats.data?.stored_bytes === 'number' ? bytes(stats.data.stored_bytes) : null
  return (
    <>
      {/* one head line: glyph, name, state, kind, place and size; no Overview tab (page simplification, 2026-12-11) */}
      <PageHead title={s.name} headerProps={{ 'data-store-head': '' }} icon={<StoreGlyph kind={s.kind} size={22} />}
        badge={badge}
        intro={(
          <span className={`${css.cardSub} ${tabCss.storeMeta}`}>
            <span>{pg ? t('postgresql') : t('sqlite')}</span>
            <span className={css.dotSep} aria-hidden="true">·</span>
            <Location store={s} t={t} onMachine={on.openMachine} />
            {size ? <><span className={css.dotSep} aria-hidden="true">·</span><span>{size}</span></> : null}
          </span>
        )} />
      <TabBar
        label={t('spTabs', { name: s.name })} active={tab} onSelect={(key) => setTab(key as StoreTab)}
        tabs={tabs.map((x) => ({
          key: x,
          label: labels[x],
          ...(counts[x] !== undefined ? { count: counts[x] } : {}),
          id: `${ids}-${x}`,
          controls: `${ids}-${x}-panel`,
        }))}
        actions={<span className={tabCss.headActions} data-store-controls={s.name}>{actions}</span>} />

      {notice ? (
        <Notice tone={noticeTone} role={noticeTone === 'danger' ? 'alert' : 'status'} className={tabCss.noticeRow}>
          {/* the state word and its reason; LayerFS's sentence is the tip, the fix the one action */}
          <StoreNoticeWords s={s} t={t} notice={notice} />
          {/* the machine's Start behind the press guard, like every power control (MachineStartAction) */}
          {s.state !== 'broken' && !brokenBlock(s) && s.kind === 'sqlite' && machineState === 'stopped' ? <MachineStartAction machine={s.machine ?? ''} t={t} onStart={on.start} />
            // a broken PostgreSQL Store LayerFS names no fix for: its connection is the one thing to change
            : s.state === 'broken' && s.kind === 'postgresql' && !storeFix(s) ? <Button size="sm" variant="outline" data-store-edit-connection onClick={on.editConnection}>{t('pgEditConnectionShort')}</Button>
            : <StoreAction store={s} t={t} onStart={on.start} machineState={machineState} />}
        </Notice>
      ) : null}
      {current ? <JobPanel job={current} t={t} onRetry={() => on.retry(current)} onDismiss={() => on.dismiss(current)} onStop={on.stopJob ? () => on.stopJob!(current) : undefined} onCheck={on.checkJob ? () => on.checkJob!(current) : undefined} /> : s.state === 'busy' && s.op ? <OpPanel store={s} t={t} /> : null}

      <div ref={tabPanel} className={tabCss.panelArea} role="tabpanel" id={`${ids}-${tab}-panel`} aria-labelledby={`${ids}-${tab}`}>
        {tab === 'projects' ? (
          <StoreProjects api={api} store={{ name: s.name, kind: s.kind, state: s.state }} names={s.projects} projects={projects.data?.projects} stored={typeof stats.data?.stored_bytes === 'number' ? stats.data.stored_bytes : null} unread={!stats.data && !!stats.error}
            stores={view.stores} fleet={machines.data?.available ? machines.data : null} t={t} now={now} tick={tick}
            canAdd={canAddProject(s) && !runningJob} addDisabledReason={addDisabledReason} onAdd={on.addProject} onOpenWorkspace={onOpenWorkspace} onOpen={(id) => (onOpen ? onOpen(id) : id.startsWith('project:') ? onOpenProject(id.slice('project:'.length)) : undefined)} />
        ) : tab === 'machines' ? (
          <PgMachinesPanel s={s} view={view} t={t} on={on} checking={checking} sandboxes={machines.data?.available ? machines.data.sandboxes : undefined} />
        ) : null}
      </div>
    </>
  )
}
