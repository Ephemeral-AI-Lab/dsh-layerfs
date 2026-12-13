/**
 * The project table, shared by Home › Projects (ProjectTable) and a Store's
 * Projects tab (StoreProjects.tsx, through ProjectGrid). A row per project:
 * the LayerFS mark, its name (with "N running" while Workspaces of it are in running Sandboxes,
 * and on Home a dot when its Store needs you) over its newest Commit as one
 * line; then on Home its Store; its sessions; its Workspaces; when a session
 * of it last changed (the default order, held still while sessions run);
 * when it last committed; its
 * Commits; its Branches; and its size (on a Store's page with a thin bar for
 * its share of that Store). A row (or its name) opens the project's page;
 * its sessions count opens it too, and its Workspaces count opens its only
 * Workspace in its Sandbox.
 * Sessions belong to the project; a Sandbox to none: the project's Workspaces
 * are the ones whose own record names it, in whichever Sandbox they are mounted.
 *
 * Reads: the figures and newest Commit from each Store's projects answer
 * (`/api/stores/<store>/projects`, one read per Store, polled while a ledger
 * is still counting); on Home the size from the size route the finder sorts
 * by; each row's session count from the local session list (no Store walk),
 * reread on session events, coalesced.
 */
import { useContext, useEffect, useRef, useState, type MouseEvent, type MutableRefObject, type ReactNode } from 'react'
import clsx from 'clsx'
import { IconChevronRightOutlineRegular, IconDownloadOutlineRegular, IconTrashOutlineRegular, MenuItemButton } from '@deepseek-ai/dsh-client-ui-primitives'
import { ExportCell } from '../exports/Export.tsx'
import { ExportDialog } from '../exports/ExportDialog.tsx'
import { ago, bytes, when } from '../files/format.ts'
import type { Translate } from '../files/types.ts'
import { shortSandbox, type AvailableView, type MachineInfo } from '../machines/model.ts'
import { sandboxRuns } from '../machines/stats.ts'
import { runsOn } from '../projects/setup/model.ts'
import { isHostName } from '../../shared/host-machine.ts'
import { type ProjectSession } from '../projects/hooks.ts'
import { FixAction, FixContext, MoreMenu, resolveFix } from '../ui/index.tsx'
import { useDeferredQuery } from '../ui/use-query.ts'
import { useUserFlip } from '../ui/user-flip.ts'
import { enc, type LayerfsApi } from '../api.ts'
import { LayerfsGlyph } from '../overview/glyph.tsx'
import type { TabId } from './tabs.ts'
import type { StorageKey, StorageT } from './locale.ts'
import { useHostEvents, useRunningSessions } from './hooks.ts'
import { runningCount } from './project-sessions.ts'
import { StoreGlyph, refusalLabels } from './parts.tsx'
import { Signal } from './Signal.tsx'
import { JobLine, mountsOfProject, storeTrouble, troubleAction, type Place, type ProjectMount, type Trouble } from './HomeCards.tsx'
import { doingWords, stopStorageJob } from './model.ts'
import { keepSessionList, knownSessionList } from './session-cache.ts'
import { byActivity, newest } from '../ui/activity-order.ts'
import { arrivedClass, useArrived } from '../ui/motion-kit.tsx'
import { countedSessions, lastSessionOf, projectMatches, sessionOrder, sizeCacheKey, type ProjectSize } from './project-list.ts'
import { commitLine, commitsOf, projectRowSize, sizeText as sizeWords, stillCounting, type ProjectOrder, type StoreProject, type StoreProjectsView } from './store-page.ts'
import type { StorageJob, StorageView, StoreRow } from './types.ts'
import css from './ProjectTable.module.css'

/** While a Store's ledgers are still on their first read, its projects answer is asked again this often. */
const COUNTING_POLL_MS = 2000

/** A row while its Store's answer is not in yet: the name, no figures. */
export const placeholderProject = (name: string): StoreProject => ({ name, created: null, totals: null, last: null, files: null, partial: true, building: null, error: null })

/** One row of the shared table. */
export interface GridRow {
  /** `store/project` */
  key: string
  store: { name: string, kind: string, state?: string | null }
  /** The machines its Store runs on (Home): a SQLite Store's one, a PostgreSQL Store's attached ones. */
  machines?: readonly { name: string, platform: string, label: string, os?: 'mac' | 'linux' | 'pc' | undefined }[]
  p: StoreProject
  /** The Workspaces mounted from it (HomeCards mountsOfProject), those in running Sandboxes first. */
  mounts: readonly ProjectMount[]
  /** Its share of its Store's bytes (a Store's page), for the bar under its size. */
  share?: number | null
  /** Its Store's trouble (Home), as a dot beside the name. */
  trouble?: Trouble | null
  job?: StorageJob | undefined
  /** Read the size from the size route (Home, which the finder sorts by): alone in its Store or not. */
  sizeRoute?: boolean | undefined
  /** Its sessions in this DSH (useSessionLists), or null before the first answer. */
  sessions: readonly ProjectSession[] | null
}

/** The figure columns after Activity: each stacks two values, and sorts by the first (a Store's page). */
const COLUMNS: readonly { order: ProjectOrder, label: StorageKey, cls: string, title?: StorageKey }[] = [
  { order: 'recent', label: 'ptUpdated', cls: 'colUpdated' },
  { order: 'commits', label: 'ptHistory', cls: 'colHistory' },
  { order: 'size', label: 'spColSize', cls: 'colSize' },
]

/**
 * The shared table. `showStore` adds the Store column (Home); `order` and
 * `onOrder` make the figure headings sort (a Store's page; Home sorts with
 * its finder). `onOpen` opens a page by its id (a Store, a Sandbox, a
 * project); `onRemove` adds Delete to a row's menu.
 */
/** Open a Workspace in its Sandbox (Home wires it to the Sandbox page's Workspaces tab, on that Workspace). */
export type OpenWorkspace = (m: ProjectMount) => void

export function ProjectGrid({ api, t, now, rows, label, showStore, order, onOrder: orderBy, fleet, place, tick, onOpen, onOpenWorkspace, onRemove: remove, onRestart, flip: flipHandle }: {
  api: LayerfsApi, t: StorageT, now: number, rows: readonly GridRow[], label: string
  showStore: boolean
  /** Set to the rows' list move, for a search or sort above the table (ProjectFinder). */
  flip?: MutableRefObject<(() => void) | null> | undefined
  order?: ProjectOrder | undefined, onOrder?: ((order: ProjectOrder) => void) | undefined
  fleet: AvailableView | null, place: Place, tick: number
  onOpen: (id: TabId) => void
  onRemove?: ((store: string, project: string) => void) | undefined
  onRestart?: ((m: MachineInfo) => Promise<unknown>) | undefined
  onOpenWorkspace?: OpenWorkspace | undefined
}): ReactNode {
  // rows move to their new places only after the user's sort, search or delete (ui/user-flip.ts)
  const table = useRef<HTMLDivElement>(null)
  const flip = useUserFlip(table, rows.map((r) => r.key), { attr: 'data-project' })
  const arrived = useArrived(rows.map((r) => r.key))
  if (flipHandle) flipHandle.current = flip.arm
  const onOrder = orderBy && ((o: ProjectOrder) => { flip.arm(); orderBy(o) })
  const onRemove = remove && ((store: string, project: string) => { flip.expectGone(`${store}/${project}`); remove(store, project) })
  const heading = (c: typeof COLUMNS[number]) => {
    const text = t(c.label)
    const title = c.title ? t(c.title) : undefined
    if (!onOrder) return <span key={c.order} role="columnheader" className={clsx(css.num, css[c.cls])} title={title}>{text}</span>
    return (
      <span key={c.order} role="columnheader" className={clsx(css.num, css[c.cls])}>
        <button type="button" className={css.sort} data-active={order === c.order || undefined} aria-pressed={order === c.order}
          title={[t('spSortBy', { column: text }), title].filter(Boolean).join(' · ')} onClick={() => onOrder(c.order)}>{text}</button>
      </span>
    )
  }
  return (
    <div className={css.frame}>
      <div className={css.card}>
        <div ref={table} className={css.table} role="table" aria-label={label} data-store-column={showStore || undefined}>
          <div className={clsx(css.row, css.head)} role="row">
            <span role="columnheader">
              {onOrder
                ? <button type="button" className={css.sort} data-active={order === 'name' || undefined} aria-pressed={order === 'name'}
                    title={t('spSortBy', { column: t('ptProject') })} onClick={() => onOrder('name')}>{t('ptProject')}</button>
                : t('ptProject')}
            </span>
            {showStore ? <span role="columnheader" className={css.colWhere}>{t('ptWhere')}</span> : null}
            <span role="columnheader" className={clsx(css.num, css.colActivity)}>{t('ptActivity')}</span>
            {COLUMNS.map(heading)}
            <span role="columnheader" aria-hidden="true" />
          </div>
          {rows.map((r) => (
            <ProjectRow key={r.key} api={api} r={r} t={t} now={now} tick={tick} showStore={showStore}
              fleet={fleet} place={place}
              onOpen={onOpen} onOpenWorkspace={onOpenWorkspace} onRemove={onRemove} onRestart={onRestart} arrived={arrived.has(r.key)} />
            ))}
        </div>
      </div>
    </div>
  )
}

/** Each Store's projects answer, read one Store at a time as it lands (kept across remounts), polled while counting. */
const storeAnswers = new Map<string, StoreProjectsView>()
function useStoresProjects(api: LayerfsApi, names: readonly string[], tick: number): ReadonlyMap<string, StoreProjectsView> {
  const [answers, setAnswers] = useState<ReadonlyMap<string, StoreProjectsView>>(() => new Map(names.flatMap((n) => (storeAnswers.has(n) ? [[n, storeAnswers.get(n)!] as const] : []))))
  const [poll, setPoll] = useState(0)
  const key = names.join('\n')
  // one read per Store at a time; a refresh asked for while one runs queues one more after it (never dropped)
  const running = useRef(new Set<string>())
  const again = useRef(new Set<string>())
  const live = useRef(true)
  useEffect(() => () => { live.current = false }, [])
  useEffect(() => {
    live.current = true
    const read = (name: string) => {
      if (running.current.has(name)) { again.current.add(name); return }
      running.current.add(name)
      void api.call<StoreProjectsView>('GET', `/api/stores/${enc(name)}/projects`).then((view) => {
        storeAnswers.set(name, view)
        if (live.current) setAnswers((all) => new Map(all).set(name, view))
      }, () => {}).finally(() => {
        running.current.delete(name)
        if (again.current.delete(name)) read(name)
      })
    }
    for (const name of names) read(name)
  }, [api, key, tick, poll])
  const counting = [...answers.values()].some((v) => v.projects.some(stillCounting))
  useEffect(() => {
    if (!counting) return
    const timer = setTimeout(() => setPoll((n) => n + 1), COUNTING_POLL_MS)
    return () => clearTimeout(timer)
  }, [counting, answers])
  return answers
}

/**
 * Each project's sessions in this DSH (`sessions.list`, local only: no Store
 * walk), read once per key and again after each burst of session events
 * (coalesced). `ready` once every key has answered (or failed) once.
 */
export function useSessionLists(api: LayerfsApi, keys: readonly string[]): { lists: ReadonlyMap<string, readonly ProjectSession[]>, ready: boolean } {
  const [lists, setLists] = useState<ReadonlyMap<string, readonly ProjectSession[]>>(() => new Map(keys.flatMap((k) => {
    const known = knownSessionList(k)
    return known ? [[k, known] as const] : []
  })))
  const [answered, setAnswered] = useState<ReadonlySet<string>>(() => new Set(keys.filter((k) => knownSessionList(k) !== undefined)))
  const [tick, setTick] = useState(0)
  useHostEvents(api, ['layerfs-session', 'layerfs-workspaces-changed', 'connection'], () => setTick((n) => n + 1), { coalesceMs: 2_000 })
  const sig = keys.join('\n')
  // one read per key at a time; a refresh asked for while one runs queues one more after it (never dropped)
  const running = useRef(new Set<string>())
  const again = useRef(new Set<string>())
  const live = useRef(true)
  useEffect(() => () => { live.current = false }, [])
  useEffect(() => {
    live.current = true
    const read = (key: string) => {
      if (running.current.has(key)) { again.current.add(key); return }
      running.current.add(key)
      void api.op<{ sessions: ProjectSession[] }>('sessions.list', { project: key, localOnly: true }, { share: true }).then((value) => {
        const rows = value?.sessions ?? []
        keepSessionList(key, rows)
        if (live.current) setLists((all) => new Map(all).set(key, rows))
      }, () => {}).finally(() => {
        running.current.delete(key)
        if (live.current) setAnswered((all) => (all.has(key) ? all : new Set(all).add(key)))
        if (again.current.delete(key)) read(key)
      })
    }
    for (const key of keys) read(key)
  }, [api, sig, tick])
  return { lists, ready: keys.every((k) => answered.has(k)) }
}

/** The Last session orders worked out, per table, kept across remounts. */
const sessionOrders = new Map<string, { sig: string, reset: number, order: readonly string[] }>()

/**
 * The Last session order for one table (`scope`), worked out once the session
 * lists are all in, and then held: sessions writing at different speeds never
 * move a row. It is worked out again only when this order is picked, the
 * page's Refresh is pressed (`reset`), or the projects themselves change.
 * Null until the first one exists (the rows stay in their given order).
 */
export function useSessionOrder(scope: string, keys: readonly string[], sessions: { lists: ReadonlyMap<string, readonly ProjectSession[]>, ready: boolean }, active: boolean, reset: number): readonly string[] | null {
  const sig = [...keys].sort().join('\n')
  const [order, setOrder] = useState<readonly string[] | null>(() => {
    const kept = sessionOrders.get(scope)
    return kept && kept.sig === sig ? kept.order : null
  })
  const was = useRef(active)
  useEffect(() => {
    const picked = active && !was.current
    was.current = active
    if (!active || !sessions.ready) return
    const kept = sessionOrders.get(scope)
    if (!picked && kept && kept.sig === sig && kept.reset === reset) { if (order !== kept.order) setOrder(kept.order); return }
    const next = sessionOrder(keys, (k) => lastSessionOf(sessions.lists.get(k)))
    sessionOrders.set(scope, { sig, reset, order: next })
    setOrder(next)
  }, [scope, sig, active, sessions.ready, reset])
  return active ? order : null
}

/** Home › Projects: every Store's projects in the finder's order (project-list.ts: search, then Default / Size / Name). */
export function ProjectTable({ api, tick, query, flip, stores, view, fleet, t, now, jobs, place, onOpen, onOpenWorkspace, onRemove, onRestart }: {
  api: LayerfsApi
  /** The finder's handle on the rows' list move (ProjectFinder). */
  flip?: MutableRefObject<(() => void) | null> | undefined
  /** The search and sort above the table (project-list.ts); `frozen` is the Size order. */
  query: string
  /** Bumped by the Overview's refresh: each row reads again. */
  tick: number
  stores: readonly StoreRow[], view: StorageView, fleet: AvailableView | null, t: StorageT, now: number
  jobs: readonly StorageJob[], place: Place, onOpen: (id: TabId) => void
  /** Delete a project (the page's confirm dialog). */
  onRemove: (store: string, project: string) => void
  /** Start a machine's worker again (a Store whose machine does not answer). */
  onRestart?: (m: MachineInfo) => Promise<unknown>
  onOpenWorkspace?: OpenWorkspace | undefined
}): ReactNode {
  // The wide subgrid table is what the click otherwise waits for. Paint the
  // first card from the rows already computed (the Store view and any primed
  // sessions), then mount the table on the next frame; no blank skeleton.
  const [full, setFull] = useState(false)
  useEffect(() => {
    if (full) return
    // Two frames: the card paints in this one, the full table in the next.
    const frame = (fn: () => void): number => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(fn) : setTimeout(fn, 0) as unknown as number)
    const cancelFrame = (id: number): void => { if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(id); else clearTimeout(id as unknown as ReturnType<typeof setTimeout>) }
    let inner: number | undefined
    const outer = frame(() => { inner = frame(() => setFull(true)) })
    return () => { cancelFrame(outer); if (inner !== undefined) cancelFrame(inner) }
  }, [full])
  const sandboxes = fleet?.sandboxes ?? []
  const answers = useStoresProjects(api, stores.map((s) => s.name), tick)
  const keys = stores.flatMap((s) => s.projects.map((p) => `${s.name}/${p}`))
  const sessions = useSessionLists(api, keys)
  const projects = stores.flatMap(s => s.projects.filter(p => projectMatches(s.name, p, query))
    .map(p => ({ s, p, trouble: storeTrouble(s, view, t, place, fleet) })))
  if (projects.length === 0) {
    return (
      <div className={css.noMatch} role="status">
        <span>{t('ovNoMatch', { query: query.trim() })}</span>
      </div>
    )
  }
  const os = view.computer?.os
  const hostOs = os === 'linux' ? 'linux' as const : os === 'windows' || os === 'other' ? 'pc' as const : 'mac' as const
  const hostLabel = t(os === 'windows' ? 'ptHostPc' : os === 'linux' ? 'ptHostLinux' : 'ptHostMac')
  const machinesOf = (s: StoreRow) => runsOn(s).map((m) => isHostName(m)
    ? { name: m, platform: 'host', label: hostLabel, os: hostOs }
    : { name: m, platform: view.machines.find((x) => x.name === m)?.platform ?? m, label: m })
  const entries: GridRow[] = projects.map(({ s, p, trouble }) => ({
    key: `${s.name}/${p}`,
    store: { name: s.name, kind: s.kind, state: s.state },
    machines: machinesOf(s),
    p: answers.get(s.name)?.projects.find((x) => x.name === p) ?? placeholderProject(p),
    mounts: mountsOfProject(sandboxes, stores, s.name, p, sandboxRuns),
    trouble,
    job: jobs.find((j) => j.store === s.name && !j.ended),
    sizeRoute: true,
    sessions: sessions.lists.get(`${s.name}/${p}`) ?? null,
  }))
  const rows = byActivity(entries, r => newest(lastSessionOf(r.sessions), r.p.last?.time, r.p.created), r => r.key)
  const first = rows[0]
  if (!full && first) return <EarlyCard r={first} t={t} now={now} onOpen={onOpen} />
  return <ProjectGrid api={api} t={t} now={now} rows={rows} label={t('ovProjects')} showStore fleet={fleet} place={place} tick={tick}
    onOpen={onOpen} onOpenWorkspace={onOpenWorkspace} onRemove={onRemove} onRestart={onRestart} flip={flip} />
}

/** The first card's first paint: the fields this page already knows, in one line before the table's wide subgrid and its rows compile. The full table replaces it on the next frame. */
export function EarlyCard({ r, t, now, onOpen }: { r: GridRow, t: StorageT, now: number, onOpen: (id: TabId) => void }): ReactNode {
  const { key, p, store, trouble } = r
  const mounts = r.mounts ?? []
  // drafts are not counted, as in the full row
  const local = r.sessions ? countedSessions(r.sessions) : null
  const last = lastSessionOf(local)
  const line = p.last ? commitLine(p.last) : null
  return (
    <div className={css.earlyCard} data-project-card={p.name} data-project={key} data-early="" role="group" aria-label={p.name}>
      <button type="button" className={css.name} data-flip-open={`project:${key}`} onClick={() => onOpen(`project:${key}`)} title={t('ptOpenProject', { name: p.name })}>{p.name}</button>
      <span className={css.earlySep} aria-hidden="true">·</span>
      <button type="button" className={css.store} data-flip-open={`store:${store.name}`} title={store.name} onClick={() => onOpen(`store:${store.name}`)}>{store.name}</button>
      <span className={css.earlyFacts}>
        {local ? `${local.length} ${t('ptSessions')}` : '…'}
        {mounts.length ? ` · ${mounts.length === 1 ? t('ptWorkspacesOne') : t('ptWorkspacesN', { n: mounts.length })}` : ''}
        {last !== null ? <> · <span title={when(last)}>{ago(last, now, t as Translate)}</span></> : ''}
        {line?.message ? ` · ${line.message}` : p.totals ? '' : ` · ${t('spReading')}`}
        {trouble ? ` · ${trouble.reason}` : ''}
      </span>
    </div>
  )
}

/** Whether a click on the row came from one of its own controls (or a menu portalled out of it). */
/**
 * Where a project lives (Home): its Store's mark and name over the machine the
 * Store runs on. A PostgreSQL Store attached to several machines shows the
 * first with "+N", and the tip names them all. Each name opens its page.
 */
function WhereCell({ store, machines, t, onOpen }: { store: GridRow['store'], machines: NonNullable<GridRow['machines']>, t: StorageT, onOpen: (id: TabId) => void }): ReactNode {
  // one line (design spec 2026-12-11): the Store; the machines it runs on are its tip
  const tip = machines.length ? `${store.name} · ${t('ptRunsOn', { machines: machines.map((m) => m.label).join(', ') })}` : store.name
  return (
    <span role="cell" className={css.colWhere}>
      <button type="button" className={css.store} title={tip} onClick={() => onOpen(`store:${store.name}`)}>
        <StoreGlyph kind={store.kind} size={14} /><span className={css.ellipsis} data-flip-open={`store:${store.name}`}>{store.name}</span>
      </button>
    </span>
  )
}

/** A placeholder bar while a cell's value is read (never a dash that reads as "none"). */
function Pending({ t, width = 56 }: { t: StorageT, width?: number }): ReactNode {
  return <span className={css.pending} style={{ width }} role="img" aria-label={t('ptReadingCell')} />
}


/** The Workspace a row's chip opens: its only one, else its only running one; several: none (the project page lists them). */
function workspaceTarget(mounts: readonly ProjectMount[]): ProjectMount | null {
  if (mounts.length === 1) return mounts[0]!
  const running = mounts.filter((m) => sandboxRuns(m.sandbox))
  return running.length === 1 ? running[0]! : null
}

function fromControl(e: MouseEvent<HTMLElement>): boolean {
  const target = e.target as Element
  if (!e.currentTarget.contains(target)) return true
  return target.closest('button, a, input, select, [role="menu"], [role="menuitem"], [data-signal]') !== null
}

function ProjectRow({ api, r, t, now, tick, showStore, place, onOpen, onOpenWorkspace, onRemove, onRestart, arrived }: {
  /** It arrived after the table first drew: it fades in. */
  arrived?: boolean
  api: LayerfsApi, r: GridRow, t: StorageT, now: number, tick: number, showStore: boolean
  fleet: AvailableView | null, place: Place
  /** Opens a Workspace in its Sandbox (the Workspaces tab, on it). */
  onOpenWorkspace?: OpenWorkspace | undefined
  onOpen: (id: TabId) => void, onRemove?: ((store: string, project: string) => void) | undefined, onRestart?: ((m: MachineInfo) => Promise<unknown>) | undefined
}): ReactNode {
  const { key, p, store, trouble, job, share } = r
  const mounts = r.mounts ?? []
  const tt = t as Translate
  const routed = useProjectSize(api, key, tick, !!r.sizeRoute)
  const [exporting, setExporting] = useState(false)
  // drafts (an opened session with nothing sent) are not counted
  const local = r.sessions ? countedSessions(r.sessions) : null
  const lastSession = lastSessionOf(local)
  // agents running a turn now, as DSH's session catalog says 
  const isRunning = useRunningSessions(api)
  const active = local ? runningCount(local, isRunning) : 0
  const running = mounts.filter((m) => sandboxRuns(m.sandbox)).length
  const at = p.last?.time ?? null
  // a project whose history was not read (its Store broken, or a refusal): its figures are unknown, "—", never 0
  const unread = !!trouble?.store || !!p.error
  const totals = unread ? null : p.totals
  // the Size: the packed bytes it holds in its Store (projectRowSize), the same on every page
  const sized = unread ? null : rowSize(p, r.sizeRoute ? routed : null)
  const sizeText = sizeWords(sized, bytes)
  const sizeWaiting = r.sizeRoute ? routed.reading : false
  // its history is still being read: figures show a placeholder bar, not a dash
  const reading = !unread && !p.totals && !p.last
  // Updated: the newer of its last session and last commit, else when it was made
  const updated: { at: number, via: 'ptViaSession' | 'ptViaCommit' | 'ptViaCreated' } | null =
    lastSession !== null && (at === null || lastSession >= at) ? { at: lastSession, via: 'ptViaSession' }
      : at !== null ? { at, via: 'ptViaCommit' }
        : p.created !== null && !reading ? { at: p.created, via: 'ptViaCreated' } : null
  const openProject = () => onOpen(`project:${key}`)
  return (
    <div className={clsx(css.group, arrived && arrivedClass)} data-project={key} data-project-card={p.name} role="rowgroup" aria-label={p.name}>
      <div className={css.row} role="row" tabIndex={0} title={t('ptOpenProject', { name: p.name })}
        onClick={(e) => { if (!fromControl(e)) openProject() }}
        onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); openProject() } }}>
        <span className={css.identity} role="cell">
          <span className={css.mark} aria-hidden="true" data-flip-icon={`project:${key}`}><LayerfsGlyph size={20} /></span>
          <span className={css.main}>
            <span className={css.nameLine}>
              <button type="button" className={css.name} data-flip-open={`project:${key}`} onClick={openProject} title={t('ptOpenProject', { name: p.name })}>{p.name}</button>
              {trouble ? (
                <span data-signal>
                  <Signal dot state={trouble.state} title={trouble.reason} detail={trouble.detail}
                    action={troubleAction(trouble, t, onRestart)} />
                </span>
              ) : p.error ? <HistoryUnread error={p.error} t={t} /> : null}
            </span>
            <span className={css.phoneWhen} title={lastSession !== null ? when(lastSession) : undefined}>
              <span className={css.phoneWhenLabel}>{t('ptLastSession')}</span>
              <span className={css.phoneWhenValue}>{lastSession !== null ? ago(lastSession, now, tt) : local == null ? '…' : '—'}</span>
            </span>
          </span>
        </span>
        {showStore ? <WhereCell store={store} machines={r.machines ?? []} t={t} onOpen={onOpen} /> : null}
        {/* one line (design spec 2026-12-11): its sessions, else the Workspaces it is mounted as; the other count is the tip */}
        <span role="cell" className={clsx(css.num, css.colActivity)}>
          {local == null
            ? <Pending t={t} width={64} />
            : local.length === 0 && mounts.length
              ? (
                <button type="button" className={css.cellLink} onClick={() => { const m = workspaceTarget(mounts); if (m && onOpenWorkspace) onOpenWorkspace(m); else openProject() }}
                  title={[t('ptNoSessionsShort'), running > 0 ? t('ptRunning', { n: running }) : null, ...mounts.map((m) => [m.name, shortSandbox(m.sandbox.name), m.branch].filter(Boolean).join(' · ')), workspaceTarget(mounts) && onOpenWorkspace ? t('ptOpenWorkspaceTip') : null].filter(Boolean).join('\n')}>
                  <span>{mounts.length === 1 ? t('ptWorkspacesOne') : t('ptWorkspacesN', { n: mounts.length })}</span>
                </button>
              )
              : local.length === 0
                ? <span className={css.muted}>{t('ptNoSessionsShort')}</span>
                : (
                  <button type="button" className={css.cellLink} onClick={openProject}
                    title={[active > 0 ? t('ptSessionsActive', { n: local.length, active }) : null, mounts.length ? (mounts.length === 1 ? t('ptWorkspacesOne') : t('ptWorkspacesN', { n: mounts.length })) : null].filter(Boolean).join(' · ') || undefined}>
                    <span>{local.length === 1 ? t('ptSessionsOne') : t('ptSessionsN', { n: local.length.toLocaleString() })}</span>
                  </button>
                )}
        </span>
        <span role="cell" className={clsx(css.num, css.colUpdated)} title={updated ? `${when(updated.at)} · ${t(updated.via)}` : undefined}>
          {updated
            ? <span>{ago(updated.at, now, tt)}</span>
            : reading || local == null ? <Pending t={t} width={60} /> : <span className={css.muted}>—</span>}
        </span>
        <span role="cell" className={clsx(css.num, css.colHistory)}
          title={totals ? (totals.branches === 1 ? t('ptBranchesOne') : t('ptBranchesN', { n: totals.branches.toLocaleString() })) : undefined}>
          {totals
            // every Commit (the Init and publications too); every Branch in the tip: the Store page's History counts the same
            ? <span className={clsx(commitsOf(totals) === 0 && css.muted)}>{commitsWords(commitsOf(totals) ?? 0, t)}</span>
            : reading ? <Pending t={t} width={68} /> : <span className={css.muted}>—</span>}
        </span>
        <span role="cell" className={clsx(css.num, css.colSize)}
          title={share != null ? t('spShareOfStore', { n: share < 0.01 && share > 0 ? '<1' : String(Math.round(share * 100)) }) : t(sized?.estimate ? 'ovSizeTitle' : 'ovSizeTitleAlone')}>
          <ExportCell api={api} t={tt} project={key}>
            {sizeText === null && !unread && (reading || sizeWaiting)
              ? <Pending t={t} width={44} />
              : <span className={clsx(sizeText === null && css.muted)}>{sizeText ?? '—'}</span>}
          </ExportCell>
          {share != null ? <span className={css.share} aria-hidden="true"><span style={{ width: `${Math.max(share * 100, share > 0 ? 2 : 0).toFixed(1)}%` }} /></span> : null}
        </span>
        <span role="cell" className={css.actions}>
          <MoreMenu className={css.more} label={t('projectActions', { name: p.name })}>
            {(close) => (
              <>
                <MenuItemButton icon={<IconChevronRightOutlineRegular size={14} />} onSelect={() => { close(); openProject() }}>{t('ovOpen')}</MenuItemButton>
                <MenuItemButton disabled={unread} icon={<IconDownloadOutlineRegular size={14} />} onSelect={() => { close(); setExporting(true) }}>{t('export_menu')}</MenuItemButton>
                {onRemove ? (
                  <MenuItemButton separatorBefore danger icon={<IconTrashOutlineRegular size={14} />} onSelect={() => { close(); onRemove(store.name, p.name) }}>
                    {t('removeProject')}
                  </MenuItemButton>
                ) : null}
              </>
            )}
          </MoreMenu>
        </span>
      </div>
      {exporting ? (
        <ExportDialog api={api} t={tt} project={key} onClose={() => setExporting(false)} />
      ) : null}
      {job ? <div className={css.job}><JobLine job={job} t={t} label={`${store.name} · ${doingWords(job, t)}`} onStop={() => stopStorageJob(api, job.id)} /></div> : null}
    </div>
  )
}


/**
 * A project's Size (its stored bytes, projectRowSize), from the size route: the
 * last answer at once, read again on the table's tick. Nothing is read unless
 * `enabled`.
 */
function useProjectSize(api: LayerfsApi, key: string, tick: number, enabled: boolean): { bytes: number | null | undefined, estimate: boolean, reading: boolean } {
  // A size decorates the row: it reads after the first card paints, and only
  // when the host queue has no interactive read waiting.
  const q = useDeferredQuery<ProjectSize | null>(() => (enabled ? api.call<ProjectSize>('GET', `/api/projects/${enc(key)}/size`, undefined, { priority: 'background' }) : Promise.resolve(null)), [api, key, enabled],
    { refresh: [tick], cache: enabled ? sizeCacheKey(key) : `pt-size-off:${key}`, persist: enabled })
  const z = q.data
  return { bytes: z?.bytes, estimate: z?.estimate === true, reading: !z && !q.error }
}

/**
 * A row's Size, the same figure on Home, the Store page and the project page
 * (projectRowSize: the packed bytes it holds in its Store): the size route's
 * answer where the row reads it, else the row's own listing. Null when neither is known.
 */
export function rowSize(p: Pick<StoreProject, 'size'>, routed: { bytes: number | null | undefined, estimate: boolean } | null): { bytes: number, estimate: boolean } | null {
  if (routed && typeof routed.bytes === 'number') return { bytes: routed.bytes, estimate: routed.estimate }
  return projectRowSize(p)
}

/** A project's Commits in words (the Store page's History counts the same). */
const commitsWords = (n: number, t: StorageT): string => (n === 0 ? t('ptNoCommits') : n === 1 ? t('ptCommitsOne') : t('ptCommitsN', { n: n.toLocaleString() }))


/**
 * A project whose history LayerFS could not read: a dot beside its name (the
 * word is its title); LayerFS's own message is the dot's tip, and its fix line (Start the
 * machine, say) the one action where the page can run it, else part of the tip.
 */
function HistoryUnread({ error, t }: { error: { code: string, message: string, fix?: string }, t: StorageT }): ReactNode {
  const fixes = useContext(FixContext)
  const resolved = resolveFix(fixes, error.fix)
  const line = resolved?.line || null
  const fix = fixes ? resolved?.fix ?? null : null
  const word = t('spHistoryUnread')
  return (
    <span className={css.unread} data-history-unread={error.code}>
      <span data-signal>
        <Signal state="warning" title={word} label={`${word}: ${error.message}`}
          detail={<>{error.message}{line && !fix ? <><br /><code>{fixes ? fixes.tip(line) : line}</code></> : null}</>}
          action={fix && fixes && line ? <FixAction line={line} fix={fix} runner={fixes} labels={refusalLabels(t)} /> : undefined} />
      </span>
    </span>
  )
}
