/**
 * The machines board: one table, a row per machine (those that need you
 * first) with aligned columns (name, state, memory, disk, what it holds,
 * power and menu). A row (or its name) opens the machine's page. It is the
 * home page's Machines tab
 * (HomeOverview.tsx), whose tab bar carries New machine and Diagnose host;
 * the `machines` page id opens that tab.
 */
import { useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import clsx from 'clsx'
import { Empty, LoadError, Loading, Meter, Notice, refusalOf } from '../ui/index.tsx'
import { useMachinesContext } from './context.tsx'
import { MachineGlyph } from './icons.tsx'
import type { View } from './context.tsx'
import { creatingOn, storeLines } from './Inventory.tsx'
import { creationKept, diskSize, gib, machineState, otherBuildOf, otherBuildWords, runtimeOf, sandboxesOn, unreadableNamed, unreportedDiskKey, type AvailableView, type MachineInfo } from './model.ts'
import { engineStart, machineBlock, hostGlyphOs, osOfView, stepReasons, type Readiness } from './needs.ts'
import { MachineDialogs, MachineJobBar, MachineMenu, MachineStateChip, PowerButton, useMachineRun } from './parts.tsx'
import { useMachineJobOf, useMachineJobs } from './machine-jobs.ts'
import { ObservedDisk, useMachineStats } from './MachineStats.tsx'
import { MemoryCell } from './MetricsViews.tsx'
import { SpaceCell, isLowSpace } from './SpaceViews.tsx'
import css from './machines.module.css'
import { byActivity, newest } from '../ui/activity-order.ts'
import { clockTime } from '../ui/locale-sync.ts'
import { useUserFlip } from '../ui/user-flip.ts'

/**
 * `only`: the machines to list (the host page's Machines tab lists every
 * machine but the host); `empty`: what to draw when none is left.
 */
export function Board({ go, only, empty }: {
  go: (view: View) => void
  only?: ((m: MachineInfo) => boolean) | undefined
  empty?: ReactNode | undefined
}): ReactNode {
  const { t, useMachines, useCreations, reload, refusal, api } = useMachinesContext()
  const read = useMachines((s) => s)
  const jobs = useMachineJobs(api)
  const view = read.data
  const creations = useCreations((all) => all)
  const available = view?.available ? view : null
  const starting = useMemo(() => new Set(jobs.filter((j) => !j.ended && j.kind !== 'load-image').map((j) => j.name)), [jobs])
  const machines = useMemo(() => {
    if (!available) return []
    return byActivity(available.machines.filter(m => !only || only(m)), m => newest(
      m.op?.started,
      ...Object.values(creations).filter(c => c.input.machine === m.name).map(c => c.updatedAt),
      ...jobs.filter(j => j.name === m.name).map(j => j.ended ?? j.started),
    ), m => m.name)
  }, [available, jobs, creations, only])
  // rows move only as a machine made from here appears or one removed from here leaves (ui/user-flip.ts);
  // the live rank re-sort never moves them
  const table = useRef<HTMLDivElement>(null)
  const flip = useUserFlip(table, machines.map((m) => m.name), { attr: 'data-machine', own: (name) => starting.has(name) })

  return (
    <>
      {view && read.error != null && (
        <Notice tone="warning" role="status">
          {/* the word, LayerFS's code and words as its tip; never a path or parse error inline (UI pass 3 F9) */}
          <p title={`${refusalOf(read.error).code}: ${refusalOf(read.error).message}`}>{unreadableNamed(read.error) ? t('staleUnreadable', { name: unreadableNamed(read.error)! }) : t('staleRead', { time: read.observedAt ? clockTime(read.observedAt) : '—' })}</p>
        </Notice>
      )}
      {!view
        ? read.status === 'error'
          ? <LoadError title={t('readMachinesFailed')} error={read.error} labels={refusal} retryLabel={t('retry')} onRetry={reload} />
          : <Loading label={t('readingMachines')} />
        : !available
          ? <Empty title={t('noMachinesTitle')} />
          : (
            <>
              {Object.entries(available.readErrors ?? {}).map(([part, e]) => (
                <Notice key={part} tone="danger" role="status">
                  <p title={`${e.error.code}: ${e.error.message}`}>{t('partUnreadWord', { part, time: clockTime(e.at) })}</p>
                </Notice>
              ))}
              {machines.length === 0 && empty ? empty : (
              <div className={css.fleet}>
                <div ref={table} className={css.fleetTable} role="table" aria-label={t('panel')}>
                  <FleetHead />
                  {machines.map((m) => (
                    <MachineRow key={m.name} m={m} view={available}
                      onOpen={() => go({ kind: 'machine', name: m.name })} onRemoving={() => flip.expectGone(m.name)} />
                  ))}
                </div>
              </div>
              )}
            </>
          )}
    </>
  )
}

/** How much a machine needs you: failed, missing or unresolved (danger); its platform not ready here, or stopped while it holds Stores (warning). */
export function attentionOf(m: MachineInfo, view: AvailableView): 'danger' | 'warning' | null {
  // a machine that cannot run here is a fix to make, not a failure; its record may still say failed or unreachable
  if (blockedOf(m, view)) return 'warning'
  if (machineState(m, view.live[m.name]).key === 'needs') return 'danger'
  return m.state === 'stopped' && m.stores.length > 0 ? 'warning' : null
}

/** What keeps `m` from running here (needs.ts machineBlock). */
export const blockedOf = (m: MachineInfo, view: AvailableView): Readiness | null => machineBlock(m, view)

/** The machine's mark: the host machine's is this computer's OS. */
export const glyphOs = (m: MachineInfo, view: AvailableView) => (m.platform === 'host' ? hostGlyphOs(osOfView(view)) : undefined)

/**
 * A machine's disk in words, with a meter. With a CLI that has machine.stats
 * it is the observed data disk (used, total, free and what that filesystem
 * is; MachineStats.tsx), read every `every` ms while this line is on screen.
 * Without it, the line is what it was: free space from machine get --with live against
 * the record's requested size.
 */
export function DiskLine({ m, view }: { m: MachineInfo, view: AvailableView }): ReactNode {
  const { offered, read } = useMachineStats(m)
  return offered ? <ObservedDisk m={m} read={read} /> : <RecordDisk m={m} view={view} />
}

/**
 * The disk line of a CLI without machine.stats: free space as reported, a
 * meter against the size the record was created with. Without a reported
 * free space, the recorded size labelled "allocated" (keyed on what was
 * observed, never on the platform).
 */
function RecordDisk({ m, view }: { m: MachineInfo, view: AvailableView }): ReactNode {
  const { t } = useMachinesContext()
  const live = view.live[m.name]
  const total = m.disk ?? live?.totalDisk ?? null
  const used = total != null && live?.freeDisk != null ? Math.max(0, total - live.freeDisk) : null
  const share = used !== null && total ? used / total : null
  const warn = m.state === 'ready' && isLowSpace(live?.freeDisk, total)
  if (live?.freeDisk == null) {
    return <span className={css.muted}>{total != null ? t('mxAllocatedDisk', { size: gib(total) }) : t(unreportedDiskKey(m))}</span>
  }
  return (
    <span className={css.diskLine} data-tone={warn ? 'warning' : undefined}>
      {share !== null && <Meter share={share} label={t('diskUse')} className={css.diskMeter} />}
      <span>{total != null ? t('diskFreeOf', { free: diskSize(live.freeDisk), total: diskSize(total) }) : t('diskFree', { free: diskSize(live.freeDisk) })}</span>
    </span>
  )
}


/**
 * A machine's disk in its row: with machine stats --with space, LayerFS's data, what is
 * not LayerFS's and free space as one bar (SpaceViews.tsx SpaceCell); else the
 * observed data disk from machine.stats; else what the record says.
 */
function DiskCell({ m, view }: { m: MachineInfo, view: AvailableView }): ReactNode {
  const { t } = useMachinesContext()
  const { offered, read } = useMachineStats(m)
  const r = offered ? read?.stats?.resources : undefined
  const live = view.live[m.name]
  const obsFree = r?.diskFree ?? live?.freeDisk ?? null
  const obsTotal = r?.diskTotal ?? m.disk ?? live?.totalDisk ?? null
  const warn = m.state === 'ready' && isLowSpace(obsFree, obsTotal)
  const observed = r?.diskTotal != null && r.diskUsed != null && r.diskTotal > 0
    ? (
      <span className={css.cellStack} data-mx-disk>
        <Meter share={r.diskUsed / r.diskTotal} label={t('diskUse')} className={css.cellBar} />
        <span className={css.cellText} data-tone={warn ? 'warning' : undefined} title={t('mxDiskOf', { used: diskSize(r.diskUsed), total: diskSize(r.diskTotal) })}>
          {r.diskFree != null ? t('diskFreeOf', { free: diskSize(r.diskFree), total: diskSize(r.diskTotal) }) : t('mxDiskOf', { used: diskSize(r.diskUsed), total: diskSize(r.diskTotal) })}
        </span>
      </span>
    )
    : <span className={css.cellText} data-tone={warn ? 'warning' : undefined}><RecordDisk m={m} view={view} /></span>
  return <SpaceCell m={m} fallback={observed} />
}

/** What a machine holds, in two short lines: its Stores and its Sandboxes (those being created count). */
function HoldsCell({ m, view }: { m: MachineInfo, view: AvailableView }): ReactNode {
  const { t, useCreations } = useMachinesContext()
  const sandboxes = sandboxesOn(view, m)
  const creations = useCreations((all) => all)
  const stores = storeLines(view, m).length
  // a create whose Sandbox already has its record (state busy, op create) is that record: count each name once
  const boxes = new Set([...sandboxes.map((b) => b.name), ...creatingOn(creations, m.name, sandboxes).filter((c) => !creationKept(c)).map((c) => c.input.name)]).size
  return (
    <span className={css.cellStack}>
      <span className={css.cellText} data-holds="stores">{stores === 0 ? t('holdsNoStores') : t(stores === 1 ? 'holdsStoreOne' : 'holdsStores', { n: String(stores) })}</span>
      <span className={css.cellText} data-holds="sandboxes">{boxes === 0 ? t('holdsNoSandboxes') : t(boxes === 1 ? 'holdsSandboxOne' : 'holdsSandboxes', { n: String(boxes) })}</span>
    </span>
  )
}

/** The table's head row: the columns' names. */
function FleetHead(): ReactNode {
  const { t } = useMachinesContext()
  return (
    <div className={clsx(css.fleetRow, css.fleetHead)} role="row">
      <span role="columnheader">{t('colMachine')}</span>
      <span role="columnheader">{t('state')}</span>
      <span role="columnheader" className={css.fleetMemory}>{t('memory')}</span>
      <span role="columnheader" className={css.fleetDisk}>{t('disk')}</span>
      <span role="columnheader" className={css.fleetHolds}>{t('colHolds')}</span>
      <span role="columnheader" aria-hidden="true" />
    </div>
  )
}

/** Whether a click on the row came from one of its own controls (or a menu portalled out of it), which handle themselves. */
function fromControl(e: MouseEvent<HTMLElement>): boolean {
  const target = e.target as Element
  if (!e.currentTarget.contains(target)) return true
  return target.closest('button, a, input, select, [role="menu"], [role="menuitem"]') !== null
}

/**
 * One machine's row: name, state, memory, disk, what it holds, power and
 * menu. Pressing the row, or its name, opens the machine's page.
 */
function MachineRow({ m, view, onOpen, onRemoving }: {
  m: MachineInfo, view: AvailableView, onOpen: () => void
  /** Remove was picked (its dialog opens): the board closes the gap when the machine leaves. */
  onRemoving?: (() => void) | undefined
}): ReactNode {
  const { t, kind, tw, api } = useMachinesContext()
  const job = useMachineJobOf(api, m.name)
  const live = view.live[m.name]
  const startingNow = !!job && !job.ended
  const attention = startingNow ? null : attentionOf(m, view)
  const block = startingNow ? null : blockedOf(m, view)
  // only the Docker Engine is not running: Start launches it, then the machine
  const engine = engineStart(m, block, osOfView(view))
  // a worker of another LayerFS build (#92): both builds where the disk shows, its Start with this build beside them
  const other = startingNow ? null : otherBuildOf(m, live, view.build)
  const { run, pending: localPending } = useMachineRun()
  const pending = localPending ?? (startingNow ? job.kind : null)
  const [dialog, setDialog] = useState<'settings' | 'remove' | 'force-stop' | 'start-build' | null>(null)
  const name = m.name
  const sub = m.platform ? `${kind(m.platform)} · ${tw(runtimeOf(m))}` : t('platformUnknown')
  return (
    <div className={css.fleetMachine} data-machine={m.name} data-tone={attention ?? undefined} role="rowgroup" aria-label={name}>
      <div className={css.fleetRow} role="row" tabIndex={0} title={t('openMachine', { name })}
        onClick={(e) => { if (!fromControl(e)) onOpen() }}
        onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); onOpen() } }}>
        <span className={css.blockIdentity} role="cell">
          <span className={css.blockGlyph} aria-hidden="true"><MachineGlyph platform={m.platform} os={glyphOs(m, view)} size={16} /></span>
          <span className={css.blockNames}>
            <button type="button" className={css.blockName} onClick={onOpen} title={t('openMachine', { name })}>{name}</button>
            <span className={css.blockSub} title={sub}>{sub}</span>
          </span>
        </span>
        <span role="cell" className={css.fleetState}>
          <MachineStateChip m={m} live={live} pending={pending} blocked={engine ? 'engine' : !!block} dot />
          {startingNow ? <MachineJobBar name={m.name} /> : null}
        </span>
        <span role="cell" className={css.fleetMemory}><MemoryCell m={m} /></span>
        <span role="cell" className={css.fleetDisk}>
          {/* a blocked machine reports no disk: why it cannot run shows here */}
          {block ? <span className={css.cellStack}><span className={css.cellText} title={stepReasons(block, tw)}>{stepReasons(block, tw)}</span></span>
            : other ? <span className={css.cellStack}><span className={css.cellText} data-other-build={m.name} title={`${tw(otherBuildWords(other))}. ${t('otherBuildFix')}`}>{tw(otherBuildWords(other))}</span></span>
              : <DiskCell m={m} view={view} />}
        </span>
        <span role="cell" className={css.fleetHolds}><HoldsCell m={m} view={view} /></span>
        <span role="cell" className={css.fleetActions}>
          {block && !engine ? null : <PowerButton m={m} pending={pending} run={run} compact engine={engine} />}
          <MachineMenu m={m} pending={pending} run={run} onOpen={onOpen} onDialog={(d) => { if (d === 'remove') onRemoving?.(); setDialog(d) }} />
        </span>
      </div>
      <MachineDialogs m={m} dialog={dialog} onClose={() => setDialog(null)} pending={pending} run={run} />
    </div>
  )
}
