/**
 * Match the native DSH history rule: unused drafts are not conversations. The
 * draft open on screen (`openId`) still shows, so a new session from the row's
 * `+` appears, selected, until it is left unused.
 */
export function visibleProjectSessions<T extends { sessionId: string }>(sessions: T[], summaries: Record<string, { blank?: boolean }>, openId?: string): T[] {
  return sessions.filter((session) => session.sessionId === openId || summaries[session.sessionId]?.blank !== true)
}

/**
 * Whether DSH can archive a listed conversation (RV4 FAIL 2): DSH holds it (a
 * local log: `local`), and it is not running (a bound Sandbox, or an
 * execution that is active or activating). A conversation found only in the
 * Store (`stored`, another home's) is not DSH's to archive, so its row offers
 * no Archive.
 */
export function archivable(session: { local?: boolean | undefined, state?: string | undefined, executionState?: string | undefined }): boolean {
  if (session.local !== true || session.state === 'stored') return false
  return session.state !== 'bound' && session.executionState !== 'active' && session.executionState !== 'activating'
}

/**
 * Pinned conversations first, as in DSH's own list: pinned rows lead in the
 * order DSH's pin array gives them (newest pin first), the rest keep their order.
 */
export function pinnedFirst<T extends { sessionId: string }>(sessions: readonly T[], pinnedIds: readonly string[] | undefined): T[] {
  if (!pinnedIds?.length) return [...sessions]
  const rank = new Map(pinnedIds.map((id, i) => [id, i]))
  const pinned = sessions.filter((s) => rank.has(s.sessionId)).sort((a, b) => rank.get(a.sessionId)! - rank.get(b.sessionId)!)
  return [...pinned, ...sessions.filter((s) => !rank.has(s.sessionId))]
}

/**
 * Whether a listed conversation can be deleted here: DSH holds its log, and it
 * is not running a turn now (DSH's live summary). A bound session that is idle
 * can: deletion stops its activity first and keeps its Branch as the record.
 */
export function deletable(session: { local?: boolean | undefined, state?: string | undefined, executionState?: string | undefined }, summary?: { running?: boolean | undefined } | undefined): boolean {
  if (session.local !== true || session.state === 'stored') return false
  return summary?.running !== true && session.executionState !== 'activating'
}

/** Whether a session's ownership answer names this project (by its UUID when both have one). */
export function ownsSession(project: { key: string, projectId?: string | undefined }, owner: { state: string, project?: string | undefined, projectId?: string | undefined }): boolean {
  if (owner.state !== 'project') return false
  if (owner.projectId && project.projectId) return owner.projectId === project.projectId
  return owner.project === project.key
}
