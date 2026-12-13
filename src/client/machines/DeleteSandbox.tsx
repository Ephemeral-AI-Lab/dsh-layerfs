/**
 * Unified Sandbox deletion confirmation dialog:
 * lists uncommitted Workspace changes and running commands that will be lost,
 * committed Branches and disk space that remain unaffected, requires typing the
 * Sandbox name only when uncommitted changes exist or cannot be read, and offers
 * the `force` checkbox when commands are running (or refused InUse/Busy).
 * Delete runs as the host's remove job (sandbox-removes.ts): while it runs the
 * dialog shows its bar and Stop; a stopped delete leaves the Sandbox as it was.
 */
import { useState, type ReactNode } from 'react'
import { ConfirmDialog } from '../ui/index.tsx'
import { useQuery } from '../ui/use-query.ts'
import { useMachinesContext } from './context.tsx'
import {
  sandboxSpaceCell, sandboxState,
  type MachineInfo, type MachineSandbox, type SandboxActivity, type SandboxInfo, type Words,
} from './model.ts'
import { useClose, useMachineSandboxSpace, useSandboxActivity } from './Sandboxes.tsx'
import { RemovalProgress } from './SandboxJobs.tsx'
import { sandboxRemoveOf, stopSandboxRemove, useSandboxRemoves } from './sandbox-removes.ts'
import { spaceSize } from './space.ts'
import css from './machines.module.css'

export interface DeleteSandboxPlanInput {
  sandbox?: Pick<MachineSandbox, 'name' | 'state' | 'workspaces' | 'branches' | 'live' | 'liveReason' | 'op'> | null | undefined
  machine?: Pick<MachineInfo, 'name' | 'state'> | null | undefined
  space?: { bytes: number | null, overlays: number | null, stale?: { at: number | null, code: string, message: string } | false | undefined } | null | undefined
  activity?: SandboxActivity | null | undefined
  info?: SandboxInfo | null | undefined
  activityLoading?: boolean | undefined
  forceAllowed?: boolean | undefined
  branchSep?: string | undefined
  unknownCmd?: string | undefined
}

export interface DeleteSandboxPlan {
  lose: { words: Words, none?: boolean }[]
  keep: Words[]
  free: Words | null
  requireName: boolean
  hasRunning: boolean
  /** Mounted Workspaces that are all clean, nothing running: Delete unmounts them in the same press. */
  unmountClean: boolean
}

function runningFlag(error: unknown): boolean {
  const r = error as { code?: string, detail?: { running?: unknown[] } } | null
  return r?.code === 'InUse' || (r?.code === 'Busy' && !!r.detail?.running?.length)
}

/** Pure consequence calculation for deleting a Sandbox (tested in delete-sandbox.test.mjs). */
export function deleteSandboxPlan({
  sandbox, machine, space, activity, info, activityLoading, forceAllowed,
  branchSep = ', ', unknownCmd = 'a command',
}: DeleteSandboxPlanInput): DeleteSandboxPlan {
  const sbState = sandbox
    ? sandboxState(sandbox, machine)
    : info?.state
      ? sandboxState({ state: info.state, op: info.op ?? null, reason: info.reason, blockedBy: info.blockedBy, daemon: info.daemon }, machine)
      : 'unknown'

  const infoWorkspaces = Array.isArray(info?.workspaces) ? info.workspaces : null
  const wsCount = infoWorkspaces ? infoWorkspaces.length : activity?.workspaces ? activity.workspaces.length : sandbox?.workspaces ?? null
  const zeroWorkspaces = wsCount === 0

  const runningCmds: string[] = []
  if (activity?.workspaces) {
    for (const w of activity.workspaces) {
      for (const r of w.running ?? []) runningCmds.push(r.program || unknownCmd)
    }
  } else if (infoWorkspaces) {
    for (const w of infoWorkspaces) {
      for (const r of w.running ?? []) runningCmds.push(r.program || unknownCmd)
    }
  }

  const lose: { words: Words, none?: boolean }[] = []
  let hasChanges = false
  let changesUnreadable = false

  if (!zeroWorkspaces) {
    if (activity?.workspaces && !activity.error) {
      for (const w of activity.workspaces) {
        const branch = w.branch || w.name || w.ws || '—'
        if (w.changes === null) {
          changesUnreadable = true
          lose.push({ words: { key: 'delLoseChangesBranchUnknown', values: { branch } } })
        } else if (w.changes.files > 0) {
          hasChanges = true
          // the count only: LayerFS's overlay size is the overlay file's folder entry, the same for every
          // Workspace whatever it changed (2026-12-11), so no size is said
          const n = w.changes.files
          lose.push({ words: { key: n === 1 ? 'delLoseChangesOne' : 'delLoseChanges', values: { branch, n: String(n) } } })
        }
      }
    } else {
      changesUnreadable = true
      lose.push({ words: { key: activityLoading && sbState === 'running' ? 'delReadingChanges' : 'delLoseChangesUnknown' } })
    }
  }

  for (const cmd of runningCmds) {
    lose.push({ words: { key: 'delLoseRunning', values: { cmd } } })
  }

  if (lose.length === 0) {
    lose.push({ words: { key: 'delLoseNothing' }, none: true })
  }

  const branches = [...new Set(
    (activity?.workspaces?.length
      ? activity.workspaces.map((w) => w.branch)
      : infoWorkspaces?.length
        ? infoWorkspaces.map((w) => w.branch)
        : sandbox?.branches ?? []
    ).filter((b): b is string => typeof b === 'string' && b.length > 0),
  )]

  const keep: Words[] = []
  if (branches.length === 1) {
    keep.push({ key: 'delKeepCommitted', values: { branch: branches[0]! } })
  } else if (branches.length > 1) {
    keep.push({ key: 'delKeepCommittedMany', values: { branch: branches.join(branchSep) } })
  } else {
    keep.push({ key: 'delKeepCommittedAny' })
  }
  const free: Words | null = space?.bytes != null && !space.stale
    ? { key: 'delKeepFree', values: { size: spaceSize(space.bytes) } }
    : null

  return {
    lose,
    keep,
    free,
    requireName: hasChanges || changesUnreadable,
    hasRunning: runningCmds.length > 0 || !!forceAllowed,
    // every mounted Workspace read clean and nothing runs: unmounting them loses nothing, so the one
    // Delete unmounts them (LayerFS refuses a plain remove while any is mounted: InUse, then a
    // second press with the checkbox; verification pass 2026-12-11)
    unmountClean: !!wsCount && wsCount > 0 && !hasChanges && !changesUnreadable && runningCmds.length === 0,
  }
}

export interface DeleteSandboxDialogProps {
  name: string
  sandbox?: MachineSandbox | undefined
  info?: SandboxInfo | null | undefined
  space?: { bytes: number | null, overlays: number | null, stale?: { at: number | null, code: string, message: string } | false | undefined } | undefined
  activity?: SandboxActivity | undefined
  closing?: ReturnType<typeof useClose> | undefined
  onClose: () => void
  onDeleted?: () => void
}

export function DeleteSandboxDialog({
  name, sandbox: givenSandbox, info, space: givenSpace, activity: givenActivity, closing: givenClosing, onClose, onDeleted,
}: DeleteSandboxDialogProps): ReactNode {
  const { t, tw, refusal, useMachines, readSandbox, api } = useMachinesContext()
  const removal = sandboxRemoveOf(useSandboxRemoves(api), name)
  const listed = useMachines((s) => (s.data?.available ? s.data.sandboxes.find((b) => b.name === name) : undefined))
  const sb = givenSandbox ?? listed
  const machine = useMachines((s) => (s.data?.available && sb?.machine ? s.data.machines.find((m) => m.name === sb.machine) ?? null : null))

  const spaceQuery = useMachineSandboxSpace(givenSpace ? null : machine)
  const resolvedSpace = givenSpace ?? (sb ? sandboxSpaceCell(spaceQuery.data ?? undefined, name, machine?.state) : null)

  const sbState = sb ? sandboxState(sb, machine) : info?.state ? sandboxState({ state: info.state, op: info.op ?? null, reason: info.reason, blockedBy: info.blockedBy, daemon: info.daemon }, machine) : 'unknown'
  const shouldReadLive = sb?.workspaces !== 0 && sbState === 'running' && (!machine || machine.state === 'ready')
  const shouldReadActivity = givenActivity === undefined && shouldReadLive
  const shouldReadInfo = info === undefined && shouldReadLive
  const activityQuery = useSandboxActivity(shouldReadActivity ? [name] : [])
  const infoQuery = useQuery<SandboxInfo | null>(
    async () => {
      if (!shouldReadInfo) return null
      const got = await readSandbox(name)
      return got && Array.isArray(got.workspaces) ? got : null
    },
    [readSandbox, name, shouldReadInfo],
    { cache: shouldReadInfo ? `sandbox:${name}` : undefined },
  )
  const resolvedActivity = givenActivity ?? (shouldReadActivity ? activityQuery.data?.[name] : undefined)
  const resolvedInfo = info !== undefined ? info : (shouldReadInfo ? (infoQuery.data ?? null) : null)
  const activityLoading = shouldReadActivity && activityQuery.loading && resolvedActivity === undefined

  const ownClosing = useClose(name)
  const closing = givenClosing ?? ownClosing
  const [dialogError, setDialogError] = useState<unknown>(null)

  const plan = deleteSandboxPlan({
    sandbox: sb,
    machine,
    space: resolvedSpace,
    activity: resolvedActivity,
    info: resolvedInfo,
    activityLoading,
    forceAllowed: runningFlag(dialogError),
    branchSep: t('tipJoinNames'),
    unknownCmd: t('alsoProgramUnknown'),
  })

  return (
    <ConfirmDialog
      // the delete is a host job: Close never waits for it; it goes on in the Sandbox's row and the nav chip
      closable
      onClose={onClose}
      title={t('delTitle', { name })}
      action={t('delAction')}
      name={plan.requireName ? name : undefined}
      force={plan.hasRunning ? { label: t('delForce'), action: t('delAction') } : undefined}
      labels={{ cancel: t('cancel'), close: t('close'), typeToConfirm: t('typeName', { name }), refusal }}
      run={async (force) => {
        setDialogError(null)
        try {
          const ok = await closing.close(force || plan.unmountClean, { rethrow: true })
          if (ok) onDeleted?.()
        } catch (e) {
          const err = e as { code?: string } | null
          // an Unknown outcome is not a refusal to show here: the delete may have run, so the dialog closes and
          // the menu offers Read (a second press in the dialog would only have read, and closed as if deleted)
          if (err?.code === 'Unknown') return
          // stopped: the Sandbox stays as it was
          if (err?.code === 'Stopped') return
          setDialogError(e)
          throw e
        }
      }}
    >
      {removal && <RemovalProgress r={removal} t={t} onStop={(id) => stopSandboxRemove(api, id)} />}
      <div className={css.consequences}>
        {/* nothing lost: the plain statement alone, not a red "Will be lost" list (2026-12-11) */}
        {plan.lose.every((item) => item.none) ? (
          plan.lose.map((item, i) => <p key={i} data-del-nothing>{tw(item.words)}</p>)
        ) : (
          <>
            <h3>{t('delLose')}</h3>
            <ul data-tone="danger">
              {plan.lose.map((item, i) => <li key={i}>{tw(item.words)}</li>)}
            </ul>
          </>
        )}
        <h3>{t('delKeep')}</h3>
        <ul data-tone="success">
          {plan.keep.map((words, i) => (
            <li key={i}>{tw(words)}</li>
          ))}
        </ul>
        {plan.free && <p className={css.muted} data-del-free>{tw(plan.free)}</p>}
      </div>
    </ConfirmDialog>
  )
}
