/**
 * The Logs page: the LayerFS call log (`logs.list`), newest first, with
 * filters, a "More" row for older pages, and Reset behind a confirm.
 * Reloads on the host's `logs` event, on reconnection and on window focus
 * (the native log is written by other processes too), coalesced and only
 * while the page is visible; a filtered scan (a project search, one caller's work)
 * rereads only what was logged since its last scan. A filter can arrive
 * from outside through `openLogs` (a checkpoint's Calls). A row opens the
 * call's detail (click or Enter; ↑/↓ move between rows).
 */
import { PageSearch } from '../ui/PageSearch.tsx'
import { usePageReading } from '../storage/PaneBar.tsx'
import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import clsx from 'clsx'
import {
  Button, Checkbox, IconCloseOutlineRegular, IconRefreshOutlineRegular, IconSearchOutlineRegular, Input, SegmentedControl, Tag, Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { LayerfsApi } from '../api.ts'
import {
  LOGS_EVENT, receiptOfTag,
  type LabeledLine, type LogsListAnswer, type LogsResetAnswer,
} from '../../shared/logs.ts'
import { ConfirmDialog, Empty, LinkButton, LoadError, MenuSelect, Page, PageHead, Refusal, StateChip, type RefusalLabels } from '../ui/index.tsx'
import { CallDetail } from './CallDetail.tsx'
import { argsOf, DEFAULT_FILTERS, emptyAction, listState, refreshDelay, scansLog, SINCE_SKEW_MS, type ClientChoice, type Filters, type OutcomeChoice } from './filters.ts'
import { CommandCell } from './Command.tsx'
import { shortId } from '../files/format.ts'
import { absoluteTime, commandParts, duration, kindWords, rowTime } from './format.ts'
import type { LogsT } from './locale.ts'
import { openLogs, onLogsRequest, peekLogsRequest, takeLogsRequest, type LogsRequest } from './request.ts'
import { familiesOf, isBackground, railOf, railWith, rootOfFilter, shortCaller, whoOf, type CallerEntry, type FamilyCount } from './view.ts'
import { CallerId, CallerRail, FamilyChips } from './WorkView.tsx'
import { parseDshCaller } from '../../shared/logs.ts'
import { compactSessionId } from '../../shared/session-branch.ts'
import { useQuery } from '../ui/use-query.ts'
import { useLocaleRevision } from '../ui/locale-sync.ts'
import { useHostEvents } from '../storage/hooks.ts'
import type { StorageView } from '../storage/types.ts'
import { failureCause, failureKey, recentFailures, storageT, type FailureCause } from './cause.ts'
import { BrandLine, HarnessBrandEmpty, HarnessBrandLoading, HarnessCallContext, HarnessOfflineNote } from '../ui/HarnessBrand.tsx'
import { harnessBrandOfLine } from '../../shared/harness-brand.ts'
import css from './logs.module.css'

/** A pre-filtered open shows exactly the tagged calls: every other filter is cleared. */
const fromRequest = (request: LogsRequest): Filters => ({ ...DEFAULT_FILTERS, writes: false, tag: request.tag, by: request.by, project: request.project ?? '' })

interface Loaded {
  lines: LabeledLine[]
  next?: string | undefined
  hasMore: boolean
  /** The filtered scan stopped at its page budget; `hasMore` is "not proven empty", not a match. */
  partial: boolean
  /** The host left background reads out of these lines (`background: false`). */
  hidden: boolean
  skipped: number
  source: LogsListAnswer['source']
  /** Pages appended through More; a background reload keeps them. */
  pages: number
  /**
   * The `logs.list` arguments (`argsOf`, as JSON) these lines were read for. A refresh or More
   * merges only into lines read for the same filters: a refresh queued behind a filter change
   * runs before the page redraws, and merging into the old view brought back other callers'
   * rows (dsh-admin under a session caller).
   */
  key: string
}

const lineKey = (line: LabeledLine) => `${line.at}|${line.tag ?? ''}|${line.argv.join('\u0000')}`
const merge = (a: readonly LabeledLine[], b: readonly LabeledLine[]) => [...new Map([...a, ...b].map((line) => [lineKey(line), line])).values()]
/** A saved id as LayerFS labels it short (its tag kept: a prefix `commit get` accepts); the full id is the tip. */
const shortHex = (id: string | undefined) => id ? shortId(id) : ''

function refusalLabels(t: LogsT): RefusalLabels {
  return {
    category: (kind) => kind === 'usage' ? t('refusalUsage') : kind === 'unavailable' ? t('refusalUnavailable') : kind === 'unknown' ? t('refusalUnknown') : t('refusalRefusal'),
    inTheWay: t('inTheWay'),
    kind: (kind) => kind.charAt(0).toUpperCase() + kind.slice(1),
    phase: (phase) => t('phase', { phase }),
    operation: (op) => t('operation', { op }),
  }
}

export function LogsPage({ api, t, refreshKey = 0 }: { refreshKey?: number, api: LayerfsApi, t: LogsT }): ReactNode {
  const [filters, setFilters] = useState<Filters>(() => { const r = peekLogsRequest(); return r ? fromRequest(r) : DEFAULT_FILTERS })
  const [search, setSearch] = useState(filters.project)
  const [data, setData] = useState<Loaded>()
  const [error, setError] = useState<unknown>()
  const [loading, setLoading] = useState(true)
  usePageReading(loading)
  const [more, setMore] = useState(false)
  /** Background reads (`view.ts`) are hidden unless shown, then greyed (`filters.background`). */
  const showBackground = filters.background
  const setShowBackground = (background: boolean) => setFilters((f) => ({ ...f, background }))
  const [confirming, setConfirming] = useState(false)
  const [removed, setRemoved] = useState<number>()
  const [now, setNow] = useState(() => Date.now())
  /** The row whose detail is open, by key (it survives reloads that keep the line). */
  const [detail, setDetail] = useState<string>()
  const tbody = useRef<HTMLTableSectionElement>(null)
  const generation = useRef(0)
  const current = useRef({ filters, data })
  current.current = { filters, data }

  /**
   * The log changed (new lines, a reset) or may have (focus, a reconnection):
   * the whole-log emptiness learned before it is stale. Bumped once per refresh,
   * not per event.
   */
  const versionRef = useRef(0)
  const [logVersion, setLogVersion] = useState(0)
  const bumpVersion = useCallback(() => { versionRef.current++; setLogVersion(versionRef.current) }, [])
  /**
   * Whether the whole log is empty, and the log version it was learned at:
   * known from an unfiltered read, a scan's newest-line read, else asked with a
   * one-line probe when a filtered read shows nothing. `value` is undefined while unknown.
   */
  const [logEmpty, setLogEmpty] = useState<{ value: boolean | undefined, version: number }>({ value: undefined, version: -1 })
  /** The log version the emptiness was last asked at (one probe per version, a failed one included). */
  const askedEmpty = useRef(-1)
  const learnEmpty = useCallback((version: number, value: boolean | undefined) => {
    askedEmpty.current = Math.max(askedEmpty.current, version)
    // An answer about an older log never overwrites one about the current log.
    if (version === versionRef.current) setLogEmpty({ value, version })
  }, [])
  /** What the last full or incremental scan covered: its filters and the log's newest line just before it. */
  const scanned = useRef<{ args: string, newest: string, at: number | undefined } | null>(null)

  /** `replace` starts over; `refresh` keeps appended pages and puts new lines on top. */
  // A refresh never cancels a read in flight, or a page slower than its window
  // would never land: it queues one more read.
  const inFlight = useRef(false)
  const queued = useRef(false)
  const load = useCallback(async (mode: 'replace' | 'refresh'): Promise<void> => {
    if (mode === 'refresh' && inFlight.current) { queued.current = true; return }
    if (mode === 'replace') queued.current = false
    inFlight.current = true
    const mine = ++generation.current
    const { filters: f, data: shownData } = current.current
    const version = versionRef.current
    setLoading(true)
    try {
      const args = argsOf(f)
      const argsKey = JSON.stringify(args)
      // Only lines read for these same filters are kept or merged into (see `Loaded.key`).
      const before = shownData?.key === argsKey ? shownData : undefined
      let since: number | undefined
      let seen: typeof scanned.current = null
      if (scansLog(f)) {
        // A scan reads up to FILTER_BUDGET native pages. First the log's newest
        // line (one line): it says whether the log is empty, and a refresh with
        // nothing logged since the last scan has nothing new that could match.
        const probe = await api.op<LogsListAnswer>('logs.list', { limit: 1 })
        if (mine !== generation.current) return
        learnEmpty(version, probe.lines.length === 0 && !probe.has_more)
        const newest = probe.lines[0]
        seen = { args: argsKey, newest: newest ? lineKey(newest) : '', at: newest?.at }
        const last = scanned.current
        if (mode === 'refresh' && before && last?.args === argsKey) {
          if (last.newest === seen.newest) { setError(undefined); return }
          // Only what was logged since the last scan's newest line.
          if (last.at !== undefined) since = last.at - SINCE_SKEW_MS
        }
      }
      let answer = await api.op<LogsListAnswer>('logs.list', since === undefined ? args : { ...args, since })
      if (mine !== generation.current) return
      if (since !== undefined && answer.has_more) {
        // More new matches than one page: a fresh first page, so More continues from it.
        since = undefined
        answer = await api.op<LogsListAnswer>('logs.list', args)
        if (mine !== generation.current) return
      }
      if (since !== undefined && before) {
        // The new lines go on top of what is shown; its pages and cursor stay.
        setData({ ...before, lines: merge(answer.lines, before.lines), hidden: before.hidden || answer.hidden === true, source: answer.source })
      } else {
        const keep = mode === 'refresh' && before && before.pages > 1
        setData({
          lines: keep ? merge(answer.lines, before.lines) : answer.lines,
          next: keep ? before.next : answer.next,
          hasMore: keep ? before.hasMore : answer.has_more,
          partial: keep ? before.partial : answer.partial === true,
          hidden: answer.hidden === true || (!!keep && before.hidden),
          skipped: answer.skipped,
          source: answer.source,
          pages: keep ? before.pages : 1,
          key: argsKey,
        })
      }
      if (seen) scanned.current = seen
      setError(undefined)
      setNow(Date.now())
    } catch (e) {
      if (mine === generation.current) setError(e)
    } finally {
      if (mine === generation.current) {
        inFlight.current = false
        if (queued.current) { queued.current = false; void load('refresh') }
        else setLoading(false)
      }
    }
  }, [api, learnEmpty])

  /**
   * One refresh per window of events (`refreshDelay`: 500 ms, 3 s for a scan),
   * and none while the page is hidden: a hidden page refreshes once when it shows again.
   */
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const missed = useRef(false)
  const requestRefresh = useCallback(() => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') { missed.current = true; return }
    if (refreshTimer.current !== undefined) return
    refreshTimer.current = setTimeout(() => {
      refreshTimer.current = undefined
      bumpVersion()
      void load('refresh')
    }, refreshDelay(current.current.filters))
  }, [load, bumpVersion])
  useEffect(() => () => { clearTimeout(refreshTimer.current); refreshTimer.current = undefined }, [])

  const loadMore = async () => {
    const before = current.current.data
    if (!before?.next || more) return
    // Lines of other filters (a filter change still loading) have no "next" for these.
    if (before.key !== JSON.stringify(argsOf(current.current.filters))) return
    const mine = generation.current
    setMore(true)
    try {
      const answer = await api.op<LogsListAnswer>('logs.list', { ...argsOf(current.current.filters), cursor: before.next })
      // A reload or filter change since makes this page stale.
      if (mine !== generation.current) return
      setData({ lines: merge(before.lines, answer.lines), next: answer.next, hasMore: answer.has_more, partial: answer.partial === true, hidden: before.hidden || answer.hidden === true, skipped: before.skipped + answer.skipped, source: answer.source, pages: before.pages + 1, key: before.key })
    } catch (e) {
      if (mine === generation.current) setError(e)
    } finally { setMore(false) }
  }

  useEffect(() => { void load('replace') }, [load, filters])
  const lastRefresh = useRef(refreshKey)
  useEffect(() => {
    if (lastRefresh.current !== refreshKey) { lastRefresh.current = refreshKey; bumpVersion(); void load('refresh') }
  }, [load, refreshKey, bumpVersion])
  // The search box settles before it filters.
  useEffect(() => {
    if (search === filters.project) return
    const id = setTimeout(() => setFilters((f) => ({ ...f, project: search })), 300)
    return () => clearTimeout(id)
  }, [search, filters.project])
  useEffect(() => {
    const refresh = () => { requestRefresh() }
    const shown = () => { if (document.visibilityState !== 'hidden' && missed.current) { missed.current = false; requestRefresh() } }
    // The request this page opened with was read in the first render; it is consumed now.
    takeLogsRequest()
    const offs = [
      api.onEvent(LOGS_EVENT, refresh),
      api.onEvent('connection', (e) => { if ((e.data as { connected?: boolean } | undefined)?.connected) refresh() }),
      onLogsRequest(() => { const r = takeLogsRequest(); if (r) { setFilters(fromRequest(r)); setSearch('') } }),
    ]
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', shown)
    const tick = setInterval(() => setNow(Date.now()), 30_000)
    return () => {
      for (const off of offs) off()
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', shown)
      clearInterval(tick)
    }
  }, [api, requestRefresh])
  const base = useMemo(() => (data?.lines ?? []).filter((line) => filters.outcome !== 'refused' || line.outcome !== 'ok'), [data, filters.outcome])
  /**
   * The rail and the family chips count the loaded calls. While a caller or an
   * operation is chosen the log is read filtered, so they keep the counts from
   * the last read without that choice (else every other caller would read 0).
   */
  const overview = useRef<{ rail: CallerEntry[], families: FamilyCount[] }>({ rail: [], families: [] })
  const counted = useMemo(() => showBackground ? base : base.filter((line) => !isBackground(line)), [base, showBackground])
  if (data && !filters.by && filters.op === 'all') overview.current = { ...overview.current, rail: railOf(base) }
  // the chosen caller counts what is loaded for it now (Load older adds to it); lines of other filters never count
  else if (data && filters.by && filters.op === 'all' && data.key === JSON.stringify(argsOf(filters))) overview.current = { ...overview.current, rail: railWith(overview.current.rail, base, rootOfFilter(filters.by)) }
  if (data && filters.op === 'all') overview.current = { ...overview.current, families: familiesOf(counted) }
  /** The call rows on screen, one per call, newest first (detail ↑/↓ walks these). */
  const shown = counted
  const hidden = base.length - counted.length
  /** What the list area shows: rows, or which empty state (a page of only hidden background reads is not "no calls"). */
  const state = data ? listState({ shown: shown.length, hidden: hidden > 0 || data.hidden, hasMore: !!data.next && data.hasMore }) : undefined
  const background = useMemo(() => base.filter(isBackground).length, [base])
  /**
   * A refused call's likely cause: LayerFS's log records only the outcome code, so it is
   * read from the Stores' state now (`cause.ts`). The Storage view is read only while a
   * refused call is loaded, shared with Storage's own read, and again on its events.
   */
  const anyRefused = useMemo(() => base.some((line) => line.outcome !== 'ok'), [base])
  const storage = useQuery(() => api.call<StorageView>('GET', '/api/storage', undefined, { share: true }), [api], { cache: 'GET /api/storage', enabled: anyRefused })
  useHostEvents(api, ['storage', 'storage-changed', 'machine-progress', 'layerfs-availability', 'connection'], storage.reload, { coalesceMs: 1_000 })
  const localeRevision = useLocaleRevision()
  const causeOf = useMemo(() => {
    const st = storageT()
    const stores = storage.data?.stores
    const kept = new Map<string, FailureCause | undefined>()
    return (line: LabeledLine): FailureCause | undefined => {
      if (line.outcome === 'ok') return undefined
      const key = line.argv.join('\u0000')
      if (!kept.has(key)) kept.set(key, failureCause(line, stores, st))
      return kept.get(key)
    }
    // `localeRevision`: Storage's words follow a language switch.
  }, [storage.data, localeRevision])
  /** Identical refused calls in the last 10 minutes ("4 failures like this"). */
  const repeats = useMemo(() => recentFailures(base, now), [base, now])
  const set = (patch: Partial<Filters>) => setFilters((f) => ({ ...f, ...patch }))
  const detailIndex = detail === undefined ? -1 : shown.findIndex((line) => lineKey(line) === detail)
  const detailLine = detailIndex >= 0 ? shown[detailIndex] : undefined
  const labels = useMemo(() => refusalLabels(t), [t])
  /** Back on the table after the detail closes or moves: focus the row it showed. */
  const focusRow = (key: string | undefined) => {
    if (key === undefined) return
    requestAnimationFrame(() => {
      const row = [...(tbody.current?.querySelectorAll<HTMLElement>('tr[data-key]') ?? [])].find((el) => el.dataset.key === key)
      row?.focus({ preventScroll: false })
    })
  }
  // A detail whose line is gone (a filter change, Reset) closes instead of reopening later.
  useEffect(() => { if (detail !== undefined && data && detailIndex < 0) setDetail(undefined) }, [detail, data, detailIndex])
  const closeDetail = () => { const key = detail; setDetail(undefined); focusRow(key) }
  // Arrow keys move focus between rows.
  const onRowKey = (e: KeyboardEvent<HTMLTableRowElement>, key: string) => {
    if (e.target !== e.currentTarget || e.altKey || e.ctrlKey || e.metaKey) return
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setDetail(key); return }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    const row = e.key === 'ArrowDown' ? e.currentTarget.nextElementSibling : e.currentTarget.previousElementSibling
    if (row instanceof HTMLElement) { e.preventDefault(); row.focus() }
  }
  /** Filters other than Writes only (and the tag, which has its own empty state). */
  const filtered = filters.project.trim() !== '' || filters.op !== 'all' || filters.client !== 'all' || filters.outcome !== 'all'
  useEffect(() => {
    if (!data) return
    const args = argsOf(filters)
    const unfiltered = Object.keys(args).every((k) => k === 'limit') && filters.outcome === 'all'
    const stale = logEmpty.version !== logVersion
    const action = emptyAction({ lines: data.lines.length, hasMore: data.hasMore, unfiltered, tag: !!filters.tag || !!filters.by, known: logEmpty.value, stale })
    if (action === 'nonempty' || action === 'empty') {
      const value = action === 'empty'
      if (stale || logEmpty.value !== value) learnEmpty(logVersion, value)
      return
    }
    if (action !== 'probe' || askedEmpty.current >= logVersion) return
    const version = logVersion
    askedEmpty.current = version
    // The answer is about the log at this version: it is kept even when the view moved on.
    api.op<LogsListAnswer>('logs.list', { limit: 1 })
      .then((answer) => learnEmpty(version, answer.lines.length === 0 && !answer.has_more))
      .catch(() => learnEmpty(version, undefined))
  }, [api, data, filters, logEmpty, logVersion, learnEmpty])

  const reset = async () => {
    const answer = await api.op<LogsResetAnswer>('logs.reset', {})
    setRemoved(answer.removed)
    bumpVersion()
    await load('replace')
  }

  const clientOptions = useMemo(() => [
    { value: 'all', label: t('clientAll') }, { value: 'cli', label: 'Cli' }, { value: 'node', label: 'Node' }, { value: 'python', label: 'Python' }, { value: 'rust', label: 'Rust' },
  ], [t])

  return (
    <Page label={t('title')}>
      <PageHead title={t('title')}
        intro={<BrandLine t={t} />}
        actions={(
          <>
            <Button variant="ghost" size="sm" className={css.headerAction} icon={<IconRefreshOutlineRegular size={14} />} disabled={loading} onClick={() => { void load('replace') }}>{t('refresh')}</Button>
            <Button variant="outline" size="sm" className={css.headerAction} disabled={!data || logEmpty.value === true} onClick={() => setConfirming(true)}>{t('reset')}</Button>
          </>
        )} />
      <HarnessOfflineNote api={api} t={t} />
      {removed !== undefined && <p className={css.note} role="status">{t('resetDone', { n: removed })}</p>}

      {/* the filter row and the kind chips are one toolbar, close to the head and the table */}
      <div className={css.toolbar}>
      <div className={css.filters} role="group" aria-label={t('filters')}>
        <PageSearch>
          <Input className={css.search} icon={<IconSearchOutlineRegular size={14} />} placeholder={t('searchProject')} aria-label={t('searchProject')}
            value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape' && search) { e.preventDefault(); setSearch('') } }} />
        </PageSearch>
        <MenuSelect value={filters.client} label={t('client')} options={clientOptions} onChange={(client) => set({ client: client as ClientChoice })} className={css.clientSelect} />
        <SegmentedControl<OutcomeChoice> id="lfs-logs-outcome" value={filters.outcome} label={t('outcome')} onChange={(outcome) => set({ outcome })}
          options={[{ value: 'all', label: t('outcomeAll') }, { value: 'ok', label: t('outcomeOk') }, { value: 'refused', label: t('outcomeRefused') }]} />
        <Checkbox className={css.writesOnly} checked={filters.writes} onChange={(writes) => set({ writes })} label={t('writesOnly')} />
        {/* the background reads: one count that toggles them (hidden, or shown greyed) */}
        {background > 0 || showBackground || data?.hidden ? (
          <button type="button" className={css.bgToggle} aria-pressed={showBackground} title={t('showBackgroundTip')} onClick={() => setShowBackground(!showBackground)}>
            {/* the host left a caller's background reads out (`background: false`): no count here */}
            {showBackground ? t('backgroundShown', { n: background }) : background > 0 ? t('backgroundHidden', { n: background }) : t('backgroundHiddenSome')}
          </button>
        ) : null}
        {filters.tag && <TagChip t={t} tag={filters.tag} onClear={() => set({ tag: undefined })} />}
        {filters.by && <TagChip t={t} tag={filters.by} onClear={() => set({ by: undefined })} />}
      </div>
      <FamilyChips families={overview.current.families} op={filters.op} label={t('op')} t={t} onChange={(op) => set({ op })} />
      </div>

      <div className={css.workArea}>
      <div className={css.workLayout}>
      <CallerRail entries={overview.current.rail} selected={rootOfFilter(filters.by)} t={t} onSelect={(by) => set({ by, tag: undefined })} />
      <div className={css.workMain}>
      {error !== undefined && !data && <LoadError title={t('loadFailed')} error={error} labels={refusalLabels(t)} retryLabel={t('retry')} onRetry={() => { void load('replace') }} />}
      {error !== undefined && data && <Refusal error={error} labels={refusalLabels(t)} compact />}
      {!data && loading && error === undefined && <HarnessBrandLoading t={t} label={t('loading')} />}
      {data && (state === 'onlyBackground' || state === 'notYet' ? (
        <Empty title={state === 'onlyBackground' ? t('emptyBackground') : t('emptyNotYet')}>
          <span className={css.emptyActions}>
            {state === 'onlyBackground' && <LinkButton onClick={() => setShowBackground(true)}>{t('showBackground')}</LinkButton>}
            {data.next && data.hasMore && <Button variant="outline" size="sm" disabled={more} aria-busy={more} onClick={() => { void loadMore() }}>{more ? t('loadingMore') : t('more')}</Button>}
          </span>
        </Empty>
      ) : state === 'empty' ? (
        filters.tag ? <Empty title={t('emptyTag')} />
          : filtered ? <Empty title={t('emptyFiltered')} />
            : filters.writes && logEmpty.value !== true ? (
              <Empty title={t('emptyWrites')}>
                <LinkButton onClick={() => set({ writes: false })}>{t('showReads')}</LinkButton>
              </Empty>
            ) : <Empty title={t('empty')}><HarnessBrandEmpty t={t} /></Empty>
      ) : (
        <div className={css.tableCard}>
          <table role="table" className={css.table} aria-busy={loading || more} aria-label={t('tableLabel')}>
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader" className={css.wTime}>{t('colTime')}</th>
                <th role="columnheader" className={css.wClient}>{t('colClient')}</th>
                <th role="columnheader">{t('colCommand')}</th>
                <th role="columnheader" className={css.wOutcome}>{t('colOutcome')}</th>
                <th role="columnheader" className={clsx(css.wMs, css.num)}>{t('colMs')}</th>
                <th role="columnheader" className={css.wSaved}>{t('colSaved')}</th>
                <th role="columnheader" className={css.wCaller}>{t('colCaller')}</th>
              </tr>
            </thead>
            <tbody role="rowgroup" ref={tbody}>
              {shown.map((line) => {
                const key = lineKey(line)
                return <Row key={key} rowKey={key} api={api} t={t} line={line} now={now} detailOpen={detail !== undefined} background={showBackground && isBackground(line)}
                  cause={causeOf(line)} repeats={line.outcome === 'ok' ? 0 : repeats.get(failureKey(line)) ?? 0}
                  onOpen={() => setDetail(key)} onKeyDown={(e) => onRowKey(e, key)} onCaller={(by) => set({ by, tag: undefined })} />
              })}
            </tbody>
          </table>
          <div className={css.moreRow}>
            {data.partial && <p className={css.note} role="status">{t('partialScan')}</p>}
            {data.next && data.hasMore
              ? <Button variant="outline" size="sm" disabled={more} aria-busy={more} onClick={() => { void loadMore() }}>{more ? t('loadingMore') : t('more')}</Button>
              : <p className={css.note}>{t('allLoaded')}</p>}
            {data.skipped > 0 && <p className={css.note}>{t('skipped', { n: data.skipped })}</p>}
          </div>
        </div>
      ))}
      </div>
      </div>
      </div>

      <CallDetail api={api} t={t} line={detailLine} labels={labels} onClose={closeDetail}
        cause={detailLine ? causeOf(detailLine) : undefined} repeats={detailLine && detailLine.outcome !== 'ok' ? repeats.get(failureKey(detailLine)) ?? 0 : 0}
        onCalls={(filter) => { setDetail(undefined); openLogs(api, filter) }}
        nav={{
          index: detailIndex,
          total: shown.length,
          prev: detailIndex > 0 ? () => setDetail(lineKey(shown[detailIndex - 1]!)) : undefined,
          next: detailIndex >= 0 && detailIndex < shown.length - 1 ? () => setDetail(lineKey(shown[detailIndex + 1]!)) : undefined,
        }} />

      {confirming ? (
        <ConfirmDialog
          onClose={() => setConfirming(false)}
          title={t('confirmReset')}
          body={t('confirmResetLayerfs')}
          action={t('resetAction')}
          labels={{ cancel: t('cancel'), close: t('close'), refusal: labels }}
          run={reset}
        />
      ) : null}
    </Page>
  )
}

/** The outside filter, removable. */
/** What a tag or caller filter holds, in words: a caller as the table shows it (its id, without the `_` that takes in its forks and subagents), one call, else the filter. */
export function tagWords(tag: string, t: LogsT): string {
  const root = rootOfFilter(tag)
  // A DSH session reads as its short id, without DSH's `session-` prefix (docs/guide/logs.md, Tag chip).
  const session = root ? parseDshCaller(root) : undefined
  if (session) return t('tagSession', { id: compactSessionId(session.root).slice(0, 12) || session.root })
  if (root && whoOf(root) !== 'other') return root
  const receipt = receiptOfTag(tag)
  return receipt ? t('tagCall', { id: receipt.slice(0, 8) }) : tag
}

function TagChip({ t, tag, onClear }: { t: LogsT, tag: string, onClear: () => void }): ReactNode {
  const what = tagWords(tag, t)
  return (
    <span className={css.chip} title={tag}>
      <span className={css.chipLabel}>{t('tagFilter', { what })}</span>
      <button type="button" className={css.chipClear} aria-label={t('clearTag')} title={t('clearTag')} onClick={onClear}>
        <IconCloseOutlineRegular size={12} />
      </button>
    </span>
  )
}

/** Clicks on the row's own controls, or ending a text selection, do not open the detail. */
function opensDetail(e: MouseEvent<HTMLTableRowElement>): boolean {
  if ((e.target as HTMLElement).closest('button, a, input, [role=tooltip]')) return false
  const selection = window.getSelection()
  return !(selection && !selection.isCollapsed && e.currentTarget.contains(selection.anchorNode))
}

function Row({ api, t, line, now, rowKey, detailOpen, background = false, onOpen, onKeyDown, onCaller, cause, repeats = 0 }: {
  /** A refused call's likely cause (`failureCause`): a short line under the command, the tip on the outcome. */
  cause?: FailureCause | undefined
  /** Identical refused calls in the last 10 minutes (shown from 2). */
  repeats?: number
  api: LayerfsApi
  t: LogsT
  line: LabeledLine
  now: number
  rowKey: string
  detailOpen: boolean
  onOpen: () => void
  onKeyDown: (e: KeyboardEvent<HTMLTableRowElement>) => void
  /** Filters the log to this line's caller. */
  onCaller: (caller: string) => void
  /** A background read (greyed). */
  background?: boolean
}): ReactNode {
  const parts = commandParts(line.argv)
  const ok = line.outcome === 'ok'
  const version = line.commit ?? line.layer
  const [focused, setFocused] = useState(false)
  const popoverId = useId()
  const claim = cause?.claim
  const outcomeTip = ok ? undefined : [
    line.outcome,
    claim && cause?.store ? t('causeTip', { store: cause.store, state: claim.state }) : t('causeUnknownTip'),
    repeats > 1 ? t('repeats', { n: repeats }) : undefined,
  ].filter(Boolean).join(' · ')
  const brand = harnessBrandOfLine(line)
  return (
    <tr role="row" className={clsx(css.row, background && css.backgroundRow)} tabIndex={0} data-key={rowKey} data-background={background || undefined} aria-describedby={focused ? popoverId : undefined}
      onClick={(e) => { if (opensDetail(e)) onOpen() }} onKeyDown={onKeyDown}
      onFocus={(e) => { if (e.target === e.currentTarget && e.currentTarget.matches(':focus-visible')) setFocused(true) }}
      onBlur={(e) => { if (e.target === e.currentTarget) setFocused(false) }}>
      <td role="cell">
        <Tooltip label={absoluteTime(line.at)} side="top" portal delayMs={400}>
          <span className={css.time}>{rowTime(line.at, now, t)}</span>
        </Tooltip>
      </td>
      <td role="cell" className={clsx(css.muted, css.wClient)}>{line.client}</td>
      <td role="cell" className={css.commandCell}>
        <CommandCell parts={parts} focusOpen={focused} popoverId={popoverId} disabled={detailOpen} />
        <HarnessCallContext brand={brand} t={t} compact className={css.harnessLine} />
        {claim && cause?.store && (() => {
          const text = t('causeShort', { store: cause.store, state: claim.why ? `${claim.state} — ${claim.why}` : claim.state })
          return <span className={css.causeLine} data-cause="" title={text}>{text}</span>
        })()}
      </td>
      <td role="cell" title={outcomeTip}>
        {ok ? <StateChip tone="success" dot label={t('outcomeOk')} className={css.ok} /> : <Tag tone="danger" className={clsx(css.tag, css.codeTag)}>{line.outcome}</Tag>}
        {repeats > 1 && <span className={css.repeatCount} title={t('repeats', { n: repeats })}>{t('repeatsShort', { n: repeats })}</span>}
      </td>
      <td role="cell" className={clsx(css.num, css.duration)}>{duration(line.ms, t)}</td>
      <td role="cell" className={clsx(css.saved, css.wSaved)} data-empty={version ? undefined : ''}>
        {version ? <>{line.kind && <span className={css.kind} title={line.kind}>{kindWords(line.kind, t)}</span>}<code className={css.hex} title={version}>{shortHex(version)}</code></> : <span className={css.muted}>—</span>}
      </td>
      {/* Who made the call, as its short id (`shortCaller`; the full LAYERFS_CALLER id is in the tooltip),
          the same as the rail; a press filters the log to it. A DSH session's title is in the tooltip, and the
          call's detail opens the session. Lines from before caller recording have none. */}
      <td role="cell" className={css.callerCell} data-empty={line.caller ? undefined : ''}>
        {line.caller
          ? <LinkButton className={css.caller} title={t('callerFilter', { caller: line.dsh?.title ? `${line.caller} · ${line.dsh.title}` : line.caller })} onClick={() => onCaller(line.caller!)}>{shortCaller(line.caller)}</LinkButton>
          : <span className={css.muted}>—</span>}
      </td>
    </tr>
  )
}
