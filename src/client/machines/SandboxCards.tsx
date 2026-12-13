/**
 * The machine page's Sandboxes tab: wraps the shared `SandboxList`
 * table (without the Machine column), maps in-flight background creations
 * (each row with its bar and Stop) and the host's removes, and confirms every
 * deletion via `DeleteSandboxDialog` (never unconfirmed).
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Button, IconPlusOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import { useMachinesContext } from './context.tsx'
import { DeleteSandboxDialog } from './DeleteSandbox.tsx'
import { CreatingRow } from './Inventory.tsx'
import { besideCreating, creatingOn } from './images.ts'
import { creationKept, machineState, sandboxesOn, type AvailableView, type MachineInfo } from './model.ts'
import { useSandboxRemoves } from './sandbox-removes.ts'
import { sandboxesEmptyKey } from './notices.ts'
import { SandboxList, type SandboxListRow, type SandboxListTab } from './SandboxList.tsx'
import css from './machines.module.css'

export interface SandboxesTabProps {
  m: MachineInfo
  view: AvailableView
  canCreate: boolean
  onCreate: () => void
}

export function SandboxesTab({ m, view, canCreate, onCreate }: SandboxesTabProps): ReactNode {
  const { t, go, useCreations, api } = useMachinesContext()
  const removals = useSandboxRemoves(api)
  const mTitle = m.name
  const creations = useCreations((all) => all)
  const records = useMemo(() => sandboxesOn(view, m), [view, m])
  const creating = useMemo(() => creatingOn(creations, m.name, records), [creations, m.name, records])
  const activeCreating = useMemo(() => creating.filter((c) => !creationKept(c)), [creating])
  const failedCreating = useMemo(() => creating.filter(creationKept), [creating])
  const keptRecords = useMemo(() => besideCreating(records, creating), [records, creating])

  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<Set<string>>(() => new Set())
  const deleteRecord = useMemo(() => (deleteTarget ? keptRecords.find((r) => r.name === deleteTarget) : undefined), [deleteTarget, keptRecords])

  useEffect(() => {
    setDeleting((prev) => {
      if (prev.size === 0) return prev
      const present = new Set(records.map((r) => r.name))
      let changed = false
      const next = new Set<string>()
      for (const name of prev) {
        if (present.has(name)) next.add(name)
        else changed = true
      }
      return changed ? next : prev
    })
  }, [records])

  const rows = useMemo<SandboxListRow[]>(() => [
    ...activeCreating.map((c): SandboxListRow => ({
      sandbox: {
        name: c.input.name,
        machine: m.name,
        project: null,
        projects: c.input.project ? [c.input.project] : [],
        state: 'busy',
        op: { id: c.id, name: 'sandbox.create', phase: c.phase, started: c.startedAt, uncertain: false },
        workspaces: null,
        branches: c.input.mount ? [c.input.mount] : null,
      },
      machine: m,
      machineTitle: mTitle,
      createdAt: c.startedAt,
      synthetic: true,
      creation: c,
    })),
    ...keptRecords.map((b): SandboxListRow => ({
      sandbox: b,
      machine: m,
      machineTitle: mTitle,
    })),
  ], [activeCreating, keptRecords, m, mTitle])

  const running = machineState(m, view.live[m.name]).key === 'running'
  const emptyKey = sandboxesEmptyKey(m, view, running)
  const emptyTitle = emptyKey === 'noSandboxesHere'
    ? t('sbListEmptyTitle')
    : t(emptyKey, { name: m.name })

  const handleOpen = (name: string, tab: SandboxListTab) => {
    go({ kind: 'sandbox', machine: m.name, name, tab: tab === 'workspace' ? 'terminals' : tab })
  }

  return (
    <>
      <SandboxList
        rows={rows}
        hideMachine
        emptyTitle={emptyTitle}
        emptyAction={(
          <Button
            variant="primary"
            size="sm"
            icon={<IconPlusOutlineRegular size={13} />}
            disabled={!canCreate}
            title={canCreate ? undefined : t('sandboxAfterPower')}
            onClick={onCreate}
          >
            {t('actNewHere')}
          </Button>
        )}
        beforeToolbar={failedCreating.length > 0 ? (
          <ul className={css.lines} aria-label={t('creatingSandboxes')}>
            {failedCreating.map((c) => <CreatingRow key={c.id} c={c} showProject />)}
          </ul>
        ) : undefined}
        onOpen={handleOpen}
        onOpenMachine={() => go({ kind: 'machine', name: m.name, tab: 'overview' })}
        onDelete={(name) => setDeleteTarget(name)}
        deleting={deleting}
        removals={removals}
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
