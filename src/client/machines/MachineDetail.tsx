/**
 * One machine's page: up to two status banners (stopped, < 8% free space), then
 * the tab bar, whose right end holds the machine's state, Start/Stop and `...`
 * menu on every tab; the head (icon, title, meta) opens the Overview tab, so the
 * other tabs keep the whole page. Tabs in
 * order (`Overview`, `Sandboxes`, `Images`, `Files`, `Log`, `Stores`) with
 * `TabWarnings` on `Sandboxes`, and `SandboxesTab` list. The host machine
 * (this computer, "This Mac") has its own set (machine-tabs.ts `hostTabs`):
 * Overview, Workspaces (host mode), Sandboxes and Images only on Linux,
 * Stores, Machines (the VMs it runs, with New machine), Files and Logs; it
 * has no power button.
 */
import clsx from 'clsx'
import { useEffect, useId, useRef, useState, type ReactNode, type SyntheticEvent } from 'react'
import {
  Button, IconFlatListOutlineRegular, IconInspectOutlineRegular, IconPlusOutlineRegular, IconSettingsOutlineRegular, IconTrashOutlineRegular, MenuItemButton,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { DoctorAction, useStartDoctor } from '../doctor/Doctor.tsx'
import { LinkButton, MoreMenu, Notice, Page, PageHead, Refusal, StateChip, refusalOf, touchLinks, usePressGuard } from '../ui/index.tsx'
import { TabBar, useTabEnter } from '../ui/TabBar.tsx'
import { DiskLine, attentionOf, blockedOf, glyphOs } from './Board.tsx'
import { useMachinesContext } from './context.tsx'
import { MachineGlyph, MachinesGlyph, PowerGlyph } from './icons.tsx'
import { MachineEmpty, MachineError, MachineSkeleton, SkeletonBlock } from './states.tsx'
import { useDetailTab } from './detail-tabs.ts'
import { readDetailTab, watchDetailTab } from '../storage/tabs.ts'
import { LogPane } from './LogPane.tsx'
import type { View } from './context.tsx'
import { storeLines } from './Inventory.tsx'
import {
  BUILT_IN, clearingCall, confirmsStart, downReason, fixAction, fixRemoves, forceStopOf, gib, machineState, otherBuildOf, otherBuildWords, recordOutdated,
  runsFix, runtimeOf, sandboxesOn, heldStores, supports, startsReadyWithBuild, unreadableRecord, vmGone, workerDown,
  type AvailableView, type MachineInfo,
} from './model.ts'
import { machineJobError, useMachineJobOf } from './machine-jobs.ts'
import { MachineDialogs, MachineMenu, MachineProgress, MachineStateChip, PowerButton, hasSettings, startAction, useMachineRun } from './parts.tsx'
import { engineStart, hostNameKey, osOfView, stepReasons } from './needs.ts'
import { FixPanel } from './Readiness.tsx'
import { closeFirstKey, inUseNow } from './notices.ts'
import { onSocketRequest, takeSocketRequest } from './socket.ts'
import { NewSandboxDialog } from './Sandboxes.tsx'
import { MachineOverview } from './Overview.tsx'
import { MachineFacts } from './MachineFacts.tsx'
import { DialogFrame } from '../ui/DialogFrame.tsx'
import { ObservedCpuMemory, useMachineStats } from './MachineStats.tsx'
import { hostTabs, machineTabs, type MachineTab } from './machine-tabs.ts'
import { HostLogs, HostMachines, HostWorkspaces, hostEnvironment } from './HostTabs.tsx'
import { AddMachineDialog } from './AddMachineDialog.tsx'
import { StoresTab } from './MachineTabs.tsx'
import { SpaceDialog } from './SpaceDialog.tsx'
import { ImagesTab } from './MachineImages.tsx'
import { SandboxesTab } from './SandboxCards.tsx'
import { isLowSpace, useMachineSpace, useSpaceOffered } from './SpaceViews.tsx'
import { spaceSize } from './space.ts'
import { TabWarnings, sandboxTabWarnings, tabWithWarnings, tipSandboxesLabel } from './TabWarnings.tsx'
import css from './machines.module.css'
import logCss from './log.module.css'

/** `onAddStore`: the page's Add Store for this machine (Storage's dialog); without it the Stores column has no action. `storesTab`: the Stores tab Storage draws (its Store cards and dialogs), else the plain list. `sandboxesTab`: the Workspaces IDE Storage draws in place of the Sandbox list. */
export function MachineDetail({ name, go, onAddStore, storesTab, sandboxesTab }: { name: string, go: (view: View) => void, onAddStore?: ((machine: string) => void) | undefined, storesTab?: ((machine: string) => ReactNode) | undefined, sandboxesTab?: ((m: MachineInfo, view: AvailableView, can: { canCreate: boolean, onCreate: () => void }) => ReactNode) | undefined }): ReactNode {
  const { t, useMachines, reload } = useMachinesContext()
  const read = useMachines((s) => s)
  const view = read.data?.available ? read.data : null
  const m = view?.machines.find((x) => x.name === name)
  const label = name
  if (!view) {
    return (
      <Page label={label}>
        <PageHead title={label} />
        {read.status === 'error'
          ? <MachineError error={read.error} title={t('readMachinesFailed')} onRetry={reload} />
          : (
            <MachineSkeleton label={t('readingMachines')}>
              <div className={css.skTabRow}>
                {[68, 84, 60, 72, 60].map((w, i) => <SkeletonBlock key={i} width={w} height={28} />)}
              </div>
              <div className={css.skPanel}>
                <SkeletonBlock width="30%" height={18} />
                <div className={css.skCards}>
                  {[0, 1, 2].map((i) => <SkeletonBlock key={i} height={64} />)}
                </div>
              </div>
              <div className={css.skPanel}>
                <SkeletonBlock width="24%" height={18} />
                {[0, 1, 2, 3].map((i) => <SkeletonBlock key={i} height={18} />)}
              </div>
            </MachineSkeleton>
          )}
      </Page>
    )
  }
  if (!m) {
    return (
      <Page label={label}>
        <PageHead title={label} />
        <MachineEmpty icon={<MachinesGlyph size={22} />} title={t('noSuchMachine', { name })}
          action={<Button variant="outline" size="sm" onClick={() => go({ kind: 'board' })}>{t('backToMachines')}</Button>} />
      </Page>
    )
  }
  return <MachineView key={m.name} view={view} m={m} go={go} onAddStore={onAddStore} storesTab={storesTab} sandboxesTab={sandboxesTab} />
}

/** CPU and memory in words when nothing was observed: the size the record was created with, labelled "allocated" (keyed on what is there, never on the platform). */
function resourcesOf(m: MachineInfo, t: ReturnType<typeof useMachinesContext>['t']): string {
  if (m.cpus == null && m.memory == null) return t('notReported')
  const cpu = m.cpus != null ? t(m.cpus === 1 ? 'coresOne' : 'cores', { n: String(m.cpus) }) : t('notReported')
  return t('mxAllocated', { size: `${cpu} · ${m.memory != null ? gib(m.memory) : t('notReported')}` })
}

function MachineView({ view, m, go, onAddStore, storesTab, sandboxesTab }: { view: AvailableView, m: MachineInfo, go: (view: View) => void, onAddStore?: ((machine: string) => void) | undefined, storesTab?: ((machine: string) => ReactNode) | undefined, sandboxesTab?: ((m: MachineInfo, view: AvailableView, can: { canCreate: boolean, onCreate: () => void }) => ReactNode) | undefined }): ReactNode {
  const { t, tw, kind, api, doctorT, refusal, stateWord } = useMachinesContext()
  const startDoctor = useStartDoctor(api)
  const job = useMachineJobOf(api, m.name)
  const busy = !!job && !job.ended
  const { run, pending: localPending, error: lastError, clear: clearError } = useMachineRun()
  const pending = localPending ?? (busy ? job.kind : null)
  const [dialog, setDialog] = useState<'settings' | 'remove' | 'force-stop' | 'start-build' | null>(null)
  // "Choose another socket" elsewhere (Docker isn't answering): docker's page opens its socket setting
  useEffect(() => {
    if (!hasSettings(m)) return undefined
    const take = () => { if (takeSocketRequest()) setDialog('settings') }
    take()
    return onSocketRequest(take)
  }, [m.platform])
  const [creating, setCreating] = useState(false)
  const [spaceOpen, setSpaceOpen] = useState(false)
  const live = view.live[m.name]
  const state = machineState(m, live)
  const reason = busy ? null : downReason(m, live)
  // a worker of another LayerFS build (#92): both builds under the state's word
  const other = busy ? null : otherBuildOf(m, live, view.build)
  const attention = busy ? null : attentionOf(m, view)
  const block = busy ? null : blockedOf(m, view)
  // only the Docker Engine is not running: Start launches it, then the machine (needs.ts engineStart)
  const engine = engineStart(m, block, osOfView(view))
  const power = !block || engine ? (
    <PowerButton m={m} pending={pending} run={run} engine={engine} startLabel={t('actStart')} stopLabel={t('actStop')} />
  ) : undefined
  const calls = clearingCall('machine', m.name, state.op)
  // New Sandbox also works on a stopped machine (Start and create); it waits only while a power action runs
  const canSandbox = pending === null
  const name = m.name
  // Log: the pinned CLI has the call, and LayerFS says this machine has a log (`supports.log`)
  const hasLog = view.features?.inspect?.machineLog === true && supports(m, 'log') === true
  // observed values (machine.stats), read every 10 s while this page is on screen; without the call the facts are the record's, as before
  const observed = useMachineStats(m)
  const hasDisk = useSpaceOffered()
  const spaceRead = useMachineSpace(m)
  // Images: Stage 1 machines keep Sandbox image copies (not the macOS host machine, whose Sandboxes run on the Mac itself)
  const hasImages = view.features?.imageStage === 1 && m.backend !== 'process'
  const machineSandboxes = sandboxesOn(view, m)
  const sandboxCount = machineSandboxes.length
  const storeCount = storeLines(view, m).length
  const diskFree = (spaceRead.offered ? spaceRead.read.data?.space?.disk.free : null) ?? observed.read?.stats?.resources.diskFree ?? live?.freeDisk ?? null
  const diskTotal = (spaceRead.offered ? spaceRead.read.data?.space?.disk.total : null) ?? observed.read?.stats?.resources.diskTotal ?? m.disk ?? live?.totalDisk ?? null
  const lowSpace = isLowSpace(diskFree, diskTotal)
  // the host machine (this computer): its own Workspaces, the machines it runs and its Logs; Sandboxes and Images only where they are isolated (Linux)
  const host = m.platform === 'host'
  const isolated = m.backend === 'namespaces'
  const hostTitle = t(hostNameKey(osOfView(view)))
  const [newMachine, setNewMachine] = useState(false)
  const labels: Record<MachineTab, string> = {
    overview: t('mTabOverview'), terminals: t('mTabWorkspaces'), sandboxes: t(sandboxesTab ? 'mTabWorkspaces' : 'mTabSandboxes'), images: t('mTabImages'),
    files: t('mTabFiles'), log: t(host ? 'mTabLogs' : 'mTabLog'), stores: t('mTabStores'), machines: t('mTabMachines'),
  }
  const tabs = (host
    ? hostTabs({ isolated, images: hasImages, log: view.features?.inspect?.sandboxLog === true && !!hostEnvironment(view, m) })
    : machineTabs({ images: hasImages })).map((value) => ({ value, label: labels[value] }))
  const hasSandboxTab = tabs.some((x) => x.value === 'sandboxes')
  const [tab, setTab] = useDetailTab<MachineTab>('machine', m.name, tabs.map((x) => x.value), host ? 'overview' : 'sandboxes')
  // a Sandbox link asks for `sandboxes`; a Mac has no such tab (its Sandboxes are folders): its Workspaces tab lists them
  const macSandboxes = host && !isolated && !!sandboxesTab
  useEffect(() => {
    if (!macSandboxes) return undefined
    const follow = (wanted: string | null) => { if (wanted === 'sandboxes') setTab('terminals') }
    follow(readDetailTab('machine', m.name))
    return watchDetailTab('machine', m.name, follow)
  }, [macSandboxes, m.name])
  const tabPanel = useRef<HTMLDivElement | null>(null)
  useTabEnter(tabPanel, tab)
  const ids = useId()
  // a machine's log is a dialog from its ⋯ (not a tab); the host keeps its Logs tab
  const [logOpen, setLogOpen] = useState(false)
  const logLink = hasLog && tab !== 'log' ? <LinkButton onClick={() => (host ? setTab('log') : setLogOpen(true))}>{t('openDaemonLog')}</LinkButton> : null
  const sbWarn = sandboxTabWarnings(machineSandboxes, [m], t, { includeMachineDown: false })
  const startGuard = usePressGuard(`banner-start:${m.name}:${m.state}:${pending ?? ''}`)
  const menuGuard = usePressGuard(`menu:${m.name}:${m.state}:${m.reason ?? ''}:${pending ?? ''}`)
  const guarded = (act: () => void) => () => menuGuard(act)({ stopPropagation: () => {} } as unknown as SyntheticEvent)
  const builtIn = BUILT_IN.has(m.platform)
  const down = workerDown(m)
  const fix = fixAction(m)
  // a stop refused InUse because Sandboxes run: what to do in words, their names, and the Sandboxes tab as its one action (LayerFS's message is the tip)
  // a stop refused InUse follows the Sandbox list: the names still there, and no panel once they are all gone (UI pass 3 F7)
  // a stop's refusal comes from the press here, or from its job (its confirm closed once the host admitted it)
  const jobError = !lastError && job?.kind === 'stop' && job.outcome === 'failed' ? machineJobError(job) : null
  const shownError = lastError ?? jobError
  const held = shownError !== null ? inUseNow(shownError, sandboxesOn(view, m).map((b) => b.name)) : null
  const error = held?.cleared ? null : shownError
  const inUse = held && !held.cleared && held.names.length ? held.names : null
  // once its Sandboxes are gone the refusal is spent: a new Sandbox of the same name does not bring the panel back
  useEffect(() => { if (held?.cleared) clearError() }, [held?.cleared])
  const refused = error === null ? null : inUse ? (
    <div className={css.inUse} data-in-use={inUse.length} title={refusalOf(error).message}>
      <p className={css.inUseTitle}>{t(closeFirstKey(inUse.length), { n: String(inUse.length) })}</p>
      <ul className={css.inUseList}>{inUse.map((x) => <li key={x} className={css.mono}>{x}</li>)}</ul>
      {tab !== 'sandboxes' && hasSandboxTab && <Button size="sm" variant="outline" onClick={() => setTab('sandboxes')}>{t('inUseOpenSandboxes')}</Button>}
    </div>
  ) : <Refusal error={error} labels={refusal} />
  // startup progress and notices: on every tab, where today's page has them
  const notices = (
    <>
      {/* a stop's InUse refusal is the panel below (its Sandboxes named): the progress card does not repeat it */}
      <MachineProgress name={m.name} failedAction={logLink} quietError={jobError !== null && inUse !== null} />
      {block && (
        <Notice tone="warning">
          <p>{t('unavailableWhy', { kind: kind(m.platform), reason: stepReasons(block, tw) })}</p>
          {engine && <p>{t('engineStartHint')}</p>}
          {heldStores(m) > 0 && <p>{t(heldStores(m) === 1 ? 'storeBlockedOne' : 'storesBlocked', { n: String(heldStores(m)) })}</p>}
          <FixPanel fixes={block.fixes} className={css.blockedHelp} />
        </Notice>
      )}
      {(reason || error !== null || state.state === 'unresolved') && (
        <Notice tone={attention === 'danger' || (error !== null && !inUse) ? 'danger' : inUse ? 'warning' : undefined}>
          {/* why: the state's word with LayerFS's message as the tip; the page head stays above every tab */}
          {reason && (unreadableRecord(m) ? <p title={reason}>{t('recordUnreadable')}</p> : (
            <p className={css.reasonLine} data-reason-word>
              <span title={reason}>{stateWord(state)}</span>
            </p>
          ))}
          {other && <p data-other-build={m.name}>{tw(otherBuildWords(other))}. {t('otherBuildFix')}</p>}
          {state.state === 'unresolved' && <p><code>{t('clearingCall', { status: calls.status, clear: calls.clear })}</code></p>}
          {/* an outdated record no call repairs: its Stores wait for the remove, not for a worker to answer (UI pass 3 R FAIL 2) */}
          {heldStores(m) > 0 && attention === 'danger' && <p>{t(recordOutdated(m) || vmGone(m) ? (heldStores(m) === 1 ? 'storeBlockedRecordOne' : 'storesBlockedRecord') : heldStores(m) === 1 ? 'storeBlockedOne' : 'storesBlocked', { n: String(heldStores(m)) })}</p>}
          {refused}
          {/* the log only when LayerFS gave no fix the page runs (one action) */}
          {logLink && (reason || state.state === 'unresolved') && !runsFix(m) ? <p>{logLink}</p> : null}
        </Notice>
      )}
    </>
  )
  const platformDesc = m.platform
    ? `${kind(m.platform)} · ${tw(runtimeOf(m))}`
    : t('platformUnknown')
  const sandboxMeta = t(sandboxCount === 1 ? 'mSandboxesOne' : 'mSandboxes', { n: String(sandboxCount) })
  const headBadge = pending === 'start'
    ? <StateChip tone="warning" live label={t('starting')} />
    : block && !engine
      ? <StateChip tone="warning" dot label={t('stateBlocked')} />
      : <MachineStateChip m={m} live={live} pending={pending} blocked={engine ? 'engine' : undefined} dot />
  const hosted = host ? view.machines.filter((x) => x.name !== m.name && x.platform !== 'host').length : 0
  // the host reads as "This Mac" with its LayerFS name beside; its Sandboxes count only where it has Sandboxes
  // the machine's power button and ⋯ menu: at the tab bar's right end on every tab, with its state chip
  // the host has no power button (it is this computer; a stopped host worker gets the banner's Start)
  const machineActions = (
    <span className={css.headActions}>
      {!host && power}
      <MoreMenu label={t('mActionsMenu')}>
        {(close) => (
          <>
            <MenuItemButton icon={<IconInspectOutlineRegular size={14} />} onSelect={() => { close(); startDoctor('machine', m.name).catch(() => {}) }}>
              {t('actDiagnose')}
            </MenuItemButton>
            {!host && hasLog && (
              <MenuItemButton icon={<IconFlatListOutlineRegular size={14} />} onSelect={() => { close(); setLogOpen(true) }} data-view-log={m.name}>
                {t('viewMachineLog')}
              </MenuItemButton>
            )}
            {down && (
              <>
                <MenuItemButton icon={<PowerGlyph size={14} />} disabled={pending !== null || menuGuard.settling} data-start-build={fix?.kind !== 'restart' && confirmsStart(m) ? m.name : undefined}
                  onSelect={guarded(() => { close(); if (fix?.kind === 'restart') void run('restart', { kind: 'restart', name: m.name, platform: m.platform }); else if (confirmsStart(m)) setDialog('start-build'); else void run('start', startAction(m)) })}>
                  {t('powerFor', { action: t('restartWorker'), name })}
                </MenuItemButton>
                <MenuItemButton icon={<PowerGlyph size={14} />} disabled={pending !== null || menuGuard.settling}
                  onSelect={guarded(() => { close(); void run('stop', { kind: 'stop', name: m.name }) })}>
                  {t('powerFor', { action: t(m.platform === 'docker' ? 'stop' : 'stopUnreachable'), name })}
                </MenuItemButton>
              </>
            )}
            {startsReadyWithBuild(m) && (
              <MenuItemButton icon={<PowerGlyph size={14} />} disabled={pending !== null || menuGuard.settling} data-start-build={m.name}
                onSelect={guarded(() => { close(); setDialog('start-build') })}>
                {t('powerFor', { action: t('restartWorker'), name })}
              </MenuItemButton>
            )}
            {forceStopOf(m, sandboxCount > 0, view.features) && (
              <MenuItemButton danger icon={<PowerGlyph size={14} />} disabled={pending !== null}
                onSelect={() => { close(); setDialog('force-stop') }}>
                {t('forceStop')}
              </MenuItemButton>
            )}
            {hasSettings(m) && (
              <MenuItemButton icon={<IconSettingsOutlineRegular size={14} />} onSelect={() => { close(); setDialog('settings') }}>
                {t('updateSettings')}
              </MenuItemButton>
            )}
            {builtIn && !fixRemoves(m) ? (
              <MenuItemButton separatorBefore disabled disabledReason={t('builtInNoRemove')} icon={<IconTrashOutlineRegular size={14} />} onSelect={close}>
                {t('mRemove')}
              </MenuItemButton>
            ) : (
              <MenuItemButton separatorBefore danger icon={<IconTrashOutlineRegular size={14} />} disabled={pending !== null || unreadableRecord(m)}
                disabledReason={unreadableRecord(m) ? t('recordUnreadableNoRemove') : pending !== null ? t('removeWaitPending') : undefined}
                onSelect={() => { close(); setDialog('remove') }}>
                {t('mRemove')}
              </MenuItemButton>
            )}
          </>
        )}
      </MoreMenu>
    </span>
  )
  const machineHead = (
    <PageHead
      icon={<MachineGlyph platform={m.platform} os={glyphOs(m, view)} size={22} />}
      title={host ? hostTitle : name}
      badge={host ? undefined : headBadge}
      actions={host ? undefined : machineActions}
      intro={(
        <span className={css.metaClip}>
          <span className={css.mHeadMeta}>
            {host && <span className={css.mono} data-host-name>{name}</span>}
            {host ? (
              <>
                {isolated && <span>{sandboxMeta}</span>}
                <span data-host-hosts={hosted}>{t(hosted === 1 ? 'hoHeadHostsOne' : 'hoHeadHosts', { n: String(hosted) })}</span>
              </>
            ) : (
              <>
                <span>{platformDesc}</span>
                <span>{sandboxMeta}</span>
              </>
            )}
          </span>
        </span>
      )}
      facts={host ? undefined : <MachineFacts m={m} read={observed.read} diskFree={diskFree} diskTotal={diskTotal} onDisk={hasDisk ? () => setSpaceOpen(true) : null} />}
    />
  )
  const lowSpaceTab: MachineTab = tabs.some((x) => x.value === 'images') ? 'images' : hasSandboxTab ? 'sandboxes' : 'stores'
  const showStoppedBanner = m.state === 'stopped' && (!block || engine)
  const banners = (showStoppedBanner || lowSpace) ? (
    <div className={css.mBanners}>
      {showStoppedBanner && (
        <div className={css.mBanner} data-tone="neutral" role="status" data-machine-banner="stopped">
          <p>{sandboxCount === 0 ? t('mDownEmpty', { machine: name }) : t(sandboxCount === 1 ? 'mDownOne' : 'mDown', { machine: name, n: String(sandboxCount) })}</p>
          <Button variant="outline" size="sm" disabled={pending !== null || startGuard.settling} aria-disabled={startGuard.settling || undefined}
            aria-label={t('powerFor', { action: t('actStartMachine'), name })}
            onClick={startGuard(() => { void run('start', startAction(m)) })}>
            {t('actStartMachine')}
          </Button>
        </div>
      )}
      {lowSpace && (
        <div className={css.mBanner} data-tone="warning" role="status" data-machine-banner="low-space">
          <p>{t('mLowNote', { machine: name, free: spaceSize(diskFree) })}</p>
          <Button variant="outline" size="sm" onClick={() => setTab(lowSpaceTab)}>
            {labels[lowSpaceTab]}
          </Button>
        </div>
      )}
    </div>
  ) : null
  return (
    <Page label={name}>
      {/* a machine's head line (name, kind, CPU and memory, disk, Sandboxes) tops every tab; the host's is its Overview's */}
      {!host ? (
        <div className={css.ovHead} data-machine-head={m.name}>
          {/* name, state and controls; under it the kind and count, then CPU, memory and disk on one quiet line (every tab) */}
          {machineHead}
        </div>
      )
        : tab !== 'overview' && <h1 className={css.srOnly}>{hostTitle}</h1>}
      <TabWarnings warnings={{ sandboxes: sbWarn }} totals={{ sandboxes: tipSandboxesLabel(sandboxCount, t) }} t={t}>
        <TabBar label={t('machineTabs', { name })} active={tab} onSelect={(key) => setTab(key as MachineTab)}
          actions={(
            <span className={css.tabControls} data-machine-controls={m.name}>
              {tab === 'machines' ? (
                <>
                  <Button variant="outline" size="sm" icon={<IconPlusOutlineRegular size={13} />} onClick={() => setNewMachine(true)} data-new-machine>
                    {t('newMachine')}
                  </Button>
                  <span className={css.tabControlsRule} aria-hidden="true" />
                </>
              ) : null}
              {tab === 'sandboxes' && sandboxCount > 0 && !sandboxesTab ? (
                <>
                  <Button variant="outline" size="sm" icon={<IconPlusOutlineRegular size={13} />} disabled={!canSandbox}
                    title={canSandbox ? undefined : t('sandboxAfterPower')} onClick={() => setCreating(true)}>
                    {t('actNewHere')}
                  </Button>
                  <span className={css.tabControlsRule} aria-hidden="true" />
                </>
              ) : null}
              {host ? headBadge : null}
              {host ? machineActions : null}
            </span>
          )}
          tabs={tabs.map((x) => x.value === 'sandboxes'
            ? tabWithWarnings({
              key: 'sandboxes',
              label: x.label,
              total: sandboxCount,
              warnings: sbWarn,
              t,
              unit: 'sandboxes',
              id: `${ids}-sandboxes`,
              controls: `${ids}-sandboxes-panel`,
            })
            : {
              key: x.value,
              label: x.label,
              ...(x.value === 'stores' ? { count: storeCount } : {}),
              id: `${ids}-${x.value}`,
              controls: `${ids}-${x.value}-panel`,
            })} />
      </TabWarnings>
      {banners}

      {tab === 'log' ? (
        <div ref={tabPanel} className={clsx(logCss.tabPanel, touchLinks)} role="tabpanel" id={`${ids}-log-panel`} aria-labelledby={`${ids}-log`}>
          {notices}
          {host ? <HostLogs m={m} /> : (
            <LogPane kind="machine" name={m.name} label={t('workerLogOf', { name })}
              unavailable={state.state === 'stopped' ? { message: t('logMachineStopped') } : null} />
          )}
        </div>
      ) : tab === 'terminals' ? (
        <div ref={tabPanel} className={clsx(logCss.tabPanel, touchLinks)} role="tabpanel" id={`${ids}-terminals-panel`} aria-labelledby={`${ids}-terminals`}>
          {notices}
          {/* every Sandbox on the Mac (the built-in `host` environment among them) with its Workspaces, as a machine's Workspaces tab has them */}
          {macSandboxes && sandboxCount > 0 && sandboxesTab
            ? sandboxesTab(m, view, { canCreate: canSandbox, onCreate: () => setCreating(true) })
            : <HostWorkspaces m={m} view={view} host={hostTitle} onOpenFiles={undefined} />}
        </div>
      ) : tab === 'machines' ? (
        <div ref={tabPanel} className={clsx(logCss.tabPanel, touchLinks)} role="tabpanel" id={`${ids}-machines-panel`} aria-labelledby={`${ids}-machines`}>
          {notices}
          <HostMachines m={m} go={go} onAddStore={onAddStore}
            newMachine={<Button variant="outline" size="sm" icon={<IconPlusOutlineRegular size={13} />} onClick={() => setNewMachine(true)}>{t('newMachine')}</Button>} />
        </div>
      ) : tab !== 'overview' ? (
        <div ref={tabPanel} className={clsx(logCss.tabPanel, touchLinks)} role="tabpanel" id={`${ids}-${tab}-panel`} aria-labelledby={`${ids}-${tab}`}>
          {notices}
          {tab === 'sandboxes' ? (sandboxesTab ? sandboxesTab(m, view, { canCreate: canSandbox, onCreate: () => setCreating(true) }) : <SandboxesTab m={m} view={view} canCreate={canSandbox} onCreate={() => setCreating(true)} />)
            : tab === 'stores' ? (storesTab ? storesTab(m.name) : <StoresTab m={m} view={view} onAddStore={onAddStore} />)
            : <ImagesTab m={m} taken={view.sandboxes.map((b) => b.name)} canCreate={canSandbox} />}
        </div>
      ) : (
      <div ref={tabPanel} className={clsx(logCss.tabPanel, touchLinks)} role="tabpanel" id={`${ids}-overview-panel`} aria-labelledby={`${ids}-overview`}>
        <div className={css.ovHead}>{machineHead}</div>
        <MachineOverview m={m} view={view} live={live} pending={pending} onDisk={hasDisk ? () => setSpaceOpen(true) : null}
          onNewMachine={() => setNewMachine(true)}
          troubled={!!(reason || block || error !== null || state.state === 'unresolved')}
          notices={notices}
          fallback={(
            // without the sampler's read (no machine.stats, or not read yet): the facts as the record has them
            <dl className={css.factRow} aria-label={t('resources')}>
              <div><dt>{t(observed.offered ? 'disk' : 'freeDisk')}</dt><dd><DiskLine m={m} view={view} /></dd></div>
              <div><dt>{t('cpuMemory')}</dt><dd>{observed.offered && observed.read?.stats ? <ObservedCpuMemory read={observed.read} /> : resourcesOf(m, t)}</dd></div>
            </dl>
          )}
          actions={(
            <>
              <DoctorAction api={api} t={doctorT} target="machine" name={m.name} label={doctorT('runDiagnostics')} />
              {BUILT_IN.has(m.platform) && hasSettings(m) && (
                <Button size="sm" variant="outline" icon={<IconSettingsOutlineRegular size={13} />} onClick={() => setDialog('settings')}>{t('updateSettings')}</Button>
              )}
            </>
          )}
          onRemove={() => setDialog('remove')} />
      </div>
      )}

      {logOpen && (
        <DialogFrame wide onClose={() => setLogOpen(false)} closeLabel={t('close')} title={t('workerLogOf', { name })}
          bodyClassName={css.logDialogBody} footer={<Button variant="outline" onClick={() => setLogOpen(false)}>{t('close')}</Button>}>
          <LogPane kind="machine" name={m.name} label={t('workerLogOf', { name })}
            unavailable={state.state === 'stopped' ? { message: t('logMachineStopped') } : null} />
        </DialogFrame>
      )}
      {spaceOpen && <SpaceDialog m={m} onClose={() => setSpaceOpen(false)} onTab={(x) => { setSpaceOpen(false); setTab(x) }} />}
      {newMachine && <AddMachineDialog view={view} platforms={view.platforms} onClose={() => setNewMachine(false)} onMade={(made) => { setNewMachine(false); go({ kind: 'machine', name: made }) }} />}
      {creating && <NewSandboxDialog machine={m} taken={view.sandboxes.map((b) => b.name)} onClose={() => setCreating(false)} />}
      <MachineDialogs m={m} dialog={dialog} onClose={() => setDialog(null)} pending={pending} run={run} onRemoved={() => go({ kind: 'board' })} />
    </Page>
  )
}
