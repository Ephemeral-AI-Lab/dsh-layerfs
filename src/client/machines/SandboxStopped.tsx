/**
 * RD8 (SB layout): unexpected-stop panel at the top of a Sandbox's Overview tab.
 * Explains in plain words what happened, what committed work is safe vs what
 * uncommitted changes remain on disk, and offers the three concrete next steps
 * (View files left behind, Continue in a new Sandbox, Delete) plus a log link.
 *
 * Every sentence reads real host data (metrics `endedAt`, `sandbox.list`
 * `branches`, `machine.stats --with space` total/overlay bytes); unreadable
 * fields are omitted or fall back to uncounted wording rather than `—`.
 */
import { useState, type ReactNode } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
import { DangerButton, LinkButton } from '../ui/index.tsx'
import type { Query } from '../ui/use-query.ts'
import { StatusDot } from '../ui/StatusDot.tsx'
import { useMachinesContext } from './context.tsx'
import { DeleteSandboxDialog } from './DeleteSandbox.tsx'
import { agoWords } from './images.ts'
import { overlayCount, type MachineSandbox, type SandboxInfo } from './model.ts'
import { NewSandboxDialog } from './Sandboxes.tsx'
import { spaceSize, type SpaceView } from './space.ts'
import css from './machines.module.css'

export interface SandboxStoppedProps {
  name: string
  machine: string
  machineTitle: string
  sandbox?: MachineSandbox | undefined
  info: SandboxInfo | null
  spaceOffered: boolean
  spaceRead: Query<SpaceView | null>
  endedAt?: number | null | undefined
  branches?: readonly string[] | null | undefined
  hasLog: boolean
  onViewFiles: () => void
  onOpenLog?: (() => void) | undefined
  onDeleted?: (() => void) | undefined
}

function uniqueBranches(
  listedBranches: readonly string[] | null | undefined,
  info: SandboxInfo | null,
): string[] {
  const raw = listedBranches ?? info?.workspaces.map((w) => w.branch).filter((b): b is string => !!b) ?? []
  const seen = new Set<string>()
  const out: string[] = []
  for (const b of raw) {
    if (!b || seen.has(b)) continue
    seen.add(b)
    out.push(b)
  }
  return out
}

export function SandboxStopped({
  name, machine, machineTitle, sandbox, info, spaceOffered, spaceRead, endedAt, branches, hasLog, onViewFiles, onOpenLog, onDeleted,
}: SandboxStoppedProps): ReactNode {
  const { t, tw, useMachines } = useMachinesContext()
  const [creating, setCreating] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const parentMachine = useMachines((s) => (s.data?.available ? s.data.machines.find((m) => m.name === machine) ?? null : null))
  const takenNames = useMachines((s) => (s.data?.available ? s.data.sandboxes.map((b) => b.name) : []))

  const ago = endedAt != null && Number.isFinite(endedAt)
    ? agoWords(new Date(endedAt).toISOString(), Date.now())
    : null
  const what = ago
    ? t('spWhat', { machine: machineTitle, ago: tw(ago) })
    : t('spWhatNoTime', { machine: machineTitle })

  const branchList = uniqueBranches(branches ?? sandbox?.branches, info)
  const branchText = branchList.join(t('tipJoinNames'))
  const committedText = branchList.length === 0
    ? t('spCommittedNone')
    : branchList.length === 1
      ? t('spCommitted', { branch: branchList[0]! })
      : t('spCommittedMany', { branch: branchText })

  const stale = spaceRead.data?.stale ?? false
  const spaceRow = spaceOffered && !stale
    ? spaceRead.data?.space?.sandboxes.find((r) => r.name === name)
    : undefined
  const overlayBytes = spaceRow?.overlays != null && spaceRow.overlays > 0
    ? spaceRow.overlays
    : null

  const wsDirtyFiles = info?.workspaces.reduce((sum, w) => sum + (w.dirty ? overlayCount(w.dirty) : 0), 0) ?? 0
  const uncommittedFiles = wsDirtyFiles > 0 ? wsDirtyFiles : null

  let uncommittedText: string | null = null
  if (uncommittedFiles != null && overlayBytes != null) {
    uncommittedText = t(uncommittedFiles === 1 ? 'spUncommittedOne' : 'spUncommitted', {
      n: String(uncommittedFiles),
      size: spaceSize(overlayBytes),
    })
  } else if (uncommittedFiles != null) {
    uncommittedText = t(uncommittedFiles === 1 ? 'spUncommittedNoSizeOne' : 'spUncommittedNoSize', {
      n: String(uncommittedFiles),
    })
  } else if (overlayBytes != null) {
    uncommittedText = t('spUncommittedSize', { size: spaceSize(overlayBytes) })
  }

  const step2Text = branchList.length === 0
    ? t('spStep2NoBranch')
    : branchList.length === 1
      ? t('spStep2', { branch: branchList[0]! })
      : t('spStep2Many', { branch: branchText })

  const totalBytes = spaceRow?.bytes != null && spaceRow.bytes > 0 ? spaceRow.bytes : null
  const step3Text = totalBytes != null
    ? t('spStep3', { name, size: spaceSize(totalBytes) })
    : t('spStep3NoSize', { name })

  return (
    <section className={css.spPanel} data-sandbox-stopped={name}>
      <h2 className={css.spTitle}>
        <StatusDot state="error" size={10} />
        <span>{t('spTitle', { name })}</span>
      </h2>
      <p className={css.spWhat}>{what}</p>

      <div className={css.spCols}>
        <div>
          <h3>{t('spSafe')}</h3>
          <ul className={css.spChecks}>
            <li data-tone="success">{committedText}</li>
            {uncommittedText && <li data-tone="warning">{uncommittedText}</li>}
          </ul>
        </div>

        <div>
          <h3>{t('spNext')}</h3>
          <ol className={css.spSteps}>
            <li>
              <span>{t('spStep1')}</span>
              <Button variant="primary" size="sm" onClick={onViewFiles}>{t('actViewLeft')}</Button>
            </li>
            <li>
              <span>{step2Text}</span>
              <Button variant="outline" size="sm" disabled={!parentMachine} onClick={() => setCreating(true)}>{t('actContinue')}</Button>
            </li>
            <li>
              <span>{step3Text}</span>
              <DangerButton appearance="outline" size="sm" onClick={() => setDeleting(true)}>{t('actDelete')}</DangerButton>
            </li>
          </ol>
        </div>
      </div>

      <p className={css.spFoot}>
        <span>{t('spNoRestart')}</span>
        {hasLog && onOpenLog ? <LinkButton onClick={onOpenLog}>{t('actWhy')}</LinkButton> : null}
      </p>

      {creating && parentMachine && (
        <NewSandboxDialog
          machine={parentMachine}
          taken={takenNames}
          image={info?.image ?? sandbox?.image ?? undefined}
          onClose={() => setCreating(false)}
        />
      )}

      {deleting && (
        <DeleteSandboxDialog
          name={name}
          sandbox={sandbox}
          info={info}
          space={spaceRow ? { bytes: spaceRow.bytes, overlays: spaceRow.overlays, stale } : undefined}
          onClose={() => setDeleting(false)}
          onDeleted={onDeleted}
        />
      )}
    </section>
  )
}
