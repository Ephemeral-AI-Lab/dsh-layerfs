/**
 * Shared Sandbox list table (`SandboxList`), used by both the Machine page's
 * Sandboxes tab (RD6/RD3) and the Home Sandboxes tab (RD4) (DESIGN-zh.md §3,
 * §4.4, §5.2–§5.4).
 *
 * Owns only transient search, state-filter, and sort state (never persisted to
 * localStorage). Visible running rows trigger RD2's `/api/sandbox-activity`
 * (capped at 50 names) and machines trigger `/api/machines/:id/sandbox-space`
 * via `useQuery` with cache so tab switches draw immediately without blanking.
 */
import { useCallback, useEffect, useId, useMemo, useState, type ReactNode } from 'react'
import {
  Button, IconChevronRightOutlineRegular, IconCodeOutlineRegular, IconCopyOutlineRegular,
  IconFolderCloseRegular, IconSearchOutlineRegular, IconTrashOutlineRegular,
  Input, MenuItemButton, SegmentedControl,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { MenuSelect, MoreMenu, StatusDot, copyText } from '../ui/index.tsx'
import { cachedAnswer } from '../ui/use-query.ts'
import { useMachinesMaybe, type Translate } from './context.tsx'
import { MachineGlyph, SandboxGlyph } from './icons.tsx'
import { locales } from './locale.ts'
import { unitsOf, upTime } from './metrics.ts'
import {
  sandboxActivitySummary, sandboxSpaceCell, sandboxState,
  type MachineInfo, type MachineSandbox, type MachineSandboxSpaceView,
  type SandboxActivity, type SandboxState as SandboxUiState,
} from './model.ts'
import { SandboxState } from './SandboxState.tsx'
import { useMachineSandboxSpace, useSandboxActivity } from './Sandboxes.tsx'
import { spaceSize } from './space.ts'
import { MachineEmpty, SkeletonBlock, renderMachineError, renderMachineSkeleton } from './states.tsx'
import css from './sandbox-list.module.css'

/** Host `/api/sandbox-activity` rejects > 50 names (`ACTIVITY_LIMIT = 50`). */
const ACTIVITY_BATCH_LIMIT = 50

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
  hideMachine?: boolean | undefined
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
  opts: { query: string, filter: SandboxListFilter, sort: SandboxListSort },
): {
  shown: ResolvedSandboxRow[]
  groups: { key: 'attention' | 'rest' | 'all', rows: ResolvedSandboxRow[] }[]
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
        sb.project ?? '',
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
  const grouped = opts.filter === 'all' && !q && opts.sort === 'recent'
  if (!grouped) {
    return { shown: sorted, groups: [{ key: 'all', rows: sorted }], counts }
  }
  const attention = sorted.filter((r) => r.needsAttention)
  const rest = sorted.filter((r) => !r.needsAttention)
  const groups: { key: 'attention' | 'rest' | 'all', rows: ResolvedSandboxRow[] }[] = []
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
  // 'recent': use lastActiveAt when both carry it, else fallback to DESIGN-zh.md §6:
  // needs attention (stopped before machineDown) -> running command -> created time (newest first).
  const aRecent = a.row.lastActiveAt
  const bRecent = b.row.lastActiveAt
  if (aRecent != null && bRecent != null && aRecent !== bRecent) return bRecent - aRecent
  const rankOf = (r: ResolvedSandboxRow) => (
    r.uiState === 'stopped' ? 0
      : r.uiState === 'machineDown' ? 1
        : r.runningBusy ? 2
          : r.uiState === 'creating' ? 3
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
    const ago = r.row.endedAt != null ? upTime(r.row.endedAt, now, unitsOf(t)) : null
    if (ago && ago !== '—') return { text: t('doingStopped', { ago }), busy: false }
    return { text: t('stStopped'), busy: false }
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

function renderChangesCell(
  r: ResolvedSandboxRow,
  t: Translate,
  tw: (w: { key: Parameters<Translate>[0], values?: Record<string, string> }) => string,
): ReactNode {
  const st = r.uiState
  if (st === 'creating' || st === 'deleting') return <span className={css.dim}>—</span>
  if (st === 'machineDown') return <span className={css.dim}>{t('changesUnknown')}</span>
  const overlayBytes = r.spaceCell.overlays
  if (st === 'stopped') {
    const files = r.activitySummary.files
    if (files != null && files > 0) {
      return (
        <span className={css.changes} data-left="">
          {files === 1 ? t('changesLeftOne') : t('changesLeft', { n: String(files) })}
        </span>
      )
    }
    if (overlayBytes != null && overlayBytes > 0) {
      return <span className={css.changes} data-left="">{t('changesLeftSize', { size: spaceSize(overlayBytes) })}</span>
    }
    if (overlayBytes === 0) return <span className={css.dim}>{t('changesNone')}</span>
    return (
      <span className={css.dim} title={r.spaceCell.reason ? tw(r.spaceCell.reason) : undefined}>—</span>
    )
  }
  if (st === 'running') {
    const summary = r.activitySummary
    if (summary.status === 'ready' && summary.files !== null) {
      if (summary.files === 0) return <span className={css.dim}>{t('changesNone')}</span>
      return (
        <span className={css.changes}>
          {summary.files === 1 ? t('changesOne') : t('changesN', { n: String(summary.files) })}
        </span>
      )
    }
    if (overlayBytes != null && overlayBytes > 0) {
      return <span className={css.changes}>{t('changesSize', { size: spaceSize(overlayBytes) })}</span>
    }
    return (
      <span className={css.dim} title={summary.reason ? tw(summary.reason) : undefined}>—</span>
    )
  }
  return <span className={css.dim}>—</span>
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
          <Button variant="outline" size="sm" icon={<IconCodeOutlineRegular size={13} />} onClick={() => onOpen(name, 'workspace')}>
            {t('actTerminal')}
          </Button>
          <Button variant="ghost" size="sm" icon={<IconFolderCloseRegular size={13} />} onClick={() => onOpen(name, 'files')}>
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
            <MenuItemButton icon={<IconCopyOutlineRegular size={14} />} onSelect={() => { close(); void copyText(name) }}>
              {t('actCopyName')}
            </MenuItemButton>
            <MenuItemButton danger separatorBefore icon={<IconTrashOutlineRegular size={14} />} onSelect={() => { close(); onDelete(name) }}>
              {t('actDelete')}
            </MenuItemButton>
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
  onDelete,
  deleting,
  t: tOverride,
  now: nowOverride,
  disableReads = false,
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

  const onSpace = useCallback((name: string, view: MachineSandboxSpaceView | null) => {
    setSpaceMap((prev) => (prev[name] === view ? prev : { ...prev, [name]: view }))
  }, [])
  const onActivity = useCallback((map: Record<string, SandboxActivity>) => {
    setActivityMap((prev) => ({ ...prev, ...map }))
  }, [])

  const uniqueMachines = useMemo(() => {
    const seen = new Map<string, Pick<MachineInfo, 'name' | 'state'>>()
    for (const r of rows) {
      if (r.spaceView || !r.machine) continue
      if (!seen.has(r.machine.name)) seen.set(r.machine.name, r.machine)
    }
    return [...seen.values()]
  }, [rows])

  // Seed space from useQuery's synchronous cache so tab switches draw at once without flashing dashes.
  const cachedSpaceMap = useMemo(() => {
    const out: Record<string, MachineSandboxSpaceView | null | undefined> = { ...spaceMap }
    for (const m of uniqueMachines) {
      if (out[m.name] === undefined) {
        const hit = cachedAnswer<MachineSandboxSpaceView | null>(`sandbox-space:${m.name}`)
        if (hit !== undefined) out[m.name] = hit
      }
    }
    return out
  }, [spaceMap, uniqueMachines])

  const resolved = useMemo(
    () => rows.map((row) => resolveRow(row, cachedSpaceMap, activityMap, deleting)),
    [rows, cachedSpaceMap, activityMap, deleting],
  )

  const { shown, groups, counts } = useMemo(
    () => arrangeRows(resolved, { query, filter, sort }),
    [resolved, query, filter, sort],
  )

  const visibleRunningNames = useMemo(
    () => shown
      .filter((r) => r.uiState === 'running' && !r.row.activity)
      .map((r) => r.row.sandbox.name)
      .slice(0, ACTIVITY_BATCH_LIMIT),
    [shown],
  )

  const readHooks = !disableReads && mc !== null && rows.length > 0 && (
    <SandboxListReads
      machines={uniqueMachines}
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
  if (rows.length === 0) {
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
  const groupsShown = groups.length > 1
  const colSpan = 6 - (hideMachine ? 1 : 0)
  const clearAll = () => {
    setQuery('')
    setFilter('all')
    onClearExternalFilter?.()
  }

  return (
    <div className={css.listWrap} data-sandbox-list>
      {readHooks}
      {beforeToolbar}
      <div className={css.toolbar}>
        <Input
          type="search"
          className={css.search}
          icon={<IconSearchOutlineRegular size={14} aria-hidden="true" />}
          value={query}
          placeholder={t('sbListSearch')}
          aria-label={t('sbListSearch')}
          onChange={(e) => setQuery(e.target.value)}
        />
        <SegmentedControl<SandboxListFilter>
          id={filterId}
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
        />
        <span className={css.grow} />
        <MenuSelect<SandboxListSort>
          label={t('sbListSortLabel')}
          value={sort}
          onChange={setSort}
          options={[
            { value: 'recent', label: t('sbListSortRecent') },
            { value: 'name', label: t('sbListSortName') },
            { value: 'space', label: t('sbListSortSpace') },
          ]}
        />
      </div>

      {shown.length === 0 ? (
        <MachineEmpty
          title={t('sbListNoMatch')}
          action={(query.trim() || filter !== 'all' || hasExternalFilter) ? (
            <Button variant="outline" size="sm" onClick={clearAll}>{t('clearFilters')}</Button>
          ) : undefined}
        />
      ) : (
        <div className={css.tableWrap}>
          <table className={css.table} data-no-machine={hideMachine || undefined}>
            <thead>
              <tr>
                <th scope="col">{t('sbListColSandbox')}</th>
                {!hideMachine && <th scope="col">{t('colMachine')}</th>}
                <th scope="col">{t('sbListColDoing')}</th>
                <th scope="col">{t('sbListColChanges')}</th>
                <th scope="col" className={css.num}>{t('sbListColSpace')}</th>
                <th scope="col"><span className={css.srOnly}>{t('sbListMore')}</span></th>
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
                  const clickable = !r.row.synthetic
                  const spaceTitle = r.spaceCell.stale
                    ? `${r.spaceCell.stale.code}: ${r.spaceCell.stale.message}`
                    : r.spaceCell.reason ? tw(r.spaceCell.reason) : undefined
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
                      onClick={clickable ? () => onOpen(s.name, 'overview') : undefined}
                    >
                      <td>
                        <div className={css.nameCell}>
                          <button
                            type="button"
                            className={css.nameButton}
                            disabled={!clickable}
                            onClick={(e) => { e.stopPropagation(); if (clickable) onOpen(s.name, 'overview') }}
                          >
                            {s.name}
                          </button>
                          <SandboxState state={r.uiState} compact t={t} />
                        </div>
                        {(s.project || (r.branches && r.branches.length > 0) || branchText) && (
                          <div className={css.where}>
                            {s.project && <span>{s.project}</span>}
                            {r.branches?.map((branch) => (
                              <span key={branch} className={css.branch}>{t('onBranch', { branch })}</span>
                            ))}
                            {branchText && <span className={css.dim}>{branchText}</span>}
                          </div>
                        )}
                      </td>
                      {!hideMachine && (
                        <td>
                          <span className={css.machineCell}>
                            {r.row.machine && <MachineGlyph platform={r.row.machine.platform} os={r.row.machineOs} size={14} />}
                            <span>{r.row.machineTitle ?? s.machine ?? '—'}</span>
                          </span>
                        </td>
                      )}
                      <td>
                        <span className={css.doing} data-busy={d.busy || undefined} title={d.title}>
                          {d.busy && <StatusDot state="ongoing" size={10} />}
                          <span>{d.text}</span>
                        </span>
                      </td>
                      <td>{renderChangesCell(r, t, tw)}</td>
                      <td className={css.num} title={spaceTitle}>
                        {r.uiState === 'creating'
                          ? '—'
                          : r.spaceCell.status === 'ready' ? spaceSize(r.spaceCell.bytes) : '—'}
                      </td>
                      <td className={css.actionsCell}>
                        <RowActions r={r} t={t} onOpen={onOpen} onOpenMachine={onOpenMachine} onDelete={onDelete} />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            ))}
          </table>
        </div>
      )}
    </div>
  )
}
