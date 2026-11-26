/**
 * One Sandbox's page. Its persistent header (SandboxHeader.tsx) renders above
 * the tabs across all four views (`Overview`, `Workspaces`, `Files`, `Log`),
 * drawn from the `sandbox.list` row until `sandbox.get` answers.
 */
import { useId, useState, type ReactNode } from 'react'
import { usePageReading } from '../storage/PaneBar.tsx'
import { writeFilesPlace } from '../storage/tabs.ts'
import { LinkButton, LoadError, Loading, Notice, Page, PageHead, Refusal } from '../ui/index.tsx'
import { TabBar } from '../ui/TabBar.tsx'
import { useMachinesContext } from './context.tsx'
import { useDetailTab } from './detail-tabs.ts'
import { SandboxGlyph } from './icons.tsx'
import { useMachineTitle } from './Inventory.tsx'
import { InspectFiles } from './InspectFiles.tsx'
import { LogPane } from './LogPane.tsx'
import type { View } from './context.tsx'
import { bytes, clearingCall, sandboxGone, sandboxState, unresolvedOf, type SandboxInfo } from './model.ts'
import { SandboxHeader } from './SandboxHeader.tsx'
import { SandboxMenu, useClose, useSandboxRead } from './Sandboxes.tsx'
import { SandboxOverview } from './SandboxOverview.tsx'
import { SandboxTerminals } from './SandboxTerminals.tsx'
import { cpuTime, reasonWords } from './stats.ts'
import css from './machines.module.css'
import logCss from './log.module.css'
import term from './terminal.module.css'

export function SandboxDetail({ machine, name, go, refreshKey }: { refreshKey?: number, machine: string, name: string, go: (view: View) => void }): ReactNode {
  const { t, tw, refusal, kind, useMachines } = useMachinesContext()
  const listed = useMachines((s) => (s.data?.available ? s.data.sandboxes.find((b) => b.name === name) : undefined))
  const parent = useMachines((s) => (s.data?.available ? s.data.machines.find((m) => m.name === machine) : undefined))
  const hasLog = useMachines((s) => (s.data?.available ? s.data.features?.inspect?.sandboxLog === true : false))
  const hasFiles = useMachines((s) => (s.data?.available ? s.data.features?.inspect?.files === true : false))
  const detail = useSandboxRead(name, listed?.state, listed?.workspaces, refreshKey)
  usePageReading(detail.loading)
  const closing = useClose(name)
  const title = useMachineTitle()
  const machineTitle = title({ name: machine, platform: parent?.platform ?? (machine === 'native' ? 'native' : '') })
  // 'terminals' keeps its stored value; it reads "Workspaces"
  const tabs: { value: 'overview' | 'terminals' | 'files' | 'log', label: string }[] = [
    { value: 'overview', label: t('tabOverview') },
    { value: 'terminals', label: t('tabWorkspaces') },
    ...(hasFiles ? [{ value: 'files' as const, label: t('tabFiles') }] : []),
    ...(hasLog ? [{ value: 'log' as const, label: t('tabDaemonLog') }] : []),
  ]
  const [tab, setTab] = useDetailTab('sandbox', name, tabs.map((x) => x.value), 'overview')
  const [focus, setFocus] = useState<{ ws: string, n: number } | null>(null)
  const ids = useId()
  const info = detail.data
  const targetMachine = info?.machine ?? listed?.machine
  const wrong = !!targetMachine && targetMachine !== machine
  // neither the list row nor sandbox.get knows it (yet): nothing to draw a head from
  if ((!info && !listed) || wrong) {
    return (
      <Page wide label={name}>
        <PageHead title={name} icon={<SandboxGlyph size={22} />}
          actions={!wrong ? <SandboxMenu name={name} op={listed?.op} closing={closing} onDeleted={() => go({ kind: 'machine', name: machine })} /> : undefined} />
        {wrong
          ? <Notice tone="danger"><p>{t('sandboxWrongMachine', { name, machine })}</p></Notice>
          : detail.error != null
            ? <LoadError title={t('readSandboxFailed')} error={detail.error} labels={refusal} retryLabel={t('retry')} onRetry={detail.reload} />
            : <Loading label={t('readingSandbox')} />}
        {closing.error != null && <Refusal error={closing.error} labels={refusal} />}
      </Page>
    )
  }
  // the head: sandbox.get's answer once it is in, the list row until then (and when it never answers)
  const state = info?.state ?? listed?.state ?? 'unknown'
  const currentOp = info ? info.op ?? null : listed?.op ?? null
  const live = info?.daemon ? info.daemon.startedAt != null : listed?.live
  const reason = info ? info.reason : listed?.reason
  const fix = info ? info.fix : listed?.fix
  const machineArg = parent ?? (info?.blockedBy?.reason === 'stopped' || listed?.blockedBy?.reason === 'stopped' ? { state: 'stopped' } : null)
  const uiState = sandboxState(
    {
      state,
      live,
      liveReason: listed?.liveReason,
      op: currentOp,
      daemon: info?.daemon,
    },
    machineArg,
  )
  const calls = unresolvedOf({ state, reason }) ? clearingCall('sandbox', name, currentOp, fix) : null
  const project = info?.project ?? listed?.project ?? null
  const machineWithKind = t('sbovMachineKind', { machine: machineTitle, kind: parent ? kind(parent.platform) : info?.platform ?? '—' })
  const logLink = hasLog && tab !== 'log' ? <LinkButton onClick={() => setTab('log')}>{t('openDaemonLog')}</LinkButton> : null
  const ended = sandboxGone({ state, reason })

  const openTerminals = (ws?: string) => {
    if (ws) setFocus((f) => ({ ws, n: (f?.n ?? 0) + 1 }))
    setTab('terminals')
  }
  const openFiles = (wsPath?: string) => {
    if (wsPath) writeFilesPlace('sandbox', name, { view: 'layerfs', path: wsPath })
    setTab('files')
  }

  return (
    <Page wide label={name}>
      <SandboxHeader
        name={name}
        machine={machine}
        machineTitle={machineWithKind}
        parent={parent}
        info={info}
        listed={listed}
        uiState={uiState}
        closing={closing}
        onOpenTerminals={() => openTerminals()}
        onMachine={() => go({ kind: 'machine', name: machine })}
        onDeleted={() => go({ kind: 'machine', name: machine })}
      />

      <TabBar className={logCss.tabsTop}
        label={t('machineTabs', { name })}
        active={tab}
        onSelect={(key) => setTab(key as typeof tab)}
        tabs={tabs.map((x) => ({ key: x.value, label: x.label, id: `${ids}-${x.value}`, controls: `${ids}-${x.value}-panel` }))}
      />

      {((info && (info.refusal || (info.state !== 'ready' && info.message))) || calls || closing.error !== null || !!closing.unknown?.length || (info && detail.error != null)) && (
        <Notice tone="danger" className={css.sbNoticeBanner}>
          {info && info.state !== 'ready' && info.message && <p>{t('wsUnavailable', { reason: info.message })}{logLink ? <> · {logLink}</> : null}</p>}
          {info?.refusal && <Refusal error={info.refusal} labels={refusal} compact />}
          {info && detail.error != null && <Refusal error={detail.error} labels={refusal} compact />}
          {calls && <p><code>{t('clearingCall', { status: calls.status, clear: calls.clear })}</code></p>}
          {closing.error !== null && <Refusal error={closing.error} labels={refusal} />}
          {!!closing.unknown?.length && <p>{t('forceClosedUnknown', { list: closing.unknown.join(', ') })}</p>}
        </Notice>
      )}

      {tab === 'overview' ? (
        <div className={logCss.tabPanel} role="tabpanel" id={`${ids}-overview-panel`} aria-labelledby={`${ids}-overview`}>
          <SandboxOverview
            name={name}
            machine={machine}
            uiState={uiState}
            info={info}
            listedWorkspaces={listed?.workspaces ?? null}
            loading={detail.error == null}
            error={detail.error}
            onRetry={detail.reload}
            fallback={info ? <UsageLine info={info} /> : null}
            onWorkspaces={openTerminals}
            onOpenFiles={openFiles}
            onChanged={detail.reload}
            hasFiles={hasFiles}
          />
        </div>
      ) : tab === 'files' ? (
        <div className={logCss.tabPanel} role="tabpanel" id={`${ids}-files-panel`} aria-labelledby={`${ids}-files`}>
          <InspectFiles
            kind="sandbox"
            name={name}
            label={t('filesOf', { name })}
            workspaces={info?.workspaces ?? null}
            project={project}
            onOpenLog={hasLog ? () => setTab('log') : undefined}
            logTab={hasLog ? t('tabDaemonLog') : undefined}
          />
        </div>
      ) : tab === 'log' ? (
        <div className={logCss.tabPanel} role="tabpanel" id={`${ids}-log-panel`} aria-labelledby={`${ids}-log`}>
          <LogPane kind="sandbox" name={name} label={t('daemonLogOf', { name })} final={ended} />
        </div>
      ) : (
        <div className={logCss.tabPanel} role="tabpanel" id={`${ids}-terminals-panel`} aria-labelledby={`${ids}-terminals`} data-sandbox-terminals>
          {!info
            ? detail.error != null
              ? <LoadError title={t('readSandboxFailed')} error={detail.error} labels={refusal} retryLabel={t('retry')} onRetry={detail.reload} />
              : <Loading label={t('readingSandbox')} />
            : <SandboxTerminals info={info} onChanged={detail.reload} focus={focus} onOpenFiles={hasFiles ? () => openFiles() : undefined} />}
        </div>
      )}
    </Page>
  )
}

/**
 * What the Sandbox's own cgroup has used (sandbox.get `usage`): fallback for
 * stopped state when machine.stats is unavailable.
 */
function UsageLine({ info }: { info: SandboxInfo }): ReactNode {
  const { t, tw } = useMachinesContext()
  if (info.usage === undefined) return null
  const u = info.usage
  if (!u) {
    return (
      <p className={term.usageLine} data-sandbox-usage="none" data-usage-reason={info.usageReason ?? ''}>
        <span>{t('sbUsage')}</span>
        <span className={css.muted}>{t('sbUsageNone', { reason: tw(reasonWords(info.usageReason ?? 'not_observed')) })}</span>
      </p>
    )
  }
  const none = t('notObserved')
  const why = info.usageReason ? tw(reasonWords(info.usageReason)) : null
  const noMemory = u.memoryCurrent == null && u.memoryPeak == null, noPids = u.pids == null
  const memory = <span data-usage-memory>· {t('sbUsageMemory', { now: u.memoryCurrent != null ? bytes(u.memoryCurrent) : none, peak: u.memoryPeak != null ? bytes(u.memoryPeak) : none })}</span>
  const pids = <span data-usage-pids>· {u.pids == null ? t('sbUsagePidsNone') : u.pids === 1 ? t('sbUsagePidsOne') : t('sbUsagePids', { n: String(u.pids) })}</span>
  return (
    <p className={term.usageLine} data-sandbox-usage="observed" data-usage-reason={info.usageReason ?? ''}>
      <span>{t('sbUsage')}</span>
      <span data-usage-cpu>{t('sbUsageCpu', { time: u.cpuUsec != null ? cpuTime(u.cpuUsec) : none })}</span>
      {why && noMemory && noPids ? <span className={css.muted} data-usage-not-measured="memory pids">· {t('sbUsageNotMeasured', { reason: why })}</span>
        : why && noMemory ? <><span className={css.muted} data-usage-not-measured="memory">· {t('sbUsageMemoryNotMeasured', { reason: why })}</span>{pids}</>
          : why && noPids ? <>{memory}<span className={css.muted} data-usage-not-measured="pids">· {t('sbUsagePidsNotMeasured', { reason: why })}</span></>
            : <>{memory}{pids}</>}
    </p>
  )
}
