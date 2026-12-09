/**
 * The machine page's Overview tab (MachineDetail.tsx picks the tab): the
 * machine's technical details only, nothing folded. What lives on it
 * (Sandboxes, Stores, images) and their counts have their own tabs.
 *
 * - Chips: Healthy while nothing needs you, the platform's tool and version,
 *   and LayerFS on the machine with its worker's uptime.
 * - Usage, from the sampler's last read (machine.stats): processor, memory
 *   and data disk as they are now, one row each (figure, bar, context), no history.
 *   The data disk's bar is split into LayerFS, not LayerFS and free
 *   (machine stats --with space, when offered), with "Where it goes" for the
 *   breakdown. A processor LayerFS cannot read on this system
 *   (`cpu_unsupported`, macOS) has no column. The notices that say what needs
 *   you stand above the chips. A value LayerFS did not read says "Not read" and why; without
 *   machine.stats the page's fact row stands in (`fallback`).
 * - Details (Spec.tsx): the machine's facts in a grid of three groups.
 *
 * The host machine (this computer) adds what runs here (HostOverview.tsx):
 * a Host Workspaces row in Usage (mounted of capacity, busy or idle,
 * uncommitted files, Store daemons), then the Running here card (its
 * Workspaces and the machines it runs) above a shorter Details card.
 *
 * Then, for a created VM, Remove.
 */
import { useMemo, type ReactNode } from 'react'
import { Card, LinkButton, Meter } from '../ui/index.tsx'
import { useMachinesContext } from './context.tsx'
import { useMachineStats, useMetrics } from './MachineStats.tsx'
import { cpuShare, sandboxMemory } from './machine-tabs.ts'
import { latest, machineCpu, percent, sandboxTable, upTime, unitsOf } from './metrics.ts'
import { useWords } from './MetricsViews.tsx'
import { HostEnvRead, RunningHereCard, hostFigures, type HostEnv } from './HostOverview.tsx'
import { gib, sandboxesOn, sandboxState, workspaceUse, type AvailableView, type MachineInfo, type MachineLive } from './model.ts'
import { spaceSize } from './space.ts'
import { SpaceBar, isLowSpace, useMachineSpace } from './SpaceViews.tsx'
import { DangerZone, MachineDetailsCard } from './Spec.tsx'
import { diskScopeWords, resourceScopeWords, statsAskable } from './stats.ts'
import css from './machines.module.css'
import chipCss from '../storage/StorePage.module.css'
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
            <SummaryChips m={m} view={view} live={live} healthy={clear} />
            {stats ? <UsageCard m={m} onDisk={onDisk} space={spaceRead} extra={<HostWorkspacesColumn env={env} />} /> : fallback}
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
      <SummaryChips m={m} view={view} live={live} healthy={clear} />
      {stats ? <UsageCard m={m} onDisk={onDisk} space={spaceRead} /> : fallback}
      <MachineDetailsCard m={m} live={live} view={view} actions={actions} />
      <DangerZone m={m} pending={pending} onRemove={onRemove} />
    </div>
  )
}

// ---------------------------------------------------------------- usage

/**
 * The chips over the Overview (the Store page's): Healthy while nothing needs
 * you (the notices above say what does), the platform's tool and version, and
 * the LayerFS on the machine with how long its worker has run.
 */
function SummaryChips({ m, view, live, healthy }: { m: MachineInfo, view: AvailableView, live: MachineLive | undefined, healthy: boolean }): ReactNode {
  const { t, kind } = useMachinesContext()
  const worker = useMachineStats(m).read?.stats?.worker ?? null
  const p = view.platforms.find((x) => x.platform === m.platform)
  const tool = live?.toolVersion ?? p?.version ?? null
  const up = worker?.startedAt != null ? t('mxUpFor', { time: upTime(worker.startedAt, Date.now(), unitsOf(t)) }) : null
  const chips: { key: string, tone: string, text: string, value?: string, data?: Record<string, string> }[] = []
  if (healthy && m.state === 'ready') chips.push({ key: 'health', tone: 'ok', text: t('ovHealthy'), data: { 'data-overview-status': 'healthy' } })
  if (tool) chips.push({ key: 'tool', tone: 'neutral', value: kind(m.platform), text: tool })
  chips.push({ key: 'layerfs', tone: 'neutral', value: 'LayerFS', text: [worker?.version ?? view.layerfs, up].filter(Boolean).join(' · ') })
  return (
    <ul className={chipCss.chips} data-machine-chips={m.name}>
      {chips.map((c) => (
        <li key={c.key} data-tone={c.tone} data-chip={c.key === 'layerfs' ? 'size' : c.key} {...c.data}>
          <span className={chipCss.chipBody}>
            <i className={chipCss.chipMark} aria-hidden="true" />
            {c.value ? <strong className={chipCss.chipValue}>{c.value}</strong> : null}
            <span className={chipCss.chipText}>{c.text}</span>
          </span>
        </li>
      ))}
    </ul>
  )
}

/**
 * One row of the Usage card: its label (with what it is of as the tip), the
 * figure, a bar and what is under it, then the figure's context at the end.
 */
function Row({ label, aside, value, bar, below, context, ...data }: { label: string, aside?: string | null, value: ReactNode, bar?: ReactNode, below?: ReactNode, context?: ReactNode } & Record<`data-${string}`, string | undefined>): ReactNode {
  return (
    <div className={css.muRow} {...data}>
      <span className={css.muLabel} title={aside ?? undefined}>{label}</span>
      <span className={css.muValue}>{value}</span>
      <span className={css.muBar}>{bar}{below ? <span className={css.muBelow}>{below}</span> : null}</span>
      <span className={css.muContext}>{context}</span>
    </div>
  )
}

/** "Not read" and why, in a column's value place. */
function NotRead({ why }: { why: string }): ReactNode {
  const { t } = useMachinesContext()
  return <span className={css.muNotRead} title={why}>{t('ovNotRead')}<span className={css.muWhy}>{why}</span></span>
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
    <Row label={t('ovGroupHostWs')} data-ov-tile="host-workspaces"
      value={env.loading ? '—' : <span data-host-mounted={n}>{n}<span className={css.muOf}>{!capacity ? t('hoMounted') : use?.perStore ? t('hoMountedPerStore', { k: String(capacity) }) : t('hoMountedOf', { total: String(capacity) })}</span></span>}
      bar={env.loading ? null : <Meter share={use?.share ?? 0} label={t('ovGroupHostWs')} tone="neutral" className={css.muMeter} />}
      below={!env.loading && f.daemons.length > 0 ? <span data-host-daemons={f.running}>{t(f.daemons.length === 1 ? 'hoDaemonsRunningOne' : 'hoDaemonsRunning', { n: String(f.running), total: String(f.daemons.length) })}</span> : null}
      context={env.loading ? null : [doing, files].filter(Boolean).join(' · ')} />
  )
}

/** Processor, memory and data disk as rows, as the last read found them (the host's Workspaces, `extra`, first). */
function UsageCard({ m, onDisk, space, extra }: { m: MachineInfo, onDisk: (() => void) | null, space: ReturnType<typeof useMachineSpace>, extra?: ReactNode }): ReactNode {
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
  // absent when LayerFS's answer has no cpu_busy_ms, and never readable on macOS: no row
  const hasCpu = 'cpuBusyUsec' in r && !(r.reason ?? '').split(',').some((x) => x.trim() === 'cpu_unsupported')
  const memShare = r.memoryTotal != null && r.memoryUsed != null && r.memoryTotal > 0 ? r.memoryUsed / r.memoryTotal : 0
  return (
    <Card className={css.ovUsage} tone={low ? 'warning' : undefined} data-ov-usage={m.name}>
      <header className={css.ovUsageHead}>
        <h3 className={css.columnTitle}>{t('ovUsage')}</h3>
        <span className={css.columnSpacer} />
        {at != null && <span className={css.columnCount}>{t('ovReadAt', { time: clockTime(at) })}</span>}
      </header>
      <div className={css.muRows} data-cols={(hasCpu ? 3 : 2) + (extra ? 1 : 0)}>
        {/* the host's Workspaces first, where macOS has no processor row */}
        {extra}
        {hasCpu && (
          <Row label={t('mxProcessor')} aside={scope ? tw(scope) : null} data-ov-tile="cpu"
            value={cpuNow && cpuNow.v != null ? <span data-ov-cpu>{cpuShare(cpuNow.v)}<span className={css.muOf}>%</span></span> : <NotRead why={cpuWhy} />}
            bar={cpuNow && cpuNow.v != null ? <Meter share={cpuNow.v} label={t('mxProcessor')} tone="neutral" className={css.muMeter} /> : null}
            context={r.cpus != null ? t('mxProcessorsMax', { n: String(r.cpus) }) : null} />
        )}
        <Row label={t('memory')} aside={scope ? tw(scope) : null} data-ov-tile="memory"
          value={r.memoryTotal != null && r.memoryUsed != null ? <>{gib(r.memoryUsed)}<span className={css.muOf}>{t('ovOfTotal', { total: gib(r.memoryTotal) })}</span></> : <NotRead why={notRead} />}
          bar={r.memoryTotal != null && r.memoryUsed != null ? <Meter share={memShare} label={t('memoryUse')} tone="neutral" className={css.muMeter} /> : null}
          context={r.memoryTotal != null && r.memoryUsed != null ? [t('ovUsedShare', { share: percent(memShare) }), sandboxes != null ? t('ovSandboxesUse', { size: gib(sandboxes) }) : null].filter(Boolean).join(' · ') : null} />
        <Row label={t('ovDataDisk')} aside={[disk?.disk.fs, diskScope ? tw(diskScope) : null, d.inodesFree != null ? t('mxInodesFree', { n: d.inodesFree.toLocaleString() }) : null].filter(Boolean).join(' · ') || null} data-ov-tile="disk"
          value={diskTotal != null && diskFree != null ? <>{gib(diskFree)}<span className={css.muOf}>{t('ovFreeOf', { total: gib(diskTotal) })}</span></> : <NotRead why={notRead} />}
          bar={diskTotal != null && diskFree != null ? (disk ? <SpaceBar space={disk} className={css.muMeter} />
            : <span className={css.ovDiskMeter} data-ov-disk-meter><span style={{ width: `${Math.max(0, Math.min(100, (1 - diskFree / diskTotal) * 100))}%` }} /></span>) : null}
          below={diskTotal != null && diskFree != null && disk ? (
            <>
              <span><i className={css.ovKey} data-part="layerfs" />{`LayerFS ${spaceSize(disk.layerfs)}`}</span>
              {disk.outside != null && <span><i className={css.ovKey} data-part="outside" />{t('ovNotLayerfs', { size: spaceSize(disk.outside) })}</span>}
            </>
          ) : null}
          context={diskTotal != null && diskFree != null && onDisk ? <LinkButton onClick={onDisk}>{t('ovWhereItGoes')}</LinkButton> : null} />
      </div>
    </Card>
  )
}
