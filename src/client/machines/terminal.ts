/**
 * The Sandbox page's terminals, without React: Workspace order, shell-style
 * history, the transcript rows a pane draws, and a small store that keeps each
 * Workspace's draft line, history cursor and cleared mark across switching
 * Workspaces (docs/specs/sandbox-terminals.md).
 */
import type { SandboxCommand, WorkspaceInfo } from './model.ts'

/** The smallest a terminal gets, in CSS px. */
export const PANE_MIN_HEIGHT = 220

const collator = new Intl.Collator(undefined, { numeric: true })

/**
 * Workspaces in creation order: by mount path, numerically, since LayerFS
 * mounts each at `…/workspaces/<namespace>` and never reuses a namespace
 * (`workspaces/2` before `workspaces/10`). The same on every reload and client.
 */
export function orderWorkspaces(workspaces: readonly WorkspaceInfo[]): WorkspaceInfo[] {
  return [...workspaces].sort((a, b) => collator.compare(a.path, b.path) || collator.compare(a.ws, b.ws))
}

/** The short form of a mount path a pane shows: its last two parts (`workspaces/3`). */
export function mountLabel(path: string): string {
  const parts = path.split('/').filter(Boolean)
  return parts.slice(-2).join('/') || path
}

/**
 * Shell-style history: ↑ (`dir` -1) steps to older lines, ↓ (+1) back toward
 * the line being typed. `commands` are newest first; repeats in a row count
 * once. `cursor` -1 is the draft, which comes back on the way down.
 */
export function historyStep(commands: readonly string[], cursor: number, dir: -1 | 1, draft: string): { cursor: number, text: string } {
  const list: string[] = []
  for (const c of commands) if (c !== list.at(-1)) list.push(c)
  const next = Math.min(Math.max(cursor + (dir === -1 ? 1 : -1), -1), list.length - 1)
  return { cursor: next, text: next < 0 ? draft : list[next]! }
}

/** One command as a pane draws it. */
export interface Row {
  id: string
  command: string
  state: SandboxCommand['state']
  stdout: string
  stderr: string
  /** Bytes of a stream beyond the kept tail (0 when all of it is here). */
  stdoutOmitted: number
  stderrOmitted: number
  stdoutBinary: boolean
  stderrBinary: boolean
  stdoutBytes: number
  stderrBytes: number
  exitCode: number | null
  /** Run time in ms; from the start to now while it runs. */
  ms: number | null
  error: string | null
}

const omitted = (text: string, total: number): number => Math.max(0, total - new TextEncoder().encode(text).length)

/** The rows of a pane, oldest first, without those from before a clear (Ctrl+L). */
export function transcript(entries: readonly SandboxCommand[], clearedAt: number, now: number = Date.now()): Row[] {
  return entries
    .filter((e) => e.startedAt > clearedAt)
    .sort((a, b) => a.startedAt - b.startedAt)
    .map((e) => ({
      id: e.id,
      command: e.command,
      state: e.state,
      stdout: e.stdoutBinary ? '' : e.stdout,
      stderr: e.stderrBinary ? '' : e.stderr,
      stdoutOmitted: e.stdoutBinary ? 0 : omitted(e.stdout, e.stdoutBytes),
      stderrOmitted: e.stderrBinary ? 0 : omitted(e.stderr, e.stderrBytes),
      stdoutBinary: !!e.stdoutBinary,
      stderrBinary: !!e.stderrBinary,
      stdoutBytes: e.stdoutBytes,
      stderrBytes: e.stderrBytes,
      exitCode: e.exitCode,
      ms: e.finishedAt ? e.finishedAt - e.startedAt : e.state === 'running' ? now - e.startedAt : null,
      error: e.error?.message ?? null,
    }))
}

/** A run time as a terminal shows it: `40ms`, `18s`, `1m 12s`. */
export function duration(ms: number | null): string {
  if (ms == null || !Number.isFinite(ms)) return ''
  if (ms < 1000) return `${Math.max(0, Math.round(ms))}ms`
  const s = Math.round(ms / 1000)
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`
}

// ---------- pane state that outlives a pane ----------

/** `saved` is the line being typed while ↑/↓ shows history, restored on the way back down. */
export interface PaneState { draft: string, cursor: number, clearedAt: number, saved: string }
const EMPTY: PaneState = { draft: '', cursor: -1, clearedAt: 0, saved: '' }
const panes = new Map<string, PaneState>()
const listeners = new Set<() => void>()

/** Each Workspace's draft line, history cursor and cleared mark, kept while the page lives. */
export const paneStore = {
  get: (ws: string): PaneState => panes.get(ws) ?? EMPTY,
  patch(ws: string, change: Partial<PaneState>): void {
    panes.set(ws, { ...(panes.get(ws) ?? EMPTY), ...change })
    for (const l of listeners) l()
  },
  forget(ws: string): void {
    if (panes.delete(ws)) for (const l of listeners) l()
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  },
}

/**
 * The handle (`<sandbox>:<name>`) of a Workspace a mount made: LayerFS answers
 * it as `workspace`; without it, the name LayerFS gives (the typed one, else
 * the Branch's name lowercased with every other character made `-`).
 */
export function mountedWorkspace(sandbox: string, made: { workspace?: string | null } | null | undefined, name: string, branch: string): string {
  if (made?.workspace) return made.workspace
  return `${sandbox}:${name || branch.toLowerCase().replace(/[^a-z0-9._-]/g, '-')}`
}
