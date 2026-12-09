/**
 * LayerFS's `tree`, `doctor` and `verify` answers (layerfs-project#227 §3,
 * LayerFS #896, #902, #897) as the Doctor page and its host route share them,
 * and the refusal fix lines other pages run. Shapes follow the answers as
 * they come (test/fixtures/doctor-examples.json holds real ones). Pure: no I/O.
 */

// ---------------------------------------------------------------- nodes

/** What a node is (§1.1). Each node names itself by its kind word (`{ "machine": "docker", … }`) and carries `id`, `<kind>:<name>`. */
export type Kind = 'home' | 'machine' | 'worker' | 'sandbox' | 'daemon' | 'workspace' | 'store' | 'store_reach' | 'project' | 'bucket'
export const KINDS: readonly Kind[] = ['home', 'machine', 'worker', 'sandbox', 'daemon', 'workspace', 'store', 'store_reach', 'project', 'bucket']

/** The child lists a node may carry, by the kind they hold, in the answers' order. */
export const LISTS: Readonly<Record<string, Kind>> = {
  machines: 'machine', workers: 'worker', sandboxes: 'sandbox', daemons: 'daemon', workspaces: 'workspace',
  stores: 'store', store_reaches: 'store_reach', projects: 'project', buckets: 'bucket',
}

/** A node's own verdict and the rollup of its subtree. */
export type Status = 'ok' | 'notice' | 'warning' | 'error' | 'not_checked'
/** From worst (§4): error, warning, not_checked, notice, ok. */
export const WORST_FIRST: readonly Status[] = ['error', 'warning', 'not_checked', 'notice', 'ok']
export const isStatus = (v: unknown): v is Status => typeof v === 'string' && (WORST_FIRST as readonly string[]).includes(v)
/** The worse of two statuses; null stands for no verdict and loses to any. */
export const worse = (a: Status | null, b: Status | null): Status | null =>
  a === null ? b : b === null ? a : WORST_FIRST.indexOf(a) <= WORST_FIRST.indexOf(b) ? a : b

/** How much a remedy step changes (§2.4). */
export type Safety = 'read' | 'safe' | 'disruptive' | 'destructive'
export const SAFETIES: readonly Safety[] = ['read', 'safe', 'disruptive', 'destructive']
/** Whether a remedy of this safety confirms in place first: disruptive, destructive, and any word this page does not know. */
export const confirms = (safety: Safety | string): boolean => safety !== 'read' && safety !== 'safe'

/** One step of a remedy: a call of the call table (`store.repair-mount-holders`) and its arguments by the table's names. */
export interface RemedyStep { call: string, args: Record<string, unknown>, argv?: string[] | null, safety: Safety }
export interface Remedy { id: string, steps: RemedyStep[], safety: Safety, impact: string, proven_by?: string }

const SAFETY_RANK: Record<string, number> = { read: 0, safe: 1, disruptive: 2, destructive: 3 }
/**
 * A remedy's safety as the page and the host gate it: the worst of its own
 * word and its steps' (DESIGN-doctor §5), so a step worse than its remedy
 * still confirms. A missing word, or one this page does not know, counts as
 * destructive: the gate never opens on a word it cannot read.
 */
export function safetyOf(remedy: Pick<Remedy, 'safety' | 'steps'>): Safety {
  const steps = Array.isArray(remedy?.steps) ? remedy.steps : []
  let worst = SAFETY_RANK[remedy?.safety] ?? 3
  for (const s of steps) worst = Math.max(worst, SAFETY_RANK[s?.safety] ?? 3)
  return SAFETIES[worst]
}

/** `{ <kind>: name, status }`: the dependency that blocked a node. */
export type BlockedBy = Record<string, string>
/** Why a node was not checked when nothing blocked it. */
export type Reason = 'timeout' | 'busy' | 'lost' | 'incomplete' | 'cancelled' | string

/** One node of a tree or doctor answer. Lists hold more nodes; `<list>_count` counts a list cut at 20. */
export interface Node {
  id?: string
  status?: Status
  rollup?: { status: Status } & Partial<Record<Status, number>>
  check?: string | null
  message?: string | null
  evidence?: unknown
  remedy?: Remedy | null
  no_fix_reason?: string | null
  blocked_by?: BlockedBy | null
  reason?: Reason | null
  state?: string | null
  observed_at?: string
  took_ms?: number
  more?: boolean | null
  [key: string]: unknown
}

/** A node's id: its `id`, else built from its kind word (the home's is `home`). */
export function idOf(node: unknown): string | null {
  if (!node || typeof node !== 'object') return null
  const n = node as Record<string, unknown>
  if (typeof n.id === 'string' && n.id) return n.id
  for (const kind of KINDS) if (kind !== 'home' && typeof n[kind] === 'string' && n[kind]) return `${kind}:${n[kind] as string}`
  return null
}

/** An id's kind and name (names never hold `:`, `/` or `@`, so the first `:` splits it, §1.1). */
export function parseId(id: string): { kind: Kind, name: string } | null {
  if (id === 'home') return { kind: 'home', name: '' }
  const at = id.indexOf(':')
  const kind = id.slice(0, at) as Kind
  return at > 0 && KINDS.includes(kind) ? { kind, name: id.slice(at + 1) } : null
}

/** A node's child lists, as `[list, kind, nodes]`, in the answers' order. */
export function listsOf(node: Node | null | undefined): Array<[string, Kind, Node[]]> {
  const out: Array<[string, Kind, Node[]]> = []
  for (const [list, kind] of Object.entries(LISTS)) {
    const v = node?.[list]
    if (Array.isArray(v)) out.push([list, kind, v.filter((x): x is Node => !!x && typeof x === 'object')])
  }
  return out
}

/** Every node of an answer, parents first, with its parent's id. */
export function nodesOf(root: Node, parent: string | null = null, into: Array<{ id: string, parent: string | null, node: Node }> = []): Array<{ id: string, parent: string | null, node: Node }> {
  const id = idOf(root) ?? (parent === null ? 'home' : null)
  if (!id) return into
  into.push({ id, parent, node: root })
  for (const [, , list] of listsOf(root)) for (const child of list) nodesOf(child, id, into)
  return into
}

// ---------------------------------------------------------------- the calls

/** The family whose calls act on a kind (a bucket's are `backup`). Workers, daemons and Store reaches have none: their parent's `--full` checks them. */
const FAMILY: Partial<Record<Kind, string>> = { home: 'home', machine: 'machine', store: 'store', sandbox: 'sandbox', workspace: 'workspace', project: 'project', bucket: 'backup' }
/** The doctors that take `--full` (a project, a Workspace and a bucket have nothing under them). */
const TAKES_FULL: readonly Kind[] = ['home', 'machine', 'store', 'sandbox']

/** Whether a kind has a doctor of its own. */
export const hasDoctor = (kind: Kind): boolean => !!FAMILY[kind]

/**
 * The CLI words of a doctor call: always the long form (`--detail`), every
 * level below (`--full`) where the call takes it, and progress where it
 * reports it (not `backup doctor`). Null for a kind without a doctor or a missing name.
 */
export function doctorArgv(kind: Kind, name?: string | null): string[] | null {
  const family = FAMILY[kind]
  if (!family || (kind === 'home') !== !name) return null
  return [family, 'doctor', '--detail', ...(TAKES_FULL.includes(kind) ? ['--full'] : []), ...(kind === 'bucket' ? [] : ['--progress']), ...(kind === 'home' ? [] : ['--', name!])]
}

/** The places that have a `tree` call: a machine, a Store, a Sandbox. */
export const TREE_KINDS: readonly Kind[] = ['machine', 'store', 'sandbox']
export function treeArgv(kind: Kind, name: string): string[] | null {
  return TREE_KINDS.includes(kind) && name ? [kind, 'tree', '--full', '--detail', '--', name] : null
}

/** What Verify data audits: a Store, or one project. */
export type VerifyKind = 'store' | 'project'
export function verifyArgv(kind: VerifyKind, name: string): string[] | null {
  if (kind === 'store' ? !/^[^/:@]+$/.test(name) : !/^[^/:@]+\/[^/:@]+$/.test(name)) return null
  return [kind, 'verify', '--progress', '--', name]
}

/**
 * Whether a call table has what the Doctor page reads: the tree, doctor and
 * verify calls of LayerFS #896/#897 (`machine tree` and `store verify` stand
 * for them). An older 2.0 table has `home get --with tree` but not these.
 */
export function hasDoctorCalls(calls: readonly unknown[] | null | undefined): boolean {
  const has = (family: string, call: string) => (calls ?? []).some((c) => !!c && typeof c === 'object' && (c as { family?: unknown }).family === family && (c as { call?: unknown }).call === call)
  return has('machine', 'tree') && has('store', 'verify') && has('workspace', 'doctor')
}

/** The place whose doctor checks a node again after a remedy: itself when it has a doctor, else the nearest above it that has one. */
export function doctorTargetOf(id: string, parentOf: (id: string) => string | null): { kind: Kind, name: string | null } | null {
  for (let at: string | null = id; at; at = parentOf(at)) {
    const p = parseId(at)
    if (p && hasDoctor(p.kind)) return { kind: p.kind, name: p.kind === 'home' ? null : p.name }
  }
  return null
}

// ---------------------------------------------------------------- verify

export interface VerifyLayer { layer: string, status: Status, problems?: number, reason?: string }
export interface VerifyProblem { layer: string, check: string, object?: string, message: string, reached_by?: Array<{ project: string, branch: string }> | null, reached_by_count?: number, live?: boolean }
/** `store verify` / `project verify` (§3.3). */
export interface VerifyAnswer {
  store: string
  project?: string
  engine: string
  status: Status
  scanned?: Record<string, number>
  layers: VerifyLayer[]
  problems: VerifyProblem[]
  problems_count: number
}
export const isVerifyAnswer = (v: any): v is VerifyAnswer => !!v && typeof v === 'object' && typeof v.store === 'string' && Array.isArray(v.layers) && Array.isArray(v.problems)

// ---------------------------------------------------------------- fixes

/** One LayerFS call of a fix line. */
export interface FixStep { family: string, call: string, args: string[] }

/**
 * A refusal fix line other pages may run behind one button:
 *   restart  `layerfs machine stop M && layerfs machine start M` (a worker that does not answer)
 *   start    `layerfs machine start M` (also an outdated worker since LayerFS a450128120: replaced in place, its Sandboxes kept)
 *   delete   `layerfs project delete S/P`
 *   backup   `layerfs backup create S B` (a Store whose backup is behind)
 * Anything else stays text to copy: a command with an option is never run, so
 * the page never runs a `--force` (an outdated worker with Sandboxes on it).
 */
export interface Fix { kind: 'restart' | 'start' | 'delete' | 'backup', steps: FixStep[] }

const WORD = /^[A-Za-z0-9][\w.:/-]*$/

/**
 * One command of a fix line as a LayerFS call, or null when it is not one
 * (`open -a Docker`), takes an option (`--force`), or is not plain words.
 */
function stepOf(command: string): FixStep | null {
  const words = command.trim().split(/\s+/)
  if (words.length < 4 || words[0] !== 'layerfs') return null
  const [, family, call, ...args] = words
  if (!/^[a-z]+$/.test(family!) || !/^[a-z][a-z-]*$/.test(call!)) return null
  if (!args.every((a) => WORD.test(a))) return null
  return { family: family!, call: call!.replaceAll('-', '_'), args }
}

/**
 * A finding's `fix` (one runnable shell line; two commands joined with `&&`)
 * as a fix on the allow list, or null. The whole line must be on the list:
 * a line with one more command, an option or another call is never run in part.
 */
export function parseFix(line: string | null | undefined): Fix | null {
  if (typeof line !== 'string' || !line.trim() || line.length > 512) return null
  const steps = line.split('&&').map(stepOf)
  if (steps.some((s) => !s)) return null
  const [a, b] = steps as FixStep[]
  const is = (s: FixStep | undefined, family: string, call: string, n: number) => !!s && s.family === family && s.call === call && s.args.length === n
  if (steps.length === 2 && is(a, 'machine', 'stop', 1) && is(b, 'machine', 'start', 1) && a!.args[0] === b!.args[0]) return { kind: 'restart', steps: [a!, b!] }
  if (steps.length !== 1) return null
  if (is(a, 'machine', 'start', 1)) return { kind: 'start', steps: [a!] }
  if (is(a, 'project', 'delete', 1) && /^[^/]+\/[^/]+$/.test(a!.args[0]!)) return { kind: 'delete', steps: [a!] }
  if (is(a, 'backup', 'create', 2)) return { kind: 'backup', steps: [a!] }
  return null
}

/**
 * A refusal's `fix` line the plugin can run behind one button (UI rule: the fix
 * line becomes the one action), or null when it stays a tip to copy. Exactly
 * these lines, nothing in part:
 *   start / stop / restart  `layerfs machine start M`, `… stop M`, `… stop M && … start M`
 *   prune     `layerfs machine prune M --unused`
 *   compact   `layerfs store compact S`
 *   delete    `layerfs project delete S/P`
 *   backup    `layerfs backup create S B`
 *   homeInit  `layerfs home init`
 *   doctor    `layerfs machine doctor M` (the built-in docker whose record has no vm_name): runs that doctor
 *   removeMachine  `layerfs machine remove M` (a record with no vm_name: only its record goes; a built-in comes back fresh)
 *   removeStore    `layerfs store remove S` (a Store record LayerFS cannot place, no `kind`: records only)
 *   removeSandbox  `layerfs sandbox remove B` (a broken Sandbox, an `lfs-` one included: LayerFS's remove)
 *   connection  `layerfs store connect S <url> …` (a PostgreSQL Store whose saved address,
 *             user or password needs changing): opens the Edit connection dialog for S; the
 *             page never fills a password in for the person
 *   attach    `layerfs store attach S --machine M` (a PostgreSQL Store's Sandbox on a machine
 *             not attached to it): attaches M, which checks the database from there
 *   connectBucket  `layerfs backup connect <name> <url> --access-key <key> --key-stdin` (a bucket
 *             whose key was refused or whose record has none, V21-4): opens the Connect dialog
 *             with the name and URL; connecting again with the same URL rotates the key
 *             (spec v21 `rotated`), the person types the key there
 * Any other option (`--force`, `--mount …`) or command keeps it a tip.
 */
export type RunnableFix =
  | { kind: 'start' | 'stop' | 'restart' | 'prune' | 'doctor' | 'removeMachine', machine: string }
  | { kind: 'compact' | 'removeStore', store: string }
  | { kind: 'upgrade', store: string }
  | { kind: 'removeSandbox', sandbox: string }
  | { kind: 'delete', project: string }
  | { kind: 'backup', store: string, bucket: string }
  | { kind: 'homeInit' }
  | { kind: 'connection', store: string }
  | { kind: 'attach', store: string, machine: string }
  | { kind: 'connectBucket', bucket: string, url: string }
  | { kind: 'chain', steps: ChainStep[] }

/**
 * One step of a fix chain: a single-command fix that is a host call (no dialog).
 * A chain is LayerFS's multi-command fix (`layerfs store remove S && layerfs
 * machine remove M`, a record with no vm_name and a Store on it): the page runs
 * it step by step behind one confirm press, one attempt per step, and stops at
 * the first refusal (UI pass 3 R FAIL 1).
 */
export type ChainStep = Extract<RunnableFix, { kind: 'start' | 'stop' | 'restart' | 'prune' | 'removeMachine' | 'compact' | 'removeStore' | 'removeSandbox' | 'delete' | 'backup' }>
const CHAIN_KINDS = new Set(['start', 'stop', 'prune', 'removeMachine', 'compact', 'removeStore', 'removeSandbox', 'delete', 'backup'])
/** The most steps a chain the page runs may have; a longer line stays a tip to copy. */
const CHAIN_MOST = 4

/** A fix line of two or more commands, each a step the page runs, as a chain; else null. */
export function chainFix(line: string | null | undefined): Extract<RunnableFix, { kind: 'chain' }> | null {
  if (typeof line !== 'string' || line.length > 512 || !line.includes('&&')) return null
  const parts = line.split('&&').map((c) => c.trim())
  if (parts.length < 2 || parts.length > CHAIN_MOST || parts.some((c) => !c)) return null
  const steps: ChainStep[] = []
  for (const part of parts) {
    const step = runnableFix(part)
    if (!step || !CHAIN_KINDS.has(step.kind)) return null
    steps.push(step as ChainStep)
  }
  return { kind: 'chain', steps }
}

/** Whether a fix removes something (its press asks a second, confirming press). */
export const removesSomething = (fix: RunnableFix): boolean =>
  fix.kind === 'chain' ? fix.steps.some(removesSomething)
    : fix.kind === 'delete' || fix.kind === 'prune' || fix.kind === 'removeMachine' || fix.kind === 'removeStore' || fix.kind === 'removeSandbox'

/**
 * The name a chain's confirm asks to be typed (review FAIL-1): the target of its
 * first step that removes data (a Store with its projects, or a project), as the
 * standalone Store Remove asks; null when no step removes data (one confirm press).
 */
export const typedNameOf = (fix: RunnableFix | null | undefined): string | null => {
  if (fix?.kind !== 'chain') return null
  const step = fix.steps.find((s) => s.kind === 'removeStore' || s.kind === 'delete')
  return step?.kind === 'removeStore' ? step.store : step?.kind === 'delete' ? step.project : null
}

/** The machine a fix's last step removes (`… && layerfs machine remove M`), or null. */
export const removesMachine = (fix: RunnableFix | null | undefined): string | null => {
  const last = fix?.kind === 'chain' ? fix.steps[fix.steps.length - 1] : fix
  return last?.kind === 'removeMachine' ? last.machine : null
}

/**
 * A shell line's words, with '…' and "…" quoting and backslash escapes undone
 * (LayerFS shell-quotes a fix's names and URLs); null when a quote is left open.
 */
export function shellWords(line: string): string[] | null {
  const out: string[] = []
  let word: string | null = null
  let quote: '"' | "'" | null = null
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!
    if (quote === "'") { if (c === "'") quote = null; else word = (word ?? '') + c; continue }
    if (quote === '"') {
      if (c === '"') quote = null
      else if (c === '\\' && i + 1 < line.length && '"\\$`'.includes(line[i + 1]!)) word = (word ?? '') + line[++i]
      else word = (word ?? '') + c
      continue
    }
    if (/\s/.test(c)) { if (word !== null) out.push(word); word = null; continue }
    if (word === null) word = ''
    if (c === "'" || c === '"') quote = c
    else if (c === '\\' && i + 1 < line.length) word = (word ?? '') + line[++i]
    else word = (word ?? '') + c
  }
  if (quote) return null
  if (word !== null) out.push(word)
  return out
}

/** LayerFS's credentials fix for a bucket (V21-4): `layerfs backup connect <name> <url> --access-key <key> --key-stdin`, its bucket and URL. */
export function connectBucketFix(line: string | null | undefined): { bucket: string, url: string } | null {
  if (typeof line !== 'string' || line.length > 512 || line.includes('&&')) return null
  const w = shellWords(line.trim())
  if (!w || w.length !== 8 || w[0] !== 'layerfs' || w[1] !== 'backup' || w[2] !== 'connect') return null
  if (w[5] !== '--access-key' || w[7] !== '--key-stdin' || !WORD.test(w[3]!) || !/^(https?:\/\/|r2:\/\/)\S+$/.test(w[4]!)) return null
  return { bucket: w[3]!, url: w[4]! }
}

export function runnableFix(line: string | null | undefined): RunnableFix | null {
  if (typeof line !== 'string' || !line.trim() || line.length > 512) return null
  const connect = connectBucketFix(line)
  if (connect) return { kind: 'connectBucket', ...connect }
  const fix = parseFix(line)
  if (fix) {
    const [a] = fix.steps as [FixStep]
    if (fix.kind === 'delete') return { kind: 'delete', project: a.args[0]! }
    if (fix.kind === 'backup') return { kind: 'backup', store: a.args[0]!, bucket: a.args[1]! }
    return { kind: fix.kind, machine: a.args[0]! }
  }
  const words = line.trim().split(/\s+/)
  const plain = (n: number) => words.length === n && words.slice(3).every((w) => WORD.test(w) && !w.startsWith('-'))
  if (words.join(' ') === 'layerfs home init') return { kind: 'homeInit' }
  if (words[0] !== 'layerfs') return null
  // a PostgreSQL Store's connection to change (its address, user or password): the Edit connection dialog, never a filled-in password
  if (words[1] === 'store' && words[2] === 'connect' && words.length >= 5 && !line.includes('&&') && WORD.test(words[3]!)) return { kind: 'connection', store: words[3]! }
  if (words[1] === 'store' && words[2] === 'attach' && words.length === 6 && words[4] === '--machine' && WORD.test(words[3]!) && WORD.test(words[5]!)) return { kind: 'attach', store: words[3]!, machine: words[5]! }
  if (words[1] === 'machine' && words[2] === 'doctor' && plain(4)) return { kind: 'doctor', machine: words[3]! }
  if (words[1] === 'machine' && words[2] === 'remove' && plain(4)) return { kind: 'removeMachine', machine: words[3]! }
  if (words[1] === 'machine' && words[2] === 'stop' && plain(4)) return { kind: 'stop', machine: words[3]! }
  if (words[1] === 'store' && words[2] === 'compact' && plain(4)) return { kind: 'compact', store: words[3]! }
  // an older-format Store's fix (LayerFS #804): the Store's own upgrade job
  if (words[1] === 'store' && words[2] === 'upgrade' && plain(4)) return { kind: 'upgrade', store: words[3]! }
  if (words[1] === 'store' && words[2] === 'remove' && plain(4)) return { kind: 'removeStore', store: words[3]! }
  if (words[1] === 'sandbox' && words[2] === 'remove' && plain(4)) return { kind: 'removeSandbox', sandbox: words[3]! }
  if (words[1] === 'machine' && words[2] === 'prune' && words.length === 5 && words[4] === '--unused' && WORD.test(words[3]!)) return { kind: 'prune', machine: words[3]! }
  return chainFix(line)
}

/**
 * The machine a fix line would stop by force and start again (`layerfs machine
 * stop M --force && layerfs machine start M`: an outdated worker with Sandboxes
 * on it), or null. The page shows its button off and the line to copy; nothing runs it.
 */
export function forcedRestart(line: string | null | undefined): string | null {
  const m = /^\s*layerfs\s+machine\s+stop\s+(\S+)\s+--force\s*&&\s*layerfs\s+machine\s+start\s+(\S+)\s*$/.exec(line ?? '')
  return m && m[1] === m[2] ? m[1]! : null
}

/** The fix line that starts a machine stopped on purpose (the page offers it from records, before any doctor ran). */
export const startLine = (machine: string): string => `layerfs machine start ${machine}`

/**
 * A refusal's fix line against the machines' records (UI pass 2 F1): a
 * start, stop or restart of a machine whose own record is broken stands for
 * that machine's own fix (null when it has none), never `machine start`.
 * Anything else is the line as it is.
 */
export function fleetFix(line: string, fleet: readonly { name: string, state?: string | null, fix?: string | null }[] | null | undefined): { line: string, fix: RunnableFix | null } | null {
  const fix = runnableFix(line)
  if (!fix || (fix.kind !== 'start' && fix.kind !== 'stop' && fix.kind !== 'restart')) return { line, fix }
  const m = fleet?.find((x) => x.name === fix.machine)
  if (!m || m.state !== 'broken' || m.fix === line) return { line, fix }
  return m.fix ? { line: m.fix, fix: runnableFix(m.fix) } : null
}

/** A Docker image id cut to `sha256:` and its first twelve hex digits (`sha256:0123456789ab`); anything else as it is. */
export const shortDigest = (ref: string | null | undefined): string =>
  !ref ? '' : ref.replace(/^(sha256:)?([0-9a-f]{12})[0-9a-f]{52}$/, (_, p: string | undefined, h: string) => `${p ?? ''}${h}`)

/** A fix line's commands, one per line (tips and the detail's Fix line). */
export const fixCommands = (line: string): string[] => line.split('&&').map((c) => c.trim()).filter(Boolean)

// ---------------------------------------------------------------- the records tree

/** `GET /api/doctor/tree`: `home get --with tree --detail`, records only. */
export interface TreeAnswer {
  /** When the host read it (ms). */
  at: number
  home: { home: string, state: string, version: string | null, generation: number | null, reason: string | null, fix: string | null }
  /** `machines`, `stores`, `buckets` (each cut at 20, with `<list>_count`). */
  tree: Node
}

// ---------------------------------------------------------------- runs on the wire

/** A progress line: `{ phase, done, total }`, a doctor's with the `node` that just finished. `total` 0 or null: not known yet. */
export interface Progress { phase: string, done: number, total: number | null, node?: Node }

export type RunState = 'queued' | 'running' | 'done' | 'failed' | 'stopped'
/** Why a call gave no answer: it ran out of time, was refused Busy, or its reply was lost (any other failure). */
export interface Failure { reason: 'timeout' | 'busy' | 'lost', code: string | null, message?: string }

/** One doctor call the host runs, and the `doctor-run` event's data. */
export interface DoctorRun {
  /** The caller's id for it (the page makes it, so an event never outruns its POST). */
  id: string
  kind: Kind
  name: string | null
  /** Runs started by one action share a group (the check after a remedy is `remedy:<id>`). */
  group: string | null
  state: RunState
  started: number
  ended: number | null
  /** On a `running` event: the node that just finished. */
  progress?: Progress
  /** On `done`: the doctor's answer (long form). A stopped run that answered is `done` with `stopped`. */
  answer?: Node
  stopped?: boolean
  /** On `failed`. */
  failure?: Failure
}

/** One remedy the host runs, and the `doctor-remedy` event's data. */
export interface RemedyRun {
  id: string
  /** The node the finding is on, and the remedy's id. */
  node: string
  remedy: string
  /** The step running now (0-based), and each step's verb. */
  step: number
  steps: string[]
  state: 'running' | 'done' | 'refused' | 'lost'
  /** On `refused`: LayerFS's refusal. */
  refusal?: { code: string, message: string }
  /** On `done`: the doctor run that checks the node again. */
  check?: string
}

/** One Verify data the host runs, and the `doctor-verify` event's data. */
export interface VerifyRun {
  id: string
  kind: VerifyKind
  name: string
  state: RunState
  started: number
  ended: number | null
  progress?: Progress
  answer?: VerifyAnswer
  /** Cancelled: the answer is the partial one, its unfinished layers `not_checked`. */
  stopped?: boolean
  failure?: Failure
}

/** `GET /api/doctor/results`: what the host holds for a page that opens or reconnects. */
export interface DoctorResults {
  /** The last outcome of each doctor call, one per target. */
  last: DoctorRun[]
  running: DoctorRun[]
  remedies: RemedyRun[]
  /** The last Verify of each target, and those that run now. */
  verifies: VerifyRun[]
}

// ---------------------------------------------------------------- verdicts across answers

/** A node's verdict from the newest answer that covered it. */
export interface Verdict { node: Node, parent: string | null, at: number }

/**
 * The newest verdict of every node across doctor answers. An answer covers
 * its root and everything under it: it replaces what older answers said about
 * that subtree, so a node a newer answer leaves out (a blocked node's
 * children) is no longer said to be what an older one said. `parentOf` adds
 * the records tree's links, for subtrees an older answer listed differently.
 */
export function verdictsOf(runs: readonly Pick<DoctorRun, 'answer' | 'ended' | 'state'>[], parentOf?: (id: string) => string | null): Map<string, Verdict> {
  const out = new Map<string, Verdict>()
  const done = runs.filter((r) => r.answer && typeof r.ended === 'number').sort((a, b) => a.ended! - b.ended!)
  for (const run of done) {
    const nodes = nodesOf(run.answer!)
    const root = nodes[0]?.id
    if (!root) continue
    const under = (id: string): boolean => {
      for (let at: string | null = id, guard = 0; at && guard < 64; guard++) {
        if (at === root) return true
        at = out.get(at)?.parent ?? parentOf?.(at) ?? null
      }
      return false
    }
    for (const id of [...out.keys()]) if (under(id)) out.delete(id)
    for (const n of nodes) {
      const parent = n.parent ?? out.get(n.id)?.parent ?? parentOf?.(n.id) ?? null
      out.set(n.id, { node: n.node, parent, at: run.ended! })
    }
  }
  return out
}

// ---------------------------------------------------------------- the Overview's count

/** An open problem the Overview counts: a node whose own status is `error` or `warning`. */
export interface DoctorFinding { id: string, check: string | null, severity: 'error' | 'warning', message: string | null }

/** What the Overview's Doctor button counts, and when the newest answer came. */
export interface DoctorCount {
  findings: DoctorFinding[]
  /** Epoch ms of the newest answer counted; null before any doctor answered. */
  at: number | null
}

/** The open problems across the doctors' last answers (`GET /api/doctor/results` `last`), each node as its newest answer says. */
export function openFindings(last: readonly DoctorRun[]): DoctorCount {
  const verdicts = verdictsOf(last.filter((r) => r.state === 'done'))
  const findings: DoctorFinding[] = []
  for (const [id, v] of verdicts) {
    const s = v.node.status
    if (s === 'error' || s === 'warning') findings.push({ id, check: v.node.check ?? null, severity: s, message: v.node.message ?? null })
  }
  const ended = last.filter((r) => r.state === 'done' && typeof r.ended === 'number').map((r) => r.ended!)
  return { findings, at: ended.length ? Math.max(...ended) : null }
}
