/**
 * One folder of a Workspace as it is now (the Workspace Files panel,
 * docs/specs/sandbox-terminals.md): `GET /api/workspaces/:ws/files?path=P&project=&branch=&at=`.
 * LayerFS has no call that lists a mounted Workspace (`sandbox files` lists its
 * mount and never enters it), so the folder is put together from two reads:
 * the committed folder (`file list --at <the Commit it was mounted at>`) and the
 * Workspace's changes under it (`workspace changes --path P`, every page). A
 * changed child is marked added, modified or removed; a folder with changes
 * below it counts them; a folder made in the Workspace is an added entry.
 */
import type { Lfs } from '../layerfs/cli.ts'
import { changePath, type ChangeItem } from './workspace-changes.ts'
import { cliFeatures, refuse, type RouteHost } from './util.ts'

/** The committed entries one folder read holds (pages of 1000). */
export const FOLDER_ENTRIES = 2000
/** The overlay rows read for one folder's changes (pages of 1000). */
export const FOLDER_ROWS = 50_000

export interface FolderEntry {
  name: string
  path: string
  type: 'file' | 'dir'
  /** What the Workspace did to it; null when it is as committed. */
  change: ChangeItem['change'] | null
  /** Changes below it (a folder). */
  inside: number
}
export interface WorkspaceFolder {
  path: string
  items: FolderEntry[]
  /** The Commit the committed side was read at; null when the Branch's head was read. */
  at: string | null
  /** The committed folder held more entries than were read. */
  cut: boolean
  /** Not every change could be read or named. */
  partial: boolean
}

const join = (folder: string, name: string) => (folder === '/' ? `/${name}` : `${folder}/${name}`)

/** The folder `path`: its committed entries (`file list` items) with the Workspace's `changes` laid over them. */
export function folderOf(path: string, committed: readonly { path: string, type?: string }[], changes: readonly ChangeItem[]): FolderEntry[] {
  const prefix = path === '/' ? '/' : `${path}/`
  const byName = new Map<string, FolderEntry>()
  for (const c of committed) {
    const name = String(c.path).split('/').filter(Boolean).at(-1)
    if (!name) continue
    byName.set(name, { name, path: join(path, name), type: c.type === 'dir' ? 'dir' : 'file', change: null, inside: 0 })
  }
  const known = new Set(byName.keys())
  for (const c of changes) {
    if (!c.path.startsWith(prefix) || c.path === path) continue
    const parts = c.path.slice(prefix.length).split('/')
    const name = parts[0]
    if (!name) continue
    let entry = byName.get(name)
    if (!entry) {
      entry = { name, path: join(path, name), type: parts.length > 1 || c.type === 'dir' ? 'dir' : 'file', change: null, inside: 0 }
      byName.set(name, entry)
    }
    if (parts.length === 1) {
      entry.change = c.change
      if (c.type === 'dir') entry.type = 'dir'
    } else {
      entry.type = 'dir'
      entry.inside++
    }
  }
  // a folder made in the Workspace whose own entry was not read is still new
  for (const entry of byName.values()) if (!known.has(entry.name) && entry.change === null) entry.change = 'added'
  return [...byName.values()].sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'dir' ? -1 : 1))
}

const codeOf = (e: unknown) => (e && typeof e === 'object' && 'code' in e ? String((e as { code: unknown }).code) : '')

export async function workspaceFolder(host: Pick<RouteHost, 'discover'>, lfs: Pick<Lfs, string>, ws: string, query: URLSearchParams): Promise<WorkspaceFolder> {
  if (!ws) throw refuse(400, 'InvalidInput', 'name the Workspace')
  const path = changePath(query.get('path') || '/').replace(/\/+$/, '') || '/'
  const project = query.get('project'), branch = query.get('branch')
  if (!project || !branch) throw refuse(400, 'InvalidInput', 'name the Workspace\'s project and Branch')
  if (!(await cliFeatures(host)).workspaceChanges) throw refuse(501, 'Unsupported', 'This LayerFS build has no `workspace changes`: a Workspace\'s files are listed with it.')
  // the Commit the Workspace was mounted at, when the page does not know it
  let at: string | null = query.get('at') || null
  if (!at) {
    const status: any = await lfs.workspace.status(ws, { detail: true }).catch(() => null)
    at = typeof status?.commit === 'string' ? status.commit : null
  }
  const committed = async (): Promise<{ items: { path: string, type?: string }[], cut: boolean, at: string | null }> => {
    const read = async (pin: string | null) => {
      const items: { path: string, type?: string }[] = []
      let cursor: string | null = null
      do {
        const page: any = await lfs.file.list(project, branch, path, { limit: 1000, ...(pin ? { at: pin } : {}), ...(cursor ? { cursor } : {}) })
        items.push(...(Array.isArray(page?.items) ? page.items : []))
        cursor = typeof page?.next_cursor === 'string' ? page.next_cursor : null
      } while (cursor && items.length < FOLDER_ENTRIES)
      return { items, cut: cursor !== null, at: pin }
    }
    try { return await read(at) } catch (error) {
      // a folder the Workspace made has no committed side
      if (codeOf(error) === 'NotFound' && !at) return { items: [], cut: false, at }
      if (!at) throw error
    }
    // `at` may name a Layer rather than a Commit (a fresh fork): the Branch's head, which it still is
    try { return await read(null) } catch (error) {
      if (codeOf(error) === 'NotFound') return { items: [], cut: false, at }
      throw error
    }
  }
  const changed = async (): Promise<{ items: ChangeItem[], partial: boolean }> => {
    const items: ChangeItem[] = []
    let cursor: string | null = null, partial = false, rows = 0
    do {
      const page: any = await lfs.workspace.changes(ws, { path, limit: 1000, ...(cursor ? { cursor } : {}) })
      for (const i of Array.isArray(page?.items) ? page.items : []) {
        if (typeof i?.path === 'string' && (i.change === 'added' || i.change === 'modified' || i.change === 'removed')) items.push({ path: i.path, change: i.change, ...(i.type === 'dir' ? { type: 'dir' as const } : {}) })
      }
      partial ||= page?.partial === true
      cursor = typeof page?.next_cursor === 'string' ? page.next_cursor : null
      rows += 1000
    } while (cursor && rows < FOLDER_ROWS)
    return { items, partial: partial || cursor !== null }
  }
  const [base, changes] = await Promise.all([committed(), changed()])
  return { path, items: folderOf(path, base.items, changes.items), at: base.at, cut: base.cut, partial: changes.partial }
}
