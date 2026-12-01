/**
 * A Sandbox page's Overview tab, in the Machine page's shape (SandboxHeader.tsx
 * draws the head above it):
 *
 * - Usage: its Workspaces (busy or idle, of how many it holds), uncommitted
 *   files, and the space it takes.
 * - Store daemons: one per Store its Workspaces come from (sandbox get
 *   `daemons`), and the one control process with its slots.
 * - Details: where and how it runs, what is mounted, its files route and id.
 *
 * Stopped: the stop summary (SandboxStopped.tsx) leads; machine stopped: the
 * notice leads and nothing is read from the machine.
 */
import { useMemo, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { Button, IconPlusOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import { Card, LinkButton, Loading, Meter } from '../ui/index.tsx'
import { dateTime } from '../ui/locale-sync.ts'
import { cachedAnswer, type Query } from '../ui/use-query.ts'
import { useMachinesContext } from './context.tsx'
import { SandboxGlyph } from './icons.tsx'
import { useImageName, useSandboxImages } from './ImageMenu.tsx'
import { useMetrics } from './MachineStats.tsx'
import { latest, processors, sandboxFigures, upTime, unitsOf, type MetricsSnapshot } from './metrics.ts'
import {
  daemonSlots, gib, overlayCount, projectRef, sandboxStores, workspaceName, workspaceUse,
  type MachineInfo, type MachineSandbox, type SandboxActivity, type SandboxDaemon, type SandboxImagesView, type SandboxInfo,
  type SandboxState as SandboxUiState, type WorkspaceInfo,
} from './model.ts'
import { workspaceOffer } from './notices.ts'
import { useSandboxActivity } from './Sandboxes.tsx'
import { SandboxStopped } from './SandboxStopped.tsx'
import { MountWorkspaceDialog } from './SandboxTerminals.tsx'
import { sandboxSpaceReason, spaceSize, type SpaceView } from './space.ts'
import { useMachineSpace } from './SpaceViews.tsx'
import { Group, Item, KERNEL, RUNS_AS } from './Spec.tsx'
import { MachineError, MachineSkeleton, SkeletonBlock } from './states.tsx'
import { orderWorkspaces } from './terminal.ts'
import { shortDigest } from '../../shared/doctor.ts'
import css from './machines.module.css'

export interface SandboxOverviewProps {
  name: string
  machine: string
  /** The machine's title with its kind ("macos-host (Host)"). */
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

export function SandboxOverview(p: SandboxOverviewProps): ReactNode {
  const {
    name, machine, machineTitle, uiState, info, listed, listedWorkspaces = null, endedAt,
    loading, error = null, onRetry, onWorkspaces, onChanged, onOpenFiles, onOpenLog, onMachine, onDeleted, hasLog = false,
  } = p
  const { t, useMachines } = useMachinesContext()
  const m = useMachines((s) => (s.data?.available ? s.data.machines.find((x) => x.name === machine) ?? null : null))
  const metrics = useMachines((s) => (s.data?.available ? s.data.features?.inspect?.machineStats === true : false))
  const space = useMachineSpace(m ?? { name: machine, state: 'unknown' })
  const { offered: metricsOffered, snapshot } = useMetrics(machine)
  const activity = useSandboxActivity(uiState === 'running' ? [name] : [])
  const metricsClosedAt = useMemo(
    () => (metrics && metricsOffered && snapshot.loaded ? sandboxFigures(snapshot, name)?.closedAt ?? null : null),
    [metrics, metricsOffered, snapshot, name],
  )
  const fig = useSpaceData(name, uiState, metrics, metricsOffered, snapshot, space, m)
  const details = <SandboxDetailsCard name={name} machine={machine} machineTitle={machineTitle ?? machine} info={info} uiState={uiState} onMachine={onMachine} onWorkspaces={onWorkspaces} onChanged={onChanged} />

  if (uiState === 'machineDown') {
    return (
      <div className={css.ovStack} data-sandbox-overview={name}>
        <DownNotice name={name} machine={machine} branches={listed?.branches ?? null} onMachine={onMachine} />
        {details}
      </div>
    )
  }

  // nothing read yet: the shared skeleton, or why it could not be read (never an empty Sandbox)
  const unread = !info ? (
    <Card className={css.ovUsage} data-sandbox-unread={name}>
      {listedWorkspaces != null && <div className={css.ovColHead}>{t('sbovMounted', { n: String(listedWorkspaces) })}</div>}
      {loading && error == null ? (
        <MachineSkeleton label={t('readingSandbox')}>
          {Array.from({ length: 2 }, (_, i) => <SkeletonBlock key={i} className={css.skListRow} />)}
        </MachineSkeleton>
      ) : (
        <MachineError compact error={error ?? null} title={t('readSandboxFailed')} retryLabel={t('retry')} onRetry={onRetry} />
      )}
    </Card>
  ) : null

  return (
    <div className={css.ovStack} data-sandbox-overview={name}>
      {uiState === 'stopped' && (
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
      )}
      {unread ?? <UsageCard name={name} info={info!} uiState={uiState} activity={activity.data?.[name]} fig={fig} />}
      {info && uiState === 'running' && <DaemonsCard name={name} info={info} onOpenLog={onOpenLog} />}
      {details}
    </div>
  )
}

// ---------------------------------------------------------------- usage

/** One column of the Usage card (the Machine page's): its label and what it is of, then what the caller draws. */
function Column({ label, aside, children, ...data }: { label: string, aside?: string | null, children: ReactNode } & Record<`data-${string}`, string | undefined>): ReactNode {
  return (
    <div className={css.ovCol} {...data}>
      <div className={css.ovColHead} title={aside ?? undefined}>{aside ? `${label} · ${aside}` : label}</div>
      {children}
    </div>
  )
}

/** Workspaces, uncommitted files and space side by side. */
function UsageCard({ name, info, uiState, activity, fig }: {
  name: string, info: SandboxInfo, uiState: string, activity: SandboxActivity | undefined, fig: SpaceData
}): ReactNode {
  const { t } = useMachinesContext()
  const workspaces = orderWorkspaces(info.workspaces)
  const use = workspaceUse(info, workspaces.length)
  const capacity = use.capacity
  const nowMs = Date.now()
  const busy = workspaces.filter((ws) => wsRuns(ws, activity).length > 0)
  const counts = workspaces.map((ws) => ({ ws, n: wsChangeCount(ws, activity) }))
  const known = counts.every((c) => c.n != null)
  const total = counts.reduce((sum, c) => sum + (c.n ?? 0), 0)
  const dirty = counts.filter((c) => (c.n ?? 0) > 0).map((c) => workspaceName(c.ws))
  const running = uiState === 'running'
  return (
    <Card className={css.ovUsage} data-ov-usage={name}>
      <header className={css.ovUsageHead}>
        <h3 className={css.columnTitle}>{t('ovUsage')}</h3>
      </header>
      <div className={css.ovCols} data-cols={3}>
        <Column label={t('secWorkspaces')} aside={use.perStore ? t('sbovPerStore', { n: String(workspaces.length), k: String(capacity) }) : t('sbovOfCapacity', { n: String(workspaces.length), total: String(capacity) })} data-ov-tile="workspaces">
          <div className={css.ovValue}>
            {!running ? t('stateStopped') : busy.length ? (busy.length === 1 ? t('sbovTileBusyOne') : t('sbovTileBusy', { n: String(busy.length) })) : workspaces.length > 1 ? t('sbovTileIdle') : t('stateIdle')}
          </div>
          <Meter share={use.share} label={t('secWorkspaces')} tone="neutral" className={css.ovBar} />
          <div className={css.ovFoot}>
            <span>{busy.length ? formatDoing(busy[0]!, activity, uiState, nowMs, t) : workspaces.length ? t('sbovNoProgram') : t('sbNoWorkspacesBody')}</span>
          </div>
        </Column>
        <Column label={t('sbListColChanges')} data-ov-tile="uncommitted">
          <div className={css.ovValue}>{known ? total.toLocaleString() : '—'}<span className={css.ovValueOf}>{t('sbovFilesUnit')}</span></div>
          <div className={css.ovFoot}>
            <span>{!known ? t('sbovChangesUnknown') : dirty.length ? t('sbovChangesIn', { names: dirty.join(t('tipJoinNames')) }) : workspaces.length ? t('sbovAllClean') : null}</span>
          </div>
        </Column>
        <Column label={t('secSpace')} data-ov-tile="space" data-sandbox-disk={name}>
          <div className={css.ovValue} data-sandbox-disk-total={fig.total ? '' : undefined}>{fig.total ?? '—'}</div>
          {fig.loading ? <Loading label={t('sbovReadingDisk')} />
            : fig.note ? <div className={css.ovWhy} title={fig.note}>{fig.note}</div>
              : fig.parts ? (
                <>
                  <div className={css.mSpaceBar} role="img" aria-label={fig.parts.map((x) => `${x.label} ${spaceSize(x.size)}`).join(t('tipJoinNames'))}>
                    {fig.sum > 0 && fig.parts.map((x) => x.size > 0 && (
                      <span key={x.key} className={css.mSpaceSeg} data-part={x.key} style={{ width: `${(x.size / fig.sum) * 100}%` }} />
                    ))}
                  </div>
                  <div className={css.ovKeys}>
                    {fig.parts.map((x) => <span key={x.key} data-part={x.key}><i className={css.ovKey} data-part={x.key} />{`${x.label} ${spaceSize(x.size)}`}</span>)}
                  </div>
                </>
              ) : null}
          {(fig.mem || fig.cpu) && (
            <div className={css.ovFoot} data-sandbox-perf>
              {fig.mem && <span>{t('sbovMemoryNow', { size: fig.mem })}</span>}
              {fig.cpu && <span>{t('sbovCpuNow', { cpu: fig.cpu })}</span>}
            </div>
          )}
        </Column>
      </div>
    </Card>
  )
}

// ---------------------------------------------------------------- store daemons

export function daemonState(d: SandboxDaemon): 'starting' | 'running' | 'ended' {
  return !d.started ? 'starting' : d.ended ? 'ended' : 'running'
}

/** One row per Store daemon (sandbox get `daemons`), then the one control process with its slots. */
function DaemonsCard({ name, info, onOpenLog }: { name: string, info: SandboxInfo, onOpenLog?: (() => void) | undefined }): ReactNode {
  const { t, openStorageTab } = useMachinesContext()
  const daemons = [...(info.daemons ?? [])].sort((a, b) => a.store.localeCompare(b.store))
  const byStore = (store: string) => info.workspaces.filter((w) => w.project && projectRef(w.project).store === store).map((w) => workspaceName(w))
  const d = info.daemon
  const slots = daemonSlots(info)
  const kept = info.daemonCapacity?.retained?.count ?? null
  const nowMs = Date.now()
  return (
    <Card className={css.ovUsage} data-store-daemons={name}>
      <header className={css.ovUsageHead}>
        <h3 className={css.columnTitle}>{t('sbovDaemons')}</h3>
        <span className={css.columnCount}>{daemons.length}</span>
        <span className={css.sbovHint}>{t('sbovDaemonsHint')}</span>
        <span className={css.columnSpacer} />
        {onOpenLog && <Button variant="outline" size="sm" onClick={onOpenLog}>{t('openDaemonLog')}</Button>}
      </header>
      {daemons.length ? (
        <div className={css.sbovDaemons} role="table" aria-label={t('sbovDaemons')}>
          <div className={css.sbovDaemonRow} role="row" data-head="">
            <span role="columnheader">{t('sbovColStore')}</span>
            <span role="columnheader">{t('sbovColState')}</span>
            <span role="columnheader">{t('secWorkspaces')}</span>
            <span role="columnheader">{t('sbovColNote')}</span>
          </div>
          {daemons.map((x) => {
            const state = daemonState(x)
            const names = byStore(x.store)
            // an ended daemon serves nothing now, whatever it last counted
            const mounted = state === 'ended' ? null : x.mounted ?? x.workspaces
            return (
              <div key={x.store} className={css.sbovDaemonRow} role="row" data-daemon={x.store} data-daemon-state={state}>
                <span role="cell"><LinkButton onClick={() => openStorageTab(`store:${x.store}`)}>{x.store}</LinkButton></span>
                <span role="cell" className={css.sbovDaemonState} data-state={state}>
                  <i aria-hidden="true" />{t(state === 'starting' ? 'sbovDaemonStarting' : state === 'ended' ? 'sbovDaemonEnded' : 'sbovDaemonRunning')}
                </span>
                <span role="cell">{mounted != null ? t('sbDaemonMounted', { n: String(mounted) }) : '—'}</span>
                <span role="cell" className={css.sbovMuted} title={x.message ?? names.join(', ')}>{x.message ?? (names.join(', ') || '—')}</span>
              </div>
            )
          })}
        </div>
      ) : <p className={css.sbovMuted}>{t('sbovNoDaemons')}</p>}
      {d !== undefined && (
        <div className={css.sbovControl} data-sandbox-control>
          <span>{t('sbovControl')}</span>
          <b className={css.mono} data-sbov="control">{d === null ? t('sbProcessNotObserved') : d.pid != null ? t('sbovPid', { pid: String(d.pid) }) : t('sbControlProcessEnded')}</b>
          {d?.startedAt != null && <span data-sbov="started">{t('sbovStartedUp', { time: dateTime(d.startedAt), up: upTime(d.startedAt, nowMs, unitsOf(t)) })}</span>}
          {slots && <><span>{t('sbTechSlots')}</span><b data-sbov="slots">{t('sbovSlotsUsed', { used: String(slots.total - slots.free), total: String(slots.total) })}</b></>}
          {kept != null && <span>{kept > 0 ? t('sbovRefusedKept', { n: String(kept) }) : t('sbovNoRefused')}</span>}
        </div>
      )}
    </Card>
  )
}

// ---------------------------------------------------------------- details

const SHOWN_WORKSPACES = 4

/** Where and how it runs, what is mounted, its files route and id: the Machine page's Details card. */
function SandboxDetailsCard({ name, machine, machineTitle, info, uiState, onMachine, onWorkspaces, onChanged }: {
  name: string, machine: string, machineTitle: string, info: SandboxInfo | null, uiState: string
  onMachine?: (() => void) | undefined, onWorkspaces: (ws?: string) => void, onChanged: () => void
}): ReactNode {
  const { t } = useMachinesContext()
  const [mounting, setMounting] = useState(false)
  const workspaces = info ? orderWorkspaces(info.workspaces) : []
  const use = workspaceUse(info, workspaces.length)
  const capacity = info ? use.capacity : 0
  // records layout 4: up to K per Store daemon, so only every daemon full (and no daemon slot free) stops a mount
  const offer = info ? workspaceOffer(info, workspaces.length, use.perStore ? (use.full ? workspaces.length : Infinity) : capacity) : { show: false, why: null }
  const canMount = !!info && offer.show && offer.why === null
  const mountTip = offer.why === 'termFull' ? t(use.perStore ? 'sbMountDisabledStoresFull' : 'sbMountDisabledFull', { n: String(capacity) }) : offer.why === 'termAddOffline' ? t('sbMountDisabledStopped') : undefined
  const created = info?.created != null ? dateTime(info.created < 1e12 ? info.created * 1000 : info.created) : null
  const stores = info ? sandboxStores(info) : []
  const pick = (map: Record<string, Parameters<typeof t>[0]>, key: string | null | undefined) => (key ? (map[key] ? t(map[key]!) : key) : null)
  return (
    <Card className={css.ovDetails} data-sandbox-tech data-sandbox-details={name}>
      <header className={css.columnHead}>
        <h3 className={css.columnTitle}>{t('details')}</h3>
        <span className={css.columnSpacer} />
        {offer.show && uiState === 'running' && (
          <Button variant="outline" size="sm" icon={<IconPlusOutlineRegular size={13} />} disabled={!canMount} title={mountTip} onClick={() => setMounting(true)}>{t('actMount')}</Button>
        )}
      </header>
      <div className={css.dtGrid}>
        <Group title={t('sbovGroupSandbox')}>
          <Item label={t('sbovMachine')}>{onMachine ? <LinkButton onClick={onMachine}>{machineTitle}</LinkButton> : machineTitle}</Item>
          <Item label={t('sbovRunsAs')}>{pick(RUNS_AS, info?.backend)}</Item>
          <Item label={t('image')}>{info ? <span data-sbov="image"><ImageName info={info} machine={machine} /></span> : null}</Item>
          <Item label={t('sbovCreated')}>{created}</Item>
        </Group>
        <Group title={t('secWorkspaces')}>
          {workspaces.length ? workspaces.slice(0, SHOWN_WORKSPACES).map((w) => (
            <Item key={w.ws} label={workspaceName(w)} mono title={[w.project, w.branch].filter(Boolean).join(' · ')}>
              {[w.project, w.branch && w.branch !== workspaceName(w) ? w.branch : null].filter(Boolean).join(' · ') || w.branch}
            </Item>
          )) : <Item label={t('sbovMountedNow')}>{info ? t('sbovNoneMounted') : null}</Item>}
          {workspaces.length > SHOWN_WORKSPACES && <LinkButton onClick={() => onWorkspaces()}>{t('sbovMoreWorkspaces', { n: String(workspaces.length - SHOWN_WORKSPACES) })}</LinkButton>}
        </Group>
        <Group title={t('sbovGroupFiles')}>
          <Item label={t('filesOver')}>{pick(KERNEL, info?.route)}</Item>
          <Item label={t('sbStores')}>{stores.join(', ') || null}</Item>
          <Item label={t('sbovId')} mono title={info?.id}>{info ? <span data-sbov="id">{info.id}</span> : null}</Item>
        </Group>
      </div>
      {mounting && info && (
        <MountWorkspaceDialog
          info={info}
          taken={workspaces.map((w) => w.name ?? '').filter(Boolean)}
          onClose={() => setMounting(false)}
          onMounted={() => { setMounting(false); onChanged() }}
        />
      )}
    </Card>
  )
}

// ---------------------------------------------------------------- helpers

function activityOf(ws: WorkspaceInfo, activityRow: SandboxActivity | undefined) {
  return activityRow?.workspaces?.find(
    (a) => (a.ws && a.ws === ws.ws) || a.name === workspaceName(ws) || (a.branch && a.branch === ws.branch),
  )
}

export function wsRuns(ws: WorkspaceInfo, activityRow: SandboxActivity | undefined) {
  const actWs = activityOf(ws, activityRow)
  return actWs && actWs.running != null ? actWs.running : (ws.running ?? [])
}

export function wsChangeCount(ws: WorkspaceInfo, activityRow: SandboxActivity | undefined): number | null {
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


// ---------------------------------------------------------------- image name

function ImageName({ info, machine }: { info: SandboxInfo, machine: string }): ReactNode {
  const { t, useMachines } = useMachinesContext()
  const name = info.machine ?? machine
  const parent = useMachines((s) => (s.data?.available && s.data.features?.imageStage === 1 ? s.data.machines.find((m) => m.name === name) : undefined))
  if (!info.image || info.image === 'local') return info.backend === 'process' ? <>{t('imageNone')}</> : null
  if (parent && parent.backend !== 'process') return <ReadImageName image={info.image} machine={parent} />
  return <ImageWords image={info.image} images={cachedAnswer<SandboxImagesView>(`machines:images:${name}`)} />
}

function ReadImageName({ image, machine }: { image: string, machine: MachineInfo }): ReactNode {
  const images = useSandboxImages(machine)
  return <ImageWords image={image} images={images.data} />
}

function ImageWords({ image, images }: { image: string, images: SandboxImagesView | null | undefined }): ReactNode {
  const nameOf = useImageName()
  const known = images?.ready.find((r) => r.id === image)
  if (known) {
    const label = nameOf(known)
    return <span title={[...new Set([label, ...known.refs, image])].join('\n')}>{label}</span>
  }
  return <span className={css.mono} title={image}>{shortDigest(image)}</span>
}
