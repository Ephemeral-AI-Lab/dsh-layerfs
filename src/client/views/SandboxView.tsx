/**
 * The Workspaces tab (docs/specs/conversation-views.md §5): what mounts the
 * session's project now, this computer's direct mounts and each Sandbox's,
 * as the Machine page's Workspaces tab lists them, and the commands run in
 * the Workspace chosen. The project page's Sandboxes tab shows the same for
 * every conversation (`ProjectSandboxes.tsx`).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { Button, IconBranchOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import { dshCaller, LOGS_EVENT, parseDshCaller, type LabeledLine, type LogsListAnswer } from '../../shared/logs.ts'
import { enc } from '../api.ts'
import { ErrorState, Loading } from '../files/States.tsx'
import { MachineGlyph, MountGlyph, SandboxGlyph } from '../machines/icons.tsx'
import { openWorkspaceAt } from '../machines/SandboxTerminals.tsx'
import type { MachinesView } from '../machines/model.ts'
import { openStorage } from '../projects/navigation.ts'
import { writeDetailTab } from '../storage/tabs.ts'
import { StatusDot } from '../ui/StatusDot.tsx'
import { clockTime, dateTime, useLocaleRevision } from '../ui/locale-sync.ts'
import { useQuery } from '../ui/use-query.ts'
import { isHostName } from '../../shared/host-machine.ts'
import { Gate, useNoComposer, ViewCrumb, type ViewProps } from './FileViews.tsx'
import { useRootState } from './hooks.ts'
import type { Translate } from './locale.ts'
import {
  agentTree, buildSandboxMap, isQuietCall, mergeCalls, mountPlaces, stateWords,
  type MapAgent, type MapBinding, type MapEvent, type MountPlace, type MountSandboxRow, type MountWorkspaceRow, type MountedWorkspace,
} from './model.ts'
import { WorkspaceTerminal } from './WorkspaceTerminal.tsx'
import css from './sandbox.module.css'

/** Agent hues (`--lane-0` … in sandbox.module.css). */
const LANES = 6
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

/** A machine's mark: the platform's brand (Docker, Apple, Lima…) on a small tile. */
function MachineMark({ kind, label }: { kind: MachineKind, label: string }): ReactNode {
  return (
    <span className={css.machineMark} title={label} aria-label={label} role="img">
      {kind.platform === 'unknown' ? <SandboxGlyph size={13} /> : <MachineGlyph platform={kind.platform} os={kind.os} size={13} />}
    </span>
  )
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
  useNoComposer(props.hideComposer, !!state.view?.binding)
  return (
    <Gate state={state} t={t}>
      {(view, project) => <ChatWorkspaces {...props} t={t} project={project} binding={view.binding} root={state.root} byId={state.byId} title={state.title} label={state.label} />}
    </Gate>
  )
}

function ChatWorkspaces({ api, t, project, binding, root, byId, title, label }: ViewProps & {
  project: string
  binding: MapBinding
  root: string
  byId: ReturnType<typeof useRootState>['byId']
  title: (id: string) => string | undefined
  label: (id: string) => string | undefined
}): ReactNode {
  const agents = useMemo(() => agentTree(root, byId), [root, byId])
  const { calls, backfilling } = useAgentCalls(api, agents, root)
  const newestCall = useMemo(() => Object.values(calls).reduce((m, lines) => lines.reduce((n, l) => Math.max(n, l.at), m), 0), [calls])
  const poll = usePoll(MOUNTS_POLL_MS)
  const mounts = useProjectMounts(api, project, [newestCall, poll])
  const events = useMemo(() => buildSandboxMap(agents, binding, calls).events, [agents, binding, calls])
  const mine = useMemo(() => new Set(agents.map((a) => a.id)), [agents])
  const agentName = useCallback((id: string) => {
    const at = agents.findIndex((a) => a.id === id)
    if (at < 0) return label(id) ?? title(id) ?? t('otherConversation')
    return agents[at].depth === 0 ? t('mainAgent') : label(id) ?? title(id) ?? t('subagent', { n: at })
  }, [agents, label, title, t])
  return (
    <MountsView api={api} t={t} project={project} mounts={mounts} events={events} agentName={agentName} mine={mine} binding={binding}
      note={backfilling ? t('olderLoading') : undefined} crumbs={<ViewCrumb label={t('tabSandbox')} t={t} />} />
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
  /** A line over the list (what the calls shown cover). */
  note?: ReactNode
  /** A phone's one-line view marker (the conversation view only). */
  crumbs?: ReactNode
}

/**
 * The mounts as the Machine page's Workspaces tab draws a Sandbox's: a list
 * on the left, this computer's direct mounts first, then each Sandbox with
 * its machine; on the right the chosen Workspace and its commands.
 */
export function MountsView({ api, t, project, mounts, events, agentName, mine, binding, placeState, placeActions, note, crumbs }: MountsViewProps): ReactNode {
  const { places, error, reload } = mounts
  const kindOf = useMachinesNow(api, places?.length ?? 0)
  // Each Workspace's commands by where they ran, refused ones and dsh's own Workspace's included (`execWs`).
  const index = useMemo(() => {
    const byWs = new Map<string, MapEvent[]>()
    for (const e of [...events].sort((a, b) => a.at - b.at)) if (e.execWs) { const list = byWs.get(e.execWs); if (list) list.push(e); else byWs.set(e.execWs, [e]) }
    return { byWs }
  }, [events])
  const laneIndex = useMemo(() => {
    const out = new Map<string, number>()
    for (const e of events) if (!out.has(e.agent)) out.set(e.agent, out.size % LANES)
    return out
  }, [events])
  const laneOf = useCallback((agent: string) => `var(--lane-${laneIndex.get(agent) ?? 0})`, [laneIndex])
  const ours = useCallback((ws: MountedWorkspace) => !!mine && (binding?.ws === ws.id
    || sinceMount(index.byWs.get(ws.id), ws).some((e) => mine.has(e.agent))
    || ws.running.some((r) => { const id = parseDshCaller(r.caller)?.sessionId; return !!id && mine.has(id) })), [mine, binding, index])
  const all = useMemo(() => places?.flatMap((p) => p.workspaces.map((ws) => ({ ws, place: p }))) ?? [], [places])
  const [pick, setPick] = useState<string | null>(null)
  const current = all.find((x) => x.ws.id === pick)
    ?? all.find((x) => !x.ws.session && ours(x.ws)) ?? all.find((x) => !x.ws.session) ?? all[0]
  const where = (p: MountPlace) => p.host ? t('platformHost') : p.sandbox
  const machineWords = (p: MountPlace) => [p.machine, p.host ? null : t('sandboxWord')].filter(Boolean).join(' · ')
  // who ran commands there: the transcript's own entries (a mount or a status read is no command)
  const usersOf = (ws: MountedWorkspace) => [...new Set(sinceMount(index.byWs.get(ws.id), ws).filter((e) => e.method === 'workspace.exec').map((e) => e.agent))]

  if (!places && error) return <div className={css.page}><ErrorState title={t('mountsReadFailed')} error={error} retryLabel={t('retry')} onRetry={reload} /></div>
  if (!places) return <div className={css.page}><Loading label={t('loading')} /></div>
  const open = (x: { ws: MountedWorkspace, place: MountPlace }) => {
    const { place } = x
    if (!place.machine) return
    openWorkspaceAt(place.sandbox, x.ws.id)
    if (place.host) { writeDetailTab('machine', place.machine, 'terminals'); openStorage(api, `machine:${place.machine}`) }
    else { writeDetailTab('sandbox', place.sandbox, 'terminals'); openStorage(api, `sandbox:${place.machine}/${place.sandbox}`) }
  }
  const at = (ms: number) => clockTime(ms, { hour: '2-digit', minute: '2-digit' })

  return (
    <div className={css.page} data-mounts={project}>
      {crumbs}
      {note ? <p className={css.note}>{note}</p> : null}
      {all.length === 0 ? (
        <div className={css.empty} data-mounts-empty>
          <MountGlyph size={18} />
          <p className={css.emptyTitle}>{t('mountsNone', { project: project.slice(project.indexOf('/') + 1) })}</p>
          <p className={css.muted}>{t('mountsNoneBody')}</p>
        </div>
      ) : (
        <div className={css.ide}>
          <nav className={css.side} aria-label={t('tabSandbox')}>
            <div className={css.sideHead}><span className={css.sideTitle}>{t('tabSandbox')}</span><span className={css.count}>{all.length}</span></div>
            <div className={css.sideList} role="tablist" aria-orientation="vertical">
              {places.map((p) => {
                const known = placeState?.(p.sandbox)
                const state = known !== undefined ? known : (['ready', 'running', 'active'].includes(p.state) ? undefined : { text: stateWords(p.state, t), bad: p.state === 'broken' })
                return (
                  <section key={p.sandbox} className={css.place} data-place={p.sandbox}>
                    <div className={css.placeHead} title={[where(p), machineWords(p)].filter(Boolean).join('\n')}>
                      <MachineMark kind={p.host ? { platform: 'host', ...(isHostName(p.machine) && p.machine === 'linux-host' ? { os: 'linux' as const } : {}) } : kindOf(p.machine)} label={p.machine ?? where(p)} />
                      <span className={css.placeName}>{where(p)}</span>
                      <span className={css.placeKind}>{p.host ? t('hostMount') : p.machine}</span>
                      {state ? <span className={clsx(css.placeState, state.bad && css.bad)}>{state.text}</span> : null}
                    </div>
                    {placeActions ? <div className={css.placeActions}>{placeActions(p.sandbox)}</div> : null}
                    {p.workspaces.map((ws) => {
                      const on = ws.id === current?.ws.id
                      const run = ws.running.at(-1)
                      const runner = run ? parseDshCaller(run.caller)?.sessionId : undefined
                      const users = usersOf(ws)
                      return (
                        <button key={ws.id} type="button" role="tab" aria-selected={on} tabIndex={on ? 0 : -1} data-ws-item={ws.id}
                          className={clsx(css.item, ws.session && css.itemQuiet)} onClick={() => setPick(ws.id)} title={ws.id}>
                          <span className={css.dot}>{run ? <StatusDot state="ongoing" size={7} /> : <i className={css.idleDot} />}</span>
                          <span className={css.itemName}>{ws.name}</span>
                          {ours(ws) ? <span className={css.tag}>{t('thisChat')}</span> : null}
                          <span className={css.itemBranch}>{ws.branch ? <><IconBranchOutlineRegular size={11} />{ws.branch}</> : null}</span>
                          <span className={css.itemUse} style={runner ? { ['--lane' as string]: laneOf(runner) } : undefined}>
                            {run ? <>{runner ? agentName(runner) : t('wsOtherClient')} · <span className={css.mono}>{run.program ?? t('wsRunningNow')}</span></>
                              : users.length ? users.map(agentName).join(', ')
                              : ws.session ? t('sessionWorkspaceNote') : t('wsNoCommands')}
                          </span>
                        </button>
                      )
                    })}
                  </section>
                )
              })}
            </div>
          </nav>
          {current ? (
            <section className={css.pane} role="tabpanel" aria-label={current.ws.name}>
              <header className={css.paneHead}>
                <span className={css.paneName}>{current.ws.name}</span>
                {current.ws.branch ? <span className={css.chip} title={current.ws.branch}><IconBranchOutlineRegular size={12} />{current.ws.branch}</span> : null}
                <span className={css.muted} title={project}>{project}</span>
                <span className={css.spacer} />
                <span className={css.muted} title={current.ws.mountedAt ? dateTime(current.ws.mountedAt) : undefined}>
                  {current.place.host ? t('hostMount') : t('inSandbox', { name: current.place.sandbox })}
                  {current.ws.mountedAt ? ` · ${t('mountedAt', { time: at(current.ws.mountedAt) })}` : ''}
                </span>
                {current.place.machine ? (
                  <Button variant="ghost" size="sm" onClick={() => open(current)}>{current.place.host ? t('openOnMachine') : t('openOnSandbox')}</Button>
                ) : null}
              </header>
              <div className={css.paneBody}>
                <WorkspaceTerminal key={current.ws.id} api={api} t={t} events={sinceMount(index.byWs.get(current.ws.id), current.ws)} wsName={current.ws.name}
                  agentName={agentName} laneOf={laneOf} running={current.ws.running} />
              </div>
            </section>
          ) : null}
        </div>
      )}
    </div>
  )
}
