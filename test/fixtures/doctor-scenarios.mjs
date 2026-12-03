// The Doctor page's scenario world: what the stand-in CLI (doctor-cli.mjs)
// answers in each scenario, built only from the answers in
// doctor-examples.json (real LayerFS answers, and the `derived` ones that
// change a real answer where one host cannot reproduce the case).
//
// A scenario names, per call, the example that answers it. Calls it does not
// name answer as `healthy` does.
import { readFileSync } from 'node:fs'

const FILE = new URL('./doctor-examples.json', import.meta.url)
export const EXAMPLES = JSON.parse(readFileSync(FILE, 'utf8'))
const ex = EXAMPLES.examples

/** A real example's answer (a copy). */
export const real = (key) => {
  const e = ex[key]
  if (!e) throw new Error(`no example ${key}`)
  return structuredClone(e.answer !== undefined && e.progress !== undefined ? e.answer : e)
}
/** A real example's progress lines (a copy). */
export const progressOf = (key) => structuredClone(ex[key]?.progress ?? [])
/** A derived example's answer (a copy), and the real example it changes. */
export const derived = (key) => {
  const d = ex.derived[key]
  if (!d) throw new Error(`no derived example ${key}`)
  return structuredClone(d.answer)
}
export const derivedFrom = (key) => ex.derived[key].from

/** A key of a call: `tree:home`, `tree:store:local`, `doctor:home`, `doctor:store:local`, `verify:project:local/shop`. */
export const callKey = (verb, kind, name) => (kind === 'home' ? `${verb}:home` : `${verb}:${kind}:${name}`)

const HEALTHY = {
  'tree:home': 'home.get.tree',
  'tree:machine:macos-host': 'machine.tree.macos-host',
  'tree:machine:docker': 'machine.tree.docker',
  'tree:sandbox:host': 'sandbox.tree.host',
  'tree:store:local': 'store.tree.local',
  'doctor:home': 'home.doctor.healthy',
  'doctor:machine:docker': 'machine.doctor.docker',
  'doctor:store:local': 'store.doctor.local',
  'doctor:sandbox:host': 'sandbox.doctor.host',
  'doctor:workspace:host:shop': 'workspace.doctor.host:shop',
  'doctor:project:local/shop': 'project.doctor.local/shop',
  'verify:store:local': 'store.verify.local',
  'verify:project:local/shop': 'project.verify.local/shop',
}

/**
 * Each scenario: the examples that answer its calls (`derived:<key>` for a
 * derived one), and what a remedy changes (`after`: the calls that answer
 * otherwise once every step of the remedy ran).
 */
export const SCENARIOS = {
  healthy: {},
  /** The host daemon is gone: an error with no fix, a blocked Workspace, a missing Store and a stopped machine (notice) blocking its worker. */
  down: {
    'doctor:home': 'home.doctor.daemon-down',
    'doctor:sandbox:host': 'sandbox.doctor.host.daemon-down',
    'doctor:store:gone': 'store.doctor.gone',
    'verify:store:gone': 'store.verify.gone',
  },
  warning: { 'doctor:home': 'derived:home.doctor.warning' },
  'remedy-read': { 'doctor:store:local': 'derived:store.doctor.remedy.read', after: { 'doctor:store:local': 'store.doctor.local' } },
  'remedy-safe': { 'doctor:store:local': 'derived:store.doctor.remedy.safe', after: { 'doctor:store:local': 'store.doctor.local' } },
  'remedy-disruptive': { 'doctor:store:local': 'derived:store.doctor.remedy.disruptive', after: { 'doctor:store:local': 'store.doctor.local' } },
  'remedy-destructive': { 'doctor:store:local': 'derived:store.doctor.remedy.destructive', after: { 'doctor:store:local': 'store.doctor.local' } },
  'nc-timeout': { 'doctor:store:local': 'derived:store.doctor.not_checked.timeout' },
  'nc-busy': { 'doctor:store:local': 'derived:store.doctor.not_checked.busy' },
  'nc-lost': { 'doctor:store:local': 'derived:store.doctor.not_checked.lost' },
  'nc-incomplete': { 'doctor:store:local': 'derived:store.doctor.not_checked.incomplete' },
  corrupt: { 'verify:store:local': 'derived:store.verify.problems' },
  /** A Store with 25 projects: its tree lists 20 and counts 25. */
  many: { 'tree:store:local': 'store.tree.local.many' },
}

/** The example key that answers `call` in `scenario` (after a remedy ran, when `remedied`). */
export function exampleFor(scenario, call, remedied = false) {
  const s = SCENARIOS[scenario] ?? {}
  return (remedied ? s.after?.[call] : undefined) ?? s[call] ?? HEALTHY[call] ?? null
}

/** An answer and its progress lines for one call, or null when the scenario has none. */
export function answerFor(scenario, call, remedied = false) {
  const key = exampleFor(scenario, call, remedied)
  if (!key) return null
  if (key.startsWith('derived:')) {
    const d = key.slice('derived:'.length)
    return { key, answer: derived(d), progress: progressOf(derivedFrom(d)) }
  }
  return { key, answer: real(key), progress: progressOf(key) }
}

/** The records tree a page reads first (`GET /api/doctor/tree`'s answer is this, with `at`). */
export const treeAnswer = (scenario = 'healthy') => real(exampleFor(scenario, 'tree:home'))

/**
 * The partial answer a doctor gives on SIGTERM: the real cancelled home
 * answer for the home, else the node itself, not checked, `cancelled`.
 */
export function cancelledDoctor(full) {
  if (idOf(full) === 'home') return real('home.doctor.cancelled')
  const out = {}
  for (const [k, v] of Object.entries(full)) if (!Array.isArray(v) && !['check', 'message', 'evidence', 'remedy', 'no_fix_reason', 'rollup'].includes(k)) out[k] = v
  return { ...out, status: 'not_checked', reason: 'cancelled', rollup: { status: 'not_checked', not_checked: 1 } }
}

/** The partial answer a Verify gives on SIGTERM (the real cancelled one, of this Store or project). */
export function cancelledVerify(full) {
  const c = structuredClone(ex['store.verify.big.cancelled'].answer)
  c.store = full.store
  if (full.project) c.project = full.project
  c.engine = full.engine
  return c
}

const KINDS = ['machine', 'worker', 'sandbox', 'daemon', 'workspace', 'store', 'store_reach', 'project', 'bucket']
/** A node's id, as the page's model makes it. */
export function idOf(node) {
  if (!node || typeof node !== 'object') return null
  if (typeof node.id === 'string') return node.id
  for (const k of KINDS) if (typeof node[k] === 'string') return `${k}:${node[k]}`
  return null
}

/** Every node of an answer with its id, parents first. */
export function nodesOf(root, parent = null, into = []) {
  const id = idOf(root) ?? (parent === null ? 'home' : null)
  if (!id) return into
  into.push({ id, parent, node: root })
  for (const v of Object.values(root)) if (Array.isArray(v)) for (const c of v) if (c && typeof c === 'object') nodesOf(c, id, into)
  return into
}

/** A doctor run as the host holds it (`GET /api/doctor/results` `last`), for model tests. */
export function doneRun(kind, name, answer, ended = 1000) {
  return { id: `r-${kind}-${name ?? 'home'}-${ended}`, kind, name: name ?? null, group: null, state: 'done', started: ended - 10, ended, answer }
}
