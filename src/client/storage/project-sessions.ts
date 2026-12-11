/**
 * A project's sessions as the project page's Sessions tab and the project's
 * Peek both show them (one order, one state, one New session draft):
 *
 * - running sessions first (DSH's own session catalog says which run a turn
 *   now), then by their latest call on this project, newest first;
 * - a session's state: Active while it runs, Interrupted, In Store (only in
 *   the Store), else Idle;
 * - New session opens an ordinary DSH session whose composer holds a draft
 *   naming the project; nothing is sent or bound until the person sends it
 *   and the agent's own call uses the project (docs/specs/sessions-bind-by-use.md §5).
 */
import type { StorageKey, StorageT } from './locale.ts'

/** The fields of a `sessions.list` row these helpers read. */
export interface SessionLike {
  sessionId: string
  local: boolean
  /** The session's latest call on this project (`sessions.list` orders by it). */
  updatedAt: number
  executionState?: 'inactive' | 'activating' | 'active' | 'interrupted' | undefined
}

/** Whether DSH says a session runs a turn now (`sessions` catalog `running`). */
export type IsRunning = (sessionId: string) => boolean

export type SessionLookKind = 'running' | 'interrupted' | 'stored' | 'idle'

/** A session's state in words: the key, and the tone it is shown in. */
export interface SessionLook {
  kind: SessionLookKind
  words: StorageKey
  tone: 'success' | 'warning' | undefined
}

/** A session's state: Active while DSH runs it, Interrupted, In Store, else Idle. */
export function sessionLook(x: SessionLike, running: IsRunning): SessionLook {
  if (!x.local) return { kind: 'stored', words: 'ptInStore', tone: undefined }
  if (running(x.sessionId)) return { kind: 'running', words: 'ptActive', tone: 'success' }
  if (x.executionState === 'interrupted') return { kind: 'interrupted', words: 'ptInterrupted', tone: 'warning' }
  return { kind: 'idle', words: 'ptIdle', tone: undefined }
}

/**
 * Running sessions first, then by their latest call on this project, newest
 * first; equal rows keep the order they came in (stable).
 */
export function sessionsRunningFirst<S extends SessionLike>(rows: readonly S[], running: IsRunning): S[] {
  return rows
    .map((row, at) => ({ row, at, runs: row.local && running(row.sessionId) }))
    .sort((a, b) => Number(b.runs) - Number(a.runs) || (b.row.updatedAt || 0) - (a.row.updatedAt || 0) || a.at - b.at)
    .map(({ row }) => row)
}

/** How many of a project's sessions run a turn now. */
export function runningCount(rows: readonly SessionLike[], running: IsRunning): number {
  return rows.filter((x) => x.local && running(x.sessionId)).length
}

/** The New session draft for `<store>/<project>`: a placeholder the person edits before sending. */
export function newSessionPrompt(project: string, t: StorageT): string {
  return t('newSessionDraft', { project })
}
