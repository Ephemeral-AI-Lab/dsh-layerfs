/**
 * The Workspaces tab (docs/specs/conversation-views.md §5,
 * docs/specs/sessions-bind-by-use.md §3.1): every Workspace the session's
 * callers mounted across all its bound projects, this computer's direct mounts
 * and each Sandbox's, as the Machine page's Workspaces tab lists them, each row
 * naming its project and Branch, and the commands run in the Workspace chosen.
 * The project page's Sandboxes tab shows one project's for every conversation
 * (`ProjectSandboxes.tsx`).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import clsx from 'clsx'
import { Button, HoverCard, IconBranchOutlineRegular, IconChevronDownOutlineRegular, IconFolderCloseRegular, IconPlusOutlineRegular, IconSearchOutlineRegular, Input, MenuItemButton, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import { LayerfsGlyph } from '../overview/glyph.tsx'
import { dshCaller, LOGS_EVENT, parseDshCaller, type LabeledLine, type LogsListAnswer } from '../../shared/logs.ts'
import { enc } from '../api.ts'
import { ErrorState, Loading } from '../files/States.tsx'
import { ago } from '../files/format.ts'
import { MachineGlyph, SandboxGlyph } from '../machines/icons.tsx'
import { MachinesProvider, useMachinesMaybe, type MachinesPageProps } from '../machines/context.tsx'
import { MountForProjectDialog } from '../machines/MountForProject.tsx'
import { DeleteSandboxDialog } from '../machines/DeleteSandbox.tsx'
import { useStartDoctor } from '../doctor/Doctor.tsx'
import { LinkButton, MoreMenu } from '../ui/index.tsx'
import { BrandLine } from '../ui/HarnessBrand.tsx'
import { PaneShareContext, WorkspacePane } from '../machines/WorkspacePane.tsx'
import { useFillHeight } from '../machines/SandboxTerminals.tsx'
import { overlayCount, overlayDirty, type MachinesView, type WorkspaceInfo, type WorkspaceStatus } from '../machines/model.ts'
import { openStorage } from '../projects/navigation.ts'
import { writeDetailTab } from '../storage/tabs.ts'
import { dateTime, useLocaleRevision } from '../ui/locale-sync.ts'
import { cachedAnswer, useQuery } from '../ui/use-query.ts'
import { isHostName } from '../../shared/host-machine.ts'
import { Gate, NoProject, useNoComposer, ViewCrumb, type ViewProps } from './FileViews.tsx'
import { useRootState } from './hooks.ts'
import { boundProjects, openingBranch, sessionProjectsStore, useActiveProject, useSessionProjects, type SessionProject } from './session-projects.ts'
import { sessionBranchName } from './branch-label.ts'
import { laneColor } from './lanes.ts'
import { ADMIN_CALLER, drawSplit, inProject, sessionMounted, emptyPaneKind, nextOwn, ownMount, splitAfterUnmount, splitPanes } from './mount-choice.ts'
import type { Translate } from './locale.ts'
import {
  agentTree, buildSandboxMap, isQuietCall, isSessionWorkspace, mergeCalls, mergePlaces, mountPlaces, stateWords,
  type MapAgent, type MapBinding, type MapEvent, type MountPlace, type MountSandboxRow, type MountWorkspaceRow, type MountedWorkspace,
} from './model.ts'
import css from './sandbox.module.css'

/** Call lines an agent's first read gathers (state polls not counted). */
const CALL_LIMIT = 500
/** Pages of 1000 log lines read per agent at most while older calls fill in. */
const CALL_PAGES = 3
/** Pause between background reads of older pages. */
const BACKFILL_MS = 1200
/** Call lines kept per agent as refreshes add to them. */
const CALL_KEEP = 2000
/** How far before its last read an agent's refresh looks: a bash call runs up to 600 s and its line is dated at its start. */
const LATE_CALL_MS = 660_000
/** Wait after the log grows before reading it again: the log can grow every second during a team run. */
const REFRESH_MS = 4000
/** Agents whose newest page is read at the same time (the host's log reads are cheap since its tail cache, F15). */
const READERS = 3
/** How often the mounts are read again while the page is shown: what runs in a Workspace is not in the log until it ends. */
const MOUNTS_POLL_MS = 15_000

/** A machine's provider mark (Docker, Apple, Lima…); the Sandbox box when its kind is not known. */
function ProviderGlyph({ kind }: { kind: MachineKind }): ReactNode {
  return kind.platform === 'unknown' ? <SandboxGlyph size={13} /> : <MachineGlyph platform={kind.platform} os={kind.os} size={13} />
}

/** One page of an agent's map lines (state polls left out), newest first, and the cursor to older lines. */
async function readPage(api: ViewProps['api'], id: string, root: string, args: { since?: number, cursor?: string }): Promise<{ lines: LabeledLine[], older?: string }> {
  const answer = await api.op<LogsListAnswer>('logs.list', { by: dshCaller(id, root), limit: 1000, ...args })
  return { lines: answer.lines.filter((line) => !isQuietCall(line)), ...(answer.has_more && answer.next ? { older: answer.next } : {}) }
}

interface AgentCalls {
  lines: LabeledLine[]
  /** When the newest lines were read (ms), for the next refresh's `since`. */
  read: number
  /** Cursor to older lines not read yet, while there is more and the agent is under `CALL_LIMIT`. */
  older?: string
  pages: number
}

/**
 * Each agent's call log lines, loaded progressively: the newest page of every
 * agent first (the map shows as each lands), then older pages one at a time in
 * the background (`BACKFILL_MS` apart) until an agent has `CALL_LIMIT` map lines
 * or `CALL_PAGES` pages, since a conversation's own host polls can fill the
 * newest pages of its tag (F12). The log can grow every second during a team
 * run, so one read runs at a time and always lands: refreshes wait
 * `REFRESH_MS`, and those during a read become one more read after it. A known
 * agent's refresh asks for one page of lines since its last read (less
 * `LATE_CALL_MS`, as a line is written when its call ends but dated when it
 * started). A hidden page reads nothing until shown.
 */
function useAgentCalls(api: ViewProps['api'], agents: readonly MapAgent[], root: string) {
  const ids = agents.map((a) => a.id).join('|')
  const [calls, setCalls] = useState<Record<string, LabeledLine[]>>({})
  const [loaded, setLoaded] = useState(false)
  const [backfilling, setBackfilling] = useState(false)
  const wanted = useRef(ids)
  wanted.current = ids
  const kick = useRef<() => void>(() => {})
  useEffect(() => {
    const store = new Map<string, AgentCalls>()
    let running = false, again = false, stopped = false, missed = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const later = (ms = REFRESH_MS) => { if (!timer) timer = setTimeout(() => { timer = undefined; void read() }, ms) }
    const pending = (list: readonly string[]) => list.find((id) => { const a = store.get(id); return !!a?.older && a.pages < CALL_PAGES && a.lines.length < CALL_LIMIT })
    const read = async () => {
      if (stopped) return
      // A hidden page reads nothing (each read costs the host a scan of the log); it catches up when shown.
      if (document.visibilityState === 'hidden') { missed = true; return }
      if (running) { again = true; return }
      running = true
      again = false
      const started = Date.now()
      const list = wanted.current ? wanted.current.split('|') : []
      let changed = false
      const show = () => { changed = false; setCalls(Object.fromEntries(list.map((id) => [id, store.get(id)?.lines ?? []]))) }
      // Newest lines first, `READERS` agents at a time.
      const queue = [...list]
      const reader = async () => { for (let id = queue.shift(); id !== undefined && !stopped; id = queue.shift()) {
        const had = store.get(id)
        try {
          if (had) {
            const page = await readPage(api, id, root, { since: had.read - LATE_CALL_MS })
            const lines = mergeCalls(had.lines, page.lines, CALL_KEEP)
            if (lines !== had.lines) changed = true
            store.set(id, { ...had, lines, read: started })
          } else {
            const page = await readPage(api, id, root, {})
            store.set(id, { lines: page.lines, read: started, pages: 1, ...(page.older ? { older: page.older } : {}) })
            if (!stopped) show()   // a first page shows at once
          }
        } catch {
          // Kept as it was; an agent never read is read next time.
        }
      } }
      await Promise.all(Array.from({ length: READERS }, reader))
      // Then one older page of one agent per read, until none is left.
      const back = stopped ? undefined : pending(list)
      if (back) {
        const had = store.get(back)!
        try {
          const page = await readPage(api, back, root, { cursor: had.older })
          const lines = mergeCalls(had.lines, page.lines, CALL_KEEP)
          if (lines !== had.lines) changed = true
          store.set(back, { ...had, lines, pages: had.pages + 1, older: page.older })
        } catch {
          store.set(back, { ...had, older: undefined })   // the log rotated under the cursor: keep what we have
        }
      }
      running = false
      if (stopped) return
      for (const id of [...store.keys()]) if (!list.includes(id)) { store.delete(id); changed = true }
      // A read that added no map lines draws nothing again (the map rebuilds from every agent's lines).
      if (changed) show()
      setLoaded(true)
      const more = !!pending(list)
      setBackfilling(more)
      if (again) later()
      else if (more) later(BACKFILL_MS)
    }
    kick.current = () => { void read() }
    const shown = () => { if (document.visibilityState === 'visible' && missed) { missed = false; void read() } }
    document.addEventListener('visibilitychange', shown)
    // The logs event names the root session its appended lines belong to; another
    // conversation's calls (or a window that mixed several) leave this map alone.
    const mine = (e: { data?: any }) => { if (!e.data?.sessionId || e.data.sessionId === root) later() }
    const offs = [api.onEvent(LOGS_EVENT, mine), api.onEvent('layerfs-checkpoint', () => later()), api.onEvent('connection', () => later())]
    return () => { stopped = true; kick.current = () => {}; document.removeEventListener('visibilitychange', shown); offs.forEach((off) => off()); if (timer) clearTimeout(timer) }
  }, [api, root])
  useEffect(() => { kick.current() }, [api, ids])
  return { calls, loaded, backfilling }
}

/** A machine's kind for its mark: from the Machines list when it is readable, else guessed from the name. */
export interface MachineKind { platform: string, os?: 'mac' | 'linux' | 'pc' }
const PLATFORM_LABEL: Record<string, string> = { host: 'platformHost', docker: 'platformDocker', lima: 'platformLima', 'apple-container': 'platformAppleContainer', microsandbox: 'platformMicrosandbox' }
function guessKind(name: string): MachineKind {
  if (isHostName(name)) return { platform: 'host', ...(name === 'linux-host' ? { os: 'linux' as const } : {}) }
  const n = name.toLowerCase()
  for (const platform of ['docker', 'lima', 'apple-container', 'microsandbox']) if (n.includes(platform.split('-')[0])) return { platform }
  return { platform: 'unknown' }
}
/** `GET /api/machines`, read once and again on `after`: each machine's kind, for its mark. */
function useMachinesNow(api: ViewProps['api'], after: number) {
  const read = useQuery(() => Promise.resolve().then(() => api.call<MachinesView>('GET', '/api/machines')).then((view) => ({ at: Date.now(), view })),
    [api], { refresh: [after], cache: 'sandbox-map:machines' })
  const view = read.data?.view
  const known = useMemo<Record<string, MachineKind>>(() => !view || !('machines' in view) || !Array.isArray(view.machines) ? {}
    : Object.fromEntries(view.machines.map((m) => [m.name, {
      platform: m.platform, os: m.backend === 'namespaces' ? 'linux' : m.backend == null && m.platform === 'host' ? 'pc' : undefined,
    } satisfies MachineKind])), [view])
  const kindOf = useCallback((name: string | undefined): MachineKind => name ? known[name] ?? guessKind(name) : { platform: 'unknown' }, [known])
  return kindOf
}


export function SandboxView(props: ViewProps): ReactNode {
  const { api, sessionId, sessions } = props
  // B2 #6: the translator is a stable function, so the memoized rows (agent words) take a new one on a locale switch
  const revision = useLocaleRevision()
  const t = useMemo<Translate>(() => (key, params) => props.t(key, params), [props.t, revision])
  const state = useRootState(api, sessionId, sessions)
  const entry = useSessionProjects(api, state.root)
  const list = entry.projects
  const bound = useMemo(() => boundProjects(list), [list])
  useNoComposer(props.hideComposer, bound.length > 0)
  const { useMachines, useRuntime, useConnected, useCreations } = props
  const machines = useMemo<MachinesPageProps | null>(() => useMachines && useRuntime && useConnected && useCreations
    ? { ...props.machines, useMachines, useRuntime, useConnected, useCreations } : null,
  [props.machines, useMachines, useRuntime, useConnected, useCreations])
  const body = !list && entry.state === 'unknown'
    ? <div className={css.page}><ErrorState title={t('projectsReadFailed')} error={entry.error} retryLabel={t('retry')} onRetry={() => sessionProjectsStore(api).retry(state.root)} /></div>
    : !list ? <div className={css.page}><Loading label={t('loading')} /></div>
      : !bound.length ? <NoProject t={t} />
        : (
          <Gate state={state} t={t}>
            {(view) => <ChatWorkspaces {...props} t={t} projects={bound} list={list} binding={view.binding} root={state.root} byId={state.byId} title={state.title} label={state.label} />}
          </Gate>
        )
  // the Workspace pane and the Mount form are the Sandbox page's: they read the Machines context
  return machines ? <MachinesProvider props={machines}>{body}</MachinesProvider> : body
}

function ChatWorkspaces({ api, t, projects, list, binding, root, byId, title, label }: ViewProps & {
  projects: readonly SessionProject[]
  list: readonly SessionProject[]
  binding: MapBinding | null
  root: string
  byId: ReturnType<typeof useRootState>['byId']
  title: (id: string) => string | undefined
  label: (id: string) => string | undefined
}): ReactNode {
  const agents = useMemo(() => agentTree(root, byId), [root, byId])
  const { calls, backfilling } = useAgentCalls(api, agents, root)
  const newestCall = useMemo(() => Object.values(calls).reduce((m, lines) => lines.reduce((n, l) => Math.max(n, l.at), m), 0), [calls])
  const poll = usePoll(MOUNTS_POLL_MS)
  const names = useMemo(() => projects.map((p) => p.project), [projects])
  const all = useSessionMounts(api, names, [newestCall, poll])
  const events = useMemo(() => buildSandboxMap(agents, binding, calls).events, [agents, binding, calls])
  const mine = useMemo(() => new Set(agents.map((a) => a.id)), [agents])
  // only the Workspaces this conversation's callers mounted or worked in
  const used = useMemo(() => new Set(events.filter((e) => e.execWs && mine.has(e.agent)).map((e) => e.execWs!)), [events, mine])
  // Mount a Workspace mounts the active project (the picker's), on the session's newest Branch of it
  const [active, setActive] = useActiveProject(root, list)
  const activeProject = projects.find((p) => p.project === active) ?? projects[0]!
  // the filter is the only difference from a machine's Workspaces tab: the picker's project, and of it only the
  // Workspaces this conversation's callers mounted or worked in; how many the other projects have, for the empty state
  const scoped = useMemo(() => (all.places
    ? inProject(all.places.map((p) => ({ ...p, workspaces: p.workspaces.filter((ws) => sessionMounted(ws, mine, used, binding?.ws)) })), activeProject.project)
    : null), [all.places, mine, used, binding?.ws, activeProject.project])
  const mounts = useMemo<ProjectMounts>(() => ({ ...all, places: scoped?.places ?? null }), [all, scoped])
  const agentName = useCallback((id: string) => {
    const at = agents.findIndex((a) => a.id === id)
    if (at < 0) return label(id) ?? title(id) ?? t('otherConversation')
    return agents[at].depth === 0 ? t('mainAgent') : label(id) ?? title(id) ?? t('subagent', { n: at })
  }, [agents, label, title, t])
  // Mount a Workspace: the + (no Sandbox chosen), or a Sandbox's own (that one chosen)
  const [mounting, setMounting] = useState<{ sandbox?: string } | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const [focus, setFocus] = useState<string | null>(null)
  const machines = useMachinesMaybe()
  const canMount = !!machines
  const startDoctor = useStartDoctor(api)
  // a session Branch by its chat's title, in the list, the pane and the Mount form
  const branchName = useCallback((branch: string) => sessionBranchName(branch, Object.keys(byId), (id) => label(id) ?? title(id)), [byId, label, title])
  // the + (or Mount a Workspace) that opened the dialog gets the focus back when it closes unsent
  const opener = useRef<HTMLElement | null>(null)
  const open = (sandbox?: string) => { opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; setMounting(sandbox ? { sandbox } : {}) }
  const closed = () => { setMounting(null); const el = opener.current; requestAnimationFrame(() => { if (el?.isConnected) el.focus() }) }
  // a Sandbox's ⋯, as on a machine's Workspaces tab: Mount a Workspace in it, Diagnose, Delete (the dialog reads what it holds);
  // none on this computer's direct mounts, which are no Sandbox
  const hostPlace = (box: string) => !!mounts.places?.find((p) => p.sandbox === box)?.host
  const placeActions = (box: string) => (!machines || hostPlace(box) ? null : (
    <MoreMenu label={machines.t('sbListMoreFor', { name: box })}>
      {(dismiss) => (
        <>
          <MenuItemButton onSelect={() => { dismiss(); open(box) }}>{machines.t('sbWorkspaceMount')}</MenuItemButton>
          <MenuItemButton onSelect={() => { dismiss(); startDoctor('sandbox', box).catch(() => {}) }}>{machines.t('actDiagnose')}</MenuItemButton>
          <MenuItemButton onSelect={() => { dismiss(); setDeleting(box) }}>{machines.t('actDelete')}</MenuItemButton>
        </>
      )}
    </MoreMenu>
  ))
  const short = (project: string) => project.slice(project.indexOf('/') + 1)
  // nothing of this project mounted, some of another's: each a link that makes it the picker's project
  const others = scoped?.others.length ? (
    <p className={css.earlier} data-mounts-other>
      {t('mountsInOther')} {scoped.others.map(([p, n], i) => (
        <span key={p}>{i ? ', ' : ''}<LinkButton onClick={() => setActive(p)}>{short(p)} · {n}</LinkButton></span>
      ))}
    </p>
  ) : undefined
  return (
    <>
      <MountsView api={api} t={t} project={activeProject.project} mounts={mounts} events={events} agentName={agentName} mine={mine} binding={binding}
        note={backfilling ? t('olderLoading') : undefined} crumbs={<ViewCrumb label={t('tabSandbox')} t={t} />} focus={focus}
        emptyTitle={t('mountsNoneSession', { project: short(activeProject.project) })} emptyMore={others} placeActions={placeActions}
        onMount={canMount ? () => open() : undefined} branchName={branchName} layoutKey={`chat:${root}`}
        renderPane={({ ws, place }) => <WorkspacePane key={ws.id} api={api} ws={ws} place={place} agentName={agentName} onChanged={all.reload} />} />
      {mounting && (
        <MountForProjectDialog project={activeProject.project} branch={openingBranch(activeProject)} sandbox={mounting.sandbox} onClose={closed} branchName={branchName}
          session={root} onMounted={(ws) => { setMounting(null); setFocus(ws); all.reload() }} />
      )}
      {deleting && (
        <DeleteSandboxDialog name={deleting} onClose={() => setDeleting(null)} onDeleted={() => { setDeleting(null); all.reload() }} />
      )}
    </>
  )
}

/** A Workspace's calls since its current mount: a name mounted again starts a new transcript (a second of slack for the log's whole seconds). */
const sinceMount = (list: readonly MapEvent[] | undefined, ws: MountedWorkspace): readonly MapEvent[] =>
  !list ? [] : ws.mountedAt == null ? list : list.filter((e) => e.at >= ws.mountedAt! - 1000)

/** A tick every `ms` while the page is shown (none while hidden; one on showing again). */
export function usePoll(ms: number): number {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => { if (document.visibilityState === 'visible') setTick((n) => n + 1) }, ms)
    const shown = () => { if (document.visibilityState === 'visible') setTick((n) => n + 1) }
    document.addEventListener('visibilitychange', shown)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', shown) }
  }, [ms])
  return tick
}

export interface ProjectMounts {
  /** What mounts the project now; null until read. */
  places: MountPlace[] | null
  /** The project's Sandboxes as listed (the project page's state words and Close read them). */
  sandboxes: readonly MountSandboxRow[] | undefined
  error: unknown
  reload: () => void
}

/**
 * What mounts `project` now: its Sandboxes (`GET /api/projects/<key>/sandboxes`,
 * this computer's `host` among them), then the Workspaces of each the list
 * did not read (`GET /api/sandboxes/<name>`, sandbox get), so a mounted
 * Workspace is never missed. Read again on each `refresh` value.
 */
export function useProjectMounts(api: ViewProps['api'], project: string, refresh: readonly unknown[]): ProjectMounts {
  const boxes = useQuery(() => api.call<MountSandboxRow[]>('GET', `/api/projects/${enc(project)}/sandboxes`), [api, project], { refresh, cache: `mounts:${project}` })
  const unread = (boxes.data ?? []).filter((b) => b.unread && b.state !== 'gone').map((b) => b.name)
  const key = unread.join('|')
  const details = useQuery(() => Promise.all(key.split('|').map((name) => api.call<{ workspaces?: MountWorkspaceRow[] }>('GET', `/api/sandboxes/${enc(name)}`)
    .then((r) => [name, r.workspaces ?? []] as const, () => [name, undefined] as const))).then((pairs) => Object.fromEntries(pairs)),
  [api, key], { refresh, cache: `mounts:${project}:${key}`, enabled: !!key })
  const waiting = !!key && !details.data
  const places = useMemo(() => boxes.data && !waiting ? mountPlaces(boxes.data, details.data ?? {}, project) : null, [boxes.data, details.data, waiting, project])
  return { places, sandboxes: boxes.data, error: boxes.data ? null : boxes.error, reload: boxes.reload }
}

/**
 * What mounts any of `projects` now, as one list grouped by Sandbox
 * (`mergePlaces`): each project's Sandboxes and the Workspaces of those its list
 * did not read, read together. A project whose read fails is left out while
 * another answers (its Store may be unreachable); all failing is the error.
 */
export function useSessionMounts(api: ViewProps['api'], projects: readonly string[], refresh: readonly unknown[]): ProjectMounts {
  const key = projects.join('|')
  const read = useQuery(async () => {
    const names = key ? key.split('|') : []
    const lists = await Promise.allSettled(names.map((project) => api.call<MountSandboxRow[]>('GET', `/api/projects/${enc(project)}/sandboxes`).then((boxes) => ({ project, boxes }))))
    const ok = lists.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))
    if (!ok.length && lists.length) throw (lists[0] as PromiseRejectedResult).reason
    const unread = [...new Set(ok.flatMap((l) => l.boxes.filter((b) => b.unread && b.state !== 'gone').map((b) => b.name)))]
    const details = Object.fromEntries(await Promise.all(unread.map((name) => api.call<{ workspaces?: MountWorkspaceRow[] }>('GET', `/api/sandboxes/${enc(name)}`)
      .then((r) => [name, r.workspaces ?? []] as const, () => [name, undefined] as const))))
    return { boxes: ok.flatMap((l) => l.boxes), places: mergePlaces(ok.map((l) => ({ project: l.project, places: mountPlaces(l.boxes, details, l.project) }))) }
  }, [api, key], { refresh, cache: `session-mounts:${key}` })
  return { places: read.data?.places ?? null, sandboxes: read.data?.boxes, error: read.data ? null : read.error, reload: read.reload }
}

export interface MountsViewProps {
  api: ViewProps['api']
  t: Translate
  project: string
  mounts: ProjectMounts
  /** The calls of the agents shown, oldest first: each Workspace's commands come from them. */
  events: readonly MapEvent[]
  /** An agent's (a session's) name. */
  agentName: (id: string) => string
  /** This conversation's agents: their Workspaces are tagged "This chat". Absent on the project page. */
  mine?: ReadonlySet<string>
  /** The conversation's binding: its Workspace is tagged "This chat" too. */
  binding?: MapBinding | null
  /** A Sandbox's state when the page knows it better (the project page's words). */
  placeState?: (sandbox: string) => { text: string, bad?: boolean } | null | undefined
  /** Controls on a Sandbox's row (the project page's Close). */
  placeActions?: (sandbox: string) => ReactNode
  /** Keep a Sandbox with no Workspace in the list (a machine's page lists every Sandbox on it). */
  keepEmpty?: boolean
  /** What a Sandbox with no Workspace shows under its heading (kept by `keepEmpty`). */
  placeEmpty?: (sandbox: string) => ReactNode
  /** The pane while no Workspace is chosen (every Sandbox listed is empty). */
  /** The pane when no Workspace is mounted at all. */
  emptyPane?: ReactNode
  /** A Sandbox's name in words when the page knows a better one (a session's title); the raw name is its tooltip. */
  placeName?: (sandbox: string) => string | undefined
  /** The chosen Workspace's side: the Sandbox page's Workspace pane (machines/WorkspacePane.tsx). */
  renderPane: (current: { ws: MountedWorkspace, place: MountPlace }) => ReactNode
  /** Mount a Workspace of the project (the list's +, and the empty state's button); absent, none is offered. */
  onMount?: (() => void) | undefined
  /** A Workspace to choose when it shows up (one just mounted). */
  focus?: string | null | undefined
  /** A Sandbox a link asked for (Jump to, Open on Sandbox page): its heading is marked and focused; a new `n` asks again. */
  focusPlace?: { name: string, n: number } | null | undefined
  /** Offer Single / Split (up to 4 Workspaces side by side), remembered in this browser under this key. Absent: one pane. */
  layoutKey?: string | undefined
  /** The list head's add control in place of the + (a machine page's menu: Mount a Workspace, New Sandbox). */
  sideAdd?: ReactNode
  /** No inset of its own: the page around it (a machine's tab) already has one. */
  flush?: boolean
  /** The list is one machine's (its page's Workspaces tab): the Sandbox headings leave the machine's name out. */
  oneMachine?: boolean
  /** A line over the list (what the calls shown cover). */
  note?: ReactNode
  /** A phone's one-line view marker (the conversation view only). */
  crumbs?: ReactNode
  /** A session Branch (`dsh.<hex>`) by its chat's title (branch-label.ts); the raw name otherwise. */
  branchName?: ((branch: string) => string | undefined) | undefined
  /** The empty state's title in place of "Nothing mounts <project> now" (a conversation's list spans several projects). */
  emptyTitle?: string | undefined
  /** More under the empty state's button (a conversation's: the other projects that have Workspaces). */
  emptyMore?: ReactNode
  /** A tag on a Workspace's row (a conversation's: its project). */
  wsTag?: ((ws: MountedWorkspace) => ReactNode) | undefined
  /** The person chose a Workspace's row. */
  onChoose?: ((ws: MountedWorkspace) => void) | undefined
  /** An idle Sandbox (ready, nothing mounted) goes to the rail's footer as a chip whose + calls this (the machine page). */
  onPlaceMount?: ((sandbox: string) => void) | undefined
  /** A Workspace's facts when the page read them itself (the machine page's Sandbox reads): the hover card's Commit. */
  infoFor?: ((sandbox: string, ws: string) => WorkspaceInfo | undefined) | undefined
}

/** The most Workspaces a Split shows side by side. */
const SPLIT_MAX = 4
const layoutStore = (key: string) => `dsh-layerfs:ws-layout:${key}`
function readLayout(key: string): 'single' | 'split' {
  try { return globalThis.localStorage?.getItem(layoutStore(key)) === 'split' ? 'split' : 'single' } catch { return 'single' }
}
function writeLayout(key: string, layout: 'single' | 'split'): void {
  try { globalThis.localStorage?.setItem(layoutStore(key), layout) } catch { /* private mode: not remembered */ }
}

/** Every dsh call made for no agent session (the UI's mounts among them; host layerfs/caller.ts). */
/** The pick that chooses no Workspace. */
const NONE = '\u0000none'

/** A Sandbox state's dot tone: running, a problem, or on its way. */
const placeTone = (state: string): 'ok' | 'bad' | 'wait' => ['ready', 'running', 'active'].includes(state) ? 'ok' : ['broken', 'lost', 'gone', 'blocked'].includes(state) ? 'bad' : 'wait'

/**
 * The mounts as the Machine page's Workspaces tab draws a Sandbox's: a list
 * on the left, this computer's direct mounts first, then each Sandbox with
 * its machine; on the right the chosen Workspace and its commands. Each
 * Workspace is a compact card: state dot, name, its Branch (a session's by its
 * chat's title), the uncommitted count when a Sandbox read already has it, and
 * when its last command ran.
 */
/** The rail's filter shows once it lists more Workspaces than this. */
const FILTER_FROM = 6
/** The most `workspace status` reads the rail makes in one pass. */
const STATUS_READS = 40
/** A project's name without its Store (`store/name` → `name`). */
const shortProject = (project: string): string => project.slice(project.indexOf('/') + 1)

export function MountsView({ api, t, project, mounts, events, agentName, mine, binding, placeState, placeActions, placeName, renderPane, onMount, focus, focusPlace, note, crumbs, branchName, keepEmpty, emptyPane, placeEmpty, layoutKey, sideAdd, flush, oneMachine = false, emptyTitle, emptyMore, wsTag, onChoose, onPlaceMount, infoFor }: MountsViewProps): ReactNode {
  const { error, reload } = mounts
  // dsh's own Workspace of a project session (`dsh-<id>:main`) only records the session's checkpoints and
  // runs no commands: it is left out, and a session Sandbox with nothing else in it with it
  const places = useMemo(() => mounts.places?.map((p) => ({ ...p, workspaces: p.workspaces.filter((ws) => !ws.session) })).filter((p) => keepEmpty || p.workspaces.length > 0) ?? null, [mounts.places, keepEmpty])
  const kindOf = useMachinesNow(api, places?.length ?? 0)
  // Each Workspace's commands by where they ran, refused ones and dsh's own Workspace's included (`execWs`).
  const index = useMemo(() => {
    const byWs = new Map<string, MapEvent[]>()
    for (const e of [...events].sort((a, b) => a.at - b.at)) if (e.execWs) { const list = byWs.get(e.execWs); if (list) list.push(e); else byWs.set(e.execWs, [e]) }
    return { byWs }
  }, [events])
  // one stable hue per agent name, the same in the list and in the terminal
  const laneOf = useCallback((agent: string) => laneColor(agentName(agent)), [agentName])
  const ours = useCallback((ws: MountedWorkspace) => !!mine && (binding?.ws === ws.id
    || sinceMount(index.byWs.get(ws.id), ws).some((e) => mine.has(e.agent))
    || ws.running.some((r) => { const id = parseDshCaller(r.caller)?.sessionId; return !!id && mine.has(id) })), [mine, binding, index])
  const all = useMemo(() => places?.flatMap((p) => p.workspaces.map((ws) => ({ ws, place: p }))) ?? [], [places])
  // `NONE`: nothing chosen on purpose (the Workspace just unmounted had no neighbour of the person's own)
  const [pick, setPick] = useState<string | null>(null)
  useEffect(() => { if (focus) setPick(focus) }, [focus])
  // a Sandbox a link asked for: its heading marked and focused
  const [placeOn, setPlaceOn] = useState<string | null>(null)
  useEffect(() => {
    if (!focusPlace) return
    setPlaceOn(focusPlace.name)
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-place="${CSS.escape(focusPlace.name)}"] [data-place-head]`)?.focus({ preventScroll: true }))
  }, [focusPlace?.name, focusPlace?.n]) // eslint-disable-line react-hooks/exhaustive-deps
  // the Workspace just mounted takes the keyboard focus once its row shows
  const focused = useRef<string | null>(null)
  useEffect(() => {
    if (!focus || focused.current === focus) return
    const row = document.querySelector<HTMLElement>(`[data-ws-item="${CSS.escape(focus)}"]`)
    if (row) { focused.current = focus; row.focus({ preventScroll: false }) }
  }, [focus, all])
  const current = pick === NONE ? undefined : all.find((x) => x.ws.id === pick)
    ?? all.find((x) => ours(x.ws)) ?? all[0]
  // Single or Split: the split's panes are views only (removing one leaves the Workspace mounted)
  const [layout, setLayoutNow] = useState<'single' | 'split'>(() => (layoutKey ? readLayout(layoutKey) : 'single'))
  const [panes, setPanes] = useState<string[]>([])
  const setLayout = (next: 'single' | 'split') => {
    setLayoutNow(next)
    if (layoutKey) writeLayout(layoutKey, next)
    if (next === 'split' && current) setPanes((now) => (now.includes(current.ws.id) ? now : [...now, current.ws.id].slice(-SPLIT_MAX)))
  }
  const split = layout === 'split' && !!layoutKey
  const choose = (id: string) => {
    setPick(id)
    const chosen = all.find((x) => x.ws.id === id)
    if (chosen) onChoose?.(chosen.ws)
    if (split) setPanes((now) => (now.includes(id) ? now : [...now, id].slice(-SPLIT_MAX)))
  }
  // a split pane's ×: its view goes (the Workspace stays mounted); when it was the chosen one, the next one shown is chosen
  const hide = (id: string) => {
    setPanes((now) => now.filter((x) => x !== id))
    if (current && id === current.ws.id) { const next = shown.find((y) => y.ws.id !== id); if (next) setPick(next.ws.id) }
  }
  // a Workspace was unmounted here: the nearest one the person mounted is chosen, never someone else's
  // (the next × landed on another agent's Workspace, 2026-12-11), else none
  // in a split, the other panes stay open
  const unmounted = useCallback((id: string) => {
    setPanes((now) => splitAfterUnmount(now, id))
    const next = nextOwn(all.map((x) => x.ws), id, (ws) => ownMount(ws, mine))
    setPick(next ?? NONE)
  }, [all, mine])
  const shown = split
    ? splitPanes(panes, new Set(all.map((x) => x.ws.id)), current?.ws.id, SPLIT_MAX).map((id) => all.find((x) => x.ws.id === id)!)
    : []
  // the Sandbox reads the pane already made (and any kept answer): each Workspace's uncommitted count, with no read of its own
  const [reports, setReports] = useState<Readonly<Record<string, readonly WorkspaceInfo[]>>>({})
  const report = useCallback((sandbox: string, workspaces: readonly WorkspaceInfo[]) => setReports((r) => (r[sandbox] === workspaces ? r : { ...r, [sandbox]: workspaces })), [])
  const [counts, setCounts] = useState<Readonly<Record<string, number>>>({})
  const reportCount = useCallback((ws: string, n: number) => setCounts((c) => (c[ws] === n ? c : { ...c, [ws]: n })), [])
  const share = useMemo(() => ({ branchName, report, reportCount, unmounted, mine }), [branchName, report, reportCount, unmounted, mine])
  const infoOf = (p: MountPlace, ws: MountedWorkspace): WorkspaceInfo | undefined =>
    (reports[p.sandbox] ?? cachedAnswer<{ workspaces?: WorkspaceInfo[] }>(`sandbox:${p.sandbox}`)?.workspaces)?.find((w) => w.ws === ws.id) ?? infoFor?.(p.sandbox, ws.id)
  // each listed Workspace's uncommitted count, when neither the Sandbox read nor its pane gave one: `workspace status`
  // as a background read, one at a time, once per mount (the rail's amber numbers and the hover card's Changes)
  const statusAsked = useRef(new Set<string>())
  useEffect(() => {
    const want = all.filter(({ ws, place }) => !ws.unheld && !ws.session && !statusAsked.current.has(`${ws.id}@${ws.mountedAt ?? ''}`)
      && infoOf(place, ws)?.dirty == null && counts[ws.id] === undefined).slice(0, STATUS_READS)
    if (!want.length) return
    let live = true
    void (async () => {
      for (const { ws } of want) {
        if (!live) return
        statusAsked.current.add(`${ws.id}@${ws.mountedAt ?? ''}`)
        try {
          const st = await api.call<WorkspaceStatus>('GET', `/api/workspaces/${enc(ws.id)}/status`, undefined, { priority: 'background', share: true })
          if (live) reportCount(ws.id, st.changes_count ?? st.changes.length)
        } catch { /* left unknown: the hover card says — */ }
      }
    })()
    return () => { live = false }
  }, [all, counts]) // eslint-disable-line react-hooks/exhaustive-deps
  // the rail (owner 2026-12-12): a Sandbox folds to its head; a filter once the list is long; idle Sandboxes as chips
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set())
  const fold = (sandbox: string) => setFolded((now) => { const next = new Set(now); if (next.has(sandbox)) next.delete(sandbox); else next.add(sandbox); return next })
  const [filter, setFilter] = useState('')
  const needle = filter.trim().toLowerCase()
  const matches = (ws: MountedWorkspace) => !needle || [ws.name, ws.project, ws.branch].some((x) => x?.toLowerCase().includes(needle))
  const where = (p: MountPlace) => p.host ? t('platformHost') : p.sandbox
  // "This chat" only marks a row among others' (a conversation's own list is all its own: no tag on every row)
  const allOurs = all.length > 0 && all.every((x) => ours(x.ws))
  const manyMachines = new Set((places ?? []).map((p) => p.machine).filter(Boolean)).size > 1
  const machineWords = (p: MountPlace) => [p.machine, p.host ? null : t('sandboxWord')].filter(Boolean).join(' · ')
  // who ran commands there: the transcript's own entries (a mount or a status read is no command)
  const runsOf = (ws: MountedWorkspace) => sinceMount(index.byWs.get(ws.id), ws).filter((e) => e.method === 'workspace.exec')
  const usersOf = (ws: MountedWorkspace) => [...new Set(runsOf(ws).map((e) => e.agent))]
  const branchWords = (branch: string) => branchName?.(branch) ?? branch
  // who mounted it: a dsh session by its title, any other caller as LayerFS names it
  const callerWords = (caller: string) => { const id = parseDshCaller(caller)?.sessionId; return id ? agentName(id) : caller === ADMIN_CALLER ? t('hostAgent') : caller }
  const now = Date.now()
  // after a team run whose agents unmounted their Workspaces: how many this chat used (its own Workspace not counted)
  const earlier = useMemo(() => mine ? new Set(events.filter((e) => e.execWs && mine.has(e.agent) && !isSessionWorkspace(e.execWs)).map((e) => e.execWs!)).size : 0, [events, mine])

  // ↑ ↓ move between the rail's rows (Home / End to the ends); the row moved to is chosen
  const railKeys = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
    const items = [...(e.currentTarget.closest('[role="tablist"]')?.querySelectorAll<HTMLButtonElement>('[data-ws-item]') ?? [])]
    const at = items.indexOf(e.currentTarget)
    const next = e.key === 'Home' ? items[0] : e.key === 'End' ? items.at(-1) : items[at + (e.key === 'ArrowDown' ? 1 : -1)]
    if (!next) return
    e.preventDefault()
    next.focus()
    next.click()
  }

  // the list and the console fill the tab down to the window's bottom (a phone: the CSS's own heights)
  const fill = useFillHeight()
  const pageClass = clsx(css.page, flush && css.pageFlush)
  if (!places && error) return <div className={pageClass}><ErrorState title={t('mountsReadFailed')} error={error} retryLabel={t('retry')} onRetry={reload} /></div>
  if (!places) return <div className={pageClass}><Loading label={t('loading')} /></div>

  return (
    <PaneShareContext.Provider value={share}>
    <div className={pageClass} data-mounts={project}>
      {crumbs}
      {mine ? <div className={css.brandBar}><BrandLine t={t} /></div> : null}
      {note ? <p className={css.note}>{note}</p> : null}
        <div className={css.ide} ref={fill.ref} style={fill.height ? { ['--ide-fill' as string]: `${fill.height}px` } : undefined}>
          <nav className={css.side} aria-label={t('tabSandbox')}>
            <div className={css.sideHead}>
              <span className={css.sideTitle}>{t('tabSandbox')}</span><span className={css.count}>{all.length}</span>
              {layoutKey && all.length > 1 ? (
                <span className={css.layoutSwitch} role="group" aria-label={t('wsLayout')}>
                  <button type="button" aria-pressed={!split} onClick={() => setLayout('single')} data-layout="single">{t('wsLayoutSingle')}</button>
                  <button type="button" aria-pressed={split} title={t('wsLayoutSplitTip')} onClick={() => setLayout('split')} data-layout="split">{t('wsLayoutSplit')}</button>
                </span>
              ) : null}
              {sideAdd ?? null}
              {!sideAdd && onMount ? (
                <Tooltip label={t('mountWorkspace')}>
                  <Button variant="ghost" size="sm" className={css.iconButton} aria-label={t('mountWorkspace')} icon={<IconPlusOutlineRegular size={14} />} onClick={onMount} data-mount-open />
                </Tooltip>
              ) : null}
            </div>
            {all.length > FILTER_FROM ? (
              <Input className={css.sideFilter} icon={<IconSearchOutlineRegular size={13} />} placeholder={t('wsFilter')} aria-label={t('wsFilter')}
                value={filter} onChange={(e) => setFilter(e.target.value)} data-ws-filter />
            ) : null}
            <div className={css.sideList} role="tablist" aria-orientation="vertical">
              {needle && !all.some((x) => matches(x.ws)) ? <p className={css.sideNone}>{t('wsNoMatch')}</p> : null}
              {all.length === 0 && !places.length ? <p className={css.sideNone}>{t('wsNoneListed')}</p> : null}
              {places.map((p) => {
                const known = placeState?.(p.sandbox)
                const state = known !== undefined ? known : { text: stateWords(p.state, t), bad: p.state === 'broken' }
                const tone = state?.bad ? 'bad' : known === null ? 'ok' : placeTone(p.state)
                const stateText = state ? state.text : stateWords(p.state, t)
                const actions = placeActions?.(p.sandbox)
                // an idle Sandbox (ready, nothing mounted): a chip in the footer, not a group
                if (onPlaceMount && p.workspaces.length === 0 && tone === 'ok' && known === undefined) return null
                const rows = p.workspaces.filter(matches)
                if (needle && rows.length === 0) return null
                const isFolded = folded.has(p.sandbox) && !needle
                const kind: MachineKind = p.host ? { platform: 'host', ...(isHostName(p.machine) && p.machine === 'linux-host' ? { os: 'linux' as const } : {}) } : kindOf(p.machine)
                // the machine's name in grey only when it says more than its mark (a machine named "docker" beside the whale does not)
                const machineWord = p.machine && !p.host && p.machine.toLowerCase() !== kind.platform.toLowerCase() ? p.machine : null
                return (
                  <section key={p.sandbox} className={css.place} data-place={p.sandbox} data-place-on={placeOn === p.sandbox ? '' : undefined}>
                    <div className={css.placeHead} data-place-head tabIndex={placeOn === p.sandbox ? -1 : undefined} onBlur={() => setPlaceOn((on) => (on === p.sandbox ? null : on))}
                      title={[p.host ? where(p) : p.sandbox, machineWords(p)].filter(Boolean).join('\n')}>
                      {p.workspaces.length > 0 ? (
                        <button type="button" className={css.placeFold} aria-expanded={!isFolded} aria-label={t(isFolded ? 'wsUnfold' : 'wsFold', { name: p.sandbox })}
                          onClick={() => fold(p.sandbox)} data-place-fold={p.sandbox}>
                          <IconChevronDownOutlineRegular size={12} />
                        </button>
                      ) : <span className={css.placeFold} aria-hidden="true" />}
                      {/* its machine's provider (Docker, Apple, Lima…; the box when unknown), bare (no tile) and no status dot: dimmed and
                          the state's word when the Sandbox is not ready; This computer and every Sandbox draw it alike (owner 2026-12-12, 2026-12-13) */}
                      <span className={clsx(css.machineMark, css.placeGlyph, css.placeMark)} aria-hidden="true" data-place-provider={kind.platform} data-tone={tone}><ProviderGlyph kind={kind} /></span>
                      <span className={css.placeName}>{p.host ? where(p) : placeName?.(p.sandbox) ?? p.sandbox}</span>
                      {/* a project's Workspaces on more than one machine (a PostgreSQL Store): each Sandbox says which */}
                      {/* its machine, in grey: on a list that is not one machine's own (a project's, a conversation's) */}
                      {(manyMachines || !oneMachine) && machineWord ? <span className={css.placeMachine}>{machineWord}</span> : null}
                      {/* no dot: the word only when it is not ready (a Sandbox on its way, stopped, broken) */}
                      {isFolded ? <span className={css.count}>{p.workspaces.length}</span> : null}
                      <span className={clsx(css.placeState, state?.bad && css.bad)} data-place-state={tone}>
                        {tone === 'ok' ? <span className={css.srOnly}>{stateText}</span> : stateText}
                      </span>
                      {actions ? <span className={css.placeActions}>{actions}</span> : null}
                    </div>
                    {p.workspaces.length === 0 && placeEmpty ? placeEmpty(p.sandbox) : null}
                    {isFolded ? null : rows.map((ws) => {
                      const on = ws.id === current?.ws.id
                      const run = ws.running.at(-1)
                      const runner = run ? parseDshCaller(run.caller)?.sessionId : undefined
                      const users = usersOf(ws)
                      const info = infoOf(p, ws)
                      const n = info?.dirty != null ? (overlayDirty(info.dirty) ? overlayCount(info.dirty) : 0) : counts[ws.id] ?? 0
                      const changed = info?.pendingMerge ? '!' : n > 0 ? String(n) : null
                      const last = runsOf(ws).at(-1)?.at
                      // the project only when the list spans several (the machine page, a conversation's list)
                      const wsProject = ws.project ?? info?.project ?? undefined
                      const showProject = !!wsProject && wsProject !== project
                      const moved = info?.headMovedSinceMount === true
                      const row = (
                        <button key={ws.id} type="button" role="tab" aria-selected={on} tabIndex={on ? 0 : -1} data-ws-item={ws.id}
                          className={css.item} data-running={run ? '' : undefined} data-fresh={focus === ws.id ? '' : undefined} data-in-split={split && shown.some((x) => x.ws.id === ws.id) ? '' : undefined}
                          onClick={() => choose(ws.id)} onKeyDown={railKeys}>
                          {/* a Workspace is a mounted tree: the folder mark, under its Sandbox's name (owner 2026-12-13) */}
                          <span className={css.itemMark} aria-hidden="true" data-ws-mark><IconFolderCloseRegular size={13} /></span>
                          <span className={css.itemName}>{ws.name}</span>
                          {showProject ? <span className={css.itemProject} data-ws-project={wsProject}><LayerfsGlyph size={11} mono /><span className={css.itemProjectText}>{shortProject(wsProject)}</span></span> : null}
                          <span className={css.itemFacts}>
                            {wsTag?.(ws) ?? null}
                            {ours(ws) && !wsTag && !allOurs ? <span className={css.tag}>{t('thisChat')}</span> : null}
                            {ws.unheld ? <span className={clsx(css.tag, css.itemUnheld)} data-ws-unheld>{t('wsNotHeldShort')}</span> : null}
                            {moved ? <span className={css.itemMoved} aria-label={t('wsMovedTip', { branch: branchWords(ws.branch ?? '') })}>↗</span> : null}
                            {changed ? <span className={css.itemChanged} aria-label={changed === '!' ? t('wsMergeWaiting') : t('wsChangedTip', { n: changed })} data-ws-changed={changed}>{changed}</span> : null}
                          </span>
                          {run ? (
                            <span className={css.itemUse} style={runner ? { ['--lane' as string]: laneOf(runner) } : undefined}>
                              <span className={css.srOnly}>{t('wsStateRunning')}: </span>{runner ? agentName(runner) : run.caller === ADMIN_CALLER ? t('hostAgent') : t('wsOtherClient')} · <span className={css.mono}>{run.program ?? t('wsRunningNow')}</span>
                            </span>
                          ) : null}
                        </button>
                      )
                      // hover (or keyboard focus): the Workspace's project, Branch, Commit, changes and who mounted it when
                      const facts: [string, ReactNode][] = [
                        ...(wsProject ? [[t('wsCardProject'), <span className={css.cardValue}><LayerfsGlyph size={12} mono />{wsProject}</span>] as [string, ReactNode]] : []),
                        ...(ws.branch ? [[t('wsCardBranch'), <span className={css.cardValue}><i className={css.cardHue} style={{ ['--hue' as string]: laneColor(ws.branch) }} />{branchWords(ws.branch)}</span>] as [string, ReactNode]] : []),
                        ...(info?.base ? [[t('wsCardCommit'), <span className={css.cardValue}><span className={css.mono}>{info.base.slice(0, 10)}</span><span className={moved ? css.cardWarn : css.cardQuiet}>{moved ? t('wsMovedTip', { branch: branchWords(ws.branch ?? '') }) : t('wsAtHead')}</span></span>] as [string, ReactNode]] : []),
                        [t('wsCardChanges'), <span className={changed ? css.cardWarn : css.cardQuiet}>{changed === '!' ? t('wsMergeWaiting') : changed ? t('wsChangedTip', { n: changed }) : info?.dirty != null || counts[ws.id] != null ? t('wsCardClean') : '—'}</span>],
                        ...(ws.mountedAt != null ? [[t('wsCardMounted'), <span className={css.cardQuiet}>{[ago(ws.mountedAt, now, t), ws.caller ? callerWords(ws.caller) : null].filter(Boolean).join(' · ')}</span>] as [string, ReactNode]] : []),
                        ...(users.length ? [[t('wsCardRanBy'), <span className={css.cardQuiet}>{users.map(agentName).join(', ')}{last != null ? ` · ${ago(last, now, t)}` : ''}</span>] as [string, ReactNode]] : []),
                      ]
                      return (
                        <div key={ws.id} className={css.rowHover}><HoverCard inline fitContent grouped openDelayMs={450} anchor={row}
                          content={(
                            <span className={css.card} data-ws-card={ws.id}>
                              <span className={css.cardTitle}>{ws.name}</span>
                              <span className={css.cardFacts}>{facts.map(([k, v]) => <span key={k} className={css.cardRow}><span className={css.cardKey}>{k}</span>{v}</span>)}</span>
                            </span>
                          )} /></div>
                      )
                    })}
                  </section>
                )
              })}
            </div>
            {onPlaceMount ? (() => {
              const idle = places.filter((p) => p.workspaces.length === 0 && placeState?.(p.sandbox) === undefined && placeTone(p.state) === 'ok')
              return idle.length ? (
                <div className={css.idle} data-idle-sandboxes>
                  <span className={css.idleTitle}>{t('wsIdleSandboxes')}</span>
                  <span className={css.idleChips}>
                    {idle.map((p) => (
                      <span key={p.sandbox} className={css.idleChip} data-place={p.sandbox}>
                        <ProviderGlyph kind={kindOf(p.machine)} />
                        <span className={css.idleName} data-place-head>{p.sandbox}</span>
                        <Tooltip label={t('wsMountIn', { name: p.sandbox })}>
                          <button type="button" className={css.idleAdd} aria-label={t('wsMountIn', { name: p.sandbox })} onClick={() => onPlaceMount(p.sandbox)} data-place-mount={p.sandbox}>
                            <IconPlusOutlineRegular size={12} />
                          </button>
                        </Tooltip>
                        {placeActions?.(p.sandbox) ?? null}
                      </span>
                    ))}
                  </span>
                </div>
              ) : null
            })() : null}
          </nav>
          {split && drawSplit(shown.length, !!current) ? (
            <section className={clsx(css.pane, css.split)} data-split={shown.length} aria-label={t('wsLayoutSplit')}>
              {shown.map((x) => (
                <div key={x.ws.id} className={css.splitPane} data-ws-pane={x.ws.id} data-on={x.ws.id === current?.ws.id ? '' : undefined} onFocusCapture={() => setPick(x.ws.id)}>
                  <PaneShareContext.Provider value={{ ...share, hide: () => hide(x.ws.id) }}>
                    <div className={css.paneFill}>{renderPane(x)}</div>
                  </PaneShareContext.Provider>
                </div>
              ))}
            </section>
          ) : current ? (
            <section className={css.pane} role="tabpanel" aria-label={current.ws.name} data-ws-pane={current.ws.id}>
              <div className={css.paneFill}>{renderPane(current)}</div>
            </section>
          ) : all.length === 0 && !(keepEmpty && places.length) ? (
            <section className={clsx(css.pane, css.paneNone)} data-mounts-empty>
              {/* nothing mounted: the title and one button, where the Workspace would show (the same frame as every Workspaces tab) */}
              <p className={css.emptyTitle}>{emptyTitle ?? t('mountsNone', { project: project.slice(project.indexOf('/') + 1) })}</p>
              {onMount ? <Button variant="primary" size="sm" className={css.press} icon={<IconPlusOutlineRegular size={14} />} onClick={onMount} data-mount-open>{t('mountWorkspace')}</Button> : null}
              {earlier > 0 ? <p className={css.earlier} data-mounts-earlier>{t(earlier === 1 ? 'mountsEarlierOne' : 'mountsEarlier', { n: earlier })}</p> : null}
              {emptyMore ?? null}
            </section>
          ) : <section className={css.pane} data-ws-pane-empty>{/* `emptyPane` says there is none; with Workspaces listed and none chosen (after an unmount), the person picks one */}{(emptyPaneKind(all.length) === 'none' ? emptyPane : null) ?? <p className={css.paneEmpty}>{t('wsPickOne')}</p>}</section>}
        </div>
    </div>
    </PaneShareContext.Provider>
  )
}
