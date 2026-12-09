/**
 * One Workspace as a terminal: a head (name, branch, mount path, maximize,
 * ⋯ and ×), the transcript of the commands this host ran there, and a prompt
 * line. Enter sends exactly the typed line to `workspace.exec` through
 * POST /api/workspaces/<ws>/commands; output appears when the command ends.
 * × closes at once, with no confirmation: it unmounts with discard and force,
 * so uncommitted changes are dropped and running commands are cancelled
 * (docs/specs/sandbox-terminals.md).
 *
 * `layout="ide"` (the Workspaces tab's editor side): the head becomes the
 * Workspace's strip, its name, Branch and path with icon buttons (Commit,
 * Files, Copy path, Close), over a row of figure chips (running, changes,
 * write layer, CPU, memory); the pane fills its column.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react'
import clsx from 'clsx'
import {
  Button, IconCheckOutlineRegular, IconCloseOutlineRegular, IconCopyOutlineRegular, IconFolderCloseRegular, IconFullscreenOutlineRegular, Input, MenuItemButton, Modal, Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { StatusDot } from '../ui/StatusDot.tsx'
import { enc } from '../api.ts'
import { bytes, shortId } from '../files/format.ts'
import { MoreMenu, Refusal, touchField } from '../ui/index.tsx'
import { useMachinesContext } from './context.tsx'
import { sessionParts } from '../logs/session-words.ts'
import { alsoRunning, overlayCount, overlayDirty, runnerOf, workspaceChanges, workspaceMemory, workspaceName, type RunningCommand, type SandboxCommand, type WorkspaceInfo } from './model.ts'
import { duration, historyStep, mountLabel, paneStore, transcript, type Row } from './terminal.ts'
import { cpuWords, latestRate, type UsageTrack } from './workspace-usage.ts'
import { WorkspaceChanges } from './WorkspaceChanges.tsx'
import { WorkspaceFiles } from './WorkspaceFiles.tsx'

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

export function TerminalPane({ sandbox, ws, canRun, maximized, active, onFocus, onMaximize, onChanged, onAnnounce, layout = 'pane', onOpenFiles, track }: TerminalPaneProps): ReactNode {
  const { t, tw, api, refusal, logsT } = useMachinesContext()
  const log = useWorkspaceLog(ws.ws)
  const pane = useSyncExternalStore(paneStore.subscribe, () => paneStore.get(ws.ws))
  const [starting, setStarting] = useState(false)
  const [notice, setNotice] = useState<{ text: string, tone?: 'error' } | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [committing, setCommitting] = useState(false)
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
  const input = useRef<HTMLInputElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const [behind, setBehind] = useState(false)
  const entries = log.items ?? []
  const running = entries.find((e) => e.state === 'running') ?? null
  const busy = starting || !!running
  // commands LayerFS says run here that this pane did not start: by the exact exec ids of its own log, never by an id's prefix
  const others = alsoRunning(ws, new Set(entries.map((e) => e.id)))
  const now = useTick(!!running || others.length > 0)
  // the changes chip: the count only; the overlay file's size is its tooltip, when LayerFS reported one
  const changes = ws.pendingMerge || ws.dirty != null ? workspaceChanges(ws) : null
  const overlayTip = typeof ws.overlayBytes === 'number' ? t('wsOverlayTip', { size: bytes(ws.overlayBytes) }) : undefined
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
  const prompt = ws.name ? `${ws.name}:${label}` : label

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
  }, [rows.length, running?.stdoutBytes, running?.stderrBytes, entries[0]?.state])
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

  const run = async () => {
    const line = pane.draft
    if (!line.trim() || busy || !canRun) return
    setStarting(true); setError(null); setNotice(null)
    stick.current = true
    try {
      await api.call('POST', `/api/workspaces/${enc(ws.ws)}/commands`, { command: line })
      paneStore.patch(ws.ws, { draft: '', cursor: -1 })
      log.reload()
    } catch (e) {
      setError(e)
      if ((e as { code?: string })?.code === 'NoSuchWorkspace' || (e as { code?: string })?.code === 'NotMounted') onChanged()
    } finally { setStarting(false) }
  }
  const cancel = () => {
    if (!running) return
    api.call('POST', `/api/workspaces/${enc(ws.ws)}/cancel`, { id: running.id }).then(log.reload, setError)
  }
  const history = entries.map((e) => e.command)
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.altKey && !e.nativeEvent.isComposing) { e.preventDefault(); void run(); return }
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.altKey) {
      e.preventDefault()
      const saved = pane.cursor < 0 ? pane.draft : pane.saved
      const step = historyStep(history, pane.cursor, e.key === 'ArrowUp' ? -1 : 1, saved)
      paneStore.patch(ws.ws, { cursor: step.cursor, draft: step.text, saved })
      return
    }
    if (e.ctrlKey && (e.key === 'c' || e.key === 'C')) {
      const target = e.currentTarget
      const selected = target.selectionStart !== target.selectionEnd || !!window.getSelection()?.toString()
      if (busy) { e.preventDefault(); cancel() } else if (!selected) { e.preventDefault(); paneStore.patch(ws.ws, { draft: '', cursor: -1 }) }
      return
    }
    if (e.ctrlKey && (e.key === 'l' || e.key === 'L')) { e.preventDefault(); paneStore.patch(ws.ws, { clearedAt: Date.now() }); setNotice(null); return }
    if (e.key === 'Escape' && maximized) { e.preventDefault(); onMaximize() }
  }

  /** × : unmount now, dropping uncommitted changes and cancelling commands (no confirmation). */
  const close = async () => {
    setError(null)
    try {
      await api.call('DELETE', `/api/workspaces/${enc(ws.ws)}?discard=1&force=1`)
      paneStore.forget(ws.ws)
      onChanged()
    } catch (e) { setError(e) }
  }

  const focusPrompt = () => {
    onFocus()
    if (!window.getSelection()?.toString()) input.current?.focus({ preventScroll: true })
  }

  // the terminal: what else runs here, the transcript, and the prompt (beside the Changes panel when it is open)
  const terminal = (
    <>
      {others.length > 0 && (
        // view-only (layerfs-project#178 D3): this page cancels only the commands it started
        <div className={css.also} data-also-running={others.length} title={[t('alsoViewOnly'), ...(others.length > 1 ? others.map(alsoLine) : [])].join('\n')}>
          <StatusDot state="ongoing" size={7} />
          <span className={css.alsoText}>{alsoLine(others[0]!)}</span>
          {others.length > 1 && <span className={css.alsoMore}>{t('alsoRunningMore', { n: String(others.length - 1) })}</span>}
        </div>
      )}

      <div ref={scroller} className={css.scroll} onScroll={onScroll} role="log" aria-live="off" tabIndex={0}>
        {rows.map((row) => <TranscriptRow key={row.id} row={row} prompt={prompt} />)}
        {notice && <div className={clsx(css.line, notice.tone === 'error' ? css.err : css.meta)}>{notice.text}</div>}
        {log.error != null && !log.items && <Refusal error={log.error} labels={refusal} compact />}
      </div>
      {behind && <button type="button" className={css.jump} onClick={toBottom}>↓ {t('termJump')}</button>}

      {error != null && <div className={css.errorRow}><Refusal error={error} labels={refusal} compact /></div>}
      {canRun
        ? (
          <label className={css.promptRow}>
            <span className={css.prompt}>{prompt} <span className={css.dollar}>$</span></span>
            <input ref={input} data-term-input className={css.input} value={pane.draft} spellCheck={false} autoComplete="off" autoCapitalize="off"
              aria-label={t('termInputLabel', { name })} onKeyDown={onKey}
              onChange={(e) => paneStore.patch(ws.ws, { draft: e.target.value, cursor: -1 })} />
          </label>
        )
        : <div className={clsx(css.promptRow, css.offline)}>{t('termOffline')}</div>}
    </>
  )

  return (
    <section className={clsx(css.pane, layout === 'ide' && css.paneIde)} data-active={active || undefined} data-max={maximized || undefined}
      aria-label={t('termInputLabel', { name })} onMouseUp={focusPrompt} onFocusCapture={onFocus}>
      {layout === 'ide' ? (
        <header className={css.ideHead} data-ws-strip={ws.ws}>
          <div className={css.ideTitle}>
            <span className={css.ideName} title={ws.ws}>{name}</span>
            {ws.branch && <span className={css.ideBranch} title={ws.branch}>{ws.branch}</span>}
            <span className={css.path} title={ws.path}>{label}</span>
            <span className={css.spacer} />
            <Button size="sm" variant="outline" icon={<IconCheckOutlineRegular size={13} />} disabled={!canRun} aria-label={t('termCommit')} data-ws-commit
              onClick={(e) => { e.stopPropagation(); setError(null); setCommitting(true) }}><span className={css.btnLabel}>{t('termCommit')}</span></Button>
            {onOpenFiles && (
              <Tooltip label={t('wsCardFiles')}>
                <Button size="sm" className={css.iconButton} aria-label={t('wsCardFiles')} icon={<IconFolderCloseRegular size={14} />}
                  onClick={(e) => { e.stopPropagation(); onOpenFiles() }} />
              </Tooltip>
            )}
            <Tooltip label={t('termCopyPath')}>
              <Button size="sm" className={css.iconButton} aria-label={t('termCopyPath')} icon={<IconCopyOutlineRegular size={14} />}
                onClick={(e) => { e.stopPropagation(); void navigator.clipboard?.writeText(ws.path) }} />
            </Tooltip>
            <Tooltip label={t('termClose', { name })}>
              <Button size="sm" className={css.iconButton} aria-label={t('termClose', { name })} disabled={!canRun}
                icon={<IconCloseOutlineRegular size={14} />} onClick={(e) => { e.stopPropagation(); void close() }} />
            </Tooltip>
          </div>
          <div className={css.ideBar}>
          <div className={css.ideTabs} role="tablist" aria-label={t('wsViews', { name })}>
            {WORKSPACE_VIEWS.map((key) => {
              const on = view === key
              // the Changes tab's count: the overlay's, a ! while a merge is pending, none when LayerFS does not report it (the host's)
              const count = key === 'changes' ? (ws.pendingMerge ? '!' : ws.dirty != null && overlayDirty(ws.dirty) ? String(overlayCount(ws.dirty)) : null) : null
              const tip = key === 'changes' ? [t(VIEW_LABEL[key]), count, changes && tw(changes)].filter(Boolean).join(' · ') : ''
              return (
                <Tooltip key={key} label={tip} disabled={!count && !changes || key !== 'changes'} side="bottom" delayMs={160} portal>
                  <button type="button" role="tab" id={`lfs-ws-tab-${ws.ws}-${key}`} aria-selected={on} aria-controls={`lfs-ws-view-${ws.ws}`} tabIndex={on ? 0 : -1}
                    className={css.ideTab} data-ws-tab={key} aria-label={tip || undefined}
                    onClick={(e) => { e.stopPropagation(); setView(key) }} onKeyDown={tabKeys}>
                    {t(VIEW_LABEL[key])}
                  </button>
                </Tooltip>
              )
            })}
          </div>
          <div className={css.ideChips}>
            {busy
              ? <span className={css.chip} data-tone="active" data-chip="running"><StatusDot state="ongoing" size={7} />{running ? running.command : t('wsCardIdle')}</span>
              // a command another client started (an agent's CLI call): named, with who started it, never "Idle"
              : others.length > 0
                ? <span className={css.chip} data-tone="active" data-chip="running-other" title={[t('alsoViewOnly'), ...others.map(alsoLine)].join('\n')}><StatusDot state="ongoing" size={7} />{otherChip(others[0]!)}{others.length > 1 ? ` ${t('alsoRunningMore', { n: String(others.length - 1) })}` : ''}</span>
                : <span className={css.chip} data-chip="idle">{t('wsCardIdle')}</span>}
            {typeof ws.overlayBytes === 'number' && <span className={css.chip} data-chip="overlay" title={overlayTip}><span className={css.chipKey}>{t('wsCardOverlay')}</span>{bytes(ws.overlayBytes)}</span>}
            {cpuWords(latestRate(track)) != null && <span className={css.chip} data-chip="cpu"><span className={css.chipKey}>{t('wsCardCpu')}</span>{t('wsCardCpuValue', { n: cpuWords(latestRate(track))! })}</span>}
            {memory && <span className={css.chip} data-chip="memory" title={memory.cache != null ? t('wsCardMemoryTip', { programs: bytes(memory.programs), cache: bytes(memory.cache) }) : undefined}><span className={css.chipKey}>{t('wsCardMemory')}</span>{bytes(memory.programs)}</span>}
          </div>
          </div>
        </header>
      ) : (
      <header className={css.head}>
        <span className={css.name} title={ws.ws}>{name}</span>
        {ws.branch && <span className={css.branch}>{ws.branch}</span>}
        <span className={css.path} title={ws.path}>{label}</span>
        {changes && <span className={css.changes} data-ws-changes data-tone={changes.tone} title={overlayTip}>{tw(changes)}</span>}
        {busy && <StatusDot state="ongoing" size={7} />}
        <span className={css.spacer} />
        <Tooltip label={maximized ? t('termRestore') : t('termMaximize')}>
          <Button size="sm" className={css.iconButton} aria-label={maximized ? t('termRestore') : t('termMaximize')} aria-pressed={maximized}
            icon={<IconFullscreenOutlineRegular size={14} />} onClick={(e) => { e.stopPropagation(); onMaximize() }} />
        </Tooltip>
        <MoreMenu label={t('termMore', { name })} className={css.iconButton}>
          {(dismiss) => (
            <>
              <MenuItemButton disabled={!canRun} onSelect={() => { dismiss(); setError(null); setCommitting(true) }}>{t('termCommit')}</MenuItemButton>
              <MenuItemButton icon={<IconCopyOutlineRegular size={14} />} onSelect={() => { dismiss(); void navigator.clipboard?.writeText(ws.path) }}>{t('termCopyPath')}</MenuItemButton>
            </>
          )}
        </MoreMenu>
        <Tooltip label={t('termClose', { name })}>
          <Button size="sm" className={css.iconButton} aria-label={t('termClose', { name })} disabled={!canRun}
            icon={<IconCloseOutlineRegular size={14} />} onClick={(e) => { e.stopPropagation(); void close() }} />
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
          onDone={(text) => { setCommitting(false); setNotice({ text }); onChanged() }} />
      )}
    </section>
  )

}

/** Commit the Workspace (workspace.commit). */
function CommitDialog({ ws, name, onClose, onDone }: { ws: WorkspaceInfo, name: string, onClose: () => void, onDone: (text: string) => void }): ReactNode {
  const { t, api, refusal } = useMachinesContext()
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState<unknown>(null)
  const submit = async () => {
    setSaving(true); setFailed(null)
    try {
      const result = await api.call<any>('POST', `/api/workspaces/${enc(ws.ws)}/commit`, message.trim() ? { message: message.trim() } : {})
      onDone(result?.unchanged === true ? t('termUpToDate') : t('termCommitted', { commit: shortId(typeof result?.commit === 'string' ? result.commit : null) }))
    } catch (e) { setFailed(e) } finally { setSaving(false) }
  }
  return (
    <Modal open onClose={() => { if (!saving) onClose() }} title={t('termCommitTitle', { name })} closeLabel={t('close')} className={css.dialog}
      footer={(
        <>
          <Button variant="outline" disabled={saving} onClick={onClose}>{t('cancel')}</Button>
          <Button variant="primary" disabled={saving} onClick={() => void submit()}>{saving ? t('termCommitting') : t('termCommitAction')}</Button>
        </>
      )}>
      <Input className={touchField} value={message} onChange={(e) => setMessage(e.target.value)} placeholder={t('termCommitMessage')} aria-label={t('termCommitMessage')}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); if (!saving) void submit() } }} autoFocus />
      {failed != null && <Refusal error={failed} labels={refusal} compact />}
    </Modal>
  )
}

function TranscriptRow({ row, prompt }: { row: Row, prompt: string }): ReactNode {
  const { t } = useMachinesContext()
  const failed = row.state === 'exited' && row.exitCode !== 0
  return (
    <div className={css.entry}>
      <div className={css.line}><span className={css.prompt}>{prompt} <span className={css.dollar}>$</span></span> <span className={css.command}>{row.command}</span></div>
      {row.stdoutOmitted > 0 && <div className={clsx(css.line, css.meta)}>{t('termOmitted', { total: bytes(row.stdoutBytes) })}</div>}
      {row.stdout && <pre className={css.out}>{row.stdout}</pre>}
      {row.stdoutBinary && <div className={clsx(css.line, css.meta)}>{t('termBinary', { size: bytes(row.stdoutBytes) })}</div>}
      {row.stderrOmitted > 0 && <div className={clsx(css.line, css.meta)}>{t('termOmitted', { total: bytes(row.stderrBytes) })}</div>}
      {row.stderr && <pre className={clsx(css.out, css.stderr)}>{row.stderr}</pre>}
      {row.stderrBinary && <div className={clsx(css.line, css.meta)}>{t('termBinary', { size: bytes(row.stderrBytes) })}</div>}
      {row.state === 'running' && <div className={clsx(css.line, css.running)} role="status">⠿ {t('termRunning', { time: duration(row.ms) })}</div>}
      {(row.state === 'exited' || row.state === 'cancelled') && (
        <div className={clsx(css.line, css.meta)} data-fail={failed || row.state === 'cancelled' || undefined}>
          [{row.state === 'cancelled' ? t('termCancelled') : t('termExit', { code: String(row.exitCode ?? '—') })}{row.ms != null ? ` · ${duration(row.ms)}` : ''}]
        </div>
      )}
      {row.state === 'unknown' && <div className={clsx(css.line, css.meta)}>[{t('termUnknown')}]</div>}
      {row.state === 'failed' && <div className={clsx(css.line, css.err)}>[{t('termFailed', { message: row.error ?? '' })}]</div>}
    </div>
  )
}
