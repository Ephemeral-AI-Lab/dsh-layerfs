// Jobs side by side (owner 2026-12-12): the host runs 4 long LayerFS calls at
// once (one more waits its turn) and one call per Store. A Store job or an Add
// project that waits says why (`waiting`), and a Stop then takes it out of the
// queue: no process starts, it ends stopped. Every view says "Waiting" instead
// of a stuck step; a Store a project is being added to holds its other
// actions; a project's Home row shows each of its running exports.
//   node --test test/parallel-jobs.test.mjs
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-parallel-jobs-'))
after(() => rmSync(out, { recursive: true, force: true }))
const bundle = async (contents, name) => {
  await build({ absWorkingDir: root, stdin: { contents, resolveDir: root, loader: 'ts' }, outfile: join(out, name), bundle: true, format: 'esm', platform: 'node', target: 'node24', logLevel: 'warning', packages: 'external' })
  return import(pathToFileURL(join(out, name)).href)
}
const H = await bundle("export { Storage } from './src/host/routes/storage.ts'\nexport { Projects } from './src/host/routes/projects.ts'\nexport * from './src/host/routes/jobs.ts'", 'host.mjs')
const M = await bundle("export * from './src/client/storage/model.ts'\nexport * from './src/client/storage/inits.ts'", 'model.mjs')
const src = (p) => readFileSync(join(root, p), 'utf8')
const t = (key, vars = {}) => `${key}${Object.keys(vars).length ? ' ' + JSON.stringify(vars) : ''}`
const unstarted = () => Object.assign(new Error('Stopped before it started: it was still waiting its turn'), { code: 'Stopped', transport: 'refusal', detail: { phase: null, committed: false } })
const until = async (fn, ms = 5000) => {
  const end = Date.now() + ms
  while (!fn()) { if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 5)) }
}

let n = 0
function storage() {
  const dir = join(out, `home-${n++}`)
  const lfs = { store: { list: async () => ({ items: [] }), get: async () => ({}) }, machine: { list: async () => ({ items: [] }) }, home: { get: async () => ({ tree: { buckets: [] } }) } }
  const kills = [], events = []
  const host = { home: join(dir, 'home'), jobs: join(dir, 'jobs'), stats: join(dir, 'stats'), lfs: () => lfs, discover: async () => ({ calls: [] }), emit: (type, data) => events.push([type, data]), log: () => {} }
  return { svc: new H.Storage(host, (pid, signal) => kills.push([pid, signal])), kills, events }
}

test('host: a Store job waiting its turn says why; Stop drops it from the queue and it ends stopped, every kind', async () => {
  for (const kind of ['push', 'pull', 'move', 'backup', 'restore', 'compact', 'upgrade']) {
    const { svc, kills, events } = storage()
    const ctl = {}
    const job = svc.start(kind, 'ex378', 'docker', null, (_p, _step, hooks) => new Promise((resolve, reject) => Object.assign(ctl, { resolve, reject, hooks })))
    ctl.hooks.on_wait({ lane: 'jobs', running: 4 })
    assert.deepEqual(svc.jobs.get(job.id).waiting, { lane: 'jobs', running: 4 })
    assert.ok(events.some(([, e]) => e.job?.id === job.id && e.job.waiting?.running === 4), `${kind}: the wait is an event`)
    svc.stop(job.id)
    assert.equal(ctl.hooks.wait_signal.aborted, true, `${kind}: the queued call is dropped`)
    assert.deepEqual(kills, [], `${kind}: no process to signal`)
    ctl.reject(unstarted())
    await until(() => svc.jobs.get(job.id).ended)
    const ended = svc.jobs.get(job.id)
    assert.equal(ended.outcome, 'stopped', `${kind} ends stopped, not unknown`)
    assert.equal(ended.waiting, null)
  }
})

test('host: a job that starts after waiting clears its wait; a move\'s second half is signalled by its own pid', async () => {
  const { svc, kills } = storage()
  const ctl = {}
  let release
  const gate = new Promise((r) => { release = r })
  const job = svc.start('move', 'ex378', 'docker', null, async (_p, step, hooks) => {
    step('pull', 'lima')
    hooks.on_spawn(500)
    await gate
    step('push')
    hooks.on_wait({ lane: 'jobs', running: 4 })
    return new Promise((resolve, reject) => Object.assign(ctl, { resolve, reject, hooks }))
  })
  assert.equal(svc.jobs.get(job.id).pid, 500)
  release()
  await until(() => ctl.hooks)
  assert.equal(svc.jobs.get(job.id).pid, null, 'the second half has no process yet')
  svc.stop(job.id)
  assert.deepEqual(kills, [], 'the first half\'s pid is never signalled')
  assert.equal(ctl.hooks.wait_signal.aborted, true)
  ctl.reject(unstarted())
  await until(() => svc.jobs.get(job.id).ended)
  assert.equal(svc.jobs.get(job.id).outcome, 'stopped')
  // started after waiting: the wait clears, a Stop signals its pid
  const two = {}
  const { svc: s2, kills: k2 } = storage()
  const j2 = s2.start('backup', 'ex378', 'minio', null, (_p, _s, hooks) => new Promise((resolve, reject) => Object.assign(two, { resolve, reject, hooks })))
  two.hooks.on_wait({ lane: 'jobs', running: 4 })
  two.hooks.on_spawn(777)
  assert.equal(s2.jobs.get(j2.id).waiting, null)
  s2.stop(j2.id)
  assert.deepEqual(k2, [[777, 'SIGTERM']])
  assert.equal(two.hooks.wait_signal.aborted, false, 'a running call is signalled, not dropped')
  two.reject(Object.assign(new Error('stopped in upload'), { code: 'Stopped', transport: 'refusal', detail: { phase: 'upload', committed: false } }))
  await until(() => s2.jobs.get(j2.id).ended)
})

test('host: an Add project waiting its turn says why; Stop drops it and it ends stopped with no error', async () => {
  const dir = join(out, `proj-${n++}`)
  const events = [], kills = [], ctl = {}
  const lfs = { project: { init: (_key, _folder, opts) => new Promise((resolve, reject) => Object.assign(ctl, { resolve, reject, opts })), stats: async () => ({}) } }
  const host = { root: join(dir, 'root'), home: join(dir, 'home'), stats: join(dir, 'stats'), lfs: () => lfs, emit: (type, data) => events.push([type, data]), log: () => {} }
  const svc = new H.Projects(host, (pid, signal) => kills.push([pid, signal]))
  const job = await svc.create({ store: 'shop', name: 'web' })
  await until(() => ctl.opts)
  ctl.opts.on_wait({ store: 'shop' })
  assert.deepEqual(svc.inits.get(job.id).waiting, { store: 'shop' })
  assert.ok(events.some(([type, e]) => type === 'project-init' && e.job.waiting?.store === 'shop'))
  svc.stopInit(job.id)
  assert.equal(ctl.opts.wait_signal.aborted, true)
  assert.deepEqual(kills, [])
  ctl.reject(unstarted())
  await until(() => svc.inits.get(job.id).ended)
  const ended = svc.inits.get(job.id)
  assert.equal(ended.outcome, 'stopped')
  assert.equal(ended.error, null)
  assert.equal(ended.waiting, null)
})

test('client: waiting words; a Store a project is being added to holds its other actions, not Add project', () => {
  assert.equal(M.waitWords(null, t), null)
  assert.equal(M.waitWords({ lane: 'jobs', running: 4 }, t), t('jobWaitLane', { count: 4 }))
  assert.equal(M.waitWords({ store: 'shop' }, t), t('jobWaitStore', { store: 'shop' }))
  const store = { name: 'shop', state: 'ready', projects: [], job: null }
  const view = { stores: [store, { ...store, name: 'other' }] }
  const running = { id: 'i1', name: 'shop/web', store: 'shop', ended: null, step: 'send' }
  const marked = M.withAdding(view, [running])
  assert.equal(marked.stores[0].adding, 'web')
  assert.equal(marked.stores[1], view.stores[1], 'other Stores are untouched')
  assert.equal(M.withAdding(view, []), view, 'nothing added: the same view')
  assert.equal(M.withAdding(marked, [{ ...running, ended: 1 }]).stores[0].adding, null, 'cleared when it ends')
  assert.equal(M.storeWaitsFor(marked.stores[0], t), t('storeAddingWait', { name: 'web' }))
  assert.equal(M.compactWaitsFor({ ...marked.stores[0], state: 'broken', fix: 'layerfs store compact shop' }, t), t('storeAddingWait', { name: 'web' }))
  assert.equal(M.storeWaitsFor({ ...marked.stores[0], adding: null }, t), null)
  const page = src('src/client/storage/StorePage.tsx')
  assert.match(page, /storeWaitsFor\(\{ \.\.\.s, adding: null \}, t, runningJob\)/, 'Add project never waits for another Add project')
  const menu = src('src/client/storage/StoreCard.tsx')
  assert.match(menu, /disabled=\{removeBlocked !== null\}[^\n]*on\.remove/, 'Remove waits')
  assert.match(menu, /s\.adding \? t\('storeAddingWait'/, 'Upgrade waits')
  assert.match(src('src/client/storage/StoreOverview.tsx'), /runningJob \|\| !!s\.adding\} title=\{blocked/, 'Move to… waits')
  assert.match(src('src/client/storage/StoragePage.tsx'), /withAdding\(storage\.data, inits\)/)
})

test('client: every view says Waiting with a still bar; the Home row shows each running export', () => {
  const card = src('src/client/storage/JobProgress.tsx')
  assert.match(card, /const waiting = !j\.ended \? waitWords\(j\.waiting, t\) : null/)
  assert.match(card, /busyStep = running && !j\.total && !waiting/)
  assert.match(card, /running && !waiting \? <span className=\{css\.jobPct\}>/)
  assert.match(src('src/client/storage/HomeCards.tsx'), /waiting \? t\('jobWaiting'\) : `\$\{share\}%`/)
  const init = src('src/client/storage/InitProgress.tsx')
  assert.match(init, /const pct = waiting \? null : initPercent\(j\)/)
  assert.match(init, /sweep=\{pct === null && !waiting\}/)
  const nav = src('src/client/storage/Nav.tsx')
  assert.equal((nav.match(/waiting: waitWords\(j\.waiting, t\)/g) ?? []).length, 3, 'Store jobs, Add projects and exports')
  assert.match(nav, /const lead = jobs\.find\(\(j\) => !j\.waiting\) \?\? first/)
  assert.match(nav, /lead\.waiting \? <span className=\{css\.jobsShare\}>\{t\('jobWaiting'\)\}/)
  const exp = src('src/client/exports/Export.tsx')
  assert.match(exp, /const runs = jobs\.filter\(running\)\.reverse\(\)/)
  assert.match(exp, /runs\.map\(line\)/)
  assert.match(exp, /job\.waiting \? t\('export_waitingShort'\)/)
  for (const f of ['src/client/storage/locale.ts', 'src/client/exports/locale.ts']) {
    const s = src(f)
    for (const key of f.includes('exports') ? ['export_waitLane', 'export_waitStore', 'export_waitingShort'] : ['jobWaitLane', 'jobWaitStore', 'jobWaiting', 'storeAddingWait']) {
      assert.equal((s.match(new RegExp(`^  ${key}:`, 'gm')) ?? []).length, 2, `${key} in en and zh`)
    }
  }
})

test('an older copy of a job never replaces a newer one: the host counts updates (rev) and pages keep the higher', async () => {
  const { svc, events } = storage()
  const ctl = {}
  const answer = svc.start('backup', 'ex378', 'minio', null, (_p, _s, hooks) => new Promise((resolve, reject) => Object.assign(ctl, { resolve, reject, hooks })))
  ctl.hooks.on_wait({ lane: 'jobs', running: 4 })
  const revs = events.filter(([, e]) => e.job?.id === answer.id).map(([, e]) => e.job.rev)
  assert.deepEqual(revs, [...revs].sort((a, b) => a - b), 'each event counts up')
  const latest = events.filter(([, e]) => e.job?.id === answer.id).at(-1)[1].job
  assert.ok(latest.rev > answer.rev)
  // the start's answer arriving after the wait's event keeps the wait
  assert.equal(M.mergeJob(latest, answer), latest)
  assert.deepEqual(M.mergeJob(latest, answer).waiting, { lane: 'jobs', running: 4 })
  ctl.resolve({})
  await until(() => svc.jobs.get(answer.id).ended)
  // Add project: the same rule in the page's store
  assert.match(src('src/client/storage/inits.ts'), /if \(known\?\.rev != null && job\.rev != null && job\.rev < known\.rev\) return/)
  assert.match(src('src/host/routes/projects.ts'), /job\.rev = \(job\.rev \?\? 0\) \+ 1\n    this\.host\.emit\('project-init'/)
})

test('client: several Add projects are one panel, a line each, at most 3 until Show all; finished ones fold into a count', () => {
  const init = src('src/client/storage/InitProgress.tsx')
  assert.match(init, /export const LIST_MAX = 3/)
  assert.match(init, /if \(jobs\.length === 1\) return <InitPanel/, 'one job keeps its card')
  assert.match(init, /const shown = open \? running : running\.slice\(0, LIST_MAX\)/)
  assert.match(init, /Number\(!!a\.waiting\) - Number\(!!b\.waiting\)/, 'jobs under way lead, waiting ones follow')
  assert.match(init, /for \(const j of ended\) dismissInit\(api, j\.id\)/, 'Clear dismisses every ended one')
  const css = src('src/client/storage/Storage.module.css')
  assert.match(css, /\.initRow \{[^}]*min-height: 32px/)
  for (const key of ['initListAdding', 'initListWaiting', 'initListAdded', 'initListStopped', 'initListMore', 'initListFewer', 'initListClear', 'initListDone', 'initListLabel']) {
    assert.equal((src('src/client/storage/locale.ts').match(new RegExp(`^  ${key}:`, 'gm')) ?? []).length, 2, `${key} in en and zh`)
  }
})
