/**
 * The machine page's Overview tab (MachineDetail.tsx picks the tab): the
 * machine's technical details only, nothing folded. What lives on it
 * (Sandboxes, Stores, images) and their counts have their own tabs.
 *
 * - Usage, from the sampler's last read (machine.stats): processor, memory
 *   and data disk as they are now, each a figure over one bar, no history.
 *   The data disk's bar is split into LayerFS, not LayerFS and free
 *   (machine stats --with space, when offered), with "Where it goes" for the
 *   breakdown. A processor LayerFS cannot read on this system
 *   (`cpu_unsupported`, macOS) has no column. Its head says "Healthy" while
 *   nothing needs you; otherwise the notices that say what does stand above
 *   it. A value LayerFS did not read says "Not read" and why; without
 *   machine.stats the page's fact row stands in (`fallback`).
 * - Details (Spec.tsx): the machine's facts in a grid of three groups.
 *
 * The host machine (this computer) adds what runs here (HostOverview.tsx):
 * a Host Workspaces column in Usage (mounted of capacity, busy or idle,
 * uncommitted files, Store daemons), then the Running here card (its
 * Workspaces and the machines it runs) above a shorter Details card.
 *
 * Then, for a created VM, Remove.
 */
import { useMemo, type ReactNode } from 'react'
import { IconCheckCircleOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import { Card, LinkButton, Meter } from '../ui/index.tsx'
import { useMachinesContext } from './context.tsx'
import { useMetrics } from './MachineStats.tsx'
import { cpuShare, sandboxMemory } from './machine-tabs.ts'
import { latest, machineCpu, percent, sandboxTable } from './metrics.ts'
import { useWords } from './MetricsViews.tsx'
import { HostEnvRead, RunningHereCard, hostFigures, type HostEnv } from './HostOverview.tsx'
import { gib, sandboxesOn, sandboxState, workspaceUse, type AvailableView, type MachineInfo, type MachineLive } from './model.ts'
import { spaceSize } from './space.ts'
import { SpaceBar, isLowSpace, useMachineSpace } from './SpaceViews.tsx'
import { DangerZone, MachineDetailsCard } from './Spec.tsx'
import { diskScopeWords, resourceScopeWords, statsAskable } from './stats.ts'
import css from './machines.module.css'
import { clockTime } from '../ui/locale-sync.ts'

export function MachineOverview({ m, view, live, troubled, notices, fallback, actions, pending, onDisk, onRemove, onNewMachine }: {
  m: MachineInfo
  view: AvailableView
  live: MachineLive | undefined
  troubled: boolean
  notices: ReactNode
  fallback: ReactNode
  actions: ReactNode
  pending: string | null
  onDisk: (() => void) | null
  onRemove: () => void
  /** The host: Running here's New machine. */
  onNewMachine?: (() => void) | undefined
}): ReactNode {
  const { offered, snapshot } = useMetrics(m.name)
  const spaceRead = useMachineSpace(m)
  const sandboxes = useMemo(() => sandboxesOn(view, m), [view, m])
  const stoppedCount = useMemo(() => sandboxes.filter((sb) => sandboxState(sb, m) === 'stopped').length, [sandboxes, m])
  const stats = offered && statsAskable(m) ? snapshot.machines[m.name]?.latest?.stats ?? null : null
  const space = spaceRead.offered ? spaceRead.read.data?.space ?? null : null
  const free = space?.disk.free ?? stats?.resources.diskFree ?? live?.freeDisk ?? null
  const total = space?.disk.total ?? stats?.resources.diskTotal ?? m.disk ?? live?.totalDisk ?? null
  const low = m.state === 'ready' && isLowSpace(free, total)
  const clear = !troubled && !low && stoppedCount === 0

  if (m.platform === 'host') {
    return (
      <HostEnvRead m={m} view={view}>
        {(env) => (
          <div className={css.ovStack} data-machine-overview={m.name}>
            {notices}
            {stats ? <UsageCard m={m} healthy={clear} onDisk={onDisk} space={spaceRead} extra={<HostWorkspacesColumn env={env} />} /> : fallback}
            <RunningHereCard m={m} view={view} env={env} onNewMachine={onNewMachine ?? (() => {})} />
            <MachineDetailsCard m={m} live={live} view={view} actions={actions} />
          </div>
        )}
      </HostEnvRead>
    )
  }
  return (
    <div className={css.ovStack} data-machine-overview={m.name}>
      {notices}
      {stats ? <UsageCard m={m} healthy={clear} onDisk={onDisk} space={spaceRead} /> : fallback}
      <MachineDetailsCard m={m} live={live} view={view} actions={actions} />
      <DangerZone m={m} pending={pending} onRemove={onRemove} />
    </div>
  )
}

// ---------------------------------------------------------------- usage

/** One column of the Usage card: its label (and what it is of), then what the caller draws. */
function Column({ label, aside, asideTitle, children, ...data }: { label: string, aside?: string | null, asideTitle?: string | null, children: ReactNode } & Record<`data-${string}`, string | undefined>): ReactNode {
  return (
    <div className={css.ovCol} {...data}>
      <div className={css.ovColHead} title={asideTitle ?? aside ?? undefined}>{aside ? `${label} · ${aside}` : label}</div>
      {children}
    </div>
  )
}

/** "Not read" and why, in a column's value place. */
function NotRead({ why }: { why: string }): ReactNode {
  const { t } = useMachinesContext()
  return <><div className={css.ovNotRead}>{t('ovNotRead')}</div><div className={css.ovWhy} title={why}>{why}</div></>
}

/** The host's Workspaces as one Usage column: mounted of capacity, busy or idle, uncommitted files and Store daemons. */
function HostWorkspacesColumn({ env }: { env: HostEnv }): ReactNode {
  const { t } = useMachinesContext()
  const f = hostFigures(env)
  const n = f.workspaces.length
  const use = env.info ? workspaceUse(env.info, n) : null
  const capacity = use?.capacity ?? 0
  const doing = !n ? t('hoNoneMountedYet') : f.busy.length ? (f.busy.length === 1 ? t('sbovTileBusyOne') : t('sbovTileBusy', { n: String(f.busy.length) })) : n > 1 ? t('sbovTileIdle') : t('stateIdle')
  const files = !n ? null : !f.known ? t('hoChangesUnknown') : f.uncommitted > 0 ? t('hoUncommittedN', { n: f.uncommitted.toLocaleString() }) : t('hoAllClean')
  return (
    <Column label={t('ovGroupHostWs')} data-ov-tile="host-workspaces">
      {env.loading ? <div className={css.ovValue}>—</div> : (
        <>
          <div className={css.ovValue} data-host-mounted={n}>{n}<span className={css.ovValueOf}>{!capacity ? t('hoMounted') : use?.perStore ? t('hoMountedPerStore', { k: String(capacity) }) : t('hoMountedOf', { total: String(capacity) })}</span></div>
          <Meter share={use?.share ?? 0} label={t('ovGroupHostWs')} tone="neutral" className={css.ovBar} />
          <div className={css.ovFoot}>
            <span>{[doing, files].filter(Boolean).join(' · ')}</span>
            {f.daemons.length > 0 && <span data-host-daemons={f.running}>{t(f.daemons.length === 1 ? 'hoDaemonsRunningOne' : 'hoDaemonsRunning', { n: String(f.running), total: String(f.daemons.length) })}</span>}
          </div>
        </>
      )}
    </Column>
  )
}

/** Processor, memory and data disk side by side, as the last read found them (the host's Workspaces, `extra`, first). */
function UsageCard({ m, healthy, onDisk, space, extra }: { m: MachineInfo, healthy: boolean, onDisk: (() => void) | null, space: ReturnType<typeof useMachineSpace>, extra?: ReactNode }): ReactNode {
  const { t, tw } = useMachinesContext()
  const w = useWords()
  const { snapshot } = useMetrics(m.name)
  const entry = snapshot.machines[m.name]
  const cpu = useMemo(() => (entry ? machineCpu(entry.points, snapshot.tick) : []), [entry, snapshot.tick])
  const sandboxes = useMemo(() => sandboxMemory(sandboxTable(snapshot, m.name)), [snapshot, m.name])
  const stats = entry?.latest?.stats
  if (!stats) return null
  const r = stats.resources, d = stats.dataDisk
  const at = entry.points.at(-1)?.t ?? null
  const scope = resourceScopeWords(r.scope), diskScope = diskScopeWords(d.scope)
  const notRead = w.reasons(r.reason) || w.reason(null)
  const cpuNow = latest(cpu)
  // under "Not read" the reason alone: a second sample still to come, or why LayerFS did not read it
  const cpuWhy = cpuNow?.reason ? (cpuNow.reason === 'first_sample' ? t('mxNeedsSecond') : w.reason(cpuNow.reason)) : r.cpuBusyUsec == null ? notRead : t('mxNeedsSecond')
  const disk = space.offered ? space.read.data?.space ?? null : null
  const diskTotal = disk?.disk.total ?? r.diskTotal ?? m.disk
  const diskFree = disk?.disk.free ?? r.diskFree
  const low = m.state === 'ready' && isLowSpace(diskFree, diskTotal)
  // absent when LayerFS's answer has no cpu_busy_ms, and never readable on macOS: no column
  const hasCpu = 'cpuBusyUsec' in r && !(r.reason ?? '').split(',').some((x) => x.trim() === 'cpu_unsupported')
  return (
    <Card className={css.ovUsage} tone={low ? 'warning' : undefined} data-ov-usage={m.name}>
      <header className={css.ovUsageHead}>
        <h3 className={css.columnTitle}>{t('ovUsage')}</h3>
        <span className={css.columnSpacer} />
        {healthy && <span className={css.ovHealthy} role="status" data-overview-status="healthy"><IconCheckCircleOutlineRegular size={13} />{t('ovHealthy')}</span>}
        {at != null && <span className={css.columnCount}>{t('ovReadAt', { time: clockTime(at) })}</span>}
      </header>
      <div className={css.ovCols} data-cols={(hasCpu ? 3 : 2) + (extra ? 1 : 0)}>
        {/* the host's Workspaces first, where macOS has no processor column */}
        {extra}
        {hasCpu && (
          <Column label={t('mxProcessor')} aside={r.cpus != null ? t('mxProcessorsMax', { n: String(r.cpus) }) : scope ? tw(scope) : null} data-ov-tile="cpu">
            {cpuNow && cpuNow.v != null ? (
              <>
                <div className={css.ovValue} data-ov-cpu>{cpuShare(cpuNow.v)}<span className={css.ovUnit}>%</span></div>
                <Meter share={cpuNow.v} label={t('mxProcessor')} tone="neutral" className={css.ovBar} />
              </>
            ) : <NotRead why={cpuWhy} />}
          </Column>
        )}
        <Column label={t('memory')} aside={scope ? tw(scope) : null} data-ov-tile="memory">
          {r.memoryTotal != null && r.memoryUsed != null ? (
            <>
              <div className={css.ovValue}>{gib(r.memoryUsed)}<span className={css.ovValueOf}>{t('ovOfTotal', { total: gib(r.memoryTotal) })}</span></div>
              <Meter share={r.memoryTotal > 0 ? r.memoryUsed / r.memoryTotal : 0} label={t('memoryUse')} tone="neutral" className={css.ovBar} />
              <div className={css.ovFoot}>
                <span>{t('ovUsedShare', { share: percent(r.memoryTotal > 0 ? r.memoryUsed / r.memoryTotal : 0) })}</span>
                {sandboxes != null && <span>{t('ovSandboxesUse', { size: gib(sandboxes) })}</span>}
              </div>
            </>
          ) : <NotRead why={notRead} />}
        </Column>
        <Column label={t('ovDataDisk')} aside={disk?.disk.fs ?? null} asideTitle={diskScope ? tw(diskScope) : null} data-ov-tile="disk">
          {diskTotal != null && diskFree != null ? (
            <>
              <div className={css.ovValue}>{gib(diskFree)}<span className={css.ovValueOf}>{t('ovFreeOf', { total: gib(diskTotal) })}</span></div>
              {disk ? <SpaceBar space={disk} className={css.ovDiskBar} />
                : <span className={css.ovDiskMeter} data-ov-disk-meter><span style={{ width: `${Math.max(0, Math.min(100, (1 - diskFree / diskTotal) * 100))}%` }} /></span>}
              {disk && (
                <div className={css.ovKeys}>
                  <span><i className={css.ovKey} data-part="layerfs" />{`LayerFS ${spaceSize(disk.layerfs)}`}</span>
                  {disk.outside != null && <span><i className={css.ovKey} data-part="outside" />{t('ovNotLayerfs', { size: spaceSize(disk.outside) })}</span>}
                </div>
              )}
              <div className={css.ovFoot}>
                <span>{d.inodesFree != null ? t('mxInodesFree', { n: d.inodesFree.toLocaleString() }) : null}</span>
                {onDisk && <LinkButton onClick={onDisk}>{t('ovWhereItGoes')}</LinkButton>}
              </div>
            </>
          ) : <NotRead why={notRead} />}
        </Column>
      </div>
    </Card>
  )
}
