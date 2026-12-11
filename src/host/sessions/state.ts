/**
 * The sessions area's durable state: `<state>/sessions/state.json`.
 *
 *   projects[key]     a LayerFS project this DSH knows (the session store syncs its stored conversations)
 *   sessions[id]      a project session's binding from before bind by use (legacy, read-only:
 *                     migrated into the bindings table, and the session store's owner)
 *   checkpoints[id]   pre-layout-4 checkpoint lists (legacy)
 *   mirror[id]        how much of the session log the LayerFS session store holds
 *   parents[id]       a subagent's parent session (its calls bind to the root it leads to)
 *   forks[id]         the session a fork was cut from (a DSH fork, or `checkpoints.branch`)
 *   mounts[handle]    the project and Branch a session's `workspace mount` put there (a `workspace commit` writes it)
 *
 * Which projects a session is bound to is not here: it is derived from the
 * session's own calls (docs/specs/sessions-bind-by-use.md §2) and kept in the
 * bindings table `<state>/bindings.json` (bindings.ts).
 */

import type { SessionFailure } from '../../shared/pg-failure.ts'

/** One project's scratch-folder workspace. */
export interface ProjectWorkspace {
  readonly project: string
  readonly anchor: string
  readonly createdAt: number
}

/** How one session is bound. */
export interface Binding {
  readonly sessionId: string
  /** `project`: its own LayerFS Workspace + scratch folder; `shared`: a subagent using its parent's. */
  readonly kind: 'project' | 'shared'
  project?: string
  branch?: string
  sandbox?: string
  ws?: string
  mount?: string
  machine?: string
  scratch: string
  /** Only plugin-created scratch directories may ever be removed by cleanup. */
  scratchManaged?: boolean
  /** The anchor (session `header.cwd`). */
  readonly anchor: string
  /** The parent session a `shared` binding follows. */
  parent?: string
  /** The commit (or Layer) the branch started from. */
  base?: string | null
  /** Where the files came from when the session was forked. */
  from?: { session?: string, commit?: string | null, turn?: number }
  projectId?: string
  executionState?: 'inactive' | 'activating' | 'active' | 'interrupted'
  state: 'bound' | 'closed' | 'failed'
  error?: string
  failure?: SessionFailure
  /** Why execution was interrupted. Only `availability` clears its error once the Store answers again. */
  interruption?: { kind: 'availability' | 'sandbox' | 'removed' | 'blocked', at: number }
  /** Branch generations made by restores. */
  restores?: number
  readonly createdAt: number
  updatedAt: number
}

/** One Branch a checkpoint records: its head at the turn's end (docs/specs/sessions-bind-by-use.md §7). */
export interface CheckpointEntry {
  readonly project: string
  readonly branch: string
  /** The Branch's head Commit; null when it could not be read (`error`). */
  readonly head: string | null
  /** The receipt id of the session's last call that wrote this Branch in the turn (or the host fork of a restore). */
  readonly receipt?: string
  /** Files that differ from the Branch's previous recorded head (1 when unknown). */
  readonly changed?: number
  /** The project's creation time when the entry was recorded (`created_at`): a restore refuses a project of that name created at another time. */
  readonly created?: string | null
  readonly error?: { readonly code: string, readonly message: string }
}

/** One trajectory checkpoint. */
export interface Checkpoint {
  /** `base` the files a session started from; `turn` end of an agent turn; `manual`; `restore` files restored; `idle` saved before a Sandbox closed. */
  readonly kind: 'base' | 'turn' | 'manual' | 'restore' | 'idle'
  /** The turn the checkpoint closes (0 for base). */
  readonly turn: number
  /** Session log length when it was taken. */
  readonly seq: number
  /** The `turn/end` event's seq, once seen. */
  endSeq?: number
  /** Commit id (or base Layer id); null when nothing has been saved yet. */
  readonly commit: string | null
  /** The Branch the commit is on. */
  readonly branch: string | null
  /** Overlay entries saved (0 = unchanged turn). */
  readonly changed: number
  readonly message: string
  readonly at: number
  /** A save that did not complete (`Conflict`, `Unknown`...). */
  readonly error?: { readonly code: string, readonly message: string }
  /**
   * Receipt id of the call that saved (`workspace commit`) or referenced
   * (`branch fork`) this checkpoint; its call log line carries the tag
   * `host.<kind>:<receipt>` (docs/specs/layerfs-logs.md §5).
   */
  readonly receipt?: string
  /**
   * Set on a fork's copies of its source's checkpoints (the turns its
   * conversation inherited): the session that made them. Their commits stay on
   * the source's Branch.
   */
  readonly inherited?: string
  /** The project of the first entry (legacy single-project fields: `commit`, `branch`, `project`). */
  readonly project?: string
  /** Every Branch the turn wrote, with its head (a legacy checkpoint reads as one entry). */
  readonly entries?: readonly CheckpointEntry[]
}

/** One file of an append-only archive stream: lines `[from, to)` (the log's line 0 is its native header). */
export interface ArchivePiece { readonly file: string, readonly from: number, readonly to: number, readonly bytes: number }

/** How many lines of an archive stream the last confirmed save holds, and their checksum. */
export interface StreamMark { readonly lines: number, readonly digest: string }

/** The LayerFS session store's progress for one session. */
export interface Mirror {
  readonly project: string
  readonly branch: string
  /** Last confirmed archive checksum; a changed checksum requires reconciliation. */
  digest?: string
  /** Events stored so far. */
  count: number
  segments: { readonly file: string, readonly from: number, readonly to: number }[]
  /** Version-3 archives: what the confirmed save holds of each stream, so the next save appends. */
  streams?: { readonly log: StreamMark, readonly invocations: StreamMark }
  updatedAt: number
  error?: string
}

export interface SessionsState {
  version: 1
  projects: Record<string, ProjectWorkspace>
  sessions: Record<string, Binding>
  checkpoints: Record<string, Checkpoint[]>
  mirror: Record<string, Mirror>
  /** A subagent's parent session, recorded when it is first seen (its header names it). */
  parents?: Record<string, string>
  /** The session a fork was cut from. */
  forks?: Record<string, string>
  /** Workspace handle -> the project and Branch a session's call mounted there. */
  mounts?: Record<string, { project: string, branch: string }>
}

export const initialState = (): SessionsState => ({ version: 1, projects: {}, sessions: {}, checkpoints: {}, mirror: {}, parents: {} })
