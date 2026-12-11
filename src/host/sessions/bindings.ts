/**
 * Sessions bind LayerFS projects by use (docs/specs/sessions-bind-by-use.md §2).
 *
 * Every session is an ordinary DSH session. It is bound to each project its
 * own traced calls named and that completed with `success` or `unknown`; a
 * refusal binds nothing, a subagent's calls bind its root, and calls the host
 * makes for a session (`host.view`, `host.checkpoint`, …) never bind.
 *
 * The bindings are one relation, kept once: the table `<state>/bindings.json`,
 * one row per (root session, project, project creation time). Both directions
 * are filters of it: a session's projects (`session.projects`) and a project's
 * sessions (`sessions.list {project}`). A project is known by its name and the
 * creation time LayerFS lists for it (`created_at`): a row whose project is gone,
 * or whose name now belongs to a project created at another time, is *removed*.
 *
 * The rules here are pure; the table's file is {@link BindingTable}, and the
 * events and live identity reads are `LayerfsSessions` (service.ts).
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { Checkpoint, CheckpointEntry } from './state.ts'

/** One row of the table: a root session used a project (the one of that name created at `created`). */
export interface BindingRow {
  /** The root session. */
  session: string
  /** `<store>/<project>`. */
  project: string
  /** The project's creation time as `project list` reports it (`created_at`); null when it could not be read. */
  created: string | null
  /** The Branch the session last wrote there; null for read-only use. */
  branch: string | null
  /** ISO time of the session's latest call on it. */
  last: string
  /** Fixed when the migration found the name reused or the project gone (a removed row stays removed). */
  removed?: RemovedReason
}

/** Why a row no longer names a live project: its name now names a project created at another time, or there is none. */
export type RemovedReason = 'renamed' | 'gone'

/** `<state>/bindings.json`. */
export interface BindingsFile {
  version: 1
  rows: BindingRow[]
}

/** One `session.projects` row: a binding with what it names now. */
export interface ProjectEntry {
  project: string
  created: string | null
  branch: string | null
  last: string
  /** `removed`: the project is gone or its name names another project now (the picker greys it). */
  state: 'bound' | 'removed'
  reason?: RemovedReason
  /** LayerFS's reason when its Store or machine was last found unreachable. */
  unreachable?: string
}

/** The answer of `session.projects`. */
export interface SessionProjects {
  sessionId: string
  projects: ProjectEntry[]
}

/** The projects LayerFS lists now (`<store>/<project>` -> `created_at`, null when not reported) and the Stores it reports down. */
export interface LiveProjects {
  projects: Map<string, string | null>
  down: Set<string>
}

/** Workspace handle -> the project and Branch a session's call mounted there (a `workspace commit` writes that Branch). */
export type Mounts = Record<string, { project: string, branch: string }>

/** A call within this long of the row's latest call moves `last` in memory only (no disk write per call). */
export const LAST_SAVE_MS = 60_000

/** What a row names now: removed when fixed so, when its project is not listed (and its Store is not down), or when the name's creation time differs. Unknown (`live` null) keeps it bound. */
export function identityOf(row: Pick<BindingRow, 'project' | 'created' | 'removed'>, live: LiveProjects | null): { state: 'bound' | 'removed', reason?: RemovedReason } {
  if (row.removed) return { state: 'removed', reason: row.removed }
  if (!live) return { state: 'bound' }
  if (!live.projects.has(row.project)) return live.down.has(row.project.split('/')[0]!) ? { state: 'bound' } : { state: 'removed', reason: 'gone' }
  const now = live.projects.get(row.project)
  return row.created && now && row.created !== now ? { state: 'removed', reason: 'renamed' } : { state: 'bound' }
}

const time = (iso: string): number => Date.parse(iso) || 0
/** Newest `last` first. */
export const byLast = (a: Pick<BindingRow, 'last'>, b: Pick<BindingRow, 'last'>): number => time(b.last) - time(a.last)

/** A row read from disk, checked; null when malformed. */
function rowOf(raw: any): BindingRow | null {
  if (!raw || typeof raw !== 'object' || typeof raw.session !== 'string' || !raw.session || !isProjectName(raw.project)) return null
  const last = typeof raw.last === 'string' && Number.isFinite(Date.parse(raw.last)) ? raw.last : new Date(0).toISOString()
  return {
    session: raw.session, project: raw.project,
    created: typeof raw.created === 'string' && raw.created ? raw.created : null,
    branch: typeof raw.branch === 'string' && raw.branch ? raw.branch : null,
    last,
    ...(raw.removed === 'renamed' || raw.removed === 'gone' ? { removed: raw.removed } : {}),
  }
}

/** What one upsert did: `saved` wrote the file, `moved` changed only `last` in memory, `none` changed nothing. */
export type Upserted = 'saved' | 'moved' | 'none'

/**
 * The bindings table, `<state>/bindings.json`: read once, kept in memory, and
 * replaced atomically (a temporary file, then a rename) on each change worth
 * saving. This host is its one writer. A save that fails keeps the rows in
 * memory (`onError` hears of it); an empty `path` keeps them in memory only.
 */
export class BindingTable {
  private data: BindingRow[] | undefined
  constructor(readonly path: string, private readonly onError: (error: unknown) => void = () => {}) {}

  /** Every row (shared: read, do not mutate). */
  rows(): readonly BindingRow[] {
    if (!this.data) {
      let raw: any
      try { raw = this.path && existsSync(this.path) ? JSON.parse(readFileSync(this.path, 'utf8')) : undefined } catch { raw = undefined }
      this.data = (Array.isArray(raw?.rows) ? raw.rows : []).map(rowOf).filter((r: BindingRow | null): r is BindingRow => !!r)
    }
    return this.data!
  }

  /** A session's rows, newest call first. */
  of(session: string): BindingRow[] { return this.rows().filter((r) => r.session === session).sort(byLast) }

  /** A project's rows (every creation time), newest call first. */
  forProject(project: string): BindingRow[] { return this.rows().filter((r) => r.project === project).sort(byLast) }

  /** The root sessions with a row. */
  sessions(): string[] { return [...new Set(this.rows().map((r) => r.session))] }

  /** Rows a migration marked removed that are the same project after all: no longer removed, with its creation time. */
  confirm(found: readonly { row: BindingRow, created: string | null }[]): void {
    const mine = this.rows() as BindingRow[]
    let changed = false
    for (const { row, created } of found) {
      const r = mine.find((x) => x === row) ?? mine.find((x) => x.session === row.session && x.project === row.project && x.removed === row.removed)
      if (!r || !r.removed) continue
      delete r.removed
      r.created = created
      changed = true
    }
    if (changed) this.save()
  }

  save(): void {
    if (!this.path) return
    const file: BindingsFile = { version: 1, rows: [...this.rows()] }
    try {
      mkdirSync(dirname(this.path), { recursive: true })
      const tmp = `${this.path}.${process.pid}.tmp`
      writeFileSync(tmp, `${JSON.stringify(file, null, 1)}\n`, { mode: 0o600 })
      renameSync(tmp, this.path)
    } catch (error) { this.onError(error) }
  }

  /**
   * The session used the project created at `created` (null: unknown) at `at`,
   * writing `branch` (undefined: a read). Its row is found by (session, project,
   * created); a row of unknown creation time takes a known one; a new creation
   * time is a new row. A removed row is never reused.
   */
  upsert(session: string, project: string, created: string | null, options: { branch?: string, at: string, keepLast?: boolean }): Upserted {
    const rows = this.rows() as BindingRow[]
    const mine = rows.filter((r) => r.session === session && r.project === project && !r.removed)
    const row = created !== null
      ? mine.find((r) => r.created === created) ?? mine.find((r) => r.created === null)
      : mine.sort(byLast)[0]
    if (!row) {
      rows.push({ session, project, created, branch: options.branch ?? null, last: options.at })
      this.save()
      return 'saved'
    }
    let save = false
    if (row.created === null && created !== null) { row.created = created; save = true }
    if (options.branch && row.branch !== options.branch) { row.branch = options.branch; save = true }
    let moved = false
    const was = time(row.last), now = time(options.at)
    if (!options.keepLast && now > was) {
      row.last = options.at
      moved = true
      if (now - was >= LAST_SAVE_MS) save = true
    }
    if (save) { this.save(); return 'saved' }
    return moved ? 'moved' : 'none'
  }

  /** Add rows (the migration, a fork's copy) that are not there yet: same session, project and creation time. @returns how many were added. */
  insert(rows: readonly BindingRow[]): number {
    const all = this.rows() as BindingRow[]
    let added = 0
    for (const row of rows) {
      if (all.some((r) => r.session === row.session && r.project === row.project && r.created === row.created && !!r.removed === !!row.removed)) continue
      all.push({ ...row })
      added++
    }
    if (added) this.save()
    return added
  }

  /** Delete the rows of these sessions. @returns the deleted rows. */
  removeSessions(ids: Iterable<string>): BindingRow[] {
    const gone = new Set(ids)
    const all = this.rows() as BindingRow[]
    const removed = all.filter((r) => gone.has(r.session))
    if (!removed.length) return []
    this.data = all.filter((r) => !gone.has(r.session))
    this.save()
    return removed
  }
}

/** A `<store>/<project>` name as LayerFS writes it. */
const PROJECT = /^[A-Za-z0-9][A-Za-z0-9_.-]*\/[A-Za-z0-9][A-Za-z0-9_.-]*$/
export const isProjectName = (value: unknown): value is string => typeof value === 'string' && PROJECT.test(value)

/** Calls that change a Branch (the receipt policy's checkpoint operations). */
const FILE_WRITES = new Set(['file.write', 'file.edit', 'file.apply', 'file.rm', 'file.mkdir', 'file.mv', 'file.cp'])
export const WRITE_OPERATIONS = new Set([...FILE_WRITES, 'workspace.commit', 'branch.fork', 'branch.merge', 'branch.publish'])

/** Options that take a value in the calls read here (the rest are switches). */
const VALUE_OPTIONS = new Set(['message', 'expected', 'mode', 'at', 'into', 'units', 'sandbox', 'name', 'path', 'machine', 'limit', 'cursor', 'with', 'caller', 'tag', 'log-tag', 'project'])

/** A call's positional words after `<family> <call>` and its `--name value` options. */
export function callWords(argv: readonly string[] | undefined): { positional: string[], options: Map<string, string | true> } {
  const positional: string[] = []
  const options = new Map<string, string | true>()
  const words = Array.isArray(argv) ? argv.slice(2).map(String) : []
  for (let i = 0; i < words.length; i++) {
    const word = words[i]!
    if (word === '--') { positional.push(...words.slice(i + 1)); break }
    if (word.startsWith('--')) {
      const eq = word.indexOf('=')
      if (eq > 2) { options.set(word.slice(2, eq), word.slice(eq + 1)); continue }
      const name = word.slice(2)
      if (VALUE_OPTIONS.has(name) && i + 1 < words.length) { options.set(name, words[++i]!); continue }
      options.set(name, true)
      continue
    }
    positional.push(word)
  }
  return { positional, options }
}

/** The receipt fields read here (an `Invocation`, or a migrated one missing some). */
export interface ReceiptLike {
  id?: unknown
  origin?: unknown
  sessionId?: unknown
  project?: unknown
  operation?: unknown
  outcome?: unknown
  argv?: unknown
  tag?: unknown
  caller?: unknown
  workspace?: unknown
  at?: unknown
}

const text = (value: unknown): string | undefined => typeof value === 'string' && value ? value : undefined

/**
 * Whether a receipt is the session's own call (an agent's command through
 * `$DSH_LAYERFS_CLI` or `$DSH_LAYERFS_SDK`): built from its tagged call log
 * line (`<toolCallId>:<receipt>`). Host work (`host.<kind>:` tags, the host's
 * own receipts) never binds.
 */
export function agentReceipt(r: ReceiptLike): boolean {
  if (r?.origin !== 'tool') return false
  const tag = text(r.tag)
  return !tag || !tag.startsWith('host.')
}

/** The project a receipt binds: an agent's call that named one, or ran in a Workspace it mounted, and completed (`success` or `unknown`). */
export function boundProject(r: ReceiptLike, workspaces: Mounts = {}): string | undefined {
  if (!agentReceipt(r)) return undefined
  if (r.outcome !== 'success' && r.outcome !== 'unknown') return undefined
  const project = text(r.project)
  if (isProjectName(project)) return project
  // `workspace exec`/`commit`/... name only the Workspace: LayerFS's log line has no
  // project for them, so the project is the one the session mounted there.
  const handle = text(r.workspace)
  const mounted = handle ? workspaces[handle]?.project : undefined
  return isProjectName(mounted) ? mounted : undefined
}

/** The Workspace handle a `workspace mount` made (`<sandbox>:<name>`, `host:<name>`), when the call shows it. */
export function mountedHandle(r: ReceiptLike): string | undefined {
  const known = text(r.workspace)
  if (known && known.includes(':')) return known
  const { options } = callWords(r.argv as string[] | undefined)
  const name = options.get('name')
  if (typeof name !== 'string' || !name) return undefined
  const sandbox = options.get('sandbox')
  return `${typeof sandbox === 'string' && sandbox ? sandbox : 'host'}:${name}`
}

/**
 * The project and Branch a writing call wrote: a `file` change's Branch, a
 * `workspace commit`'s mounted Branch (from `workspaces`), a `branch fork`'s
 * new Branch, a `branch merge`'s target (`--into`, else its Branch) and a
 * `branch publish`'s `main`. Undefined for any other call.
 */
export function writeTarget(r: ReceiptLike, workspaces: Mounts = {}): { project: string, branch: string } | undefined {
  const operation = text(r.operation) ?? ''
  if (!WRITE_OPERATIONS.has(operation)) return undefined
  const { positional, options } = callWords(r.argv as string[] | undefined)
  if (operation === 'workspace.commit') {
    const handle = text(r.workspace) ?? positional[0]
    const mounted = handle ? workspaces[handle] : undefined
    return mounted ? { ...mounted } : undefined
  }
  const project = isProjectName(positional[0]) ? positional[0] : text(r.project)
  if (!isProjectName(project)) return undefined
  let branch: string | undefined
  if (FILE_WRITES.has(operation) || operation === 'branch.fork') branch = positional[1]
  else if (operation === 'branch.merge') branch = typeof options.get('into') === 'string' ? options.get('into') as string : positional[1]
  else if (operation === 'branch.publish') branch = 'main'
  return branch && !branch.startsWith('-') ? { project, branch } : undefined
}

/** The Workspace a successful `workspace mount` mounted, with its project and Branch. */
export function mountOf(r: ReceiptLike, project: string): { handle: string, project: string, branch: string } | undefined {
  if (text(r.operation) !== 'workspace.mount' || r.outcome !== 'success') return undefined
  const handle = mountedHandle(r)
  const branch = callWords(r.argv as string[] | undefined).positional[1]
  return handle && branch && !branch.startsWith('-') ? { handle, project, branch } : undefined
}

/** A checkpoint with its `entries` (a legacy one-Branch checkpoint becomes one entry of `project`). */
export function normalizeCheckpoint(c: Checkpoint, project?: string | null): Checkpoint {
  if (Array.isArray(c.entries)) return c
  const entry: CheckpointEntry | undefined = c.commit && c.branch && project
    ? { project, branch: c.branch, head: c.commit, ...(c.receipt ? { receipt: c.receipt } : {}) }
    : undefined
  return { ...c, ...(project && !c.project ? { project } : {}), entries: entry ? [entry] : [] }
}

/** A checkpoint's legacy fields from its first entry, so a one-project reader keeps working. */
export function checkpointOf(fields: Omit<Checkpoint, 'commit' | 'branch' | 'project' | 'entries' | 'changed'> & { changed?: number }, entries: readonly CheckpointEntry[]): Checkpoint {
  const first = entries.find((e) => e.head) ?? entries[0]
  const changed = fields.changed ?? entries.reduce((sum, e) => sum + (e.head ? e.changed ?? 1 : 0), 0)
  return { ...fields, commit: first?.head ?? null, branch: first?.branch ?? null, ...(first ? { project: first.project } : {}), changed, entries: [...entries] }
}

/** The Branch head a session last recorded for `project`/`branch`, newest checkpoint first. */
export function lastRecordedHead(checkpoints: readonly Checkpoint[], project: string, branch: string): string | null {
  for (let i = checkpoints.length - 1; i >= 0; i--) {
    const c = checkpoints[i]!
    if (c.inherited) continue
    for (const e of c.entries ?? []) if (e.project === project && e.branch === branch && e.head && !e.error) return e.head
  }
  return null
}

/** The name a restore forks: `<branch>.r<n>`, the next free generation of the Branch's own name (a `.rN` suffix is not stacked). */
export function restoreName(branch: string, taken: Iterable<string>, start = 1): string {
  const base = branch.replace(/\.r\d+$/, '')
  const used = new Set(taken)
  let n = start
  for (const name of used) {
    const match = name.startsWith(`${base}.r`) ? /^\.r(\d+)$/.exec(name.slice(base.length)) : null
    if (match) n = Math.max(n, Number(match[1]) + 1)
  }
  while (used.has(`${base}.r${n}`)) n++
  return `${base}.r${n}`
}
