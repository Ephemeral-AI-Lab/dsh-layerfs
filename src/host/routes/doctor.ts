/**
 * The Doctor page's host half (`/api/doctor/…`) on LayerFS's `tree`, `doctor`
 * and `verify` answers (layerfs-project#227 §3; dsh-layerfs#76). Shapes:
 * `src/shared/doctor.ts`.
 *
 *   GET  /api/doctor/tree                 `home get --with tree --detail`: records only, no doctor runs
 *   GET  /api/doctor/tree/:kind/:name     `<machine|store|sandbox> tree <name> --full --detail`
 *   GET  /api/doctor/results              the last outcome per doctor call and per Verify, and what runs now
 *   POST /api/doctor/runs                 { runs: [{ id, kind, name? }], group? } -> 202 { runs, already }
 *   POST /api/doctor/runs/:id/stop        Stop: the doctor ends early and answers what it reached -> { stopped }
 *   POST /api/doctor/remedies             { id, node, remedy, confirm? } -> 202 { remedy }
 *   POST /api/doctor/verifies             { id, kind: store|project, name } -> 202 { verify, already }
 *   POST /api/doctor/verifies/:id/stop    Cancel: the audit ends early and answers what it reached -> { stopped }
 *
 * Events: `doctor-run` (a DoctorRun: queued, running with one `progress` per
 * finished node, then done with its `answer`, failed with its `failure`, or
 * stopped), `doctor-remedy` (a RemedyRun: each step, then done, refused or
 * lost) and `doctor-verify` (a VerifyRun, as a run).
 *
 * Every doctor call runs with `--detail` and, where the call takes them,
 * `--full` and `--progress`. Stop and Cancel send the CLI SIGTERM, on which
 * LayerFS answers the partial tree (unfinished nodes and layers `not_checked`,
 * reason `cancelled`); only a CLI that does not answer within the grace is
 * dropped. One attempt per call: nothing here runs a doctor, a step or a
 * Verify again by itself.
 *
 * A remedy runs only as the newest doctor answer this host holds offers it,
 * for the node it is on: the page names the node and the remedy's id, never
 * the steps. Its steps run in order as calls of the call table (`call`,
 * `args`); the shell `fix` line is never run. A disruptive or destructive
 * remedy runs only with `confirm` naming its safety. After the last step, the
 * node's doctor (or its nearest place's) runs again.
 *
 * Results live in memory, one per target: after a host restart the page
 * reads Not checked, which is what opening the page means anyway.
 */
import type { ChildProcess } from 'node:child_process'
import { execute, type CliSpec, type Lane } from '../layerfs/cli.ts'
import {
  backupRemedy, confirms, doctorArgv, doctorTargetOf, hasDoctorCalls, idOf, isVerifyAnswer, KINDS, nodesOf, parseId, safetyOf, treeArgv, verdictsOf, verifyArgv,
  type DoctorResults, type DoctorRun, type Failure, type Kind, type Node, type Progress, type Remedy, type RemedyRun, type RemedyStep, type TreeAnswer, type VerifyKind, type VerifyRun,
} from '../../shared/doctor.ts'
import { Answer, backupsOff, refuse, wire, type RouteHost } from './util.ts'

type Run = (spec: CliSpec, argv: readonly string[], options: {
  read?: boolean, timeout?: number, lane?: Lane, signal?: AbortSignal, storeRead?: string
  onSpawn?: (child: ChildProcess) => void, onProgress?: (progress: unknown) => void
}) => Promise<any>

export interface DoctorOptions {
  /** The most a doctor call may take before it is stopped and reported `timeout`. */
  budgetMs?: number
  /** How long a tree answer serves every reader. */
  treeKeepMs?: number
  /** How long Stop and Cancel wait for the CLI's partial answer before the process is dropped. */
  stopGraceMs?: number
}

/** Doctors side by side; the rest wait their turn. */
const CHECK_LANE: Lane = { name: 'doctor', limit: 4 }
/** Audits read every object: their own lane, so they never hold a Check back. */
const VERIFY_LANE: Lane = { name: 'doctor-verify', limit: 2 }
const TREE_TIMEOUT_MS = 30_000
const MOST_RUNS = 64
const MOST_KEPT = 5000

const invalid = (message: string) => refuse(400, 'InvalidInput', message)
const unsupported = () => refuse(501, 'Unsupported', 'This LayerFS runtime has no `tree`, `doctor --full` and `verify` calls (LayerFS #896, #897); the Doctor page needs a newer runtime.')
const ID = /^[A-Za-z0-9_-]{8,64}$/
const NAME = /^[A-Za-z0-9][\w.:/@-]{0,255}$/
const keyOf = (kind: string, name: string | null) => `${kind}:${name ?? ''}`

/** Why a call gave no answer: its time ran out, it was refused Busy, or its reply was lost. */
export function failureOf(error: any): Failure {
  const code = typeof error?.code === 'string' ? error.code : null
  const reason: Failure['reason'] = code === 'Timeout' || (error?.transport === 'transport-unknown' && error?.detail?.timeout) ? 'timeout'
    : code === 'Busy' && (error?.transport ?? 'refusal') === 'refusal' ? 'busy'
      : 'lost'
  return { reason, code, ...(typeof error?.message === 'string' ? { message: error.message } : {}) }
}

/** A progress line as the page gets it: `total` null while LayerFS does not know it. */
function progressOf(p: any, withNode: boolean): Progress | null {
  if (!p || typeof p.phase !== 'string') return null
  const total = typeof p.total === 'number' && p.total > 0 ? p.total : null
  const out: Progress = { phase: p.phase, done: Number(p.done) || 0, total }
  if (withNode) {
    if (!idOf(p.node)) return null
    out.node = p.node
  }
  return out
}

/** A process the page may stop: Stop asks it to answer early, then drops it. */
interface Live<T> { run: T, child: ChildProcess | null, stop: AbortController, asked: boolean, timer?: NodeJS.Timeout }

export class DoctorChecks {
  private readonly live = new Map<string, Live<DoctorRun>>()
  private readonly last = new Map<string, DoctorRun>()
  private readonly remedies = new Map<string, RemedyRun>()
  private readonly verifying = new Map<string, Live<VerifyRun>>()
  private readonly verified = new Map<string, VerifyRun>()
  private tree: { at: number, value?: TreeAnswer, pending?: Promise<TreeAnswer> } = { at: 0 }
  /** Parent links from the records tree and the place trees read, for answers that list a subtree differently. */
  private parents = new Map<string, string>()
  /** `<node>|<remedy id>` → the doctor run whose answer offered it when it ran: a remedy runs once per answer. */
  private readonly ranFrom = new Map<string, string>()
  private readonly budgetMs: number
  private readonly treeKeepMs: number
  private readonly stopGraceMs: number

  constructor(private readonly host: RouteHost, private readonly run: Run = execute as never, options: DoctorOptions = {}) {
    this.budgetMs = options.budgetMs ?? 300_000
    this.treeKeepMs = options.treeKeepMs ?? 2000
    this.stopGraceMs = options.stopGraceMs ?? 10_000
  }

  /** Whether a doctor call, a remedy or a Verify runs now. */
  busy(): boolean {
    return this.live.size > 0 || this.verifying.size > 0 || [...this.remedies.values()].some((r) => r.state === 'running')
  }

  /** Ends every running call (host shutdown). */
  close(): void { for (const l of [...this.live.values(), ...this.verifying.values()]) { l.asked = true; l.stop.abort() } }

  async route(method: string, parts: string[], body: any): Promise<unknown> {
    const [what, id, verb, ...rest] = parts
    if (what === 'tree' && method === 'GET' && !id) return this.readTree()
    if (what === 'tree' && method === 'GET' && id && verb && !rest.length) {
      let name: string
      try { name = decodeURIComponent(verb) } catch { throw invalid('That is not a name.') }
      return this.readPlace(id, name)
    }
    if (rest.length) return undefined
    if (what === 'results' && !id && method === 'GET') return this.results()
    if (what === 'runs' && !id && method === 'POST') return this.start(body ?? {})
    if (what === 'runs' && id && verb === 'stop' && method === 'POST') return this.stop(this.live, id)
    if (what === 'remedies' && !id && method === 'POST') return this.remedy(body ?? {})
    if (what === 'verifies' && !id && method === 'POST') return this.verify(body ?? {})
    if (what === 'verifies' && id && verb === 'stop' && method === 'POST') return this.stop(this.verifying, id)
    return undefined
  }

  // ---------------------------------------------------------------- the tree

  private async supported(): Promise<void> {
    if (!hasDoctorCalls((await this.host.discover()).calls)) throw unsupported()
  }

  /** The home's records as one tree: no doctor, no probe. One read at a time; its answer serves every reader for `treeKeepMs`. */
  readTree(): Promise<TreeAnswer> {
    if (this.tree.value && Date.now() - this.tree.at < this.treeKeepMs) return Promise.resolve(this.tree.value)
    if (this.tree.pending) return this.tree.pending
    const pending = (async () => {
      await this.supported()
      const answer = await this.run(this.host.lfs().spec, ['home', 'get', '--with', 'tree', '--detail'], { read: true, timeout: TREE_TIMEOUT_MS })
      const tree = answer?.tree
      if (!tree || typeof tree !== 'object') throw unsupported()
      const value: TreeAnswer = {
        at: Date.now(),
        home: {
          home: String(answer.home ?? this.host.home), state: String(answer.state ?? 'unknown'),
          version: typeof answer.version === 'string' ? answer.version : null,
          generation: typeof answer.generation === 'number' ? answer.generation : null,
          reason: typeof answer.reason === 'string' ? answer.reason : null,
          fix: typeof answer.fix === 'string' ? answer.fix : null,
        },
        tree: tree as Node,
      }
      this.learn(value.tree, 'home')
      this.tree = { at: value.at, value }
      return value
    })()
    this.tree.pending = pending
    void pending.catch(() => {}).finally(() => { if (this.tree.pending === pending) delete this.tree.pending })
    return pending
  }

  /** One place and everything under it, from its `tree` call. */
  async readPlace(kind: string, name: string): Promise<{ at: number, node: Node }> {
    if (!NAME.test(name)) throw invalid('That is not a name.')
    const argv = treeArgv(kind as Kind, name)
    if (!argv) throw invalid(`${kind} has no tree call.`)
    await this.supported()
    const node = await this.run(this.host.lfs().spec, argv, { read: true, timeout: TREE_TIMEOUT_MS }) as Node
    const root = idOf(node)
    if (!root) throw refuse(502, 'Failed', `\`${kind} tree\` answered without a node.`)
    // its daemons and Workspaces are in no records tree: a remedy on one finds its place from here
    this.learn(node, root)
    return { at: Date.now(), node }
  }

  /** Records parent links of a tree (each node's id under its parent's). */
  private learn(node: Node, id: string): void {
    for (const [list] of Object.entries(node).filter(([, v]) => Array.isArray(v))) {
      for (const child of (node[list] as unknown[])) {
        const cid = idOf(child)
        if (!cid) continue
        this.parents.set(cid, id)
        this.learn(child as Node, cid)
      }
    }
  }

  results(): DoctorResults {
    return {
      last: [...this.last.values()],
      running: [...this.live.values()].map((l) => l.run),
      remedies: [...this.remedies.values()],
      verifies: [...this.verified.values(), ...[...this.verifying.values()].map((l) => l.run)],
    }
  }

  // ---------------------------------------------------------------- doctor calls

  /** Starts each named doctor call once. A target already being checked is not started twice: its id comes back in `already`. */
  start(input: any): Answer {
    const list: any[] = Array.isArray(input?.runs) ? input.runs : []
    if (!list.length || list.length > MOST_RUNS) throw invalid(`Name 1 to ${MOST_RUNS} doctor calls.`)
    const group = input.group == null ? null : String(input.group)
    if (group !== null && !/^[\w:-]{1,80}$/.test(group)) throw invalid('The group must be an id.')
    const seen = new Set<string>()
    const wanted = list.map((r) => {
      const kind = r?.kind as Kind
      const name = r?.name == null || kind === 'home' ? null : String(r.name)
      if (typeof r?.id !== 'string' || !ID.test(r.id) || seen.has(r.id) || this.live.has(r.id)) throw invalid('Each doctor call needs its own id.')
      seen.add(r.id)
      // a bucket's doctor (`backup doctor`): buckets are checked on Home › Buckets, not here
      if ((kind as string) === 'bucket') throw backupsOff()
      if (!KINDS.includes(kind)) throw invalid(`${String(r?.kind)} is not a kind of node.`)
      if (name !== null && !NAME.test(name)) throw invalid('That is not a name.')
      const argv = doctorArgv(kind, name)
      if (!argv) throw invalid(kind === 'home' ? 'The home doctor takes no name.' : `A ${kind} has no doctor of its own, or no name was given.`)
      return { id: r.id as string, kind, name, argv }
    })
    const busy = new Set([...this.live.values()].map((l) => keyOf(l.run.kind, l.run.name)))
    const runs: DoctorRun[] = []
    const already: string[] = []
    for (const w of wanted) {
      if (busy.has(keyOf(w.kind, w.name))) { already.push(w.id); continue }
      busy.add(keyOf(w.kind, w.name))
      runs.push({ ...this.launch(w.id, w.kind, w.name, group, w.argv) })
    }
    return new Answer(202, { runs, already })
  }

  private launch(id: string, kind: Kind, name: string | null, group: string | null, argv: string[]): DoctorRun {
    const run: DoctorRun = { id, kind, name, group, state: 'queued', started: Date.now(), ended: null }
    const live: Live<DoctorRun> = { run, child: null, stop: new AbortController(), asked: false }
    this.live.set(id, live)
    this.emit('doctor-run', run)
    void this.drive(live, argv)
    return run
  }

  private emit(type: string, data: object, more: object = {}): void {
    this.host.emit(type, wire({ type, ...data, ...more }))
  }

  private async drive(live: Live<DoctorRun>, argv: string[]): Promise<void> {
    const { run } = live
    // a Store's or project's doctor opens the Store: one process per Store on this host, as every other Store call
    const storeRead = run.kind === 'store' ? run.name! : run.kind === 'project' ? run.name!.split('/')[0] : undefined
    let answer: Node | undefined
    let failure: Failure | undefined
    try {
      const got = await this.run(this.host.lfs().spec, argv, {
        read: true, lane: CHECK_LANE, signal: live.stop.signal, timeout: this.budgetMs,
        ...(storeRead ? { storeRead } : {}),
        onSpawn: (child) => {
          live.child = child
          if (live.asked) child.kill('SIGTERM')
          if (run.state === 'queued') { run.state = 'running'; this.emit('doctor-run', run) }
        },
        onProgress: (p: unknown) => {
          // one event per finished node; a line that names no node is not passed on
          const progress = progressOf(p, true)
          if (progress) this.emit('doctor-run', { ...run, state: 'running' }, { progress })
        },
      })
      if (idOf(got) || (got && typeof got === 'object' && typeof (got as Node).status === 'string')) answer = got as Node
      else failure = { reason: 'lost', code: 'InvalidAnswer' }
    } catch (error: any) {
      if (!live.asked) failure = failureOf(error)
    }
    clearTimeout(live.timer)
    run.ended = Date.now()
    run.state = answer ? 'done' : live.asked ? 'stopped' : 'failed'
    this.live.delete(run.id)
    const more = { ...(answer ? { answer } : {}), ...(answer && live.asked ? { stopped: true } : {}), ...(failure ? { failure } : {}) }
    if (run.state !== 'stopped') {
      // a run dropped before it answered said nothing: the target keeps its last outcome
      const key = keyOf(run.kind, run.name)
      this.last.delete(key)
      this.last.set(key, { ...run, ...more })
      if (this.last.size > MOST_KEPT) this.last.delete(this.last.keys().next().value!)
    }
    this.emit('doctor-run', run, more)
  }

  /** Stop or Cancel: SIGTERM, on which LayerFS answers what it reached; dropped if it has not answered within the grace. */
  private stop<T extends { id: string }>(table: Map<string, Live<T>>, id: string): { stopped: boolean } {
    const live = table.get(id)
    if (!live) throw refuse(404, 'NotFound', 'That call is not running.')
    if (live.asked) return { stopped: true }
    live.asked = true
    if (live.child) live.child.kill('SIGTERM')
    // still waiting for its turn: it never starts
    else live.stop.abort()
    live.timer = setTimeout(() => live.stop.abort(), this.stopGraceMs)
    live.timer.unref?.()
    return { stopped: true }
  }

  // ---------------------------------------------------------------- remedies

  /** The remedy the newest answer offers on `node` under `id`, when that answer ended, and every node's parent as known; or null. */
  private offered(node: string, id: string): { remedy: Remedy, from: string, parentOf(x: string): string | null } | null {
    const last = [...this.last.values()]
    const verdicts = verdictsOf(last, (x) => this.parents.get(x) ?? null)
    const remedy = verdicts.get(node)?.node.remedy
    if (!remedy || remedy.id !== id || !Array.isArray(remedy.steps) || !remedy.steps.length) return null
    // the run whose answer said it: the newest that lists the node (ties in the order they ended)
    const from = last.filter((r) => r.answer && typeof r.ended === 'number').sort((a, b) => a.ended! - b.ended!)
      .filter((r) => nodesOf(r.answer!).some((n) => n.id === node)).pop()?.id
    if (!from) return null
    return { remedy, from, parentOf: (x) => this.parents.get(x) ?? verdicts.get(x)?.parent ?? null }
  }

  async remedy(input: any): Promise<Answer> {
    const node = String(input?.node ?? '')
    const remedyId = String(input?.remedy ?? '')
    if (typeof input?.id !== 'string' || !ID.test(input.id) || this.remedies.has(input.id)) throw invalid('The remedy needs its own id.')
    if (!parseId(node)) throw invalid('Name the node the remedy is on.')
    const offer = this.offered(node, remedyId)
    if (!offer) throw refuse(409, 'Conflict', 'No answer this host holds offers that remedy on it now. Check it again.')
    const { remedy, from, parentOf } = offer
    // a remedy that backs up or connects a bucket is refused: that is done on the Store page and Home › Buckets
    if (backupRemedy(remedy)) throw backupsOff()
    // the worst of the remedy's and its steps' safety decides the confirmation
    const safety = safetyOf(remedy)
    if (confirms(safety) && input?.confirm !== safety) throw refuse(409, 'Conflict', `This remedy is ${safety}: confirm it first.`)
    if ([...this.remedies.values()].some((r) => r.node === node && r.state === 'running')) throw refuse(409, 'Busy', 'A remedy is already running on it.')
    const key = `${node}|${remedy.id}`
    if (this.ranFrom.get(key) === from) throw refuse(409, 'Conflict', 'That remedy already ran from this answer. Check it again before running it again.')
    // every step is checked against the call table before the first one runs
    const steps: Array<() => Promise<unknown>> = []
    for (const step of remedy.steps) steps.push(await this.prepare(step))
    this.ranFrom.delete(key)
    this.ranFrom.set(key, from)
    if (this.ranFrom.size > 200) this.ranFrom.delete(this.ranFrom.keys().next().value!)
    const run: RemedyRun = { id: input.id, node, remedy: remedy.id, step: 0, steps: remedy.steps.map(verbOf), state: 'running' }
    this.remedies.set(run.id, run)
    this.emit('doctor-remedy', run)
    void this.repair(run, steps, parentOf)
    return new Answer(202, { remedy: { ...run } })
  }

  /** One step as a call of the table: its `args` by the row's names, positionals in the row's order, the rest options. Checked now; run later. */
  private async prepare(step: RemedyStep): Promise<() => Promise<unknown>> {
    const call0 = typeof step?.call === 'string' ? step.call : ''
    const at = call0.indexOf('.')
    const family = call0.slice(0, at)
    const call = call0.slice(at + 1).replaceAll('-', '_')
    const entry = at > 0 ? (await this.host.discover()).calls.find((c) => c.family === family && c.call === call) : undefined
    if (!entry) throw invalid(`The call table has no ${call0 || 'such call'}.`)
    const args = step.args && typeof step.args === 'object' ? step.args : {}
    const positionals: unknown[] = []
    let gap: string | null = null
    for (const a of entry.args) {
      if (!(a.name in args) || args[a.name] === null || args[a.name] === undefined) {
        if (!a.optional) throw invalid(`${call0} needs ${a.name}.`)
        gap ??= a.name
        continue
      }
      // positionals have no names: a later one after a left-out one would take its place
      if (gap) throw invalid(`${call0}: ${a.name} cannot be given without ${gap}.`)
      positionals.push(args[a.name])
    }
    const options: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(args)) {
      if (entry.args.some((a) => a.name === k)) continue
      const o = entry.options.find((x) => x.name === k)
      // a remedy never carries a secret or a callback
      if (!o || o.kind === 'content' || o.kind === 'function') throw invalid(`${call0} takes no ${k}.`)
      options[k] = v
    }
    for (const v of [...positionals, ...Object.values(options)]) {
      if (v !== null && !['string', 'number', 'boolean'].includes(typeof v)) throw invalid(`${call0}: its arguments must be plain values.`)
    }
    return () => (this.host.lfs() as any)[family][call](...positionals.map(String), options)
  }

  private async repair(run: RemedyRun, steps: Array<() => Promise<unknown>>, parentOf: (x: string) => string | null): Promise<void> {
    let ran = 0
    try {
      for (let i = 0; i < steps.length; i++) {
        if (i > 0) { run.step = i; this.emit('doctor-remedy', run) }
        await steps[i]!()
        ran = i + 1
      }
      run.state = 'done'
    } catch (error: any) {
      // a refusal is certain: that step changed nothing. Anything else may have worked: never run again from here.
      const refused = typeof error?.code === 'string' && (error.transport ?? 'refusal') === 'refusal'
      run.state = refused ? 'refused' : 'lost'
      if (refused) run.refusal = { code: error.code, message: String(error.message ?? error.code) }
    } finally {
      this.tree = { at: 0 }
      // the node's doctor (or its nearest place's) runs again once anything may have changed: every step ran, an earlier step ran, or a reply was lost
      if (run.state === 'done' || run.state === 'lost' || ran > 0) this.recheck(run, parentOf)
      this.emit('doctor-remedy', run)
      if (this.remedies.size > 100) for (const [k, r] of this.remedies) if (r.state !== 'running') { this.remedies.delete(k); break }
    }
  }

  private recheck(run: RemedyRun, parentOf: (x: string) => string | null): void {
    const target = doctorTargetOf(run.node, parentOf)
    const argv = target && doctorArgv(target.kind, target.name)
    if (!target || !argv || [...this.live.values()].some((l) => l.run.kind === target.kind && l.run.name === target.name)) return
    run.check = `chk-${run.id}`.slice(0, 64)
    this.launch(run.check, target.kind, target.name, `remedy:${run.id}`.slice(0, 80), argv)
  }

  // ---------------------------------------------------------------- Verify data

  verify(input: any): Answer {
    const kind = input?.kind as VerifyKind
    const name = String(input?.name ?? '')
    if (typeof input?.id !== 'string' || !ID.test(input.id) || this.verifying.has(input.id)) throw invalid('The Verify needs its own id.')
    const argv = kind === 'store' || kind === 'project' ? verifyArgv(kind, name) : null
    if (!argv) throw invalid('Name a Store, or a project as <store>/<project>.')
    const key = keyOf(kind, name)
    const running = [...this.verifying.values()].find((l) => keyOf(l.run.kind, l.run.name) === key)
    if (running) return new Answer(202, { verify: { ...running.run }, already: true })
    const run: VerifyRun = { id: input.id, kind, name, state: 'queued', started: Date.now(), ended: null }
    const live: Live<VerifyRun> = { run, child: null, stop: new AbortController(), asked: false }
    this.verifying.set(run.id, live)
    this.emit('doctor-verify', run)
    void this.audit(live, argv)
    return new Answer(202, { verify: { ...run }, already: false })
  }

  private async audit(live: Live<VerifyRun>, argv: string[]): Promise<void> {
    const { run } = live
    let answer: VerifyRun['answer']
    let failure: Failure | undefined
    try {
      const got = await this.run(this.host.lfs().spec, argv, {
        read: true, lane: VERIFY_LANE, signal: live.stop.signal, storeRead: run.name.split('/')[0],
        onSpawn: (child) => {
          live.child = child
          if (live.asked) child.kill('SIGTERM')
          if (run.state === 'queued') { run.state = 'running'; this.emit('doctor-verify', run) }
        },
        onProgress: (p: unknown) => {
          const progress = progressOf(p, false)
          if (progress) { run.progress = progress; this.emit('doctor-verify', { ...run, state: 'running' }) }
        },
      })
      if (isVerifyAnswer(got)) answer = got
      else failure = { reason: 'lost', code: 'InvalidAnswer' }
    } catch (error: any) {
      if (!live.asked) failure = failureOf(error)
    }
    clearTimeout(live.timer)
    run.ended = Date.now()
    run.state = answer ? 'done' : live.asked ? 'stopped' : 'failed'
    delete run.progress
    this.verifying.delete(run.id)
    const done: VerifyRun = { ...run, ...(answer ? { answer } : {}), ...(answer && live.asked ? { stopped: true } : {}), ...(failure ? { failure } : {}) }
    if (run.state !== 'stopped') {
      const key = keyOf(run.kind, run.name)
      this.verified.delete(key)
      this.verified.set(key, done)
      if (this.verified.size > MOST_KEPT) this.verified.delete(this.verified.keys().next().value!)
    }
    this.emit('doctor-verify', done)
  }
}

/** A step's verb for its label: the action it takes (`settle`), else its call's verb (`remove`). */
export function verbOf(step: RemedyStep): string {
  const action = step.args?.action
  return typeof action === 'string' && action ? action : step.call.slice(step.call.indexOf('.') + 1)
}
