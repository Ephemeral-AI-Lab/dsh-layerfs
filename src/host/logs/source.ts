/**
 * Where call log lines come from (docs/specs/layerfs-logs.md §3): the pinned
 * CLI's own call log through `home log` / `home clear-log` (LayerFS 2.0; every
 * client of the LayerFS home; discovery refuses a CLI without them). LayerFS's
 * file is only read through the CLI.
 */
import { callerMatches, isBackground, isWrite, operationOf, writeClassOf, writesCall, type CallClient, type CallLine, type LogsListArgs, type LogsListAnswer, type LogsResetAnswer } from '../../shared/logs.ts'
import { clearOutputs } from '../layerfs/call-output.ts'
import { pages } from '../layerfs/cli.ts'
import type { LayerfsService } from '../service.ts'

export type CallPage = Omit<LogsListAnswer, 'lines'> & { lines: CallLine[] }

/** Only the fields the page may set, with sane types. */
export function listArgs(raw: any): LogsListArgs {
  const text = (v: unknown) => typeof v === 'string' && v ? v : undefined
  const args: LogsListArgs = {}
  for (const key of ['cursor', 'op', 'project', 'store', 'tag', 'by', 'workspace', 'outcome'] as const) { const v = text(raw?.[key]); if (v) args[key] = v }
  if (['cli', 'node', 'python', 'rust'].includes(raw?.client)) args.client = raw.client
  if (Number.isFinite(raw?.limit)) args.limit = Math.max(1, Math.min(1000, Math.floor(raw.limit)))
  if (Number.isFinite(raw?.since)) args.since = Math.floor(raw.since)
  if (raw?.writes === true) args.writes = true
  if (raw?.background === false) args.background = false
  return args
}

/** The project a line names: the first `<store>/<name>` word after family and call. */
export function projectOf(argv: readonly string[]): string | undefined {
  return argv.slice(2).find((word) => /^[A-Za-z0-9][\w.-]*\/[A-Za-z0-9][\w.-]*$/.test(word))
}

/** Whether a line passes the `LogsListArgs` filters (`project`: case-insensitive substring; `writes`: its `writes` mark). */
export function matches(line: CallLine, args: LogsListArgs): boolean {
  if (args.op) {
    const op = args.op.replaceAll('-', '_')
    if (op.includes('.') ? operationOf(line.argv) !== op : line.argv[0] !== op) return false
  }
  if (args.project) {
    const project = line.project ?? projectOf(line.argv)
    if (!project || !project.toLowerCase().includes(args.project.toLowerCase())) return false
  }
  if (args.store && (line.project ?? projectOf(line.argv))?.split('/')[0] !== args.store) return false
  if (args.client && line.client !== args.client) return false
  if (args.by && !callerMatches(line.caller, args.by)) return false
  if (args.workspace && line.workspace !== args.workspace && line.workspace_id !== args.workspace) return false
  if (args.tag && !(args.tag.endsWith(':') ? line.tag?.startsWith(args.tag) : line.tag === args.tag)) return false
  if (args.outcome && line.outcome !== args.outcome) return false
  if (typeof args.since === 'number' && line.at < args.since) return false
  if (args.writes && !isWrite(line)) return false
  if (args.background === false && isBackground(line)) return false
  return true
}

/**
 * One `home log --detail` item as a call log line: `logged_at` (ISO) is `at`,
 * `duration_ms` is `ms`, and the outcome is `ok`, or the refusal code
 * (`error`) of a refused call; a result's own word (`committed`, …) is `kind`.
 * `writes` marks a call of the write class (`writeCalls`, the CLI table's
 * `form.writes`; the table in use when not given).
 */
export function lineOfItem(item: any, writeCalls?: ReadonlySet<string>): CallLine | null {
  const at = typeof item?.logged_at === 'string' ? Date.parse(item.logged_at) : NaN
  if (!Number.isFinite(at) || !Array.isArray(item?.argv)) return null
  const word = typeof item.outcome === 'string' ? item.outcome : 'ok'
  const refused = word === 'refused' || (typeof item.error === 'string' && item.error)
  const argv: string[] = item.argv.map(String)
  return {
    v: 1, at, ms: Number.isFinite(item.duration_ms) ? Number(item.duration_ms) : 0,
    client: (['cli', 'node', 'python', 'rust'].includes(item.client) ? item.client : 'cli') as CallClient,
    argv,
    outcome: refused ? String(item.error ?? 'Failed') : 'ok',
    ...(!refused && word !== 'ok' ? { kind: word } : {}),
    ...(typeof item.commit === 'string' && item.commit ? { commit: item.commit } : {}),
    ...(typeof item.tag === 'string' && item.tag ? { tag: item.tag } : {}),
    ...(typeof item.caller === 'string' && item.caller ? { caller: item.caller } : {}),
    ...(typeof item.project === 'string' && item.project ? { project: item.project } : {}),
    ...(typeof item.workspace === 'string' && item.workspace ? { workspace: item.workspace } : {}),
    ...(typeof item.workspace_id === 'string' && item.workspace_id ? { workspace_id: item.workspace_id } : {}),
    ...(typeof item.sandbox === 'string' && item.sandbox ? { sandbox: item.sandbox } : {}),
    ...(Number.isInteger(item.exit_code) ? { exit_code: item.exit_code } : {}),
    ...(typeof item.fast_forward === 'boolean' ? { fast_forward: item.fast_forward } : {}),
    ...((writeCalls ? writeCalls.has(operationOf(argv)) : writesCall(argv)) ? { writes: true } : {}),
  }
}

/**
 * Native lines one locally filtered read asks for: LayerFS answers up to
 * `--limit` lines a page (1000 at most), within its 1 MiB page budget.
 */
const FILTER_SCAN = 1000

/**
 * Native pages one locally filtered request reads at most, over all its
 * streams. Only filters LayerFS has no option for are applied here (a project
 * substring search over several projects; the session reads `background:
 * false` leaves out); every other filter is LayerFS's own, so its pages hold
 * only matches. A local match can be anywhere in the log, so such a request
 * stops at this page budget instead of a line count: the matches so far,
 * `has_more: true` and a cursor after the last scanned pages carry on, with
 * `partial: true` saying the scan did not reach the end. An empty filtered
 * answer is therefore only returned once the log itself ended, and one request
 * stays bounded however large the log is. A request over several projects
 * adds one page per project.
 */
export const FILTER_BUDGET = 8

/**
 * Projects one project substring search reads natively (one `home log
 * --project` stream each); a search matching more filters the whole log here.
 * A Store search (`<store>/`, or `store`) is LayerFS's `--store`.
 */
export const PROJECT_STREAMS = 16

/** How long a project list is reused for project searches (ms). */
const PROJECTS_KEEP_MS = 15_000
const projectLists = new WeakMap<object, { at: number, names: Promise<string[] | null> }>()

/**
 * The projects of this home (`project list`), kept for {@link PROJECTS_KEEP_MS}:
 * a project search is read per project with LayerFS's own `--project` filter.
 * Null when the list cannot be read (a project search then filters here).
 */
function projectNames(layerfs: LayerfsService): Promise<string[] | null> {
  const kept = projectLists.get(layerfs)
  if (kept && Date.now() - kept.at < PROJECTS_KEEP_MS) return kept.names
  const names = pages((p) => layerfs.lfs.project.list({ ...p }))
    .then((items) => items.map((item: any) => typeof item?.project === 'string' ? item.project : '').filter(Boolean))
    .catch(() => null)
  projectLists.set(layerfs, { at: Date.now(), names })
  return names
}

/** Forget the kept project list (tests). */
export function forgetProjects(layerfs: LayerfsService): void { projectLists.delete(layerfs) }

/**
 * Where one stream of a filtered read stands: the native cursor of the page its
 * next match is on (none: the newest page) and how many matches of that page
 * were already handed out; `null` once the stream reached the end of its lines.
 */
type StreamAt = { c?: string, k: number } | null

/**
 * A locally filtered read's own cursor: each stream's place (by project, `''`
 * for the single whole-log stream). A stream a cursor does not name (a project created
 * since) is not read again: its lines are newer than the cursor.
 */
function streamsCursor(at: Record<string, StreamAt>): string {
  return Buffer.from(JSON.stringify({ w: 2, at })).toString('base64url')
}

/** Each stream's place in a filtered cursor; a bare native cursor (or none) starts the whole-log stream there. */
function readStreamsCursor(cursor: string | undefined, keys: readonly string[]): Record<string, StreamAt> {
  const start = Object.fromEntries(keys.map((key) => [key, { k: 0 } as StreamAt]))
  if (!cursor) return start
  try {
    const value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'))
    if (value?.w === 2 && value.at && typeof value.at === 'object') {
      const at: Record<string, StreamAt> = {}
      for (const key of keys) {
        const place = value.at[key]
        at[key] = place && Number.isInteger(place.k) && place.k >= 0 && (place.c === undefined || typeof place.c === 'string')
          ? { ...(place.c ? { c: place.c } : {}), k: place.k }
          : null
      }
      return at
    }
  } catch { /* not ours: a native cursor */ }
  if (keys.length === 1 && keys[0] === '') return { '': { c: cursor, k: 0 } }
  throw Object.assign(new Error('The log cursor is not valid; list from the start'), { code: 'InvalidInput' })
}

/** Whether a caller filter can match a session caller (`dsh_…`), whose reads `background: false` leaves out here. */
function mayBeSession(by: string): boolean {
  return by.split(',').map((entry) => entry.trim()).some((entry) => entry.startsWith('dsh_') || (entry.endsWith('_') && 'dsh_'.startsWith(entry)))
}

/** A Store search: `<store>/` (a LayerFS Store name, matched case-insensitively) names a Store's calls (`home log --store`). */
const STORE_SEARCH = /^([a-z0-9](?:[a-z0-9_.-]{0,61}[a-z0-9])?)\/$/

/**
 * One page of lines, newest first, from LayerFS's own call log.
 *
 * Every filter `home log` has an option for is LayerFS's, gated on the pinned
 * CLI's table: `--call`, `--by`, `--store` (a Store search, `store` or
 * `project: '<store>/'`; removed projects' calls included), `--writes` (the
 * write class, refusals included) and, for `background: false`, `--not-by
 * dsh-admin`. Such a read is one native page of `limit` lines (LayerFS honours
 * `--limit` within its 1 MiB page budget), so it is never partial.
 *
 * Applied here, to native pages of `FILTER_SCAN` lines, are only what LayerFS
 * cannot answer: a project substring search over several projects (read per
 * matching project with `--project`, merged; the whole log is filtered here
 * when the project list cannot be read or more than {@link PROJECT_STREAMS}
 * match), the session reads `background: false` also leaves out
 * ({@link isBackground}: `dsh_…` reads untagged or tagged `host.`), and any
 * filter an older CLI lacks.
 *
 * A locally filtered read merges its streams newest first and stops when it
 * has one matching line more than asked for (so `has_more` is a fact), every
 * stream ended (so an empty answer really has no such lines), or
 * `FILTER_BUDGET` pages were read. Then it still returns every match no
 * unread page can precede, sets `partial` and `next` carries on: "More" has
 * no gap and no repeat.
 */
export async function readCalls(layerfs: LayerfsService, args: LogsListArgs): Promise<CallPage> {
  const discovery = await layerfs.discovery()
  const entry = discovery.calls.find((c) => c.family === 'home' && c.call === 'log')
  const accepted = new Set(entry?.options.map((o) => o.name) ?? [])
  const writeCalls = writeClassOf(discovery.calls)
  const limit = args.limit ?? 100
  const local: LogsListArgs = {}
  const native: Record<string, unknown> = {}
  // the page's `op` filter is `home log --call` (a family, or family.call)
  for (const [key, option] of [['op', 'call'], ['client', 'client'], ['tag', 'tag'], ['by', 'by'], ['workspace', 'workspace'], ['outcome', 'outcome'], ['since', 'since'], ['store', 'store']] as const) {
    if (args[key] === undefined) continue
    if (accepted.has(option)) native[option] = args[key]
    else (local as any)[key] = args[key]
  }
  if (args.writes) {
    if (accepted.has('writes')) native.writes = true
    else local.writes = true
  }
  if (args.background === false) {
    // DSH's own calls: dsh-admin's go natively (unless the caller filter asks for dsh-admin itself)
    const admin = !!args.by && callerMatches('dsh-admin', args.by)
    const notAdmin = !admin && accepted.has('not_by')
    if (notAdmin) native.not_by = 'dsh-admin'
    // the rest is the session reads isBackground names (never a write)
    if (!args.writes && (!args.by || mayBeSession(args.by) || (admin && !notAdmin))) local.background = false
  }
  // The page searches projects by substring; LayerFS's `--project` is one exact project, `--store` one Store.
  let projects: string[] | undefined
  const search = args.project ?? (local.store ? `${local.store}/` : undefined)
  if (search) {
    const store = STORE_SEARCH.exec(search.toLowerCase())?.[1]
    if (store && accepted.has('store') && (native.store === undefined || native.store === store)) native.store = store
    else {
      if (!args.project) delete local.store // the Store search is this project search
      const text = search.toLowerCase()
      const names = accepted.has('project') ? await projectNames(layerfs) : null
      const found = names?.filter((name) => name.toLowerCase().includes(text))
      if (found?.length && found.length <= PROJECT_STREAMS) projects = found.sort()
      else local.project = search
    }
  }
  const read = async (options: Record<string, unknown>, cursor: string | undefined, pageLimit: number): Promise<any> => {
    try {
      return await layerfs.lfs.home.log({ ...options, ...(cursor ? { cursor } : {}), limit: pageLimit, detail: true })
    } catch (error: any) {
      // A home that was never initialized (or is not set up yet) has no log yet.
      if ((error?.code === 'Unavailable' || error?.code === 'Uninitialized' || error?.code === 'NotFound') && !args.cursor) return null
      throw error
    }
  }
  const parse = (page: any): { lines: CallLine[], skipped: number, next?: string } => {
    let skipped = Number(page?.skipped ?? 0)
    const lines: CallLine[] = []
    for (const item of page?.items ?? []) {
      const line = lineOfItem(item, writeCalls)
      if (!line) { skipped++; continue }
      lines.push(line)
    }
    const next = typeof page?.next_cursor === 'string' && page.next_cursor ? String(page.next_cursor) : undefined
    return { lines, skipped, ...(next ? { next } : {}) }
  }
  if (!projects && Object.keys(local).length === 0) {
    const page = await read(native, args.cursor, limit)
    if (!page) return { lines: [], has_more: false, skipped: 0, source: 'layerfs' }
    const { lines, skipped, next } = parse(page)
    return { lines, ...(next ? { next } : {}), has_more: !!next, skipped, source: 'layerfs' }
  }

  // Filtered here: one stream per project (or one over the whole log), merged newest first.
  const keys = projects ?? ['']
  const places = readStreamsCursor(args.cursor, keys)
  /** Read pages not handed out yet: each with the cursor it was read at and the matches it held. */
  interface Page { start?: string, first: number, lines: CallLine[] }
  interface Stream { key: string, options: Record<string, unknown>, pages: Page[], next?: string, done: boolean, drop: number, oldest: number }
  const streams: Stream[] = keys.map((key) => {
    const place = places[key]
    return {
      key, options: key ? { ...native, project: key } : native, pages: [],
      ...(place?.c ? { next: place.c } : {}), done: place === null, drop: place?.k ?? 0, oldest: Infinity,
    }
  })
  const budget = FILTER_BUDGET + keys.length - 1
  let reads = 0, skipped = 0, hidden = false
  const shown: LogsListArgs = { ...local }
  delete shown.background
  const readStream = async (stream: Stream): Promise<void> => {
    const start = stream.next
    const page = await read(stream.options, start, FILTER_SCAN)
    if (!page) { stream.done = true; return }
    const parsed = parse(page)
    skipped += parsed.skipped
    const matching = parsed.lines.filter((line) => matches(line, local))
    if (local.background === false && !hidden) hidden = parsed.lines.some((line) => isBackground(line) && matches(line, shown))
    // The cursor's count names matches of the page it resumes (carried on if a re-read is shorter).
    const dropped = Math.min(stream.drop, matching.length)
    stream.drop -= dropped
    if (matching.length > dropped) stream.pages.push({ ...(start ? { start } : {}), first: dropped, lines: matching.slice(dropped) })
    for (const line of parsed.lines) stream.oldest = Math.min(stream.oldest, line.at)
    if (parsed.next) stream.next = parsed.next
    else { delete stream.next; stream.done = true }
    // Newest first: a page that reaches a line older than a local `since` ends the stream
    // (the Logs page's refresh reads only what was logged since).
    const since = local.since
    if (since !== undefined && parsed.lines.some((line) => line.at < since)) stream.done = true
  }
  const head = (stream: Stream) => stream.pages[0]?.lines[0]
  const take = (stream: Stream): CallLine => {
    const page = stream.pages[0]!
    const line = page.lines.shift()!
    page.first++
    if (!page.lines.length) stream.pages.shift()
    return line
  }
  const lines: CallLine[] = []
  let stopped = false
  // Hand out `limit` lines, then make sure one more exists (or every stream ended).
  for (;;) {
    const waiting = streams.filter((s) => !s.done && !head(s))
    if (lines.length >= limit && streams.some((s) => head(s))) break
    if (waiting.length) {
      if (reads >= budget) { stopped = true; break }
      const batch = waiting.slice(0, budget - reads)
      reads += batch.length
      await Promise.all(batch.map(readStream))
      continue
    }
    const ready = streams.filter((s) => head(s))
    if (!ready.length || lines.length >= limit) break
    lines.push(take(ready.reduce((a, b) => head(b)!.at > head(a)!.at ? b : a)))
  }
  if (stopped) {
    // Out of budget: a stream still to read can only hold lines older than its oldest read line,
    // so every match at least that new is in order already.
    const floor = Math.max(...streams.filter((s) => !s.done && !head(s)).map((s) => s.oldest))
    while (lines.length < limit) {
      const ready = streams.filter((s) => head(s) && head(s)!.at >= floor)
      if (!ready.length) break
      lines.push(take(ready.reduce((a, b) => head(b)!.at > head(a)!.at ? b : a)))
    }
  }
  const at: Record<string, StreamAt> = {}
  for (const s of streams) {
    const page = s.pages[0]
    at[s.key] = page ? { ...(page.start ? { c: page.start } : {}), k: page.first } : s.done ? null : { ...(s.next ? { c: s.next } : {}), k: s.drop }
  }
  const more = Object.values(at).some((place) => place !== null)
  // The budget stopped the scan before the log ended: older lines are unscanned,
  // so `has_more` is "not proven empty", never "there is another match".
  const partial = stopped && !streams.some((s) => head(s))
  return { lines, ...(more ? { next: streamsCursor(at) } : {}), has_more: more, ...(partial ? { partial: true } : {}), ...(hidden ? { hidden: true as const } : {}), skipped, source: 'layerfs' }
}

/** Clears LayerFS's call log (`home clear-log`); the stored outputs (`trace/outputs/`) go too. */
export async function resetCalls(layerfs: LayerfsService): Promise<LogsResetAnswer> {
  const answer = await layerfs.lfs.home.clear_log({ detail: true })
  clearOutputs(layerfs.outputs)
  return { removed: Number(answer?.line_count ?? 0) }
}

/** Every line with a tag under `prefix` (ending in `:`) and `at >= since`, newest first. */
export async function callsSince(layerfs: LayerfsService, prefix: string, since: number): Promise<CallLine[]> {
  const all: CallLine[] = []
  let cursor: string | undefined
  for (let round = 0; round < 20; round++) {
    const page = await readCalls(layerfs, { tag: prefix, since, limit: 1000, ...(cursor ? { cursor } : {}) })
    all.push(...page.lines)
    if (!page.has_more || !page.next) break
    cursor = page.next
  }
  return all
}

/** Lines a project's calls are read from at most (`logs.project`), newest first. */
export const PROJECT_SCAN = 10_000

/**
 * Where a project's sessions worked, from their binding events
 * (docs/specs/workspace-bindings.md §6): the session Sandboxes they own, and
 * each Workspace handle with the time it was mounted (a handle is reused once
 * its Sandbox is gone, so a line matches a handle only inside its window).
 */
export interface ProjectPlaces {
  readonly sandboxes?: readonly string[]
  readonly handles?: readonly { readonly handle: string, readonly from: number, readonly to?: number }[]
}

/** A call log line is dated when its call started; a mount's event may be dated a little later. */
const PLACE_SLACK_MS = 5_000

/**
 * One project's calls, newest first: the lines that name it (`projectOf`) and
 * the lines on its Sandboxes (`<sandbox>` or `<sandbox>:<ws>` first argument),
 * which do not name it. A Sandbox is the project's when `known` lists it, its
 * sessions' binding events (`places`) name it, or a scanned `sandbox create
 * <project> <name>` made it (records layout 3); a `<sandbox>:<ws>` line also
 * counts while `places` has that handle mounted, or while a scanned layout-4
 * `workspace mount <project> <branch> --sandbox S|--host --name N` had `S:N`
 * mounted, until its `workspace unmount` (the fallback for sessions without
 * events: a layout-4 Sandbox is shared, so only that Workspace counts).
 * Reads made outside a session (the pages' polling) are left out; a session's
 * reads are kept.
 * @param limit - lines returned at most (the newest).
 * @param scan - lines read at most.
 */
export async function projectCalls(layerfs: LayerfsService, project: string, known: readonly string[], limit = 500, scan = PROJECT_SCAN, places: ProjectPlaces = {}): Promise<{ lines: CallLine[], source: 'layerfs', scanned: number, has_more: boolean }> {
  const sandboxes = new Set([...known, ...(places.sandboxes ?? [])])
  const windows = new Map<string, { from: number, to: number }[]>()
  for (const w of places.handles ?? []) {
    const list = windows.get(w.handle) ?? []
    list.push({ from: w.from - PLACE_SLACK_MS, to: w.to ?? Infinity })
    windows.set(w.handle, list)
  }
  const mountedThen = (handle: string | undefined, at: number) => !!handle && !!windows.get(handle)?.some((w) => at >= w.from && at <= w.to)
  const lines: CallLine[] = []
  let cursor: string | undefined, scanned = 0, has_more = false
  const sandboxOf = (argv: readonly string[]) => {
    if (argv[0] !== 'workspace' && argv[0] !== 'sandbox') return undefined
    const first = argv[2]
    if (!first || first.includes('/')) return undefined
    const colon = first.indexOf(':')
    return colon > 0 ? first.slice(0, colon) : first
  }
  const candidates: { line: CallLine, sandbox?: string, handle?: string }[] = []
  // layout 4, scanned: this project's mounts by handle, and every unmount by handle (both by time)
  const mounts: { handle: string, at: number }[] = []
  const unmounts = new Map<string, number[]>()
  const option = (argv: readonly string[], name: string) => { const i = argv.indexOf(`--${name}`); return i > 0 && typeof argv[i + 1] === 'string' && !argv[i + 1]!.startsWith('--') ? argv[i + 1] : undefined }
  while (scanned < scan) {
    const page = await readCalls(layerfs, { limit: Math.min(1000, scan - scanned), ...(cursor ? { cursor } : {}) })
    scanned += page.lines.length
    for (const line of page.lines) {
      const argv = line.argv
      if (!line.caller?.startsWith('dsh') && !isWrite(line)) continue
      if (argv[0] === 'sandbox' && argv[1] === 'create' && argv[2] === project && argv[3]) sandboxes.add(argv[3])
      if (argv[0] === 'workspace' && argv[1] === 'mount' && argv[2] === project && line.outcome === 'ok') {
        const into = option(argv, 'sandbox') ?? (argv.includes('--host') ? 'host' : undefined), name = option(argv, 'name')
        if (into && name) mounts.push({ handle: `${into}:${name}`, at: line.at })
      }
      if (argv[0] === 'workspace' && argv[1] === 'unmount' && argv[2]?.includes(':') && line.outcome === 'ok') {
        const list = unmounts.get(argv[2]) ?? []
        list.push(line.at)
        unmounts.set(argv[2], list)
      }
      if (projectOf(argv) === project) candidates.push({ line })
      else { const sandbox = sandboxOf(argv); if (sandbox) candidates.push({ line, sandbox, ...(argv[2]?.includes(':') ? { handle: argv[2] } : {}) }) }
    }
    has_more = page.has_more && !!page.next
    if (!has_more) break
    cursor = page.next
  }
  for (const m of mounts) {
    const ended = (unmounts.get(m.handle) ?? []).filter((at) => at >= m.at)
    const list = windows.get(m.handle) ?? []
    list.push({ from: m.at, to: ended.length ? Math.min(...ended) : Infinity })
    windows.set(m.handle, list)
  }
  for (const c of candidates) {
    if (c.sandbox && !sandboxes.has(c.sandbox) && !mountedThen(c.handle, c.line.at)) continue
    lines.push(c.line)
    if (lines.length >= limit) break
  }
  return { lines, source: 'layerfs', scanned, has_more }
}
