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

/** Earlier lines that contain `query` (any case), newest first, each once (Ctrl+R). */
export function historyMatches(commands: readonly string[], query: string, limit = 8): string[] {
  const q = query.trim().toLowerCase()
  const out: string[] = []
  for (const c of commands) {
    if (out.length >= limit) break
    if (!out.includes(c) && (!q || c.toLowerCase().includes(q))) out.push(c)
  }
  return out
}

/**
 * The word Tab completes: the draft's last word, as a path from the Workspace
 * directory (where every line starts). `head` is the draft before the word,
 * `base` the word up to its last `/`, `dir` that folder as a project path and
 * `prefix` the rest. Null for a word that is no project path (absolute, `~`,
 * a variable, a quoted word, an option) or a draft that ends in a space.
 */
export function completionTarget(draft: string): { head: string, base: string, dir: string, prefix: string } | null {
  const word = /(\S*)$/.exec(draft)?.[1] ?? ''
  if (!word || /^[-/~$'"]/.test(word) || word.includes('..')) return null
  const head = draft.slice(0, draft.length - word.length)
  const cut = word.lastIndexOf('/') + 1
  const base = word.slice(0, cut)
  const dir = `/${base.replace(/^(\.\/)+/, '').replace(/\/+$/, '')}`
  return { head, base, dir: dir === '/' ? '/' : dir.replace(/\/+/g, '/'), prefix: word.slice(cut) }
}

/** A folder's entries whose names start with `prefix`: each as the word it completes to (a folder ends in `/`), sorted. */
export function completions(target: { base: string, prefix: string }, entries: readonly { name: string, type: string, change?: string | null }[]): string[] {
  return entries
    .filter((e) => e.change !== 'removed' && e.name.startsWith(target.prefix) && (target.prefix.startsWith('.') || !e.name.startsWith('.')))
    .map((e) => `${target.base}${e.name}${e.type === 'dir' ? '/' : ''}`)
    .sort(collator.compare)
}

/** The longest start every word shares. */
export function sharedStart(words: readonly string[]): string {
  if (!words.length) return ''
  let end = words[0]!.length
  for (const w of words) { let i = 0; while (i < end && i < w.length && w[i] === words[0]![i]) i++; end = i }
  return words[0]!.slice(0, end)
}

/** ↑ and ↓ step history only from the draft's first and last line; elsewhere they move the caret. */
export const onFirstLine = (text: string, caret: number): boolean => !text.slice(0, caret).includes('\n')
export const onLastLine = (text: string, caret: number): boolean => !text.slice(caret).includes('\n')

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
  /** When it started, epoch ms. */
  at: number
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
      at: e.startedAt,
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

/** What Unmount knows of a Workspace before it asks LayerFS: its uncommitted count (null: not read), a pending merge, what runs there. */
export interface UnmountFacts {
  changed: number | null
  pendingMerge?: boolean | undefined
  /** Commands running there (this terminal's and others'), by their first word. */
  running: readonly string[]
  /** Who mounted it, in words, when it is not the person's own (nor this conversation's): they lose it. */
  mountedBy?: string | null | undefined
}

/** One line of what an unmount loses. */
export type UnmountLoss = { key: 'unmountLoseChanges' | 'unmountLoseChangesOne', n: number } | { key: 'unmountLoseUnknown' } | { key: 'unmountLoseMerge' } | { key: 'unmountLoseRunning', cmd: string } | { key: 'unmountLoseOther', who: string }

/**
 * Unmount (2026-12-11: the × unmounted with `--discard --force` at once):
 * nothing to lose (no uncommitted change, no pending merge, nothing running)
 * in the person's own Workspace unmounts plainly with no question; otherwise
 * (another caller's Workspace among them) the person is asked first,
 * told what is lost, and only then is the unmount sent with `discard` (any
 * uncommitted change, or a count not read) and `force` (a command runs).
 * A plain unmount LayerFS refuses (`Dirty`, `CommandRunning`, `Busy`) is
 * asked about the same way, from what the refusal names.
 */
export function unmountPlan(facts: UnmountFacts): { ask: boolean, lose: UnmountLoss[], discard: boolean, force: boolean } {
  const lose: UnmountLoss[] = []
  if (facts.changed == null) lose.push({ key: 'unmountLoseUnknown' })
  else if (facts.changed > 0) lose.push({ key: facts.changed === 1 ? 'unmountLoseChangesOne' : 'unmountLoseChanges', n: facts.changed })
  if (facts.pendingMerge) lose.push({ key: 'unmountLoseMerge' })
  for (const cmd of facts.running) lose.push({ key: 'unmountLoseRunning', cmd })
  // another caller's Workspace (an agent's, another client's) is never taken away unasked, clean or not
  if (facts.mountedBy) lose.push({ key: 'unmountLoseOther', who: facts.mountedBy })
  const discard = facts.changed == null || facts.changed > 0 || !!facts.pendingMerge
  const force = facts.running.length > 0
  return { ask: discard || force || !!facts.mountedBy, lose, discard, force }
}

/** The facts a refused plain unmount names: `Dirty` (detail.changes), `CommandRunning` / `Busy` (detail.running); null for any other refusal. */
export function refusedUnmount(error: unknown, before: UnmountFacts): UnmountFacts | null {
  const e = error as { code?: string, detail?: { changes?: unknown, running?: unknown } } | null
  if (e?.code === 'Dirty') {
    const n = Array.isArray(e.detail?.changes) ? e.detail.changes.length : typeof e.detail?.changes === 'number' ? e.detail.changes : null
    return { ...before, changed: n && n > 0 ? n : null }
  }
  if (e?.code === 'CommandRunning' || e?.code === 'Busy') {
    const named = Array.isArray(e.detail?.running) ? e.detail.running.map((r: any) => (typeof r?.program === 'string' && r.program ? r.program : '')).filter(Boolean) : []
    return { ...before, running: before.running.length ? before.running : named.length ? named : [''] }
  }
  return null
}
