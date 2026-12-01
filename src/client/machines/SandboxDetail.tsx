/**
 * One Sandbox's page: the tab bar (`Overview`, `Workspaces`, `Files`, `Log`)
 * opens every view, its right end holding the Sandbox's state, primary action
 * and ⋯ menu (SandboxHeader.tsx); the head (icon, name, metadata) opens the
 * Overview, so the other views keep the whole page. Drawn from the
 * `sandbox.list` row until `sandbox.get` answers.
 */
import clsx from 'clsx'
import { useId, useRef, useState, type ReactNode } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
import { usePageReading } from '../storage/PaneBar.tsx'
import { writeFilesPlace } from '../storage/tabs.ts'
import { LinkButton, LoadError, Loading, Notice, Page, PageHead, Refusal, touchLinks } from '../ui/index.tsx'
import { TabBar, useTabEnter } from '../ui/TabBar.tsx'
import { useMachinesContext } from './context.tsx'
import { useDetailTab } from './detail-tabs.ts'
import { SandboxGlyph } from './icons.tsx'
import { InspectFiles } from './InspectFiles.tsx'
import { LogPane } from './LogPane.tsx'
import type { View } from './context.tsx'
import { clearingCall, sandboxGone, sandboxState, unresolvedOf } from './model.ts'
import { PowerButton, useMachineRun } from './parts.tsx'
import { SandboxHeader } from './SandboxHeader.tsx'
import { SandboxMenu, useClose, useSandboxRead } from './Sandboxes.tsx'
import { SandboxOverview } from './SandboxOverview.tsx'
import { SandboxTerminals } from './SandboxTerminals.tsx'
import { DeleteSandboxDialog } from './DeleteSandbox.tsx'
import css from './machines.module.css'
import logCss from './log.module.css'

export function SandboxDetail({ machine, name, go, refreshKey }: { refreshKey?: number, machine: string, name: string, go: (view: View) => void }): ReactNode {
  const { t, refusal, kind, useMachines } = useMachinesContext()
  const listed = useMachines((s) => (s.data?.available ? s.data.sandboxes.find((b) => b.name === name) : undefined))
  const parent = useMachines((s) => (s.data?.available ? s.data.machines.find((m) => m.name === machine) : undefined))
  const hasLog = useMachines((s) => (s.data?.available ? s.data.features?.inspect?.sandboxLog === true : false))
  const hasFiles = useMachines((s) => (s.data?.available ? s.data.features?.inspect?.files === true : false))
  const detail = useSandboxRead(name, listed?.state, listed?.workspaces, refreshKey)
  usePageReading(detail.loading)
  const closing = useClose(name)
  const machineRun = useMachineRun()
  const machineTitle = machine
  // 'terminals' keeps its stored value; it reads "Workspaces"
  const tabs: { value: 'overview' | 'terminals' | 'files' | 'log', label: string }[] = [
    { value: 'overview', label: t('tabOverview') },
    { value: 'terminals', label: t('tabWorkspaces') },
    ...(hasFiles ? [{ value: 'files' as const, label: t('tabFiles') }] : []),
    ...(hasLog ? [{ value: 'log' as const, label: t('tabDaemonLog') }] : []),
  ]
  const [tab, setTab] = useDetailTab('sandbox', name, tabs.map((x) => x.value), 'overview')
  const tabPanel = useRef<HTMLDivElement | null>(null)
  useTabEnter(tabPanel, tab)
  const [focus, setFocus] = useState<{ ws: string, n: number } | null>(null)
  const [removing, setRemoving] = useState(false)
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
  const ended = sandboxGone({ state, reason })
  const hideStateBanner = uiState === 'stopped' || uiState === 'machineDown'
  // an earlier LayerFS build's Sandbox (records layout 3): nothing runs it now; Remove is its one fix
  const legacy = !!(info?.legacy || listed?.legacy)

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
        hideContinue={tab === 'overview'}
        hideTerminal={tab === 'terminals'}
        closing={closing}
        onOpenTerminals={() => openTerminals()}
        onMachine={() => go({ kind: 'machine', name: machine })}
        onDeleted={() => go({ kind: 'machine', name: machine })}
        showHead={tab === 'overview'}
        bar={(controls) => (
          <TabBar
            label={t('machineTabs', { name })}
            active={tab}
            onSelect={(key) => setTab(key as typeof tab)}
            actions={controls}
            tabs={tabs.map((x) => ({ key: x.value, label: x.label, id: `${ids}-${x.value}`, controls: `${ids}-${x.value}-panel` }))}
          />
        )}
      />

      {tab !== 'overview' && uiState === 'stopped' && (
        <div className={css.sbStateBanner} data-tone="danger" role="status" data-sandbox-banner="stopped">
          <p>{t('stoppedLine', { name })}</p>
          <Button variant="outline" size="sm" onClick={() => setTab('overview')}>{t('actDetails')}</Button>
        </div>
      )}
      {tab !== 'overview' && uiState === 'machineDown' && (
        <div className={css.sbStateBanner} data-tone="neutral" role="status" data-sandbox-banner="machineDown">
          <p>{t('machineDownLine', { machine: machineTitle, name })}</p>
          {parent && <PowerButton m={parent} pending={machineRun.pending} run={machineRun.run} startLabel={t('actStartMachine')} />}
        </div>
      )}
      {machineRun.error != null && <Refusal error={machineRun.error} labels={refusal} />}
      {legacy && (
        <div className={css.sbStateBanner} data-tone="warning" role="status" data-sandbox-banner="legacy">
          <p>{t('legacyLine', { name })}</p>
          <Button variant="outline" size="sm" disabled={closing.busy} onClick={() => setRemoving(true)}>{t('actDelete')}</Button>
        </div>
      )}
      {removing && (
        <DeleteSandboxDialog name={name} sandbox={listed} info={info ?? undefined} closing={closing}
          onClose={() => setRemoving(false)} onDeleted={() => go({ kind: 'machine', name: machine })} />
      )}
      {((!hideStateBanner && ((info && (info.refusal || (info.state !== 'ready' && info.message))) || calls || (info && detail.error != null))) || closing.error !== null || !!closing.unknown?.length) && (
        <Notice tone="danger" className={clsx(css.sbNoticeBanner, touchLinks)}>
          {!hideStateBanner && info && info.state !== 'ready' && info.message && (
            <p>{t('wsUnavailable', { reason: info.message })}{hasLog && tab !== 'log' ? <> · <LinkButton onClick={() => setTab('log')}>{t('openDaemonLog')}</LinkButton></> : null}</p>
          )}
          {!hideStateBanner && info?.refusal && <Refusal error={info.refusal} labels={refusal} compact />}
          {!hideStateBanner && info && detail.error != null && <Refusal error={detail.error} labels={refusal} compact />}
          {!hideStateBanner && calls && <p><code>{t('clearingCall', { status: calls.status, clear: calls.clear })}</code></p>}
          {closing.error !== null && <Refusal error={closing.error} labels={refusal} />}
          {!!closing.unknown?.length && <p>{t('forceClosedUnknown', { list: closing.unknown.join(', ') })}</p>}
        </Notice>
      )}

      {tab === 'overview' ? (
        <div ref={tabPanel} className={clsx(logCss.tabPanel, touchLinks)} role="tabpanel" id={`${ids}-overview-panel`} aria-labelledby={`${ids}-overview`}>
          <SandboxOverview
            name={name}
            machine={machine}
            machineTitle={machineTitle}
            uiState={uiState}
            info={info}
            listed={listed}
            listedWorkspaces={listed?.workspaces ?? null}
            loading={detail.error == null}
            error={detail.error}
            onRetry={detail.reload}
            onWorkspaces={openTerminals}
            onOpenFiles={openFiles}
            onChanged={detail.reload}
            onOpenLog={hasLog ? () => setTab('log') : undefined}
            onMachine={() => go({ kind: 'machine', name: machine })}
            onDeleted={() => go({ kind: 'machine', name: machine })}
            hasFiles={hasFiles}
            hasLog={hasLog}
          />
        </div>
      ) : tab === 'files' ? (
        <div ref={tabPanel} className={clsx(logCss.tabPanel, touchLinks)} role="tabpanel" id={`${ids}-files-panel`} aria-labelledby={`${ids}-files`}>
          <InspectFiles
            kind="sandbox"
            name={name}
            label={t('filesOf', { name })}
            workspaces={info?.workspaces ?? null}
            project={project}
            sandboxStopped={uiState === 'stopped'}
            onOpenLog={hasLog ? () => setTab('log') : undefined}
            logTab={hasLog ? t('tabDaemonLog') : undefined}
          />
        </div>
      ) : tab === 'log' ? (
        <div ref={tabPanel} className={clsx(logCss.tabPanel, touchLinks)} role="tabpanel" id={`${ids}-log-panel`} aria-labelledby={`${ids}-log`}>
          <LogPane
            kind="sandbox"
            name={name}
            label={t('daemonLogOf', { name })}
            paused={uiState === 'machineDown'}
            final={ended || uiState === 'stopped'}
            foldStale={uiState === 'stopped'}
          />
        </div>
      ) : (
        <div ref={tabPanel} className={clsx(logCss.tabPanel, touchLinks)} role="tabpanel" id={`${ids}-terminals-panel`} aria-labelledby={`${ids}-terminals`} data-sandbox-terminals>
          {uiState === 'stopped' || uiState === 'machineDown' ? (
            <SandboxTerminals
              info={info}
              uiState={uiState}
              machineTitle={machineTitle}
              onChanged={detail.reload}
              onViewFiles={hasFiles ? () => openFiles() : undefined}
              onStartMachine={parent ? <PowerButton m={parent} pending={machineRun.pending} run={machineRun.run} startLabel={t('actStartMachine')} /> : undefined}
            />
          ) : !info ? (
            detail.error != null
              ? <LoadError title={t('readSandboxFailed')} error={detail.error} labels={refusal} retryLabel={t('retry')} onRetry={detail.reload} />
              : <Loading label={t('readingSandbox')} />
          ) : (
            <SandboxTerminals info={info} uiState={uiState} machineTitle={machineTitle} onChanged={detail.reload} focus={focus} onOpenFiles={hasFiles ? () => openFiles() : undefined} />
          )}
        </div>
      )}
    </Page>
  )
}
