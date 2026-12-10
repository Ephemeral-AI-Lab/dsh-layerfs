/**
 * The sidebar's session search (DSH's Workspaces search, metadata part): a
 * non-blank query replaces the project tree with one flat list of this DSH's
 * project conversations whose title, project name or session id contains it,
 * case-insensitive, newest project first, at most {@link SEARCH_LIMIT}.
 * Unused drafts are not conversations and never match.
 */
import type { RecentProject } from './recent.ts'

export const SEARCH_LIMIT = 20

/** One result; `archived` when it is in DSH's archive set (it offers Unarchive and does not open). */
export interface SearchHit { sessionId: string, title: string, project: string, projectId?: string, projectName: string, archived: boolean }

export function searchSessions(
  query: string,
  recent: readonly RecentProject[],
  summaries: Record<string, { title?: string, blank?: boolean }>,
  nameOf: (project: RecentProject) => string,
  archivedIds: readonly string[] = [],
): SearchHit[] {
  const archived = new Set(archivedIds)
  const q = query.trim().toLowerCase()
  if (!q) return []
  const hits: SearchHit[] = []
  const seen = new Set<string>()
  for (const p of [...recent].sort((a, b) => b.lastActivity - a.lastActivity)) {
    const projectName = nameOf(p)
    for (const sessionId of p.sessionIds) {
      const summary = summaries[sessionId]
      if (seen.has(sessionId) || summary?.blank === true) continue
      const title = summary?.title ?? ''
      if (![title, projectName, sessionId].some((s) => s.toLowerCase().includes(q))) continue
      seen.add(sessionId)
      hits.push({ sessionId, title, project: p.project, ...(p.projectId ? { projectId: p.projectId } : {}), projectName, archived: archived.has(sessionId) })
      if (hits.length >= SEARCH_LIMIT) return hits
    }
  }
  return hits
}
