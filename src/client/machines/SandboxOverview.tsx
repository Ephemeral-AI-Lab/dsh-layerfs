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
import clsx from 'clsx'
import { Button, IconCodeOutlineRegular, IconFolderCloseRegular, IconPlusOutlineRegular, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import { Loading, StateChip, uiCss } from '../ui/index.tsx'
import { dateTime } from '../ui/locale-sync.ts'
import { cachedAnswer, type Query } from '../ui/use-query.ts'
import { useMachinesContext } from './context.tsx'
import { SandboxGlyph } from './icons.tsx'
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
  onMachine?: (() => void) | undefined
  onDeleted?: (() => void) | undefined
  hasFiles: boolean
  hasLog?: boolean | undefined
}

/**
 * Design prototype (SB-OVERVIEW-POLISH): `localStorage['sbov-polish']` picks a
 * layout, 'a' (one grid, cards), 'b' (headings outside, unboxed lists) or 'c'
 * (technical details in the side column). Unset keeps the f2e2e2c layout.
 */
type Polish = 'a' | 'b' | 'c' | null
function readPolish(): Polish {
  try {
    const v = localStorage.getItem('sbov-polish')
    return v === 'a' || v === 'b' || v === 'c' ? v : null
  } catch { return null }
}

export function SandboxOverview(p: SandboxOverviewProps): ReactNode {
  const {
    name, machine, machineTitle, uiState, info, listed, listedWorkspaces = null, endedAt,
    loading, error = null, onRetry, onWorkspaces, onOpenFiles, onChanged, onOpenLog, onMachine, onDeleted,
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
  const v = readPolish()
  const techV = v === 'c' ? 'b' : v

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
        <TechDetails info={info} machine={machine} v={techV} />
      </div>
    )
  }

  if (uiState === 'machineDown') {
    return (
      <div className={css.sbOverview} data-sandbox-overview={name}>
        <DownNotice
          name={name}
          machine={machine}
          branches={listed?.branches ?? null}
          onMachine={onMachine}
        />
        <TechDetails info={info} machine={machine} v={techV} />
      </div>
    )
  }

  return (
    <div className={css.sbOverview} data-sandbox-overview={name}>
      <div className={css.sbOvGrid} data-polish={v ?? undefined}>
        <WorkspacesSection
          v={v}
          name={name}
          info={info}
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
        <SpaceSideCard
          name={name}
          uiState={uiState}
          metrics={metrics}
          metricsOffered={metricsOffered}
          snapshot={snapshot}
          space={space}
          m={m}
          v={v}
          after={v === 'c' ? <TechDetails info={info} machine={machine} v="c" /> : undefined}
        />
      </div>
      {v !== 'c' && <TechDetails info={info} machine={machine} v={v} />}
    </div>
  )
}

// ---------------------------------------------------------------- workspaces

function activityOf(ws: WorkspaceInfo, activityRow: SandboxActivity | undefined) {
  return activityRow?.workspaces?.find(
    (a) => (a.ws && a.ws === ws.ws) || a.name === workspaceName(ws) || (a.branch && a.branch === ws.branch),
  )
}

function wsRuns(ws: WorkspaceInfo, activityRow: SandboxActivity | undefined) {
  const actWs = activityOf(ws, activityRow)
  return actWs && actWs.running != null ? actWs.running : (ws.running ?? [])
}

function wsChangeCount(ws: WorkspaceInfo, activityRow: SandboxActivity | undefined): number | null {
  const actWs = activityOf(ws, activityRow)
  return actWs?.changes ? actWs.changes.files : ws.dirty ? overlayCount(ws.dirty) : null
}

function formatDoing(
  ws: WorkspaceInfo,
  activityRow: SandboxActivity | undefined,
  uiState: string,
  nowMs: number,
  t: ReturnType<typeof useMachinesContext>['t'],
): string {
  const runs = wsRuns(ws, activityRow)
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
  const count = wsChangeCount(ws, activityRow)
  const countText = count == null ? null : count === 0 ? t('changesNone') : count === 1 ? t('changesOne') : t('changesN', { n: String(count) })
  const overlayText = ws.overlayBytes != null ? spaceSize(ws.overlayBytes) : null
  return [countText, overlayText].filter(Boolean).join(' · ')
}

function WorkspacesSection({
  v, name, info, listedWorkspaces, loading, error, onRetry, activity, uiState, hasFiles, onWorkspaces, onOpenFiles, onChanged,
}: {
  v: Polish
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
  const busyCount = workspaces.filter((ws) => wsRuns(ws, activity).length > 0).length
  const wsCounts = workspaces.map((ws) => wsChangeCount(ws, activity))
  const anyCount = wsCounts.some((c) => c != null)
  const totalFiles = wsCounts.reduce<number>((sum, c) => sum + (c ?? 0), 0)
  const anyBytes = workspaces.some((ws) => ws.overlayBytes != null)
  const totalBytes = anyBytes ? workspaces.reduce((sum, ws) => sum + (ws.overlayBytes ?? 0), 0) : null
  const changesSub = anyCount && totalFiles === 0 ? t('sbovTileChangesNone') : totalBytes != null ? spaceSize(totalBytes) : null
  const filesText = totalFiles === 1 ? t('changesOne') : t('changesN', { n: String(totalFiles) })
  const summary = info && workspaces.length > 0 ? [
    busyCount > 0 ? t('sbovTileBusy', { n: String(busyCount) }) : t('sbovTileIdle'),
    anyCount ? (totalFiles === 0 ? t('sbovTileChangesNone') : t('sbpUncommitted', { files: filesText })) : null,
  ].filter(Boolean) : []
  const mountButton = offer.show ? (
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
  ) : null
  // Option A: the title and the mount button head the table card itself.
  const cardHead = v === 'a' ? (
    <div className={css.sbpCardHead}>
      <h2 className={css.sbPanelTitle}>{t('secWorkspaces')}</h2>
      <div className={css.sbPanelAside}>
        {!info && listedWorkspaces != null && <span>{t('sbovMounted', { n: String(listedWorkspaces) })}</span>}
        {mountButton}
      </div>
    </div>
  ) : null

  return (
    <>
      {v !== 'a' && <header className={css.sbWsSectionHead}>
        <div className={css.sbpHeadTitle}>
          <h2 className={css.sbPanelTitle}>{t('secWorkspaces')}</h2>
          {(v === 'b' || v === 'c') && summary.map((x) => <span key={x} className={css.sbpHeadNote}>{x}</span>)}
        </div>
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
      </header>}

      <div className={css.sbWsBody} data-sandbox-workspaces={name}>
        {!info ? (
          <div className={css.sbPanel}>
            {cardHead}
            {loading && error == null ? (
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
            )}
          </div>
        ) : workspaces.length === 0 ? (
          <div className={css.sbPanel}>
            {cardHead}
            <MachineEmpty
              compact
              title={t('sbNoWorkspacesBody')}
              action={canMount ? (
                <Button variant="outline" size="sm" icon={<IconPlusOutlineRegular size={13} />} onClick={() => setMounting(true)}>
                  {t('actMount')}
                </Button>
              ) : undefined}
            />
          </div>
        ) : (
          <>
            {(v === null || v === 'a') && <div className={css.sbWsTiles} data-sandbox-tiles={name}>
              {v === 'a' ? (
                <div className={clsx(css.mTile, css.sbWsTile)}>
                  <span>{t('sbpBusy')}</span>
                  <b>{busyCount}</b>
                  <small className={css.sbTileSub}>
                    {workspaces.length === 1 ? t('sbpOfTotalOne') : t('sbpOfTotalN', { n: String(workspaces.length) })}
                  </small>
                </div>
              ) : (
                <div className={clsx(css.mTile, css.sbWsTile)}>
                  <span>{t('secWorkspaces')}</span>
                  <b>{workspaces.length}</b>
                  <small className={css.sbTileSub}>
                    {busyCount > 0 ? t('sbovTileBusy', { n: String(busyCount) }) : t('sbovTileIdle')}
                  </small>
                </div>
              )}
              <div className={clsx(css.mTile, css.sbWsTile)}>
                <span>{t('sbListColChanges')}</span>
                <b>{anyCount ? (totalFiles === 0 ? '0' : totalFiles === 1 ? t('changesOne') : t('changesN', { n: String(totalFiles) })) : '—'}</b>
                {changesSub && <small className={css.sbTileSub}>{changesSub}</small>}
              </div>
            </div>}
            <div className={css.sbWsTable} role="table">
              {cardHead}
              <div className={css.sbWsHead} role="row">
                <span role="columnheader">{t(v === null ? 'sbovColWorkspace' : 'sbpColName')}</span>
                <span role="columnheader">{t('sbListColDoing')}</span>
                <span role="columnheader" className={css.sbWsHeadRight}>{t('sbListColChanges')}</span>
                <span role="columnheader"><span className={uiCss.srOnly}>{t('sbActionsMenu')}</span></span>
              </div>
              {workspaces.map((ws) => {
                const label = workspaceName(ws)
                const branch = ws.branch && ws.branch !== label ? ws.branch : null
                const busy = wsRuns(ws, activity).length > 0
                const doing = formatDoing(ws, activity, uiState, nowMs, t)
                const count = wsChangeCount(ws, activity)
                const changes = formatChanges(ws, activity, t)
                return (
                  <div key={ws.ws} className={css.sbWsRow} role="row" data-workspace-row={label}>
                    <span role="cell" className={css.sbWsIdent}>
                      <span className={css.sbMountName} title={label}>{label}</span>
                      {branch && <span className={css.sbBranch}>{branch}</span>}
                    </span>
                    <span role="cell" className={css.sbWsCellClip}>
                      <StateChip tone={busy ? 'info' : 'neutral'} label={doing} live={busy} dot className={css.sbWsDoing} title={doing} />
                    </span>
                    <span role="cell" className={css.sbWsChanges} data-none={count === 0 || undefined}>
                      {changes || '—'}
                    </span>
                    <span role="cell" className={css.sbWsActions}>
                      <Button variant="ghost" size="sm" icon={<IconCodeOutlineRegular size={13} />} onClick={() => onWorkspaces(ws.ws)}>
                        {t('sbWorkspaceTerminal')}
                      </Button>
                      {hasFiles && (
                        <Button variant="ghost" size="sm" icon={<IconFolderCloseRegular size={13} />} onClick={() => onOpenFiles(ws.path)}>
                          {t('sbWorkspaceFiles')}
                        </Button>
                      )}
                    </span>
                  </div>
                )
              })}
            </div>
          </>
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
      </div>
    </>
  )
}

function DownNotice({ name, machine, branches, onMachine }: {
  name: string
  machine: string
  branches: readonly string[] | null
  onMachine?: (() => void) | undefined
}): ReactNode {
  const { t } = useMachinesContext()
  const known = (branches ?? []).filter(Boolean)
  return (
    <section className={clsx(css.sbPanel, css.sbDown)} data-sandbox-down={name}>
      <span className={css.sbDownIcon} aria-hidden="true"><SandboxGlyph size={18} /></span>
      <div className={css.sbDownText}>
        <h2 className={css.sbPanelTitle}>{t('sbovDownTitle', { machine })}</h2>
        <p className={css.sbBodyNote}>{t('sbovDownBody')}</p>
        {known.length > 0 && (
          <p className={css.sbDownKnown}>
            <span>{t('secWorkspaces')}</span>
            {known.map((b) => <span key={b} className={css.sbMountName} data-workspace-row={b}>{b}</span>)}
          </p>
        )}
      </div>
      {onMachine && (
        <div className={css.sbDownActions}>
          <Button variant="outline" size="sm" onClick={onMachine}>{t('sbovViewMachine')}</Button>
        </div>
      )}
    </section>
  )
}

// ---------------------------------------------------------------- space

interface SpaceData {
  loading: boolean
  note: string | null
  total: string | null
  parts: { key: string, label: string, size: number }[] | null
  sum: number
  mem: string | null
  cpu: string | null
}

function useSpaceData(
  name: string,
  uiState: string,
  metrics: boolean,
  metricsOffered: boolean,
  snapshot: MetricsSnapshot,
  space: { offered: boolean, read: Query<SpaceView | null> },
  m: MachineInfo | null,
): SpaceData {
  const { t, tw } = useMachinesContext()
  const { offered: spaceOffered, read } = space
  const fig = useMemo(() => (metrics && metricsOffered && snapshot.loaded ? sandboxFigures(snapshot, name) : null), [metrics, metricsOffered, snapshot, name])
  const running = uiState === 'running'
  const cpuNow = running && fig && !fig.gap ? latest(fig.cpu) : null
  const memNow = running && fig && !fig.gap ? fig.row?.usage?.memoryCurrent ?? null : null
  const mem = memNow != null ? gib(memNow) : null
  const cpuUsed = cpuNow?.v != null ? processors(cpuNow.v) : null
  const cpu = cpuUsed != null ? (fig?.cpus != null ? t('cpuOfTotal', { used: cpuUsed, total: String(fig.cpus) }) : cpuUsed) : null

  const row = spaceOffered && m ? read.data?.space?.sandboxes.find((r) => r.name === name) : undefined
  const add = (...v: (number | null)[]) => v.reduce<number>((a, b) => a + (b ?? 0), 0)
  const parts = row && row.bytes != null ? [
    { key: 'changes', label: t('spaceChanges'), size: row.overlays ?? 0 },
    { key: 'files', label: t('spaceOwn'), size: add(row.writes, row.home) },
    { key: 'runtime', label: t('spaceRuntime'), size: add(row.runtime, row.log) },
  ] : null
  const sum = parts ? parts.reduce((a, x) => a + x.size, 0) : 0
  const why = row && row.bytes == null ? sandboxSpaceReason(row.reason) : null
  const unavailable = t(uiState === 'machineDown' ? 'spaceStopped' : 'sbSpaceUnknown')
  const loading = spaceOffered && !!m && !row && read.data === undefined
  const note = !spaceOffered || !m ? unavailable : !row ? (loading ? null : unavailable) : why ? t('spaceNotReadBecause', { reason: tw(why) }) : null
  const total = row?.bytes != null ? (row.reason === 'deadline' ? t('spaceAtLeast', { size: spaceSize(row.bytes) }) : spaceSize(row.bytes)) : null

  return { loading, note, total, parts, sum, mem, cpu }
}

function SpaceSideCard({
  name, uiState, metrics, metricsOffered, snapshot, space, m, v = null, after,
}: {
  v?: Polish
  after?: ReactNode
  name: string
  uiState: string
  metrics: boolean
  metricsOffered: boolean
  snapshot: MetricsSnapshot
  space: { offered: boolean, read: Query<SpaceView | null> }
  m: MachineInfo | null
}): ReactNode {
  const { t } = useMachinesContext()
  const fig = useSpaceData(name, uiState, metrics, metricsOffered, snapshot, space, m)
  const outside = v === 'b' || v === 'c'

  const card = (
    <section className={clsx(css.sbPanel, css.sbSpaceSide)} data-sandbox-disk={name}>
      {!outside && <h2 className={css.sbPanelTitle}>{t('secSpace')}</h2>}
      <div className={css.sbSpaceBig} data-sandbox-disk-total={fig.total ? '' : undefined}>{fig.total ?? '—'}</div>
      {fig.loading ? (
        <Loading label={t('sbovReadingDisk')} />
      ) : fig.note ? (
        <p className={css.mSpaceNote}>{fig.note}</p>
      ) : fig.parts ? (
        <>
          <div className={css.mSpaceBar} role="img" aria-label={fig.parts.map((x) => `${x.label} ${spaceSize(x.size)}`).join(', ')}>
            {fig.sum > 0 && fig.parts.map((x) => x.size > 0 && (
              <span key={x.key} className={css.mSpaceSeg} data-part={x.key} style={{ width: `${(x.size / fig.sum) * 100}%` }} />
            ))}
          </div>
          <ul className={css.sbSideLegend}>
            {fig.parts.map((x) => (
              <li key={x.key} data-part={x.key}>
                <span>{x.label}</span>
                <b>{spaceSize(x.size)}</b>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {(fig.mem || fig.cpu) && (
        <dl className={css.sbSideFacts} data-sandbox-perf>
          {fig.mem && <div><dt>{t('memory')}</dt><dd>{fig.mem}</dd></div>}
          {fig.cpu && <div><dt>{t('cpu')}</dt><dd>{fig.cpu}</dd></div>}
        </dl>
      )}
    </section>
  )
  if (!outside) return card
  // Options B and C: the heading sits outside the card, on the Workspace heading's line.
  return (
    <>
      <header className={css.sbpSideHead}>
        <h2 className={css.sbPanelTitle}>{t('secSpace')}</h2>
      </header>
      <div className={css.sbpSideCol}>
        {card}
        {after}
      </div>
    </>
  )
}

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
  const { t } = useMachinesContext()
  const fig = useSpaceData(name, uiState, metrics, metricsOffered, snapshot, space, m)

  return (
    <section className={css.sbPanel} data-sandbox-disk={name}>
      <header className={css.sbPanelHead}>
        <h2 className={css.sbPanelTitle}>{t('secSpace')}</h2>
        <div className={css.sbPanelAside}>
          {fig.total && <strong data-sandbox-disk-total>{fig.total}</strong>}
        </div>
      </header>
      {fig.loading ? (
        <Loading label={t('sbovReadingDisk')} />
      ) : fig.note ? (
        <p className={css.mSpaceNote}>{fig.note}</p>
      ) : fig.parts ? (
        <>
          <div className={css.mSpaceBar} role="img" aria-label={fig.parts.map((x) => `${x.label} ${spaceSize(x.size)}`).join(', ')}>
            {fig.sum > 0 && fig.parts.map((x) => x.size > 0 && (
              <span key={x.key} className={css.mSpaceSeg} data-part={x.key} style={{ width: `${(x.size / fig.sum) * 100}%` }} />
            ))}
          </div>
          <ul className={css.mLegend}>
            {fig.parts.map((x) => (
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

function TechDetails({ info, machine, v = null }: { info: SandboxInfo | null, machine: string, v?: Polish }): ReactNode {
  const { t } = useMachinesContext()
  const slots = info ? daemonSlots(info) : null
  const d = info?.daemon
  const controlSummary = d === undefined ? null : !d ? t('sbProcessNotObserved') : [
    d.pid != null
      ? (d.startedAt != null ? t('sbControlProcessRunning', { pid: String(d.pid), time: dateTime(d.startedAt) }) : t('pidOf', { pid: String(d.pid) }))
      : (d.startedAt != null ? t('sbStartedAt', { time: dateTime(d.startedAt) }) : t('sbControlProcessEnded')),
    slots ? t('sbControlProcessSlots', { free: String(slots.free), total: String(slots.total) }) : null,
  ].filter(Boolean).join(' · ')

  if (v !== null) {
    // Prototype: the control process is split into its parts, so no value wraps.
    const pid = d ? (d.pid != null ? String(d.pid) : t('sbControlProcessEnded')) : d === null ? t('sbProcessNotObserved') : null
    const started = d?.startedAt != null ? dateTime(d.startedAt) : null
    const slotText = slots ? t('sbpSlotsValue', { free: String(slots.free), total: String(slots.total) }) : null
    const env = (
      <>
        <TechItem label={t('image')} data-sbov="image">{info ? <ImageName info={info} machine={machine} /> : null}</TechItem>
        <TechItem label={t('runtime')} data-sbov="runtime">{info ? info.backend ?? null : null}</TechItem>
        <TechItem label={t('filesystemRoute')} data-sbov="route">{info?.route}</TechItem>
        <TechItem label={t('sbovId')} mono title={info?.id ?? undefined} data-sbov="id">{info?.id}</TechItem>
      </>
    )
    const control = (
      <>
        <TechItem label={t('sbpPid')} mono data-sbov="control">{pid}</TechItem>
        <TechItem label={t('sbpStarted')} data-sbov="started">{started}</TechItem>
        <TechItem label={t('sbpSlots')} data-sbov="slots">{slotText}</TechItem>
      </>
    )
    if (v === 'a') {
      return (
        <details className={css.mTech} data-sandbox-tech data-polish="a">
          <summary>{t('secTech')}</summary>
          <div className={css.sbpTechGrid}>
            <section className={css.sbPanel}>
              <h3 className={css.sbpCardTitle}>{t('sbpEnv')}</h3>
              <dl className={css.sbpFacts2}>{env}</dl>
            </section>
            <section className={css.sbPanel}>
              <h3 className={css.sbpCardTitle}>{t('sbovDaemon')}</h3>
              <dl className={css.sbpRows}>{control}</dl>
            </section>
          </div>
        </details>
      )
    }
    if (v === 'b') {
      return (
        <details className={css.mTech} data-sandbox-tech data-polish="b">
          <summary>{t('secTech')}</summary>
          <div className={css.sbpTechGrid}>
            <dl className={css.sbpList}>{env}</dl>
            <dl className={css.sbpList}>{control}</dl>
          </div>
        </details>
      )
    }
    return (
      <details className={clsx(css.mTech, css.sbpTechSide)} data-sandbox-tech data-polish="c">
        <summary>{t('secTech')}</summary>
        <dl className={css.sbpList}>{env}</dl>
        <h3 className={css.sbpListTitle}>{t('sbovDaemon')}</h3>
        <dl className={css.sbpList}>{control}</dl>
      </details>
    )
  }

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
