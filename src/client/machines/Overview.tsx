/**
 * The machine page's Overview tab (MachineDetail.tsx picks the tab): two
 * cards, so the page fits on one screen. Sandboxes, Stores and images have
 * their own tabs.
 *
 * - Usage, from the sampler's last read (machine.stats): processor, memory
 *   and data disk as they are now, each a figure over one bar, no history.
 *   The data disk's bar is split into LayerFS, not LayerFS and free
 *   (machine stats --with space, when offered). A processor LayerFS cannot read on this
 *   system (`cpu_unsupported`, macOS) has no column. Its head says "Healthy" while nothing needs you; otherwise the
 *   notices that say what does stand above it, each linking to the tab that
 *   fixes it. A value LayerFS did not read says "Not read" and why;
 *   without machine.stats the page's fact row stands in (`fallback`).
 * - Details (Spec.tsx): the machine's facts in a grid of three groups.
 *
 * Then, for a created VM, Remove.
 */
import { useMemo, type ReactNode } from 'react'
import { IconCheckCircleOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import { Card, LinkButton, Meter } from '../ui/index.tsx'
import { useMachinesContext } from './context.tsx'
import { storeLines } from './Inventory.tsx'
import { useMetrics } from './MachineStats.tsx'
import { cpuShare, sandboxMemory, type MachineTab } from './machine-tabs.ts'
import { latest, machineCpu, percent, sandboxTable } from './metrics.ts'
import { useWords } from './MetricsViews.tsx'
import { gib, sandboxesOn, sandboxState, type AvailableView, type MachineInfo, type MachineLive } from './model.ts'
import { spaceSize } from './space.ts'
import { SpaceBar, isLowSpace, machineSpaceParts, useMachineSpace } from './SpaceViews.tsx'
import { DangerZone, MachineDetailsCard } from './Spec.tsx'
import { diskScopeWords, resourceScopeWords, staleWords, statsAskable } from './stats.ts'
import { MachineError, MachineSkeleton, SkeletonBlock } from './states.tsx'
import css from './machines.module.css'
import { clockTime } from '../ui/locale-sync.ts'

/**
 * Machine Overview (DESIGN-zh.md §4.2, §5.5 I11):
 * - Space: 5-segment disk bar (Sandboxes, Stores, Images, Other, Free) and legend.
 * - What runs here: 4 stat tiles (Sandboxes, Running, Stopped unexpectedly, Stores).
 * - Technical details: collapsed `<details>` containing live Usage and 3-column Spec + DangerZone.
 */
export function MachineOverview({ m, view, live, troubled, notices, fallback, actions, pending, onTab, onDisk, onRemove }: {
  m: MachineInfo
  view: AvailableView
  live: MachineLive | undefined
  troubled: boolean
  notices: ReactNode
  fallback: ReactNode
  actions: ReactNode
  pending: string | null
  onTab: (tab: MachineTab) => void
  onDisk: (() => void) | null
  onRemove: () => void
}): ReactNode {
  const { t, tw } = useMachinesContext()
  const { offered, snapshot } = useMetrics(m.name)
  const spaceRead = useMachineSpace(m)
  const sandboxes = useMemo(() => sandboxesOn(view, m), [view, m])
  const storesCount = useMemo(() => storeLines(view, m).length, [view, m])
  const states = useMemo(() => sandboxes.map((sb) => sandboxState(sb, m)), [sandboxes, m])
  const runningCount = states.filter((s) => s === 'running').length
  const stoppedCount = states.filter((s) => s === 'stopped').length
  const stats = offered && statsAskable(m) ? snapshot.machines[m.name]?.latest?.stats ?? null : null
  const read = !!stats
  const space = spaceRead.offered ? spaceRead.read.data?.space ?? null : null
  const free = space?.disk.free ?? stats?.resources.diskFree ?? live?.freeDisk ?? null
  const total = space?.disk.total ?? stats?.resources.diskTotal ?? m.disk ?? live?.totalDisk ?? null
  const breakdown = useMemo(() => (space ? machineSpaceParts(space) : null), [space])
  const low = m.state === 'ready' && isLowSpace(free, total)
  const clear = !troubled && !low && stoppedCount === 0
  const stale = spaceRead.read.data?.stale
  const spaceAside = free != null && total != null
    ? t('mFreeOf', { free: spaceSize(free), total: spaceSize(total) })
    : free != null
      ? t('mFree', { free: spaceSize(free) })
      : m.disk != null
        ? t('mxAllocatedDisk', { size: spaceSize(m.disk) })
        : null
  const fallbackUsed = !breakdown && free != null && total != null && total > 0 ? Math.max(0, total - free) : null
  const barParts = breakdown?.parts ?? (fallbackUsed != null ? [
    { key: 'sandboxes' as const, bytes: null },
    { key: 'stores' as const, bytes: null },
    { key: 'images' as const, bytes: null },
    { key: 'other' as const, bytes: null },
    { key: 'free' as const, bytes: free },
  ] : null)
  const barTotal = breakdown?.total ?? (fallbackUsed != null ? total : null)
  const barSegs = breakdown
    ? barParts!.filter((p) => p.key !== 'free' && p.bytes != null && p.bytes > 0)
    : fallbackUsed != null && fallbackUsed > 0
      ? [{ key: 'unsplit' as const, bytes: fallbackUsed }]
      : []

  return (
    <div className={css.ovStack} data-machine-overview={m.name}>
      {notices}
      <section className={css.mPanel} aria-label={t('mSecSpace')} data-machine-space={m.name}>
        <h2 className={css.mPanelTitle}>
          <span>{t('mSecSpace')}</span>
          <span className={css.mPanelAside}>
            {stale && space && (
              <span className={css.muted} title={tw(staleWords(stale))}>
                {t('staleRead', { time: clockTime(stale.at ?? Date.now()) })}
              </span>
            )}
            {spaceAside && <span>{spaceAside}</span>}
          </span>
        </h2>
        {barParts && barTotal != null ? (
          <>
            <div
              className={css.mSpaceBar}
              role="img"
              aria-label={barParts.map((p) => `${t(PART_LABEL[p.key])} ${p.bytes == null ? '—' : spaceSize(p.bytes)}`).join(', ')}
            >
              {barSegs.map((p) => (
                <span
                  key={p.key}
                  className={css.mSpaceSeg}
                  data-part={p.key}
                  style={{ width: `${Math.max(0.6, (p.bytes! / barTotal) * 100)}%` }}
                />
              ))}
            </div>
            <ul className={css.mLegend}>
              {barParts.map((p) => (
                <li key={p.key} data-part={p.key}>
                  <span>{t(PART_LABEL[p.key])}</span>
                  <b>{p.bytes == null ? '—' : spaceSize(p.bytes)}</b>
                </li>
              ))}
            </ul>
            {space && space.complete === false && <p className={css.mSpaceNote}>{t('spacePartial')}</p>}
            {!space && m.state === 'stopped' && <p className={css.mSpaceNote}>{t('spaceStopped')}</p>}
          </>
        ) : spaceRead.askable && spaceRead.read.data === undefined && spaceRead.read.error == null ? (
          <MachineSkeleton label={t('spaceReading')}>
            <SkeletonBlock height={8} />
            <div className={css.skLegend}>
              {[84, 72, 76, 70, 74].map((w, i) => <SkeletonBlock key={i} width={w} height={14} />)}
            </div>
          </MachineSkeleton>
        ) : spaceRead.askable && (spaceRead.read.error != null || stale) ? (
          <MachineError compact error={stale || spaceRead.read.error} title={t('mSecSpace')} onRetry={spaceRead.refresh} />
        ) : (
          <p className={css.mSpaceNote}>{t(m.state === 'stopped' ? 'spaceStopped' : 'notObservedYet')}</p>
        )}
      </section>

      <section className={css.mPanel} aria-label={t('mSecOn')} data-machine-on={m.name}>
        <h2 className={css.mPanelTitle}><span>{t('mSecOn')}</span></h2>
        <div className={css.mTiles}>
          <button type="button" className={css.mTile} onClick={() => onTab('sandboxes')}>
            <b>{sandboxes.length}</b>
            <span>{t('mTabSandboxes')}</span>
          </button>
          <button type="button" className={css.mTile} onClick={() => onTab('sandboxes')}>
            <b>{runningCount}</b>
            <span>{t('stRunning')}</span>
          </button>
          <button type="button" className={css.mTile} data-tone={stoppedCount > 0 ? 'danger' : undefined} onClick={() => onTab('sandboxes')}>
            <b>{stoppedCount}</b>
            <span>{t('stStopped')}</span>
          </button>
          <button type="button" className={css.mTile} onClick={() => onTab('stores')}>
            <b>{storesCount}</b>
            <span>{t('mTabStores')}</span>
          </button>
        </div>
      </section>

      <details className={css.mTech} data-machine-tech>
        <summary>{t('mSecTech')}</summary>
        <div className={css.mTechBody}>
          {read ? <UsageCard m={m} healthy={clear} onDisk={onDisk} /> : fallback}
          <MachineDetailsCard m={m} live={live} view={view} actions={actions} onTab={onTab} />
          <DangerZone m={m} pending={pending} onRemove={onRemove} />
        </div>
      </details>
    </div>
  )
}

const PART_LABEL = {
  sandboxes: 'partSandboxes',
  stores: 'partStores',
  images: 'partImages',
  other: 'partOther',
  free: 'partFree',
} as const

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

/** Processor, memory and data disk side by side, as the last read found them. */
function UsageCard({ m, healthy, onDisk }: { m: MachineInfo, healthy: boolean, onDisk: (() => void) | null }): ReactNode {
  const { t, tw } = useMachinesContext()
  const w = useWords()
  const { snapshot } = useMetrics(m.name)
  const space = useMachineSpace(m)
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
  // absent from an older build's answer, and never readable on macOS: no column
  const hasCpu = 'cpuBusyUsec' in r && !(r.reason ?? '').split(',').some((x) => x.trim() === 'cpu_unsupported')
  return (
    <Card className={css.ovUsage} tone={low ? 'warning' : undefined} data-ov-usage={m.name}>
      <header className={css.ovUsageHead}>
        <h3 className={css.columnTitle}>{t('ovUsage')}</h3>
        <span className={css.columnSpacer} />
        {healthy && <span className={css.ovHealthy} role="status" data-overview-status="healthy"><IconCheckCircleOutlineRegular size={13} />{t('ovHealthy')}</span>}
        {at != null && <span className={css.columnCount}>{t('ovReadAt', { time: clockTime(at) })}</span>}
      </header>
      <div className={css.ovCols} data-cols={hasCpu ? 3 : 2}>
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
