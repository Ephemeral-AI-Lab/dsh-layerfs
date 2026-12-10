/**
 * A project's Workspaces tab: what mounts the project now (this computer's
 * direct mounts and each Sandbox's) as the conversation Workspaces tab lists
 * it, and the chosen Workspace in the machine page's Workspace terminal
 * (TerminalPane): its Terminal, Changes and Files, with the commands every
 * conversation (and its subagents) and other clients ran there and the ones
 * typed here in one timeline.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useMachinesContext } from '../machines/context.tsx'
import { MountForProjectDialog } from '../machines/MountForProject.tsx'
import { WorkspacePane } from '../machines/WorkspacePane.tsx'
import { openStorage } from '../projects/navigation.ts'
import { HOST_AGENT, OTHER_AGENT } from '../views/command-items.ts'
import { writeDetailTab } from './tabs.ts'
import { MenuItemButton } from '@deepseek-ai/dsh-client-ui-primitives'
import { LOGS_EVENT, parseDshCaller, type LabeledLine, type LogsProjectAnswer } from '../../shared/logs.ts'
import { enc, type LayerfsApi } from '../api.ts'
import { LoadError, Loading, MoreMenu, uiCss } from '../ui/index.tsx'
import { useSessionRows, type SessionsSource } from '../views/hooks.ts'
import type { Translate } from '../views/locale.ts'
import { sessionBranchName } from '../views/branch-label.ts'
import { agentTree, buildSandboxMap, rootOf, type MapAgent, type MountedWorkspace, type MountPlace } from '../views/model.ts'
import { MountsView, usePoll, useProjectMounts } from '../views/SandboxView.tsx'
import type { StorageDialog } from './dialogs.tsx'
import type { StorageT } from './locale.ts'
import { refusalLabels, SessionTag } from './parts.tsx'
import { sandboxStateWords } from './model.ts'
import type { SandboxInfo } from './types.ts'

/** What the Storage page needs of the conversation views to draw the map. */
export interface ProjectMapShare {
  /** The conversation views' `t` (the map's copy). */
  t: Translate
  /** DSH's session list, for subagent trees and titles. */
  sessions: SessionsSource | undefined
}

const LIMIT = 500
/** Agent ids of the calls made outside conversations. */
const HOST = HOST_AGENT
const OTHER = OTHER_AGENT
/** Calls that change what is open: when one appears, the Sandbox list is reread. */
const SHAPE = new Set(['sandbox.create', 'sandbox.remove', 'workspace.mount', 'workspace.unmount'])

const keyOf = (line: LabeledLine) => `${line.at}|${line.tag ?? ''}|${line.argv.join('\u0000')}`
const agentOf = (line: LabeledLine) => parseDshCaller(line.caller)?.sessionId ?? (line.caller === 'dsh-admin' ? HOST : OTHER)
const opOf = (line: LabeledLine) => `${line.argv[0]}.${String(line.argv[1] ?? '').replaceAll('_', '-')}`

/**
 * `logs.project`, reread when the log grows: newest `LIMIT` lines, merged so a
 * reread does not reset the replay.
 */
function useProjectCalls(api: LayerfsApi, project: string, sandboxes: readonly string[] | undefined, tick: number) {
  const [lines, setLines] = useState<LabeledLine[] | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [hasMore, setHasMore] = useState(false)
  const [grow, setGrow] = useState(0)
  const known = (sandboxes ?? []).join('|')
  useEffect(() => { setLines(null); setError(null) }, [project])
  // One read at a time: a refresh while one runs queues one more (the scan is a heavy host
  // read and the log grows every second in a run); another project or Sandbox set replaces it.
  const flight = useRef<{ key: string } | null>(null)
  const queued = useRef(false)
  const scope = `${project}\u0000${known}\u0000${sandboxes === undefined}`
  const current = useRef(scope)
  current.current = scope
  useEffect(() => {
    if (sandboxes === undefined) return
    if (flight.current?.key === scope) { queued.current = true; return }
    let live = true
    const token = { key: scope }
    flight.current = token
    const done = () => {
      if (flight.current !== token) return
      flight.current = null
      if (queued.current && live) { queued.current = false; setGrow((n) => n + 1) }
    }
    api.op<LogsProjectAnswer>('logs.project', { project, sandboxes: known ? known.split('|') : [], limit: LIMIT }).finally(done).then((answer) => {
      if (!live) return
      setError(null)
      setHasMore(answer.has_more && answer.lines.length >= LIMIT)
      setLines((had) => {
        // Same lines: keep the array, so the map does not rebuild.
        if (had && had.length === answer.lines.length && had.every((l, i) => keyOf(l) === keyOf(answer.lines[i]))) return had
        return answer.lines
      })
    }, (e) => { if (live) setError(e) })
    // A refresh keeps this read (its answer is still this scope's); another scope or unmount drops it.
    return () => { if (current.current !== token.key) live = false }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, project, known, tick, grow, sandboxes === undefined])
  useEffect(() => () => { current.current = '' }, [])
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const later = () => { if (!timer) timer = setTimeout(() => { timer = undefined; if (document.visibilityState === 'visible') setGrow((n) => n + 1) }, 3000) }
    // The event names the project of the appended calls when it can; another
    // project's calls leave this map alone (a window that mixed projects names none).
    const mine = (e: { data?: any }) => { if (!e.data?.project || e.data.project === project) later() }
    const offs = [api.onEvent(LOGS_EVENT, mine), api.onEvent('layerfs-checkpoint', later), api.onEvent('connection', later)]
    return () => { offs.forEach((off) => off()); if (timer) clearTimeout(timer) }
  }, [api, project])
  return { lines, error, hasMore }
}

export function ProjectSandboxes({ api, t: ts, share, project, tick, onDialog }: {
  api: LayerfsApi
  t: StorageT
  share: ProjectMapShare
  project: string
  tick: number
  onDialog: (d: StorageDialog) => void
}): ReactNode {
  const t = share.t
  const [closed, setClosed] = useState(0)
  // What mounts the project is read again on a refresh, a Close, a poll, and when the calls open or close something.
  const [shape, setShape] = useState(0)
  const poll = usePoll(15_000)
  const mounts = useProjectMounts(api, project, [tick, closed, shape, poll])
  // + / Mount a Workspace: the chat tab's dialog, this project fixed (UI pass)
  const [mounting, setMounting] = useState(false)
  const [focus, setFocus] = useState<string | null>(null)
  const names = useMemo(() => mounts.sandboxes?.map((b) => b.name), [mounts.sandboxes])
  const calls = useProjectCalls(api, project, mounts.sandboxes || mounts.error ? names ?? [] : undefined, tick)
  const shapeCount = useMemo(() => calls.lines?.filter((l) => l.outcome === 'ok' && SHAPE.has(opOf(l))).length ?? 0, [calls.lines])
  const lastShape = useRef(shapeCount)
  useEffect(() => { if (lastShape.current !== shapeCount) { lastShape.current = shapeCount; setShape((n) => n + 1) } }, [shapeCount])

  // The list's own rows (state, op, owner) for the state words and Close.
  const boxes = mounts.sandboxes as readonly SandboxInfo[] | undefined
  const { byId, title, label } = useSessionRows(share.sessions)
  // Agents: each conversation tree that called, newest activity first, then the calls outside conversations.
  const { agents, byAgent } = useMemo(() => {
    const byAgent: Record<string, LabeledLine[]> = {}
    const newest = new Map<string, number>()
    for (const line of calls.lines ?? []) {
      const id = agentOf(line)
      ;(byAgent[id] ??= []).push(line)
      const root = id === HOST || id === OTHER ? id : rootOf(id, byId)
      newest.set(root, Math.max(newest.get(root) ?? 0, line.at))
    }
    for (const [id, row] of Object.entries(byId)) if (row?.running && byAgent[id]) newest.set(rootOf(id, byId), Date.now())
    const roots = [...newest.keys()].filter((id) => id !== HOST && id !== OTHER).sort((a, b) => newest.get(b)! - newest.get(a)!)
    const agents: MapAgent[] = []
    const seen = new Set<string>()
    for (const root of roots) for (const agent of agentTree(root, byId)) if (!seen.has(agent.id)) { seen.add(agent.id); agents.push(agent) }
    // A session that called but is not in DSH's list (removed, or another machine's) stands alone.
    for (const id of Object.keys(byAgent)) if (id !== HOST && id !== OTHER && !seen.has(id)) { seen.add(id); agents.push({ id, depth: 0, running: false }) }
    for (const id of [HOST, OTHER]) if (byAgent[id]) agents.push({ id, depth: 0, running: false, ...(id === OTHER && byAgent[HOST] ? { joins: HOST } : {}) })
    return { agents, byAgent }
  }, [calls.lines, byId])
  const events = useMemo(() => buildSandboxMap(agents, null, byAgent).events, [agents, byAgent])

  const lineTitle = useCallback((id: string) => byAgent[id]?.find((l) => l.dsh?.title)?.dsh?.title, [byAgent])
  // A conversation by its title (a subagent by the label it was delegated under), the calls outside conversations by where they came from.
  const agentName = useCallback((id: string) => id === HOST ? t('hostAgent') : id === OTHER ? t('otherClients')
    : label(id) ?? title(id) ?? lineTitle(id) ?? t('untitled'), [t, label, title, lineTitle])
  const placeState = useCallback((box: string) => {
    const info = boxes?.find((b) => b.name === box)
    // the same word and colour as the machine pages (Lost, red; Broken…), never the raw state; nothing while it is ready
    if (info && !info.op && (info.state === 'ready' || info.state === 'running')) return null
    return info ? { text: info.op ? `${info.op.name} · ${info.op.phase}` : sandboxStateWords(info, ts), bad: info.state === 'broken' } : undefined
  }, [boxes, ts])
  const placeActions = useCallback((box: string) => {
    const info = boxes?.find((b) => b.name === box)
    // this computer is no Sandbox to close
    if (!info || box === 'host') return null
    return (
      <>
        <SessionTag sessionId={info.sessionId} t={ts} />
        <MoreMenu label={ts('sandboxMore', { name: box })} disabled={info.state === 'gone' || info.state === 'closing'}>
          {(dismiss) => (
            <MenuItemButton onSelect={() => { dismiss(); onDialog({
              kind: 'confirm', title: ts('closeSandboxConfirm', { name: box }), body: ts('closeSandboxBody'), action: ts('closeSandbox'),
              force: { label: ts('closeSandboxForce'), action: ts('closeSandboxForceAction') },
              run: (force) => api.call('DELETE', `/api/sandboxes/${enc(box)}${force ? '?force=1' : ''}`).then(() => setClosed((n) => n + 1)),
            }) }}>{ts('closeSandbox')}</MenuItemButton>
          )}
        </MoreMenu>
      </>
    )
  }, [boxes, api, onDialog, ts])
  // a session's own Sandbox by the session's title; its raw name is the tooltip
  const placeName = useCallback((box: string) => {
    const id = boxes?.find((b) => b.name === box)?.sessionId
    return id ? label(id) ?? title(id) ?? undefined : undefined
  }, [boxes, label, title])

  // a session Branch by its chat's title, in the list, the pane and the Mount form
  const branchName = useCallback((branch: string) => sessionBranchName(branch, Object.keys(byId), (id) => label(id) ?? title(id)), [byId, label, title])
  // the + (or Mount a Workspace) that opened the dialog gets the focus back when it closes unsent
  const opener = useRef<HTMLElement | null>(null)
  const openMount = () => { opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; setMounting(true) }
  const closeMount = () => { setMounting(false); const el = opener.current; requestAnimationFrame(() => { if (el?.isConnected) el.focus() }) }

  const unsupported = !!calls.error && /unknown-op|no dsh-layerfs operation/i.test(String((calls.error as any)?.code ?? '') + String((calls.error as any)?.message ?? ''))
  if (calls.error && !unsupported && !calls.lines && !mounts.places) return <LoadError title={ts('projectFailed')} error={calls.error} labels={refusalLabels(ts)} retryLabel={ts('retry')} onRetry={() => setShape((n) => n + 1)} />
  if (!calls.lines && !unsupported && !mounts.places) return <Loading label={ts('loading')} />
  const shown = calls.lines?.length ?? 0
  const note = unsupported ? t('projectUnsupported') : shown && calls.hasMore ? t('projectCallsOlder', { n: shown }) : undefined
  return (
    <>
      <MountsView api={api} t={t} project={project} mounts={mounts} events={events} agentName={agentName}
        placeState={placeState} placeActions={placeActions} placeName={placeName} note={note}
        onMount={openMount} focus={focus} branchName={branchName} layoutKey={`project:${project}`} flush
        renderPane={({ ws, place }) => <WorkspacePane key={ws.id} api={api} ws={ws} place={place} agentName={agentName} onChanged={mounts.reload} />} />
      {mounting && (
        <MountForProjectDialog project={project} onClose={closeMount} branchName={branchName}
          onMounted={(ws) => { setMounting(false); setFocus(ws); mounts.reload() }} />
      )}
    </>
  )
}
