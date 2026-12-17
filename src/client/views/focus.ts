/**
 * Cross-tab jumps between conversation views on DSH 0.3: `openView(view, focus)`
 * takes a value tagged by `kind`, and DSH drops it unless the view's
 * Conversation target (`uiConversation.views.register`) lists that kind in
 * `accepts` (DSH upgrade guide v0.2.3-alpha.2, "conversation focus kinds").
 * DSH persists a pending request with the session, so every value stays plain
 * JSON; a view reads one defensively (plugins add kinds, old builds left strings).
 */

/** DSH's own kinds: one tool call (Chat's Inspect), one model request (turn and step). */
export const TOOL_CALL_FOCUS = 'tool-call'
export const REQUEST_FOCUS = 'request'
/** A place in a project's files: Files opens there (the project, else its Branch, file and pinned Commit). */
export const FILE_FOCUS = 'layerfs-file'
/** One version of a project: History opens at that Branch and Commit. */
export const COMMIT_FOCUS = 'layerfs-commit'

export type ViewRequestFocus =
  | { kind: typeof TOOL_CALL_FOCUS, callId: string }
  | { kind: typeof REQUEST_FOCUS, turn: number, step: number }
  | { kind: typeof FILE_FOCUS, project?: string, branch?: string, path?: string, commit?: string }
  | { kind: typeof COMMIT_FOCUS, project?: string, branch: string, commit: string }

/** The kinds each view reveals: its Conversation target's `accepts`. */
export const TRAJECTORY_ACCEPTS = [TOOL_CALL_FOCUS, REQUEST_FOCUS] as const
export const FILES_ACCEPTS = [FILE_FOCUS] as const
export const HISTORY_ACCEPTS = [COMMIT_FOCUS] as const

/** One focus request between views: the place a project tab opens at (`project` makes it the active one first). */
export interface ViewFocus { project?: string, branch?: string, commit?: string, path?: string }

/** Only the fields that are set, so the persisted request carries no `undefined`. */
function defined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => typeof v === 'string' && v !== '')) as T
}

/** Files at a project, or at one of its files (on a Branch, at a pinned Commit). */
export function fileFocus(place: ViewFocus): ViewRequestFocus {
  return { kind: FILE_FOCUS, ...defined(place) }
}

/** History at a version: its Branch and Commit, in `project` when the session lists it. */
export function commitFocus(version: { project?: string | null, branch: string, commit: string }): ViewRequestFocus {
  return { kind: COMMIT_FOCUS, ...defined({ project: version.project ?? undefined, branch: version.branch, commit: version.commit }) } as ViewRequestFocus
}

const text = (value: unknown): string | undefined => (typeof value === 'string' && value !== '' ? value : undefined)

/** The place a project tab's focus names, when it is one of `kinds`; anything else is no focus. */
export function placeOf(focus: unknown, kinds: readonly string[]): ViewFocus | null {
  if (!focus || typeof focus !== 'object') return null
  const value = focus as Record<string, unknown>
  if (typeof value.kind !== 'string' || !kinds.includes(value.kind)) return null
  const place = defined({ project: text(value.project), branch: text(value.branch), commit: text(value.commit), path: text(value.path) })
  if (value.kind === COMMIT_FOCUS && (!place.branch || !place.commit)) return null
  return place
}

/** What a Trajectory focus names: a tool call, or a model request. */
export type TrajectoryFocus = { callId: string } | { turn: number, step: number }

/** The Trajectory's reading of a focus (DSH's `tool-call` and `request` kinds); anything else is no focus. */
export function trajectoryFocusOf(focus: unknown): TrajectoryFocus | null {
  if (!focus || typeof focus !== 'object') return null
  const value = focus as Record<string, unknown>
  if (value.kind === TOOL_CALL_FOCUS) return text(value.callId) ? { callId: value.callId as string } : null
  if (value.kind === REQUEST_FOCUS && Number.isInteger(value.turn) && Number.isInteger(value.step)) return { turn: value.turn as number, step: value.step as number }
  return null
}

/** A Conversation target that only routes focus requests: the LayerFS views read their own data, no events feed it. */
export function routingTarget(target: string, accepts: readonly string[]) {
  return { target, accepts, create: () => ({ empty: null, replace: () => null, apply: () => null }) }
}
