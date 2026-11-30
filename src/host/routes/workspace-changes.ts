/**
 * One uncommitted change of a Workspace, both sides (the Workspace Changes
 * panel, docs/specs/sandbox-terminals.md): `POST /api/workspaces/:ws/change
 * {path, change, project?, branch?, at?}` (a POST: the current side is read
 * by running a command in the Workspace, and no GET runs one). LayerFS lists a Workspace's changes
 * (`workspace status`) but has no patch for them, so the page compares the
 * two sides itself: the committed file (`file read --at <the Commit the
 * Workspace was mounted at>`) and the file as it is in the Workspace now,
 * read by one bounded `workspace exec` (its size, then its first 256 KiB).
 * An added path has no committed side and a removed one no current side; a
 * side that holds a NUL is not text (its size only); a side past 1000 lines
 * or 256 KiB is cut and says so.
 */
import type { Lfs } from '../layerfs/cli.ts'
import { cliFeatures, refuse, type RouteHost } from './util.ts'

/** The most lines, and bytes of the current side, one side holds. */
export const CHANGE_LINES = 1000
export const CHANGE_BYTES = 262144

export interface ChangeSide { text: string | null, size: number | null, binary: boolean, truncated: boolean }
export interface WorkspaceChangeView { path: string, change: 'added' | 'modified' | 'removed', before: ChangeSide | null, after: ChangeSide | null }

/** The current side's command: the file's size on the first line, then its first bytes; `-1` when it is not a file here. Its path comes in `LFS_PATH`, never in the command text. */
export const LIVE_COMMAND = `if [ -f ".$LFS_PATH" ]; then wc -c < ".$LFS_PATH" | tr -d ' '; head -c ${CHANGE_BYTES} -- ".$LFS_PATH"; else echo -1; fi`

/** A side cut to {@link CHANGE_LINES} whole lines. */
function cut(text: string, size: number | null, truncated: boolean): ChangeSide {
  const lines = text.split('\n')
  // a window that stopped inside a line ends at the last whole one
  if (truncated && lines.length > 1) lines.pop()
  if (lines.length > CHANGE_LINES + 1 || (lines.length === CHANGE_LINES + 1 && lines[CHANGE_LINES] !== '')) {
    return { text: lines.slice(0, CHANGE_LINES).join('\n') + '\n', size, binary: false, truncated: true }
  }
  return { text: truncated ? lines.join('\n') + '\n' : text, size, binary: false, truncated }
}

/** The current side from {@link LIVE_COMMAND}'s output; null when the path is not a file in the Workspace. */
export function liveSide(stdout: string): ChangeSide | null {
  const nl = stdout.indexOf('\n')
  const size = Number((nl < 0 ? stdout : stdout.slice(0, nl)).trim())
  if (!Number.isSafeInteger(size) || size < 0) return null
  const text = nl < 0 ? '' : stdout.slice(nl + 1)
  if (text.slice(0, 8192).includes('\u0000')) return { text: null, size, binary: true, truncated: false }
  return cut(text, size, size > CHANGE_BYTES)
}

/** A Workspace path as `workspace status` names it: absolute, inside the Workspace (no `..`), no NUL. */
export function changePath(path: string | null): string {
  if (!path || !path.startsWith('/') || path.length > 4096 || path.includes('\0') || path.split('/').some((p) => p === '..')) {
    throw refuse(400, 'InvalidInput', 'A changed path is absolute and inside the Workspace.')
  }
  return path
}

/** What the route needs: the saved-file window (ProjectRoutes.file) and the Workspace exec. */
export interface ChangeReaders {
  file(project: string, branch: string, path: string, at: string | null, line: number): Promise<{ size?: number | null, binary?: boolean, text?: string | null, next_line?: number | null }>
  exec(ws: string, command: string, options: Record<string, unknown>): Promise<unknown>
}

/** The overlay rows one page of the Changes list reads (`workspace changes --limit`). */
export const CHANGES_PAGE = 500

export interface ChangeItem { path: string, change: 'added' | 'modified' | 'removed', type?: 'file' | 'dir' }
export interface ChangesPage { items: ChangeItem[], next_cursor: string | null, partial: boolean }

/**
 * One page of a Workspace's uncommitted changes: `GET /api/workspaces/:ws/changes?cursor=C&limit=N`
 * (LayerFS `workspace changes`, read in the overlay's order, not path order; a page can hold fewer
 * entries than rows and `next_cursor` leads on until every row was read). 501 when the pinned CLI
 * has no such call: the panel then shows what `workspace status` lists.
 */
export async function workspaceChanges(host: Pick<RouteHost, 'discover'>, lfs: Pick<Lfs, string>, ws: string, query: URLSearchParams): Promise<ChangesPage> {
  if (!ws) throw refuse(400, 'InvalidInput', 'name the Workspace')
  if (!(await cliFeatures(host)).workspaceChanges) throw refuse(501, 'Unsupported', 'This LayerFS build has no `workspace changes`: its Workspace changes are listed by one bounded read.')
  const asked = Number(query.get('limit') ?? CHANGES_PAGE)
  const limit = Number.isSafeInteger(asked) && asked >= 1 && asked <= 1000 ? asked : CHANGES_PAGE
  const cursor = query.get('cursor')
  const answer: any = await lfs.workspace.changes(ws, { detail: true, limit, ...(cursor ? { cursor } : {}) })
  const items: ChangeItem[] = (Array.isArray(answer?.items) ? answer.items : [])
    .filter((i: any) => typeof i?.path === 'string' && (i.change === 'added' || i.change === 'modified' || i.change === 'removed'))
    .map((i: any) => ({ path: i.path, change: i.change, ...(i.type === 'dir' ? { type: 'dir' as const } : {}) }))
  return { items, next_cursor: typeof answer?.next_cursor === 'string' ? answer.next_cursor : null, partial: answer?.partial === true }
}

export async function workspaceChange(read: ChangeReaders, ws: string, body: Record<string, unknown>): Promise<WorkspaceChangeView> {
  if (!ws) throw refuse(400, 'InvalidInput', 'name the Workspace')
  const text = (key: string): string | null => (typeof body[key] === 'string' && body[key] ? body[key] as string : null)
  const path = changePath(text('path'))
  const change = text('change')
  if (change !== 'added' && change !== 'modified' && change !== 'removed') throw refuse(400, 'InvalidInput', 'change is added, modified or removed')
  const project = text('project'), branch = text('branch'), at = text('at')
  const committed = async (): Promise<ChangeSide | null> => {
    if (change === 'added' || !project || !branch) return null
    try {
      const w = await read.file(project, branch, path, at, 1)
      if (w.binary) return { text: null, size: w.size ?? null, binary: true, truncated: false }
      return cut(w.text ?? '', w.size ?? null, w.next_line != null)
    } catch { return null }
  }
  const current = async (): Promise<ChangeSide | null> => {
    if (change === 'removed') return null
    const answer: any = await read.exec(ws, LIVE_COMMAND, { env: { LFS_PATH: path }, detail: true })
    return liveSide(typeof answer?.stdout === 'string' ? answer.stdout : '')
  }
  const [before, after] = await Promise.all([committed(), current()])
  return { path, change, before, after }
}
