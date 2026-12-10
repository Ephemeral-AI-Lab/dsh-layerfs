/**
 * One Workspace as a terminal: a head (name, branch, mount path, maximize,
 * ⋯ and ×), the transcript of the commands this host ran there, and a prompt
 * line. Enter sends exactly the typed line to `workspace.exec` through
 * POST /api/workspaces/<ws>/commands; output appears when the command ends
 * (LayerFS 2.0 answers it then, never live), which a running row says.
 * Unmount (in ⋯) unmounts plainly when nothing would be lost; otherwise it
 * asks first and says what goes (uncommitted changes, a running command),
 * and only then discards or forces (terminal.ts `unmountPlan`;
 * docs/specs/sandbox-terminals.md). In a split the × only hides the pane.
 *
 * `layout="ide"` (the Workspaces tab's editor side): the head becomes the
 * Workspace's strip, its name and Branch with Commit (and
 * "Committed <id>" in its place for a moment after), ⋯ (Files, Copy path,
 * Unmount), over its tabs; under the command box a status bar holds what
 * runs, CPU, memory and the mount path. Each command is a block
 * (ui/CommandBlock.tsx); the box takes several lines (Shift+Enter), earlier
 * lines (↑, Ctrl+R) and path completion (Tab).
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react'
import clsx from 'clsx'
import {
  Button, IconBranchOutlineRegular, IconCheckOutlineRegular, IconCloseOutlineRegular, IconCopyOutlineRegular, IconFolderCloseRegular, IconFullscreenOutlineRegular, IconQuestionOutlineRegular,
  IconRefreshOutlineRegular, Input, MenuItemButton, Modal, Tooltip, useDismissOnOutsidePointer,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { StatusDot } from '../ui/StatusDot.tsx'
import { enc } from '../api.ts'
import { bytes, shortId } from '../files/format.ts'
import { ConfirmDialog, Field, MoreMenu, Refusal, touchField } from '../ui/index.tsx'
import { useMachinesContext } from './context.tsx'
import { sessionParts } from '../logs/session-words.ts'
import { alsoRunning, overlayCount, overlayDirty, runnerOf, workspaceChanges, workspaceMemory, workspaceName, type RunningCommand, type SandboxCommand, type WorkspaceInfo, type WorkspaceStatus } from './model.ts'
import { completions, completionTarget, duration, historyMatches, historyStep, mountLabel, onFirstLine, onLastLine, paneStore, refusedUnmount, sharedStart, transcript, unmountPlan, type Row, type UnmountFacts } from './terminal.ts'
import { CommandBlock, joinStreams } from '../ui/CommandBlock.tsx'
import { useQuery } from '../ui/use-query.ts'
import { OTHER_AGENT, useAgentCommands, type AgentCommand } from '../views/command-items.ts'
import { isSessionWorkspace } from '../views/model.ts'
import { AgentCommandBlock } from '../views/AgentCommandBlock.tsx'
import { useWorkspaceCalls } from './workspace-calls.ts'
import { cpuWords, latestRate, type UsageTrack } from './workspace-usage.ts'
import { WorkspaceChanges } from './WorkspaceChanges.tsx'
import { WorkspaceFiles } from './WorkspaceFiles.tsx'
import { busyLabel } from './BusyLabel.tsx'
import { laneColor } from '../views/lanes.ts'
import { branchLabel as branchWords } from '../files/labels.ts'

/** The tabs of a Workspace in the IDE: its terminal, what is uncommitted, its files. */
const WORKSPACE_VIEWS = ['terminal', 'changes', 'files'] as const
export type WorkspaceView = typeof WORKSPACE_VIEWS[number]
const VIEW_LABEL = { terminal: 'wsViewTerminal', changes: 'wcTitle', files: 'wfTitle' } as const
/** A tab asked for from another page (`openWorkspaceAt`, SandboxTerminals.tsx), read once by the Workspace's pane. */
const VIEW_ASK_KEY = 'dsh-layerfs:sandbox-workspace-view:'
export function askWorkspaceView(sandbox: string, ws: string, view: WorkspaceView): void {
  try { sessionStorage.setItem(VIEW_ASK_KEY + sandbox, JSON.stringify({ ws, view })) } catch { /* a blocked store shows the terminal */ }
}
function askedWorkspaceView(sandbox: string, ws: string): WorkspaceView | null {
  try {
    const ask = JSON.parse(sessionStorage.getItem(VIEW_ASK_KEY + sandbox) ?? 'null') as { ws?: unknown, view?: unknown } | null
    return ask?.ws === ws && (WORKSPACE_VIEWS as readonly unknown[]).includes(ask.view) ? ask.view as WorkspaceView : null
  } catch { return null }
}
import css from './terminal.module.css'

const POLL_MS = 1500
/** Lines an empty terminal offers to run. */
const STARTERS = ['ls -la', 'pwd', 'df -h .'] as const
/** The tallest the command box grows, in lines. */
const INPUT_LINES = 6
/** The keys the ? panel lists: the keys, then the dictionary key of what they do. */
const SHORTCUTS = [
  ['↵', 'termKeyRun'], ['⇧ ↵', 'termKeyNewline'], ['↑ ↓', 'termKeyHistory'], ['⌃ R', 'termKeySearch'],
  ['⇥', 'termKeyComplete'], ['⌃ C', 'termKeyCancel'], ['⌃ L', 'termKeyClear'],
] as const

/** How long a button's success word stays (Copied). */
const DONE_MS = 1200
/** How long "Committed <id>" stays where Commit was. */
const COMMITTED_MS = 4000
/** Whose commands the transcript shows. */
const FILTERS = ['all', 'agents', 'mine'] as const
type Filter = typeof FILTERS[number]
const FILTER_LABEL = { all: 'termShowAll', agents: 'termShowAgents', mine: 'termShowMine' } as const

/** What the list over the command box offers: earlier lines (Ctrl+R) or the paths Tab can complete. */
type Suggest = { kind: 'history', index: number } | { kind: 'paths', index: number, items: { label: string, value: string }[] }
/** How close to the bottom (px) still counts as following the output. */
const STICK_PX = 24

export interface TerminalPaneProps {
  sandbox: string
  ws: WorkspaceInfo
  /** Commands can run: the Sandbox runs and its daemon answered. */
  canRun: boolean
  maximized: boolean
  active: boolean
  onFocus: () => void
  onMaximize: () => void
  /** The Workspace changed (a command ended, a commit, an unmount): read the Sandbox again. */
  onChanged: () => void
  /** A finished command, for the page's screen-reader announcement. */
  onAnnounce: (text: string) => void
  /** `ide`: the Workspaces tab's editor side (strip head, fills its column); default the grid pane. */
  layout?: 'pane' | 'ide' | undefined
  /** ide: show the Files tab. */
  onOpenFiles?: (() => void) | undefined
  /** ide: the Workspace's CPU track, for the CPU chip. */
  track?: UsageTrack | undefined
  /** When it was mounted (the project page knows): the agents' commands start there. */
  mountedAt?: number | null | undefined
  /** An agent's name when the page knows a better one than the log's (a subagent's label). */
  agentName?: ((id: string) => string | undefined) | undefined
  /** ide: more entries for the ⋯ menu (the project page's Open on machine page). */
  moreItems?: ((dismiss: () => void) => ReactNode) | undefined
  /** Shown in a split: the × only takes this view away (the Workspace stays mounted). */
  onHide?: (() => void) | undefined
  /** After this pane unmounted its Workspace: the list chooses what shows next (never someone else's Workspace). */
  onUnmounted?: (() => void) | undefined
  /** Who mounted it, in words, when it is not the person's own (nor this conversation's): Unmount asks first. */
  mountedBy?: string | null | undefined
  /** A session Branch (`dsh.<hex>`) by its chat's title (views/branch-label.ts). */
  branchName?: ((branch: string) => string | undefined) | undefined
  /** ide: the uncommitted count once known (the Workspaces list shows it on the Workspace's card). */
  onCount?: ((n: number) => void) | undefined
}

/**
 * Which keys just appeared: those seen in the first reads (`SETTLE_MS` after
 * mount) are old; any later one is fresh (its block fades in, with a brief
 * highlight) and stays so.
 */
function useFresh(keys: readonly string[]): (key: string) => boolean {
  const born = useRef(Date.now())
  const known = useRef(new Set<string>())
  const fresh = useRef(new Set<string>())
  const settled = Date.now() - born.current > SETTLE_MS
  for (const k of keys) {
    if (known.current.has(k)) continue
    known.current.add(k)
    if (settled) fresh.current.add(k)
  }
  return (k) => fresh.current.has(k)
}
const SETTLE_MS = 2500

/** A word that shows for `ms` after `flash()` (a button's Copied). */
function useFlash(ms = DONE_MS): [boolean, () => void] {
  const [on, setOn] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  return [on, () => { setOn(true); clearTimeout(timer.current); timer.current = setTimeout(() => setOn(false), ms) }]
}

/** One Workspace's commands, newest first, polled while one runs and read again on its events. */
function useWorkspaceLog(ws: string): { items: SandboxCommand[] | null, error: unknown, reload: () => void } {
  const { api } = useMachinesContext()
  const [items, setItems] = useState<SandboxCommand[] | null>(null)
  const [error, setError] = useState<unknown>(null)
  const read = useCallback(() => {
    api.call<{ items: SandboxCommand[] }>('GET', `/api/workspaces/${enc(ws)}/commands`).then((r) => { setItems(r.items); setError(null) }, setError)
  }, [api, ws])
  useEffect(read, [read])
  useEffect(() => api.onEvent('sandbox-command', (event) => { if ((event.data as { ws?: string })?.ws === ws) read() }), [api, ws, read])
  const running = !!items?.some((c) => c.state === 'running')
  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => { if (document.visibilityState === 'visible') read() }, POLL_MS)
    return () => clearInterval(timer)
  }, [running, read])
  return { items, error, reload: read }
}

/** Re-render every second while `on`, so a running command's time moves. */
function useTick(on: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!on) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [on])
  return on ? now : Date.now()
}

export function TerminalPane({ sandbox, ws, canRun, maximized, active, onFocus, onMaximize, onChanged, onAnnounce, layout = 'pane', onOpenFiles, track, mountedAt, agentName, moreItems, branchName, onCount, onHide, onUnmounted, mountedBy }: TerminalPaneProps): ReactNode {
  const { t, tw, api, refusal, logsT } = useMachinesContext()
  const log = useWorkspaceLog(ws.ws)
  const pane = useSyncExternalStore(paneStore.subscribe, () => paneStore.get(ws.ws))
  const [starting, setStarting] = useState(false)
  const [notice, setNotice] = useState<{ text: string, tone?: 'error' } | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [committing, setCommitting] = useState(false)
  // "Committed <id>" where Commit was, for a few seconds (there was no feedback, 2026-12-11)
  const [committed, flashCommitted] = useFlash(COMMITTED_MS)
  const [committedText, setCommittedText] = useState('')
  const [copied, flashCopied] = useFlash()
  // Unmount's question: what would be lost (null: not asking)
  const [unmounting, setUnmounting] = useState<UnmountFacts | null>(null)
  const [cancelling, setCancelling] = useState(false)
  // the Workspace's tabs (ide layout): its terminal, what is uncommitted, its files; the terminal unless another page asked for one
  const [view, setView] = useState<WorkspaceView>(() => (layout === 'ide' ? askedWorkspaceView(sandbox, ws.ws) ?? 'terminal' : 'terminal'))
  // the ask is answered once: the next visit shows the terminal again
  useEffect(() => {
    if (layout === 'ide' && askedWorkspaceView(sandbox, ws.ws)) try { sessionStorage.removeItem(VIEW_ASK_KEY + sandbox) } catch { /* kept */ }
  }, [layout, sandbox, ws.ws])
  const tabKeys = (e: KeyboardEvent<HTMLButtonElement>) => {
    const at = WORKSPACE_VIEWS.indexOf(view)
    const next = e.key === 'ArrowRight' ? (at + 1) % WORKSPACE_VIEWS.length : e.key === 'ArrowLeft' ? (at + WORKSPACE_VIEWS.length - 1) % WORKSPACE_VIEWS.length
      : e.key === 'Home' ? 0 : e.key === 'End' ? WORKSPACE_VIEWS.length - 1 : -1
    if (next < 0) return
    e.preventDefault()
    setView(WORKSPACE_VIEWS[next]!)
    document.getElementById(`lfs-ws-tab-${ws.ws}-${WORKSPACE_VIEWS[next]}`)?.focus()
  }
  const input = useRef<HTMLTextAreaElement>(null)
  const [suggest, setSuggest] = useState<Suggest | null>(null)
  const [keysOpen, setKeysOpen] = useState(false)
  const keysRoot = useRef<HTMLDivElement>(null)
  useDismissOnOutsidePointer(keysRoot, keysOpen, setKeysOpen)
  const scroller = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const [behind, setBehind] = useState(false)
  // a log older than this mount belongs to an earlier Workspace of the same name (a Sandbox removed and made
  // again outside this host keeps its old log): never shown as this one's
  const since = mountedAt ?? ws.mountedAt ?? null
  const entries = since == null ? log.items ?? [] : (log.items ?? []).filter((e) => e.startedAt >= since - 1000)
  const running = entries.find((e) => e.state === 'running') ?? null
  const busy = starting || !!running
  // commands LayerFS says run here that this pane did not start: by the exact exec ids of its own log, never by an id's prefix
  const others = alsoRunning(ws, new Set(entries.map((e) => e.id)))
  const now = useTick(!!running || others.length > 0)
  // the changes chip: the count only (LayerFS's overlay size is its overlay file's folder entry, the same for every
  // Workspace, edited or not: never shown, 2026-12-11)
  const changes = ws.pendingMerge || ws.dirty != null ? workspaceChanges(ws) : null
  /** Who started a command, in words: a session as the Logs page names it, this app, a tag, or another client. */
  const who = (r: RunningCommand): string => {
    const by = runnerOf(r)
    if (by.kind === 'session') return [t('alsoBySession', { name: by.title ?? by.sessionId.slice(0, 8) }), ...(r.session && logsT ? sessionParts(r.session, logsT) : [])].join(' · ')
    return by.kind === 'dsh' ? t('alsoByDsh') : by.kind === 'tag' ? t('alsoByTag', { tag: by.tag }) : t('alsoByOther')
  }
  const alsoLine = (r: RunningCommand): string => t('alsoRunning', { program: r.program ?? t('alsoProgramUnknown'), age: r.started > 0 ? duration(Math.max(1, Math.floor((now - r.started) / 1000)) * 1000) : '—', who: who(r) })
  /** The running chip for another client's command: program, age and who started it. */
  const otherChip = (r: RunningCommand): string => t('wsCardOther', { program: r.program ?? t('alsoProgramUnknown'), age: r.started > 0 ? duration(Math.max(1, Math.floor((now - r.started) / 1000)) * 1000) : '—', who: who(r) })
  // the memory chip: what the programs hold; the file cache the group is charged for is its tooltip
  const memory = workspaceMemory(ws.usage)
  const rows = transcript(entries, pane.clearedAt, now)
  // what moves the Changes panel: a command that ended, the overlay's counts, a commit's notice
  const changesTick = `${entries.filter((e) => e.state !== 'running').length}:${ws.dirty?.entries ?? ''}:${ws.dirty?.inodes ?? ''}:${notice?.text ?? ''}`
  const name = workspaceName(ws)
  const label = mountLabel(ws.path)
  // the prompt's folder: each line starts in the Workspace's own folder
  const folder = `~/${ws.path.replace(/\/+$/, '').split('/').pop() || name}`
  const branchText = ws.branch ? branchName?.(ws.branch) ?? branchWords(ws.branch, t as unknown as Parameters<typeof branchWords>[1]) : ''
  // the uncommitted count: the Sandbox read's, else (a LayerFS that does not report it there) `workspace status`,
  // read once and again only when something moved (a command ended, a commit): no polling
  const statusRead = useQuery(() => api.call<WorkspaceStatus>('GET', `/api/workspaces/${enc(ws.ws)}/status`), [api, ws.ws],
    { refresh: [changesTick], cache: `ws-status:${ws.ws}`, enabled: layout === 'ide' && ws.dirty == null && !isSessionWorkspace(ws.ws) && canRun })
  const changedN = ws.dirty != null ? (overlayDirty(ws.dirty) ? overlayCount(ws.dirty) : 0)
    : statusRead.data ? statusRead.data.changes_count ?? statusRead.data.changes.length : 0
  const changedKnown = ws.dirty != null || !!statusRead.data
  useEffect(() => { if (changedKnown) onCount?.(changedN) }, [changedKnown, changedN, onCount])
  // dsh's own Workspace of a project session records checkpoints: it is shown, nobody types in it
  const own = isSessionWorkspace(ws.ws)

  // what the agents ran here, with the commands typed in this terminal, one timeline
  const calls = useWorkspaceCalls(api, sandbox, ws.ws, mountedAt)
  const agentItems = useAgentCommands(api, calls.events, ws.name ?? name).filter((i) => i.at > pane.clearedAt)
  const [filter, setFilter] = useState<Filter>('all')
  const whoOf = (agent: string) => agentName?.(agent) ?? calls.titles.get(agent)
    ?? (agent === OTHER_AGENT ? t('alsoByOther') : t('alsoBySession', { name: agent.replace(/^session-/, '').slice(0, 8) }))
  // one stable hue per agent name, the same as the Workspaces list draws it
  const laneOf = (agent: string) => laneColor(whoOf(agent))
  // blocks that appear while the pane is shown fade in; a command that ends while shown is fresh again (its result chip lands)
  const isFresh = useFresh([...rows.map((r) => `${r.id}:${r.state}`), ...agentItems.map((i) => i.key)])
  const timeline: ({ kind: 'mine', at: number, row: Row } | { kind: 'agent', at: number, item: AgentCommand })[] = [
    ...(filter === 'agents' ? [] : rows.map((row) => ({ kind: 'mine' as const, at: row.at, row }))),
    ...(filter === 'mine' ? [] : agentItems.map((item) => ({ kind: 'agent' as const, at: item.at, item }))),
  ].sort((a, b) => a.at - b.at)

  // a command that ended: tell the page (the Workspace may have changed) and screen readers
  const seen = useRef<Map<string, string> | null>(null)
  useEffect(() => {
    if (!log.items) return
    const before = seen.current
    seen.current = new Map(log.items.map((e) => [e.id, e.state]))
    if (!before) return
    let ended = false
    for (const e of log.items) {
      if (before.get(e.id) === 'running' && e.state !== 'running') {
        ended = true
        onAnnounce(t('termAnnounce', { name, command: e.command, code: e.exitCode == null ? '—' : String(e.exitCode) }))
      }
    }
    if (ended) onChanged()
  }, [log.items, name, onAnnounce, onChanged, t])

  // follow the output while the reader is at the bottom
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    if (stick.current) { el.scrollTop = el.scrollHeight; setBehind(false) } else setBehind(true)
  }, [timeline.length, running?.stdoutBytes, running?.stderrBytes, entries[0]?.state, agentItems.filter((i) => !i.loading).length])
  const onScroll = () => {
    const el = scroller.current
    if (!el) return
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight <= STICK_PX
    if (stick.current) setBehind(false)
  }
  const toBottom = () => {
    const el = scroller.current
    if (el) el.scrollTop = el.scrollHeight
    stick.current = true
    setBehind(false)
  }

  useEffect(() => { if (active) input.current?.focus({ preventScroll: true }) }, [active])
  // "/" focuses the command line while this terminal shows and nothing else takes typing (DSH keeps ⌘K for its search)
  useEffect(() => {
    const onSlash = (e: globalThis.KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return
      const box = input.current
      if (!box || !box.offsetParent) return
      const at = e.target as HTMLElement | null
      if (at && (at.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(at.tagName))) return
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return
      e.preventDefault()
      box.focus({ preventScroll: true })
    }
    document.addEventListener('keydown', onSlash)
    return () => document.removeEventListener('keydown', onSlash)
  }, [])

  /** Run the typed line, or `again` (Run again, a starter) leaving the draft alone. */
  const run = async (again?: string) => {
    const line = again ?? pane.draft
    if (!line.trim() || busy || !canRun) return
    setStarting(true); setError(null); setNotice(null)
    stick.current = true
    try {
      await api.call('POST', `/api/workspaces/${enc(ws.ws)}/commands`, { command: line })
      if (again === undefined) paneStore.patch(ws.ws, { draft: '', cursor: -1 })
      log.reload()
    } catch (e) {
      setError(e)
      if ((e as { code?: string })?.code === 'NoSuchWorkspace' || (e as { code?: string })?.code === 'NotMounted') onChanged()
    } finally { setStarting(false) }
  }
  const cancel = () => {
    if (!running || cancelling) return
    setCancelling(true)
    api.call('POST', `/api/workspaces/${enc(ws.ws)}/cancel`, { id: running.id }).then(log.reload, setError).finally(() => setCancelling(false))
  }
  const history = entries.map((e) => e.command)
  const matches = suggest?.kind === 'history' ? historyMatches(history, pane.draft) : []
  const options = suggest?.kind === 'paths' ? suggest.items : matches.map((c) => ({ label: c, value: c }))
  const accept = (value: string | undefined) => {
    setSuggest(null)
    if (value !== undefined) paneStore.patch(ws.ws, { draft: value, cursor: -1 })
  }

  // Tab: the folders and files the last word can name, read once per folder until the Workspace changes
  const listings = useRef(new Map<string, Promise<{ name: string, type: string, change?: string | null }[]>>())
  const listed = useRef('')
  const complete = async () => {
    const draft = pane.draft
    const target = completionTarget(draft)
    if (!target || !ws.project) return
    const fresh = `${ws.ws}:${entries.filter((x) => x.state !== 'running').length}:${ws.dirty?.entries ?? ''}`
    if (listed.current !== fresh) { listed.current = fresh; listings.current.clear() }
    let listing = listings.current.get(target.dir)
    if (!listing) {
      listing = api.call<{ items?: { name: string, type: string, change?: string | null }[] }>('GET', `/api/workspaces/${enc(ws.ws)}/files?path=${enc(target.dir)}&project=${enc(ws.project)}&branch=${enc(ws.branch)}${ws.base ? `&at=${enc(ws.base)}` : ''}`)
        .then((r) => r.items ?? [], () => [])
      listings.current.set(target.dir, listing)
    }
    const words = completions(target, await listing)
    if (!words.length || paneStore.get(ws.ws).draft !== draft) return
    if (words.length === 1) { paneStore.patch(ws.ws, { draft: `${target.head}${words[0]}${words[0]!.endsWith('/') ? '' : ' '}`, cursor: -1 }); return }
    const shared = sharedStart(words)
    if (shared.length > target.base.length + target.prefix.length) paneStore.patch(ws.ws, { draft: target.head + shared, cursor: -1 })
    setSuggest({ kind: 'paths', index: 0, items: words.map((w) => ({ label: w.slice(target.base.length), value: target.head + w })) })
  }

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const box = e.currentTarget
    if (suggest) {
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault()
        const n = options.length
        if (n) setSuggest({ ...suggest, index: (suggest.index + (e.key === 'ArrowUp' ? 1 : -1) + n) % n })
        return
      }
      if ((e.key === 'Enter' || e.key === 'Tab') && !e.nativeEvent.isComposing) { e.preventDefault(); accept(options[suggest.index]?.value); return }
      if (e.key === 'Escape') { e.preventDefault(); setSuggest(null); return }
      if (e.ctrlKey && (e.key === 'r' || e.key === 'R')) { e.preventDefault(); if (options.length) setSuggest({ ...suggest, index: (suggest.index + 1) % options.length }); return }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.altKey && !e.nativeEvent.isComposing) { e.preventDefault(); void run(); return }
    const caret = box.selectionStart ?? 0
    if (!e.altKey && ((e.key === 'ArrowUp' && onFirstLine(pane.draft, caret)) || (e.key === 'ArrowDown' && onLastLine(pane.draft, caret)))) {
      e.preventDefault()
      const saved = pane.cursor < 0 ? pane.draft : pane.saved
      const step = historyStep(history, pane.cursor, e.key === 'ArrowUp' ? -1 : 1, saved)
      paneStore.patch(ws.ws, { cursor: step.cursor, draft: step.text, saved })
      return
    }
    if (e.ctrlKey && (e.key === 'r' || e.key === 'R')) { e.preventDefault(); setSuggest({ kind: 'history', index: 0 }); return }
    if (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.altKey && caret === pane.draft.length && completionTarget(pane.draft)) { e.preventDefault(); void complete(); return }
    if (e.ctrlKey && (e.key === 'c' || e.key === 'C')) {
      const target = e.currentTarget
      const selected = target.selectionStart !== target.selectionEnd || !!window.getSelection()?.toString()
      if (busy) { e.preventDefault(); cancel() } else if (!selected) { e.preventDefault(); paneStore.patch(ws.ws, { draft: '', cursor: -1 }) }
      return
    }
    if (e.ctrlKey && (e.key === 'l' || e.key === 'L')) { e.preventDefault(); paneStore.patch(ws.ws, { clearedAt: Date.now() }); setNotice(null); return }
    if (e.key === 'Escape' && maximized) { e.preventDefault(); onMaximize(); return }
    // Esc clears the command line (its text stays in ↑ only if it was run)
    if (e.key === 'Escape' && pane.draft) { e.preventDefault(); paneStore.patch(ws.ws, { draft: '', cursor: -1 }) }
  }

  /** What runs here now: this terminal's command and every other client's. */
  const runningNow = (): string[] => [...(running ? [running.command.split(/\s+/)[0] ?? ''] : []), ...others.map((r) => r.program ?? '')]
  /** Sends the unmount (`discard` / `force` only once the person was told what goes). */
  const sendUnmount = async (plan: { discard: boolean, force: boolean }) => {
    const q = [plan.discard ? 'discard=1' : null, plan.force ? 'force=1' : null].filter(Boolean).join('&')
    await api.call('DELETE', `/api/workspaces/${enc(ws.ws)}${q ? `?${q}` : ''}`)
    paneStore.forget(ws.ws)
    onAnnounce(t('unmountDone', { name }))
    onUnmounted?.()
    onChanged()
  }
  /** Unmount…: plainly when nothing is lost; else (or when LayerFS refuses the plain one) ask first. */
  const unmount = async () => {
    setError(null)
    const facts: UnmountFacts = { changed: changedKnown ? changedN : null, pendingMerge: !!ws.pendingMerge, running: runningNow(), mountedBy }
    if (unmountPlan(facts).ask) { setUnmounting(facts); return }
    try { await sendUnmount({ discard: false, force: false }) } catch (e) {
      const refused = refusedUnmount(e, facts)
      if (refused) setUnmounting(refused); else setError(e)
    }
  }

  const focusPrompt = () => {
    onFocus()
    if (!window.getSelection()?.toString()) input.current?.focus({ preventScroll: true })
  }

  // the terminal: what else runs here, the transcript, and the prompt (beside the Changes panel when it is open)
  const terminal = (
    <>
      <div ref={scroller} className={css.scroll} onScroll={onScroll} role="log" aria-live="off" tabIndex={0}>
        {rows.length === 0 && agentItems.length === 0 && !notice && log.items && canRun && !own ? (
          <div className={css.starter} data-term-starter>
            <p className={css.starterText}>{t('termEmptyHint')}</p>
            <div className={css.starterChips}>
              {STARTERS.map((c) => <button key={c} type="button" className={css.starterChip} onMouseUp={(e) => e.stopPropagation()} onClick={() => void run(c)}>{c}</button>)}
            </div>
          </div>
        ) : null}
        {timeline.map((x) => x.kind === 'mine'
          ? <TranscriptRow key={x.row.id} row={x.row} who={agentItems.length ? t('termYou') : undefined} canRerun={canRun && !busy && !own} onRerun={() => void run(x.row.command)} onCancel={cancel} cancelling={cancelling} fresh={isFresh(`${x.row.id}:${x.row.state}`)} />
          : <AgentCommandBlock key={x.item.key} item={x.item} t={t} who={whoOf(x.item.agent)} lane={laneOf(x.item.agent)} notKept={t('termCommandNotKept')} loading={t('termLoadingOutput')} fresh={isFresh(x.item.key)}
              actions={x.item.typed && !own ? <RerunButton disabled={!canRun || busy} onRerun={() => void run(x.item.typed!)} /> : undefined} />)}
        {notice && (notice.tone === 'error' || layout !== 'ide') && <div key={notice.text} className={clsx(css.line, css.notice, notice.tone === 'error' ? css.err : css.meta)} data-tone={notice.tone ?? 'ok'}>{notice.tone !== 'error' && <IconCheckOutlineRegular size={12} />}{notice.text}</div>}
        {log.error != null && !log.items && <Refusal error={log.error} labels={refusal} compact />}
      </div>
      {behind && <button type="button" className={css.jump} onClick={toBottom}>↓ {t('termJump')}</button>}

      {error != null && <div className={css.errorRow}><Refusal error={error} labels={refusal} compact /></div>}
      {others.length > 0 && (
        // view-only (layerfs-project#178 D3): this page cancels only the commands it started
        <div className={css.also} data-also-running={others.length} title={[t('alsoViewOnly'), ...(others.length > 1 ? others.map(alsoLine) : [])].join('\n')}>
          <StatusDot state="ongoing" size={7} />
          <span className={css.alsoText}>{alsoLine(others[0]!)}</span>
          {others.length > 1 && <span className={css.alsoMore}>{t('alsoRunningMore', { n: String(others.length - 1) })}</span>}
        </div>
      )}
      {own ? <div className={clsx(css.promptRow, css.offline)} data-term-own>{t('termOwnWorkspace')}</div>
        : canRun
        ? (
          <div className={css.promptRow}>
            {suggest ? (
              <div className={css.suggest} role="listbox" id={`lfs-term-suggest-${ws.ws}`} aria-label={suggest.kind === 'history' ? t('termSearchLabel') : t('termCompleteLabel')}
                onMouseUp={(e) => e.stopPropagation()}>
                <div className={css.suggestHead}>{suggest.kind === 'history' ? t('termSearchLabel') : t('termCompleteLabel')}</div>
                {options.length === 0 ? <div className={css.suggestEmpty}>{t('termSearchNone')}</div> : [...options].reverse().map((o) => {
                  const i = options.indexOf(o)
                  return (
                    <div key={o.value} role="option" id={`lfs-term-opt-${ws.ws}-${i}`} aria-selected={i === suggest.index} className={css.suggestItem}
                      onMouseDown={(e) => { e.preventDefault(); accept(o.value) }}>{o.label}</div>
                  )
                })}
              </div>
            ) : null}
            <span className={css.cwd} aria-hidden="true" title={ws.path}>{folder}</span>
            <span className={css.dollar} aria-hidden="true">$</span>
            <textarea ref={input} data-term-input className={css.input} value={pane.draft} rows={Math.min(INPUT_LINES, pane.draft.split('\n').length)}
              spellCheck={false} autoComplete="off" autoCapitalize="off" aria-label={t('termInputLabel', { name })} placeholder={t('termPlaceholder')}
              aria-autocomplete="list" aria-expanded={!!suggest} aria-controls={suggest ? `lfs-term-suggest-${ws.ws}` : undefined}
              aria-activedescendant={suggest && options.length ? `lfs-term-opt-${ws.ws}-${suggest.index}` : undefined}
              onKeyDown={onKey} onBlur={() => setSuggest(null)}
              onChange={(e) => { if (suggest?.kind === 'paths') setSuggest(null); else if (suggest) setSuggest({ ...suggest, index: 0 }); paneStore.patch(ws.ws, { draft: e.target.value, cursor: -1 }) }} />
            <div className={css.keys} ref={keysRoot} onMouseUp={(e) => e.stopPropagation()}>
              <Tooltip label={t('termKeys')} disabled={keysOpen}>
                <Button size="sm" className={css.iconButton} aria-label={t('termKeys')} aria-expanded={keysOpen} icon={<IconQuestionOutlineRegular size={14} />}
                  onClick={() => setKeysOpen((v) => !v)} />
              </Tooltip>
              {keysOpen ? (
                <div className={css.keysPanel} role="dialog" aria-label={t('termKeys')}>
                  <dl className={css.keysList}>
                    {SHORTCUTS.map(([keys, what]) => (
                      <div key={what} className={css.keysRow}><dt>{keys.split(' ').map((k) => <kbd key={k} className={css.kbd}>{k}</kbd>)}</dt><dd>{t(what)}</dd></div>
                    ))}
                  </dl>
                </div>
              ) : null}
            </div>
          </div>
        )
        : <div className={clsx(css.promptRow, css.offline)}>{t('termOffline')}</div>}
      {layout === 'ide' ? (
        <div className={css.statusBar} data-term-status>
          {busy
            ? <span className={css.status} data-tone="active" data-chip="running"><StatusDot state="ongoing" size={7} /><span className={css.statusText}>{running ? running.command : t('wsCardIdle')}</span></span>
            // a command another client started (an agent's CLI call): named, with who started it, never "Idle"
            : others.length > 0
              ? <span className={css.status} data-tone="active" data-chip="running-other" title={[t('alsoViewOnly'), ...others.map(alsoLine)].join('\n')}><StatusDot state="ongoing" size={7} /><span className={css.statusText}>{otherChip(others[0]!)}{others.length > 1 ? ` ${t('alsoRunningMore', { n: String(others.length - 1) })}` : ''}</span></span>
              : <span className={css.status} data-chip="idle">{t('wsCardIdle')}</span>}
          {cpuWords(latestRate(track)) != null && <span className={css.status} data-chip="cpu"><span className={css.statusKey}>{t('wsCardCpu')}</span>{t('wsCardCpuValue', { n: cpuWords(latestRate(track))! })}</span>}
          {memory && <span className={css.status} data-chip="memory" title={memory.cache != null ? t('wsCardMemoryTip', { programs: bytes(memory.programs), cache: bytes(memory.cache) }) : undefined}><span className={css.statusKey}>{t('wsCardMemory')}</span>{bytes(memory.programs)}</span>}
          <span className={css.spacer} />
          {copied ? <span className={css.copied} role="status" data-copied><IconCheckOutlineRegular size={12} />{t('termPathCopied')}</span> : null}
          <span className={css.statusPath} title={ws.path}>{label}</span>
        </div>
      ) : null}
    </>
  )

  return (
    <section className={clsx(css.pane, layout === 'ide' && css.paneIde)} data-active={active || undefined} data-max={maximized || undefined}
      aria-label={t('termInputLabel', { name })} onMouseUp={focusPrompt} onFocusCapture={onFocus}>
      {layout === 'ide' ? (
        <header className={css.ideHead} data-ws-strip={ws.ws}>
          <div className={css.ideTitle}>
            <span className={css.ideName} title={ws.ws}>{name}</span>
            {ws.branch && (
              <span className={css.ideBranch} title={t('wsBranchChipTip', { branch: ws.branch })} data-ws-branch={ws.branch}>
                <IconBranchOutlineRegular size={12} /><span className={css.ideBranchText}>{branchText}</span>
              </span>
            )}
            <span className={css.spacer} />
            {!own && (ws.pendingMerge || changedN > 0) && (
              <button type="button" className={css.ideChanged} data-ws-changed={ws.pendingMerge ? '!' : changedN} title={changes ? tw(changes) : undefined}
                onClick={(e) => { e.stopPropagation(); setView('changes') }}>{ws.pendingMerge ? t('wsMergeWaitingShort') : t('wsChangedCount', { n: String(changedN) })}</button>
            )}
            {!own && (committed ? (
              // where Commit was: what it made, for a few seconds
              <span className={css.committed} role="status" data-ws-committed>{committedText}</span>
            ) : (
              <Tooltip label={!canRun ? t('termCommitWhyOffline') : changedN > 0 ? t('termCommitTip', { n: String(changedN) }) : changedKnown ? t('termCommitNothingTip') : t('termCommitUnknownTip')} portal>
                <span className={css.btnWrap} data-idle={changedKnown && changedN === 0 && !ws.pendingMerge ? '' : undefined}>
                  {/* a clean Workspace has nothing to commit: Commit keeps its place but shows only once there are changes (design spec §4, 2026-12-11) */}
                  <Button size="sm" variant={changedN > 0 ? 'primary' : 'outline'} className={css.press} icon={<IconCheckOutlineRegular size={13} />}
                    disabled={!canRun || (changedKnown && changedN === 0)}
                    aria-label={t('termCommit')} data-ws-commit={changedN > 0 ? 'changes' : 'clean'}
                    onClick={(e) => { e.stopPropagation(); setError(null); setCommitting(true) }}><span className={css.btnLabel}>{t('termCommit')}</span></Button>
                </span>
              </Tooltip>
            ))}
            <MoreMenu label={t('termMore', { name })} className={css.iconButton}>
              {(dismiss) => (
                <>
                  {onOpenFiles && <MenuItemButton icon={<IconFolderCloseRegular size={14} />} onSelect={() => { dismiss(); onOpenFiles() }}>{t('wsCardFiles')}</MenuItemButton>}
                  <MenuItemButton icon={<IconCopyOutlineRegular size={14} />} onSelect={() => { dismiss(); void navigator.clipboard?.writeText(ws.path).then(() => { flashCopied(); onAnnounce(t('termPathCopied')) }) }}>{t('termCopyPath')}</MenuItemButton>
                  {moreItems?.(dismiss)}
                  {!own && (
                    <MenuItemButton danger separatorBefore icon={<IconCloseOutlineRegular size={14} />} disabled={!canRun}
                      onSelect={() => { dismiss(); void unmount() }} data-ws-unmount={ws.ws}>
                      {t('termUnmount')}
                    </MenuItemButton>
                  )}
                </>
              )}
            </MoreMenu>
            {/* a split's ×: this view goes, the Workspace stays mounted (Unmount is in ⋯) */}
            {onHide ? (
              <Tooltip label={t('termHide', { name })}>
                <Button size="sm" className={css.iconButton} aria-label={t('termHide', { name })} data-split-hide={ws.ws}
                  icon={<IconCloseOutlineRegular size={14} />} onClick={(e) => { e.stopPropagation(); onHide() }} />
              </Tooltip>
            ) : null}
          </div>
          <div className={css.ideBar}>
          <div className={css.ideTabs} role="tablist" aria-label={t('wsViews', { name })}>
            {WORKSPACE_VIEWS.map((key) => {
              const on = view === key
              // the Changes tab's count: the overlay's, a ! while a merge is pending, none when LayerFS does not report it (the host's)
              const count = key === 'changes' ? (ws.pendingMerge ? '!' : changedN > 0 ? String(changedN) : null) : null
              const tip = key === 'changes' ? [t(VIEW_LABEL[key]), count, changes && tw(changes)].filter(Boolean).join(' · ') : ''
              return (
                <Tooltip key={key} label={tip} disabled={!count && !changes || key !== 'changes'} side="bottom" delayMs={160} portal>
                  <button type="button" role="tab" id={`lfs-ws-tab-${ws.ws}-${key}`} aria-selected={on} aria-controls={`lfs-ws-view-${ws.ws}`} tabIndex={on ? 0 : -1}
                    className={css.ideTab} data-ws-tab={key} aria-label={tip || undefined}
                    onClick={(e) => { e.stopPropagation(); setView(key) }} onKeyDown={tabKeys}>
                    {t(VIEW_LABEL[key])}
                    {count ? <span className={css.ideTabCount} data-tone={count === '!' ? 'warning' : undefined}>{count}</span> : null}
                  </button>
                </Tooltip>
              )
            })}
          </div>
          {agentItems.length > 0 && view === 'terminal' ? (
            <div className={css.filters} role="group" aria-label={t('termShowLabel')}>
              {FILTERS.map((f) => (
                <button key={f} type="button" className={css.filter} aria-pressed={filter === f} data-term-filter={f}
                  onClick={(e) => { e.stopPropagation(); setFilter(f) }}>{t(FILTER_LABEL[f])}</button>
              ))}
            </div>
          ) : null}
          </div>
        </header>
      ) : (
      <header className={css.head}>
        <span className={css.name} title={ws.ws}>{name}</span>
        {ws.branch && <span className={css.branch} title={ws.branch}>{branchText}</span>}
        <span className={css.path} title={ws.path}>{label}</span>
        {changes && <span className={css.changes} data-ws-changes data-tone={changes.tone}>{tw(changes)}</span>}
        {busy && <StatusDot state="ongoing" size={7} />}
        <span className={css.spacer} />
        <Tooltip label={maximized ? t('termRestore') : t('termMaximize')}>
          <Button size="sm" className={css.iconButton} aria-label={maximized ? t('termRestore') : t('termMaximize')} aria-pressed={maximized}
            icon={<IconFullscreenOutlineRegular size={14} />} onClick={(e) => { e.stopPropagation(); onMaximize() }} />
        </Tooltip>
        <MoreMenu label={t('termMore', { name })} className={css.iconButton}>
          {(dismiss) => (
            <>
              <MenuItemButton disabled={!canRun || (changedKnown && changedN === 0)} onSelect={() => { dismiss(); setError(null); setCommitting(true) }}>{t('termCommit')}</MenuItemButton>
              <MenuItemButton icon={<IconCopyOutlineRegular size={14} />} onSelect={() => { dismiss(); void navigator.clipboard?.writeText(ws.path) }}>{t('termCopyPath')}</MenuItemButton>
            </>
          )}
        </MoreMenu>
        <Tooltip label={t('termUnmountName', { name })}>
          <Button size="sm" className={css.iconButton} aria-label={t('termUnmountName', { name })} disabled={!canRun}
            icon={<IconCloseOutlineRegular size={14} />} onClick={(e) => { e.stopPropagation(); void unmount() }} />
        </Tooltip>
      </header>
      )}

      {layout === 'ide' ? (
        <div className={css.ideView} id={`lfs-ws-view-${ws.ws}`} role="tabpanel" aria-labelledby={`lfs-ws-tab-${ws.ws}-${view}`} data-ws-view={view}>
          {/* the terminal stays mounted behind the other tabs: its scroll and stream go on */}
          <div className={css.ideTerm} hidden={view !== 'terminal'}>{terminal}</div>
          {view === 'changes' && <WorkspaceChanges ws={ws} tick={changesTick} />}
          {view === 'files' && <WorkspaceFiles ws={ws} tick={changesTick} />}
        </div>
      ) : terminal}

      {committing && (
        <CommitDialog ws={ws} name={name} onClose={() => setCommitting(false)}
          onDone={(text) => { setCommitting(false); setNotice({ text }); setCommittedText(text); flashCommitted(); onAnnounce(text); onChanged() }} />
      )}
      {unmounting && (
        <UnmountDialog name={name} facts={unmounting} onClose={() => setUnmounting(null)} run={(plan) => sendUnmount(plan)} />
      )}
    </section>
  )

}

/** Commit the Workspace (workspace.commit). */
function CommitDialog({ ws, name, onClose, onDone }: { ws: WorkspaceInfo, name: string, onClose: () => void, onDone: (text: string, unchanged: boolean) => void }): ReactNode {
  const { t, api, refusal } = useMachinesContext()
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState<unknown>(null)
  const submit = async () => {
    setSaving(true); setFailed(null)
    try {
      const result = await api.call<any>('POST', `/api/workspaces/${enc(ws.ws)}/commit`, message.trim() ? { message: message.trim() } : {})
      const unchanged = result?.unchanged === true
      onDone(unchanged ? t('termUpToDate') : t('termCommitted', { commit: shortId(typeof result?.commit === 'string' ? result.commit : null) }), unchanged)
    } catch (e) { setFailed(e) } finally { setSaving(false) }
  }
  return (
    <Modal open onClose={() => { if (!saving) onClose() }} title={t('termCommitTitle', { name })} closeLabel={t('close')} className={css.dialog}
      footer={(
        <>
          <Button variant="outline" disabled={saving} onClick={onClose}>{t('cancel')}</Button>
          <Button variant="primary" className={css.press} disabled={saving} aria-busy={saving || undefined} onClick={() => void submit()}>
            {busyLabel(saving, t('termCommitAction'), t('termCommitting'))}
          </Button>
        </>
      )}>
      <Field label={t('termCommitMessage')}>
        <Input className={touchField} value={message} onChange={(e) => setMessage(e.target.value)} placeholder={t('termCommitPlaceholder')}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); if (!saving) void submit() } }} autoFocus />
      </Field>
      {failed != null && <Refusal error={failed} labels={refusal} compact />}
    </Modal>
  )
}

/** Unmount's question: what goes (terminal.ts `unmountPlan`), then the unmount with `discard` / `force` as needed. */
function UnmountDialog({ name, facts, onClose, run }: { name: string, facts: UnmountFacts, onClose: () => void, run: (plan: { discard: boolean, force: boolean }) => Promise<unknown> }): ReactNode {
  const { t, refusal } = useMachinesContext()
  const plan = unmountPlan(facts)
  return (
    <ConfirmDialog onClose={onClose} title={t('unmountTitle', { name })} action={plan.discard ? t('unmountDiscardAction') : t('unmountAction')}
      labels={{ cancel: t('cancel'), close: t('close'), refusal }} run={() => run(plan)}>
      <ul className={css.lossList} data-unmount-loses>
        {plan.lose.map((l, i) => (
          <li key={i}>{l.key === 'unmountLoseRunning' ? t(l.key, { cmd: l.cmd || t('alsoProgramUnknown') }) : l.key === 'unmountLoseOther' ? t(l.key, { who: l.who }) : 'n' in l ? t(l.key, { n: String(l.n) }) : t(l.key)}</li>
        ))}
      </ul>
    </ConfirmDialog>
  )
}

/** Run again: the command once more in this Workspace. */
function RerunButton({ disabled, onRerun }: { disabled: boolean, onRerun: () => void }): ReactNode {
  const { t } = useMachinesContext()
  return (
    <Tooltip label={t('cb_rerun')}>
      <Button size="sm" className={css.iconButton} aria-label={t('cb_rerun')} disabled={disabled} icon={<IconRefreshOutlineRegular size={13} />} onClick={onRerun} />
    </Tooltip>
  )
}

function TranscriptRow({ row, who, canRerun, onRerun, onCancel, cancelling, fresh }: { row: Row, who?: string | undefined, canRerun: boolean, onRerun: () => void, onCancel: () => void, cancelling: boolean, fresh: boolean }): ReactNode {
  const { t } = useMachinesContext()
  const running = row.state === 'running'
  const failed = row.state !== 'exited' || row.exitCode !== 0
  const notes = [
    row.stdoutOmitted > 0 ? t('termOmitted', { total: bytes(row.stdoutBytes) }) : null,
    row.stdoutBinary ? t('termBinary', { size: bytes(row.stdoutBytes) }) : null,
    row.stderrOmitted > 0 ? t('termOmitted', { total: bytes(row.stderrBytes) }) : null,
    row.stderrBinary ? t('termBinary', { size: bytes(row.stderrBytes) }) : null,
    row.state === 'unknown' ? t('termUnknown') : null,
    // LayerFS answers an exec's output only when it ends (or is cancelled): say so while it runs
    running && !row.stdout && !row.stderr ? t('termOutputAtEnd') : null,
  ].filter(Boolean)
  return (
    <CommandBlock t={t} data-term-row={row.id} command={row.command} running={running} who={who}
      output={row.state === 'failed' ? row.error ?? '' : joinStreams(row.stdout, row.stderr, !running && failed)}
      exitCode={row.state === 'exited' ? row.exitCode : row.state === 'unknown' ? null : undefined}
      signal={row.state === 'cancelled' ? t('termCancelled') : row.state === 'failed' ? t('cb_failed') : undefined}
      at={row.at} duration={duration(row.ms)} note={notes.length ? notes.join(' · ') : undefined} fresh={fresh}
      actions={running ? <Button size="sm" variant="ghost" className={css.press} disabled={cancelling} aria-busy={cancelling || undefined} onClick={onCancel}>{cancelling ? `${t('termCancelling')}…` : t('cb_cancel')}</Button> : <RerunButton disabled={!canRerun} onRerun={onRerun} />} />
  )
}
