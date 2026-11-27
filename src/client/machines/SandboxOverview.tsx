/**
 * A Sandbox page's Overview tab (SandboxDetail.tsx renders the persistent head
 * above the tab bar):
 *
 * - Stopped (`uiState === 'stopped'`): top SB panel (SandboxStopped.tsx) +
 *   Space + collapsed Technical details.
 * - Running / machine-stopped: Workspaces ("+ Mount a Workspace..." when
 *   running; "Machine stopped — unreadable" without action buttons when
 *   machineDown) + Space + collapsed Technical details.
 */
import { useMemo, useState, type ReactNode } from 'react'
import { Button, IconPlusOutlineRegular, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import { Loading } from '../ui/index.tsx'
import { dateTime } from '../ui/locale-sync.ts'
import { cachedAnswer, type Query } from '../ui/use-query.ts'
import { useMachinesContext } from './context.tsx'
import { useImageName, useSandboxImages } from './ImageMenu.tsx'
import { useMetrics } from './MachineStats.tsx'
import { latest, processors, sandboxFigures, upTime, unitsOf, type MetricsSnapshot } from './metrics.ts'
import { useWords } from './MetricsViews.tsx'
import {
  daemonSlots, gib, overlayCount, workspaceCapacity, workspaceName,
  type MachineInfo, type MachineSandbox, type SandboxActivity, type SandboxImagesView, type SandboxInfo,
  type SandboxState as SandboxUiState, type WorkspaceInfo,
} from './model.ts'
import { workspaceOffer } from './notices.ts'
import { useSandboxActivity } from './Sandboxes.tsx'
import { SandboxStopped } from './SandboxStopped.tsx'
import { NewWorkspace } from './SandboxTerminals.tsx'
import { sandboxSpaceReason, spaceSize, type SpaceView } from './space.ts'
import { useMachineSpace } from './SpaceViews.tsx'
import { MachineEmpty, MachineError, MachineSkeleton, SkeletonBlock } from './states.tsx'
import { orderWorkspaces } from './terminal.ts'
import { shortDigest } from '../../shared/doctor.ts'
import css from './machines.module.css'

export interface SandboxOverviewProps {
  name: string
  machine: string
  /** The machine's title with its kind ("native (Native)"). */
  machineTitle?: string | undefined
  uiState: SandboxUiState | (string & {})
  info: SandboxInfo | null
  listed?: MachineSandbox | undefined
  listedWorkspaces?: number | null
  endedAt?: number | null | undefined
  loading: boolean
  error?: unknown
  onRetry?: () => void
  fallback?: ReactNode
  onWorkspaces: (ws?: string) => void
  onOpenFiles: (path?: string) => void
  onChanged: () => void
  onOpenLog?: (() => void) | undefined
  onDeleted?: (() => void) | undefined
  hasFiles: boolean
  hasLog?: boolean | undefined
}

export function SandboxOverview(p: SandboxOverviewProps): ReactNode {
  const {
    name, machine, machineTitle, uiState, info, listed, listedWorkspaces = null, endedAt,
    loading, error = null, onRetry, onWorkspaces, onOpenFiles, onChanged, onOpenLog, onDeleted,
    hasFiles, hasLog = false,
  } = p
  const { useMachines } = useMachinesContext()
  const m = useMachines((s) => (s.data?.available ? s.data.machines.find((x) => x.name === machine) ?? null : null))
  const metrics = useMachines((s) => (s.data?.available ? s.data.features?.inspect?.machineStats === true : false))
  const space = useMachineSpace(m ?? { name: machine, state: 'unknown' })
  const { offered: metricsOffered, snapshot } = useMetrics(machine)
  const activity = useSandboxActivity(uiState === 'running' ? [name] : [])
  const metricsClosedAt = useMemo(
    () => (metrics && metricsOffered && snapshot.loaded ? sandboxFigures(snapshot, name)?.closedAt ?? null : null),
    [metrics, metricsOffered, snapshot, name],
  )

  if (uiState === 'stopped') {
    return (
      <div className={css.sbOverview} data-sandbox-overview={name}>
        <SandboxStopped
          name={name}
          machine={machine}
          machineTitle={machineTitle ?? machine}
          sandbox={listed}
          info={info}
          endedAt={endedAt ?? metricsClosedAt}
          branches={listed?.branches ?? null}
          hasLog={hasLog}
          onViewFiles={() => onOpenFiles()}
          onOpenLog={onOpenLog}
          onDeleted={onDeleted}
        />
        <SpaceCard
          name={name}
          uiState={uiState}
          metrics={metrics}
          metricsOffered={metricsOffered}
          snapshot={snapshot}
          space={space}
          m={m}
        />
        <TechDetails info={info} machine={machine} />
      </div>
    )
  }

  return (
    <div className={css.sbOverview} data-sandbox-overview={name}>
      <WorkspacesCard
        name={name}
        info={info}
        listedBranches={listed?.branches ?? null}
        listedWorkspaces={listed?.workspaces ?? listedWorkspaces}
        loading={loading}
        error={error}
        onRetry={onRetry}
        activity={activity.data?.[name]}
        uiState={uiState}
        hasFiles={hasFiles}
        onWorkspaces={onWorkspaces}
        onOpenFiles={onOpenFiles}
        onChanged={onChanged}
      />
      <SpaceCard
        name={name}
        uiState={uiState}
        metrics={metrics}
        metricsOffered={metricsOffered}
        snapshot={snapshot}
        space={space}
        m={m}
      />
      <TechDetails info={info} machine={machine} />
    </div>
  )
}

// ---------------------------------------------------------------- workspaces

function formatDoing(
  ws: WorkspaceInfo,
  activityRow: SandboxActivity | undefined,
  uiState: string,
  nowMs: number,
  t: ReturnType<typeof useMachinesContext>['t'],
): string {
  const actWs = activityRow?.workspaces?.find(
    (a) => (a.ws && a.ws === ws.ws) || a.name === workspaceName(ws) || (a.branch && a.branch === ws.branch),
  )
  const runs = actWs && actWs.running != null ? actWs.running : (ws.running ?? [])
  if (runs.length > 0) {
    const first = runs[0]!
    const cmd = first.program?.trim() || t('alsoProgramUnknown')
    const base = first.started > 0 ? t('sbWorkspaceDoingBusy', { cmd, dur: upTime(first.started, nowMs, unitsOf(t)) }) : cmd
    return runs.length > 1 ? `${base} +${runs.length - 1}` : base
  }
  return uiState === 'running' ? t('stateIdle') : t('stateStopped')
}

function formatChanges(
  ws: WorkspaceInfo,
  activityRow: SandboxActivity | undefined,
  t: ReturnType<typeof useMachinesContext>['t'],
): string {
  const actWs = activityRow?.workspaces?.find(
    (a) => (a.ws && a.ws === ws.ws) || a.name === workspaceName(ws) || (a.branch && a.branch === ws.branch),
  )
  const count = actWs?.changes ? actWs.changes.files : ws.dirty ? overlayCount(ws.dirty) : null
  const countText = count == null ? null : count === 0 ? t('changesNone') : count === 1 ? t('changesOne') : t('changesN', { n: String(count) })
  const overlayText = ws.overlayBytes != null ? spaceSize(ws.overlayBytes) : null
  return [countText, overlayText].filter(Boolean).join(' · ')
}

function WorkspacesCard({
  name, info, listedBranches, listedWorkspaces, loading, error, onRetry, activity, uiState, hasFiles, onWorkspaces, onOpenFiles, onChanged,
}: {
  name: string
  info: SandboxInfo | null
  listedBranches: readonly string[] | null
  listedWorkspaces: number | null
  loading: boolean
  error: unknown
  onRetry?: (() => void) | undefined
  activity: SandboxActivity | undefined
  uiState: string
  hasFiles: boolean
  onWorkspaces: (ws?: string) => void
  onOpenFiles: (path?: string) => void
  onChanged: () => void
}): ReactNode {
  const { t } = useMachinesContext()
  const [mounting, setMounting] = useState(false)
  const isMachineDown = uiState === 'machineDown'
  const workspaces = useMemo(() => (info ? orderWorkspaces(info.workspaces) : []), [info])
  const syntheticBranches = useMemo(
    () => (isMachineDown && workspaces.length === 0 ? (listedBranches ?? []).filter(Boolean) : []),
    [isMachineDown, workspaces.length, listedBranches],
  )
  const capacity = info ? workspaceCapacity(info) : null
  const offer = info && !isMachineDown ? workspaceOffer(info, workspaces.length, capacity ?? 0) : { show: false, why: null }
  const canMount = !isMachineDown && !!info && offer.show && offer.why === null
  const mountTip = offer.why === 'termFull' && capacity != null
    ? t('sbMountDisabledFull', { n: String(capacity) })
    : offer.why === 'termAddOffline'
      ? t('sbMountDisabledStopped')
      : undefined
  const nowMs = Date.now()
  const skRows = listedWorkspaces != null && listedWorkspaces > 0 ? Math.min(listedWorkspaces, 3) : 2

  return (
    <section className={css.sbPanel} data-sandbox-workspaces={name}>
      <header className={css.sbPanelHead}>
        <h2 className={css.sbPanelTitle}>{t('secWorkspaces')}</h2>
        <div className={css.sbPanelAside}>
          {!info && listedWorkspaces != null && (
            <span>{t('sbovMounted', { n: String(listedWorkspaces) })}</span>
          )}
          {offer.show && (
            <Button
              variant="outline"
              size="sm"
              icon={<IconPlusOutlineRegular size={13} />}
              disabled={!canMount}
              title={mountTip}
              onClick={() => setMounting(true)}
            >
              {t('actMount')}
            </Button>
          )}
        </div>
      </header>

      {isMachineDown && syntheticBranches.length > 0 ? (
        <div className={css.sbMounts}>
          {syntheticBranches.map((branch) => (
            <div key={`branch:${branch}`} className={css.sbMountRow} data-workspace-row={branch}>
              <div className={css.sbMountIdent}>
                <span className={css.sbMountName}>{branch}</span>
              </div>
              <div className={css.sbDoing}>—</div>
              <div className={css.sbChanges}>{t('changesUnknown')}</div>
            </div>
          ))}
        </div>
      ) : !info ? (
        loading && error == null ? (
          <MachineSkeleton label={t('readingSandbox')}>
            {Array.from({ length: skRows }, (_, i) => (
              <SkeletonBlock key={i} className={css.skListRow} />
            ))}
          </MachineSkeleton>
        ) : isMachineDown ? (
          <MachineEmpty
            compact
            title={listedWorkspaces === 0 ? t('sbNoWorkspacesBody') : t('changesUnknown')}
          />
        ) : (
          <MachineError
            compact
            error={error ?? null}
            title={t('readSandboxFailed')}
            retryLabel={t('retry')}
            onRetry={onRetry}
          />
        )
      ) : workspaces.length === 0 ? (
        <MachineEmpty
          compact
          title={isMachineDown && listedWorkspaces && listedWorkspaces > 0 ? t('changesUnknown') : t('sbNoWorkspacesBody')}
          action={canMount ? (
            <Button variant="outline" size="sm" icon={<IconPlusOutlineRegular size={13} />} onClick={() => setMounting(true)}>
              {t('actMount')}
            </Button>
          ) : undefined}
        />
      ) : (
        <div className={css.sbMounts}>
          {workspaces.map((ws) => {
            const label = workspaceName(ws)
            const doing = isMachineDown ? '—' : formatDoing(ws, activity, uiState, nowMs, t)
            const changes = isMachineDown ? t('changesUnknown') : formatChanges(ws, activity, t)
            return (
              <div key={ws.ws} className={css.sbMountRow} data-workspace-row={label}>
                <div className={css.sbMountIdent}>
                  <span className={css.sbMountName}>{label}</span>
                  {ws.branch && <span className={css.sbBranch}>{ws.branch}</span>}
                </div>
                <div className={css.sbDoing} title={doing}>{doing}</div>
                {changes && <div className={css.sbChanges}>{changes}</div>}
                {!isMachineDown && (
                  <div className={css.sbMountActions}>
                    <Button variant="outline" size="sm" onClick={() => onWorkspaces(ws.ws)}>{t('sbWorkspaceTerminal')}</Button>
                    {hasFiles && <Button variant="outline" size="sm" onClick={() => onOpenFiles(ws.path)}>{t('sbWorkspaceFiles')}</Button>}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {mounting && info && !isMachineDown && (
        <Modal
          open
          onClose={() => setMounting(false)}
          title={t('sbWorkspaceMount')}
          closeLabel={t('close')}
          className={css.dialog}
          contentClassName={css.dialogContent}
        >
          <NewWorkspace
            info={info}
            taken={workspaces.map((w) => w.name ?? '').filter(Boolean)}
            hideTitle
            onCancel={() => setMounting(false)}
            onMounted={() => { setMounting(false); onChanged() }}
          />
        </Modal>
      )}
    </section>
  )
}

// ---------------------------------------------------------------- space

function SpaceCard({
  name, uiState, metrics, metricsOffered, snapshot, space, m,
}: {
  name: string
  uiState: string
  metrics: boolean
  metricsOffered: boolean
  snapshot: MetricsSnapshot
  space: { offered: boolean, read: Query<SpaceView | null> }
  m: MachineInfo | null
}): ReactNode {
  const { t, tw } = useMachinesContext()
  const { offered: spaceOffered, read } = space
  const fig = useMemo(() => (metrics && metricsOffered && snapshot.loaded ? sandboxFigures(snapshot, name) : null), [metrics, metricsOffered, snapshot, name])

  const cpuNow = fig && !fig.gap ? latest(fig.cpu) : null
  const memNow = fig && !fig.gap ? fig.row?.usage?.memoryCurrent ?? null : null
  const memText = memNow != null ? gib(memNow) : null
  const cpuUsed = cpuNow?.v != null ? processors(cpuNow.v) : null
  const cpuText = cpuUsed != null
    ? (fig?.cpus != null ? t('cpuOfTotal', { used: cpuUsed, total: String(fig.cpus) }) : cpuUsed)
    : null
  const perfText = uiState === 'running'
    ? memText && cpuText
      ? t('memCpuLine', { mem: memText, cpu: cpuText })
      : memText
        ? t('memOnlyLine', { mem: memText })
        : cpuText
          ? t('cpuOnlyLine', { cpu: cpuText })
          : null
    : null

  const row = spaceOffered && m ? read.data?.space?.sandboxes.find((r) => r.name === name) : undefined
  const add = (...v: (number | null)[]) => v.reduce<number>((a, b) => a + (b ?? 0), 0)
  const parts = row && row.bytes != null ? [
    { key: 'changes', label: t('spaceChanges'), size: row.overlays ?? 0 },
    { key: 'files', label: t('spaceOwn'), size: add(row.writes, row.home) },
    { key: 'runtime', label: t('spaceRuntime'), size: add(row.runtime, row.log) },
  ] : null
  const sum = parts ? parts.reduce((a, x) => a + x.size, 0) : 0
  const why = row && row.bytes == null ? sandboxSpaceReason(row.reason) : null
  const unavailableKey = uiState === 'machineDown' ? 'spaceStopped' : 'sbSpaceUnknown'

  return (
    <section className={css.sbPanel} data-sandbox-disk={name}>
      <header className={css.sbPanelHead}>
        <h2 className={css.sbPanelTitle}>{t('secSpace')}</h2>
        <div className={css.sbPanelAside}>
          {perfText && <span data-sandbox-perf>{perfText}</span>}
          {row?.bytes != null && (
            <strong data-sandbox-disk-total>
              {row.reason === 'deadline' ? t('spaceAtLeast', { size: spaceSize(row.bytes) }) : spaceSize(row.bytes)}
            </strong>
          )}
        </div>
      </header>
      {!spaceOffered || !m ? (
        <p className={css.muted}>{t(unavailableKey)}</p>
      ) : !row ? (
        read.data === undefined ? <Loading label={t('sbovReadingDisk')} /> : <p className={css.muted}>{t(unavailableKey)}</p>
      ) : why ? (
        <p className={css.muted}>{t('spaceNotReadBecause', { reason: tw(why) })}</p>
      ) : parts ? (
        <>
          <div className={css.mSpaceBar} role="img" aria-label={parts.map((x) => `${x.label} ${spaceSize(x.size)}`).join(', ')}>
            {sum > 0 && parts.map((x) => x.size > 0 && (
              <span key={x.key} className={css.mSpaceSeg} data-part={x.key} style={{ width: `${(x.size / sum) * 100}%` }} />
            ))}
          </div>
          <ul className={css.mLegend}>
            {parts.map((x) => (
              <li key={x.key} data-part={x.key}>
                <span>{x.label}</span>
                <b>{spaceSize(x.size)}</b>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  )
}

// ---------------------------------------------------------------- technical details

function TechItem({ label, children, mono, title, ...data }: { label: string, children?: ReactNode, mono?: boolean, title?: string | undefined } & Record<`data-${string}`, string | undefined>): ReactNode {
  const none = children === null || children === undefined || children === '' || children === false
  return (
    <div className={css.dtItem} data-tone={none ? 'muted' : undefined} {...data}>
      <dt>{label}</dt>
      <dd className={mono && !none ? css.mono : undefined} title={title}>{none ? '—' : children}</dd>
    </div>
  )
}

function TechDetails({ info, machine }: { info: SandboxInfo | null, machine: string }): ReactNode {
  const { t } = useMachinesContext()
  const slots = info ? daemonSlots(info) : null
  const d = info?.daemon
  const controlSummary = d === undefined ? null : !d ? t('sbProcessNotObserved') : [
    d.pid != null
      ? (d.startedAt != null ? t('sbControlProcessRunning', { pid: String(d.pid), time: dateTime(d.startedAt) }) : t('pidOf', { pid: String(d.pid) }))
      : (d.startedAt != null ? t('sbStartedAt', { time: dateTime(d.startedAt) }) : t('sbControlProcessEnded')),
    slots ? t('sbControlProcessSlots', { free: String(slots.free), total: String(slots.total) }) : null,
  ].filter(Boolean).join(' · ')

  return (
    <details className={css.mTech} data-sandbox-tech>
      <summary>{t('secTech')}</summary>
      <div className={css.mTechBody}>
        <div className={css.mPanel}>
          <dl className={css.sbTechFacts}>
            <TechItem label={t('image')} data-sbov="image">{info ? <ImageName info={info} machine={machine} /> : null}</TechItem>
            <TechItem label={t('runtime')} data-sbov="runtime">{info ? info.backend ?? null : null}</TechItem>
            <TechItem label={t('filesystemRoute')} data-sbov="route">{info?.route}</TechItem>
            <TechItem label={t('sbovId')} mono title={info?.id ?? undefined} data-sbov="id">{info?.id}</TechItem>
            <TechItem label={t('sbovDaemon')} data-sbov="control">{controlSummary}</TechItem>
          </dl>
        </div>
      </div>
    </details>
  )
}

// ---------------------------------------------------------------- image name

function ImageName({ info, machine }: { info: SandboxInfo, machine: string }): ReactNode {
  const { t, useMachines } = useMachinesContext()
  const name = info.machine ?? machine
  const parent = useMachines((s) => (s.data?.available && s.data.features?.imageStage === 1 ? s.data.machines.find((m) => m.name === name) : undefined))
  if (!info.image || info.image === 'local') return info.backend === 'native' ? <>{t('imageNone')}</> : null
  if (parent && parent.backend !== 'native') return <ReadImageName image={info.image} machine={parent} />
  return <ImageWords image={info.image} images={cachedAnswer<SandboxImagesView>(`machines:images:${name}`)} />
}

function ReadImageName({ image, machine }: { image: string, machine: MachineInfo }): ReactNode {
  const images = useSandboxImages(machine)
  return <ImageWords image={image} images={images.data} />
}

function ImageWords({ image, images }: { image: string, images: SandboxImagesView | null | undefined }): ReactNode {
  const nameOf = useImageName()
  const known = images?.ready.find((r) => r.id === image)
  if (known) return <span title={image}>{nameOf(known)}</span>
  return <span className={css.mono} title={image}>{shortDigest(image)}</span>
}
