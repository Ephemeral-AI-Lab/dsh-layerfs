/**
 * Which `layerfs-changed` batches (src/client/changes.ts) moved a project's
 * history, so the views that count it (Stats, a project page's head, a Store
 * page's History and Usage) read again on the change itself instead of a
 * timer (AGENTS.md "Follow LayerFS's changes"). The host clears the counts
 * the same batch names before the pages hear of it (routes/index.ts,
 * project-storage.ts `ledgerWrites`), so the read that follows counts anew.
 */
import type { HostEvent } from '../api.ts'

/** The families whose writes move a project's Branches or Commits (the host's `HISTORY_FAMILIES`). */
const HISTORY = ['project', 'branch', 'commit', 'file', 'workspace']

/**
 * Whether a `layerfs-changed` batch may have written the history of `project`
 * (`<store>/<name>`) or of any project of `store`. A Workspace call's log
 * line names the Workspace (`<sandbox>:<name>`), not its project, so a
 * Workspace write other than a mount or unmount may have written any; an
 * unreadable log wrote everything.
 */
export function wroteHistory(event: HostEvent | undefined, of: { store: string, project?: string | undefined }): boolean {
  const data = event?.data as { calls?: unknown, projects?: unknown, stores?: unknown, unknown?: unknown } | undefined
  if (!data || typeof data !== 'object') return false
  if (data.unknown === true) return true
  const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
  const calls = list(data.calls).filter((c) => HISTORY.includes(c.split('.')[0] ?? ''))
  if (!calls.length) return false
  if (calls.some((c) => c.startsWith('workspace.') && c !== 'workspace.mount' && c !== 'workspace.unmount')) return true
  if (of.project) return list(data.projects).includes(of.project)
  return list(data.stores).includes(of.store) || list(data.projects).some((p) => p.startsWith(`${of.store}/`))
}
