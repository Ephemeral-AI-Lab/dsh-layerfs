/**
 * The project table, shared by Home › Projects (ProjectTable) and a Store's
 * Projects tab (StoreProjects.tsx, through ProjectGrid). A row per project:
 * the LayerFS mark, its name (with "N running" while Workspaces of it are in running Sandboxes,
 * and on Home a dot when its Store needs you) over its newest Commit as one
 * line; then on Home its Store; its sessions; its Workspaces; when a session
 * of it last changed (the default order, held still while sessions run);
 * when it last committed; its
 * Commits; its Branches; and its size (on a Store's page with a thin bar for
 * its share of that Store). A row opens the project's Peek in the page's
 * right dock (ui/Peek.tsx): its figures, its sessions and its Workspaces, New
 * session and Export; ↑/↓ there move to the next row. The name opens the project.
 * Sessions belong to the project; a Sandbox to none: the project's Workspaces
 * are the ones whose own record names it, in whichever Sandbox they are mounted.
 *
 * Reads: the figures and newest Commit from each Store's projects answer
 * (`/api/stores/<store>/projects`, one read per Store, polled while a ledger
 * is still counting); on Home the size from the size route the finder sorts
 * by; each row's session count from the local session list (no Store walk),
 * reread on session events, coalesced; the full list only while its Peek shows it.
 */
import { useContext, useEffect, useRef, useState, type MouseEvent, type MutableRefObject, type ReactNode } from 'react'
import clsx from 'clsx'
import {
  Button, IconChevronRightOutlineRegular, IconDownloadOutlineRegular, IconPlusOutlineRegular, IconTrashOutlineRegular, MenuItemButton,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { ExportCell } from '../exports/Export.tsx'
import { ExportDialog } from '../exports/ExportDialog.tsx'
import { ago, bytes, when } from '../files/format.ts'
import { dateOnly } from '../ui/locale-sync.ts'
import type { Translate } from '../files/types.ts'
import { MachineGlyph, SandboxGlyph } from '../machines/icons.tsx'
import { shortSandbox, type AvailableView, type MachineInfo, type MachineSandbox } from '../machines/model.ts'
import { sandboxRuns } from '../machines/stats.ts'
import { runsOn } from '../projects/setup/model.ts'
import { isHostName } from '../../shared/host-machine.ts'
import { useProjectSessions, type ProjectSession } from '../projects/hooks.ts'
import { formatSessionFailure } from '../projects/session-failure.ts'
import { FixAction, FixContext, MoreMenu, Peek, PeekFacts, PeekItem, PeekItems, PeekLink, PeekNote, PeekSection, PeekStats, StateChip, resolveFix } from '../ui/index.tsx'
import { useDeferredQuery, useQuery } from '../ui/use-query.ts'
import { resolvePeek, usePeekMemory } from '../ui/peek-memory.ts'
import { useUserFlip } from '../ui/user-flip.ts'
import { enc, type LayerfsApi } from '../api.ts'
import { LayerfsGlyph } from '../overview/glyph.tsx'
import type { TabId } from './tabs.ts'
import type { StorageKey, StorageT } from './locale.ts'
import { useHostEvents } from './hooks.ts'
import { StoreGlyph, refusalLabels } from './parts.tsx'
import { Signal } from './Signal.tsx'
import { JobLine, SIZE_POLL_MS, mountsOfProject, storeTrouble, troubleAction, type Place, type ProjectMount, type Trouble } from './HomeCards.tsx'
import { doingWords, sessionsUnavailable } from './model.ts'
import { keepSessionList, knownSessionList } from './session-cache.ts'
import { byActivity, newest } from '../ui/activity-order.ts'
import { arrivedClass, useArrived } from '../ui/motion-kit.tsx'
import { projectMatches, sessionOrder, sizeCacheKey, type ProjectSize } from './project-list.ts'
import { commitLine, filesNumber, projectRowSize, stillCounting, type ProjectOrder, type StoreProject, type StoreProjectsView } from './store-page.ts'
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
  sizeRoute?: { alone: boolean } | undefined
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
  // the project in the page's Peek (one at a time); a row that leaves the table closes it
  // on Home the Peek stays open across tabs and page visits (peek-memory)
  const mem = usePeekMemory(showStore ? 'home/projects' : undefined)
  const peek = resolvePeek(mem, rows.map((r) => r.key))
  const setPeek = mem.set
  const peeked = peek === null ? undefined : rows.find((r) => r.key === peek)
  // rows move to their new places only after the user's sort, search or delete (ui/user-flip.ts)
  const table = useRef<HTMLDivElement>(null)
  const flip = useUserFlip(table, rows.map((r) => r.key), { attr: 'data-project' })
  const arrived = useArrived(rows.map((r) => r.key))
  if (flipHandle) flipHandle.current = flip.arm
  const onOrder = orderBy && ((o: ProjectOrder) => { flip.arm(); orderBy(o) })
  const onRemove = remove && ((store: string, project: string) => { flip.expectGone(`${store}/${project}`); remove(store, project) })
  const move = (delta: number) => {
    const at = rows.findIndex((r) => r.key === peek)
    const next = rows[(at + delta + rows.length) % rows.length]
    if (next) setPeek(next.key)
  }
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
              fleet={fleet} place={place} peeked={r.key === peek} onPeek={() => setPeek(peek === r.key ? null : r.key)}
              onOpen={onOpen} onOpenWorkspace={onOpenWorkspace} onRemove={onRemove} onRestart={onRestart} arrived={arrived.has(r.key)} />
            ))}
        </div>
      </div>
      {peeked ? <ProjectPeek key={peeked.key} api={api} r={peeked} t={t} now={now} tick={tick} place={place} onOpen={onOpen} onOpenWorkspace={onOpenWorkspace}
        onClose={() => setPeek(null)} onMove={rows.length > 1 ? move : undefined} /> : null}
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

/** The newest `updatedAt` among a project's sessions, or null. */
export const lastSessionOf = (sessions: readonly ProjectSession[] | null | undefined): number | null =>
  sessions?.length ? Math.max(...sessions.map((x) => x.updatedAt || 0)) || null : null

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
    sizeRoute: { alone: s.projects.length === 1 },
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
  const local = r.sessions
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
  // one line (design spec 2026-12-11): the Store; the machines it runs on are its tip (and the Peek's)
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

/** The row's and Peek's live chips, green and short: its Workspaces in running Sandboxes, and its agent sessions active now; each tip says which. */
function LiveChips({ running, active, t }: { running: number, active: number, t: StorageT }): ReactNode {
  return (
    <>
      {running ? <StateChip tone="success" fill label={running === 1 ? t('ptWorkspacesOne') : t('ptWorkspacesN', { n: running })}
        title={running === 1 ? t('ptWorkspacesRunningOne') : t('ptWorkspacesRunningN', { n: String(running) })} data-live="workspaces" /> : null}
      {active ? <StateChip tone="success" fill label={active === 1 ? t('ptAgentsOne') : t('ptAgentsN', { n: String(active) })}
        title={active === 1 ? t('ptAgentsActiveOne') : t('ptAgentsActiveN', { n: String(active) })} data-live="agents" /> : null}
    </>
  )
}

/** The Workspace a row's chip opens: its only one, else its only running one; several: none (the Peek lists them). */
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

function ProjectRow({ api, r, t, now, tick, showStore, place, peeked, onPeek, onOpen, onOpenWorkspace, onRemove, onRestart, arrived }: {
  /** It arrived after the table first drew: it fades in. */
  arrived?: boolean
  api: LayerfsApi, r: GridRow, t: StorageT, now: number, tick: number, showStore: boolean
  fleet: AvailableView | null, place: Place
  /** Its Peek is open; `onPeek` opens or closes it. */
  peeked: boolean, onPeek: () => void
  /** Opens a Workspace in its Sandbox (the Workspaces tab, on it). */
  onOpenWorkspace?: OpenWorkspace | undefined
  onOpen: (id: TabId) => void, onRemove?: ((store: string, project: string) => void) | undefined, onRestart?: ((m: MachineInfo) => Promise<unknown>) | undefined
}): ReactNode {
  const { key, p, store, trouble, job, share } = r
  const mounts = r.mounts ?? []
  const tt = t as Translate
  const routed = useProjectSize(api, key, r.sizeRoute?.alone ?? false, tick, !!r.sizeRoute)
  const [sessionError, setSessionError] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)
  const blockedSession = sessionsUnavailable(store) ? t('ovSessionBlocked') : undefined
  const local = r.sessions
  const lastSession = lastSessionOf(local)
  const active = local?.filter((x) => x.executionState === 'active').length ?? 0
  const running = mounts.filter((m) => sandboxRuns(m.sandbox)).length
  const line = p.last ? commitLine(p.last) : null
  const at = p.last?.time ?? null
  const counting = p.partial && p.building
  // a project whose history was not read (its Store broken, or a refusal): its figures are unknown, "—", never 0
  const unread = !!trouble?.store || !!p.error
  const totals = unread ? null : p.totals
  // no packed bytes counted (an Init-only or imported project): the raw size of main's files, said in its tip
  const sized = unread ? null : rowSize(p, r.sizeRoute ? routed : null)
  const size = sized?.bytes ?? null
  const sizeText = size !== null ? `${bytes(size)}${sized?.raw && !sized.complete ? '+' : ''}` : null
  const sizeWaiting = r.sizeRoute ? routed.counting : !!counting
  // its history is still being read: figures show a placeholder bar, not a dash
  const reading = !unread && !p.totals && !p.last
  // Updated: the newer of its last session and last commit, else when it was made
  const updated: { at: number, via: 'ptViaSession' | 'ptViaCommit' | 'ptViaCreated' } | null =
    lastSession !== null && (at === null || lastSession >= at) ? { at: lastSession, via: 'ptViaSession' }
      : at !== null ? { at, via: 'ptViaCommit' }
        : p.created !== null && !reading ? { at: p.created, via: 'ptViaCreated' } : null
  const openProject = () => onOpen(`project:${key}`)
  return (
    <div className={clsx(css.group, arrived && arrivedClass)} data-project={key} data-project-card={p.name} data-peeked={peeked || undefined} role="rowgroup" aria-label={p.name}>
      <div className={css.row} role="row" aria-selected={peeked} tabIndex={0} title={t('pkShow', { name: p.name })}
        onClick={(e) => { if (!fromControl(e)) onPeek() }}
        onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); onPeek() } }}>
        <span className={css.identity} role="cell">
          <span className={css.mark} aria-hidden="true" data-flip-icon={`project:${key}`}><LayerfsGlyph size={20} /></span>
          <span className={css.main}>
            <span className={css.nameLine}>
              <button type="button" className={css.name} data-flip-open={`project:${key}`} onClick={openProject} title={t('ptOpenProject', { name: p.name })}>{p.name}</button>
              <LiveChips running={running} active={active} t={t} />
              {trouble ? (
                <span data-signal>
                  <Signal dot state={trouble.state} title={trouble.reason} detail={trouble.detail}
                    action={troubleAction(trouble, t, onRestart)} />
                </span>
              ) : null}
            </span>
            <span className={css.phoneWhen} title={lastSession !== null ? when(lastSession) : undefined}>
              <span className={css.phoneWhenLabel}>{t('ptLastSession')}</span>
              <span className={css.phoneWhenValue}>{lastSession !== null ? ago(lastSession, now, tt) : local == null ? '…' : '—'}</span>
            </span>
            <span className={css.commitLine}>
              {line ? (
                <>
                  <span className={css.ellipsis} title={line.message || undefined}>{line.session ? t('spSessionSave', { id: line.session.id, range: line.session.range }) : line.message || t('spNoMessage')}</span>
                  {line.branch ? <code className={css.branch} title={line.branch}>{line.branch}</code> : null}
                </>
              ) : (
                p.totals ? null
                  : counting ? <span className={css.ellipsis}>{t('spCounting', { n: String(p.building!.saves) })}</span>
                  : p.error ? <HistoryUnread error={p.error} t={t} />
                  : <span className={css.ellipsis}>{t('spReading')}</span>
              )}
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
                <button type="button" className={css.cellLink} onClick={() => { const m = workspaceTarget(mounts); if (m && onOpenWorkspace) onOpenWorkspace(m); else onPeek() }}
                  title={[t('ptNoSessionsShort'), running > 0 ? t('ptRunning', { n: running }) : null, ...mounts.map((m) => [m.name, shortSandbox(m.sandbox.name), m.branch].filter(Boolean).join(' · ')), workspaceTarget(mounts) && onOpenWorkspace ? t('ptOpenWorkspaceTip') : null].filter(Boolean).join('\n')}>
                  <span>{mounts.length === 1 ? t('ptWorkspacesOne') : t('ptWorkspacesN', { n: mounts.length })}</span>
                </button>
              )
              : local.length === 0
                ? <span className={css.muted}>{t('ptNoSessionsShort')}</span>
                : (
                  <button type="button" className={css.cellLink} onClick={onPeek}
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
          title={totals && totals.saves > 0 ? (totals.branches === 1 ? t('ptBranchesOne') : t('ptBranchesN', { n: totals.branches.toLocaleString() })) : undefined}>
          {totals
            ? totals.saves === 0
              // an imported or Init-only project has files on main, so not just "No commits" (UI pass)
              ? <span className={css.muted}>{totals.publications ? t('spNoCommits') : t('ptNoCommits')}</span>
              : <span>{totals.saves === 1 ? t('ptCommitsOne') : t('ptCommitsN', { n: totals.saves.toLocaleString() })}</span>
            : reading ? <Pending t={t} width={68} /> : <span className={css.muted}>—</span>}
        </span>
        <span role="cell" className={clsx(css.num, css.colSize)}
          title={share != null ? t('spShareOfStore', { n: share < 0.01 && share > 0 ? '<1' : String(Math.round(share * 100)) }) : sized?.raw ? t('ovSizeFilesTitle') : r.sizeRoute ? (r.sizeRoute.alone ? t('ovSizeTitleAlone') : t('ovSizeTitle')) : undefined}>
          <ExportCell api={api} t={tt} project={key}>
            {size === null && !unread && reading && !sizeWaiting
              ? <Pending t={t} width={44} />
              : <span className={clsx(size === null && css.muted)}>{sizeText ?? (sizeWaiting && !unread ? t('ovSizeCounting') : '—')}</span>}
          </ExportCell>
          {share != null ? <span className={css.share} aria-hidden="true"><span style={{ width: `${Math.max(share * 100, share > 0 ? 2 : 0).toFixed(1)}%` }} /></span> : null}
        </span>
        <span role="cell" className={css.actions}>
          <MoreMenu className={css.more} label={t('projectActions', { name: p.name })}>
            {(close) => (
              <>
                <MenuItemButton icon={<IconChevronRightOutlineRegular size={14} />} onSelect={() => { close(); openProject() }}>{t('ovOpen')}</MenuItemButton>
                <MenuItemButton disabled={!!blockedSession} disabledReason={blockedSession} icon={<IconPlusOutlineRegular size={14} />} onSelect={() => {
                  close(); setSessionError(null)
                  void api.openProjectSession(key).catch((e: unknown) => setSessionError(String((e as Error)?.message ?? e)))
                }}>{t('ptNewSession')}</MenuItemButton>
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
      {sessionError && <p role="alert" className={css.error}>{sessionError}</p>}
      {exporting ? (
        <ExportDialog api={api} t={tt} project={key} onClose={() => setExporting(false)} />
      ) : null}
      {job ? <div className={css.job}><JobLine job={job} t={t} label={`${store.name} · ${doingWords(job, t)}`} /></div> : null}
    </div>
  )
}

/**
 * A project whose history LayerFS could not read: a dot and the word under its
 * name; LayerFS's own message is the dot's tip, and its fix line (Start the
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

/** A project's size, from the route the finder sorts by: the last answer at once, polled while its first count runs. Nothing is read unless `enabled`. */
function useProjectSize(api: LayerfsApi, key: string, alone: boolean, tick: number, enabled: boolean): { stored: number | undefined, raw: boolean, complete: boolean, counting: boolean } {
  // A size decorates the row: it reads after the first card paints, and only
  // when the host queue has no interactive read waiting.
  const q = useDeferredQuery<ProjectSize | null>(() => (enabled ? api.call<ProjectSize>('GET', `/api/projects/${enc(key)}/size${alone ? '?alone=1' : ''}`, undefined, { priority: 'background' }) : Promise.resolve(null)), [api, key, alone, enabled],
    { refresh: [tick], cache: enabled ? sizeCacheKey(key) : `pt-size-off:${key}`, persist: enabled })
  const z = q.data
  const waiting = !!z && z.stored === null && z.counting
  useEffect(() => {
    if (!waiting) return
    const timer = setTimeout(q.reload, SIZE_POLL_MS)
    return () => clearTimeout(timer)
  }, [z, waiting, q.reload])
  return { stored: z?.stored ?? undefined, raw: z?.raw ?? false, complete: z?.complete ?? true, counting: !z ? !q.error : z.counting }
}

/**
 * A row's Size, the same truthful figure on Home and on the Store page (D2):
 * the size route's answer where the row reads it (packed bytes, or main's raw
 * files when larger: the host decides), and the row's own listing figure
 * (projectRowSize) when that is larger, so an Init-only project with files
 * never reads "0 B". Null when neither is known.
 */
export function rowSize(p: Pick<StoreProject, 'totals' | 'files'>, routed: { stored: number | undefined, raw: boolean, complete: boolean } | null): { bytes: number, raw: boolean, complete: boolean } | null {
  const listed = projectRowSize(p)
  if (!routed) return listed
  const r = routed.stored
  if (r === undefined || r === null) return listed
  if (listed && listed.bytes > r) return listed
  if (r === 0 && !listed) return null
  return { bytes: r, raw: routed.raw, complete: routed.complete }
}

/** Lines a Peek list shows before "+N more". */
const PEEK_ROWS = 5

/**
 * A project's Peek (ui/Peek.tsx): its state, its figures as tiles (Commits,
 * Branches, Size, Updated), its sessions (this DSH's own and those only in
 * the Store, newest first; each opens) and its Workspaces (each opens in its Sandbox), then
 * New session, Export and Open →. A Store that is broken or blocked lists
 * its sessions but neither opens nor starts one (owner Q-R3).
 */
function ProjectPeek({ api, r, t, now, tick, place, onOpen, onOpenWorkspace, onClose, onMove }: {
  api: LayerfsApi, r: GridRow, t: StorageT, now: number, tick: number, place: Place
  onOpen: (id: TabId) => void, onOpenWorkspace?: OpenWorkspace | undefined, onClose: () => void, onMove?: ((delta: number) => void) | undefined
}): ReactNode {
  const { key, p, store, trouble } = r
  const mounts = r.mounts ?? []
  const tt = t as Translate
  const routed = useProjectSize(api, key, r.sizeRoute?.alone ?? false, tick, !!r.sizeRoute)
  const unread = !!trouble?.store || !!p.error
  const totals = unread ? null : p.totals
  // no packed bytes counted (an Init-only or imported project): the raw size of main's files, said in its tip
  const sized = unread ? null : rowSize(p, r.sizeRoute ? routed : null)
  const size = sized?.bytes ?? null
  const sizeText = size !== null ? `${bytes(size)}${sized?.raw && !sized.complete ? '+' : ''}` : null
  // `seed` is the row's list the table already read: the local read is not repeated
  const { sessions, loading, error } = useProjectSessions(api, key, true, undefined, r.sessions ?? undefined)
  const down = sessionsUnavailable(store)
  const [failed, setFailed] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)
  const running = mounts.filter((m) => sandboxRuns(m.sandbox)).length
  const peekActive = sessions.filter((x) => x.local && x.executionState === 'active').length
  const lastSession = lastSessionOf(r.sessions)
  const at = p.last?.time ?? null
  const updated = lastSession !== null && (at === null || lastSession >= at) ? lastSession : at ?? p.created ?? null
  const openSession = (sessionId: string) => {
    setFailed(null)
    void api.op('sessions.open', { sessionId, project: key }).catch((e: unknown) => setFailed(String((e as Error)?.message ?? e)))
  }
  const create = () => {
    setFailed(null)
    void api.openProjectSession(key).catch((e: unknown) => setFailed(String((e as Error)?.message ?? e)))
  }
  const sessionState = (x: ProjectSession): { words: string | null, tone: 'success' | 'warning' | undefined } =>
    !x.local ? { words: t('ptInStore'), tone: undefined }
      : x.executionState === 'active' ? { words: t('ptActive'), tone: 'success' }
        : x.executionState === 'interrupted' ? { words: t('ptInterrupted'), tone: 'warning' }
          : { words: null, tone: undefined }
  const shownSessions = sessions.slice(0, PEEK_ROWS)
  const shownMounts = mounts.slice(0, PEEK_ROWS)
  const [machine, ...moreMachines] = r.machines ?? []
  const figure = (n: number | null | undefined) => (n == null ? '—' : n.toLocaleString())
  const line = p.last ? commitLine(p.last) : null
  const openProject = () => onOpen(`project:${key}`)
  return (
    <Peek label={p.name} title={p.name} icon={<LayerfsGlyph size={20} />} iconTone={trouble?.state === 'error' ? 'danger' : 'accent'} closeLabel={t('close')} resizeLabel={t('pkResize')} onClose={onClose} onMove={onMove} focusKey={key}
      data={{ 'data-project-peek': key }}
      state={trouble ? <StateChip tone={trouble.state === 'error' ? 'danger' : 'warning'} fill={trouble.state === 'error'} dot label={trouble.reason} />
        : running || peekActive ? <span className={css.liveChips}><LiveChips running={running} active={peekActive} t={t} /></span> : null}
      sub={<><StoreGlyph kind={store.kind} size={12} /><span>{store.name}</span>{machine ? <span>· {machine.label}</span> : null}</>}
      actions={(
        <>
          <Button variant="primary" size="sm" icon={<IconPlusOutlineRegular size={13} />} disabled={down} title={down ? t('ovSessionBlocked') : undefined} onClick={create}>{t('ptNewSession')}</Button>
          <Button variant="outline" size="sm" icon={<IconDownloadOutlineRegular size={13} />} disabled={unread} onClick={() => setExporting(true)}>{t('export_menu')}</Button>
        </>
      )}
      open={{ label: t('ovOpen'), onClick: openProject }}>
      {trouble ? <PeekNote tone={trouble.state === 'error' ? 'danger' : 'warning'}>{trouble.reason}</PeekNote> : null}
      <PeekStats items={[
        { label: t('pkCommits'), value: figure(totals?.saves), title: totals?.merges ? t('pkMergesN', { n: totals.merges.toLocaleString() }) : undefined },
        { label: t('pkBranches'), value: figure(totals?.branches) },
        { label: t('ptFiles'), value: unread ? '—' : filesNumber(p.files) ?? '—' },
        { label: t('spColSize'), value: sizeText ?? '—', title: sized?.raw ? t('ovSizeFilesTitle') : undefined },
      ]} />
      {failed ? <PeekNote tone="danger">{failed}</PeekNote> : null}
      <PeekSection title={t('pkDetails')} data={{ 'data-peek-list': 'details' }}>
        <PeekFacts items={[
          { label: t('ptStore'), icon: <StoreGlyph kind={store.kind} size={13} />, value: store.name, aside: store.kind === 'postgresql' ? t('postgresql') : t('sqlite'), title: store.name, onClick: () => onOpen(`store:${store.name}`) },
          machine ? {
            label: t('ptMachine'), icon: <MachineGlyph platform={machine.platform} os={machine.os} size={13} />, value: machine.label, onClick: () => onOpen(`machine:${machine.name}`),
            aside: moreMachines.length ? t('ptMoreMachines', { n: moreMachines.length }) : undefined,
            title: moreMachines.length ? t('ptRunsOn', { machines: r.machines!.map((m) => m.label).join(', ') }) : machine.label,
          } : null,
          { label: t('pkUpdated'), value: updated !== null ? ago(updated, now, tt) : '—', title: updated !== null ? when(updated) : undefined },
          p.created ? { label: t('factCreated'), value: dateOnly(p.created, { year: 'numeric', month: 'short', day: 'numeric' }), aside: ago(p.created, now, tt), title: when(p.created) } : null,
        ]} />
      </PeekSection>
      {line ? (
        <PeekSection title={t('pkLatestCommit')} data={{ 'data-peek-list': 'commit' }}>
          <PeekItems>
            <PeekItem icon={<CommitGlyph />} onClick={openProject} title={p.last!.message || undefined}
              name={line.session ? t('spSessionSave', { id: line.session.id, range: line.session.range }) : line.message || t('spNoMessage')}
              meta={line.branch ? <code>{line.branch}</code> : null}
              end={p.last!.time ? <span title={when(p.last!.time)}>{ago(p.last!.time, now, tt)}</span> : null} />
          </PeekItems>
        </PeekSection>
      ) : null}
      <PeekSection title={t('ptSessions')} count={sessions.length || (loading || error ? null : 0)} data={{ 'data-peek-list': 'sessions' }}
        action={<PeekLink icon={<IconPlusOutlineRegular size={11} />} disabled={down} title={down ? t('ovSessionBlocked') : undefined} onClick={create}>{t('pkNew')}</PeekLink>}
        empty={loading ? t('ptReadingSessions') : error ? t('ptSessionsUnread') : t('ptNoSessions')}
        more={sessions.length > PEEK_ROWS ? <PeekLink onClick={openProject}>{t('pkMore', { n: sessions.length - PEEK_ROWS })}</PeekLink> : null}>
        {shownSessions.length ? (
          <PeekItems>
            {shownSessions.map((x) => {
              const look = sessionState(x)
              const fail = x.executionState === 'interrupted' ? formatSessionFailure(x.failure, x.error, t, store.name, undefined, store.kind) : null
              return (
                <PeekItem key={x.sessionId} icon={x.local ? <ChatGlyph /> : <CloudGlyph />} disabled={down} onClick={() => openSession(x.sessionId)}
                  data={{ 'data-session': x.sessionId }}
                  title={down ? (fail?.message ?? t('ovSessionBlocked')) : fail?.message ?? x.error ?? x.title ?? x.sessionId}
                  name={x.title || t('ptUntitled')}
                  end={<>{look.words ? <span data-tone={look.tone}>{look.words}</span> : null}<span>{x.updatedAt ? ago(x.updatedAt, now, tt) : ''}</span></>} />
              )
            })}
          </PeekItems>
        ) : null}
      </PeekSection>
      <PeekSection title={t('ptWorkspaces')} count={mounts.length} data={{ 'data-peek-list': 'workspaces' }} empty={t('ptNoWorkspaces')}
        more={mounts.length > PEEK_ROWS ? <PeekLink onClick={openProject}>{t('pkMore', { n: mounts.length - PEEK_ROWS })}</PeekLink> : null}>
        {shownMounts.length ? (
          <PeekItems>
            {shownMounts.map((m) => {
              const b = m.sandbox
              const runs = sandboxRuns(b)
              return (
                <PeekItem key={m.ws} tone={runs ? 'success' : 'neutral'} mono name={m.name}
                  sub={<><SandboxGlyph size={11} /><span>{shortSandbox(b.name)}</span>{m.branch ? <span>· {m.branch}</span> : null}{b.machine ? <span>· {place(b.machine)}</span> : null}</>}
                  title={[m.ws, m.branch].filter(Boolean).join(' · ')} end={runs ? t('ptSandboxRunning') : t('ptSandboxStopped')}
                  data={{ 'data-peek-mount': m.ws }}
                  onClick={() => (onOpenWorkspace ? onOpenWorkspace(m) : onOpen(`sandbox:${b.machine ?? ''}/${b.name}`))} />
              )
            })}
          </PeekItems>
        ) : null}
      </PeekSection>
      {exporting ? <ExportDialog api={api} t={tt} project={key} onClose={() => setExporting(false)} /> : null}
    </Peek>
  )
}

function CommitGlyph(): ReactNode {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true">
      <circle cx="8" cy="8" r="2.6" /><path d="M1.5 8h3.9M10.6 8h3.9" />
    </svg>
  )
}

function ChatGlyph(): ReactNode {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" aria-hidden="true">
      <path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z" />
    </svg>
  )
}

function CloudGlyph(): ReactNode {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" aria-hidden="true">
      <path d="M4.5 12.5h7a2.5 2.5 0 0 0 .3-5 3.8 3.8 0 0 0-7.3-.9 2.9 2.9 0 0 0 0 5.9z" />
    </svg>
  )
}
