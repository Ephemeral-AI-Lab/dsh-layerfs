/**
 * How the Logs page sorts out calls. Every call is its own row, newest first;
 * nothing is grouped.
 *
 * - **Work and background.** A call is background when it only read, was not
 *   refused, and came from DSH itself: `dsh-admin` (the plugin refreshing its
 *   screens), or a `dsh_<session>` read that is not the session agent's own:
 *   untagged, or tagged `host.<kind>:` (the host viewing, binding or
 *   checkpointing the session). Everything else is work: every write, every
 *   refusal, every call by an agent or a person, and a session agent's own tool
 *   calls (tagged `<toolCallId>:<receipt>`).
 *   Background calls are hidden until "Show background", then show greyed.
 * - **Callers.** Callers group by root (`claude_code_<id>` covers its forks,
 *   subagents and /btw; `dsh_<root>` covers its subagents) for the rail.
 * - **Families.** Operations cluster by family (`workspace`, `branch`, …).
 */
import { isBackground, isWrite, operationOf, parseDshCaller, type LabeledLine } from '../../shared/logs.ts'

/** Who a caller is, for the rail's groups (in this order). */
export type Who = 'agent' | 'session' | 'person' | 'other' | 'background'
export const WHO_ORDER: readonly Who[] = ['agent', 'session', 'person', 'other', 'background']

/** A session id as its first 8 hex (a UUID) or 8 letters and digits (a DSH session, `session-` dropped). */
const shortSession = (id: string): string => {
  const uuid = /^([0-9a-f]{8})-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.exec(id)
  if (uuid) return uuid[1]!.toLowerCase()
  const compact = id.replace(/^session-/, '').replace(/[^A-Za-z0-9]/g, '')
  return compact.length > 8 && /\d/.test(compact) ? compact.slice(0, 8).toLowerCase() : id
}

/**
 * A caller as a short id for the table and the rail (the full one goes in their tooltip):
 * the kind prefix dropped (`claude_code_`, `codex_`, `dsh_`, `user_`; the rail's groups say
 * who) and a session id cut to its first 8 characters; a fork, subagent or /btw suffix stays.
 */
export function shortCaller(caller: string): string {
  const dsh = parseDshCaller(caller)
  if (dsh) return dsh.subagent ? `${shortSession(dsh.root)}_agent_${shortSession(dsh.subagent)}` : shortSession(dsh.root)
  const m = /^(?:claude_code|codex|user)_(.+)$/.exec(caller)
  if (!m) return caller
  return m[1]!.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, (id) => id.slice(0, 8).toLowerCase())
}

/** The suffixes a Claude Code or Codex caller gains below its root (fork, subagent, /btw). */
const DESCENDANT = /_(fork|agent)_|_btw$/

export function whoOf(caller: string | undefined): Who {
  if (!caller) return 'other'
  if (caller === 'dsh-admin') return 'background'
  if (caller.startsWith('dsh_')) return 'session'
  if (caller.startsWith('claude_code_') || caller.startsWith('codex_')) return 'agent'
  if (caller.startsWith('user_')) return 'person'
  return 'other'
}

/** A read DSH made for itself (see the module comment). */
export { isBackground }

/** The caller a call is filed under on the rail and in bursts. */
export function callerRoot(caller: string | undefined): string {
  if (!caller) return ''
  const dsh = parseDshCaller(caller)
  if (dsh) return `dsh_${dsh.root}`
  if (whoOf(caller) === 'agent') {
    const prefix = caller.startsWith('codex_') ? 'codex_' : 'claude_code_'
    const body = caller.slice(prefix.length)
    const at = body.search(DESCENDANT)
    return at > 0 ? prefix + body.slice(0, at) : caller
  }
  return caller
}

/** The `by` filter for a root: the root and everything below it where callers nest, else exactly it. */
export function rootFilter(root: string): string {
  const who = whoOf(root)
  return who === 'agent' || who === 'session' ? `${root}_` : root
}

/** The root a `by` filter names, when it is one {@link rootFilter} made. */
export function rootOfFilter(by: string | undefined): string | undefined {
  if (!by || by.includes(',')) return undefined
  return by.endsWith('_') && (whoOf(by) === 'agent' || whoOf(by) === 'session') ? by.slice(0, -1) : by
}

export interface CallerEntry {
  root: string
  who: Who
  /** A DSH session's title, from any of its labelled calls. */
  title?: string
  calls: number
  writes: number
  /** Newest call, ms. */
  last: number
}

/** The rail: one entry per caller root, grouped by {@link WHO_ORDER}, most recently active first. */
export function railOf(lines: readonly LabeledLine[]): CallerEntry[] {
  const byRoot = new Map<string, CallerEntry>()
  for (const line of lines) {
    if (!line.caller) continue
    const root = callerRoot(line.caller)
    const entry = byRoot.get(root) ?? { root, who: whoOf(root), calls: 0, writes: 0, last: 0 }
    entry.calls++
    if (isWrite(line.argv)) entry.writes++
    entry.last = Math.max(entry.last, line.at)
    if (!entry.title && line.dsh?.title) entry.title = line.dsh.title
    byRoot.set(root, entry)
  }
  return [...byRoot.values()].sort((a, b) => WHO_ORDER.indexOf(a.who) - WHO_ORDER.indexOf(b.who) || b.last - a.last)
}

/**
 * The rail while one caller is chosen: the other entries keep the counts of the
 * last read without a caller, and the chosen one counts the calls loaded for it
 * now (each Load older adds to it), so it matches the table.
 */
export function railWith(rail: readonly CallerEntry[], loaded: readonly LabeledLine[], root: string | undefined): CallerEntry[] {
  if (!root) return [...rail]
  const fresh = railOf(loaded.filter((line) => line.caller && callerRoot(line.caller) === root))[0]
  const kept = rail.find((entry) => entry.root === root)
  const entry: CallerEntry = fresh ? { ...fresh, ...(fresh.title || !kept?.title ? {} : { title: kept.title }) } : { root, who: whoOf(root), calls: 0, writes: 0, last: kept?.last ?? 0, ...(kept?.title ? { title: kept.title } : {}) }
  const others = rail.filter((e) => e.root !== root)
  return [...others, entry].sort((a, b) => WHO_ORDER.indexOf(a.who) - WHO_ORDER.indexOf(b.who) || b.last - a.last)
}

/** Families in a fixed order (the ones agents use most first); others follow by name. */
export const FAMILY_ORDER: readonly string[] = ['workspace', 'branch', 'commit', 'file', 'project', 'store', 'sandbox', 'machine', 'home']

export interface FamilyCount { family: string, calls: number, writes: number, ops: { op: string, calls: number }[] }

/** Calls per family and per `family.call`, for the family chips. */
export function familiesOf(lines: readonly LabeledLine[]): FamilyCount[] {
  const byFamily = new Map<string, { calls: number, writes: number, ops: Map<string, number> }>()
  for (const line of lines) {
    const family = line.argv[0]
    if (!family || family.startsWith('-')) continue
    const entry = byFamily.get(family) ?? { calls: 0, writes: 0, ops: new Map<string, number>() }
    entry.calls++
    if (isWrite(line.argv)) entry.writes++
    const op = operationOf(line.argv)
    entry.ops.set(op, (entry.ops.get(op) ?? 0) + 1)
    byFamily.set(family, entry)
  }
  const rank = (f: string) => { const i = FAMILY_ORDER.indexOf(f); return i < 0 ? FAMILY_ORDER.length : i }
  return [...byFamily.entries()]
    .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
    .map(([family, e]) => ({ family, calls: e.calls, writes: e.writes, ops: [...e.ops.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([op, calls]) => ({ op, calls })) }))
}
