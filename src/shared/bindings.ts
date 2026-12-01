/**
 * Workspace bindings (docs/specs/workspace-bindings.md): where a project
 * session's work ran. The host appends one {@link BindingEvent} per change to
 * `layerfs/bindings.jsonl` beside the session's `binding.json` and
 * `calls.jsonl`, and fills each receipt's {@link ReceiptTarget} once when it
 * writes the receipt. Both faces read them through the pure functions here:
 * the host derives events from receipts and completes targets, the views fold
 * the events at the replay clock. No I/O, no host or client imports.
 */

/** The sidecar file the events live in, beside `binding.json` and `calls.jsonl`. */
export const BINDINGS_FILE = 'bindings.jsonl'
/** Event lines kept per session; past this the oldest are dropped behind a marker line. */
export const BINDINGS_CAP = 10_000
/** First line of a capped events file; it is not an event. */
export const BINDINGS_MARKER = '$layerfsBindings'

/** Where a Workspace was mounted. `machine` is absent only when LayerFS no longer knew the Sandbox when the host asked. */
export interface BindingPlace {
  kind: 'host' | 'machine' | 'sandbox'
  machine?: string
  sandbox?: string
  sandboxId?: string
}

/** A Workspace as an event names it: its handle (`<sandbox>:<name>`), LayerFS's own id when an answer gave one. */
export interface BindingWorkspace { handle: string, id?: string, name: string, path?: string }

export type BindingKind = 'bind' | 'mount' | 'unmount' | 'fork' | 'rebind' | 'close'
export type BindingReason = 'idle' | 'user' | 'project-close' | 'restore' | 'remount' | 'failed' | 'sandbox-gone'

/** One line of `layerfs/bindings.jsonl` (spec §4). */
export interface BindingEvent {
  v: 1
  /** Event id; an event made from a receipt is `r:<receiptId>`, so a rebuild adds it once. */
  id: string
  /** ms since the epoch (the call's start when made from a receipt). */
  at: number
  sessionId: string
  kind: BindingKind
  by: { origin: 'host' | 'tool' | 'user', turn?: number, toolCallId?: string }
  /** The LayerFS call that made it; absent for host decisions without a call (bind, close). */
  receipt?: string
  outcome?: 'ok' | 'refused'
  code?: string
  /** `<store>/<name>`. */
  project?: string
  branch?: string
  /** The Commit (or Layer) a mount started from: the answer's `commit` / `base_layer`. */
  base?: string | null
  workspace?: BindingWorkspace
  place?: BindingPlace
  /** fork: what it forked. */
  from?: { branch: string, commit: string | null }
  reason?: BindingReason
  /** dsh's own session Workspace (and Branch). */
  own?: true
  /** A shared binding: the parent session whose Workspace a subagent works in. */
  via?: string
}

/** What a receipt's call ran on (spec §5), written once with the receipt. */
export interface ReceiptTarget {
  /** The Workspace handle, as called. */
  workspace?: string
  workspaceId?: string
  place?: BindingPlace
  project?: string
  branch?: string
}

/** Calls that make a binding event when they succeed. */
export const BINDING_OPERATIONS: ReadonlySet<string> = new Set(['workspace.mount', 'workspace.unmount', 'branch.fork'])

/** The words a host or receipt names a call by: `family.call` with `_` (the receipt's `operation`). */
const opOf = (argv: readonly string[]) => `${argv[0] ?? ''}.${String(argv[1] ?? '').replaceAll('-', '_')}`

/** A real value from redacted words: never a `<…>` placeholder or empty. */
const real = (value: unknown): string | undefined => typeof value === 'string' && value && !value.startsWith('<') ? value : undefined
const text = (value: unknown): string | undefined => typeof value === 'string' && value ? value : undefined

/** Positionals and `--options` after the family and call words. */
function words(argv: readonly string[]): { p: string[], o: Record<string, string | true> } {
  const p: string[] = []
  const o: Record<string, string | true> = {}
  for (let i = 2; i < argv.length; i++) {
    const word = String(argv[i])
    if (!word.startsWith('--')) { p.push(word); continue }
    const equal = word.indexOf('=')
    if (equal > 0) { o[word.slice(2, equal)] = word.slice(equal + 1); continue }
    const flag = word.slice(2)
    // Boolean flags of the calls read here never take a value.
    if (flag === 'host' || flag === 'detail' || flag === 'force' || flag === 'discard' || flag === 'writeback' || flag === 'progress') { o[flag] = true; continue }
    const next = argv[i + 1]
    if (next !== undefined && !String(next).startsWith('--')) { o[flag] = String(next); i++ } else o[flag] = true
  }
  return { p, o }
}

/** The place a Workspace handle names: `host:<name>` is this computer, `<sandbox>:<name>` a Sandbox. */
export function placeOfHandle(handle: string | undefined, hostMachine: string): BindingPlace | undefined {
  const colon = handle ? handle.indexOf(':') : -1
  if (!handle || colon <= 0) return undefined
  const sandbox = handle.slice(0, colon)
  return sandbox === 'host' ? { kind: 'host', machine: hostMachine, sandbox: 'host' } : { kind: 'sandbox', sandbox }
}

/**
 * What a `workspace mount` named: its handle, name, place, project and Branch,
 * from its answer (`workspace`, `path`, `id`, `branch`) when kept, else from its
 * words. Layout 4 is `mount <project> <branch> [--sandbox S | --host] [--name N]`
 * (the name defaults to the Branch's); the earlier form is `mount <sandbox> <branch> [--name N]`.
 */
export function mountOf(argv: readonly string[], answer: any, hostMachine: string): { handle?: string, name?: string, place?: BindingPlace, project?: string, branch?: string } {
  const { p, o } = words(argv)
  const layout4 = o.host === true || typeof o.sandbox === 'string'
  const project = layout4 ? real(p[0]) : undefined
  const branch = text(answer?.branch) ?? real(p[1])
  let sandbox = layout4 ? (o.host === true ? 'host' : real(o.sandbox)) : real(p[0])
  let name = real(o.name) ?? (layout4 ? real(p[1]) : undefined)
  const answered = text(answer?.workspace)
  if (answered && answered.indexOf(':') > 0) {
    sandbox = answered.slice(0, answered.indexOf(':'))
    name = answered.slice(answered.indexOf(':') + 1)
  }
  const handle = answered ?? (sandbox && name ? `${sandbox}:${name}` : undefined)
  const place = sandbox === 'host' ? { kind: 'host' as const, machine: hostMachine, sandbox: 'host' } : sandbox ? { kind: 'sandbox' as const, sandbox } : undefined
  return { ...(handle ? { handle } : {}), ...(name ? { name } : {}), ...(place ? { place } : {}), ...(project ? { project } : {}), ...(branch ? { branch } : {}) }
}

/** The answer a stored output holds (stdout's JSON), or undefined for a `--text`, cut or missing answer. */
export function answerOf(output: { stdout?: string, truncated?: { stdout?: boolean } } | { missing: true } | undefined): any {
  if (!output || 'missing' in output || typeof output.stdout !== 'string' || output.truncated?.stdout) return undefined
  const last = output.stdout.trim().split('\n').at(-1)
  try { const value = JSON.parse(last ?? ''); return value && typeof value === 'object' && !Array.isArray(value) ? value : undefined } catch { return undefined }
}

/** The receipt fields an event is made from. */
export interface ReceiptLike {
  id: string
  sessionId: string
  origin: 'tool' | 'host'
  operation: string
  outcome: string
  at?: number
  turn?: number
  toolCallId?: string
  argv?: readonly string[]
  project?: string
}

/**
 * The binding event a successful `workspace mount|unmount` or `branch fork`
 * receipt makes (`id: r:<receiptId>`), or undefined for any other receipt.
 * The Workspace and place come from the stored answer when kept, else from the
 * words; `machineOf` names a Sandbox's machine (the host's kept Sandbox read).
 * Nothing unknown is guessed: a missing id, base or machine is left out.
 */
export function eventFromReceipt(receipt: ReceiptLike, options: { answer?: any, hostMachine: string, machineOf?: (sandbox: string) => string | undefined }): BindingEvent | undefined {
  if (receipt.outcome !== 'success' || !BINDING_OPERATIONS.has(receipt.operation)) return undefined
  const argv = Array.isArray(receipt.argv) ? receipt.argv : []
  const answer = options.answer
  const by: BindingEvent['by'] = {
    origin: receipt.origin === 'tool' ? 'tool' : 'host',
    ...(Number.isInteger(receipt.turn) ? { turn: receipt.turn } : {}),
    ...(typeof receipt.toolCallId === 'string' ? { toolCallId: receipt.toolCallId } : {}),
  }
  const base = { v: 1 as const, id: `r:${receipt.id}`, at: Number.isFinite(receipt.at) ? receipt.at! : Date.now(), sessionId: receipt.sessionId, by, receipt: receipt.id, outcome: 'ok' as const }
  const withMachine = (place: BindingPlace | undefined): BindingPlace | undefined => {
    if (!place || place.machine || !place.sandbox) return place
    const machine = options.machineOf?.(place.sandbox)
    return machine ? { ...place, machine } : place
  }
  if (receipt.operation === 'workspace.mount') {
    const m = mountOf(argv, answer, options.hostMachine)
    if (!m.handle) return undefined
    const name = m.name ?? m.handle.slice(m.handle.indexOf(':') + 1)
    const path = m.place?.kind === 'host' || m.place?.kind === 'machine' ? text(answer?.path) : undefined
    const id = text(answer?.id)
    const started = answer && ('commit' in answer || 'base_layer' in answer) ? (text(answer.commit) ?? text(answer.base_layer) ?? null) : undefined
    const place = withMachine(m.place)
    return {
      ...base, kind: 'mount',
      ...(m.project ?? real(receipt.project) ? { project: m.project ?? real(receipt.project) } : {}),
      ...(m.branch ? { branch: m.branch } : {}),
      ...(started !== undefined ? { base: started } : {}),
      workspace: { handle: m.handle, ...(id ? { id } : {}), name, ...(path ? { path } : {}) },
      ...(place ? { place } : {}),
    }
  }
  if (receipt.operation === 'workspace.unmount') {
    const handle = real(argv[2])
    if (!handle || handle.indexOf(':') <= 0) return undefined
    const place = withMachine(placeOfHandle(handle, options.hostMachine))
    return { ...base, kind: 'unmount', workspace: { handle, name: handle.slice(handle.indexOf(':') + 1) }, ...(place ? { place } : {}) }
  }
  // branch fork <project> <name> [from] [--at C]
  const { p, o } = words(argv)
  const project = real(p[0]), branch = text(answer?.branch) ?? real(p[1])
  if (!branch) return undefined
  const commit = text(answer?.commit) ?? null
  return {
    ...base, kind: 'fork', ...(project ? { project } : {}), branch,
    from: { branch: real(p[2]) ?? 'main', commit: real(o.at) ?? null },
    ...(commit ? { base: commit } : {}),
  }
}

/**
 * The receipt target a call names by its words alone (spec §5): a Workspace
 * call's handle (argv word 3, else the trace context's Workspace) and the place
 * that handle names; a Sandbox call's place; a project or Branch call's project
 * and Branch. Undefined when the call names none of these. The Workspace id and
 * a Sandbox's machine are filled later from the session's events ({@link completeTarget}).
 */
export function targetOfCall(operation: string, argv: readonly string[] | undefined, contextWs: string | undefined, hostMachine: string): ReceiptTarget | undefined {
  const w = Array.isArray(argv) && argv.length >= 2 ? argv : operation.split('.')
  const family = operation.split('.')[0]
  const { p, o } = words(w)
  let target: ReceiptTarget | undefined
  if (operation === 'workspace.mount') {
    const m = mountOf(w, undefined, hostMachine)
    target = { ...(m.handle ? { workspace: m.handle } : {}), ...(m.place ? { place: m.place } : {}), ...(m.project ? { project: m.project } : {}), ...(m.branch ? { branch: m.branch } : {}) }
  } else if (family === 'workspace') {
    if (operation === 'workspace.list') {
      const sandbox = real(o.sandbox)
      target = sandbox ? { place: sandbox === 'host' ? { kind: 'host', machine: hostMachine, sandbox } : { kind: 'sandbox', sandbox } } : undefined
    } else {
      const named = real(p[0])
      const handle = named && named.indexOf(':') > 0 ? named : contextWs
      const place = placeOfHandle(handle, hostMachine)
      target = handle ? { workspace: handle, ...(place ? { place } : {}) } : undefined
    }
  } else if (family === 'sandbox') {
    if (operation !== 'sandbox.list') {
      const sandbox = real(p[0])
      const machine = real(o.machine)
      if (sandbox) target = { place: sandbox === 'host' ? { kind: 'host', machine: hostMachine, sandbox } : { kind: 'sandbox', sandbox, ...(machine ? { machine } : {}) } }
    }
  } else if (family === 'branch' || family === 'file' || family === 'commit') {
    const project = real(p[0])
    const branch = operation === 'branch.list' ? undefined : real(p[1])
    target = project ? { project, ...(branch ? { branch } : {}) } : undefined
  } else if (family === 'project') {
    const project = operation === 'project.list' ? undefined : real(p[0])
    target = project && project.includes('/') ? { project } : undefined
  }
  return target && Object.keys(target).length ? target : undefined
}

/** The session's latest successful `mount` of `handle` at or before `at`. */
export function latestMount(events: readonly BindingEvent[], handle: string, at: number): BindingEvent | undefined {
  let found: BindingEvent | undefined
  for (const e of events) {
    if (e.kind !== 'mount' || e.outcome === 'refused' || e.workspace?.handle !== handle || e.at > at) continue
    if (!found || e.at >= found.at) found = e
  }
  return found
}

/**
 * A target completed from the session's events: a Workspace call gets the
 * Workspace id, place, project and Branch of the latest mount of its handle at
 * or before `at`; a Sandbox call (and a mount, which makes a new Workspace) gets
 * the machine of the latest mount in that Sandbox. What the words named stays;
 * nothing is guessed.
 */
export function completeTarget(target: ReceiptTarget | undefined, events: readonly BindingEvent[], at: number, operation?: string): ReceiptTarget | undefined {
  if (!target || !events.length) return target
  const out: ReceiptTarget = { ...target, ...(target.place ? { place: { ...target.place } } : {}) }
  // A mount makes a new Workspace: an earlier mount of the same handle is not it (only its Sandbox's machine carries over).
  if (out.workspace && operation !== 'workspace.mount') {
    const mount = latestMount(events, out.workspace, at)
    if (mount) {
      if (!out.workspaceId && mount.workspace?.id) out.workspaceId = mount.workspace.id
      if (mount.place && (!out.place || (out.place.sandbox === mount.place.sandbox && out.place.kind === mount.place.kind))) out.place = { ...mount.place, ...out.place, ...(mount.place.machine && !out.place?.machine ? { machine: mount.place.machine } : {}) }
      if (!out.project && mount.project) out.project = mount.project
      if (!out.branch && mount.branch) out.branch = mount.branch
    }
  }
  if (out.place?.kind === 'sandbox' && out.place.sandbox && !out.place.machine) {
    let machine: string | undefined, when = -Infinity
    for (const e of events) if (e.kind === 'mount' && e.place?.sandbox === out.place.sandbox && e.place.machine && e.at <= at && e.at >= when) { machine = e.place.machine; when = e.at }
    if (machine) out.place.machine = machine
  }
  return out
}

/** An event as it travels in the session store: machine-local Workspace paths become `<local path>`. */
export function portableEvent(event: BindingEvent): BindingEvent {
  if (!event.workspace?.path) return event
  return { ...event, workspace: { ...event.workspace, path: '<local path>' } }
}

/** One parsed events file: events in order (deduplicated by id, the first kept), the marker's dropped count, and unreadable lines. */
export function parseBindings(text: string): { events: BindingEvent[], dropped: number, skipped: number } {
  const events: BindingEvent[] = []
  const seen = new Set<string>()
  let dropped = 0, skipped = 0
  for (const line of text.split('\n')) {
    if (!line) continue
    let row: any
    try { row = JSON.parse(line) } catch { skipped++; continue }
    if (row && typeof row === 'object' && row[BINDINGS_MARKER]) { dropped = Math.max(dropped, Number(row[BINDINGS_MARKER]?.dropped) || 0); continue }
    if (!isBindingEvent(row)) { skipped++; continue }
    if (seen.has(row.id)) continue
    seen.add(row.id)
    events.push(row)
  }
  return { events, dropped, skipped }
}

const KINDS: ReadonlySet<string> = new Set(['bind', 'mount', 'unmount', 'fork', 'rebind', 'close'])
/** Whether a parsed line is a binding event this build reads. */
export function isBindingEvent(row: any): row is BindingEvent {
  return !!row && typeof row === 'object' && !Array.isArray(row) && row.v === 1 && typeof row.id === 'string' && !!row.id
    && Number.isFinite(row.at) && typeof row.sessionId === 'string' && KINDS.has(row.kind)
}

/** The session's own Workspace as its events say: what `Binding` (state.json) must equal. */
export interface OwnBinding {
  project?: string
  branch?: string
  sandbox?: string
  ws?: string
  machine?: string
  base?: string | null
  state?: 'bound' | 'closed' | 'failed'
}

/**
 * Fold a session's events for its own Workspace (`own: true`) up to `until`
 * (ms): a bind or a mount makes it bound; a mount names the Workspace, its
 * Sandbox, machine and Branch, and its base when none is kept; an unmount drops
 * the handle (`failed` leaves the binding failed); a rebind moves to a new
 * Branch with no Workspace yet; a close closes it. Interrupts drop handles
 * without an event, so the fold matches `Binding` across bind, mount, remount,
 * restore and close (the spec's §4 check), not across an interrupt.
 */
export function foldOwn(events: readonly BindingEvent[], until = Infinity): OwnBinding {
  const out: OwnBinding = {}
  for (const e of events) {
    if (e.at > until || !e.own) continue
    switch (e.kind) {
      case 'bind':
        if (e.project) out.project = e.project
        if (e.branch) out.branch = e.branch
        out.state = 'bound'
        break
      case 'mount':
        if (e.outcome === 'refused') break
        if (e.project) out.project = e.project
        if (e.branch) out.branch = e.branch
        if (e.workspace) out.ws = e.workspace.handle
        if (e.place?.sandbox) out.sandbox = e.place.sandbox
        if (e.place?.machine) out.machine = e.place.machine
        if (out.base === undefined && e.base !== undefined) out.base = e.base
        out.state = 'bound'
        break
      case 'unmount':
        if (!e.workspace || e.workspace.handle === out.ws) delete out.ws
        if (e.reason === 'failed') out.state = 'failed'
        break
      case 'rebind':
        if (e.branch) out.branch = e.branch
        delete out.ws
        delete out.base
        out.state = 'closed'
        break
      case 'close':
        delete out.ws
        out.state = 'closed'
        break
      case 'fork':
        break
    }
  }
  return out
}

/** One mount of a Workspace, from its `mount` event to the event that ended it. */
export interface FoldedWorkspace {
  handle: string
  id?: string
  name: string
  place?: BindingPlace
  project?: string
  branch?: string
  base?: string | null
  sessionId: string
  own?: true
  /** ms since the epoch. */
  mountedAt: number
  /** When an unmount or close ended it, ms since the epoch; absent while mounted. */
  unmountedAt?: number
  reason?: BindingReason
  mount: BindingEvent
}

/**
 * Every Workspace mount the events record up to `until` (ms), oldest first:
 * each `mount` opens one, the next `unmount` of its handle (or a `close` of an
 * own Workspace's session) ends it. A handle reused after its Sandbox is gone
 * is a new entry. `open` keeps only those still mounted at `until`.
 */
export function foldWorkspaces(events: readonly BindingEvent[], until = Infinity, options: { open?: boolean } = {}): FoldedWorkspace[] {
  const sorted = [...events].filter((e) => e.at <= until).sort((a, b) => a.at - b.at)
  const out: FoldedWorkspace[] = []
  const openOf = new Map<string, FoldedWorkspace>()
  for (const e of sorted) {
    if (e.kind === 'mount' && e.workspace && e.outcome !== 'refused') {
      const previous = openOf.get(e.workspace.handle)
      if (previous && previous.unmountedAt === undefined) { previous.unmountedAt = e.at; previous.reason = 'remount' }
      const ws: FoldedWorkspace = {
        handle: e.workspace.handle, name: e.workspace.name, sessionId: e.sessionId, mountedAt: e.at, mount: e,
        ...(e.workspace.id ? { id: e.workspace.id } : {}), ...(e.place ? { place: e.place } : {}),
        ...(e.project ? { project: e.project } : {}), ...(e.branch ? { branch: e.branch } : {}),
        ...(e.base !== undefined ? { base: e.base } : {}), ...(e.own ? { own: true as const } : {}),
      }
      out.push(ws)
      openOf.set(ws.handle, ws)
    } else if (e.kind === 'unmount' && e.workspace) {
      const ws = openOf.get(e.workspace.handle)
      if (ws && ws.unmountedAt === undefined) { ws.unmountedAt = e.at; if (e.reason) ws.reason = e.reason }
    } else if (e.kind === 'close') {
      for (const ws of openOf.values()) if (ws.own && ws.sessionId === e.sessionId && ws.unmountedAt === undefined) { ws.unmountedAt = e.at; ws.reason = e.reason ?? 'user' }
    }
  }
  return options.open ? out.filter((ws) => ws.unmountedAt === undefined) : out
}

/** The operation a receipt-shaped call names, for callers holding only words. */
export const operationOfWords = opOf
