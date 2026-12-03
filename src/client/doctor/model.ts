/**
 * The Doctor page's model (pure; DESIGN-doctor.md): the places and rows come
 * from the records tree (`home get --with tree`, a place's `<kind> tree`),
 * what each node is from the newest doctor answer that covered it, and
 * everything the page says (rollups, header words, Problems, sections) is
 * worked out here from those answers alone. No check list of its own.
 */
import {
  idOf, listsOf, parseId, verdictsOf, worse, WORST_FIRST,
  type DoctorResults, type DoctorRun, type Kind, type Node, type Progress, type RemedyRun, type Status, type TreeAnswer, type Verdict, type VerifyRun,
} from '../../shared/doctor.ts'

// ---------------------------------------------------------------- the world

/** One node the page can show: its tree facts, where it sits, and what is listed under it. */
export interface Item {
  id: string
  kind: Kind
  name: string
  parent: string | null
  /** The node as the newest tree (or, for a node only an answer lists, that answer) gives it. */
  node: Node
  children: string[]
  /** A list cut at 20: how many there are in all (`<list>_count`), by list. */
  counts: Record<string, number>
}

export interface World {
  home: TreeAnswer['home'] | null
  items: Map<string, Item>
}

/** The places of the rail, in its fixed order. */
export const RAIL: ReadonlyArray<{ group: 'machines' | 'stores' | 'sandboxes' | 'buckets', kind: Kind }> = [
  { group: 'machines', kind: 'machine' }, { group: 'stores', kind: 'store' }, { group: 'sandboxes', kind: 'sandbox' }, { group: 'buckets', kind: 'bucket' },
]
/** Kinds that are places: they have a pane of their own. */
export const PLACE_KINDS: readonly Kind[] = ['home', 'machine', 'store', 'sandbox', 'bucket']
export const isPlace = (id: string): boolean => PLACE_KINDS.includes(parseId(id)?.kind as Kind)

/** Facts a node keeps, without its lists and verdict fields (a tree node is replaced by a fresher one whole). */
const VERDICT_KEYS = new Set(['status', 'rollup', 'check', 'message', 'evidence', 'remedy', 'no_fix_reason', 'observed_at', 'took_ms'])
function factsOf(node: Node): Node {
  const out: Node = {}
  for (const [k, v] of Object.entries(node)) if (!Array.isArray(v) && !VERDICT_KEYS.has(k)) out[k] = v
  return out
}

function add(items: Map<string, Item>, node: Node, parent: string | null, forced?: string): string | null {
  const id = forced ?? idOf(node)
  const at = id ? parseId(id) : null
  if (!id || !at) return null
  const old = items.get(id)
  const item: Item = { id, kind: at.kind, name: at.name, parent: parent ?? old?.parent ?? null, node: { ...old?.node, ...factsOf(node) }, children: [], counts: {} }
  items.set(id, item)
  for (const [list, , nodes] of listsOf(node)) {
    for (const child of nodes) {
      const cid = add(items, child, id)
      if (cid && !item.children.includes(cid)) item.children.push(cid)
    }
    const count = node[`${list}_count`]
    if (typeof count === 'number' && count > nodes.length) item.counts[list] = count
  }
  // a list this answer did not carry keeps what the tree had (a short answer of one level)
  if (old) for (const c of old.children) if (!item.children.includes(c) && items.get(c)?.parent === id) item.children.push(c)
  if (old) for (const [k, v] of Object.entries(old.counts)) item.counts[k] ??= v
  return id
}

/**
 * The world: the home's tree, each place's own fresher tree over it, then
 * any node a doctor answer lists that the records do not (under the parent
 * that answer gives it).
 */
export function buildWorld(tree: TreeAnswer | null, places: Readonly<Record<string, Node>>, verdicts: ReadonlyMap<string, Verdict>): World {
  const items = new Map<string, Item>()
  if (tree) add(items, tree.tree, null, 'home')
  else items.set('home', { id: 'home', kind: 'home', name: '', parent: null, node: {}, children: [], counts: {} })
  for (const [id, node] of Object.entries(places)) {
    const old = items.get(id)
    if (!old) continue
    // the place's own tree is the newer word on what is under it
    for (const c of old.children) drop(items, c)
    old.children = []
    old.counts = {}
    add(items, node, old.parent, id)
  }
  for (const [id, v] of verdicts) {
    if (items.has(id) || !v.parent || !items.has(v.parent)) continue
    add(items, v.node, v.parent, id)
    const p = items.get(v.parent)!
    if (!p.children.includes(id)) p.children.push(id)
  }
  return { home: tree?.home ?? null, items }
}

function drop(items: Map<string, Item>, id: string): void {
  const item = items.get(id)
  if (!item) return
  for (const c of item.children) drop(items, c)
  items.delete(id)
}

/** Every item under `id`, itself included. */
export function subtree(world: World, id: string): string[] {
  const out: string[] = []
  const walk = (x: string, depth: number) => {
    const item = world.items.get(x)
    if (!item || depth > 32) return
    out.push(x)
    for (const c of item.children) walk(c, depth + 1)
  }
  walk(id, 0)
  return out
}

// ---------------------------------------------------------------- what the page holds

/** A doctor run in flight: the nodes it has finished so far. */
export interface Running { run: DoctorRun, progress: Progress | null, finished: Record<string, Node>, /** Stop was pressed: its partial answer is on its way. */ stopping?: boolean }

export interface DoctorState {
  tree: TreeAnswer | null
  /** Fresher trees of single places (`<kind> tree`), by place id. */
  places: Record<string, Node>
  /** The last outcome of each doctor call the host holds. */
  last: DoctorRun[]
  running: Record<string, Running>
  remedies: Record<string, RemedyRun>
  /** The last or running Verify of each target, by `kind:name`. */
  verifies: Record<string, VerifyRun>
}

export const emptyState = (): DoctorState => ({ tree: null, places: {}, last: [], running: {}, remedies: {}, verifies: {} })

const targetKey = (kind: string, name: string | null) => `${kind}:${name ?? ''}`

/** What the host holds, over what the page had (a run that ended while the page was away keeps its outcome). */
export function seed(state: DoctorState, held: DoctorResults): DoctorState {
  const running: Record<string, Running> = {}
  for (const run of held.running) running[run.id] = state.running[run.id] ?? { run, progress: null, finished: {} }
  const verifies: Record<string, VerifyRun> = {}
  for (const v of held.verifies) {
    const k = targetKey(v.kind, v.name)
    const had = verifies[k]
    if (!had || (had.state !== 'queued' && had.state !== 'running')) verifies[k] = v
  }
  const remedies: Record<string, RemedyRun> = {}
  for (const r of held.remedies) remedies[r.id] = r
  return { ...state, last: held.last, running, remedies, verifies }
}

/** How long a run the host holds `queued` reads Checking before it reads Waiting to start (F12). */
export const WAIT_SHOWN_MS = 2000

/** One `doctor-run` event. */
export function onRun(state: DoctorState, run: DoctorRun): DoctorState {
  if (run.state === 'queued' || run.state === 'running') {
    const had = state.running[run.id]
    const finished = { ...had?.finished }
    const node = run.progress?.node
    const id = node ? idOf(node) : null
    if (id && node) finished[id] = node
    const { progress, ...bare } = run
    return { ...state, running: { ...state.running, [run.id]: { run: bare, progress: progress ?? had?.progress ?? null, finished, ...(had?.stopping ? { stopping: true } : {}) } } }
  }
  const running = { ...state.running }
  delete running[run.id]
  if (run.state === 'stopped') return { ...state, running }
  const key = targetKey(run.kind, run.name)
  return { ...state, running, last: [...state.last.filter((r) => targetKey(r.kind, r.name) !== key), run] }
}

/** Stop was pressed on a run. */
export const markStopping = (state: DoctorState, id: string): DoctorState =>
  state.running[id] ? { ...state, running: { ...state.running, [id]: { ...state.running[id]!, stopping: true } } } : state

export const onRemedy = (state: DoctorState, run: RemedyRun): DoctorState => ({ ...state, remedies: { ...state.remedies, [run.id]: run } })

export function onVerify(state: DoctorState, run: VerifyRun): DoctorState {
  const key = targetKey(run.kind, run.name)
  // a dropped Cancel answered nothing: the last outcome stays
  if (run.state === 'stopped') {
    const verifies = { ...state.verifies }
    if (verifies[key]?.id === run.id) delete verifies[key]
    return { ...state, verifies }
  }
  return { ...state, verifies: { ...state.verifies, [key]: run } }
}

export const setTree = (state: DoctorState, tree: TreeAnswer): DoctorState => ({ ...state, tree })
export const setPlace = (state: DoctorState, id: string, node: Node): DoctorState => ({ ...state, places: { ...state.places, [id]: node } })

// ---------------------------------------------------------------- the view

export interface View {
  world: World
  verdicts: Map<string, Verdict>
  /** Rollup per item: the worst status in its subtree; null when nothing under it has a verdict. */
  rollup(id: string): Status | null
  status(id: string): Status | null
  verdict(id: string): Node | null
  /** Runs in flight, by the place they check. */
  runFor(id: string): Running | null
}

/** The page's view of a state: the world and every node's newest verdict, progress of runs in flight over it. */
export function viewOf(state: DoctorState): View {
  const treeParents = buildWorld(state.tree, state.places, new Map())
  const parentOf = (id: string) => treeParents.items.get(id)?.parent ?? null
  const verdicts = verdictsOf(state.last, parentOf)
  // what a run in flight has finished is newer than any answer
  for (const r of Object.values(state.running)) {
    for (const [id, node] of Object.entries(r.finished)) verdicts.set(id, { node, parent: verdicts.get(id)?.parent ?? parentOf(id), at: Date.now() })
  }
  const world = buildWorld(state.tree, state.places, verdicts)
  const memo = new Map<string, Status | null>()
  const status = (id: string): Status | null => {
    const s = verdicts.get(id)?.node.status
    return s && WORST_FIRST.includes(s) ? s : null
  }
  const rollup = (id: string, depth = 0): Status | null => {
    if (memo.has(id)) return memo.get(id)!
    let worst = status(id)
    if (depth < 32) for (const c of world.items.get(id)?.children ?? []) worst = worse(worst, rollup(c, depth + 1))
    memo.set(id, worst)
    return worst
  }
  const runFor = (id: string): Running | null => {
    const at = parseId(id)
    return Object.values(state.running).find((r) => r.run.kind === at?.kind && (r.run.name ?? '') === (at?.kind === 'home' ? '' : at?.name)) ?? null
  }
  return { world, verdicts, rollup: (id) => rollup(id), status, verdict: (id) => verdicts.get(id)?.node ?? null, runFor }
}

/** How many nodes under `id` (itself included) are at each status. */
export function countsOf(view: View, id: string): Partial<Record<Status, number>> {
  const out: Partial<Record<Status, number>> = {}
  for (const x of subtree(view.world, id)) {
    const s = view.status(x)
    if (s) out[s] = (out[s] ?? 0) + 1
  }
  return out
}

/** The header's words: the worst status with its count ("2 errors"), else OK; null before any result. */
export function headWords(view: View, id: string): { status: Status, n: number } | null {
  const r = view.rollup(id)
  if (!r) return null
  if (r === 'ok') return { status: 'ok', n: 0 }
  return { status: r, n: countsOf(view, id)[r] ?? 1 }
}

// ---------------------------------------------------------------- labels

/** A node's name as the page writes it: a Workspace's own name, a daemon's Store, the rest by name. */
export function labelOf(item: Pick<Item, 'kind' | 'name'>): string {
  if (item.kind === 'workspace') return item.name.slice(item.name.indexOf(':') + 1)
  if (item.kind === 'daemon') return item.name.slice(item.name.indexOf('/') + 1)
  if (item.kind === 'store_reach') return item.name
  return item.name
}

// ---------------------------------------------------------------- Home's problems

export interface Problem {
  id: string
  status: Status
  message: string | null
  check: string | null
  /** From the outermost place down to the node: places link, the node itself is text. */
  path: Array<{ id: string, kind: Kind, label: string, link: boolean }>
}

/**
 * Every node whose own status is error or warning, and every `not_checked`
 * node with a reason, from the last results; worst first. Blocked nodes are
 * left out: their blocker is listed.
 */
export function problemsOf(view: View): Problem[] {
  const out: Problem[] = []
  for (const [id, v] of view.verdicts) {
    const s = v.node.status
    const listed = s === 'error' || s === 'warning' || (s === 'not_checked' && !v.node.blocked_by && !!v.node.reason)
    if (!listed || id === 'home' && s === 'not_checked') continue
    out.push({ id, status: s!, message: v.node.message ?? null, check: v.node.check ?? null, path: pathOf(view.world, id) })
  }
  return out.sort((a, b) => WORST_FIRST.indexOf(a.status) - WORST_FIRST.indexOf(b.status) || a.id.localeCompare(b.id))
}

export function pathOf(world: World, id: string): Problem['path'] {
  const chain: Problem['path'] = []
  for (let at: string | null = id, guard = 0; at && at !== 'home' && guard < 32; guard++) {
    const item = world.items.get(at)
    const p = item ?? (parseId(at) ? { kind: parseId(at)!.kind, name: parseId(at)!.name, parent: null } : null)
    if (!p) break
    chain.unshift({ id: at, kind: p.kind, label: labelOf(p), link: at !== id && isPlace(at) })
    at = item?.parent ?? null
  }
  if (id === 'home') chain.push({ id, kind: 'home', label: 'home', link: false })
  // the node itself links when it is a place of its own
  if (chain.length) chain[chain.length - 1]!.link = isPlace(id) && id !== 'home'
  return chain
}

// ---------------------------------------------------------------- a place's sections

export type SectionKey = 'problems' | 'self' | 'workers' | 'sandboxes' | 'storesHere' | 'reaches' | 'reachedFrom' | 'projects' | 'daemons' | 'workspaces'

export interface Section {
  key: SectionKey
  rows: string[]
  /** Listed beyond what the answer carries: "N more". */
  more: number
}

const kids = (world: World, id: string, kind: Kind): string[] => (world.items.get(id)?.children ?? []).filter((c) => world.items.get(c)?.kind === kind)

/** The sections of a place's pane, in DESIGN-doctor §2.2's order. */
export function sectionsOf(world: World, id: string): Section[] {
  const item = world.items.get(id)
  if (!item) return []
  const more = (list: string, shown: number) => Math.max(0, (item.counts[list] ?? 0) - shown)
  const all = [...world.items.values()]
  switch (item.kind) {
    case 'home': return [{ key: 'problems', rows: [], more: 0 }, { key: 'self', rows: ['home'], more: 0 }]
    case 'machine': {
      const sandboxes = kids(world, id, 'sandbox')
      const reaches = kids(world, id, 'store_reach')
      return [
        { key: 'self', rows: [id], more: 0 },
        ...(item.node.platform === 'host' || item.node.platform === 'native' ? [] : [{ key: 'workers' as const, rows: kids(world, id, 'worker'), more: 0 }]),
        { key: 'sandboxes', rows: sandboxes, more: more('sandboxes', sandboxes.length) },
        { key: 'storesHere', rows: all.filter((x) => x.kind === 'store' && x.node.engine === 'sqlite' && x.node.machine === item.name).map((x) => x.id), more: 0 },
        { key: 'reaches', rows: reaches, more: more('store_reaches', reaches.length) },
      ]
    }
    case 'store': {
      const projects = kids(world, id, 'project')
      return [
        { key: 'self', rows: [id], more: 0 },
        ...(item.node.engine === 'sqlite' ? [] : [{ key: 'reachedFrom' as const, rows: all.filter((x) => x.kind === 'store_reach' && x.name.split('@')[0] === item.name).map((x) => x.id), more: 0 }]),
        { key: 'projects', rows: projects, more: more('projects', projects.length) },
      ]
    }
    case 'sandbox': {
      const daemons = kids(world, id, 'daemon')
      const workspaces = daemons.flatMap((d) => kids(world, d, 'workspace'))
      const cut = daemons.reduce((n, d) => n + Math.max(0, (world.items.get(d)?.counts.workspaces ?? 0) - kids(world, d, 'workspace').length), 0)
      return [
        { key: 'self', rows: [id], more: 0 },
        { key: 'daemons', rows: daemons, more: more('daemons', daemons.length) },
        { key: 'workspaces', rows: workspaces, more: cut },
      ]
    }
    case 'bucket': return [{ key: 'self', rows: [id], more: 0 }]
    default: return [{ key: 'self', rows: [id], more: 0 }]
  }
}

/** The rail: each group's places, and how many more the home's tree counts than it lists. */
export function railOf(world: World): Array<{ group: typeof RAIL[number]['group'], ids: string[], more: number }> {
  const home = world.items.get('home')
  const all = [...world.items.values()]
  return RAIL.map(({ group, kind }) => {
    const ids = all.filter((x) => x.kind === kind).map((x) => x.id)
    const listed = group === 'sandboxes' ? 0 : home?.counts[group] ?? 0
    const cut = group === 'sandboxes'
      ? all.filter((x) => x.kind === 'machine').reduce((n, m) => n + Math.max(0, (m.counts.sandboxes ?? 0) - kids(world, m.id, 'sandbox').length), 0)
      : Math.max(0, listed - ids.length)
    return { group, ids, more: cut }
  })
}

/** Rows whose dependency kept them from being checked, as one line: the node blocked by it is in its answer, its own children are not. */
export function blockedLine(view: View, rows: readonly string[]): { by: string, ids: string[] } | null {
  const silent = rows.filter((r) => !view.status(r))
  if (!silent.length || silent.length !== rows.length) return null
  const parent = view.world.items.get(silent[0]!)?.parent
  const p = parent ? view.verdict(parent) : null
  return parent && p && (p.status === 'not_checked' || p.status === 'error') ? { by: parent, ids: silent } : null
}

// ---------------------------------------------------------------- evidence

/** A finding's evidence as `key: value` pieces: nested lists and maps flattened, at most `most`. */
export function evidenceOf(evidence: unknown, most = 8): Array<{ key: string, value: string }> {
  const out: Array<{ key: string, value: string }> = []
  const put = (key: string, v: unknown, depth: number) => {
    if (out.length >= most || v === null || v === undefined) return
    if (Array.isArray(v)) { v.forEach((x, i) => put(v.length > 1 ? `${key}[${i}]` : key, x, depth + 1)); return }
    if (typeof v === 'object') {
      if (depth > 3) return
      for (const [k, x] of Object.entries(v as Record<string, unknown>)) put(key ? `${key}.${k}` : k, x, depth + 1)
      return
    }
    out.push({ key, value: String(v) })
  }
  if (evidence && typeof evidence === 'object' && !Array.isArray(evidence)) for (const [k, v] of Object.entries(evidence)) put(k, v, 0)
  else put('evidence', evidence, 0)
  return out
}
