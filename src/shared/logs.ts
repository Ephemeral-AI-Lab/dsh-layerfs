/**
 * The LayerFS call log as both faces see it (docs/specs/layerfs-logs.md).
 * A line is LayerFS #659 §4 verbatim; `dsh` is this plugin's label, added by
 * the host's `logs.list` from the session sidecars and never stored in a line.
 */
import type { HarnessDisplayFields } from './harness-brand.ts'
import type { HarnessBrandMetadata } from './harness-meta.ts'

/** Who made the call. This plugin always spawns the CLI, so its own lines are `cli`. */
export type CallClient = 'cli' | 'node' | 'python' | 'rust'

/** One call (LayerFS #659 §4.1). */
export interface CallLine {
  v: 1
  /** Wall-clock start, ms since the epoch. */
  at: number
  /** Duration in ms. */
  ms: number
  client: CallClient
  /** The call as CLI words, redacted (#659 §5). `argv[0]`/`argv[1]` are family and call. */
  argv: string[]
  /** `'ok'` or the refusal code. */
  outcome: string
  kind?: string
  commit?: string
  layer?: string
  tag?: string
  /** Who made the call (`--caller`/`LAYERFS_CALLER`); absent on lines written before caller recording. */
  caller?: string
  /** The project LayerFS logged the call on (`<store>/<project>`), when it names or resolves one. */
  project?: string
  /** The Workspace handle the call ran on, when LayerFS resolved one. */
  workspace?: string
  /** The Workspace record id (64 hex), when resolved. */
  workspace_id?: string
  /** The Sandbox the call names or its Workspace runs in (`host` for a host mount). */
  sandbox?: string
  /** `workspace.exec`: the command's exit code. */
  exit_code?: number
  /** `branch.merge`: whether it fast-forwarded. */
  fast_forward?: boolean
  /** The call is of the write class (LayerFS `form.writes`); the host sets it from the pinned CLI's table. */
  writes?: boolean
}

/** What a line means to a project session, when its tag or commit maps to one. */
export interface CallLabel extends HarnessDisplayFields {
  sessionId: string
  /** Session title when known, for display. */
  title?: string
  origin?: 'tool' | 'host'
  turn?: number
  toolCallId?: string
  /** `tag`: the line carries this session's receipt; `commit`: matched by commit only. */
  match: 'tag' | 'commit'
  checkpoint?: {
    kind: string
    turn: number
    changed: number
    /** True only for a tag match on a checkpoint whose save created a version. */
    saved: boolean
  }
  /** Structured DeepSeek Harness brand metadata from the joined session receipt, when present. */
  brand?: HarnessBrandMetadata
}

export interface LabeledLine extends CallLine {
  dsh?: CallLabel
  /** True when `logs.output {tag}` has this call's output. */
  output?: boolean
  /**
   * `receipt`: rebuilt from the session sidecar's receipt because this
   * machine's log has no line for it (a session imported from another machine);
   * its output is never on this machine.
   */
  source?: 'receipt'
}

export interface LogsListArgs {
  /** `next` of a previous page. */
  cursor?: string
  /** Default 100, at most 1000. */
  limit?: number
  /** `family` or `family.call`. */
  op?: string
  /** A project search: case-insensitive substring of `<store>/<project>`; `<store>/` is the Store's calls. */
  project?: string
  /** Calls that named this Store (`home log --store`: removed projects included). */
  store?: string
  client?: CallClient
  /** Exact tag, or a prefix ending in `:`. */
  tag?: string
  /** One caller, a comma list, or a prefix ending in `_` (which also matches the name without the `_`). */
  by?: string
  /** A Workspace handle or record id. */
  workspace?: string
  outcome?: string
  /** Lines with `at >= since`. */
  since?: number
  /** Only calls of the write class (`home log --writes`), refusals included. */
  writes?: boolean
  /**
   * `false`: leave out what DSH does for itself: every `dsh-admin` call
   * (`home log --not-by dsh-admin`) and the session reads {@link isBackground} names.
   */
  background?: false
}

export interface LogsListAnswer {
  /** Newest first. */
  lines: LabeledLine[]
  next?: string
  /**
   * `next` continues the list. For a filtered scan stopped by its page budget
   * (`partial`), true only means older lines were not scanned yet: they may or
   * may not hold another match.
   */
  has_more: boolean
  /**
   * True when a filtered scan stopped at its page budget before the log ended:
   * `next` continues exactly after the last scanned page, and neither an empty
   * `lines` nor `has_more` proves anything about the older calls. Absent when
   * the scan reached the end (or the page is unfiltered).
   */
  partial?: boolean
  /** Lines that did not parse. */
  skipped: number
  /** `background: false` left out at least one background read the other filters matched. */
  hidden?: true
  /** `layerfs`: the pinned CLI's own call log (every client of the home), the only source. */
  source: 'layerfs'
}

/** `logs.project {project, sandboxes?, limit?}`: one project's calls, newest first. */
export interface LogsProjectAnswer {
  lines: LabeledLine[]
  source: 'layerfs'
  /** Lines read to find them. */
  scanned: number
  /** True when older lines were left unread. */
  has_more: boolean
}

export interface LogsResetAnswer { removed: number }

/** Host event after new lines may exist (coalesced). */
export const LOGS_EVENT = 'logs'

/** Longest tag LayerFS accepts (#659 §8). */
export const TAG_MAX = 128

/**
 * The receipt id a dsh tag carries: the part after its last `:`. Tags are
 * `<toolCallId>:<receiptId>` for an agent's call and `host.<kind>:<receiptId>`
 * for host work; LayerFS treats the tag itself as opaque.
 */
export function receiptOfTag(tag: string | undefined): string | undefined {
  const at = tag?.lastIndexOf(':') ?? -1
  if (!tag || at <= 0 || at === tag.length - 1) return undefined
  return tag.slice(at + 1)
}

/** The step a dsh tag names: everything before the receipt id. */
export function stepOfTag(tag: string | undefined): string | undefined {
  const at = tag?.lastIndexOf(':') ?? -1
  if (!tag || at <= 0 || at === tag.length - 1) return undefined
  return tag.slice(0, at)
}

/**
 * The session a dsh caller names: the root for `dsh_<root>`, the subagent for
 * `dsh_<root>_agent_<sub>`. Undefined for `dsh-admin` and other callers.
 */
export function parseDshCaller(caller: string | null | undefined): { root: string, sessionId: string, subagent?: string } | undefined {
  if (!caller?.startsWith('dsh_')) return undefined
  const body = caller.slice(4)
  if (!body) return undefined
  const marker = '_agent_'
  const at = body.indexOf(marker)
  if (at < 0) return { root: body, sessionId: body }
  const root = body.slice(0, at), subagent = body.slice(at + marker.length)
  return root && subagent ? { root, sessionId: subagent, subagent } : undefined
}

/** One session id as a caller part (`_` is reserved for dsh's separators). */
export function dshCallerPart(id: string): string {
  return Array.from(id, (c) => /^[A-Za-z0-9.-]$/.test(c) ? c : '-').join('')
}

/** The caller of a root session or, with `rootId`, of its subagent. */
export function dshCaller(sessionId: string, rootId: string = sessionId): string {
  const session = dshCallerPart(sessionId), root = dshCallerPart(rootId)
  return root === session ? `dsh_${root}` : `dsh_${root}_agent_${session}`
}

/** The `--by` prefix that matches a root session and every subagent below it. */
export function dshCallerTree(rootId: string): string {
  return `${dshCaller(rootId)}_`
}

/**
 * LayerFS's `--by` matching: an entry not ending in `_` matches the whole
 * caller; one ending in `_` matches that prefix and the name without the `_`.
 * A comma list matches when any entry does.
 */
export function callerMatches(caller: string | undefined, by: string | undefined): boolean {
  if (!caller || !by) return false
  for (const raw of by.split(',')) {
    const entry = raw.trim()
    if (!entry) continue
    if (entry.endsWith('_')) {
      if (caller.startsWith(entry) || caller === entry.slice(0, -1)) return true
    } else if (caller === entry) return true
  }
  return false
}

/**
 * What a call printed, kept by this plugin for calls it made (LayerFS's own
 * log never stores output). Local to this machine, bounded, cleared by Reset.
 */
export interface CallOutput {
  tag: string
  /** Process exit code, when the CLI ran; null when killed by a signal. */
  exit?: number | null
  /** The answer (stdout), at most `OUTPUT_MAX` bytes. JSON text for most calls. */
  stdout?: string
  /** stderr, at most `OUTPUT_MAX` bytes (refusal JSON, progress, exec stderr). */
  stderr?: string
  /** Full sizes before truncation. */
  bytes: { stdout: number, stderr: number }
  truncated?: { stdout?: boolean, stderr?: boolean }
  /** The refusal parsed from the answer, when the call was refused. */
  refusal?: { code: string, message?: string, fix?: string, detail?: unknown }
}

/** Bytes kept per stream per call. */
export const OUTPUT_MAX = 64 * 1024

/** `logs.output {tag}` → the stored output, or `{ missing: true }` when none is kept. */
export type LogsOutputAnswer = CallOutput | { missing: true }

/** `family.call` of a line. */
export function operationOf(argv: readonly string[]): string {
  return `${argv[0] ?? ''}.${(argv[1] ?? '').replaceAll('-', '_')}`
}

/**
 * The write class: the calls LayerFS makes to change state, as `family.call`
 * (the pinned CLI's `help --json` `form.writes`, calls.json v28 `writes`; the
 * rest, `layerfs doctor` and `help` included, are reads). The host learns it
 * at discovery ({@link setWriteClass}) and marks each line and receipt it hands
 * out (`CallLine.writes`, `TraceOp.writes`), so the pages need no table.
 */
let writeCalls: ReadonlySet<string> = new Set()

/** The calls of a `help --json` table whose `form.writes` is true. */
export function writeClassOf(calls: readonly { family: string, call: string, form?: { writes?: boolean } }[]): ReadonlySet<string> {
  return new Set(calls.filter((c) => c.form?.writes === true).map((c) => `${c.family}.${c.call}`))
}

/** Use this table's write class from now on (the host, once its CLI is discovered; tests). */
export function setWriteClass(calls: readonly { family: string, call: string, form?: { writes?: boolean } }[] | ReadonlySet<string>): void {
  writeCalls = calls instanceof Set ? calls : writeClassOf(calls as readonly { family: string, call: string, form?: { writes?: boolean } }[])
}

/** Whether a call (CLI words: family, call, …) is of the write class of the table in use. */
export function writesCall(argv: readonly string[]): boolean {
  return writeCalls.has(operationOf(argv))
}

/** Whether a line or receipt the host handed out is of the write class (its `writes` mark). */
export function isWrite(call: { readonly writes?: boolean }): boolean {
  return call.writes === true
}

/**
 * A read DSH made for itself: `dsh-admin` (the plugin refreshing its screens),
 * or a `dsh_<session>` read that is not the session agent's own (untagged, or
 * tagged `host.<kind>:`). Never a write or a refusal.
 */
export function isBackground(line: Pick<CallLine, 'caller' | 'outcome' | 'tag' | 'writes'>): boolean {
  if (line.outcome !== 'ok' || isWrite(line)) return false
  if (line.caller === 'dsh-admin') return true
  return !!line.caller?.startsWith('dsh_') && (!line.tag || line.tag.startsWith('host.'))
}

/** The argv as one shell command for display (`layerfs file write 'a b' …`). */
export function shellCommand(argv: readonly string[]): string {
  const quote = (word: string) => /^[\w@%+=:,./<>-]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`
  return ['layerfs', ...argv.map(quote)].join(' ')
}
