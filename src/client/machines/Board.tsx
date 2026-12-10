/**
 * The machines board: one table, a row per machine (those that need you
 * first) with aligned columns (name, state, memory, disk, what it holds,
 * power and menu). A row opens the machine's Peek in the page's right dock
 * (ui/Peek.tsx): why it needs you, its memory and disk, its Stores and
 * Sandboxes (each with its add verb and each row a menu), power and New
 * Sandbox; ↑/↓ there move to the next machine. The row's name opens the
 * machine's tab. It is the home page's Machines tab
 * (HomeOverview.tsx), whose tab bar carries New machine and Diagnose host;
 * the `machines` page id opens that tab.
 */
import { useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import clsx from 'clsx'
import { Button, IconPlusOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import { DoctorAction } from '../doctor/Doctor.tsx'
import { Card, Empty, LoadError, Loading, Meter, Notice, Peek, PeekFacts, PeekSection, PeekStats, Refusal, refusalOf, type PeekTone } from '../ui/index.tsx'
import { supports } from './model.ts'
import type { MachinesKey } from './locale.ts'
import { useMachinesContext } from './context.tsx'
import { MachineGlyph, MachinesGlyph } from './icons.tsx'
import type { View } from './context.tsx'
import { Inventory, creatingOn, storeLines, type StoreMenuOf } from './Inventory.tsx'
import {
  downReason, diskSize, gib, machineState, otherBuildOf, otherBuildWords, runsFix, runtimeOf, sandboxesOn, unreadableNamed, unreadableRecord, unreportedDiskKey,
  type AvailableView, type MachineInfo,
} from './model.ts'
import { engineStart, machineBlock, hostGlyphOs, osOfView, stepReasons, type Readiness } from './needs.ts'
import { MachineDialogs, MachineMenu, MachineProgress, MachineStateChip, PowerButton, StartReport, useMachineRun } from './parts.tsx'
import { ObservedDisk, useMachineStats } from './MachineStats.tsx'
import { MemoryCell } from './MetricsViews.tsx'
import { Blocked } from './Readiness.tsx'
import { SpaceCell, isLowSpace } from './SpaceViews.tsx'
import { NewSandboxDialog } from './Sandboxes.tsx'
import css from './machines.module.css'
import { byActivity, newest } from '../ui/activity-order.ts'
import { clockTime } from '../ui/locale-sync.ts'
import { resolvePeek, usePeekMemory } from '../ui/peek-memory.ts'
import { useUserFlip } from '../ui/user-flip.ts'

/**
 * `onAddStore`: Storage's Add Store dialog for a machine (move a SQLite Store
 * there, or connect a PostgreSQL one); `storeMenu`: a Store row's menu for a
 * machine (Storage's Store actions). Without them the Stores column has
 * neither. `only`: the machines to list (the host page's Machines tab lists
 * every machine but the host); `empty`: what to draw when none is left.
 */
export function Board({ go, onAddStore, storeMenu, only, empty, peekId }: {
  go: (view: View) => void
  /** Keep the Peek open across tabs and visits (ui/peek-memory.ts), as Home does. */
  peekId?: string | undefined
  only?: ((m: MachineInfo) => boolean) | undefined
  empty?: ReactNode | undefined
  onAddStore?: ((machine: string) => void) | undefined
  storeMenu?: ((machine: string) => StoreMenuOf) | undefined
}): ReactNode {
  const { t, useMachines, useStartups, useCreations, reload, refusal } = useMachinesContext()
  const read = useMachines((s) => s)
  const startups = useStartups((s) => s)
  const view = read.data
  const creations = useCreations((all) => all)
  const available = view?.available ? view : null
  const starting = useMemo(() => new Set(Object.values(startups).filter((s) => s.status === 'running').map((s) => s.name)), [startups])
  const machines = useMemo(() => {
    if (!available) return []
    return byActivity(available.machines.filter(m => !only || only(m)), m => newest(
      m.op?.started,
      ...Object.values(creations).filter(c => c.input.machine === m.name).map(c => c.updatedAt),
      ...Object.values(startups).filter(run => run.name === m.name).map(run => run.endedAt ?? run.startedAt),
    ), m => m.name)
  }, [available, startups, creations, only])
  // the machine in the page's Peek (one at a time); a machine that leaves the board closes it
  const mem = usePeekMemory(peekId)
  const peek = resolvePeek(mem, machines.map((m) => m.name))
  const setPeek = mem.set
  const peeked = peek === null || !available ? undefined : machines.find((m) => m.name === peek)
  // rows move only as a machine made from here appears or one removed from here leaves (ui/user-flip.ts);
  // the live rank re-sort never moves them
  const table = useRef<HTMLDivElement>(null)
  const flip = useUserFlip(table, machines.map((m) => m.name), { attr: 'data-machine', own: (name) => starting.has(name) })
  const move = (delta: number) => {
    const at = machines.findIndex((m) => m.name === peek)
    const next = machines[(at + delta + machines.length) % machines.length]
    if (next) setPeek(next.name)
  }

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
          ? <Empty icon={<MachinesGlyph size={20} />} title={t('noMachinesTitle')}>{t('noMachinesBody', { version: view.layerfs ?? '1.x' })}</Empty>
          : (
            <>
              {Object.entries(available.readErrors ?? {}).map(([part, e]) => (
                <Notice key={part} tone="danger" role="status">
                  <p title={`${e.error.code}: ${e.error.message}`}>{t('partUnreadWord', { part, time: clockTime(e.at) })}</p>
                </Notice>
              ))}
              {machines.length === 0 && empty ? empty : (
              <Card className={css.fleet}>
                <div ref={table} className={css.fleetTable} role="table" aria-label={t('panel')}>
                  <FleetHead />
                  {machines.map((m) => (
                    <MachineRow key={m.name} m={m} view={available} peeked={m.name === peek} onPeek={() => setPeek(peek === m.name ? null : m.name)}
                      onOpen={() => go({ kind: 'machine', name: m.name })} onRemoving={() => flip.expectGone(m.name)} />
                  ))}
                </div>
              </Card>
              )}
              {peeked && available ? (
                <MachinePeek key={peeked.name} m={peeked} view={available} onClose={() => setPeek(null)} onMove={machines.length > 1 ? move : undefined}
                  onOpen={() => go({ kind: 'machine', name: peeked.name })} onAddStore={onAddStore} storeMenu={storeMenu?.(peeked.name)} />
              ) : null}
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
  const boxes = sandboxes.length + creatingOn(creations, m.name, sandboxes).length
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
 * menu. Pressing the row opens its Peek (`onPeek`); its name opens the
 * machine's tab.
 */
function MachineRow({ m, view, peeked, onPeek, onOpen, onRemoving }: {
  m: MachineInfo, view: AvailableView, peeked: boolean, onPeek: () => void, onOpen: () => void
  /** Remove was picked (its dialog opens): the board closes the gap when the machine leaves. */
  onRemoving?: (() => void) | undefined
}): ReactNode {
  const { t, kind, tw, useStartups } = useMachinesContext()
  const startup = useStartups((all) => all[m.name])
  const live = view.live[m.name]
  const startingNow = startup?.status === 'running'
  const attention = startingNow ? null : attentionOf(m, view)
  const block = startingNow ? null : blockedOf(m, view)
  // only the Docker Engine is not running: Start launches it, then the machine
  const engine = engineStart(m, block, osOfView(view))
  // a worker of another LayerFS build (#92): both builds where the disk shows, its Start with this build beside them
  const other = startingNow ? null : otherBuildOf(m, live, view.build)
  const { run, pending: localPending } = useMachineRun()
  const pending = localPending ?? (startingNow ? startup.kind : null)
  const [dialog, setDialog] = useState<'settings' | 'remove' | 'force-stop' | 'start-build' | null>(null)
  const name = m.name
  const sub = m.platform ? `${kind(m.platform)} · ${tw(runtimeOf(m))}` : t('platformUnknown')
  return (
    <div className={css.fleetMachine} data-machine={m.name} data-peeked={peeked || undefined} data-tone={attention ?? undefined} role="rowgroup" aria-label={name}>
      <div className={css.fleetRow} role="row" aria-selected={peeked} tabIndex={0} title={t('peekMachine', { name })}
        onClick={(e) => { if (!fromControl(e)) onPeek() }}
        onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); onPeek() } }}>
        <span className={css.blockIdentity} role="cell">
          <span className={css.blockGlyph} aria-hidden="true"><MachineGlyph platform={m.platform} os={glyphOs(m, view)} size={16} /></span>
          <span className={css.blockNames}>
            <button type="button" className={css.blockName} onClick={onOpen} title={t('openMachine', { name })}>{name}</button>
            <span className={css.blockSub} title={sub}>{sub}</span>
          </span>
        </span>
        <span role="cell" className={css.fleetState}><MachineStateChip m={m} live={live} pending={pending} blocked={engine ? 'engine' : !!block} dot /></span>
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

/**
 * A machine's Peek (ui/Peek.tsx): why it needs you or cannot run here (with
 * its fix, or Run diagnostics), a start's progress, its memory and disk and
 * how many Stores and Sandboxes it holds as tiles, then its Stores and
 * Sandboxes (each list with its add verb, each row its menu), power, New
 * Sandbox and Open →.
 */
/** The machine tile keeps its brand mark on gray; a dot on its corner says its state. */
const MACHINE_DOT: Record<string, PeekTone | undefined> = { running: 'accent', busy: 'accent', needs: 'danger', stopped: 'neutral' }

/** How a machine's Sandboxes run, by its backend. */
const RUNS_AS: Record<string, MachinesKey> = { docker: 'runsContainers', process: 'runsProcessesNotIsolated', namespaces: 'runsNamespacesCgroup' }

function MachinePeek({ m, view, onClose, onMove, onOpen, onAddStore, storeMenu }: {
  m: MachineInfo, view: AvailableView, onClose: () => void, onMove?: ((delta: number) => void) | undefined, onOpen: () => void
  onAddStore?: ((machine: string) => void) | undefined, storeMenu?: StoreMenuOf | undefined
}): ReactNode {
  const { t, tw, kind, api, doctorT, useStartups, useCreations, refusal, stateWord } = useMachinesContext()
  const startup = useStartups((all) => all[m.name])
  const creations = useCreations((all) => all)
  const live = view.live[m.name]
  const startingNow = startup?.status === 'running'
  const reason = startingNow ? null : downReason(m, live)
  const other = startingNow ? null : otherBuildOf(m, live, view.build)
  const attention = startingNow ? null : attentionOf(m, view)
  const block = startingNow ? null : blockedOf(m, view)
  const engine = engineStart(m, block, osOfView(view))
  const { run, pending: localPending, error } = useMachineRun()
  const pending = localPending ?? (startingNow ? startup.kind : null)
  const [creating, setCreating] = useState(false)
  const name = m.name
  const plus = <IconPlusOutlineRegular size={11} />
  // an unreadable record: nothing goes on the machine until diagnostics say what is wrong (the reason Remove gives too)
  const noUse = unreadableRecord(m) ? t('recordUnreadableNoRemove') : null
  const storeAction = onAddStore && !block
    ? <button type="button" className={css.columnAction} disabled={noUse !== null} onClick={() => onAddStore(m.name)} title={noUse ?? t('addStoreTo', { name })} data-no-use={noUse ? '' : undefined}>{plus}{t('addStore')}</button>
    : null
  // a Sandbox on a stopped machine starts it first (the dialog says so); not while a start or stop runs
  const canCreate = !block && pending === null && noUse === null
  const sandboxAction = !block
    ? <button type="button" className={css.columnAction} disabled={pending !== null || noUse !== null} onClick={() => setCreating(true)} title={noUse ?? t('newSandboxOn', { name })} data-no-use={noUse ? '' : undefined}>{plus}{t('newSandbox')}</button>
    : null
  const sub = m.platform ? `${kind(m.platform)} · ${tw(runtimeOf(m))}` : t('platformUnknown')
  const unreadable = unreadableRecord(m)
  const stores = storeLines(view, m).length
  const boxes = sandboxesOn(view, m).length + creatingOn(creations, m.name, sandboxesOn(view, m)).length
  const platform = view.platforms.find((x) => x.platform === m.platform)
  return (
    <Peek label={name} title={name} icon={<MachineGlyph platform={m.platform} os={glyphOs(m, view)} size={22} />} iconDot={MACHINE_DOT[machineState(m, live).key]} sub={sub}
      state={<MachineStateChip m={m} live={live} pending={pending} blocked={engine ? 'engine' : !!block} dot />}
      closeLabel={t('close')} resizeLabel={t('pkResize')} onClose={onClose} onMove={onMove} focusKey={name} data={{ 'data-machine-peek': name }} className={css.machinePeek}
      actions={(
        <>
          {block && !engine ? null : <PowerButton m={m} pending={pending} run={run} engine={engine} />}
          {!block ? <Button variant="primary" size="sm" icon={<IconPlusOutlineRegular size={13} />} disabled={!canCreate} title={noUse ?? t('newSandboxOn', { name })} onClick={() => setCreating(true)}>{t('newSandbox')}</Button> : null}
        </>
      )}
      open={{ label: t('open'), onClick: onOpen }}>
      {block && <Blocked m={m} block={block} action={engine ? <PowerButton m={m} pending={pending} run={run} engine /> : undefined} />}
      {!block && (reason || attention === 'danger') && (
        <div className={css.blockReason}>
          {/* the state's word, LayerFS's message as its tip; the fix button is its one action, else Run diagnostics */}
          <span className={css.blockReasonText} title={reason ?? undefined}>{unreadable ? t('recordUnreadable') : reason ? stateWord(machineState(m, live)) : t('needsInspect', { state: t(machineState(m, live).label ?? 'stateUnknown') })}</span>
          {/* a worker of another build: both builds, and what its Start with this build closes (#92) */}
          {other && <span className={css.blockReasonText} data-other-build={m.name} title={t('otherBuildFix')}>{tw(otherBuildWords(other))}</span>}
          {attention === 'danger' && !runsFix(m) && <DoctorAction api={api} t={doctorT} target="machine" name={m.name} label={doctorT('runDiagnostics')} />}
        </div>
      )}
      {error !== null && <div className={css.blockReason}><Refusal error={error} labels={refusal} compact /></div>}
      {startingNow && <div className={css.blockProgress}><MachineProgress name={m.name} compact /></div>}
      {startup?.status === 'success' && startup.result ? <div className={css.blockProgress}><StartReport result={startup.result} /></div> : null}
      <PeekStats items={[
        { label: t('memory'), value: <span className={css.peekCell}><MemoryCell m={m} /></span> },
        { label: t('disk'), value: block ? '—' : <span className={css.peekCell}><DiskCell m={m} view={view} /></span> },
        { label: t('stores'), value: stores.toLocaleString() },
        { label: t('sandboxes'), value: boxes.toLocaleString() },
      ]} />
      <PeekSection title={t('details')} data={{ 'data-peek-list': 'details' }}>
        <PeekFacts items={[
          m.cpus != null || m.memory != null ? {
            label: t('pkHardware'),
            value: [m.cpus != null ? t(m.cpus === 1 ? 'coresOne' : 'cores', { n: String(m.cpus) }) : null, m.memory != null ? gib(m.memory) : null].filter(Boolean).join(' · '),
            aside: (live?.totalDisk ?? m.disk) ? t('pkDiskTotal', { size: gib(live?.totalDisk ?? m.disk) }) : undefined,
          } : null,
          m.backend ? { label: t('ovSandboxesRun'), value: RUNS_AS[m.backend] ? t(RUNS_AS[m.backend]!) : m.backend } : null,
          m.image ? { label: t('image'), value: m.image, mono: true, title: m.osImage ?? m.image } : null,
          (live?.toolVersion ?? platform?.version) ? { label: t('tool'), value: `${kind(m.platform)} ${live?.toolVersion ?? platform?.version}` } : null,
          view.layerfs ? { label: t('layerfs'), value: view.layerfs, mono: true } : null,
          supports(m, 'postgresql_sandbox') != null ? { label: t('pgSandboxes'), value: supports(m, 'postgresql_sandbox') ? t('pkSupported') : t('no') } : null,
        ]} />
      </PeekSection>
      <div className={css.peekInventory}>
        <Inventory m={m} view={view} storeAction={storeAction} sandboxAction={sandboxAction} storeMenu={storeMenu} sandboxMenus flat />
      </div>
      {creating && <NewSandboxDialog machine={m} taken={view.sandboxes.map((b) => b.name)} onClose={() => setCreating(false)} />}
    </Peek>
  )
}

