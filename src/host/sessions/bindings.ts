/**
 * Sessions bind LayerFS projects by use (docs/specs/sessions-bind-by-use.md §2).
 *
 * Every session is an ordinary DSH session. It is bound to each project its
 * own traced calls named and that completed with `success` or `unknown`; a
 * refusal binds nothing, a subagent's calls bind its root, and calls the host
 * makes for a session (`host.view`, `host.checkpoint`, …) never bind. The
 * record is derived from the receipts the plugin already keeps, so it can be
 * rebuilt from them (and from LayerFS's call log), and a rebuild never drops a
 * project the record already has.
 *
 * Pure: the file and event side is `LayerfsSessions` (service.ts); the record
 * itself sits in `<state>/sessions/<root>/projects.json` (record-store.ts).
 */
import type { Checkpoint, CheckpointEntry } from './state.ts'

/** One project a session is bound to (or only mentioned). The `session.projects` row. */
export interface ProjectEntry {
  /** `<store>/<project>`. */
  project: string
  /** Branches the session's callers wrote, newest last. */
  branches: string[]
  /** Receipt id of the first call that bound it; null for a mention or a migrated session without one. */
  first: string | null
  /** ISO time of first use (of the mention, while only mentioned). */
  at: string
  /** Named in the person's message but never used by a call. */
  mentioned: boolean
  /** The session's successful writing calls on it. */
  writes: number
  /** ISO time of the session's latest call on it (the project page lists its callers newest first). */
  last?: string
  /** LayerFS's reason when its Store or machine was last found unreachable (answers only, never stored). */
  unreachable?: string
}

/** `<state>/sessions/<root>/projects.json`. */
export interface ProjectsRecord {
  version: 1
  /** The root session. */
  sessionId: string
  projects: ProjectEntry[]
  /** Workspace handle -> the project and Branch the session mounted there (a `workspace commit` writes that Branch). */
  workspaces?: Record<string, { project: string, branch: string }>
  /** The session this one was forked from (a DSH fork, or `checkpoints.branch`). */
  forkOf?: string
}

/** The answer of `session.projects`. */
export interface SessionProjects {
  sessionId: string
  projects: ProjectEntry[]
}

export const emptyRecord = (sessionId: string): ProjectsRecord => ({ version: 1, sessionId, projects: [] })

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

/** The project a receipt binds: an agent's call that named one and completed (`success` or `unknown`). */
export function boundProject(r: ReceiptLike): string | undefined {
  if (!agentReceipt(r)) return undefined
  if (r.outcome !== 'success' && r.outcome !== 'unknown') return undefined
  const project = text(r.project)
  return isProjectName(project) ? project : undefined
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
export function writeTarget(r: ReceiptLike, workspaces: ProjectsRecord['workspaces'] = {}): { project: string, branch: string } | undefined {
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

const iso = (at: unknown): string => {
  const ms = typeof at === 'number' && Number.isFinite(at) ? at : Date.now()
  return new Date(ms).toISOString()
}

/** Put `branch` last (newest); whether the order changed. */
function touchBranch(entry: ProjectEntry, branch: string): boolean {
  if (entry.branches.at(-1) === branch) return false
  entry.branches = [...entry.branches.filter((b) => b !== branch), branch]
  return true
}

/** The entry for `project`, made (bound now, by `receipt`) when missing; a mentioned one becomes bound. */
function boundEntry(record: ProjectsRecord, project: string, receipt: string | null, at: string): { entry: ProjectEntry, changed: boolean } {
  let entry = record.projects.find((p) => p.project === project)
  if (!entry) {
    entry = { project, branches: [], first: receipt, at, mentioned: false, writes: 0 }
    record.projects.push(entry)
    return { entry, changed: true }
  }
  if (entry.mentioned) {
    entry.mentioned = false
    entry.first = receipt
    entry.at = at
    return { entry, changed: true }
  }
  return { entry, changed: false }
}

/** What one receipt did to a record. */
export interface Applied {
  changed: boolean
  /** The Branch it wrote (a successful or uncertain write), for the turn's checkpoint. */
  wrote?: { project: string, branch: string }
}

/**
 * Apply one receipt to a record (mutating it): bind its project, note the
 * Workspace a mount made, add the Branch a write wrote (newest last) and count
 * a successful write. Receipts that do not bind change nothing.
 */
export function applyReceipt(record: ProjectsRecord, r: ReceiptLike): Applied {
  const project = boundProject(r)
  if (!project) return { changed: false }
  const at = iso(r.at)
  const id = text(r.id) ?? null
  const bound = boundEntry(record, project, id, at)
  let changed = bound.changed
  // The latest call: saved when it moved by a minute or more (not one write per call).
  const was = bound.entry.last ? Date.parse(bound.entry.last) : NaN
  if (!(was >= Date.parse(at))) {
    if (!Number.isFinite(was) || Date.parse(at) - was >= 60_000) changed = true
    bound.entry.last = at
  }
  const operation = text(r.operation) ?? ''
  if (operation === 'workspace.mount' && r.outcome === 'success') {
    const handle = mountedHandle(r)
    const branch = callWords(r.argv as string[] | undefined).positional[1]
    if (handle && branch && !branch.startsWith('-')) {
      const workspaces = record.workspaces ??= {}
      const was = workspaces[handle]
      if (was?.project !== project || was?.branch !== branch) { workspaces[handle] = { project, branch }; changed = true }
    }
  }
  const target = writeTarget(r, record.workspaces)
  if (!target) return { changed }
  const own = target.project === project ? record.projects.find((p) => p.project === project)! : boundEntry(record, target.project, id, at).entry
  if (touchBranch(own, target.branch)) changed = true
  if (r.outcome === 'success') { own.writes += 1; changed = true }
  return { changed, wrote: target }
}

/** Record a mention: a project named in the person's message that no call bound yet. */
export function applyMention(record: ProjectsRecord, project: string, at = Date.now()): boolean {
  if (!isProjectName(project) || record.projects.some((p) => p.project === project)) return false
  record.projects.push({ project, branches: [], first: null, at: iso(at), mentioned: true, writes: 0 })
  return true
}

/** Add a Branch the host made for the session (a restore, a branched fork) to its project, newest last. */
export function applyBranch(record: ProjectsRecord, project: string, branch: string, at = Date.now()): boolean {
  const { entry, changed } = boundEntry(record, project, null, iso(at))
  return touchBranch(entry, branch) || changed
}

/** A record built from receipts alone, oldest call first. */
export function rebuildRecord(sessionId: string, receipts: readonly ReceiptLike[]): ProjectsRecord {
  const record = emptyRecord(sessionId)
  const ordered = receipts.filter((r) => r && typeof r === 'object')
    .map((r, i) => ({ r, i, at: typeof r.at === 'number' && Number.isFinite(r.at) ? r.at : Number.POSITIVE_INFINITY }))
    .sort((a, b) => a.at - b.at || a.i - b.i)
  const seen = new Set<string>()
  for (const { r } of ordered) {
    const id = text(r.id)
    if (id) { if (seen.has(id)) continue; seen.add(id) }
    applyReceipt(record, r)
  }
  return record
}

/**
 * Merge a rebuilt record into the one kept: nothing kept is dropped, a project
 * only the rebuild found is added, Branches are united (the kept order first,
 * the rebuild's newer ones after), the larger write count and the earlier first
 * use win, and a mention the rebuild bound becomes bound.
 */
export function mergeRecords(kept: ProjectsRecord, rebuilt: ProjectsRecord): ProjectsRecord {
  const out: ProjectsRecord = structuredClone(kept)
  for (const found of rebuilt.projects) {
    const entry = out.projects.find((p) => p.project === found.project)
    if (!entry) { out.projects.push(structuredClone(found)); continue }
    if (entry.mentioned && !found.mentioned) { entry.mentioned = false; entry.first = found.first; entry.at = found.at }
    else if (!found.mentioned && Date.parse(found.at) < Date.parse(entry.at)) { entry.at = found.at; entry.first = found.first ?? entry.first }
    for (const branch of found.branches) if (!entry.branches.includes(branch)) entry.branches.push(branch)
    entry.writes = Math.max(entry.writes, found.writes)
    if (found.last && (!entry.last || Date.parse(found.last) > Date.parse(entry.last))) entry.last = found.last
  }
  if (rebuilt.workspaces) out.workspaces = { ...rebuilt.workspaces, ...(out.workspaces ?? {}) }
  if (!out.forkOf && rebuilt.forkOf) out.forkOf = rebuilt.forkOf
  return out
}

/** Whether two records say the same thing. */
export const sameRecord = (a: ProjectsRecord | undefined, b: ProjectsRecord | undefined): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/** A record read from disk, checked: anything malformed is dropped, never thrown. */
export function readRecord(sessionId: string, value: unknown): ProjectsRecord {
  const raw = value as any
  const record = emptyRecord(sessionId)
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.projects)) return record
  for (const p of raw.projects) {
    if (!p || !isProjectName(p.project) || record.projects.some((e) => e.project === p.project)) continue
    record.projects.push({
      project: p.project,
      branches: Array.isArray(p.branches) ? p.branches.filter((b: unknown): b is string => typeof b === 'string' && !!b) : [],
      first: typeof p.first === 'string' && p.first ? p.first : null,
      at: typeof p.at === 'string' && Number.isFinite(Date.parse(p.at)) ? p.at : new Date(0).toISOString(),
      mentioned: p.mentioned === true,
      writes: Number.isSafeInteger(p.writes) && p.writes > 0 ? p.writes : 0,
      ...(typeof p.last === 'string' && Number.isFinite(Date.parse(p.last)) ? { last: p.last } : {}),
    })
  }
  if (raw.workspaces && typeof raw.workspaces === 'object' && !Array.isArray(raw.workspaces)) {
    const workspaces: NonNullable<ProjectsRecord['workspaces']> = {}
    for (const [handle, w] of Object.entries(raw.workspaces as Record<string, any>)) if (isProjectName(w?.project) && typeof w?.branch === 'string' && w.branch) workspaces[handle] = { project: w.project, branch: w.branch }
    if (Object.keys(workspaces).length) record.workspaces = workspaces
  }
  if (typeof raw.forkOf === 'string' && raw.forkOf) record.forkOf = raw.forkOf
  return record
}

/** The rows `session.projects` answers: bound projects by first use, then mentioned ones by mention. */
export function orderedProjects(record: ProjectsRecord): ProjectEntry[] {
  const time = (p: ProjectEntry) => Date.parse(p.at) || 0
  const bound = record.projects.filter((p) => !p.mentioned).sort((a, b) => time(a) - time(b))
  const mentioned = record.projects.filter((p) => p.mentioned).sort((a, b) => time(a) - time(b))
  return [...bound, ...mentioned].map((p) => ({ ...p, branches: [...p.branches] }))
}

/** The first bound project (the default active one), if any. */
export const firstBound = (record: ProjectsRecord): ProjectEntry | undefined => orderedProjects(record).find((p) => !p.mentioned)

/**
 * The `<store>/<project>` words a message names, in order, once each. Words
 * inside a longer path (`a/b/c`) or a URL are not project names.
 */
export function mentionedNames(message: string): string[] {
  const out: string[] = []
  const pattern = /(^|[\s`'"(\[<,;@])([A-Za-z0-9][A-Za-z0-9_.-]*\/[A-Za-z0-9][A-Za-z0-9_.-]*)(?=$|[\s`'")\]>,;:!?]|\.(?:\s|$))/g
  for (const match of message.matchAll(pattern)) {
    const name = match[2]!.replace(/\.+$/, '')
    if (isProjectName(name) && !out.includes(name)) out.push(name)
  }
  return out
}

// ------------------------------------------------------------ legacy sessions

/** What a project session from before bind by use left: its binding (state.json) or owner, sidecar and checkpoints. */
export interface LegacySession {
  project: string
  /** Its session Branch now (`dsh.<id>[.rN]`). */
  branch?: string | null
  /** Restore generations (`dsh.<id>.r1` … `.rN`). */
  restores?: number
  createdAt?: number
  checkpoints?: readonly Checkpoint[]
}

/**
 * A legacy project session as a record: bound to its project, with its session
 * Branch and every restore Branch its checkpoints name, the current one last.
 */
export function legacyRecord(sessionId: string, legacy: LegacySession): ProjectsRecord {
  const record = emptyRecord(sessionId)
  if (!isProjectName(legacy.project)) return record
  const branches: string[] = []
  const add = (b: unknown) => { if (typeof b === 'string' && b && !branches.includes(b)) branches.push(b) }
  for (const c of legacy.checkpoints ?? []) if (!c.inherited) add(c.branch)
  if (legacy.branch) { const at = branches.indexOf(legacy.branch); if (at >= 0) branches.splice(at, 1); branches.push(legacy.branch) }
  const own = (legacy.checkpoints ?? []).filter((c) => !c.inherited)
  const base = own.find((c) => c.kind === 'base')
  const at = Number.isFinite(legacy.createdAt) && legacy.createdAt! > 0 ? legacy.createdAt! : own[0]?.at ?? Date.now()
  record.projects.push({ project: legacy.project, branches, first: base?.receipt ?? null, at: iso(at), mentioned: false, writes: 0 })
  return record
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
