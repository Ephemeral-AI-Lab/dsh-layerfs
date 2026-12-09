/**
 * How the Logs page arranges calls (docs/specs/layerfs-logs.md, "Work first"):
 *
 * - **Work and background.** A call is background when it only read, was not
 *   refused, and came from DSH itself: `dsh-admin` (the plugin refreshing its
 *   screens), or a `dsh_<session>` read that is not the session agent's own:
 *   untagged, or tagged `host.<kind>:` (the host viewing, binding or
 *   checkpointing the session). Everything else is work: every write, every
 *   refusal, every call by an agent or a person, and a session agent's own tool
 *   calls (tagged `<toolCallId>:<receipt>`).
 * - **Folds.** Background calls fold into one row per minute; the row expands.
 * - **Bursts.** Consecutive work calls by one caller root, each within
 *   {@link BURST_GAP_MS} of the next, become one row that expands.
 * - **Callers.** Callers group by root (`claude_code_<id>` covers its forks,
 *   subagents and /btw; `dsh_<root>` covers its subagents) for the rail.
 * - **Families.** Operations cluster by family (`workspace`, `branch`, …).
 */
import { isWrite, operationOf, parseDshCaller, type LabeledLine } from '../../shared/logs.ts'

/** Two work calls by one caller this close (ms) belong to one burst. */
export const BURST_GAP_MS = 60_000
/** Background folds span one minute. */
export const FOLD_MS = 60_000

/** Who a caller is, for the rail's groups (in this order). */
export type Who = 'agent' | 'session' | 'person' | 'other' | 'background'
export const WHO_ORDER: readonly Who[] = ['agent', 'session', 'person', 'other', 'background']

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
export function isBackground(line: Pick<LabeledLine, 'caller' | 'outcome' | 'argv' | 'tag'>): boolean {
  if (line.outcome !== 'ok' || isWrite(line.argv)) return false
  if (line.caller === 'dsh-admin') return true
  return !!line.caller?.startsWith('dsh_') && (!line.tag || line.tag.startsWith('host.'))
}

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

/** What the table shows: single calls, bursts of one caller's work, and folds of background reads. */
export type Item =
  | { kind: 'line', key: string, line: LabeledLine, background: boolean }
  | { kind: 'burst', key: string, root: string, lines: LabeledLine[] }
  | { kind: 'fold', key: string, minute: number, lines: LabeledLine[] }

/**
 * Arranges newest-first lines into table items, newest first.
 * @param keyOf - a line's stable key (the page's `lineKey`).
 * @param showBackground - background calls show as lines (greyed) instead of folds.
 */
export function arrange(lines: readonly LabeledLine[], keyOf: (line: LabeledLine) => string, showBackground: boolean): Item[] {
  const sorted = [...lines].sort((a, b) => b.at - a.at)
  const items: { at: number, item: Item }[] = []
  const folds = new Map<number, LabeledLine[]>()
  let burst: { root: string, lines: LabeledLine[] } | undefined
  const flush = () => {
    if (!burst) return
    const [first] = burst.lines
    items.push({ at: first!.at, item: burst.lines.length === 1
      ? { kind: 'line', key: keyOf(first!), line: first!, background: false }
      : { kind: 'burst', key: `burst|${keyOf(first!)}`, root: burst.root, lines: burst.lines } })
    burst = undefined
  }
  for (const line of sorted) {
    if (isBackground(line)) {
      if (showBackground) items.push({ at: line.at, item: { kind: 'line', key: keyOf(line), line, background: true } })
      else {
        const minute = Math.floor(line.at / FOLD_MS)
        const fold = folds.get(minute)
        if (fold) fold.push(line)
        else folds.set(minute, [line])
      }
      continue
    }
    const root = callerRoot(line.caller)
    const last = burst?.lines[burst.lines.length - 1]
    if (burst && last && burst.root === root && root !== '' && last.at - line.at <= BURST_GAP_MS) burst.lines.push(line)
    else { flush(); burst = { root, lines: [line] } }
  }
  flush()
  for (const [minute, fold] of folds) items.push({ at: fold[0]!.at, item: { kind: 'fold', key: `fold|${minute}`, minute, lines: fold } })
  // Stable: a fold and a burst starting in the same millisecond keep their order.
  return items.sort((a, b) => b.at - a.at).map(({ item }) => item)
}

/** A burst's steps oldest first, repeats run together: `mount → exec ×3 → unmount`. */
export function burstSteps(lines: readonly LabeledLine[], max = 5): { op: string, times: number }[] {
  const steps: { op: string, times: number }[] = []
  for (const line of [...lines].reverse()) {
    const op = `${line.argv[0] ?? ''} ${line.argv[1] ?? ''}`.trim()
    const last = steps[steps.length - 1]
    if (last?.op === op) last.times++
    else steps.push({ op, times: 1 })
  }
  return steps.length > max ? [...steps.slice(0, max - 1), { op: '…', times: 1 }, steps[steps.length - 1]!] : steps
}

/** A fold's most frequent calls and callers, for its summary. */
export function foldSummary(lines: readonly LabeledLine[]): { ops: { op: string, calls: number }[], callers: { root: string, calls: number, title?: string }[] } {
  const ops = new Map<string, number>(), callers = new Map<string, { calls: number, title?: string }>()
  for (const line of lines) {
    const op = operationOf(line.argv)
    ops.set(op, (ops.get(op) ?? 0) + 1)
    const root = callerRoot(line.caller)
    const entry = callers.get(root) ?? { calls: 0 }
    entry.calls++
    if (!entry.title && line.dsh?.title) entry.title = line.dsh.title
    callers.set(root, entry)
  }
  return {
    ops: [...ops.entries()].sort((a, b) => b[1] - a[1]).map(([op, calls]) => ({ op, calls })),
    callers: [...callers.entries()].sort((a, b) => b[1].calls - a[1].calls).map(([root, e]) => ({ root, calls: e.calls, ...(e.title ? { title: e.title } : {}) })),
  }
}
