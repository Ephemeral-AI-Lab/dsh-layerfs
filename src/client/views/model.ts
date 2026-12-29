/**
 * Pure model of the conversation views (docs/specs/conversation-views.md):
 * the root of a subagent tree, and the Sandbox map built from the session
 * binding and the agents' call log lines. No React, no host calls.
 */
import { isWrite, type CallLine, type CallLabel, type LabeledLine } from '../../shared/logs.ts'

/** The bits of a DSH session summary the views read (`ctx.sessions.list`'s `byId` rows). */
export interface SessionRow {
  title?: string
  displayTitle?: string
  sessionId?: string
  /** The direct parent (DSH's summary field; there is no `parentSessionId`). */
  parentId?: string
  origin?: 'subagent'
  running?: boolean
}

/** The project root of `sessionId`: walk subagent parents while they are known. */
export function rootOf(sessionId: string, byId: Readonly<Record<string, SessionRow | undefined>>): string {
  let id = sessionId
  const seen = new Set<string>()
  for (;;) {
    const row = byId[id]
    if (seen.has(id) || !row || row.origin !== 'subagent' || !row.parentId || !byId[row.parentId]) return id
    seen.add(id)
    id = row.parentId
  }
}

/** One agent of the tree, root first, each child after its parent. */
export interface MapAgent {
  id: string
  parent?: string
  depth: number
  running: boolean
  /** A depth-0 agent listed in this head's group instead of heading its own. */
  joins?: string
}

/** `root` and every subagent below it, in tree order. */
export function agentTree(root: string, byId: Readonly<Record<string, SessionRow | undefined>>): MapAgent[] {
  const children = new Map<string, string[]>()
  for (const [id, row] of Object.entries(byId)) {
    if (!row || row.origin !== 'subagent' || !row.parentId) continue
    const list = children.get(row.parentId) ?? []
    list.push(id)
    children.set(row.parentId, list)
  }
  const out: MapAgent[] = []
  const seen = new Set<string>()
  const walk = (id: string, depth: number, parent?: string) => {
    if (seen.has(id)) return
    seen.add(id)
    out.push({ id, depth, running: !!byId[id]?.running, ...(parent ? { parent } : {}) })
    for (const child of children.get(id) ?? []) walk(child, depth + 1, id)
  }
  walk(root, 0)
  return out
}

/** What a call names, from its canonical CLI words (family, call, positionals, then `--options`). */
export interface CallTargets {
  branch?: string
  /** `<sandbox>:<name>`. */
  ws?: string
  sandbox?: string
  machine?: string
}

function split(argv: readonly string[]): { positionals: string[], options: Record<string, string | true> } {
  const positionals: string[] = []
  const options: Record<string, string | true> = {}
  for (let i = 2; i < argv.length; i++) {
    const word = String(argv[i])
    if (!word.startsWith('--')) { positionals.push(word); continue }
    const equal = word.indexOf('=')
    if (equal > 0) { options[word.slice(2, equal)] = word.slice(equal + 1); continue }
    const next = argv[i + 1]
    if (next !== undefined && !String(next).startsWith('--')) { options[word.slice(2)] = String(next); i++ } else options[word.slice(2)] = true
  }
  return { positionals, options }
}

const real = (value: string | undefined) => value && !value.startsWith('<') ? value : undefined

/** The branch, workspace and sandbox a call names (see the CLI's `help --json` argument order). */
export function targetsOf(argv: readonly string[]): CallTargets {
  const family = argv[0], call = String(argv[1] ?? '').replaceAll('_', '-')
  const { positionals: p, options } = split(argv)
  const out: CallTargets = {}
  const ws = (id: string | undefined) => {
    const value = real(id)
    if (!value) return
    out.ws = value
    const colon = value.indexOf(':')
    if (colon > 0) out.sandbox = value.slice(0, colon)
  }
  switch (family) {
    case 'file':
    case 'commit':
      if (real(p[1])) out.branch = p[1]
      break
    case 'branch':
      if (['get', 'commits', 'get-commit', 'publish', 'fork', 'merge'].includes(call) && real(p[1])) out.branch = p[1]
      break
    case 'sandbox':
      // Records layout 4: `sandbox create <name> [--machine M]`; before it: `sandbox create <project> <name> [<machine>]`.
      if (call === 'create' && p.length < 2) { if (real(p[0])) out.sandbox = p[0]; if (typeof options.machine === 'string' && real(options.machine)) out.machine = options.machine }
      else if (call === 'create') { if (real(p[1])) out.sandbox = p[1]; if (real(p[2])) out.machine = p[2] }
      else if (['get', 'close', 'remove'].includes(call) && real(p[0])) out.sandbox = p[0]
      break
    case 'workspace':
      if (call === 'mount') {
        // Records layout 4: `workspace mount <project> <branch> --sandbox S | --host`; before it: `workspace mount <sandbox> <branch>`.
        const into = typeof options.sandbox === 'string' ? options.sandbox : options.host === true ? 'host' : p[0]
        if (real(into)) out.sandbox = into
        if (real(p[1])) out.branch = p[1]
        const name = typeof options.name === 'string' ? options.name : undefined
        if (out.sandbox && real(name)) out.ws = `${out.sandbox}:${name}`
      } else ws(p[0])
      break
  }
  return out
}

/** The binding fields the map reads (`session.state`). */
export interface MapBinding {
  project?: string
  branch?: string
  sandbox?: string
  ws?: string
  machine?: string
  state?: string
  executionState?: string
}

export interface MapWorkspace {
  id: string
  name: string
  branch?: string
  /** Where its latest recorded mount put it (binding events; absent for a session without them). */
  place?: 'host' | 'sandbox'
  /** LayerFS's own Workspace id, when the mount answer gave one. */
  wsId?: string
}

/**
 * One Workspace mount from the session tree's binding events
 * (docs/specs/workspace-bindings.md §6), in wall time (ms since the epoch).
 */
export interface MapMount {
  /** The handle, `<sandbox>:<name>` (`host:<name>` on this computer). */
  id: string
  wsId?: string
  place?: 'host' | 'sandbox'
  branch?: string
  sessionId: string
  own?: true
  from: number
  /** When an unmount or close ended it; absent while mounted. */
  to?: number
}
/** The Sandboxes open at `at` (a project's `/api/projects/<key>/sandboxes`, read then), as the map reads them. */
export interface LiveSandboxes {
  /** When the list was read, ms since the epoch. */
  at: number
  sandboxes: readonly { name: string, machine?: string | null, workspaces: readonly { id: string, branch?: string }[] }[]
  /** False: the list only tells which Sandboxes are closed; it adds none to the map (every Sandbox on every machine). */
  seed?: boolean
}
export interface MapSandbox {
  name: string
  machine?: string
  workspaces: MapWorkspace[]
  closed: boolean
  /** Slots held by Workspaces the map leaves out (dsh's own session Workspace), for the n/16 count. */
  reserved?: number
  /** Those Workspaces themselves: listed on the card as the machine page and `sandbox get` list them (B2 #2), off the flow. */
  own?: MapWorkspace[]
  /** What kind of place this is, when binding events say: this computer (`host`), a machine, or a Sandbox. */
  place?: 'host' | 'sandbox'
}

/**
 * dsh's own Workspace of a project session (`dsh-<id>:main`, mounted on the
 * session Branch when the session binds): it records checkpoints and answers
 * status checks, and nobody runs commands in it, so the map leaves it out.
 */
export const isSessionWorkspace = (id: string | undefined): boolean => !!id && /^dsh-[0-9a-z]{1,20}:main$/.test(id)

/** One call placed on the replay clock (seconds; `stepClock`). `at` and `ms` stay real. */
export interface MapEvent {
  id: string
  agent: string
  method: string
  outcome: string
  at: number
  ms: number
  start: number
  end: number
  /** Its step (0-based) and the step its result comes home in. */
  step?: number
  resultStep?: number
  /** One of a run of reads folded into one step: the run's first call and its size. */
  folded?: { id: string, n: number }
  branch?: string
  ws?: string
  sandbox?: string
  turn?: number
  /** A `workspace exec`'s Workspace as it ran, whatever its outcome (dsh's own Workspace included): the Workspaces tab's transcripts. */
  execWs?: string
  /** The call as CLI words (redacted), for the inspector. */
  argv: string[]
  /** The caller LayerFS recorded. */
  caller?: string
  /** The Host's structured session label, when the log carried one. */
  dsh?: CallLabel
  /** The call came from an imported receipt. */
  source?: 'receipt'
  /** The call is of the write class. */
  writes?: boolean
  /** The call's log tag, when `logs.output` may hold what it printed. */
  tag?: string
  output?: boolean
}

export interface SandboxMapModel {
  agents: MapAgent[]
  branches: string[]
  sandboxes: MapSandbox[]
  events: MapEvent[]
  /** The replay's steps (`stepClock`), each `STEP_S` long. */
  steps: MapStep[]
  /** Replay length in seconds: every step plus the tail. */
  duration: number
  /** Every Workspace mount the binding events record, oldest first; absent without events (older sessions). */
  mounts?: MapMount[]
}

/** Live shows only the Branches active this recently (wall time, ms). */
export const LIVE_BRANCH_WINDOW_MS = 5 * 60_000

/**
 * The Branches the map shows at a moment: those with a call that ended in the
 * `windowMs` before `nowMs`, those a Workspace is still mounted on (its last
 * call was not an unmount; a long build logs its exec only when it ends), and
 * those named in `keep` (the session Branch). Only calls started by replay time
 * `untilS` count, so a replay shows what was active around the playhead.
 * @param nowMs - wall-clock time, ms since the epoch (Live: now; replay: `wallAt`).
 */
export function recentBranches(model: SandboxMapModel, nowMs: number, keep: Iterable<string> = [], windowMs = LIVE_BRANCH_WINDOW_MS, untilS = Infinity): Set<string> {
  const shown = new Set(keep)
  const lastOnWs = new Map<string, MapEvent>()
  for (const e of model.events) {
    if (e.start > untilS) continue
    if (e.branch && e.at + e.ms >= nowMs - windowMs) shown.add(e.branch)
    if (e.ws) lastOnWs.set(e.ws, e)
  }
  for (const e of lastOnWs.values()) if (e.branch && e.method !== 'workspace.unmount') shown.add(e.branch)
  return shown
}

/**
 * The map with only the Branches in `shown`. Calls on the others stay on the
 * clock but lose their Branch, as a refused call on an unknown Branch does.
 */
export function onlyBranches(model: SandboxMapModel, shown: ReadonlySet<string>): SandboxMapModel {
  if (model.branches.every((b) => shown.has(b))) return model
  return {
    ...model,
    branches: model.branches.filter((b) => shown.has(b)),
    events: model.events.map((e) => { if (!e.branch || shown.has(e.branch)) return e; const { branch: _hidden, ...rest } = e; return rest }),
  }
}

/** `onlyBranches` of `recentBranches`: the map as Live (or a replay at `untilS`) shows it. */
export function recentBranchModel(model: SandboxMapModel, nowMs: number, keep: Iterable<string> = [], windowMs = LIVE_BRANCH_WINDOW_MS, untilS = Infinity): SandboxMapModel {
  return onlyBranches(model, recentBranches(model, nowMs, keep, windowMs, untilS))
}

/**
 * The wall-clock time (ms since the epoch) at replay time `t`, from the steps:
 * the playhead moves from its step's start toward the next step's, but no
 * further than the calls started by then had run, so a playhead before an
 * idle gap reads as the end of the calls before it. -Infinity before the first
 * step; after the last, the end of the last call.
 */
export function wallAt(model: Pick<SandboxMapModel, 'steps'>, t: number): number {
  const steps = model.steps ?? []
  if (!steps.length || t < 0) return -Infinity
  const k = Math.min(steps.length - 1, Math.floor(t / STEP_S))
  const frac = Math.max(0, Math.min(1, (t - k * STEP_S) / STEP_S))
  return steps[k].at + frac * (steps[k].until - steps[k].at)
}

/** Replay seconds per step at 1×: every step (a call, a wave, a run of reads) gets the same time. */
export const STEP_S = 1.2
/** A real gap longer than this (ms) before a step is marked idle on the strip; it takes no replay time. */
export const IDLE_MARK_MS = 60_000
/** Where in its step the playhead stops when stepped or scrubbed to a step: its requests have landed. */
export const STEP_LAND_S = 0.7

/** Calls that save a Branch (counted on its pill, and marked ◆ on the strip). */
export const SAVE_METHODS: ReadonlySet<string> = new Set(['workspace.commit', 'commit.create', 'branch.merge'])

/** One step of the replay: a call, a wave of calls that overlapped, or one agent's run of reads. */
export interface MapStep {
  /** When its first call started (ms since the epoch). */
  at: number
  /** How far real time reads at the end of the step: the next step's start, or the end of the calls started by then if sooner. */
  until: number
  /** Real time since the step before started (0 for the first). */
  gapMs: number
  /** Real time nothing ran before this step (0 when a call was still running). */
  idleMs: number
  /** A main agent's turn that starts here. */
  turn?: number
  /** A save (checkpoint Commit, Workspace commit, merge) starts here. */
  checkpoint?: true
}

/** Where `stepClock` puts one call. */
export interface StepCall {
  step: number
  /** Replay seconds: `step * STEP_S`. */
  start: number
  /** Replay seconds: `resultStep * STEP_S`, when its result leaves for home. */
  end: number
  /** The step its result comes home in: that of the first call that started after it ended, or the end (`steps.length`). */
  resultStep: number
  /** The call is one of a run of reads by one agent folded into one step: the run's first call (index in `flat`) and its size. */
  folded?: { first: number, n: number }
}

type ClockLine = { at: number, ms: number, argv: readonly string[], outcome?: string, writes?: boolean, dsh?: { turn?: number } }

/**
 * Step clock: the replay follows uniform steps, not time. One step per call in
 * start order, each `STEP_S` long; calls from different agents whose real
 * spans overlapped start in the same step (a wave); a run of consecutive reads
 * by one agent (no write, turn change or idle gap between them) folds into one
 * step. A call holds until the step of the first call that started after it
 * ended (or the end), so results come home in their true order. Real gaps take
 * no replay time; the steps keep them (`gapMs`, `idleMs`) for the strip.
 * The call log dates calls to the second: when every call is on a whole
 * second, a call counts as ended within the second it ended (so one agent's
 * quick calls in one second do not look like they overlapped).
 * @param flat - the map's calls (quiet polls already left out); calls that
 *   started at the same time keep their order here (log order: finish order).
 * @param main - agents whose turns mark the strip (all when absent).
 */
export function stepClock(flat: readonly { agent: string, line: ClockLine }[], main?: ReadonlySet<string>): { calls: StepCall[], steps: MapStep[] } {
  const order = flat.map((_, i) => i).sort((a, b) => flat[a].line.at - flat[b].line.at || a - b)
  const endOf = (i: number) => flat[i].line.at + Math.max(0, flat[i].line.ms)
  const res = flat.length && flat.every(({ line }) => line.at % 1000 === 0) ? 1000 : 1
  /** When a call counts as ended, at the log's resolution. */
  const endedBy = (end: number) => Math.floor(end / res) * res
  interface Unit { agent: string, members: number[], pos: number, at: number, firstEnd: number, end: number, turn?: number }
  const units: Unit[] = []
  const runOf = new Map<string, Unit>()
  order.forEach((i, pos) => {
    const { agent, line } = flat[i]
    const read = !isWrite(line)
    const turn = line.dsh?.turn
    const run = runOf.get(agent)
    if (read && run && turn === run.turn && line.at - run.end <= IDLE_MARK_MS) {
      run.members.push(i)
      run.end = Math.max(run.end, endOf(i))
      return
    }
    const unit: Unit = { agent, members: [i], pos, at: line.at, firstEnd: endedBy(endOf(i)), end: endedBy(endOf(i)), ...(turn !== undefined ? { turn } : {}) }
    units.push(unit)
    if (read) runOf.set(agent, unit)
    else runOf.delete(agent)
  })
  for (const unit of units) unit.end = endedBy(unit.end)
  // Waves: a unit joins the newest step when its agent has none there and it overlapped one that has.
  const steps: MapStep[] = []
  const unitStep: number[] = []
  const lastTurn = new Map<string, number>()
  let wave: { agents: Set<string>, end: number } | undefined
  let p = 0, ranUntil = -Infinity
  for (const unit of units) {
    if (wave && !wave.agents.has(unit.agent) && unit.at < wave.end) {
      wave.agents.add(unit.agent)
      wave.end = Math.max(wave.end, unit.firstEnd)
    } else {
      // How long nothing ran before it: the calls before it in start order, by their real spans.
      for (; p < unit.pos; p++) ranUntil = Math.max(ranUntil, endOf(order[p]))
      const prev = steps.at(-1)
      if (prev) prev.until = Math.min(unit.at, Math.max(prev.at, ranUntil))
      steps.push({ at: unit.at, until: unit.at, gapMs: prev ? unit.at - prev.at : 0, idleMs: Number.isFinite(ranUntil) ? Math.max(0, unit.at - ranUntil) : 0 })
      wave = { agents: new Set([unit.agent]), end: unit.firstEnd }
    }
    const step = steps[steps.length - 1]
    unitStep.push(steps.length - 1)
    for (const i of unit.members) {
      const { agent, line } = flat[i]
      const turn = line.dsh?.turn
      // Turn numbers only grow; a checkpoint logged late for an earlier turn marks nothing.
      if (turn !== undefined && (!main || main.has(agent)) && turn > (lastTurn.get(agent) ?? -Infinity)) {
        lastTurn.set(agent, turn)
        step.turn ??= turn
      }
      if (line.outcome === 'ok' && SAVE_METHODS.has(methodOf(line.argv))) step.checkpoint = true
    }
  }
  const last = steps.at(-1)
  if (last) { let until = last.at; for (let i = 0; i < flat.length; i++) until = Math.max(until, endOf(i)); last.until = until }
  const calls: StepCall[] = new Array(flat.length)
  units.forEach((unit, u) => {
    // The first unit that started after this one ended: units are in start order.
    let lo = u + 1, hi = units.length
    while (lo < hi) { const mid = (lo + hi) >> 1; if (units[mid].at < unit.end) lo = mid + 1; else hi = mid }
    const step = unitStep[u]
    const resultStep = Math.max(step + 1, lo < units.length ? unitStep[lo] : steps.length)
    const folded = unit.members.length > 1 ? { first: unit.members[0], n: unit.members.length } : undefined
    for (const i of unit.members) calls[i] = { step, start: step * STEP_S, end: resultStep * STEP_S, resultStep, ...(folded ? { folded } : {}) }
  })
  return { calls, steps }
}

/**
 * The step the playhead is in at replay time `t` (0-based), or `n` once it is
 * past the last step (at rest, the end).
 */
export function stepIndex(t: number, n: number): number {
  if (n <= 0) return 0
  if (t >= n * STEP_S) return n
  return Math.max(0, Math.floor(t / STEP_S))
}

/**
 * Where ← (`dir` -1) and → (+1) move the playhead from `t` on `n` steps: to the
 * landed moment of the step before or after (→ lands the current step first
 * when its requests are still on their way), past the last step to the end.
 */
export function stepTarget(t: number, n: number, dir: -1 | 1): number {
  if (n <= 0) return 0
  const k = stepIndex(t, n)
  const land = (i: number) => i * STEP_S + STEP_LAND_S
  if (dir > 0) {
    if (k < n && t < land(k) - 1e-6) return land(k)
    return k + 1 >= n ? n * STEP_S + TAIL_S : land(k + 1)
  }
  return land(Math.max(0, Math.min(n, k) - 1))
}

const methodOf = (argv: readonly string[]) => `${argv[0] ?? '?'}.${String(argv[1] ?? '?').replaceAll('_', '-')}`

/** Reads that only poll state (this plugin's own pages and checks among them); kept out of the map so the wires show work. */
const QUIET = new Set(['project.get', 'branch.get', 'file.list', 'file.stat', 'workspace.list', 'workspace.status', 'sandbox.list', 'sandbox.get', 'machine.list', 'machine.get', 'store.get', 'store.list', 'project.list', 'branch.list'])

/** True for a call the map leaves out (a state poll), so the page need not keep it. */
export const isQuietCall = (line: Pick<CallLine, 'argv'>): boolean => QUIET.has(methodOf(line.argv))

const callKey = (line: CallLine) => `${line.tag ?? ''}|${line.at}|${line.argv.join('\u0000')}`

/**
 * An agent's kept lines with a newer page merged in: no duplicates (a refresh
 * re-reads a window that overlaps what is kept), newest first, at most `keep`;
 * `kept` itself when the page adds nothing.
 */
export function mergeCalls<L extends CallLine>(kept: readonly L[], fresh: readonly L[], keep: number): L[] {
  const known = new Set(kept.map(callKey))
  // Nothing new: the same array, so the page knows nothing changed and draws nothing again.
  if (fresh.every((line) => known.has(callKey(line)))) return kept as L[]
  const seen = new Set<string>(), out: L[] = []
  for (const line of [...fresh, ...kept]) {
    const key = callKey(line)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(line)
  }
  out.sort((a, b) => b.at - a.at)
  return out.length > keep ? out.slice(0, keep) : out
}

/**
 * The Sandbox map: agents, the branches and sandboxes they touched and their
 * calls on the replay clock.
 * @param agents - `agentTree` of the root.
 * @param binding - the root's binding (its branch and workspace are always shown).
 * @param calls - each agent's call log lines, newest first (`mergeCalls`; distinct times may come in any order).
 * @param live - the Sandboxes open now, when known: they and their workspaces
 *   are always shown (unless `seed` is false), and a Sandbox the calls name
 *   that is not among them is closed, unless a call on it is newer than the list.
 */
export function buildSandboxMap(agents: MapAgent[], binding: MapBinding | null, calls: Readonly<Record<string, readonly LabeledLine[]>>, live?: LiveSandboxes): SandboxMapModel {
  const branches = new Set<string>()
  const sandboxes = new Map<string, MapSandbox>()
  const sandbox = (name: string) => {
    let box = sandboxes.get(name)
    if (!box) { box = { name, workspaces: [], closed: false }; sandboxes.set(name, box) }
    return box
  }
  const workspace = (id: string, branch?: string) => {
    const colon = id.indexOf(':')
    const box = sandbox(colon > 0 ? id.slice(0, colon) : id)
    let ws = box.workspaces.find((w) => w.id === id)
    if (!ws) { ws = { id, name: colon > 0 ? id.slice(colon + 1) : id }; box.workspaces.push(ws) }
    // A Workspace name is reused across mounts (one per bash call), each on its own Branch: keep the latest.
    if (branch) ws.branch = branch
    return ws
  }
  const reserved = new Set<string>()
  const reserve = (id: string, branch?: string) => {
    if (reserved.has(id)) return
    reserved.add(id)
    const box = sandbox(id.split(':')[0]!)
    box.reserved = (box.reserved ?? 0) + 1
    ;(box.own ??= []).push({ id, name: id.slice(id.indexOf(':') + 1), ...(branch ? { branch } : {}) })
  }
  if (binding?.branch) branches.add(binding.branch)
  if (binding?.sandbox) { const box = sandbox(binding.sandbox); if (binding.machine) box.machine = binding.machine }
  if (binding?.ws) { if (isSessionWorkspace(binding.ws)) reserve(binding.ws, binding.branch); else workspace(binding.ws, binding.branch) }
  for (const open of live?.seed === false ? [] : live?.sandboxes ?? []) {
    const box = sandbox(open.name)
    if (open.machine) box.machine = open.machine
    for (const ws of open.workspaces) { if (isSessionWorkspace(ws.id)) reserve(ws.id, ws.branch); else workspace(ws.id, ws.branch) }
  }
  // Each agent's lines come newest first (as the page keeps them); read oldest first so calls dated
  // to the same second keep log order (the order they finished) through the stable sort.
  const flat = agents.flatMap((agent) => [...(calls[agent.id] ?? [])].reverse()
    .filter((line) => !isQuietCall(line))
    .map((line) => ({ agent: agent.id, line })))
  flat.sort((a, b) => a.line.at - b.line.at)
  // Replay pacing: uniform steps, not time (`stepClock`).
  const { calls: placed, steps } = stepClock(flat, new Set(agents.filter((a) => a.depth === 0).map((a) => a.id)))
  const idOf = (index: number) => `${flat[index].agent}:${flat[index].line.at}:${index}`
  const events: MapEvent[] = []
  flat.forEach(({ agent, line }, index) => {
    const method = methodOf(line.argv)
    const target = targetsOf(line.argv)
    const execWs = method === 'workspace.exec' ? target.ws ?? line.workspace : undefined
    // dsh's own Workspace stays off the map: its calls (checkpoint Commits) land on its Sandbox and the session Branch.
    if (isSessionWorkspace(target.ws)) {
      if (!target.branch && binding && binding.ws === target.ws && binding.branch) target.branch = binding.branch
      delete target.ws
    }
    // Only an answered call adds a node: a refused `sandbox create` or mount
    // made nothing. A refused call still names (and lights) the nodes that exist.
    if (line.outcome === 'ok') {
      if (target.sandbox) { const box = sandbox(target.sandbox); if (target.machine) box.machine = target.machine }
      if (target.ws) workspace(target.ws, method === 'workspace.mount' ? target.branch : undefined)
      if (target.branch) branches.add(target.branch)
    } else {
      if (target.ws && !sandboxes.get(target.ws.split(':')[0])?.workspaces.some((w) => w.id === target.ws)) delete target.ws
      if (target.sandbox && !sandboxes.has(target.sandbox)) delete target.sandbox
      if (target.branch && !branches.has(target.branch)) delete target.branch
    }
    if (!target.ws && line.workspace && !isSessionWorkspace(line.workspace) && line.outcome === 'ok') { target.ws = line.workspace; workspace(line.workspace) }
    if (!target.sandbox && line.sandbox && sandboxes.has(line.sandbox)) target.sandbox = line.sandbox
    if (target.ws && !target.branch) {
      const ws = sandboxes.get(target.ws.split(':')[0])?.workspaces.find((w) => w.id === target.ws)
      if (ws?.branch) target.branch = ws.branch
    }
    if (line.outcome === 'ok' && target.sandbox && (method === 'sandbox.remove' || method === 'sandbox.close' || method === 'sandbox.create')) sandbox(target.sandbox).closed = method !== 'sandbox.create'
    const { step, start, end, resultStep, folded: run } = placed[index]
    events.push({
      id: idOf(index), agent, method, outcome: line.outcome, at: line.at, ms: line.ms, start, end, step, resultStep, argv: [...line.argv],
      ...(run ? { folded: { id: idOf(run.first), n: run.n } } : {}),
      ...(target.branch ? { branch: target.branch } : {}), ...(target.ws ? { ws: target.ws } : {}), ...(execWs ? { execWs } : {}),
      ...(target.sandbox ? { sandbox: target.sandbox } : {}), ...(typeof line.dsh?.turn === 'number' ? { turn: line.dsh.turn } : {}),
      ...(line.caller ? { caller: line.caller } : {}), ...(line.dsh ? { dsh: line.dsh } : {}),
      ...(line.source === 'receipt' ? { source: 'receipt' as const } : {}), ...(line.writes === true ? { writes: true } : {}),
      ...(line.tag ? { tag: line.tag } : {}), ...((line as { output?: boolean }).output ? { output: true } : {}),
    })
  })
  // A folded read lands in its run's step, ahead of calls that started before it: keep `events` in start order (stable).
  events.sort((a, b) => a.start - b.start)
  // The binding's workspace may have been mounted before the calls shown.
  for (const box of sandboxes.values()) for (const ws of box.workspaces) if (!ws.branch && ws.id === binding?.ws && binding.branch) ws.branch = binding.branch
  if (live) {
    const open = new Set(live.sandboxes.map((b) => b.name))
    const newest = new Map<string, number>()
    for (const e of events) if (e.sandbox) newest.set(e.sandbox, Math.max(newest.get(e.sandbox) ?? 0, e.at))
    for (const box of sandboxes.values()) if (!open.has(box.name) && (newest.get(box.name) ?? 0) < live.at) box.closed = true
  }
  return { agents, branches: [...branches], sandboxes: [...sandboxes.values()], events, steps, duration: events.length ? steps.length * STEP_S + TAIL_S : 0 }
}

/** A Workspace as the binding events place it at one moment. */
export interface PlacedWorkspace {
  id: string
  wsId?: string
  place?: 'host' | 'sandbox'
  branch?: string
  own?: true
  /** Mounted at that moment; false once its unmount (or its Sandbox's end) has passed: drawn dashed. */
  mounted: boolean
}

/**
 * Where each Workspace was at wall time `atMs` (the replay clock's `wallAt`):
 * its latest mount at or before then, on that mount's place, mounted until the
 * event that ended it. A Workspace whose Sandbox is gone stays listed, not
 * mounted. Empty for a map without binding events (the call words decide).
 */
export function workspacesAt(model: Pick<SandboxMapModel, 'mounts'>, atMs: number): PlacedWorkspace[] {
  const latest = new Map<string, MapMount>()
  for (const m of model.mounts ?? []) if (m.from <= atMs) latest.set(m.id, m)
  return [...latest.values()].map((m) => ({
    id: m.id, ...(m.wsId ? { wsId: m.wsId } : {}), ...(m.place ? { place: m.place } : {}), ...(m.branch ? { branch: m.branch } : {}), ...(m.own ? { own: true as const } : {}),
    mounted: m.to === undefined || m.to > atMs,
  }))
}

/**
 * The Sandboxes open now from `GET /api/machines` (its `sandboxes`, every page
 * of `sandbox list`), as read at `at` (ms epoch), for a conversation's map: it
 * marks closed Sandboxes and seeds none (`seed: false`). Undefined when that list is
 * not known whole (LayerFS unavailable, or the Sandbox read failed): then no
 * Sandbox is drawn closed.
 */
export function liveFromMachines(view: unknown, at: number): LiveSandboxes | undefined {
  const v = view as { available?: boolean, sandboxes?: unknown, readErrors?: Record<string, unknown> } | null | undefined
  if (!v || v.available === false || !Array.isArray(v.sandboxes) || v.readErrors?.sandboxes) return undefined
  const rows = v.sandboxes as { name?: unknown, machine?: unknown, state?: unknown }[]
  const sandboxes: LiveSandboxes['sandboxes'][number][] = rows.filter((b) => typeof b?.name === 'string' && b.state !== 'gone')
    .map((b) => ({ name: b.name as string, ...(typeof b.machine === 'string' ? { machine: b.machine } : {}), workspaces: [] }))
  // The built-in `host` environment is listed only while it holds a Workspace, and is never closed.
  if (!sandboxes.some((b) => b.name === 'host')) sandboxes.push({ name: 'host', workspaces: [] })
  return { at, sandboxes, seed: false }
}

/** How long a result travels back along the wires after a call ends, seconds. */
export const RESULT_S = 0.9
/** How long a chain keeps its result colour (fading) once the result is home, seconds. */
export const FLASH_S = 1.5
/** The replay's tail after the last call, so it ends at rest. */
export const TAIL_S = RESULT_S + FLASH_S
/** How long an arrival ripple lasts, seconds. */
export const RIPPLE_S = 0.8

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
/** Cubic ease in and out on [0, 1]. */
export const easeInOut = (k: number) => k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2
/** Cubic ease out on [0, 1]. */
export const easeOut = (k: number) => 1 - (1 - k) ** 3

/** How long a request takes to reach its target: long enough to read, never more than half the call. */
export function requestS(e: Pick<MapEvent, 'start' | 'end'>, reduced = false): number {
  return reduced ? 0 : clamp((e.end - e.start) * 0.4, 0.55, 1.05)
}

/** Where a call is at replay time `t`. */
export type Phase =
  /** Travelling out: `u` 0→1 along the call's chain. */
  | { kind: 'request', u: number }
  /** Arrived; the call runs. `since` is the time since arrival. */
  | { kind: 'held', u: 1, since: number }
  /** The result travels back: `u` 1→0. */
  | { kind: 'result', u: number }
  /** The result is home; its colour fades (`f` 1→0). */
  | { kind: 'flash', u: 0, f: number }

/**
 * The phase of a call at replay time `t`, or null before it starts and after
 * its flash. Each call travels once: a request goes out, holds while the call
 * runs, its result comes back, and the chain fades. With reduced motion there
 * is no travel and no fade: the chain shows its result colour for the tail.
 */
export function phaseOf(e: Pick<MapEvent, 'start' | 'end'>, t: number, reduced = false): Phase | null {
  if (t < e.start) return null
  const arrive = e.start + requestS(e, reduced)
  if (t < arrive) return { kind: 'request', u: easeInOut((t - e.start) / (arrive - e.start)) }
  if (t < e.end) return { kind: 'held', u: 1, since: t - arrive }
  if (reduced) return t < e.end + TAIL_S ? { kind: 'flash', u: 0, f: 1 } : null
  if (t < e.end + RESULT_S) return { kind: 'result', u: 1 - easeInOut((t - e.end) / RESULT_S) }
  if (t < e.end + TAIL_S) return { kind: 'flash', u: 0, f: 1 - (t - e.end - RESULT_S) / FLASH_S }
  return null
}

/** A ripple started at `at`: its progress in [0, 1), or null outside it. */
export function rippleAt(t: number, at: number): number | null {
  const k = (t - at) / RIPPLE_S
  return k >= 0 && k < 1 ? k : null
}

/** The state of a map node at replay time `t`. */
export function activeAt(events: readonly MapEvent[], t: number): MapEvent[] {
  return events.filter((e) => e.start <= t && t < e.end)
}

/** The call that ended within `window` seconds before `t` and matches `match`. */
export function justEnded(events: readonly MapEvent[], t: number, match: (e: MapEvent) => boolean, window = 1.5): MapEvent | undefined {
  let found: MapEvent | undefined
  for (const e of events) if (e.end <= t && t - e.end < window && match(e) && (!found || e.end > found.end)) found = e
  return found
}

/**
 * Whether workspace `ws` is on the map at replay time `t`: from the start of
 * its latest mount at or before `t` (always, when no mount is in the calls)
 * until an unmount after that mount ends.
 */
export function mountedAt(events: readonly MapEvent[], ws: string, t: number): boolean {
  let mount: MapEvent | undefined, unmount: MapEvent | undefined, firstMount: MapEvent | undefined
  for (const e of events) {
    if (e.ws !== ws || e.outcome !== 'ok') continue
    if (e.method === 'workspace.mount') { firstMount ??= e; if (e.start <= t) mount = e }
    else if (e.method === 'workspace.unmount' && e.end <= t) unmount = e
  }
  if (firstMount && !mount) return false
  return !unmount || (!!mount && mount.start > unmount.start)
}

/** Calls sorted by `end`, for "the last one that ended by t" in log time. */
interface ByEnd { items: MapEvent[] }

/**
 * Lookups over a map's calls, built once per set of calls so a frame of the
 * replay costs the calls near the playhead plus a binary search per node, not
 * a pass over every call per node. `events` must be sorted by `start` (as
 * `buildSandboxMap` returns them).
 */
export interface EventIndex {
  events: readonly MapEvent[]
  /** Longest replay window of one call, seconds. */
  maxSpan: number
  byAgent: ReadonlyMap<string, MapEvent[]>
  byBranch: ReadonlyMap<string, MapEvent[]>
  byWs: ReadonlyMap<string, MapEvent[]>
  bySandbox: ReadonlyMap<string, MapEvent[]>
  /** Ended calls per agent / Workspace / Branch (Branch calls with no Workspace), by end. */
  endedByAgent: ReadonlyMap<string, ByEnd>
  endedByWs: ReadonlyMap<string, ByEnd>
  endedOnBranch: ReadonlyMap<string, ByEnd>
  /** Answered saves per Branch, by end. */
  savesByBranch: ReadonlyMap<string, ByEnd>
  /** Answered mounts and unmounts per Workspace, for `mountedAt`. */
  mountsByWs: ReadonlyMap<string, MapEvent[]>
  /** Each Workspace's agents with the start of their first call there. */
  usersByWs: ReadonlyMap<string, { agent: string, first: number }[]>
  createBySandbox: ReadonlyMap<string, MapEvent>
  closeBySandbox: ReadonlyMap<string, MapEvent>
}

export function indexEvents(events: readonly MapEvent[]): EventIndex {
  const push = <V>(m: Map<string, V[]>, k: string | undefined, v: V) => { if (k === undefined) return; const a = m.get(k); if (a) a.push(v); else m.set(k, [v]) }
  const byAgent = new Map<string, MapEvent[]>(), byBranch = new Map<string, MapEvent[]>(), byWs = new Map<string, MapEvent[]>(), bySandbox = new Map<string, MapEvent[]>()
  const onBranch = new Map<string, MapEvent[]>(), saves = new Map<string, MapEvent[]>(), mounts = new Map<string, MapEvent[]>()
  const users = new Map<string, Map<string, number>>()
  const createBySandbox = new Map<string, MapEvent>(), closeBySandbox = new Map<string, MapEvent>()
  let maxSpan = 0
  for (const e of events) {
    maxSpan = Math.max(maxSpan, e.end - e.start)
    push(byAgent, e.agent, e); push(byBranch, e.branch, e); push(byWs, e.ws, e); push(bySandbox, e.sandbox, e)
    if (e.branch && !e.ws) push(onBranch, e.branch, e)
    if (e.outcome === 'ok' && e.branch && SAVE_METHODS.has(e.method)) push(saves, e.branch, e)
    if (e.outcome === 'ok' && e.ws && (e.method === 'workspace.mount' || e.method === 'workspace.unmount')) push(mounts, e.ws, e)
    if (e.ws) { let u = users.get(e.ws); if (!u) users.set(e.ws, u = new Map()); if (!u.has(e.agent)) u.set(e.agent, e.start) }
    if (e.sandbox && e.method === 'sandbox.create' && !createBySandbox.has(e.sandbox)) createBySandbox.set(e.sandbox, e)
    if (e.sandbox && (e.method === 'sandbox.remove' || e.method === 'sandbox.close') && e.outcome === 'ok' && !closeBySandbox.has(e.sandbox)) closeBySandbox.set(e.sandbox, e)
  }
  const ended = (m: Map<string, MapEvent[]>) => new Map([...m].map(([k, a]) => [k, { items: [...a].sort((x, y) => x.end - y.end) }]))
  return {
    events, maxSpan, byAgent, byBranch, byWs, bySandbox,
    endedByAgent: ended(byAgent), endedByWs: ended(byWs), endedOnBranch: ended(onBranch), savesByBranch: ended(saves),
    mountsByWs: mounts,
    usersByWs: new Map([...users].map(([ws, u]) => [ws, [...u].map(([agent, first]) => ({ agent, first }))])),
    createBySandbox, closeBySandbox,
  }
}

/** How many of `list` (sorted by start) have started by `t`. */
export function startedBy(list: readonly MapEvent[], t: number): number {
  let lo = 0, hi = list.length
  while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid].start <= t) lo = mid + 1; else hi = mid }
  return lo
}

/** How many of `list` (sorted by end) have ended by `t`. */
function endedCount(items: readonly MapEvent[], t: number): number {
  let lo = 0, hi = items.length
  while (lo < hi) { const mid = (lo + hi) >> 1; if (items[mid].end <= t) lo = mid + 1; else hi = mid }
  return lo
}

/** The call in `byEnd` that ended last by `t`. */
export function lastEnded(byEnd: ByEnd | undefined, t: number): MapEvent | undefined {
  if (!byEnd) return undefined
  const n = endedCount(byEnd.items, t)
  return n ? byEnd.items[n - 1] : undefined
}

/** How many calls in `byEnd` ended by `t`. */
export function countEnded(byEnd: ByEnd | undefined, t: number): number {
  return byEnd ? endedCount(byEnd.items, t) : 0
}

/** The calls that can still show at `t`: started by `t`, within `span` seconds before it. */
export function windowAt(index: EventIndex, t: number, span: number): readonly MapEvent[] {
  const { events } = index
  return events.slice(startedBy(events, t - span), startedBy(events, t))
}

/** m:ss of replay seconds. */
export function stamp(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/**
 * What ran in the workspace, when the tool call is one plain `layerfs
 * workspace exec <ws> '<command>'`: the inner command (the CLI and workspace
 * words are the same on every line). Anything else stays as typed.
 */
export function innerCommand(command: string): string {
  const m = /^\s*(?:"\$\{?DSH_LAYERFS_CLI\}?"|\$\{?DSH_LAYERFS_CLI\}?|layerfs)\s+workspace\s+exec\s+(?:"[^"]*"|'[^']*'|\S+)\s+(?:--\s+)?('(?:[^']|'\\'')*'|"(?:[^"\\]|\\.)*")\s*$/.exec(command)
  if (!m) return command
  const q = m[1]
  return q.startsWith("'") ? q.slice(1, -1).replaceAll("'\\''", "'") : q.slice(1, -1).replace(/\\(.)/g, '$1')
}

const CLI_VAR = /"\$\{?DSH_LAYERFS_CLI\}?"|\$\{?DSH_LAYERFS_CLI\}?/g
const WS_VAR = /"\$\{?DSH_LAYERFS_WS\}?"|\$\{?DSH_LAYERFS_WS\}?/g

/**
 * A command as a terminal should show it: each plain `workspace exec`
 * reduced to what it ran ({@link innerCommand}), the plugin's variables
 * replaced (`$DSH_LAYERFS_CLI` → `layerfs`, `$DSH_LAYERFS_WS` → the
 * workspace's name).
 */
export function sanitizeCommand(command: string, wsName: string): string {
  return command.split('\n').map((line) => topLevelAnd(line)
    // The plugin's own guard that the workspace is set says nothing about what ran.
    .filter((part) => !/^test\s+-n\s+("\$\{?DSH_LAYERFS_WS\}?"|\$\{?DSH_LAYERFS_WS\}?)$/.test(part))
    .map((part) => {
      const inner = innerCommand(part)
      return inner !== part ? inner : part.replace(CLI_VAR, 'layerfs').replace(WS_VAR, wsName)
    })
    .join(' && ')).join('\n').trim()
}

/** A shell line split at `&&` outside quotes, each part trimmed. */
function topLevelAnd(line: string): string[] {
  const parts: string[] = []
  let quote: string | null = null, start = 0
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (quote) { if (c === quote) quote = null; else if (c === '\\' && quote === '"') i++; continue }
    if (c === "'" || c === '"') quote = c
    else if (c === '\\') i++
    else if (c === '&' && line[i + 1] === '&') { parts.push(line.slice(start, i).trim()); start = i + 2; i++ }
  }
  parts.push(line.slice(start).trim())
  return parts.filter(Boolean)
}

/** The command words of a logged `workspace exec`, or null when the log redacted them. */
/**
 * A shell tool's result as DSH's bash tool words it: what it printed, a
 * `[stderr]` line before the error stream, `[sandbox: …]` lines (the first
 * says what the sandbox refused; the rest tell the model how to retry) and
 * `[exit code: N]`. Text with none of these is all output.
 */
export function toolResult(text: string): { stdout: string, stderr: string, exit: number | undefined, sandbox: string | null } {
  const out: string[] = [], err: string[] = []
  let exit: number | undefined, sandbox: string | null = null, inErr = false
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (trimmed === '[stderr]') { inErr = true; continue }
    const code = /^\[exit code: (-?\d+)\]$/.exec(trimmed)
    if (code) { exit = Number(code[1]); continue }
    const hint = /^\[sandbox: (.*)\]$/.exec(trimmed)
    if (hint) { sandbox ??= hint[1]!; continue }
    ;(inErr ? err : out).push(line)
  }
  return { stdout: out.join('\n').trim(), stderr: err.join('\n').trim(), exit, sandbox }
}

export function execWords(argv: readonly string[]): string | null {
  const words = argv.slice(3).filter((w) => w !== '--')
  return words.length && !words.some((w) => w.startsWith('<')) ? words.join(' ') : null
}

/**
 * A session's unsaved count (B2 #1): the Workspace's changed entries
 * (`workspace status --detail` `overlay.entry_count`), never its inodes, which
 * include the root and every directory a change touched. A change that names
 * no entry (an edit in place) still counts, as its inodes.
 */
export function unsavedCount(overlay: { inode_count?: number | null, entry_count?: number | null } | null | undefined): number {
  if (!overlay) return 0
  const entries = Number(overlay.entry_count ?? 0)
  return entries > 0 ? entries : Math.max(0, Number(overlay.inode_count ?? 0))
}

/** How often an open conversation view reads its session again while visible (files written by a shell send no event). */
export const SESSION_POLL_MS = 10_000

const STATE_WORDS: Record<string, string> = {
  active: 'active', ready: 'stateReady', bound: 'active', stopped: 'stateStopped', busy: 'stateBusy', broken: 'stateBroken', unknown: 'stateUnknownWord',
  // a session binding's execution states (host sessions/*.ts), and its closed/failed binding states read the same way
  activating: 'stateActivating', inactive: 'stateInactive', interrupted: 'stateInterrupted', closed: 'stateInactive', failed: 'stateInterrupted',
}

/** A session binding's or Sandbox's state in the page's words (B2 #5: never the raw `ready`/`active` in zh); another word as it came. */
export function stateWords(state: string | null | undefined, t: (key: string) => string): string {
  if (!state) return t('active')
  const key = STATE_WORDS[state]
  return key ? t(key) : state
}

/** A Workspace row as `GET /api/projects/<key>/sandboxes` and `GET /api/sandboxes/<name>` answer it (the fields the mounts view reads). */
export interface MountWorkspaceRow {
  ws: string
  name?: string | null
  branch?: string | null
  /** The project it was mounted from; null or absent when LayerFS did not name it. */
  project?: string | null
  mountedAt?: number | null
  caller?: string | null
  running?: readonly { execId: string, started: number, tag?: string | null, caller?: string | null, program?: string | null }[] | null
}
/** A Sandbox row of the same answers. */
export interface MountSandboxRow {
  name: string
  machine?: string | null
  state: string
  /** Its Workspaces were not read with the list: `details` has them, once read. */
  unread?: boolean
  workspaces: readonly MountWorkspaceRow[]
}
/** A command LayerFS says is running in a Workspace now. */
export interface MountRunning { execId: string, started: number, tag?: string, caller?: string, program?: string }
/** One Workspace that mounts the project now. */
export interface MountedWorkspace {
  /** The handle, `<sandbox>:<name>`. */
  id: string
  name: string
  branch?: string
  /** dsh's own Workspace of a project session (`isSessionWorkspace`): it records checkpoints, nobody runs commands in it. */
  session: boolean
  mountedAt?: number
  running: MountRunning[]
  caller?: string
  /** LayerFS's records list it, but its Sandbox does not hold it now (the process serving its Store there ended). */
  unheld?: boolean
  /** The project it mounts, when a list spans several (a conversation's Workspaces, `mergePlaces`). */
  project?: string
}
/** Where the project is mounted: this computer (the built-in `host` environment) or a Sandbox. */
export interface MountPlace {
  sandbox: string
  machine?: string
  host: boolean
  state: string
  workspaces: MountedWorkspace[]
}

/** The built-in environment of this computer (`sandbox get host`): a Workspace in it is a direct host mount. */
export const HOST_SANDBOX = 'host'

/**
 * What mounts `project` now (docs/specs/conversation-views.md §5): each
 * Sandbox, this computer first, with only its Workspaces mounted from the
 * project. A Workspace whose project LayerFS did not name is left out (it may
 * be another project of the same Store); a Sandbox none of whose Workspaces
 * mount the project is left out, and so is one that is gone. Workspaces are
 * newest mount first, dsh's own session Workspace last.
 */
export function mountPlaces(boxes: readonly MountSandboxRow[], details: Readonly<Record<string, readonly MountWorkspaceRow[] | undefined>>, project: string): MountPlace[] {
  const out: MountPlace[] = []
  for (const box of boxes) {
    if (box.state === 'gone') continue
    const rows = box.unread ? details[box.name] ?? [] : box.workspaces
    const workspaces = rows.filter((w) => w.project === project).map((w): MountedWorkspace => ({
      id: w.ws,
      name: w.name || w.ws.slice(w.ws.indexOf(':') + 1),
      ...(w.branch ? { branch: w.branch } : {}),
      session: isSessionWorkspace(w.ws),
      ...(w.mountedAt != null ? { mountedAt: w.mountedAt } : {}),
      ...(w.caller ? { caller: w.caller } : {}),
      running: (w.running ?? []).map((r) => ({ execId: r.execId, started: r.started, ...(r.tag ? { tag: r.tag } : {}), ...(r.caller ? { caller: r.caller } : {}), ...(r.program ? { program: r.program } : {}) })),
    })).sort((a, b) => Number(a.session) - Number(b.session) || (b.mountedAt ?? 0) - (a.mountedAt ?? 0) || a.name.localeCompare(b.name))
    if (!workspaces.length) continue
    out.push({ sandbox: box.name, ...(box.machine ? { machine: box.machine } : {}), host: box.name === HOST_SANDBOX, state: box.state, workspaces })
  }
  return out.sort((a, b) => Number(b.host) - Number(a.host) || a.sandbox.localeCompare(b.sandbox))
}

/**
 * Several projects' mounts as one list (a conversation bound to several
 * projects, docs/specs/sessions-bind-by-use.md §3.1): grouped by Sandbox, each
 * Workspace naming its project, newest mount first; this computer first, then
 * the Sandboxes by name.
 */
export function mergePlaces(perProject: readonly { project: string, places: readonly MountPlace[] }[]): MountPlace[] {
  const bySandbox = new Map<string, MountPlace>()
  for (const { project, places } of perProject) {
    for (const place of places) {
      const had = bySandbox.get(place.sandbox)
      const workspaces = place.workspaces.map((ws) => ({ ...ws, project }))
      if (!had) { bySandbox.set(place.sandbox, { ...place, workspaces }); continue }
      const seen = new Set(had.workspaces.map((ws) => ws.id))
      had.workspaces = [...had.workspaces, ...workspaces.filter((ws) => !seen.has(ws.id))]
      if (!had.machine && place.machine) had.machine = place.machine
    }
  }
  const out = [...bySandbox.values()]
  for (const place of out) place.workspaces.sort((a, b) => Number(a.session) - Number(b.session) || (b.mountedAt ?? 0) - (a.mountedAt ?? 0) || a.name.localeCompare(b.name))
  return out.sort((a, b) => Number(b.host) - Number(a.host) || a.sandbox.localeCompare(b.sandbox))
}
