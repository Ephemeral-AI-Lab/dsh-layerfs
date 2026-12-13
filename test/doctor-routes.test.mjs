// The Doctor page's host routes (`src/host/routes/doctor.ts`) against the
// stand-in CLI (`test/fixtures/doctor-cli.mjs`, real answers per scenario):
// the records tree, doctor calls with their progress, Stop, a lost reply,
// remedies at each safety level (confirmed in place, run as calls, then the
// node checked again), Verify data with its progress and Cancel, and one
// process per call (counted from the stand-in's spawn log).
//   node --test --test-timeout=60000 test/doctor-routes.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { testHost } from './routes-helper.mjs'
import { answerFor, callKey, EXAMPLES, nodesOf } from './fixtures/doctor-scenarios.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = mkdtempSync(join(tmpdir(), 'dsh-doctor-routes-'))
await build({
  absWorkingDir: root,
  stdin: { contents: "export * from './src/host/routes/doctor.ts'\nexport * as cli from './src/host/layerfs/cli.ts'\nexport * as doc from './src/shared/doctor.ts'\n", resolveDir: root, loader: 'ts' },
  outfile: join(out, 'routes.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24', logLevel: 'warning',
})
const R = await import(pathToFileURL(join(out, 'routes.mjs')).href)
const STANDIN = join(root, 'test/fixtures/doctor-cli.mjs')
const dirs = []
test.after(() => { for (const d of [out, ...dirs]) rmSync(d, { recursive: true, force: true }) })

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function until(read, what, ms = 15_000) {
  const end = Date.now() + ms
  for (;;) {
    const value = read()
    if (value) return value
    if (Date.now() > end) assert.fail(`timed out waiting for ${what}`)
    await sleep(10)
  }
}

/** The captured call table (`help --json` of the LayerFS the fixtures came from). */
const TABLE = async () => ({ identity: EXAMPLES.examples.version, calls: EXAMPLES.examples.help.calls })
let n = 0
const id = () => `run-${String(++n).padStart(6, '0')}`
const ENDED = ['done', 'failed', 'stopped']

/** A host over the stand-in in one scenario, with its own folder (the stand-in's state and spawn log). */
function fixture(scenario, { control = {}, options = {}, discovery = TABLE } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-doctor-standin-'))
  dirs.push(dir)
  writeFileSync(join(dir, 'control.json'), JSON.stringify({ scenario, ...control }))
  // the stand-in finds its folder from the home it is given (LAYERFS_ROOT <dir>/home)
  const spec = { cli: STANDIN, home: join(dir, 'home') }
  mkdirSync(spec.home); writeFileSync(join(spec.home, 'layerfs.json'), '{}')
  // the host's own SDK client: a remedy step is rendered to argv as every other call
  const lfs = R.cli.client(spec)
  const run = R.cli.execute
  const t = testHost({ lfs, root: dir, home: spec.home, discovery })
  const checks = new R.DoctorChecks(t.host, run, { budgetMs: 20_000, treeKeepMs: 0, stopGraceMs: 5_000, ...options })
  const spawns = (...words) => (existsSync(join(dir, 'spawns.log')) ? readFileSync(join(dir, 'spawns.log'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l.slice(l.indexOf(' ') + 1))) : [])
    .filter((argv) => words.every((w, i) => argv[i] === w))
  const events = (type, runId) => t.events.filter((e) => e.type === type && (!runId || e.data.id === runId)).map((e) => e.data)
  const ended = (type, runId) => until(() => events(type, runId).find((e) => (type === 'doctor-remedy' ? e.state !== 'running' : ENDED.includes(e.state))), `${type} ${runId} to end`)
  const post = (path, body) => checks.route('POST', path.split('/'), body)
  const start = async (kind, name) => { const runId = id(); const answer = await post('runs', { runs: [{ id: runId, kind, ...(name ? { name } : {}) }] }); return { runId, answer } }
  const doctor = async (kind, name) => { const { runId } = await start(kind, name); return ended('doctor-run', runId) }
  return { dir, checks, spawns, events, ended, post, start, doctor }
}
const refusal = async (promise) => { try { await promise } catch (error) { return error } assert.fail('expected a refusal') }

// ---------------------------------------------------------------- the tree

test('the tree is the records read (`home get --with tree --detail`): no doctor runs', async () => {
  const f = fixture('healthy')
  const tree = await f.checks.route('GET', ['tree'])
  assert.deepEqual(tree.tree, EXAMPLES.examples['home.get.tree'].tree)
  assert.equal(tree.home.version, '2.0.0')
  assert.deepEqual(f.spawns('home', 'get'), [['home', 'get', '--json', '--with', 'tree', '--detail']])
  assert.equal(f.spawns().filter((a) => a[1] === 'doctor').length, 0, 'opening the page runs no doctor')
})

test('a place\'s tree is its `<kind> tree --full --detail`; a kind without one, or a bad name, is refused', async () => {
  const f = fixture('many')
  const store = await f.checks.route('GET', ['tree', 'store', 'local'])
  assert.equal(store.node.id, 'store:local')
  assert.equal(store.node.projects.length, 20)
  assert.equal(store.node.projects_count, 25, 'even --full lists 20: the rest is counted')
  assert.deepEqual(f.spawns('store', 'tree'), [['store', 'tree', '--json', '--full', '--detail', '--', 'local']])
  assert.equal((await refusal(f.checks.route('GET', ['tree', 'project', 'local']))).code, 'InvalidInput')
  assert.equal((await refusal(f.checks.route('GET', ['tree', 'store', 'a b']))).code, 'InvalidInput')
})

test('a LayerFS without the tree, doctor and verify calls is Unsupported', async () => {
  const f = fixture('healthy', { discovery: async () => ({ identity: {}, calls: [{ family: 'home', call: 'get', args: [], options: [] }] }) })
  assert.equal((await refusal(f.checks.route('GET', ['tree']))).code, 'Unsupported')
  assert.equal(f.spawns().length, 0)
})

// ---------------------------------------------------------------- doctor calls

test('Check runs the doctor long and full, with progress: each finished node is an event, the answer is kept', async () => {
  const f = fixture('healthy')
  const { runId, answer } = await f.start('home')
  assert.equal(answer.status, 202)
  const end = await f.ended('doctor-run', runId)
  assert.equal(end.state, 'done')
  assert.equal(end.answer.id, 'home')
  assert.deepEqual(f.spawns('home', 'doctor'), [['home', 'doctor', '--json', '--detail', '--full', '--progress']])
  const progress = f.events('doctor-run', runId).filter((e) => e.progress).map((e) => e.progress)
  assert.equal(progress.length, EXAMPLES.examples['home.doctor.healthy'].progress.length)
  assert.ok(progress.every((p) => p.node && typeof p.node.status === 'string' && typeof p.done === 'number'))
  const held = await f.checks.route('GET', ['results'])
  assert.deepEqual(held.last.map((r) => r.id), [runId])
  assert.deepEqual(held.running, [])
  // the other doctors' words: a Workspace and a project take no --full
  await f.doctor('workspace', 'host:shop')
  await f.doctor('project', 'local/shop')
  assert.deepEqual(f.spawns('workspace', 'doctor'), [['workspace', 'doctor', '--json', '--detail', '--progress', '--', 'host:shop']])
  assert.deepEqual(f.spawns('project', 'doctor'), [['project', 'doctor', '--json', '--detail', '--progress', '--', 'local/shop']])
  // a bucket has no doctor on the Doctor page: Home › Buckets checks it (a listing), and asking here is refused
  assert.equal(R.doc.doctorArgv('bucket', 'r2'), null)
  const off = await refusal(f.start('bucket', 'r2'))
  assert.equal(off.code, 'Unsupported')
  assert.equal(off.status, 410)
  assert.match(off.message, /Home › Buckets/)
  assert.deepEqual(f.spawns('backup', 'doctor'), [])
})

test('a remedy that makes a backup call is refused; the page offers none', async () => {
  assert.equal(R.doc.backupRemedy({ steps: [{ call: 'backup.create', args: {}, safety: 'safe' }] }), true)
  assert.equal(R.doc.backupRemedy({ steps: [{ call: 'store.repair-mount-holders', args: {}, safety: 'safe' }, { call: 'backup.connect', args: {}, safety: 'safe' }] }), true)
  assert.equal(R.doc.backupRemedy({ steps: [{ call: 'store.repair-mount-holders', args: {}, safety: 'safe' }] }), false)
  assert.equal(R.doc.backupRemedy(null), false)
})

test('a buckets list in an answer is not read: no bucket node, finding or rollup reaches the page', () => {
  const tree = { status: 'ok', machines: [{ machine: 'docker', status: 'ok' }], buckets: [{ bucket: 'r2', status: 'error', check: 'backup.key', message: 'key refused' }], buckets_count: 1 }
  assert.deepEqual(R.doc.nodesOf(tree).map((n) => n.id), ['home', 'machine:docker'])
  assert.equal(R.doc.parseId('bucket:r2'), null)
  const run = { id: 'run-buckets-1', kind: 'home', name: null, group: null, state: 'done', started: 1, ended: 2, answer: tree }
  assert.deepEqual(R.doc.openFindings([run]).findings, [])
})

test('a place already being checked is not started twice; its id comes back in `already`', async () => {
  const f = fixture('healthy', { control: { step: 150 } })
  const a = await f.start('store', 'local')
  const b = await f.start('store', 'local')
  assert.deepEqual(b.answer.body.already, [b.runId])
  await f.ended('doctor-run', a.runId)
  assert.equal(f.spawns('store', 'doctor').length, 1)
})

test('Stop sends SIGTERM: LayerFS\'s partial answer is kept, its unfinished nodes not checked `cancelled`', async () => {
  const f = fixture('healthy', { control: { step: 300 } })
  const { runId } = await f.start('home')
  await until(() => f.events('doctor-run', runId).find((e) => e.progress), 'a first progress line')
  assert.deepEqual(await f.post(`runs/${runId}/stop`), { stopped: true })
  const end = await f.ended('doctor-run', runId)
  assert.equal(end.state, 'done')
  assert.equal(end.stopped, true)
  const cancelled = nodesOf(end.answer).filter((x) => x.node.reason === 'cancelled')
  assert.ok(cancelled.length > 0, 'nodes it did not reach are not checked, cancelled')
  assert.equal((await refusal(f.post(`runs/${runId}/stop`))).code, 'NotFound', 'an ended run cannot be stopped')
})

test('a doctor whose reply is lost fails `lost`; the place keeps no other outcome and nothing runs again', async () => {
  const f = fixture('healthy', { control: { lose: ['store.doctor'] } })
  const end = await f.doctor('store', 'local')
  assert.equal(end.state, 'failed')
  assert.equal(end.failure.reason, 'lost')
  assert.equal(f.spawns('store', 'doctor').length, 1, 'one attempt')
})

// ---------------------------------------------------------------- remedies

const remedyOf = async (f) => {
  const end = await f.doctor('store', 'local')
  assert.equal(end.state, 'done')
  return end.answer.remedy
}

test('a disruptive remedy runs only confirmed; its steps run in order as calls, then the Store is checked again', async () => {
  const f = fixture('remedy-disruptive')
  const remedy = await remedyOf(f)
  assert.equal(remedy.safety, 'disruptive')
  const unconfirmed = await refusal(f.post('remedies', { id: 'remedy-1', node: 'store:local', remedy: remedy.id }))
  assert.equal(unconfirmed.code, 'Conflict')
  assert.equal((await refusal(f.post('remedies', { id: 'remedy-1', node: 'store:local', remedy: remedy.id, confirm: 'safe' }))).code, 'Conflict', 'the confirmation names its safety')
  assert.equal(f.spawns('store', 'repair-mount-holders').length, 0)
  const started = await f.post('remedies', { id: 'remedy-2', node: 'store:local', remedy: remedy.id, confirm: 'disruptive' })
  assert.equal(started.status, 202)
  const end = await f.ended('doctor-remedy', 'remedy-2')
  assert.equal(end.state, 'done')
  assert.deepEqual(f.events('doctor-remedy', 'remedy-2').map((e) => e.step), [0, 1, 1])
  assert.deepEqual(end.steps, ['settle', 'release'])
  // each step is its call, by the table's arguments; the shell `argv` line is never what runs
  assert.deepEqual(f.spawns('store', 'repair-mount-holders'), [
    ['store', 'repair-mount-holders', '--json', '--op', '0d849bddff808574173d45e9fbd1417e', '--expect-dead=true', '--', 'local/shop', 'work', 'settle'],
    ['store', 'repair-mount-holders', '--json', '--op', '0d849bddff808574173d45e9fbd1417e', '--expect-dead=true', '--', 'local/shop', 'work', 'release'],
  ])
  // after the last step, that node's doctor runs again
  assert.equal(end.check, 'chk-remedy-2')
  const again = await f.ended('doctor-run', end.check)
  assert.equal(again.group, 'remedy:remedy-2')
  assert.equal(again.answer.status, 'ok', 'the Store answers healthy once its remedy ran')
  assert.equal((await refusal(f.post('remedies', { id: 'remedy-3', node: 'store:local', remedy: remedy.id, confirm: 'disruptive' }))).code, 'Conflict', 'the newest answer offers it no more')
})

for (const safety of ['read', 'safe']) {
  test(`a ${safety} remedy runs on the press, with no confirmation`, async () => {
    const f = fixture(`remedy-${safety}`)
    const remedy = await remedyOf(f)
    assert.equal(remedy.safety, safety)
    await f.post('remedies', { id: `remedy-${safety}`, node: 'store:local', remedy: remedy.id })
    const end = await f.ended('doctor-remedy', `remedy-${safety}`)
    assert.equal(end.state, 'done')
    assert.equal(f.spawns('store', 'repair-mount-holders').length, 1)
    await f.ended('doctor-run', end.check)
  })
}

test('a destructive remedy runs only confirmed `destructive`, as its call (`sandbox remove`)', async () => {
  const f = fixture('remedy-destructive')
  const remedy = await remedyOf(f)
  assert.equal(remedy.safety, 'destructive')
  assert.equal((await refusal(f.post('remedies', { id: 'remedy-d', node: 'store:local', remedy: remedy.id, confirm: 'disruptive' }))).code, 'Conflict')
  await f.post('remedies', { id: 'remedy-d', node: 'store:local', remedy: remedy.id, confirm: 'destructive' })
  const end = await f.ended('doctor-remedy', 'remedy-d')
  assert.equal(end.state, 'done')
  assert.deepEqual(f.spawns('sandbox', 'remove'), [['sandbox', 'remove', '--json', '--', 'sb']])
})

test('a remedy no answer offers is refused; a refused step ends it `refused` with LayerFS\'s words, and nothing after it runs', async () => {
  const f = fixture('remedy-disruptive', { control: { refuse: { 'store.repair_mount_holders': 'Conflict' } } })
  assert.equal((await refusal(f.post('remedies', { id: 'remedy-0', node: 'store:local', remedy: 'store.mount_holders.settle_release', confirm: 'disruptive' }))).code, 'Conflict', 'nothing answered yet')
  const remedy = await remedyOf(f)
  assert.equal((await refusal(f.post('remedies', { id: 'remedy-1', node: 'store:other', remedy: remedy.id, confirm: 'disruptive' }))).code, 'Conflict', 'another node')
  await f.post('remedies', { id: 'remedy-2', node: 'store:local', remedy: remedy.id, confirm: 'disruptive' })
  const end = await f.ended('doctor-remedy', 'remedy-2')
  assert.equal(end.state, 'refused')
  assert.equal(end.refusal.code, 'Conflict')
  assert.equal(f.spawns('store', 'repair-mount-holders').length, 1, 'the second step never ran')
  assert.equal(end.check, undefined, 'no check after a refused remedy')
})

test('a finding with no remedy offers none: its `no_fix_reason` is in the answer', async () => {
  const f = fixture('down')
  const end = await f.doctor('store', 'gone')
  assert.equal(end.answer.status, 'error')
  assert.equal(end.answer.remedy, null)
  assert.match(end.answer.no_fix_reason, /no call restores the file/)
})

// ---------------------------------------------------------------- Verify data

test('Verify data reports its layers\' progress, then layers, problems and their count', async () => {
  const f = fixture('corrupt')
  const v = await f.post('verifies', { id: 'verify-1', kind: 'store', name: 'local' })
  assert.equal(v.status, 202)
  const end = await f.ended('doctor-verify', 'verify-1')
  assert.equal(end.state, 'done')
  assert.deepEqual(f.spawns('store', 'verify'), [['store', 'verify', '--json', '--progress', '--', 'local']])
  const phases = f.events('doctor-verify', 'verify-1').filter((e) => e.progress).map((e) => e.progress.phase)
  assert.deepEqual([...new Set(phases)], ['physical', 'structural', 'content'])
  assert.equal(end.answer.problems_count, 3)
  assert.equal(end.answer.problems.length, 2)
  const held = await f.checks.route('GET', ['results'])
  assert.deepEqual(held.verifies.map((x) => x.id), ['verify-1'])
  // a project's: its Store-wide layer is not checked `project_scope`, never a problem
  const p = await f.post('verifies', { id: 'verify-2', kind: 'project', name: 'local/shop' })
  assert.equal(p.status, 202)
  const pe = await f.ended('doctor-verify', 'verify-2')
  assert.equal(pe.answer.layers.find((l) => l.layer === 'physical').reason, 'project_scope')
  assert.equal((await refusal(f.post('verifies', { id: 'verify-3', kind: 'project', name: 'local' }))).code, 'InvalidInput')
})

test('Cancel sends SIGTERM: the partial answer has its unreached layers not checked `cancelled`', async () => {
  const f = fixture('healthy', { control: { step: 300 } })
  await f.post('verifies', { id: 'verify-c', kind: 'store', name: 'local' })
  await until(() => f.events('doctor-verify', 'verify-c').find((e) => e.progress), 'a first progress line')
  const again = await f.post('verifies', { id: 'verify-d', kind: 'store', name: 'local' })
  assert.equal(again.body.already, true, 'one Verify per Store at a time')
  await f.post('verifies/verify-c/stop')
  const end = await f.ended('doctor-verify', 'verify-c')
  assert.equal(end.state, 'done')
  assert.equal(end.stopped, true)
  assert.ok(end.answer.layers.every((l) => l.status === 'not_checked' && l.reason === 'cancelled'))
  assert.equal(end.answer.problems_count, 0, 'not checked is never a problem')
})

test('Stop and Cancel reach a call still waiting for its Store: it ends at once and never starts', async () => {
  // a Store's Verify holds the Store (one process per Store on this host) until it is cancelled
  const f = fixture('healthy', { control: { hold: 15_000 } })
  await f.post('verifies', { id: 'verify-g', kind: 'store', name: 'local' })
  await until(() => f.spawns('store', 'verify').length, 'the Store Verify to start')
  // a Check on that Store waits for its turn; Stop ends the wait
  const { runId } = await f.start('store', 'local')
  await sleep(100)
  assert.equal(f.events('doctor-run', runId).at(-1).state, 'queued', 'it waits behind the Verify')
  const t0 = Date.now()
  await f.post(`runs/${runId}/stop`)
  const end = await f.ended('doctor-run', runId)
  assert.equal(end.state, 'stopped')
  assert.ok(Date.now() - t0 < 2_000, 'it ends at once, not when the Verify ends')
  assert.deepEqual(f.spawns('store', 'doctor'), [], 'its doctor never started')
  assert.equal(f.events('doctor-verify', 'verify-g').some((e) => ENDED.includes(e.state)), false, 'the Verify still runs')
  // the place is free again: a new Check is a new run, not `already`
  const again = await f.start('store', 'local')
  assert.deepEqual(again.answer.body.already, [])
  await f.post(`runs/${again.runId}/stop`)
  assert.equal((await f.ended('doctor-run', again.runId)).state, 'stopped')
  // a project's Verify waits for the same Store; Cancel ends the wait
  await f.post('verifies', { id: 'verify-p', kind: 'project', name: 'local/shop' })
  await sleep(100)
  assert.equal(f.events('doctor-verify', 'verify-p').at(-1).state, 'queued')
  const t1 = Date.now()
  await f.post('verifies/verify-p/stop')
  assert.equal((await f.ended('doctor-verify', 'verify-p')).state, 'stopped')
  assert.ok(Date.now() - t1 < 2_000, 'Cancel ends the wait at once')
  assert.deepEqual(f.spawns('project', 'verify'), [], 'the project Verify never started')
  await f.post('verifies/verify-g/stop')
  assert.equal((await f.ended('doctor-verify', 'verify-g')).state, 'done')
})

// ---------------------------------------------------------------- remedies over crafted answers
// Answers LayerFS could give but no fixture home produces: a step worse than its
// remedy, a step the call table lacks, a remedy on a daemon. A fake runner
// answers the doctor calls; the steps go to a recording SDK.

/** A host whose doctor calls answer `answerOf(argv)` (a value or a promise) and whose remedy steps are recorded, never run. */
function crafted(answerOf, { refuseStep = 0 } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-doctor-crafted-'))
  dirs.push(dir)
  const steps = []
  const family = (f) => new Proxy({}, {
    get: (_, call) => async (...a) => {
      steps.push([f, call, ...a])
      // LayerFS refuses that step (counted from 1): a refusal changes nothing
      if (steps.length === refuseStep) throw Object.assign(new Error('the holder is live'), { code: 'Conflict', transport: 'refusal' })
      return {}
    },
  })
  const lfs = new Proxy({}, { get: (_, f) => (f === 'spec' ? {} : f === 'then' ? undefined : family(f)) })
  const t = testHost({ lfs, root: dir, home: dir, discovery: TABLE })
  const run = async (_spec, argv, opts) => { opts?.onSpawn?.({ kill() {} }); return answerOf(argv) }
  const checks = new R.DoctorChecks(t.host, run, { budgetMs: 20_000, treeKeepMs: 0, stopGraceMs: 5_000 })
  const events = (type, runId) => t.events.filter((e) => e.type === type && (!runId || e.data.id === runId)).map((e) => e.data)
  const ended = (type, runId) => until(() => events(type, runId).find((e) => (type === 'doctor-remedy' ? e.state !== 'running' : ENDED.includes(e.state))), `${type} ${runId} to end`)
  const post = (path, body) => checks.route('POST', path.split('/'), body)
  const doctor = async (kind, name) => { const runId = id(); await post('runs', { runs: [{ id: runId, kind, ...(name ? { name } : {}) }] }); return ended('doctor-run', runId) }
  return { steps, events, ended, post, doctor }
}
const clone = (v) => JSON.parse(JSON.stringify(v))
const storeAnswer = () => clone(answerFor('remedy-disruptive', 'doctor:store:local').answer)

test('the confirmation follows the worst of the remedy\'s and its steps\' safety', async () => {
  const a = storeAnswer()
  a.remedy.safety = 'safe'
  a.remedy.steps[1].safety = 'destructive'
  const f = crafted(() => a)
  await f.doctor('store', 'local')
  const body = { node: 'store:local', remedy: a.remedy.id }
  assert.equal((await refusal(f.post('remedies', { ...body, id: 'remedy-w1' }))).code, 'Conflict', 'a destructive step is not run on a safe remedy\'s press')
  assert.equal((await refusal(f.post('remedies', { ...body, id: 'remedy-w2', confirm: 'safe' }))).code, 'Conflict')
  assert.equal(f.steps.length, 0)
  await f.post('remedies', { ...body, id: 'remedy-w3', confirm: 'destructive' })
  assert.equal((await f.ended('doctor-remedy', 'remedy-w3')).state, 'done')
  assert.equal(f.steps.length, 2)
  assert.equal(R.doc.safetyOf(a.remedy), 'destructive')
  assert.equal(R.doc.safetyOf({ safety: 'read', steps: [{ safety: 'brand-new' }] }), 'destructive', 'a word the page does not know counts as destructive')
  assert.equal(R.doc.safetyOf({ steps: [{}] }), 'destructive', 'and so does no word at all')
  assert.equal(R.doc.confirms('brand-new'), true, 'an unknown word confirms')
})

test('a remedy with no safety word, on it or its steps, is refused unconfirmed and confirms destructive', async () => {
  const a = storeAnswer()
  delete a.remedy.safety
  for (const step of a.remedy.steps) delete step.safety
  const f = crafted(() => a)
  await f.doctor('store', 'local')
  const body = { node: 'store:local', remedy: a.remedy.id }
  const e = await refusal(f.post('remedies', { ...body, id: 'remedy-n1' }))
  assert.equal(e.status, 409)
  assert.equal(e.code, 'Conflict')
  assert.equal((await refusal(f.post('remedies', { ...body, id: 'remedy-n2', confirm: 'disruptive' }))).code, 'Conflict')
  assert.equal(f.steps.length, 0, 'nothing ran')
  await f.post('remedies', { ...body, id: 'remedy-n3', confirm: 'destructive' })
  assert.equal((await f.ended('doctor-remedy', 'remedy-n3')).state, 'done')
})

test('every step is checked before the first runs: a step the table lacks, or a gap in its positionals, refuses the whole remedy', async () => {
  const lacks = storeAnswer()
  lacks.remedy.steps[1].call = 'store.no-such-call'
  let f = crafted(() => lacks)
  await f.doctor('store', 'local')
  const e1 = await refusal(f.post('remedies', { id: 'remedy-v1', node: 'store:local', remedy: lacks.remedy.id, confirm: 'disruptive' }))
  assert.equal(e1.code, 'InvalidInput')
  assert.equal(f.steps.length, 0, 'step 1 did not run')
  const gap = storeAnswer()
  const [first, ...rest] = Object.keys(gap.remedy.steps[0].args).filter((k) => ['project', 'branch', 'action'].includes(k))
  assert.ok(first && rest.length, 'the step has several positionals')
  delete gap.remedy.steps[0].args[first]
  f = crafted(() => gap)
  await f.doctor('store', 'local')
  const e2 = await refusal(f.post('remedies', { id: 'remedy-v2', node: 'store:local', remedy: gap.remedy.id, confirm: 'disruptive' }))
  assert.equal(e2.code, 'InvalidInput')
  assert.equal(f.steps.length, 0)
})

test('a remedy runs once per answer: pressed again before the node is checked again, it is refused', async () => {
  const a = storeAnswer()
  a.remedy.safety = 'safe'
  for (const s of a.remedy.steps) s.safety = 'safe'
  let release
  const held = new Promise((r) => { release = r })
  let calls = 0
  const f = crafted(() => (++calls === 1 ? a : held.then(() => a)))
  await f.doctor('store', 'local')
  await f.post('remedies', { id: 'remedy-o1', node: 'store:local', remedy: a.remedy.id })
  const end = await f.ended('doctor-remedy', 'remedy-o1')
  assert.equal(end.state, 'done')
  assert.ok(end.check, 'the node is being checked again')
  const again = await refusal(f.post('remedies', { id: 'remedy-o2', node: 'store:local', remedy: a.remedy.id }))
  assert.equal(again.code, 'Conflict')
  assert.equal(f.steps.length, 2, 'its steps ran once')
  release()
  await f.ended('doctor-run', end.check)
  // the newer answer offers it again: it may run again
  await f.post('remedies', { id: 'remedy-o3', node: 'store:local', remedy: a.remedy.id })
  assert.equal((await f.ended('doctor-remedy', 'remedy-o3')).state, 'done')
  assert.equal(f.steps.length, 4)
})

test('a remedy on a daemon, a node no records tree lists, checks its Sandbox again', async () => {
  const sandbox = clone(answerFor('down', callKey('doctor', 'sandbox', 'host')).answer)
  const daemon = nodesOf(sandbox).find((n) => n.id.startsWith('daemon:'))
  assert.ok(daemon, 'the Sandbox answer lists its daemon')
  const step = clone(storeAnswer().remedy.steps[0])
  daemon.node.remedy = { id: 'daemon.restart', safety: 'safe', impact: 'restarts it', steps: [{ ...step, safety: 'safe' }] }
  const f = crafted(() => sandbox)
  await f.doctor('sandbox', 'host')
  await f.post('remedies', { id: 'remedy-dm', node: daemon.id, remedy: 'daemon.restart' })
  const end = await f.ended('doctor-remedy', 'remedy-dm')
  assert.equal(end.state, 'done')
  assert.ok(end.check, 'its place is checked again')
  const check = await f.ended('doctor-run', end.check)
  assert.equal(`${check.kind}:${check.name}`, 'sandbox:host')
})

test('a remedy refused after an earlier step ran checks its node again; one refused at its first step does not', async () => {
  const a = storeAnswer()
  let f = crafted(() => a, { refuseStep: 2 })
  await f.doctor('store', 'local')
  await f.post('remedies', { id: 'remedy-p1', node: 'store:local', remedy: a.remedy.id, confirm: 'disruptive' })
  let end = await f.ended('doctor-remedy', 'remedy-p1')
  assert.equal(end.state, 'refused')
  assert.equal(end.step, 1)
  assert.ok(end.check, 'step 1 ran: the node is checked again')
  f = crafted(() => a, { refuseStep: 1 })
  await f.doctor('store', 'local')
  await f.post('remedies', { id: 'remedy-p2', node: 'store:local', remedy: a.remedy.id, confirm: 'disruptive' })
  end = await f.ended('doctor-remedy', 'remedy-p2')
  assert.equal(end.state, 'refused')
  assert.equal(end.check, undefined, 'nothing changed: no check')
})
