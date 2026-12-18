// Stop wherever a progress bar shows (owner 2026-12-12): every Store job kind
// stops until its point of no return (jobs.ts NO_STOP), a move's second half
// never starts after a Stop between halves, an Add project (projects.ts
// stopInit) stops until it records, and every bar has its Stop: Home's Store
// and project rows, the nav chip, the Store page's Add project card, the New
// project dialog.
//   node --test test/stop-everywhere.test.mjs
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-stop-everywhere-'))
after(() => rmSync(out, { recursive: true, force: true }))
const bundle = async (contents, name) => {
  await build({ absWorkingDir: root, stdin: { contents, resolveDir: root, loader: 'ts' }, outfile: join(out, name), bundle: true, format: 'esm', platform: 'node', target: 'node24', logLevel: 'warning', packages: 'external' })
  return import(pathToFileURL(join(out, name)).href)
}
const H = await bundle("export { Storage } from './src/host/routes/storage.ts'\nexport { Projects, INIT_NO_STOP } from './src/host/routes/projects.ts'\nexport * from './src/host/routes/jobs.ts'", 'host.mjs')
const M = await bundle("export * from './src/client/storage/model.ts'\nexport * from './src/client/storage/inits.ts'", 'model.mjs')
const src = (p) => readFileSync(join(root, p), 'utf8')
const t = (key, vars = {}) => `${key}${Object.keys(vars).length ? ' ' + JSON.stringify(vars) : ''}`
const refusal = (code, message, detail = null) => Object.assign(new Error(message), { code, detail, transport: 'refusal' })
const until = async (fn, ms = 5000) => {
  const end = Date.now() + ms
  while (!fn()) { if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 5)) }
}

let n = 0
function storage() {
  const dir = join(out, `home-${n++}`)
  const lfs = { store: { list: async () => ({ items: [] }), get: async () => ({}) }, machine: { list: async () => ({ items: [] }) }, home: { get: async () => ({ tree: { buckets: [] } }) } }
  const kills = []
  const host = { home: join(dir, 'home'), jobs: join(dir, 'jobs'), stats: join(dir, 'stats'), lfs: () => lfs, discover: async () => ({ calls: [] }), emit: () => {}, log: () => {} }
  const svc = new H.Storage(host, (pid, signal) => kills.push([pid, signal]))
  return { svc, kills }
}

test('host: every kind stops before its point of no return and refuses past it', async () => {
  for (const [kind, ok, past] of [['push', 'send', 'install'], ['pull', 'verify', 'record'], ['compact', 'build', 'install'], ['backup', 'upload', null], ['restore', 'download', 'install']]) {
    const { svc, kills } = storage()
    const ctl = {}
    const job = svc.start(kind, 'ex378', 'docker', null, (on_progress, _step, hooks) => new Promise((resolve, reject) => Object.assign(ctl, { resolve, reject, spawn: hooks.on_spawn, phase: (p) => on_progress({ phase: p }) })))
    ctl.spawn(700)
    if (past) {
      ctl.phase(past)
      assert.throws(() => svc.stop(job.id), (e) => e.status === 409 && e.code === 'Busy', `${kind} refuses in ${past}`)
      assert.deepEqual(kills, [], `${kind}: nothing signalled in ${past}`)
    }
    ctl.phase(ok)
    // a phase recorded again (the same name) is still the current one
    if (past) svc.jobs.get(job.id).phase = ok
    assert.equal(svc.stop(job.id).stopping, true, `${kind} stops in ${ok}`)
    assert.deepEqual(kills, [[700, 'SIGTERM']])
    ctl.reject(refusal('Stopped', `stopped in ${ok}`, { phase: ok, committed: false }))
    await until(() => svc.jobs.get(job.id).ended)
    assert.equal(svc.jobs.get(job.id).outcome, 'stopped', `${kind} ends stopped`)
  }
})

test('host: a Stop between a move\'s halves keeps the second from starting; the Store stays on this computer', async () => {
  const { svc } = storage()
  let pushed = false
  let release
  const gate = new Promise((r) => { release = r })
  const job = svc.start('move', 'ex378', 'docker', null, async (_p, step) => {
    step('pull', 'lima')
    await gate
    step('push')
    pushed = true
  })
  await until(() => svc.jobs.get(job.id).half === 'pull')
  svc.stop(job.id)
  release()
  await until(() => svc.jobs.get(job.id).ended)
  const ended = svc.jobs.get(job.id)
  assert.equal(pushed, false)
  assert.equal(ended.outcome, 'stopped')
  assert.equal(ended.half, 'push')
  assert.equal(ended.summary, 'Stopped · Store stays on this computer')
})

function projects(init) {
  const dir = join(out, `proj-${n++}`)
  const events = []
  const kills = []
  // the end words' size: main's head, then its count at that Commit (project-stats.ts)
  const lfs = { project: { init, stats: async () => ({ size: 1294637384 }) }, branch: { get: async () => ({ commit: `12${'c'.repeat(64)}` }) } }
  const host = { root: join(dir, 'root'), home: join(dir, 'home'), stats: join(dir, 'stats'), lfs: () => lfs, emit: (type, data) => events.push([type, data]), log: () => {} }
  const svc = new H.Projects(host, (pid, signal) => kills.push([pid, signal]))
  return { svc, events, kills }
}

test('host: an Add project stops with SIGTERM, ends stopped with no error, and refuses while it records', async () => {
  const ctl = {}
  const { svc, events, kills } = projects((key, folder, opts) => new Promise((resolve, reject) => Object.assign(ctl, { resolve, reject, opts })))
  const job = await svc.create({ store: 'shop', name: 'web', source: undefined })
  await until(() => ctl.opts)
  ctl.opts.on_progress({ phase: 'send', done: 10, total: 100 })
  ctl.opts.on_spawn(811)
  const asked = svc.stopInit(job.id)
  assert.equal(asked.stopping, true)
  assert.deepEqual(kills, [[811, 'SIGTERM']])
  svc.stopInit(job.id)
  assert.equal(kills.length, 1, 'a second press sends nothing more')
  ctl.reject(refusal('Stopped', 'stopped in send', { phase: 'send', committed: false }))
  await until(() => svc.inits.get(job.id).ended)
  const ended = svc.inits.get(job.id)
  assert.equal(ended.outcome, 'stopped')
  assert.equal(ended.step, 'stopped')
  assert.equal(ended.error, null)
  assert.ok(events.some(([type, e]) => type === 'project-init' && e.job.id === job.id && e.job.outcome === 'stopped'), 'its end is an event')
  assert.throws(() => svc.stopInit(job.id), (e) => e.status === 409)
  // a second Add project: refused in record, made, sized and timed
  const two = {}
  const p2 = projects((key, folder, opts) => new Promise((resolve, reject) => Object.assign(two, { resolve, reject, opts })))
  let changed = 0
  p2.svc.initEnded = () => { changed++ }
  const job2 = await p2.svc.create({ store: 'shop', name: 'api' })
  await until(() => two.opts)
  two.opts.on_progress({ phase: 'install', alive_ms: 3000 })
  two.opts.on_progress({ phase: 'record' })
  assert.throws(() => p2.svc.stopInit(job2.id), (e) => e.status === 409 && e.code === 'Busy')
  two.resolve({ project: 'shop/api' })
  await until(() => p2.svc.inits.get(job2.id).ended)
  const made = p2.svc.inits.get(job2.id)
  assert.equal(made.outcome, 'succeeded')
  assert.equal(made.size, 1294637384)
  assert.deepEqual(made.phases.map((p) => p.phase), ['install', 'record'])
  assert.equal(changed, 1, 'the Storage view is read again')
})

test('the client: Stop reasons by kind, Add project percent and words', () => {
  const j = (over) => ({ kind: 'move', store: 'ex378', target: 'docker', ended: null, phase: 'send', half: 'push', ...over })
  assert.equal(M.stopBlocked(j({}), t), null)
  assert.match(M.stopBlocked(j({ phase: 'record' }), t), /^jobStopPast/)
  assert.match(M.stopBlocked(j({ kind: 'compact', phase: 'swap' }), t), /^jobStopPast/)
  assert.equal(M.stopBlocked(j({ kind: 'backup', phase: 'upload' }), t), null)
  assert.equal(M.endedWords(j({ ended: 9, outcome: 'stopped' }), t), 'jobMoveStoppedHome {"store":"ex378"}')
  assert.equal(M.endedWords(j({ kind: 'compact', ended: 9, outcome: 'stopped' }), t), 'jobStoppedStore {"store":"ex378"}')
  const init = (over) => ({ id: 'i', name: 'shop/web', store: 'shop', started: 0, ended: null, step: 'send', phases: [], progress: { phase: 'send', done: 50, total: 100 }, ...over })
  assert.equal(M.initPercent(init({})), 33)
  assert.equal(M.initPercent(init({ step: 'install', progress: { phase: 'install', done: null, total: null } })), null, 'an import counts no bytes: no percent')
  assert.equal(M.initStoppable(init({ step: 'record' })), false)
  assert.equal(M.initStoppable(init({ stopping: true })), false)
  assert.equal(M.initStoppable(init({})), true)
})

test('the client reads an Add project event from its data', () => {
  assert.match(src('src/client/storage/inits.ts'), /onEvent\('project-init', \(e\) => \{ const job = \(e\.data as/)
})

test('every progress bar has its Stop', () => {
  assert.match(src('src/client/storage/StoreRows.tsx'), /<JobLine job=\{job\} t=\{t\} onStop=\{on\.stopJob/)
  assert.match(src('src/client/storage/ProjectTable.tsx'), /onStop=\{\(\) => stopStorageJob\(api, job\.id\)\}/)
  assert.match(src('src/client/storage/HomeCards.tsx'), /<StopIcon /)
  const nav = src('src/client/storage/Nav.tsx')
  assert.match(nav, /<StopIcon label=\{first\.stop\.label\}/)
  assert.match(nav, /key=\{`\$\{j\.key\}:stop`\}/, 'several jobs: a Stop row under each')
  assert.match(nav, /onStopInit/)
  assert.match(nav, /onStopExport/)
  assert.match(src('src/client/storage/InitProgress.tsx'), /data-job-stop=/)
  assert.match(src('src/client/storage/StorePage.tsx'), /<InitList api=\{api\} jobs=\{inits\}/)
  assert.match(src('src/client/storage/HomeOverview.tsx'), /<InitList api=\{mc\.api\} jobs=\{inits\}/)
  // each row of the grouped list has its Stop
  assert.match(src('src/client/storage/InitProgress.tsx'), /function InitRow[\s\S]*<StopIcon label=\{t\('initStopTitle'/)
  assert.match(src('src/client/projects/setup/ProjectDialog.tsx'), /onStop=\{\(\) => stopInit\(api, initJob\.id\)\}/)
  // the Add project dialog no longer waits: no deadline, no raw phase
  const dialogs = src('src/client/storage/dialogs.tsx')
  assert.doesNotMatch(dialogs, /120_000/)
  assert.match(dialogs, /takeInit\(api, job\)/)
  // a Sandbox create's and remove's line (SandboxJobs.tsx): the one bar and its Stop
  const jobs = src('src/client/machines/SandboxJobs.tsx')
  assert.match(jobs, /function CreationProgress[\s\S]*?<ProgressBar [\s\S]*?<StopIcon label=\{t\('sbStopCreate'/)
  assert.match(jobs, /function RemovalProgress[\s\S]*?<ProgressBar [\s\S]*?<StopIcon label=\{t\('sbStopRemove'/)
  // the Sandbox row (machine tab, Home): a create's and a remove's line in the Doing column
  const list = src('src/client/machines/SandboxList.tsx')
  assert.match(list, /<CreationProgress c=\{r\.row\.creation\} t=\{t\} onStop=\{mc\.stopCreation\} \/>/)
  assert.match(list, /<RemovalProgress r=\{removal\} t=\{t\} onStop=\{\(id\) => stopSandboxRemove\(mc\.api, id\)\} \/>/)
  for (const tab of ['SandboxCards.tsx', 'HomeSandboxes.tsx']) assert.match(src(`src/client/machines/${tab}`), /creation: c,[\s\S]*removals=\{removals\}/, tab)
  // the Machines board's create row, the New Sandbox dialog, the Delete dialog
  assert.match(src('src/client/machines/Inventory.tsx'), /<CreationProgress c=\{c\} t=\{t\} onStop=\{stopCreation\} \/>/)
  assert.match(src('src/client/machines/Sandboxes.tsx'), /<CreationList creations=\{running\} t=\{t\} onStop=\{stopCreation\} \/>/)
  assert.match(src('src/client/machines/DeleteSandbox.tsx'), /<RemovalProgress r=\{removal\} t=\{t\} onStop=\{\(id\) => stopSandboxRemove\(api, id\)\} \/>/)
})
