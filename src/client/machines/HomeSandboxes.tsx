/**
 * Home Sandboxes tab panel and shared pure summary helper used by
 * `HomeOverview` for tab counts and warning tooltips.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Button, IconPlusOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import { Notice } from '../ui/index.tsx'
import { clockTime } from '../ui/locale-sync.ts'
import { glyphOs } from './Board.tsx'
import { useMachinesContext, type Translate } from './context.tsx'
import { DeleteSandboxDialog } from './DeleteSandbox.tsx'
import { SandboxGlyph } from './icons.tsx'
import { besideCreating, creatingOn } from './images.ts'
import { CreatingRow } from './Inventory.tsx'
import { locales } from './locale.ts'
import {
  machineOrder, sandboxCreating, sandboxesOn, supports,
  type AvailableView, type Creation, type MachineInfo, type MachineLive, type MachineSandbox,
} from './model.ts'
import { SandboxList, type SandboxListRow, type SandboxListTab } from './SandboxList.tsx'
import {
  LOW_SPACE_SHARE, machineTabWarnings, sandboxTabWarnings,
  type TabWarning,
} from './TabWarnings.tsx'
import { MachineEmpty } from './states.tsx'
import { MachineStrip, type MachineStripItem } from './MachineStrip.tsx'
import css from './machines.module.css'

const EMPTY_CREATIONS: Readonly<Record<string, Creation>> = {}

const fallbackT: Translate = (key, params) => {
  let out: string = locales.en[key]
  if (params) for (const [k, v] of Object.entries(params)) out = out.split(`{${k}}`).join(v)
  return out
}

/** Whether a machine can run Sandboxes (either SQLite or PostgreSQL). */
export const canMachineRunSandbox = (m: Pick<MachineInfo, 'supports'>): boolean =>
  supports(m, 'sqlite') !== false || supports(m, 'postgresql_sandbox') === true

/** Free bytes, total bytes, and < 8% low-space flag from fleet live data. */
export function machineDiskSummary(
  m: Pick<MachineInfo, 'state' | 'disk'>,
  live: (Pick<MachineLive, 'freeDisk'> & { totalDisk?: number | null | undefined }) | undefined,
): { free: number | null, total: number | null, lowSpace: boolean } {
  const free = live?.freeDisk ?? null
  const total = m.disk ?? live?.totalDisk ?? null
  const lowSpace = m.state === 'ready' && free != null && total != null && total > 0 && free / total < LOW_SPACE_SHARE
  return { free, total, lowSpace }
}

/**
 * Pure summary of fleet Sandboxes and Machines for HomeOverview's tabs and
 * MachineStrip: counts, grouped tab warnings, and per-machine strip items.
 */
export function homeTabsSummary(
  fleet: AvailableView | null,
  creations: Readonly<Record<string, Creation>> = EMPTY_CREATIONS,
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
    const title = m.name
    const live = fleet.live[m.name]
    const { free, total, lowSpace } = machineDiskSummary(m, live)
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
      stale: m.state !== 'stopped' && !!live?.error,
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

export interface HomeSandboxesProps {
  onNewSandbox?: (() => void) | undefined
  sandboxReason?: string | undefined
  onOpenMachines?: (() => void) | undefined
}

export function HomeSandboxes({ onNewSandbox, sandboxReason, onOpenMachines }: HomeSandboxesProps): ReactNode {
  const mc = useMachinesContext()
  const { t, go, reload } = mc
  const read = mc.useMachines((s) => s)
  const fleet = read.data?.available ? read.data : null
  const creations = mc.useCreations ? mc.useCreations((all) => all) : EMPTY_CREATIONS

  const [selectedMachine, setSelectedMachine] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<Set<string>>(() => new Set())

  const summary = useMemo(
    () => homeTabsSummary(fleet, creations, t),
    [fleet, creations, t],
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
          project: null,
        projects: c.input.project ? [c.input.project] : [],
          state: 'busy',
          op: { id: c.id, name: 'sandbox.create', phase: c.phase, started: c.startedAt, uncertain: false },
          workspaces: null,
          branches: null,
        },
        machine: m ?? { name: c.input.machine, platform: '', state: 'unknown' },
        machineTitle: m ? m.name : c.input.machine,
        machineOs: m ? glyphOs(m, fleet) : undefined,
        createdAt: c.startedAt,
        lastActiveAt: c.updatedAt,
        synthetic: true,
      }
    })
    const recordRows = summary.keptRecords.map((sb): SandboxListRow => {
      const m = sb.machine ? machineByName.get(sb.machine) : undefined
      return {
        sandbox: sb,
        lastActiveAt: creations[sb.name]?.updatedAt,
        createdAt: creations[sb.name]?.startedAt,
        machine: m ?? null,
        machineTitle: m ? m.name : sb.machine ?? undefined,
        machineOs: m ? glyphOs(m, fleet) : undefined,
      }
    })
    return [...createRows, ...recordRows]
  }, [fleet, summary.activeCreating, summary.keptRecords, machineByName, creations])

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
        peekId="home/sandboxes"
        hideChanges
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
        peekId="home/sandboxes"
        hideChanges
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
        peekId="home/sandboxes"
        hideChanges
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
        {t('partUnreadWord', { part: t('sandboxes'), time: clockTime(fleet!.readErrors.sandboxes.at) })}
      </p>
    </Notice>
  ) : null

  if (allRows.length === 0 && !summary.machines.some(canMachineRunSandbox)) {
    return (
      <MachineEmpty
        icon={<SandboxGlyph size={22} />}
        title={t('noMachineTitle')}
        action={onOpenMachines ? (
          <Button variant="outline" size="sm" onClick={onOpenMachines}>{t('panel')}</Button>
        ) : undefined}
      />
    )
  }

  if (allRows.length === 0) {
    return (
      <SandboxList
        peekId="home/sandboxes"
        hideChanges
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

  // the strip picks a machine: shown once Sandboxes span more than one machine (or one is picked)
  const spread = new Set(allRows.map((r) => r.sandbox.machine).filter(Boolean)).size > 1
  const strip = !spread && selectedMachine === null ? null : (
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
      <SandboxList
        peekId="home/sandboxes"
        hideChanges
        rows={filteredRows}
        beforeToolbar={<>{strip}{staleNotice}{failedBanner}</>}
        hasExternalFilter={selectedMachine !== null}
        onClearExternalFilter={() => setSelectedMachine(null)}
        onOpen={handleOpen}
        onOpenMachine={(machine) => go({ kind: 'machine', name: machine, tab: 'overview' })}
        onOpenProject={(ref) => mc.openStorageTab(`project:${ref}`)}
        onDelete={(name) => setDeleteTarget(name)}
        deleting={deleting}
      />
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
