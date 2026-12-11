/**
 * LayerFS's changes, as its own call log tells them (dsh-layerfs: background
 * reads follow changes, not timers).
 *
 * LayerFS has no change events, but every call made against the home, by any
 * client (this host, a session's shell, an agent's CLI on the host or in a
 * Sandbox), ends as one line of the home's call log, `<home>/trace/calls.jsonl`
 * (LayerFS #659 §4, `CallLine`). This watches that file the cheap way: one
 * `stat` per {@link CHANGES_TICK_MS}, and only the bytes appended since the last
 * look are read (no CLI process; `home log` costs a whole-log parse per call).
 * A line whose call is of the write class ({@link writesCall}) is a change, except the calls that
 * change nothing a page lists ({@link QUIET}: a command run in a Workspace).
 * Reads, this host's own polling included, are no change, so the readers this
 * wakes never wake it again.
 *
 * Changes are handed on in batches, at most one per {@link CHANGES_GAP_MS}: an
 * agent's run writes many times a second, and one reread per burst is enough.
 * A log that was rotated or cut under us, or a line in a shape this does not
 * know, is a change of everything (`unknown`), so nothing waits for a poll.
 *
 * What is not a call is not seen here: a machine whose VM died, a PostgreSQL
 * server that went away, a long call still running (its line lands at its end).
 * Those keep their own probes and the pages' slow polls.
 */
import { closeSync, openSync, readSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { operationOf, writesCall } from '../../shared/logs.ts'

/** How often the call log's size is looked at (one `stat`). */
export const CHANGES_TICK_MS = 1_000
/** The least time between two batches handed on. */
export const CHANGES_GAP_MS = 2_000
/** The most bytes read in one look; more than this appended at once is `unknown` (everything changed). */
export const CHANGES_READ_MAX = 4 * 1024 * 1024
/** Writes that change nothing a page lists: commands run in a Workspace, and clearing the call log. */
export const QUIET = new Set(['workspace.exec', 'workspace.cancel', 'home.clear_log'])

/** One batch: the writing calls seen since the last batch, and what they named. */
export interface LayerfsChange {
  /** `family.call` of each write seen (`workspace.mount`, `store.create`, …), sorted, once each. */
  calls: string[]
  /** The families of {@link calls}. */
  families: string[]
  /** The projects (`<store>/<project>`) the writes named. */
  projects: string[]
  /** The Stores the writes named: a project's, or a `store` call's own. */
  stores: string[]
  /** The log was rotated or cut, or a line was not understood: treat everything as changed. */
  unknown: boolean
}

export interface ChangeClock {
  now: () => number
  setInterval: (run: () => void, ms: number) => unknown
  clearInterval: (timer: unknown) => void
}
const realClock: ChangeClock = {
  now: () => Date.now(),
  setInterval: (run, ms) => { const t = setInterval(run, ms); t.unref?.(); return t },
  clearInterval: (t) => clearInterval(t as ReturnType<typeof setInterval>),
}

/** The project or Store a logged call names: its first positional word. */
export function targetOf(argv: readonly string[]): { project?: string, store?: string } {
  let first = argv[2]
  if (first === '--') first = argv[3]
  if (!first || first.startsWith('-')) return {}
  if (argv[0] === 'store') return { store: first }
  if (!['project', 'branch', 'commit', 'file', 'workspace'].includes(argv[0] ?? '')) return {}
  const slash = first.indexOf('/')
  if (slash <= 0 || first.indexOf('/', slash + 1) >= 0) return {}
  return { project: first, store: first.slice(0, slash) }
}

/**
 * What a run of call log lines changed, or null when nothing did. A line that
 * is not a call line (`v` 1 with `argv`) is `unknown`.
 */
export function changesOf(lines: readonly string[]): LayerfsChange | null {
  const calls = new Set<string>(), projects = new Set<string>(), stores = new Set<string>()
  let unknown = false
  for (const text of lines) {
    if (!text.trim()) continue
    let line: any
    try { line = JSON.parse(text) } catch { unknown = true; continue }
    const argv = line?.argv
    if (line?.v !== 1 || !Array.isArray(argv) || !argv.every((w: unknown) => typeof w === 'string')) { unknown = true; continue }
    if (!writesCall(argv)) continue
    const op = operationOf(argv)
    if (QUIET.has(op)) continue
    calls.add(op)
    const { project, store } = targetOf(argv)
    if (project) projects.add(project)
    if (store) stores.add(store)
  }
  if (!calls.size && !unknown) return null
  const sorted = (s: Set<string>) => [...s].sort()
  return { calls: sorted(calls), families: [...new Set(sorted(calls).map((c) => c.split('.')[0]!))], projects: sorted(projects), stores: sorted(stores), unknown }
}

/** Two batches as one. */
export function mergeChanges(a: LayerfsChange | null, b: LayerfsChange | null): LayerfsChange | null {
  if (!a || !b) return a ?? b
  const join = (x: string[], y: string[]) => [...new Set([...x, ...y])].sort()
  return { calls: join(a.calls, b.calls), families: join(a.families, b.families), projects: join(a.projects, b.projects), stores: join(a.stores, b.stores), unknown: a.unknown || b.unknown }
}

/** Whether a batch touches any of `families` (an `unknown` batch touches every family). */
export function touches(change: Pick<LayerfsChange, 'families' | 'unknown'> | null | undefined, families: readonly string[]): boolean {
  return !!change && (change.unknown || change.families.some((f) => families.includes(f)))
}

/** Whether a batch has one of `calls` (`family.call`; an `unknown` batch has every call). */
export function hasCall(change: Pick<LayerfsChange, 'calls' | 'unknown'> | null | undefined, calls: readonly string[]): boolean {
  return !!change && (change.unknown || change.calls.some((c) => calls.includes(c)))
}

/**
 * Follows `<home>/trace/calls.jsonl` and hands each batch of changes to its
 * listeners. Starts at the log's current end: what was written before is no
 * change to anyone reading now.
 */
export class LayerfsChanges {
  private readonly file: string
  private readonly clock: ChangeClock
  private readonly listeners = new Set<(change: LayerfsChange) => void>()
  private timer: unknown
  /** Where the next look reads from, in which file (its inode); null: not looked yet. */
  private at: { ino: number, offset: number } | null = null
  /** A line still being written (no newline yet). */
  private partial = ''
  private pending: LayerfsChange | null = null
  private lastSent = -Infinity
  private readonly seen: ((change: LayerfsChange) => void) | undefined
  /** Whether the last look found the call log (changes are being followed). */
  private found = false

  /**
   * @param home - the LayerFS home.
   * @param options.seen - called at once with what each look found, before any
   *   batch waits for its gap: kept answers go the moment a change is known.
   * @param options.clock - tests.
   */
  constructor(home: string, options: { clock?: ChangeClock, seen?: (change: LayerfsChange) => void } = {}) {
    this.file = join(home, 'trace', 'calls.jsonl')
    this.clock = options.clock ?? realClock
    this.seen = options.seen
  }

  /** Whether changes are being followed now: started, and the call log was there at the last look. */
  get following(): boolean { return this.timer !== undefined && this.found }

  /**
   * Look now (a page's read is about to be answered): what was logged since the
   * last look is seen at once and joins the next batch.
   */
  sync(): void {
    if (this.timer === undefined) return
    const found = this.look()
    if (found) this.pending = mergeChanges(this.pending, found)
  }

  /** Call `listener` with each batch; the answer stops it. */
  on(listener: (change: LayerfsChange) => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  start(): void {
    if (this.timer !== undefined) return
    this.timer = this.clock.setInterval(() => this.tick(), CHANGES_TICK_MS)
    this.look()
  }

  stop(): void {
    if (this.timer === undefined) return
    this.clock.clearInterval(this.timer)
    this.timer = undefined
  }

  /** One look, then the pending batch if its gap has passed (the timer's turn; tests call it). */
  tick(): void {
    this.sync()
    if (this.pending && this.clock.now() - this.lastSent >= CHANGES_GAP_MS) {
      const change = this.pending
      this.pending = null
      this.lastSent = this.clock.now()
      for (const listener of [...this.listeners]) {
        try { listener(change) } catch { /* one listener's failure is not another's */ }
      }
    }
  }

  private saw(change: LayerfsChange): LayerfsChange { this.seen?.(change); return change }

  /** Read what was appended since the last look: its changes, or null. */
  private look(): LayerfsChange | null {
    let size: number, ino: number
    try { const s = statSync(this.file); size = s.size; ino = s.ino } catch { this.found = false; return null }
    this.found = true
    const was = this.at
    if (!was) { this.at = { ino, offset: size }; return null }
    const rotated = was.ino !== ino || size < was.offset
    if (rotated) this.partial = ''
    const from = rotated ? 0 : was.offset
    this.at = { ino, offset: from }
    if (size === from) return rotated ? this.saw(everything()) : null
    if (size - from > CHANGES_READ_MAX) { this.at = { ino, offset: size }; this.partial = ''; return this.saw(everything()) }
    const buffer = Buffer.alloc(size - from)
    let read = 0
    try {
      const fd = openSync(this.file, 'r')
      try { while (read < buffer.length) { const n = readSync(fd, buffer, read, buffer.length - read, from + read); if (n <= 0) break; read += n } } finally { closeSync(fd) }
    } catch { return null }
    this.at = { ino, offset: from + read }
    const text = this.partial + buffer.subarray(0, read).toString('utf8')
    const end = text.lastIndexOf('\n')
    this.partial = end < 0 ? text : text.slice(end + 1)
    const found = end < 0 ? null : changesOf(text.slice(0, end).split('\n'))
    const change = rotated ? mergeChanges(found, everything()) : found
    if (change) this.seen?.(change)
    return change
  }
}

const everything = (): LayerfsChange => ({ calls: [], families: [], projects: [], stores: [], unknown: true })
