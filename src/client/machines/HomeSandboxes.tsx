/**
 * Home Sandboxes tab panel (RD4, DESIGN-zh.md §3, §4.4, §5.6) and shared pure
 * summary helper used by `HomeOverview` for tab counts and warning tooltips.
 */
import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Button, IconPlusOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import { Notice } from '../ui/index.tsx'
import { clockTime } from '../ui/locale-sync.ts'
import { glyphOs } from './Board.tsx'
import { useMachinesContext, type Translate } from './context.tsx'
import { DeleteSandboxDialog } from './DeleteSandbox.tsx'
import { SandboxGlyph } from './icons.tsx'
import { besideCreating, creatingOn } from './images.ts'
import { CreatingRow, useMachineTitle } from './Inventory.tsx'
import { locales } from './locale.ts'
import { statsReadOf, type MetricsSnapshot } from './metrics.ts'
import {
  machineOrder, sandboxCreating, sandboxesOn, supports,
  type AvailableView, type Creation, type MachineInfo, type MachineLive, type MachineSandbox,
} from './model.ts'
import { SandboxList, type SandboxListRow, type SandboxListTab } from './SandboxList.tsx'
import type { MachineStats } from './stats.ts'
import {
  LOW_SPACE_SHARE, machineTabWarnings, sandboxTabWarnings,
  type TabWarning,
} from './TabWarnings.tsx'
import { MachineEmpty } from './states.tsx'
import { MachineStrip, type MachineStripItem } from './MachineStrip.tsx'
import listCss from './sandbox-list.module.css'
import css from './machines.module.css'

const EMPTY_CREATIONS: Readonly<Record<string, Creation>> = {}
const EMPTY_STATS: Readonly<Record<string, MachineStats | null>> = {}
const NOOP_SUB = () => () => {}
const EMPTY_METRICS: MetricsSnapshot = {
  loaded: false, offered: false, epoch: null, now: null, tick: 15_000, error: null, machines: {}, sandboxes: {},
}
const getEmptyMetrics = () => EMPTY_METRICS

const fallbackT: Translate = (key, params) => {
  let out: string = locales.en[key]
  if (params) for (const [k, v] of Object.entries(params)) out = out.split(`{${k}}`).join(v)
  return out
}

/** Whether a machine can run Sandboxes (either SQLite or PostgreSQL). */
export const canMachineRunSandbox = (m: Pick<MachineInfo, 'supports'>): boolean =>
  supports(m, 'sqlite') !== false || supports(m, 'postgresql_sandbox') === true

/** Free bytes, total bytes, and < 8% low-space flag for one machine. */
export function machineDiskSummary(
  m: Pick<MachineInfo, 'state' | 'disk'>,
  live: Pick<MachineLive, 'freeDisk'> | undefined,
  stats: MachineStats | null | undefined,
): { free: number | null, total: number | null, lowSpace: boolean } {
  const r = m.state === 'ready' ? stats?.resources : undefined
  const free = r?.diskFree ?? live?.freeDisk ?? null
  const total = r?.diskTotal ?? m.disk ?? null
  const lowSpace = m.state === 'ready' && free != null && total != null && total > 0 && free / total < LOW_SPACE_SHARE
  return { free, total, lowSpace }
}

/**
 * Pure summary of fleet Sandboxes and Machines for HomeOverview's tabs and
 * MachineStrip: counts, scheme-2 tab warnings, and per-machine strip items.
 */
export function homeTabsSummary(
  fleet: AvailableView | null,
  creations: Readonly<Record<string, Creation>> = EMPTY_CREATIONS,
  statsByMachine: Readonly<Record<string, MachineStats | null | undefined>> = EMPTY_STATS,
  t: Translate = fallbackT,
): {
  machines: MachineInfo[]
  machineItems: MachineStripItem[]
  records: MachineSandbox[]
  activeCreating: Creation[]
  failedCreating: Creation[]
  keptRecords: MachineSandbox[]
  sandboxTotal: number | '—'
  machineWarnings: TabWarning[]
  sandboxWarnings: TabWarning[]
} {
  if (!fleet) {
    return {
      machines: [],
      machineItems: [],
      records: [],
      activeCreating: [],
      failedCreating: [],
      keptRecords: [],
      sandboxTotal: '—',
      machineWarnings: [],
      sandboxWarnings: [],
    }
  }

  const machines = machineOrder(fleet.machines)
  const seen = new Set<string>()
  const records: MachineSandbox[] = []
  const countByMachine = new Map<string, number>()

  for (const m of machines) {
    const onMachine = sandboxesOn(fleet, m)
    const creatingHere = creatingOn(creations, m.name, onMachine)
    const activeHere = creatingHere.filter((c) => c.phase !== 'failed')
    const keptHere = besideCreating(onMachine, creatingHere)
    countByMachine.set(m.name, activeHere.length + keptHere.length)
    for (const sb of onMachine) {
      seen.add(sb.name)
      records.push(sb)
    }
  }
  for (const sb of fleet.sandboxes) {
    if (!seen.has(sb.name)) {
      seen.add(sb.name)
      records.push(sb)
    }
  }

  const allCreating = Object.values(creations)
    .filter((c) => c.phase === 'failed' || (c.phase !== 'done' && !records.some((b) => b.name === c.input.name && !sandboxCreating(b))))
    .sort((a, b) => b.startedAt - a.startedAt)
  const activeCreating = allCreating.filter((c) => c.phase !== 'failed')
  const failedCreating = allCreating.filter((c) => c.phase === 'failed')
  const keptRecords = besideCreating(records, allCreating)

  const machineItems: MachineStripItem[] = machines.map((m) => {
    const title = m.platform === 'native' ? t('homeName') : m.name
    const { free, total, lowSpace } = machineDiskSummary(m, fleet.live[m.name], statsByMachine[m.name])
    return {
      name: m.name,
      title,
      platform: m.platform,
      os: glyphOs(m, fleet),
      state: m.state,
      sandboxCount: countByMachine.get(m.name) ?? 0,
      free,
      total,
      lowSpace,
    }
  })

  const sandboxUnread = !!fleet.readErrors?.sandboxes && records.length === 0 && activeCreating.length === 0
  const sandboxTotal: number | '—' = sandboxUnread ? '—' : activeCreating.length + keptRecords.length
  const machineWarnings = machineTabWarnings(machineItems, t)
  const sandboxWarnings = fleet.readErrors?.sandboxes
    ? []
    : sandboxTabWarnings(records, machineItems, t)

  return {
    machines,
    machineItems,
    records,
    activeCreating,
    failedCreating,
    keptRecords,
    sandboxTotal,
    machineWarnings,
    sandboxWarnings,
  }
}

/** Subscribe to observed machine stats (`free` / `total`) for ready machines when offered by the CLI. */
export function useFleetDiskStats(fleet: AvailableView | null): Readonly<Record<string, MachineStats | null>> {
  const mc = useMachinesContext()
  const metrics = mc.metrics
  const offered = fleet?.features?.inspect?.machineStats === true
  const readyKey = fleet && offered
    ? fleet.machines.filter((m) => m.state === 'ready').map((m) => m.name).sort().join(',')
    : ''

  useEffect(() => {
    if (!metrics || !readyKey) return undefined
    const offs = readyKey.split(',').map((name) => metrics.watch(name))
    return () => { for (const off of offs) off?.() }
  }, [metrics, readyKey])

  const snapshot = useSyncExternalStore(
    metrics ? metrics.subscribe : NOOP_SUB,
    metrics ? metrics.getSnapshot : getEmptyMetrics,
    metrics ? metrics.getSnapshot : getEmptyMetrics,
  )

  return useMemo(() => {
    if (!offered || !fleet) return EMPTY_STATS
    const out: Record<string, MachineStats | null> = {}
    for (const m of fleet.machines) {
      if (m.state === 'ready') out[m.name] = statsReadOf(snapshot, m.name)?.stats ?? null
    }
    return out
  }, [offered, fleet, snapshot])
}

export interface HomeSandboxesProps {
  onNewSandbox?: (() => void) | undefined
  sandboxReason?: string | undefined
  onOpenMachines?: (() => void) | undefined
}

export function HomeSandboxes({ onNewSandbox, sandboxReason, onOpenMachines }: HomeSandboxesProps): ReactNode {
  const mc = useMachinesContext()
  const { t, go, reload } = mc
  const title = useMachineTitle()
  const read = mc.useMachines((s) => s)
  const fleet = read.data?.available ? read.data : null
  const creations = mc.useCreations ? mc.useCreations((all) => all) : EMPTY_CREATIONS
  const statsByMachine = useFleetDiskStats(fleet)

  const [selectedMachine, setSelectedMachine] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<Set<string>>(() => new Set())

  const summary = useMemo(
    () => homeTabsSummary(fleet, creations, statsByMachine, t),
    [fleet, creations, statsByMachine, t],
  )

  useEffect(() => {
    setDeleting((prev) => {
      if (prev.size === 0) return prev
      const present = new Set(summary.records.map((r) => r.name))
      let changed = false
      const next = new Set<string>()
      for (const name of prev) {
        if (present.has(name)) next.add(name)
        else changed = true
      }
      return changed ? next : prev
    })
  }, [summary.records])

  const machineByName = useMemo(
    () => new Map(summary.machines.map((m) => [m.name, m])),
    [summary.machines],
  )

  const allRows = useMemo<SandboxListRow[]>(() => {
    if (!fleet) return []
    const createRows = summary.activeCreating.map((c): SandboxListRow => {
      const m = machineByName.get(c.input.machine)
      return {
        sandbox: {
          name: c.input.name,
          machine: c.input.machine,
          project: c.input.project,
          state: 'busy',
          op: { id: c.id, name: 'sandbox.create', phase: c.phase, started: c.startedAt, uncertain: false },
          workspaces: null,
          branches: null,
        },
        machine: m ?? { name: c.input.machine, platform: '', state: 'unknown' },
        machineTitle: m ? title(m) : c.input.machine,
        machineOs: m ? glyphOs(m, fleet) : undefined,
        createdAt: c.startedAt,
        synthetic: true,
      }
    })
    const recordRows = summary.keptRecords.map((sb): SandboxListRow => {
      const m = sb.machine ? machineByName.get(sb.machine) : undefined
      return {
        sandbox: sb,
        machine: m ?? null,
        machineTitle: m ? title(m) : sb.machine ?? undefined,
        machineOs: m ? glyphOs(m, fleet) : undefined,
      }
    })
    return [...createRows, ...recordRows]
  }, [fleet, summary.activeCreating, summary.keptRecords, machineByName, title])

  useEffect(() => {
    if (selectedMachine && (allRows.length === 0 || !machineByName.has(selectedMachine))) {
      setSelectedMachine(null)
    }
  }, [selectedMachine, allRows.length, machineByName])

  const filteredRows = useMemo(
    () => (selectedMachine ? allRows.filter((r) => r.sandbox.machine === selectedMachine) : allRows),
    [allRows, selectedMachine],
  )

  const handleOpen = (name: string, tab: SandboxListTab) => {
    const row = allRows.find((r) => r.sandbox.name === name)
    const machine = row?.sandbox.machine
    if (!machine) return
    go({ kind: 'sandbox', machine, name, tab: tab === 'workspace' ? 'terminals' : tab })
  }

  if (!read.data) {
    if (read.status === 'error') {
      return (
        <SandboxList
          rows={[]}
          error={read.error}
          onRetry={reload}
          onOpen={handleOpen}
          onDelete={(name) => setDeleteTarget(name)}
        />
      )
    }
    return (
      <SandboxList
        rows={[]}
        loading
        onOpen={handleOpen}
        onDelete={(name) => setDeleteTarget(name)}
      />
    )
  }

  if (!read.data.available) {
    return (
      <MachineEmpty
        icon={<SandboxGlyph size={22} />}
        title={t('noMachinesTitle')}
        body={t('noMachinesBody', { version: read.data.layerfs ?? '1.x' })}
      />
    )
  }

  if (fleet!.readErrors?.sandboxes && allRows.length === 0) {
    return (
      <SandboxList
        rows={[]}
        error={fleet!.readErrors.sandboxes.error}
        onRetry={reload}
        onOpen={handleOpen}
        onDelete={(name) => setDeleteTarget(name)}
      />
    )
  }

  const failedBanner = summary.failedCreating.length > 0 ? (
    <ul className={css.lines} aria-label={t('creatingSandboxes')}>
      {summary.failedCreating.map((c) => <CreatingRow key={c.id} c={c} showProject />)}
    </ul>
  ) : null

  const staleNotice = fleet!.readErrors?.sandboxes ? (
    <Notice tone="danger" role="status">
      <p title={`${fleet!.readErrors.sandboxes.error.code}: ${fleet!.readErrors.sandboxes.error.message}`}>
        {t('partUnreadWord', { part: 'sandboxes', time: clockTime(fleet!.readErrors.sandboxes.at) })}
      </p>
    </Notice>
  ) : null

  if (allRows.length === 0 && !summary.machines.some(canMachineRunSandbox)) {
    return (
      <MachineEmpty
        icon={<SandboxGlyph size={22} />}
        title={t('noMachineTitle')}
        body={t('noMachineBody')}
        action={onOpenMachines ? (
          <Button variant="outline" size="sm" onClick={onOpenMachines}>{t('panel')}</Button>
        ) : undefined}
      />
    )
  }

  if (allRows.length === 0) {
    return (
      <SandboxList
        rows={[]}
        beforeToolbar={failedBanner}
        emptyAction={onNewSandbox ? (
          <Button
            variant="primary"
            size="sm"
            icon={<IconPlusOutlineRegular size={13} />}
            disabled={!!sandboxReason}
            title={sandboxReason}
            onClick={onNewSandbox}
          >
            {t('newSandbox')}
          </Button>
        ) : undefined}
        onOpen={handleOpen}
        onDelete={(name) => setDeleteTarget(name)}
      />
    )
  }

  const strip = (
    <MachineStrip
      machines={summary.machineItems}
      totalSandboxes={allRows.length}
      selected={selectedMachine}
      onSelect={setSelectedMachine}
      t={t}
    />
  )

  const deleteRecord = deleteTarget
    ? summary.records.find((r) => r.name === deleteTarget)
    : undefined

  return (
    <>
      {filteredRows.length === 0 ? (
        <div className={listCss.listWrap} data-sandbox-list>
          {strip}
          {staleNotice}
          {failedBanner}
          <MachineEmpty
            title={t('sbListNoMatch')}
            action={(
              <Button variant="outline" size="sm" onClick={() => setSelectedMachine(null)}>
                {t('clearFilters')}
              </Button>
            )}
          />
        </div>
      ) : (
        <SandboxList
          rows={filteredRows}
          beforeToolbar={<>{strip}{staleNotice}{failedBanner}</>}
          hasExternalFilter={selectedMachine !== null}
          onClearExternalFilter={() => setSelectedMachine(null)}
          onOpen={handleOpen}
          onOpenMachine={(machine) => go({ kind: 'machine', name: machine, tab: 'overview' })}
          onDelete={(name) => setDeleteTarget(name)}
          deleting={deleting}
        />
      )}
      {deleteTarget && (
        <DeleteSandboxDialog
          name={deleteTarget}
          sandbox={deleteRecord}
          onClose={() => setDeleteTarget(null)}
          onDeleted={() => setDeleting((prev) => new Set(prev).add(deleteTarget))}
        />
      )}
    </>
  )
}
