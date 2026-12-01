/**
 * Shared Sandbox list table (`SandboxList`), used by both the Machine page's
 * Sandboxes tab and the Home Sandboxes tab.
 *
 * Owns only transient search, state-filter, and sort state (never persisted to
 * localStorage). Visible running rows trigger `/api/sandbox-activity`
 * (capped at 50 names) and machines trigger `/api/machines/:id/sandbox-space`
 * via `useQuery` with cache so tab switches draw immediately without blanking.
 */
import clsx from 'clsx'
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import {
  Button, IconChevronRightOutlineRegular, IconCopyOutlineRegular,
  IconFolderCloseRegular, IconSearchOutlineRegular, IconTrashOutlineRegular,
  Input, MenuItemButton, SegmentedControl,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { MenuSelect, MoreMenu, StatusDot, copyText, touchField, touchSegments } from '../ui/index.tsx'
import { clockTime } from '../ui/locale-sync.ts'
import { cachedAnswer } from '../ui/use-query.ts'
import { useMachinesMaybe, type Translate } from './context.tsx'
import { MachineGlyph, SandboxGlyph } from './icons.tsx'
import { agoWords } from './images.ts'
import { locales } from './locale.ts'
import { unitsOf, upTime } from './metrics.ts'
import {
  builtinSandbox, sandboxActivitySummary, sandboxPlace, sandboxProjects, sandboxSpaceCell, sandboxState, sandboxStores,
  type MachineInfo, type MachineSandbox, type MachineSandboxSpaceView,
  type SandboxActivity, type SandboxState as SandboxUiState,
} from './model.ts'
import { DeleteSandboxDialog } from './DeleteSandbox.tsx'
import { SANDBOX_TILE, SandboxPeek } from './SandboxPeek.tsx'
import { SandboxState } from './SandboxState.tsx'
import { useMachineSandboxSpace, useSandboxActivity } from './Sandboxes.tsx'
import { spaceSize } from './space.ts'
import { MachineEmpty, SkeletonBlock, renderMachineError, renderMachineSkeleton } from './states.tsx'
import css from './sandbox-list.module.css'
import { resolvePeek, usePeekMemory } from '../ui/peek-memory.ts'
import { useUserFlip } from '../ui/user-flip.ts'
import { useColumnFlip } from '../ui/peek-motion.ts'
import { TerminalGlyph } from '../ui/TerminalGlyph.tsx'

/** Host `/api/sandbox-activity` rejects > 50 names (`ACTIVITY_LIMIT = 50`). */
const ACTIVITY_BATCH_LIMIT = 50
const ACTIVITY_CACHE_LIMIT = 256
const activityCache = new Map<string, SandboxActivity>()

const activityCacheKey = (sb: Pick<MachineSandbox, 'name' | 'machine'>): string => `${sb.machine ?? ''}\0${sb.name}`

function rememberActivity(row: Pick<MachineSandbox, 'name' | 'machine'>, activity: SandboxActivity): void {
  const key = activityCacheKey(row)
  activityCache.delete(key)
  if (activityCache.size >= ACTIVITY_CACHE_LIMIT) activityCache.delete(activityCache.keys().next().value!)
  activityCache.set(key, activity)
}

export type SandboxListTab = 'overview' | 'workspace' | 'files' | 'log'
export type SandboxListFilter = 'all' | 'running' | 'attention'
export type SandboxListSort = 'recent' | 'name' | 'space'

export interface SandboxListRow {
  sandbox: MachineSandbox
  machine?: Pick<MachineInfo, 'name' | 'platform' | 'state'> | null | undefined
  machineTitle?: string | undefined
  machineOs?: 'mac' | 'linux' | 'pc' | undefined
  /** Pre-supplied or cached space view for this row's machine (tests / SSR). */
  spaceView?: MachineSandboxSpaceView | undefined
  /** Pre-supplied or cached activity for this Sandbox (tests / SSR). */
  activity?: SandboxActivity | undefined
  /** Optional timestamps (epoch ms) when LayerFS reports them. */
  lastActiveAt?: number | null | undefined
  createdAt?: number | null | undefined
  endedAt?: number | null | undefined
  /** True when the row represents a synthetic in-flight create not yet in `sandbox.list`. */
  synthetic?: boolean | undefined
}

export interface ResolvedSandboxRow {
  row: SandboxListRow
  uiState: SandboxUiState | (string & {})
  needsAttention: boolean
  branches: string[] | null
  activity: SandboxActivity | undefined
  activitySummary: ReturnType<typeof sandboxActivitySummary>
  spaceCell: ReturnType<typeof sandboxSpaceCell>
  runningBusy: boolean
}

export interface SandboxListProps {
  rows: readonly SandboxListRow[]
  /** Keep the Peek open across tabs and visits (ui/peek-memory.ts), as Home does. */
  peekId?: string | undefined
  hideMachine?: boolean | undefined
  /** Leave out what is uncommitted (Home): the Changes column and the running row's count. */
  hideChanges?: boolean | undefined
  loading?: boolean | undefined
  error?: unknown
  onRetry?: (() => void) | undefined
  emptyAction?: ReactNode
  emptyTitle?: string | undefined
  emptyBody?: string | undefined
  beforeToolbar?: ReactNode
  hasExternalFilter?: boolean | undefined
  onClearExternalFilter?: (() => void) | undefined
  onOpen: (name: string, tab: SandboxListTab) => void
  onOpenMachine?: ((machine: string) => void) | undefined
  /** Show a project (`<store>/<project>`) on Storage (the Peek's Projects). */
  onOpenProject?: ((ref: string) => void) | undefined
  onDelete: (name: string) => void
  deleting?: ReadonlySet<string> | undefined
  t?: Translate | undefined
  now?: number | undefined
  disableReads?: boolean | undefined
}

const fallbackT: Translate = (key, params) => {
  let out: string = locales.en[key]
  if (params) for (const [k, v] of Object.entries(params)) out = out.split(`{${k}}`).join(v)
  return out
}

export const isAttentionState = (state: string): boolean => state === 'stopped' || state === 'machineDown'

const DELETE_OP = { id: 'local-delete', name: 'sandbox.remove', phase: 'remove', started: 0, uncertain: false } as const

/** Merge `sandbox.branches` with branches discovered from `/api/sandbox-activity` (for docker/lima). */
export function resolveRowBranches(
  sb: MachineSandbox,
  uiState: string,
  activity: SandboxActivity | undefined,
): string[] | null {
  if (Array.isArray(sb.branches)) return sb.branches
  if (uiState === 'running' && activity && Array.isArray(activity.workspaces)) {
    const found = activity.workspaces
      .map((w) => w.branch?.trim())
      .filter((b): b is string => !!b)
    return [...new Set(found)].sort()
  }
  return null
}

/** Resolve UI state, activity summary, space cell, and branch names for one row. */
export function resolveRow(
  row: SandboxListRow,
  spaceByMachine: Readonly<Record<string, MachineSandboxSpaceView | null | undefined>>,
  activityBySandbox: Readonly<Record<string, SandboxActivity | undefined>>,
  deleting?: ReadonlySet<string>,
): ResolvedSandboxRow {
  const sb = deleting?.has(row.sandbox.name)
    ? { ...row.sandbox, state: 'busy', op: DELETE_OP }
    : row.sandbox
  const uiState = sandboxState(sb, row.machine?.state ?? null)
  const activity = row.activity ?? activityBySandbox[sb.name]
  const spaceView = row.spaceView ?? (sb.machine ? spaceByMachine[sb.machine] ?? undefined : undefined)
  const activitySummary = sandboxActivitySummary(sb, activity, row.machine?.state ?? null)
  const spaceCell = sandboxSpaceCell(spaceView, sb.name, row.machine?.state ?? null)
  const branches = resolveRowBranches(sb, uiState, activity)
  const runningBusy = uiState === 'running' && !!activitySummary.running?.length
  return {
    row,
    uiState,
    needsAttention: isAttentionState(uiState),
    branches,
    activity,
    activitySummary,
    spaceCell,
    runningBusy,
  }
}

/** Filter, sort, and optionally group (`sort === 'recent'` with no active filters) resolved rows. */
export function arrangeRows(
  resolved: readonly ResolvedSandboxRow[],
  opts: { query: string, filter: SandboxListFilter, sort: SandboxListSort, externalFilter?: boolean | undefined },
): {
  shown: ResolvedSandboxRow[]
  groups: { key: 'creating' | 'attention' | 'rest' | 'all', rows: ResolvedSandboxRow[] }[]
  counts: Record<SandboxListFilter, number>
} {
  const counts: Record<SandboxListFilter, number> = {
    all: resolved.length,
    running: resolved.filter((r) => r.uiState === 'running').length,
    attention: resolved.filter((r) => r.needsAttention).length,
  }
  const q = opts.query.trim().toLowerCase()
  const filtered = resolved
    .filter((r) => {
      if (!q) return true
      const sb = r.row.sandbox
      const fields = [
        sb.name,
        ...sandboxProjects(sb),
        ...sandboxStores(sb),
        sb.machine ?? '',
        r.row.machineTitle ?? '',
        ...(r.branches ?? []),
      ]
      return fields.some((f) => f.toLowerCase().includes(q))
    })
    .filter((r) => {
      if (opts.filter === 'all') return true
      if (opts.filter === 'running') return r.uiState === 'running'
      return r.needsAttention
    })

  const sorted = [...filtered].sort((a, b) => compareRows(a, b, opts.sort))
  const grouped = opts.filter === 'all' && !q && !opts.externalFilter && opts.sort === 'recent'
  if (!grouped) {
    return { shown: sorted, groups: [{ key: 'all', rows: sorted }], counts }
  }
  const creating = sorted.filter((r) => r.uiState === 'creating')
  const attention = sorted.filter((r) => r.needsAttention)
  const rest = sorted.filter((r) => !r.needsAttention && r.uiState !== 'creating')
  const groups: { key: 'creating' | 'attention' | 'rest' | 'all', rows: ResolvedSandboxRow[] }[] = []
  if (creating.length) groups.push({ key: 'creating', rows: creating })
  if (attention.length) groups.push({ key: 'attention', rows: attention })
  if (rest.length) groups.push({ key: 'rest', rows: rest })
  return { shown: sorted, groups, counts }
}

function compareRows(a: ResolvedSandboxRow, b: ResolvedSandboxRow, sort: SandboxListSort): number {
  if (sort === 'name') {
    return a.row.sandbox.name.localeCompare(b.row.sandbox.name, undefined, { numeric: true })
  }
  if (sort === 'space') {
    const x = a.spaceCell.bytes
    const y = b.spaceCell.bytes
    if (x == null && y == null) return a.row.sandbox.name.localeCompare(b.row.sandbox.name, undefined, { numeric: true })
    if (x == null) return 1
    if (y == null) return -1
    return y - x || a.row.sandbox.name.localeCompare(b.row.sandbox.name, undefined, { numeric: true })
  }
  // 'recent': in-flight creates sit at the very top; else use lastActiveAt when both carry it,
  // else order by attention priority: stopped unexpectedly -> machine stopped -> running command -> created time.
  const aCreating = a.uiState === 'creating'
  const bCreating = b.uiState === 'creating'
  if (aCreating !== bCreating) return aCreating ? -1 : 1
  const aRecent = a.row.lastActiveAt
  const bRecent = b.row.lastActiveAt
  if (aRecent != null && bRecent != null && aRecent !== bRecent) return bRecent - aRecent
  const rankOf = (r: ResolvedSandboxRow) => (
    r.uiState === 'creating' ? 0
      : r.uiState === 'stopped' ? 1
        : r.uiState === 'machineDown' ? 2
          : r.runningBusy ? 3
            : 4
  )
  const diff = rankOf(a) - rankOf(b)
  if (diff !== 0) return diff
  const aCreated = a.row.createdAt
  const bCreated = b.row.createdAt
  if (aCreated != null && bCreated != null && aCreated !== bCreated) return bCreated - aCreated
  return a.row.sandbox.name.localeCompare(b.row.sandbox.name, undefined, { numeric: true })
}

function MachineSpaceProbe({ machine, onSpace }: {
  machine: Pick<MachineInfo, 'name' | 'state'>
  onSpace: (name: string, view: MachineSandboxSpaceView | null) => void
}): null {
  const query = useMachineSandboxSpace(machine)
  useEffect(() => {
    if (query.data !== undefined) onSpace(machine.name, query.data)
  }, [machine.name, query.data, onSpace])
  return null
}

function ActivityProbe({ names, onActivity }: {
  names: readonly string[]
  onActivity: (map: Record<string, SandboxActivity>) => void
}): null {
  const query = useSandboxActivity(names)
  useEffect(() => {
    if (query.data) onActivity(query.data)
  }, [query.data, onActivity])
  return null
}

function SandboxListReads({ machines, runningNames, onSpace, onActivity }: {
  machines: readonly Pick<MachineInfo, 'name' | 'state'>[]
  runningNames: readonly string[]
  onSpace: (name: string, view: MachineSandboxSpaceView | null) => void
  onActivity: (map: Record<string, SandboxActivity>) => void
}): ReactNode {
  return (
    <>
      {machines.map((m) => <MachineSpaceProbe key={m.name} machine={m} onSpace={onSpace} />)}
      <ActivityProbe names={runningNames} onActivity={onActivity} />
    </>
  )
}

function formatDoing(
  r: ResolvedSandboxRow,
  t: Translate,
  tw: (w: { key: Parameters<Translate>[0], values?: Record<string, string> }) => string,
  now: number,
): { text: string, busy: boolean, title?: string | undefined } {
  const st = r.uiState
  if (st === 'creating') return { text: t('doingCreating'), busy: true }
  if (st === 'deleting') return { text: t('stDeleting'), busy: true }
  if (st === 'machineDown') return { text: t('doingMachineDown'), busy: false }
  if (st === 'stopped') {
    const ago = r.row.endedAt != null && Number.isFinite(r.row.endedAt)
      ? agoWords(new Date(r.row.endedAt).toISOString(), now)
      : null
    if (ago) return { text: t('doingStopped', { ago: tw(ago) }), busy: false }
    return { text: '—', busy: false }
  }
  if (st === 'running') {
    const summary = r.activitySummary
    if (summary.status === 'loading' && !r.activity) return { text: '—', busy: false }
    if (summary.running && summary.running.length > 0) {
      const cmd = summary.running[0]!
      const name = cmd.program || t('alsoProgramUnknown')
      const elapsed = cmd.started > 0 ? upTime(cmd.started, now, unitsOf(t)) : null
      const text = elapsed && elapsed !== '—'
        ? t('doingBusy', { cmd: name, for: elapsed })
        : t('doingBusyNoTime', { cmd: name })
      return { text, busy: true }
    }
    if (summary.running !== null) return { text: t('stateIdle'), busy: false }
    return { text: '—', busy: false, title: summary.reason ? tw(summary.reason) : undefined }
  }
  return { text: '—', busy: false }
}

function staleInfo(
  stale: { at: number | null, code: string, message: string } | undefined,
  t: Translate,
): { note: string, title: string } | undefined {
  if (!stale) return undefined
  const time = stale.at ? clockTime(stale.at) : '—'
  return {
    note: t('statsAsOf', { time, code: stale.code }),
    title: t('spaceStale', { time, code: stale.code, message: stale.message }),
  }
}

function renderChangesCell(
  r: ResolvedSandboxRow,
  t: Translate,
  tw: (w: { key: Parameters<Translate>[0], values?: Record<string, string> }) => string,
): { node: ReactNode, title?: string | undefined } {
  const st = r.uiState
  if (st === 'creating' || st === 'deleting') return { node: <span className={css.dim}>—</span> }
  if (st === 'machineDown') return { node: <span className={css.dim}>{t('changesUnknown')}</span> }
  const overlayBytes = r.spaceCell.overlays
  const stale = staleInfo(r.spaceCell.stale, t)
  const wrapOverlay = (node: ReactNode): { node: ReactNode, title?: string | undefined } => (
    stale
      ? { node: <><div>{node}</div><div className={css.staleMeta} data-stale={r.spaceCell.stale?.code}>{stale.note}</div></>, title: stale.title }
      : { node }
  )
  if (st === 'stopped') {
    const files = r.activitySummary.files
    if (files != null && files > 0) {
      return {
        node: (
          <span className={css.changes} data-left="">
            {files === 1 ? t('changesLeftOne') : t('changesLeft', { n: String(files) })}
          </span>
        ),
      }
    }
    if (overlayBytes != null && overlayBytes > 0) {
      return wrapOverlay(<span className={css.changes} data-left="">{t('changesLeftSize', { size: spaceSize(overlayBytes) })}</span>)
    }
    if (overlayBytes === 0) return wrapOverlay(<span className={css.dim}>{t('changesNone')}</span>)
    return {
      node: <span className={css.dim}>—</span>,
      title: stale ? stale.title : r.spaceCell.reason ? tw(r.spaceCell.reason) : undefined,
    }
  }
  if (st === 'running') {
    const summary = r.activitySummary
    if (summary.status === 'ready' && summary.files !== null) {
      if (summary.files === 0) return { node: <span className={css.dim}>{t('changesNone')}</span> }
      return {
        node: (
          <span className={css.changes}>
            {summary.files === 1 ? t('changesOne') : t('changesN', { n: String(summary.files) })}
          </span>
        ),
      }
    }
    if (overlayBytes != null && overlayBytes > 0) {
      return wrapOverlay(<span className={css.changes}>{t('changesSize', { size: spaceSize(overlayBytes) })}</span>)
    }
    return {
      node: <span className={css.dim}>—</span>,
      title: stale ? stale.title : summary.reason ? tw(summary.reason) : undefined,
    }
  }
  return { node: <span className={css.dim}>—</span> }
}

function RowActions({ r, t, onOpen, onOpenMachine, onDelete }: {
  r: ResolvedSandboxRow
  t: Translate
  onOpen: (name: string, tab: SandboxListTab) => void
  onOpenMachine?: ((machine: string) => void) | undefined
  onDelete: (name: string) => void
}): ReactNode {
  const st = r.uiState
  const name = r.row.sandbox.name
  const machine = r.row.sandbox.machine
  if (st === 'creating' || st === 'deleting') return <span className={css.actions} />
  const stop = (e: { stopPropagation(): void }) => e.stopPropagation()
  return (
    <span className={css.actions} onClick={stop}>
      {st === 'running' ? (
        <>
          <Button variant="outline" size="sm" icon={<TerminalGlyph />} onClick={() => onOpen(name, 'workspace')}>
            {t('actTerminal')}
          </Button>
          <Button variant="ghost" size="sm" className={css.secondaryAct} icon={<IconFolderCloseRegular size={13} />} onClick={() => onOpen(name, 'files')}>
            {t('actFiles')}
          </Button>
        </>
      ) : st === 'machineDown' && machine && onOpenMachine ? (
        <Button variant="outline" size="sm" onClick={() => onOpenMachine(machine)}>
          {t('actOpenMachine')}
        </Button>
      ) : (
        <Button variant="outline" size="sm" onClick={() => onOpen(name, 'overview')}>
          {t('actDetails')}
        </Button>
      )}
      <MoreMenu label={t('sbListMore')}>
        {(close) => (
          <>
            <MenuItemButton icon={<IconChevronRightOutlineRegular size={14} />} onSelect={() => { close(); onOpen(name, 'overview') }}>
              {t('actDetails')}
            </MenuItemButton>
            {st === 'running' && (
              <MenuItemButton icon={<IconFolderCloseRegular size={14} />} onSelect={() => { close(); onOpen(name, 'files') }}>
                {t('actFiles')}
              </MenuItemButton>
            )}
            <MenuItemButton icon={<IconCopyOutlineRegular size={14} />} onSelect={() => { close(); void copyText(name) }}>
              {t('actCopyName')}
            </MenuItemButton>
            {!builtinSandbox(name) && (
              <MenuItemButton danger separatorBefore icon={<IconTrashOutlineRegular size={14} />} onSelect={() => { close(); onDelete(name) }}>
                {t('actDelete')}
              </MenuItemButton>
            )}
          </>
        )}
      </MoreMenu>
    </span>
  )
}

function ListSkeleton({ t, hideMachine, label }: { t: Translate, hideMachine: boolean, label: string }): ReactNode {
  return renderMachineSkeleton({
    t,
    label,
    children: (
      <>
        {!hideMachine && (
          <div className={css.skStrip}>
            {[0, 1, 2, 3].map((i) => <SkeletonBlock key={i} className={css.skChip} />)}
          </div>
        )}
        <div className={css.skToolbar}>
          <SkeletonBlock width={280} height={32} />
          <SkeletonBlock width={220} height={32} />
          <span className={css.grow} />
          <SkeletonBlock width={112} height={32} />
        </div>
        <div className={css.skTable} data-no-machine={hideMachine || undefined}>
          <div className={css.skHead}>
            <SkeletonBlock width="42%" height={12} />
            <SkeletonBlock width="55%" height={12} />
            <SkeletonBlock width="60%" height={12} />
            <SkeletonBlock width="45%" height={12} />
            <SkeletonBlock width="40%" height={12} />
          </div>
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className={css.skRow}>
              <div className={css.skName}>
                <SkeletonBlock width="58%" height={15} />
                <SkeletonBlock width="76%" height={12} />
              </div>
              <SkeletonBlock width="72%" height={14} />
              <SkeletonBlock width="64%" height={14} />
              <SkeletonBlock width="52%" height={14} />
              <SkeletonBlock width="84%" height={26} />
            </div>
          ))}
        </div>
      </>
    ),
  })
}

export function SandboxList({
  rows,
  hideMachine = false,
  hideChanges = false,
  loading = false,
  error,
  onRetry,
  emptyAction,
  emptyTitle,
  emptyBody,
  beforeToolbar,
  hasExternalFilter = false,
  onClearExternalFilter,
  onOpen,
  onOpenMachine,
  onOpenProject,
  onDelete,
  deleting,
  t: tOverride,
  now: nowOverride,
  disableReads = false,
  peekId,
}: SandboxListProps): ReactNode {
  const mc = useMachinesMaybe()
  const t = tOverride ?? mc?.t ?? fallbackT
  const tw = useCallback(
    (w: { key: Parameters<Translate>[0], values?: Record<string, string> }) => t(w.key, w.values),
    [t],
  )
  const filterId = useId()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<SandboxListFilter>('all')
  const [sort, setSort] = useState<SandboxListSort>('recent')
  const [spaceMap, setSpaceMap] = useState<Record<string, MachineSandboxSpaceView | null>>({})
  const [activityMap, setActivityMap] = useState<Record<string, SandboxActivity>>({})
  const [visibleNames, setVisibleNames] = useState<string[]>([])
  const peekMem = usePeekMemory(peekId)
  const setPeekName = peekMem.set
  const [deleteTarget, setDeleteTarget] = useState<ResolvedSandboxRow | null>(null)
  const [localDeleting, setLocalDeleting] = useState<Set<string>>(() => new Set())
  const tableRef = useRef<HTMLTableElement | null>(null)
  const pendingActivityRef = useRef<string[]>([])
  const nameButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map())
  const restoreFocusRef = useRef<string | null>(null)
  const focusedRowRef = useRef<string | null>(null)

  const onSpace = useCallback((name: string, view: MachineSandboxSpaceView | null) => {
    setSpaceMap((prev) => (prev[name] === view ? prev : { ...prev, [name]: view }))
  }, [])
  const machineOfSandbox = useMemo(
    () => new Map(rows.map((r) => [r.sandbox.name, r.sandbox])),
    [rows],
  )
  const onActivity = useCallback((map: Record<string, SandboxActivity>) => {
    for (const [name, act] of Object.entries(map)) {
      const sb = machineOfSandbox.get(name)
      if (sb) rememberActivity(sb, act)
    }
    setActivityMap((prev) => ({ ...prev, ...map }))
  }, [machineOfSandbox])

  // Seed space and activity from synchronous caches so tab switches draw at once without flashing dashes.
  const cachedSpaceMap = useMemo(() => {
    const out: Record<string, MachineSandboxSpaceView | null | undefined> = { ...spaceMap }
    for (const r of rows) {
      if (r.spaceView || !r.machine) continue
      const mName = r.machine.name
      if (out[mName] === undefined) {
        const hit = cachedAnswer<MachineSandboxSpaceView | null>(`sandbox-space:${mName}`)
        if (hit !== undefined) out[mName] = hit
      }
    }
    return out
  }, [spaceMap, rows])

  const cachedActivityMap = useMemo(() => {
    const out: Record<string, SandboxActivity> = { ...activityMap }
    for (const r of rows) {
      if (r.activity) continue
      const name = r.sandbox.name
      if (out[name] === undefined) {
        const hit = activityCache.get(activityCacheKey(r.sandbox))
        if (hit !== undefined) out[name] = hit
      }
    }
    return out
  }, [activityMap, rows])

  useEffect(() => {
    setLocalDeleting((prev) => {
      if (prev.size === 0) return prev
      const present = new Set(rows.map((r) => r.sandbox.name))
      let changed = false
      const next = new Set<string>()
      for (const name of prev) {
        if (present.has(name)) next.add(name)
        else changed = true
      }
      return changed ? next : prev
    })
  }, [rows])

  const effectiveDeleting = useMemo(() => {
    if (localDeleting.size === 0) return deleting
    if (!deleting || deleting.size === 0) return localDeleting
    const merged = new Set(deleting)
    for (const name of localDeleting) merged.add(name)
    return merged
  }, [deleting, localDeleting])

  const resolved = useMemo(
    () => rows.map((row) => resolveRow(row, cachedSpaceMap, cachedActivityMap, effectiveDeleting)),
    [rows, cachedSpaceMap, cachedActivityMap, effectiveDeleting],
  )

  const { shown, groups, counts } = useMemo(
    () => arrangeRows(resolved, { query, filter, sort, externalFilter: hasExternalFilter }),
    [resolved, query, filter, sort, hasExternalFilter],
  )

  const peekName = resolvePeek(peekMem, shown.filter((r) => !r.row.synthetic).map((r) => r.row.sandbox.name))
  const peeked = useMemo(
    () => (peekName ? shown.find((r) => r.row.sandbox.name === peekName) ?? null : null),
    [peekName, shown],
  )
  const peekOpen = peeked !== null
  // the columns that stay slide into place when a Peek hides three (or brings them back)
  const columns = useColumnFlip(tableRef, peekOpen)

  useEffect(() => {
    if (peekOpen || !restoreFocusRef.current) return
    const target = restoreFocusRef.current
    restoreFocusRef.current = null
    nameButtonRefs.current.get(target)?.focus({ preventScroll: true })
  }, [peekOpen])

  const shownOrderKey = useMemo(() => shown.map((r) => r.row.sandbox.name).join(','), [shown])

  // rows move only after the user's sort, or as a Sandbox created or deleted from here appears, lands or leaves
  // (ui/user-flip.ts); live progress and refreshes that re-sort never move them
  const synthetic = new Set(rows.filter((r) => r.synthetic).map((r) => r.sandbox.name))
  const flip = useUserFlip(tableRef, resolved.map((r) => r.row.sandbox.name), {
    attr: 'data-sandbox-row', ownChanges: true,
    own: (name) => synthetic.has(name) || !!effectiveDeleting?.has(name),
  })

  useLayoutEffect(() => {
    if (typeof window === 'undefined') return undefined
    const table = tableRef.current
    if (!table || typeof table.querySelectorAll !== 'function') {
      setVisibleNames((prev) => (prev.length === 0 ? prev : []))
      return undefined
    }
    const syncVisible = () => {
      const trs = table.querySelectorAll<HTMLTableRowElement>('tr[data-sandbox-row]')
      const winW = window.innerWidth
      const winH = window.innerHeight
      const next: string[] = []
      for (const tr of trs) {
        const rect = tr.getBoundingClientRect()
        if (rect.height > 0 && rect.width > 0 && rect.top < winH && rect.bottom > 0 && rect.left < winW && rect.right > 0) {
          const name = tr.dataset.sandboxRow
          if (name) next.push(name)
        }
      }
      const nextKey = next.join(',')
      setVisibleNames((prev) => (prev.join(',') === nextKey ? prev : next))
    }
    syncVisible()
    const io = typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(() => syncVisible(), { threshold: 0, rootMargin: '0px' })
      : null
    if (io) {
      for (const tr of table.querySelectorAll('tr[data-sandbox-row]')) io.observe(tr)
    }
    const scroller = table.parentElement
    window.addEventListener('scroll', syncVisible, { passive: true })
    window.addEventListener('resize', syncVisible, { passive: true })
    scroller?.addEventListener('scroll', syncVisible, { passive: true })
    return () => {
      io?.disconnect()
      window.removeEventListener('scroll', syncVisible)
      window.removeEventListener('resize', syncVisible)
      scroller?.removeEventListener('scroll', syncVisible)
    }
  }, [shownOrderKey])

  // Space reads only track machines that currently have visible rows in the filtered list.
  const activeSpaceMachines = useMemo(() => {
    const seen = new Map<string, Pick<MachineInfo, 'name' | 'state'>>()
    for (const r of shown) {
      if (r.row.spaceView || !r.row.machine) continue
      if (!seen.has(r.row.machine.name)) seen.set(r.row.machine.name, r.row.machine)
    }
    return [...seen.values()]
  }, [shown])

  // Activity reads only track running rows currently in the viewport, while preserving
  // in-flight names during active search so typing a branch name never cancels its read.
  const visibleRunningNames = useMemo(() => {
    const visibleSet = new Set(visibleNames)
    const inView = shown
      .filter((r) => r.uiState === 'running' && !r.row.activity && visibleSet.has(r.row.sandbox.name))
      .map((r) => r.row.sandbox.name)
    if (peeked && peeked.uiState === 'running' && !peeked.row.activity && !inView.includes(peeked.row.sandbox.name)) {
      inView.unshift(peeked.row.sandbox.name)
    }
    let kept: string[] = []
    if (query.trim().length > 0 && pendingActivityRef.current.length > 0) {
      const stillPending = new Set(
        resolved
          .filter((r) => r.uiState === 'running' && !r.row.activity && !activityMap[r.row.sandbox.name] && (filter === 'all' || filter === 'running'))
          .map((r) => r.row.sandbox.name),
      )
      kept = pendingActivityRef.current.filter((n) => stillPending.has(n))
    }
    const combined = [...new Set([...inView, ...kept])].slice(0, ACTIVITY_BATCH_LIMIT)
    pendingActivityRef.current = combined
    return combined
  }, [shown, visibleNames, peeked, query, filter, resolved, activityMap])

  const readHooks = !disableReads && mc !== null && rows.length > 0 && (
    <SandboxListReads
      machines={activeSpaceMachines}
      runningNames={visibleRunningNames}
      onSpace={onSpace}
      onActivity={onActivity}
    />
  )

  if (loading && rows.length === 0) {
    return <ListSkeleton t={t} hideMachine={hideMachine} label={t('sbListLoading')} />
  }
  if (error != null && rows.length === 0) {
    return renderMachineError({ t, error, title: t('sbListLoadError'), onRetry })
  }
  if (rows.length === 0 && !hasExternalFilter) {
    return (
      <div className={css.listWrap}>
        {beforeToolbar}
        <MachineEmpty
          icon={<SandboxGlyph size={22} />}
          title={emptyTitle ?? t('sbListEmptyTitle')}
          body={emptyBody ?? t('sbListEmptyBody')}
          action={emptyAction}
        />
      </div>
    )
  }

  const now = nowOverride ?? Date.now()
  const groupsShown = groups.some((g) => g.key === 'attention') && groups.some((g) => g.key === 'rest')
  const colSpan = (hideMachine ? 5 : 6) - (peekOpen ? 3 : hideChanges ? 1 : 0)
  const clearAll = () => {
    setQuery('')
    setFilter('all')
    onClearExternalFilter?.()
  }

  const closePeek = (returnFocus = true) => {
    columns.arm()
    if (returnFocus && peekName) restoreFocusRef.current = peekName
    setPeekName(null)
  }

  const togglePeek = (name: string) => {
    columns.arm()
    if (peekName === name) {
      closePeek(true)
    } else {
      restoreFocusRef.current = null
      setPeekName(name)
    }
  }

  const movePeek = (delta: number) => {
    const clickableRows = groups.flatMap((g) => g.rows).filter((r) => !r.row.synthetic)
    if (clickableRows.length === 0) return
    const anchor = peekName ?? focusedRowRef.current
    const idx = anchor ? clickableRows.findIndex((r) => r.row.sandbox.name === anchor) : -1
    const nextIdx = idx < 0
      ? (delta > 0 ? 0 : clickableRows.length - 1)
      : Math.min(clickableRows.length - 1, Math.max(0, idx + delta))
    restoreFocusRef.current = null
    if (!peekOpen) columns.arm()
    setPeekName(clickableRows[nextIdx]!.row.sandbox.name)
  }

  const onTableKeyDown = (e: KeyboardEvent<HTMLTableElement>) => {
    if (e.defaultPrevented) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      movePeek(e.key === 'ArrowDown' ? 1 : -1)
      return
    }
    if (e.key === 'Escape' && peekOpen) {
      e.preventDefault()
      closePeek(true)
    }
  }

  return (
    <div className={css.listWrap} data-sandbox-list>
      {readHooks}
      {beforeToolbar}
      <div className={css.toolbar}>
        <Input
          type="search"
          className={clsx(touchField, css.search)}
          icon={<IconSearchOutlineRegular size={14} aria-hidden="true" />}
          value={query}
          placeholder={t('sbListSearch')}
          aria-label={t('sbListSearch')}
          onChange={(e) => setQuery(e.target.value)}
        />
        {/* nothing to pick when every Sandbox runs and none needs you; it returns when the counts differ, a filter is on, or nothing is listed */}
        {(counts.all === 0 || counts.running !== counts.all || counts.attention > 0 || filter !== 'all') && <SegmentedControl<SandboxListFilter>
          id={filterId}
          className={touchSegments}
          label={t('sbListFilterLabel')}
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: `${t('sbListFilterAll')} ${counts.all}` },
            { value: 'running', label: `${t('sbListFilterRunning')} ${counts.running}` },
            ...(counts.attention > 0 || filter === 'attention'
              ? [{ value: 'attention' as const, label: `${t('sbListFilterAttention')} ${counts.attention}` }]
              : []),
          ]}
        />}
        <span className={css.grow} />
        <MenuSelect<SandboxListSort>
          label={t('sbListSortLabel')}
          value={sort}
          onChange={(next) => { flip.arm(); setSort(next) }}
          options={[
            { value: 'recent', label: t('sbListSortRecent') },
            { value: 'name', label: t('sbListSortName') },
            { value: 'space', label: t('sbListSortSpace') },
          ]}
        />
      </div>

      <div className={css.listAndPeek} data-peek={peekOpen ? '' : undefined}>
        {shown.length === 0 ? (
          <MachineEmpty
            title={t('sbListNoMatch')}
            action={(query.trim() || filter !== 'all' || hasExternalFilter) ? (
              <Button variant="outline" size="sm" onClick={clearAll}>{t('clearFilters')}</Button>
            ) : undefined}
          />
        ) : (
          <div className={css.tableWrap}>
            <table ref={tableRef} className={css.table} data-no-machine={hideMachine || undefined} onKeyDown={onTableKeyDown}>
              <thead>
                <tr>
                  <th scope="col">{t('sbListColSandbox')}</th>
                  {!hideMachine && <th scope="col">{t('colMachine')}</th>}
                  {!peekOpen && <th scope="col">{t('sbListColDoing')}</th>}
                  {!peekOpen && !hideChanges && <th scope="col">{t('sbListColChanges')}</th>}
                  <th scope="col" className={css.num}>{t('sbListColSpace')}</th>
                  {!peekOpen && <th scope="col"><span className={css.srOnly}>{t('sbListMore')}</span></th>}
                </tr>
              </thead>
              {groups.map((g) => (
                <tbody key={g.key} data-group={g.key}>
                  {groupsShown && (g.key === 'attention' || g.key === 'rest') && (
                    <tr className={css.groupRow}>
                      <th colSpan={colSpan} scope="rowgroup">
                        {t(g.key === 'attention' ? 'sbListGroupAttention' : 'sbListGroupRest')}
                        <span className={css.groupCount}>{g.rows.length}</span>
                      </th>
                    </tr>
                  )}
                  {g.rows.map((r) => {
                    const s = r.row.sandbox
                    const d = formatDoing(r, t, tw, now)
                    const changes = renderChangesCell(r, t, tw)
                    const clickable = !r.row.synthetic
                    const selected = peeked?.row.sandbox.name === s.name
                    const spaceStale = staleInfo(r.spaceCell.stale, t)
                    const spaceTitle = spaceStale
                      ? spaceStale.title
                      : r.spaceCell.reason ? tw(r.spaceCell.reason) : undefined
                    const acts = r.uiState === 'running' && r.activity && !r.activity.error ? r.activity.workspaces : null
                    const summary = acts && acts.length > 0 && !s.legacy
                      ? { count: acts.length, files: acts.every((w) => w.changes) ? acts.reduce((n, w) => n + (w.changes?.files ?? 0), 0) : -1 }
                      : null
                    const branchText = r.branches === null
                      ? (r.uiState === 'stopped' || r.uiState === 'machineDown' ? t('branchesUnreadable') : null)
                      : null
                    return (
                      <tr
                        key={s.name}
                        className={css.row}
                        data-sandbox-row={s.name}
                        data-state={r.uiState}
                        data-clickable={clickable ? 'true' : 'false'}
                        aria-selected={selected || undefined}
                        onFocus={() => { focusedRowRef.current = s.name }}
                        onClick={clickable ? () => togglePeek(s.name) : undefined}
                      >
                        <td data-col="name">
                          <div className={css.nameWrap}>
                          <span className={css.rowIcon} data-tone={SANDBOX_TILE[r.uiState]} aria-hidden="true"><SandboxGlyph size={16} /></span>
                          <div className={css.nameText}>
                          <div className={css.nameCell}>
                            <button
                              ref={(el) => {
                                if (el) nameButtonRefs.current.set(s.name, el)
                                else nameButtonRefs.current.delete(s.name)
                              }}
                              type="button"
                              className={css.nameButton}
                              disabled={!clickable}
                              onClick={(e) => { e.stopPropagation(); if (clickable) togglePeek(s.name) }}
                            >
                              {s.name}
                            </button>
                            <SandboxState state={r.uiState} compact t={t} />
                          </div>
                          {summary ? (
                            // a running Sandbox: how many Workspaces and (unless hidden) what is uncommitted; its projects and Branches on hover (and in its Peek)
                            <div className={css.where} title={[sandboxPlace(s), ...(r.branches ?? []).map((branch) => t('onBranch', { branch }))].filter(Boolean).join(' · ') || undefined}>
                              <span>{summary.count === 1 ? t('factWorkspaceOne') : t('factWorkspaces', { n: String(summary.count) })}</span>
                              {hideChanges ? null : summary.files > 0
                                ? <span className={css.changes} data-left>{t('sbWsUncommitted', { files: summary.files === 1 ? t('changesOne') : t('changesN', { n: String(summary.files) }) })}</span>
                                : summary.files === 0 ? <span className={css.dim}>{t('changesNone')}</span> : null}
                            </div>
                          ) : (s.legacy || sandboxPlace(s) || (r.branches && r.branches.length > 0) || branchText) && (
                            <div className={css.where}>
                              {s.legacy && <span className={css.dim} data-sandbox-legacy>{t('legacyState')}</span>}
                              {sandboxPlace(s) && <span>{sandboxPlace(s)}</span>}
                              {r.branches?.map((branch) => (
                                <span key={branch} className={css.branch}>{t('onBranch', { branch })}</span>
                              ))}
                              {branchText && <span className={css.dim}>{branchText}</span>}
                            </div>
                          )}
                          </div>
                          </div>
                        </td>
                        {!hideMachine && (
                          <td data-col="machine" data-label={t('colMachine')}>
                            <span className={css.machineCell}>
                              {r.row.machine && <MachineGlyph platform={r.row.machine.platform} os={r.row.machineOs} size={14} />}
                              <span>{r.row.machineTitle ?? s.machine ?? '—'}</span>
                            </span>
                          </td>
                        )}
                        {!peekOpen && (
                          <td data-col="doing" data-label={t('sbListColDoing')}>
                            <span className={css.doing} data-busy={d.busy || undefined} title={d.title}>
                              {d.busy && <StatusDot state="ongoing" size={10} />}
                              <span>{d.text}</span>
                            </span>
                          </td>
                        )}
                        {!peekOpen && !hideChanges && <td data-col="changes" data-label={t('sbListColChanges')} title={changes.title}>{changes.node}</td>}
                        <td className={css.num} data-col="space" data-label={t('sbListColSpace')} title={spaceTitle}>
                          {r.uiState === 'creating'
                            ? '—'
                            : r.spaceCell.status === 'ready'
                              ? (spaceStale
                                ? <><div>{spaceSize(r.spaceCell.bytes)}</div><div className={css.staleMeta} data-stale={r.spaceCell.stale?.code}>{spaceStale.note}</div></>
                                : spaceSize(r.spaceCell.bytes))
                              : '—'}
                        </td>
                        {!peekOpen && (
                          <td className={css.actionsCell} data-col="actions">
                            <RowActions r={r} t={t} onOpen={onOpen} onOpenMachine={onOpenMachine} onDelete={onDelete} />
                          </td>
                        )}
                      </tr>
                    )
                  })}
                </tbody>
              ))}
            </table>
          </div>
        )}
        {peeked && (
          <SandboxPeek
            row={peeked}
            doing={formatDoing(peeked, t, tw, now)}
            stale={staleInfo(peeked.spaceCell.stale, t)}
            spaceTitle={
              staleInfo(peeked.spaceCell.stale, t)?.title
              ?? (peeked.spaceCell.reason ? tw(peeked.spaceCell.reason) : undefined)
            }
            onClose={() => closePeek(true)}
            onOpen={onOpen}
            onOpenMachine={onOpenMachine}
            onOpenProject={onOpenProject}
            onDelete={(name) => {
              if (mc && typeof mc.closeSandbox === 'function') setDeleteTarget(peeked)
              else onDelete(name)
            }}
            onMove={movePeek}
            t={t}
          />
        )}
      </div>
      {deleteTarget && mc && (
        <DeleteSandboxDialog
          name={deleteTarget.row.sandbox.name}
          sandbox={deleteTarget.row.sandbox}
          space={deleteTarget.spaceCell.status !== 'loading'
            ? {
                bytes: deleteTarget.spaceCell.bytes,
                overlays: deleteTarget.spaceCell.overlays,
                stale: deleteTarget.spaceCell.stale,
              }
            : undefined}
          activity={deleteTarget.activity}
          onClose={() => setDeleteTarget(null)}
          onDeleted={() => {
            const name = deleteTarget.row.sandbox.name
            setLocalDeleting((prev) => new Set(prev).add(name))
            setDeleteTarget(null)
          }}
        />
      )}
    </div>
  )
}
