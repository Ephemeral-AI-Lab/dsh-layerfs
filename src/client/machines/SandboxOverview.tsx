/**
 * A Sandbox page's Overview tab (SandboxDetail.tsx renders the persistent head
 * above the tab bar; this view focuses on running state and keeps a stopped
 * fallback until RD8 replaces it):
 *
 * - Workspaces: "+ Mount a Workspace..." connected to the existing NewWorkspace
 *   flow, rows showing name/branch, what it is doing (live command + duration
 *   or idle status), uncommitted file count + overlay size, and Terminal /
 *   Files buttons.
 * - Space: total disk bytes + optional live Memory / CPU beside the title, a
 *   monochromatic 3-part bar (Changes, Its own files, Runtime and logs), and
 *   legend.
 * - Technical details: collapsed <details> disclosure with Image, Runtime,
 *   Filesystem route, Id, and control process details.
 */
import { useMemo, useState, type ReactNode } from 'react'
import { Button, IconPlusOutlineRegular, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import { Card, LinkButton, Loading } from '../ui/index.tsx'
import { dateTime } from '../ui/locale-sync.ts'
import { cachedAnswer } from '../ui/use-query.ts'
import { useMachinesContext } from './context.tsx'
import { useImageName, useSandboxImages } from './ImageMenu.tsx'
import { useMetrics } from './MachineStats.tsx'
import { latest, processors, sandboxFigures, upTime, unitsOf } from './metrics.ts'
import { useWords } from './MetricsViews.tsx'
import {
  daemonLook, daemonSlots, gib, overlayCount, workspaceCapacity, workspaceName,
  type MachineInfo, type SandboxActivity, type SandboxImagesView, type SandboxInfo, type SandboxState as SandboxUiState,
  type WorkspaceInfo,
} from './model.ts'
import { workspaceOffer } from './notices.ts'
import { useSandboxActivity } from './Sandboxes.tsx'
import { NewWorkspace } from './SandboxTerminals.tsx'
import { sandboxSpaceReason, spaceSize } from './space.ts'
import { useMachineSpace } from './SpaceViews.tsx'
import { MachineEmpty, MachineError, MachineSkeleton, SkeletonBlock } from './states.tsx'
import { orderWorkspaces } from './terminal.ts'
import { shortDigest } from '../../shared/doctor.ts'
import css from './machines.module.css'

export interface SandboxOverviewProps {
  name: string
  machine: string
  uiState: SandboxUiState | (string & {})
  info: SandboxInfo | null
  listedWorkspaces?: number | null
  loading: boolean
  error?: unknown
  onRetry?: () => void
  fallback: ReactNode
  onWorkspaces: (ws?: string) => void
  onOpenFiles: (path?: string) => void
  onChanged: () => void
  hasFiles: boolean
}

export function SandboxOverview(p: SandboxOverviewProps): ReactNode {
  const { name, machine, uiState, info, listedWorkspaces = null, loading, error = null, onRetry, fallback, onWorkspaces, onOpenFiles, onChanged, hasFiles } = p
  const { useMachines } = useMachinesContext()
  const metrics = useMachines((s) => (s.data?.available ? s.data.features?.inspect?.machineStats === true : false))
  const activity = useSandboxActivity(uiState === 'running' || uiState === 'machineDown' ? [name] : [])

  if (uiState === 'stopped') {
    return (
      <div className={css.ovStack} data-sandbox-overview={name}>
        {!metrics && fallback}
        <div className={css.sbovPair}>
          <SpaceCard name={name} machine={machine} uiState={uiState} metrics={metrics} />
          <StoppedDaemonCard info={info} loading={loading} />
        </div>
        <TechDetails info={info} machine={machine} />
      </div>
    )
  }

  return (
    <div className={css.sbOverview} data-sandbox-overview={name}>
      <WorkspacesCard
        name={name}
        info={info}
        listedWorkspaces={listedWorkspaces}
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
      <SpaceCard name={name} machine={machine} uiState={uiState} metrics={metrics} />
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
    const cmd = first.program?.trim() || t('stRunning')
    const base = first.started > 0 ? t('sbWorkspaceDoingBusy', { cmd, dur: upTime(first.started, nowMs, unitsOf(t)) }) : cmd
    return runs.length > 1 ? `${base} +${runs.length - 1}` : base
  }
  return uiState === 'running' ? t('stRunning') : t('stateStopped')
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
  const countText = count == null ? null : count === 0 ? t('sbWorkspaceClean') : count === 1 ? t('changesOne') : t('changesN', { n: String(count) })
  const overlayText = ws.overlayBytes != null ? spaceSize(ws.overlayBytes) : null
  return [countText, overlayText].filter(Boolean).join(' · ')
}

function WorkspacesCard({
  name, info, listedWorkspaces, loading, error, onRetry, activity, uiState, hasFiles, onWorkspaces, onOpenFiles, onChanged,
}: {
  name: string
  info: SandboxInfo | null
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
  const workspaces = useMemo(() => (info ? orderWorkspaces(info.workspaces) : []), [info])
  const capacity = info ? workspaceCapacity(info) : null
  const offer = info ? workspaceOffer(info, workspaces.length, capacity ?? 0) : { show: false, why: null }
  const canMount = !!info && offer.show && offer.why === null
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

      {!info ? (
        loading && error == null ? (
          <MachineSkeleton label={t('readingSandbox')}>
            {Array.from({ length: skRows }, (_, i) => (
              <SkeletonBlock key={i} className={css.skListRow} />
            ))}
          </MachineSkeleton>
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
          title={t('sbNoWorkspacesBody')}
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
            const doing = formatDoing(ws, activity, uiState, nowMs, t)
            const changes = formatChanges(ws, activity, t)
            return (
              <div key={ws.ws} className={css.sbMountRow} data-workspace-row={label}>
                <div className={css.sbMountIdent}>
                  <span className={css.sbMountName}>{label}</span>
                  {ws.branch && <span className={css.sbBranch}>{ws.branch}</span>}
                </div>
                <div className={css.sbDoing} title={doing}>{doing}</div>
                {changes && <div className={css.sbChanges}>{changes}</div>}
                <div className={css.sbMountActions}>
                  <Button variant="outline" size="sm" onClick={() => onWorkspaces(ws.ws)}>{t('sbWorkspaceTerminal')}</Button>
                  {hasFiles && <Button variant="outline" size="sm" onClick={() => onOpenFiles(ws.path)}>{t('sbWorkspaceFiles')}</Button>}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {mounting && info && (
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

function SpaceCard({ name, machine, uiState, metrics }: { name: string, machine: string, uiState: string, metrics: boolean }): ReactNode {
  const { t, tw, useMachines } = useMachinesContext()
  const m = useMachines((s) => (s.data?.available ? s.data.machines.find((x) => x.name === machine) ?? null : null))
  const { offered: spaceOffered, read } = useMachineSpace(m ?? { name: machine, state: 'unknown' })
  const { offered: metricsOffered, snapshot } = useMetrics(machine)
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
        <p className={css.muted}>{t('sbSpaceUnknown')}</p>
      ) : !row ? (
        read.data === undefined ? <Loading label={t('sbovReadingDisk')} /> : <p className={css.muted}>{t('sbSpaceUnknown')}</p>
      ) : why ? (
        <p className={css.muted}>{t('spaceNotReadBecause', { reason: tw(why) })}</p>
      ) : parts ? (
        <>
          <div className={css.sbSpaceBar} role="img" aria-label={parts.map((x) => `${x.label} ${spaceSize(x.size)}`).join(', ')}>
            {sum > 0 && parts.map((x) => x.size > 0 && (
              <span key={x.key} className={css.sbSpaceSeg} data-part={x.key} style={{ width: `${(x.size / sum) * 100}%` }} />
            ))}
          </div>
          <div className={css.sbLegend}>
            {parts.map((x) => (
              <span key={x.key} className={css.sbLegendItem}>
                <i className={css.sbLegendSwatch} data-part={x.key} aria-hidden="true" />
                {`${x.label} ${spaceSize(x.size)}`}
              </span>
            ))}
          </div>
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
    <details className={css.sbTech} data-sandbox-tech>
      <summary>{t('secTech')}</summary>
      <dl className={css.sbTechFacts}>
        <TechItem label={t('image')} data-sbov="image">{info ? <ImageName info={info} machine={machine} /> : null}</TechItem>
        <TechItem label={t('runtime')} data-sbov="runtime">{info ? info.backend ?? null : null}</TechItem>
        <TechItem label={t('filesystemRoute')} data-sbov="route">{info?.route}</TechItem>
        <TechItem label={t('sbovId')} mono title={info?.id ?? undefined} data-sbov="id">{info?.id}</TechItem>
        <TechItem label={t('sbovDaemon')} data-sbov="control">{controlSummary}</TechItem>
      </dl>
    </details>
  )
}

// ---------------------------------------------------------------- stopped fallback (RD8 replaces this)

function StoppedDaemonCard({ info, loading }: { info: SandboxInfo | null, loading: boolean }): ReactNode {
  const { t } = useMachinesContext()
  const [open, setOpen] = useState(false)
  if (!info) return loading ? <Card className={css.sbovSmall}><Loading label={t('readingSandbox')} /></Card> : null
  const look = daemonLook(info)
  const slots = daemonSlots(info)
  const retained = info.daemonCapacity?.retained
  const failures = retained?.failures ?? []
  const count = retained?.count ?? failures.length
  const d = info.daemon
  return (
    <Card className={css.sbovSmall} data-sandbox-daemon>
      <header className={css.columnHead}>
        <h3 className={css.columnTitle}>{t('sbovDaemon')}</h3>
        <span className={css.columnSpacer} />
        <span className={css.sbovTone} data-tone={look.tone}>{t(look.key)}</span>
      </header>
      {slots && slots.total > 0 && (
        <span className={css.sbovSlots} role="img" aria-label={t('sbSlotsFree', { free: String(slots.free), total: String(slots.total) })}>
          {Array.from({ length: Math.min(slots.total, 32) }, (_, i) => <i key={i} data-used={i >= slots.free || undefined} />)}
        </span>
      )}
      <p className={css.sbovLine}>
        {slots && t('sbSlotsFree', { free: String(slots.free), total: String(slots.total) })}
        {d !== undefined && (
          <span data-daemon-process={!d ? 'not-observed' : d.startedAt != null ? 'running' : 'ended'}>
            {slots ? ' · ' : ''}
            {!d ? t('sbProcessNotObserved') : [
              d.pid != null ? t('pidOf', { pid: String(d.pid) }) : t('sbNoPid'),
              d.startedAt != null ? t('sbStartedAt', { time: dateTime(d.startedAt) }) : t('sbProcessEnded'),
            ].join(' · ')}
          </span>
        )}
      </p>
      {count > 0 && (
        <p className={css.sbovLine} data-tone="warning">
          {count === 1 ? t('sbFailuresOne') : t('sbFailures', { n: String(count) })}
          {failures.length > 0 && <>{' '}<LinkButton onClick={() => setOpen((o) => !o)}>{open ? t('sbovHide') : t('sbovView')}</LinkButton></>}
        </p>
      )}
      {open && failures.length > 0 && (
        <table className={css.rows} aria-label={t('sbRetained')}>
          <thead><tr><th>{t('sbSlot')}</th><th className={css.colWide}>{t('sbCause')}</th><th>{t('sbAge')}</th></tr></thead>
          <tbody>
            {failures.map((x, i) => (
              <tr key={i}>
                <td className={css.mono}>{[x.class, x.slot].filter((v) => v != null).join(' ')}</td>
                <td className={css.colWide}>{x.cause ?? '—'}</td>
                <td className={css.muted}>{x.age_ms != null ? `${Math.round(x.age_ms / 1000)}s` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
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
