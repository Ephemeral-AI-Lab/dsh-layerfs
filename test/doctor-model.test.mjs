// The Doctor page's model (`src/client/doctor/model.ts`) and the answer
// helpers it shares with the host (`src/shared/doctor.ts`), on the real
// answers of doctor-examples.json: statuses and rollups, newest verdicts
// across answers, progress over a running check, Problems, sections, the rail
// and "N more", evidence.
//   node --test test/doctor-model.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { answerFor, doneRun, EXAMPLES, real, treeAnswer } from './fixtures/doctor-scenarios.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = mkdtempSync(join(tmpdir(), 'dsh-doctor-model-'))
await build({
  absWorkingDir: root,
  stdin: { contents: "export * as dm from './src/client/doctor/model.ts'\nexport * as doc from './src/shared/doctor.ts'\n", resolveDir: root, loader: 'ts' },
  outfile: join(out, 'model.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24', logLevel: 'warning',
})
const { dm, doc } = await import(pathToFileURL(join(out, 'model.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))

const tree = (scenario = 'healthy') => ({ at: 1, home: { home: '/capture/home', state: 'ready', version: '2.0.0', generation: 1, reason: null, fix: null }, tree: treeAnswer(scenario).tree })
/** The page's state with these doctor answers held (oldest first). */
function stateWith(runs, scenario = 'healthy') {
  return dm.seed(dm.setTree(dm.emptyState(), tree(scenario)), { last: runs, running: [], remedies: [], verifies: [] })
}
const answer = (scenario, call) => answerFor(scenario, call).answer

test('the answers say what they say: their shapes are the 27dcb85dc6 runtime\'s', () => {
  assert.equal(EXAMPLES.layerfs.commit, '27dcb85dc6fa45cb3c65396d2e6957bfa6ed4109')
  assert.ok(doc.hasDoctorCalls(EXAMPLES.examples.help.calls))
  for (const key of ['home.doctor.healthy', 'home.doctor.daemon-down', 'store.doctor.gone', 'machine.doctor.docker']) {
    for (const { node } of doc.nodesOf(real(key))) assert.ok(doc.isStatus(node.status), `${key}: ${doc.idOf(node)} has a status`)
  }
  assert.ok(doc.isVerifyAnswer(real('store.verify.local')))
})

test('each status, and the rollup: the worst in a subtree, the node itself included', () => {
  const v = dm.viewOf(stateWith([doneRun('home', null, answer('down', 'doctor:home'))]))
  assert.equal(v.status('machine:docker'), 'notice')
  assert.equal(v.status('worker:docker'), 'not_checked')
  assert.equal(v.status('daemon:host/local'), 'error')
  assert.equal(v.status('store:local'), 'ok')
  assert.equal(v.status('home'), 'ok')
  assert.equal(v.rollup('machine:docker'), 'not_checked', 'a blocked worker under a notice')
  assert.equal(v.rollup('sandbox:host'), 'error')
  assert.equal(v.rollup('machine:macos-host'), 'error')
  assert.equal(v.rollup('home'), 'error')
  assert.deepEqual(dm.headWords(v, 'home'), { status: 'error', n: 2 }, '"2 errors": the daemon and the missing Store')
  const w = dm.viewOf(stateWith([doneRun('home', null, answer('warning', 'doctor:home'))]))
  assert.equal(w.status('machine:macos-host'), 'warning')
  assert.deepEqual(dm.headWords(w, 'machine:macos-host'), { status: 'warning', n: 1 })
  const ok = dm.viewOf(stateWith([doneRun('store', 'local', answer('healthy', 'doctor:store:local'))]))
  assert.deepEqual(dm.headWords(ok, 'store:local'), { status: 'ok', n: 0 })
  assert.equal(dm.headWords(dm.viewOf(stateWith([])), 'home'), null, 'no result yet: not checked')
  assert.deepEqual(doc.WORST_FIRST, ['error', 'warning', 'not_checked', 'notice', 'ok'])
})

test('a blocked node keeps its `blocked_by`; the dependency is what Problems lists', () => {
  const v = dm.viewOf(stateWith([doneRun('home', null, answer('down', 'doctor:home'))]))
  assert.deepEqual(v.verdict('workspace:host:shop').blocked_by, { daemon: 'host/local', status: 'error' })
  assert.deepEqual(v.verdict('worker:docker').blocked_by, { machine: 'docker', status: 'notice' }, 'a notice blocks the worker (the answer wins over "notice blocks nothing")')
  const problems = dm.problemsOf(v)
  assert.deepEqual(problems.map((p) => p.id), ['daemon:host/local', 'store:gone'])
  // the path: places link, the node itself does not unless it is a place
  assert.deepEqual(problems[0].path.map((s) => [s.label, s.link]), [['macos-host', true], ['host', true], ['local', false]])
  assert.deepEqual(problems[1].path.map((s) => [s.label, s.link]), [['gone', true]])
})

test('a `not_checked` node with a reason (timeout, busy, lost, incomplete) is a problem; cancelled is said where it is', () => {
  for (const reason of ['timeout', 'busy', 'lost', 'incomplete']) {
    const v = dm.viewOf(stateWith([doneRun('store', 'local', answer(`nc-${reason}`, 'doctor:store:local'))]))
    const nc = [...v.verdicts].filter(([, x]) => x.node.status === 'not_checked')
    assert.equal(nc.length, 1, reason)
    assert.equal(nc[0][1].node.reason, reason)
    assert.deepEqual(dm.problemsOf(v).map((p) => [p.id, p.status]), [[nc[0][0], 'not_checked']], reason)
    assert.equal(v.rollup('store:local'), 'not_checked', reason)
  }
})

test('a newer answer replaces what older ones said about its subtree', () => {
  const home = doneRun('home', null, answer('down', 'doctor:home'), 1000)
  const sandbox = doneRun('sandbox', 'host', answer('healthy', 'doctor:sandbox:host'), 2000)
  const v = dm.viewOf(stateWith([home, sandbox]))
  assert.equal(v.status('daemon:host/local'), 'ok', 'the Sandbox\'s newer answer')
  assert.equal(v.status('workspace:host:shop'), 'ok')
  assert.equal(v.status('store:gone'), 'error', 'outside that subtree the home\'s answer stands')
  assert.equal(v.rollup('home'), 'error')
  // and the other way: a newer home answer replaces the Sandbox's
  const again = dm.viewOf(stateWith([sandbox, { ...home, ended: 3000 }]))
  assert.equal(again.status('daemon:host/local'), 'error')
  assert.equal(doc.openFindings([home, sandbox]).findings.length, 1, 'the Overview counts the newest verdicts too')
})

test('a running check: each progress line\'s node shows at once; the end replaces them with the answer', () => {
  let s = stateWith([])
  const run = { id: 'run-00000001', kind: 'home', name: null, group: null, state: 'running', started: 1, ended: null }
  for (const line of answerFor('down', 'doctor:home').progress.slice(0, 4)) s = dm.onRun(s, { ...run, progress: line })
  let v = dm.viewOf(s)
  assert.ok(v.runFor('home'), 'the home is being checked')
  assert.equal(v.status('machine:macos-host'), 'ok')
  assert.equal(s.running[run.id].progress.phase, answerFor('down', 'doctor:home').progress[3].phase)
  s = dm.markStopping(s, run.id)
  assert.equal(s.running[run.id].stopping, true)
  s = dm.onRun(s, { ...run, state: 'done', ended: 9, answer: answer('down', 'doctor:home'), stopped: true })
  v = dm.viewOf(s)
  assert.equal(v.runFor('home'), null)
  assert.equal(v.status('daemon:host/local'), 'error')
  assert.equal(s.last.at(-1).stopped, true)
  // a run dropped before it answered (stopped while queued) leaves the last outcome as it was
  const before = s.last
  s = dm.onRun(s, { ...run, id: 'run-00000002', state: 'stopped', ended: 10 })
  assert.equal(s.last, before)
})

test('sections by kind, in the design\'s order; a Store\'s 25 projects list 20 and "5 more"', () => {
  const s = dm.setPlace(stateWith([]), 'store:local', real('store.tree.local.many'))
  const world = dm.viewOf(s).world
  assert.deepEqual(dm.sectionsOf(world, 'home').map((x) => x.key), ['problems', 'self'])
  assert.deepEqual(dm.sectionsOf(world, 'machine:docker').map((x) => x.key), ['self', 'workers', 'sandboxes', 'storesHere', 'reaches'])
  assert.deepEqual(dm.sectionsOf(world, 'machine:macos-host').map((x) => x.key), ['self', 'sandboxes', 'storesHere', 'reaches'], 'the host has no worker')
  assert.deepEqual(dm.sectionsOf(world, 'machine:macos-host').find((x) => x.key === 'storesHere').rows, ['store:local'])
  assert.deepEqual(dm.sectionsOf(world, 'sandbox:host').map((x) => [x.key, x.rows]), [['self', ['sandbox:host']], ['daemons', ['daemon:host/local']], ['workspaces', ['workspace:host:shop']]])
  const store = dm.sectionsOf(world, 'store:local')
  assert.deepEqual(store.map((x) => x.key), ['self', 'projects'], 'a sqlite Store is reached from nowhere else')
  assert.equal(store[1].rows.length, 20)
  assert.equal(store[1].more, 5)
  const rail = dm.railOf(world)
  assert.deepEqual(rail.map((g) => g.group), ['machines', 'stores', 'sandboxes'], 'no Buckets group: Home › Buckets checks buckets')
  assert.deepEqual(rail[0].ids, ['machine:docker', 'machine:macos-host'])
  assert.deepEqual(rail[2].ids, ['sandbox:host'])
})

test('a node only an answer lists sits under the parent that answer gives it', () => {
  const v = dm.viewOf(stateWith([doneRun('home', null, answer('down', 'doctor:home'))]))
  assert.equal(v.world.items.get('store:gone')?.parent, 'home')
  assert.equal(v.world.items.get('project:gone/app')?.parent, 'store:gone')
  assert.ok(dm.railOf(v.world)[1].ids.includes('store:gone'))
})

test('evidence: flat `key: value` pieces, nested lists and maps flattened', () => {
  const remedy = answerFor('remedy-disruptive', 'doctor:store:local').answer
  const ev = dm.evidenceOf(remedy.evidence)
  assert.deepEqual(ev.find((e) => e.key === 'holders.operation'), { key: 'holders.operation', value: '0d849bddff808574173d45e9fbd1417e' })
  assert.deepEqual(ev.find((e) => e.key === 'holder_count'), { key: 'holder_count', value: '1' })
  assert.deepEqual(dm.evidenceOf({ cause: 'connection_refused' }), [{ key: 'cause', value: 'connection_refused' }])
  assert.equal(dm.evidenceOf({ a: Array.from({ length: 20 }, (_, i) => i) }).length, 8, 'at most eight')
})

test('the calls: doctors long and full where they take it, trees and verifies with their words', () => {
  assert.deepEqual(doc.doctorArgv('home'), ['home', 'doctor', '--detail', '--full', '--progress'])
  assert.deepEqual(doc.doctorArgv('machine', 'docker'), ['machine', 'doctor', '--detail', '--full', '--progress', '--', 'docker'])
  assert.deepEqual(doc.doctorArgv('workspace', 'host:shop'), ['workspace', 'doctor', '--detail', '--progress', '--', 'host:shop'])
  assert.equal(doc.doctorArgv('daemon', 'host/local'), null, 'a daemon has no doctor of its own')
  assert.equal(doc.doctorArgv('home', 'x'), null)
  assert.deepEqual(doc.treeArgv('store', 'local'), ['store', 'tree', '--full', '--detail', '--', 'local'])
  assert.deepEqual(doc.verifyArgv('project', 'local/shop'), ['project', 'verify', '--progress', '--', 'local/shop'])
  assert.equal(doc.verifyArgv('store', 'local/shop'), null)
  assert.deepEqual(doc.doctorTargetOf('daemon:host/local', (id) => ({ 'daemon:host/local': 'sandbox:host' })[id] ?? null), { kind: 'sandbox', name: 'host' })
  assert.equal(doc.confirms('disruptive') && doc.confirms('destructive') && !doc.confirms('safe') && !doc.confirms('read'), true)
})
