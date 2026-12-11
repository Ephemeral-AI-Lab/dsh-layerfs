// Sessions bind LayerFS projects by use (docs/specs/sessions-bind-by-use.md):
// which calls bind (an agent's completed call does, a refusal or a host call
// does not, a subagent's binds its root) and the one bindings table they write
// (`<state>/bindings.json`, a row per session, project and creation time):
// upsert, both filters (`session.projects`, a project's sessions), latest-call
// order and the once-a-minute save, deletion, a project known by its creation
// time (removed, name reuse), multi-Branch checkpoints and restore, the shell
// environment of an unbound session, the migration of earlier builds'
// `projects.json` files and project sessions, and putting hidden sessions back
// in their workspaces.
//   node --test test/bind-by-use.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Context } from '@deepseek-ai/cordis'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-bind-by-use-'))
await build({
  absWorkingDir: root,
  stdin: {
    contents: [
      "export * from './src/host/sessions/service.ts'",
      "export * as B from './src/host/sessions/bindings.ts'",
      "export * as persistence from './src/host/sessions/record-store.ts'",
      "export { initialState } from './src/host/sessions/state.ts'",
      "export { receiptFromLine } from './src/host/layerfs/tracing.ts'",
      "export { apply as applySessionsIndex } from './src/host/sessions/index.ts'",
    ].join('\n'),
    resolveDir: root,
    loader: 'ts',
  },
  outfile: join(out, 'bbu.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  external: ['@deepseek-ai/*'],
  logLevel: 'warning',
})
const S = await import(pathToFileURL(join(out, 'bbu.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))

const hex = (c) => c.repeat(66)

/** A LayerfsSessions over the real records store in a private folder and a fake lfs. */
async function fixture({ lfs = {}, state = S.initialState() } = {}) {
  const dir = mkdtempSync(join(root, '.dev-test-bbu-'))
  const plugin = join(dir, 'plugin')
  const ctx = new Context()
  ctx.provide('layerfs', { state: plugin, projectSessionHome: join(plugin, 'sessions'), home: join(dir, 'home'), lfs })
  const fork = ctx.plugin(S.persistence.LayerfsRecords)
  await fork.await()
  const records = ctx.get('layerfsRecords')
  const live = new Map()
  const events = []
  const s = Object.create(S.LayerfsSessions.prototype)
  const sctx = {
    layerfs: { state: plugin, home: join(dir, 'home'), lfs, emit: (type, data) => events.push({ type, data }) },
    sessions: { get: (id) => live.get(id) },
    logger: () => ({ warn() {}, info() {} }),
    get: (name) => name === 'layerfsRecords' ? records : undefined,
  }
  let value = state
  Object.defineProperty(s, 'ctx', { value: sctx })
  Object.defineProperty(s, 'state', { value: { read: () => value, update(fn) { const d = structuredClone(value); value = fn(d) ?? d; return value } } })
  Object.defineProperty(s, 'lanes', { value: new Map() })
  const close = async () => { s.disposeEvents(); await fork.dispose().catch(() => {}); rmSync(dir, { recursive: true, force: true }) }
  const table = join(plugin, 'bindings.json')
  /** The bindings table as saved on disk (undefined before the first save). */
  const saved = () => existsSync(table) ? JSON.parse(readFileSync(table, 'utf8')) : undefined
  return { s, dir, plugin, records, live, events, ctx: sctx, state: () => value, saved, close }
}

/**
 * A fake LayerFS whose projects carry their creation time (`project list
 * --detail`'s `created_at`); `projects` is mutable: delete one to remove the
 * project, set one again with a new time to make a new project of that name.
 */
function projectsLfs(projects = { 'st/app': '2026-12-01T00:00:00.000Z' }, extra = {}) {
  const row = (key) => ({ project: key, store: key.split('/')[0], engine: 'sqlite', machine: 'macos-host', created_at: projects[key] })
  const notFound = () => Object.assign(new Error('not found'), { code: 'NotFound' })
  const lfs = {
    projects,
    lists: 0,
    project: {
      list: async () => { lfs.lists++; return { items: Object.keys(projects).map(row) } },
      get: async (key) => { if (!(key in projects)) throw notFound(); return row(key) },
    },
    store: { list: async () => ({ items: [...new Set(Object.keys(projects).map((k) => k.split('/')[0]))].map((store) => ({ store, engine: 'sqlite', state: 'ready' })) }) },
    ...extra,
  }
  return lfs
}

let clock = 1_000
/** An agent's receipt (built from its tagged call log line). */
const receipt = (argv, extra = {}) => ({
  id: `r${++clock}`, origin: 'tool', sessionId: 'root', project: argv[2], operation: `${argv[0]}.${argv[1]}`, outcome: 'success',
  versions: [], argv, tag: `call-1:r${clock}`, at: clock, ...extra,
})

test('binding rules: a completed agent call binds; a refusal, a host call or a host-tagged line does not; a subagent binds its root', async () => {
  const f = await fixture()
  try {
    await f.s.noteCall(receipt(['file', 'read', 'st/refused', 'main', '/a'], { outcome: 'refusal' }))
    await f.s.noteCall(receipt(['file', 'read', 'st/host', 'main', '/a'], { origin: 'host' }))
    await f.s.noteCall(receipt(['file', 'read', 'st/tagged', 'main', '/a'], { tag: 'host.view:abc' }))
    await f.s.noteCall(receipt(['project', 'list'], { project: '' }))
    assert.deepEqual((await f.s.projectsView('root')).projects, [], 'nothing binds')
    assert.equal(f.saved(), undefined, 'nothing bound: the table is not written')

    const read = receipt(['file', 'read', 'st/app', 'main', '/README.md'])
    await f.s.noteCall(read)
    await f.s.noteCall(receipt(['file', 'write', 'st/unsure', 'task', '/a'], { outcome: 'unknown' }))
    // a subagent's call binds the root it leads to, not itself
    f.s.noteParent('sub', 'root')
    f.s.noteParent('subsub', 'sub')
    await f.s.noteCall(receipt(['file', 'read', 'st/deep', 'main', '/a'], { sessionId: 'subsub' }))
    const view = await f.s.projectsView('subsub')
    assert.equal(view.sessionId, 'root', 'a subagent answers its root')
    assert.deepEqual(view.projects.map((p) => [p.project, p.branch, p.state]), [
      ['st/deep', null, 'bound'],
      ['st/unsure', 'task', 'bound'],
      ['st/app', null, 'bound'],
    ], 'newest call first; a read writes no Branch, an uncertain write may have written: its Branch is kept')
    assert.deepEqual(f.s.table.of('sub'), [])
    // the same receipt seen twice binds once
    await f.s.noteCall(read)
    assert.equal(f.s.table.of('root').length, 3)
    const file = f.saved()
    assert.equal(file.version, 1)
    assert.deepEqual(file.rows.map((r) => [r.session, r.project]).sort(), [['root', 'st/app'], ['root', 'st/deep'], ['root', 'st/unsure']], 'one table, one row per session and project')
    for (const r of file.rows) assert.deepEqual(Object.keys(r).sort(), ['branch', 'created', 'last', 'project', 'session'])
    assert.equal(existsSync(join(f.plugin, 'sessions', 'root', 'projects.json')), false, 'no per-session file')
  } finally { await f.close() }
})

test('session.projects: newest call first; the Branch the session last wrote; health per Store', async () => {
  const lfs = { store: { list: async () => ({ items: [{ store: 'st', engine: 'sqlite', state: 'ready' }] }) } }
  const f = await fixture({ lfs })
  try {
    await f.s.noteCall(receipt(['file', 'write', 'st/b', 'task1', '/a']))
    await f.s.noteCall(receipt(['branch', 'fork', 'st/a', 'feat', 'main']))
    await f.s.noteCall(receipt(['branch', 'merge', 'st/b', 'x', 'y', '--into', 'task2']))
    await f.s.noteCall(receipt(['branch', 'publish', 'st/b', 'task2']))
    await f.s.noteCall(receipt(['workspace', 'mount', 'st/a', 'other', '--sandbox', 'box', '--name', 'w']))
    // the commit names only the Workspace: its Branch is the mount's
    await f.s.noteCall(receipt(['workspace', 'commit', 'box:w'], { project: 'st/a', workspace: 'box:w' }))
    assert.deepEqual((await f.s.projectsView('root')).projects.map((p) => [p.project, p.branch]), [['st/a', 'other'], ['st/b', 'main']])
    // LayerFS's log line names no project for a Workspace call: the mount's project is the one
    f.s.turnWrites.delete('root')
    await f.s.noteCall(receipt(['workspace', 'commit', 'box:w', '--message', 'm'], { project: '', workspace: 'box:w' }))
    assert.deepEqual([...(f.s.turnWrites.get('root')?.values() ?? [])].map((w) => [w.project, w.branch]), [['st/a', 'other']], 'the commit is a turn write on the mounted Branch (its checkpoint entry)')
    assert.equal(S.B.boundProject({ origin: 'tool', outcome: 'success', project: '', workspace: 'box:w' }), undefined, 'no mount known: nothing')
    await f.s.noteCall(receipt(['file', 'edit', 'st/b', 'task1', '/a']))
    const view = await f.s.projectsView('root')
    assert.deepEqual(view.projects.map((p) => [p.project, p.branch, p.state]), [['st/b', 'task1', 'bound'], ['st/a', 'other', 'bound']])
    assert.ok(view.projects.every((p) => typeof p.last === 'string' && !Number.isNaN(Date.parse(p.last))))
    assert.ok(view.projects.every((p) => p.unreachable === undefined && p.created === null), 'no listing: the creation time is unknown, the row still bound')
    for (const gone of ['mentioned', 'first', 'writes', 'branches', 'at']) assert.ok(view.projects.every((p) => !(gone in p)), gone)
    // a Store no longer listed: still bound, with the reason
    lfs.store.list = async () => ({ items: [] })
    await f.s.refreshAvailability()
    const down = await f.s.projectsView('root')
    assert.deepEqual(down.projects.map((p) => p.project), ['st/b', 'st/a'], 'nothing is dropped')
    assert.match(down.projects[0].unreachable, /no longer listed/)
    // the view's first project is the newest bound one
    const state = await f.s.view('root')
    assert.equal(state.binding.project, 'st/b'); assert.equal(state.binding.branch, 'task1'); assert.equal(state.project, 'st/b')
    assert.equal(state.projects.length, 2)
    assert.equal((await f.s.defaultProject('root')).project, 'st/b')
  } finally { await f.close() }
})

test('the table: an upsert saves a new row, a new Branch or a creation time; a later call within the minute only moves the time', () => {
  const dir = mkdtempSync(join(root, '.dev-test-bbu-table-'))
  try {
    const path = join(dir, 'bindings.json')
    const t = new S.B.BindingTable(path)
    const t0 = Date.parse('2026-12-11T10:00:00Z')
    const at = (ms) => new Date(t0 + ms).toISOString()
    assert.equal(t.upsert('s1', 'st/app', 'c1', { at: at(0) }), 'saved')
    assert.equal(t.upsert('s1', 'st/app', 'c1', { at: at(10_000) }), 'moved', 'a call within the minute is not saved')
    assert.equal(t.of('s1')[0].last, at(10_000), 'but the time moves')
    assert.equal(t.upsert('s1', 'st/app', 'c1', { at: at(5_000) }), 'none', 'an older call never moves it back')
    assert.equal(JSON.parse(readFileSync(path, 'utf8')).rows[0].last, at(0), 'the saved copy is the first')
    assert.equal(t.upsert('s1', 'st/app', 'c1', { at: at(70_000) }), 'saved', 'a minute after the saved time it is saved')
    assert.equal(t.upsert('s1', 'st/app', 'c1', { at: at(71_000), branch: 'task' }), 'saved', 'a new Branch is saved at once')
    assert.equal(t.upsert('s1', 'st/app', 'c2', { at: at(72_000) }), 'saved', 'the name made anew: a new row')
    assert.equal(t.upsert('s1', 'st/new', null, { at: at(73_000) }), 'saved')
    assert.equal(t.upsert('s1', 'st/new', 'n1', { at: at(73_500) }), 'saved', 'a creation time learnt later fills the row')
    assert.equal(t.upsert('s2', 'st/app', 'c2', { at: at(74_000) }), 'saved')
    assert.equal(t.upsert('s1', 'st/app', 'c1', { at: at(75_000), branch: 'task.r1', keepLast: true }), 'saved', 'a host-made Branch (a restore) is saved')
    assert.equal(t.of('s1').find((r) => r.created === 'c1').last, at(71_000), 'but it is not the session\'s call: the time stays')
    assert.deepEqual(t.of('s1').map((r) => [r.project, r.created, r.branch]), [['st/new', 'n1', null], ['st/app', 'c2', null], ['st/app', 'c1', 'task.r1']], 'newest call first')
    assert.deepEqual(t.forProject('st/app').map((r) => [r.session, r.created]), [['s2', 'c2'], ['s1', 'c2'], ['s1', 'c1']])
    // read back from disk by a fresh table (a restart)
    const back = new S.B.BindingTable(path)
    assert.deepEqual(back.rows(), t.rows())
    assert.equal(back.insert([{ session: 's1', project: 'st/app', created: 'c1', branch: null, last: at(0) }]), 0, 'a row that is there is not added again')
    assert.deepEqual(back.removeSessions(['s1']).map((r) => r.project).sort(), ['st/app', 'st/app', 'st/new'])
    assert.deepEqual(new S.B.BindingTable(path).sessions(), ['s2'])
    // what a row names now
    const live = { projects: new Map([['st/app', 'c2']]), down: new Set(['dn']) }
    assert.deepEqual(S.B.identityOf({ project: 'st/app', created: 'c2' }, live), { state: 'bound' })
    assert.deepEqual(S.B.identityOf({ project: 'st/app', created: 'c1' }, live), { state: 'removed', reason: 'renamed' })
    assert.deepEqual(S.B.identityOf({ project: 'st/app', created: null }, live), { state: 'bound' }, 'unknown time: kept')
    assert.deepEqual(S.B.identityOf({ project: 'st/x', created: 'x' }, live), { state: 'removed', reason: 'gone' })
    assert.deepEqual(S.B.identityOf({ project: 'dn/x', created: 'x' }, live), { state: 'bound' }, 'a Store reported down proves nothing')
    assert.deepEqual(S.B.identityOf({ project: 'st/x', created: 'x' }, null), { state: 'bound' }, 'nothing listed proves nothing')
    assert.deepEqual(S.B.identityOf({ project: 'st/app', created: 'c2', removed: 'renamed' }, live), { state: 'removed', reason: 'renamed' }, 'a row the migration removed stays removed')
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('noteCall: a call within the minute moves the session\'s latest call time in memory, without a save; the pages still hear of it', async () => {
  const f = await fixture({ lfs: projectsLfs() })
  try {
    const t0 = Date.parse('2026-12-11T10:00:00Z')
    await f.s.noteCall(receipt(['file', 'read', 'st/app', 'main', '/a'], { at: t0 }))
    const saved = JSON.stringify(f.saved())
    const projectEvents = () => f.events.filter((e) => e.type === 'layerfs-session' && e.data?.projects).length
    const before = projectEvents()
    await f.s.noteCall(receipt(['file', 'read', 'st/app', 'main', '/b'], { at: t0 + 10_000 }))
    assert.equal((await f.s.projectsView('root')).projects[0].last, new Date(t0 + 10_000).toISOString(), 'the list orders by the latest call')
    assert.equal(JSON.stringify(f.saved()), saved, 'not written to disk')
    await new Promise((resolve) => setTimeout(resolve, 700))
    assert.equal(projectEvents() - before, 1, 'one coalesced event')
    await f.s.noteCall(receipt(['file', 'read', 'st/app', 'main', '/c'], { at: t0 + 70_000 }))
    assert.equal(f.saved().rows[0].last, new Date(t0 + 70_000).toISOString(), 'a minute later it is saved')
    assert.equal(f.ctx.layerfs.lfs.lists, 1, 'one project listing for every call: the creation time is kept')
  } finally { await f.close() }
})

test('a change emits layerfs-session {projects: true} for the root at once, then at most once per 500 ms', async () => {
  const f = await fixture()
  try {
    for (let i = 0; i < 5; i++) await f.s.noteCall(receipt(['file', 'write', `st/p${i}`, 'b', '/a']))
    const sent = () => f.events.filter((e) => e.type === 'layerfs-session' && e.data.projects === true)
    assert.equal(sent().length, 1)
    assert.deepEqual(sent()[0].data, { sessionId: 'root', projects: true })
    await new Promise((r) => setTimeout(r, 600))
    assert.equal(sent().length, 2, 'the rest coalesced into one')
  } finally { await f.close() }
})

test('a project is known by its creation time: removed, it shows removed; its name made anew is a new project with new rows', async () => {
  const lfs = projectsLfs({ 'st/app': '2026-12-01T00:00:00.000Z', 'st/keep': '2026-12-01T00:00:00.000Z' })
  const forked = []
  lfs.branch = { fork: async (project, branch) => { forked.push([project, branch]); return { commit: hex('a') } }, list: async () => ({ items: [{ branch: 'main' }] }) }
  const f = await fixture({ lfs })
  try {
    const t0 = Date.parse('2026-12-11T10:00:00Z')
    await f.s.noteCall(receipt(['file', 'write', 'st/app', 'task', '/a'], { at: t0 }))
    await f.s.noteCall(receipt(['file', 'read', 'st/keep', 'main', '/a'], { at: t0 + 1_000 }))
    assert.deepEqual(f.s.table.of('root').map((r) => [r.project, r.created]), [['st/keep', '2026-12-01T00:00:00.000Z'], ['st/app', '2026-12-01T00:00:00.000Z']], 'each row carries its project\'s creation time')
    assert.deepEqual((await f.s.sessionsOf('st/app')).map((r) => r.session), ['root'])

    // another client removes the project (LayerFS's call log tells the catalog to list again)
    delete lfs.projects['st/app']
    f.records.catalog.forgetLive()
    const gone = (await f.s.projectsView('root')).projects
    assert.deepEqual(gone.map((p) => [p.project, p.state, p.reason]), [['st/keep', 'bound', undefined], ['st/app', 'removed', 'gone']], 'kept, flagged')
    assert.deepEqual(await f.s.sessionsOf('st/app'), [], 'a removed project lists no sessions')

    // the name made anew, by another session's own call (a project.create makes the catalog list again)
    lfs.projects['st/app'] = '2026-12-11T11:00:00.000Z'
    await f.s.noteCall(receipt(['project', 'create', 'st/app'], { sessionId: 'other', at: t0 + 2_000 }))
    const renamed = (await f.s.projectsView('root')).projects
    assert.deepEqual(renamed.map((p) => [p.project, p.state, p.reason]), [['st/keep', 'bound', undefined], ['st/app', 'removed', 'renamed']], 'the name names another project now')
    assert.deepEqual((await f.s.sessionsOf('st/app')).map((r) => [r.session, r.created]), [['other', '2026-12-11T11:00:00.000Z']], 'the old session is not listed on the new project')
    assert.equal((await f.s.defaultProject('root')).project, 'st/keep', 'the picker starts on a project still there')

    // root calls the new project: a new row; the old one stays removed
    await f.s.noteCall(receipt(['file', 'read', 'st/app', 'main', '/a'], { at: t0 + 3_000 }))
    const both = (await f.s.projectsView('root')).projects
    assert.deepEqual(both.map((p) => [p.project, p.created, p.state, p.branch]), [
      ['st/app', '2026-12-11T11:00:00.000Z', 'bound', null],
      ['st/keep', '2026-12-01T00:00:00.000Z', 'bound', null],
      ['st/app', '2026-12-01T00:00:00.000Z', 'removed', 'task'],
    ])
    assert.deepEqual((await f.s.sessionsOf('st/app')).map((r) => r.session), ['root', 'other'], 'newest call first')
    // a binding call never claims the project: no dsh.project.<uuid> Branch
    assert.deepEqual(forked, [])
    assert.equal(f.saved().rows.length, 4)
  } finally { await f.close() }
})

test('the sessions.list op lists a project\'s sessions from the table: only rows naming the live project, newest call first', async () => {
  const lfs = projectsLfs()
  const f = await fixture({ lfs })
  try {
    const t0 = Date.parse('2026-12-11T10:00:00Z')
    await f.s.noteCall(receipt(['file', 'write', 'st/app', 'dsh.a', '/a'], { sessionId: 'a', at: t0 }))
    await f.s.noteCall(receipt(['file', 'read', 'st/app', 'main', '/a'], { sessionId: 'b', at: t0 + 1_000 }))
    const ops = {}
    const ctx = {
      layerfs: { state: f.ctx.layerfs.state, home: f.ctx.layerfs.home, lfs, emit() {}, outputs: '/o', agentCli: () => '/x', agentSdk: () => '/y', checkpoints: 'turn' },
      layerfsSessions: f.s,
      layerfsRemote: { operate: (_ctx, table) => Object.assign(ops, table) },
      plugin() {}, on() {}, effect() {},
      inject: (deps, callback) => { if (deps.includes('layerfsSessions')) callback(ctx) },
      // DSH's stock store has each session's log; the loaded sessions carry their titles
      get: (name) => name === 'layerfsRecords' ? f.records
        : name === 'sessionPersistence' ? { stat: async (id) => ({ header: { id, createdAt: 1 } }) }
        : name === 'sessions' ? { get: (id) => ({ id, seq: 1, snapshotEvents: () => [{ type: 'session/title', data: { title: `T ${id}` } }] }) }
        : undefined,
      logger: () => ({ warn() {}, info() {} }),
      workspaceRegistry: { archivedSessionIds: [] },
    }
    S.applySessionsIndex(ctx)
    const { sessions } = await ops['sessions.list']({ project: 'st/app', localOnly: true })
    assert.deepEqual(sessions.map((r) => [r.sessionId, r.title, r.branch, r.updatedAt]), [['b', 'T b', null, t0 + 1_000], ['a', 'T a', 'dsh.a', t0]])
    lfs.projects['st/app'] = '2026-12-11T11:00:00.000Z'
    f.records.catalog.forgetLive()
    assert.deepEqual((await ops['sessions.list']({ project: 'st/app' })).sessions, [], 'the name made anew: none of them')
  } finally { await f.close() }
})

test('a turn\'s checkpoint records every Branch it wrote with its head; restore forks <branch>.r<n> of the right entry only', async () => {
  const heads = { 'st/a feat': hex('a'), 'st/b task': hex('b') }
  const forks = []
  const lfs = {
    branch: {
      get: async (project, branch) => ({ commit: heads[`${project} ${branch}`] }),
      fork: async (project, branch, from, options) => { if (forks.some((x) => x[1] === branch)) throw Object.assign(new Error('exists'), { code: 'Exists' }); forks.push([project, branch, from, options?.at]); return { commit: options?.at } },
    },
    commit: { diff: async () => ({ items: [{ path: '/x', type: 'file' }, { path: '/y', type: 'file' }] }) },
  }
  const f = await fixture({ lfs })
  try {
    f.live.set('root', { id: 'root', seq: 7, header: { id: 'root' }, snapshotEvents: () => [{ type: 'turn/start', data: { turn: 1 } }, { type: 'turn/end', data: { turn: 1 } }] })
    const writeA = receipt(['file', 'write', 'st/a', 'feat', '/x'])
    f.s.noteParent('sub', 'root')
    const writeB = receipt(['file', 'write', 'st/b', 'task', '/y'], { sessionId: 'sub' })
    await f.s.noteCall(writeA)
    await f.s.noteCall(writeB)
    const one = await f.s.checkpointTurn('root', 1)
    assert.deepEqual(one.entries.map((e) => [e.project, e.branch, e.head, e.receipt, e.changed]), [
      ['st/a', 'feat', hex('a'), writeA.id, 1],
      ['st/b', 'task', hex('b'), writeB.id, 1],
    ], 'a subagent\'s write is in its root\'s turn')
    assert.equal(one.commit, hex('a')); assert.equal(one.branch, 'feat'); assert.equal(one.project, 'st/a', 'legacy fields from the first entry')
    assert.equal(one.kind, 'turn'); assert.equal(one.turn, 1); assert.equal(one.changed, 2)
    // a turn that wrote nothing, or wrote but left the head where it was, records none
    assert.equal(await f.s.checkpointTurn('root', 2), undefined)
    await f.s.noteCall(receipt(['file', 'write', 'st/b', 'task', '/y']))
    assert.equal(await f.s.checkpointTurn('root', 3), undefined)
    heads['st/b task'] = hex('c')
    await f.s.noteCall(receipt(['file', 'write', 'st/b', 'task', '/y']))
    const four = await f.s.checkpointTurn('root', 4)
    assert.deepEqual(four.entries.map((e) => [e.branch, e.head, e.changed]), [['task', hex('c'), 2]], 'changed counts from the last recorded head')
    assert.equal(f.s.checkpoints('root').length, 2)

    // restore the entry at st/b's first head: only st/b forks, from that head
    const restored = await f.s.restore('root', hex('b'))
    assert.deepEqual(restored.restored, [{ project: 'st/b', from: 'task', branch: 'task.r1', commit: hex('b') }])
    assert.deepEqual(forks, [['st/b', 'task.r1', 'task', hex('b')]])
    assert.equal(heads['st/b task'], hex('c'), 'the original Branch never moves')
    const last = f.s.checkpoints('root').at(-1)
    assert.equal(last.kind, 'restore'); assert.deepEqual(last.entries.map((e) => e.branch), ['task.r1'])
    assert.equal(f.s.table.of('root').find((r) => r.project === 'st/b').branch, 'task.r1', 'the restored Branch is the row\'s')
    // again: the newest checkpoint at that head is the restore's own (task.r1, same files);
    // the name is the next generation of the Branch, never a stacked suffix
    await f.s.restore('root', hex('b'))
    assert.deepEqual(forks.at(-1), ['st/b', 'task.r2', 'task.r1', hex('b')])
    // every entry of a checkpoint with `all`
    await f.s.restore('root', hex('a'), { all: true })
    assert.deepEqual(forks.slice(-2).map((x) => x[1]), ['feat.r1', 'task.r3'])
    await assert.rejects(f.s.restore('root', hex('f')), (e) => e.code === 'NotFound')
    assert.equal(S.B.restoreName('task.r2', ['task', 'task.r1', 'task.r2']), 'task.r3')
  } finally { await f.close() }
})

test('a checkpoint knows its projects by creation time: restore is refused once the project is gone or its name names another', async () => {
  const forks = []
  const lfs = projectsLfs({ 'st/a': '2026-12-01T00:00:00.000Z' }, {
    branch: {
      get: async () => ({ commit: hex('a') }),
      fork: async (project, branch, from, options) => { forks.push([project, branch, from, options?.at]); return { commit: options?.at } },
    },
    commit: { diff: async () => ({ items: [{ path: '/x', type: 'file' }] }) },
  })
  const f = await fixture({ lfs })
  try {
    f.live.set('root', { id: 'root', seq: 3, header: { id: 'root' }, snapshotEvents: () => [{ type: 'turn/start', data: { turn: 1 } }, { type: 'turn/end', data: { turn: 1 } }] })
    await f.s.noteCall(receipt(['file', 'write', 'st/a', 'feat', '/x']))
    const one = await f.s.checkpointTurn('root', 1)
    assert.deepEqual(one.entries.map((e) => [e.project, e.branch, e.created]), [['st/a', 'feat', '2026-12-01T00:00:00.000Z']])
    lfs.projects['st/a'] = '2026-12-11T11:00:00.000Z'
    await assert.rejects(f.s.restore('root', hex('a')), (e) => e.code === 'ProjectIdentityChanged')
    delete lfs.projects['st/a']
    await assert.rejects(f.s.restore('root', hex('a')), (e) => e.code === 'NotFound')
    assert.deepEqual(forks, [], 'nothing forked')
    lfs.projects['st/a'] = '2026-12-01T00:00:00.000Z'
    await f.s.restore('root', hex('a'))
    assert.deepEqual(forks, [['st/a', 'feat.r1', 'feat', hex('a')]], 'the same project again: restored')
  } finally { await f.close() }
})

test('every session\'s bash gets the LayerFS CLI, SDK, caller and tag, bound or not; no project, Branch, machine or Sandbox', async () => {
  const f = await fixture()
  try {
    let registered
    const ops = {}
    const ctx = {
      layerfs: { state: f.ctx.layerfs.state, home: f.ctx.layerfs.home, lfs: {}, emit() {}, outputs: '/o', agentCli: () => '/state/bin/layerfs', agentSdk: () => '/state/sdk/index.mjs', checkpoints: 'turn' },
      layerfsSessions: f.s,
      layerfsRemote: { operate: (_ctx, table) => Object.assign(ops, table) },
      plugin() {}, on() {}, effect() {},
      inject: (deps, callback) => {
        if (deps.includes('layerfsSessions')) callback(ctx)
        else if (deps.includes('shellEnv')) callback({ shellEnv: { register: (r) => { registered = r; return () => {} } } })
      },
      get: (name) => name === 'layerfsRecords' ? f.records : undefined,
      logger: () => ({ warn() {}, info() {} }),
      workspaceRegistry: { archivedSessionIds: [] },
    }
    S.applySessionsIndex(ctx)
    assert.deepEqual(Object.keys(registered.variables).sort(), ['DSH_LAYERFS_CALLER', 'DSH_LAYERFS_CLI', 'DSH_LAYERFS_SDK', 'DSH_LAYERFS_TAG'])
    assert.match(registered.variables.DSH_LAYERFS_CLI.description, /"\$DSH_LAYERFS_CLI".*never a bare `layerfs`.*develop-in-layerfs/)
    const env = registered.resolve({ agent: { id: 'plain' }, callId: 'call-9' })
    assert.deepEqual(env, { DSH_LAYERFS_CLI: '/state/bin/layerfs', DSH_LAYERFS_SDK: pathToFileURL('/state/sdk/index.mjs').href, DSH_LAYERFS_CALLER: 'dsh_plain', DSH_LAYERFS_TAG: 'call-9' })
    f.s.noteParent('helper', 'plain')
    const sub = registered.resolve({ agent: { id: 'helper' }, callId: 'call-10' })
    assert.ok(sub.DSH_LAYERFS_CALLER.startsWith('dsh_plain_'), 'a subagent\'s caller names its root')
    assert.deepEqual(registered.resolve({}), {})
    // session.state and session.projects answer an unbound session
    const state = await ops['session.state']({ sessionId: 'plain' })
    assert.equal(state.binding, null); assert.equal(state.project, null); assert.deepEqual(state.projects, [])
    assert.deepEqual(await ops['session.projects']({ sessionId: 'helper' }), { sessionId: 'plain', projects: [] })
    for (const gone of ['sessions.choose', 'session.place', 'sessions.places', 'sessions.checkPlacement', 'sessions.scratch', 'sessions.close', 'sessions.forget']) assert.equal(ops[gone], undefined, gone)
  } finally { await f.close() }
})

test('an earlier build\'s project session gets its row on its newest dsh Branch; its checkpoints read as one entry each', async () => {
  const state = S.initialState()
  state.sessions.old = { sessionId: 'old', kind: 'project', project: 'st/app', anchor: '/a', scratch: '/s', branch: S.branchOf('old', 1), restores: 1, state: 'closed', createdAt: 5, updatedAt: 6 }
  state.checkpoints.old = [
    { kind: 'base', turn: 0, seq: 0, commit: hex('0'), branch: S.branchOf('old'), changed: 0, message: 'start', at: 10, receipt: 'r-base' },
    { kind: 'turn', turn: 1, seq: 4, endSeq: 5, commit: hex('1'), branch: S.branchOf('old'), changed: 2, message: 't1', at: 20 },
    { kind: 'restore', turn: 0, seq: 6, endSeq: 6, commit: hex('0'), branch: S.branchOf('old', 1), changed: 0, message: 'r', at: 30 },
  ]
  const forks = []
  const f = await fixture({ state, lfs: { branch: { fork: async (project, branch, from, options) => { forks.push([branch, from, options?.at]); return { commit: options?.at } } } } })
  try {
    await f.s.ready()
    assert.deepEqual(f.s.table.of('old').map((r) => [r.project, r.branch, r.created, r.removed]), [['st/app', S.branchOf('old', 1), null, undefined]], 'nothing listed: the creation time is unknown')
    assert.equal(f.saved().rows.length, 1, 'the row is saved')
    const checkpoints = f.s.checkpoints('old')
    assert.deepEqual(checkpoints.map((c) => c.entries), [
      [{ project: 'st/app', branch: S.branchOf('old'), head: hex('0'), receipt: 'r-base' }],
      [{ project: 'st/app', branch: S.branchOf('old'), head: hex('1') }],
      [{ project: 'st/app', branch: S.branchOf('old', 1), head: hex('0') }],
    ])
    assert.ok(checkpoints.every((c) => c.project === 'st/app'))
    const view = await f.s.view('old')
    assert.equal(view.binding.project, 'st/app'); assert.equal(view.binding.branch, S.branchOf('old', 1)); assert.equal(view.binding.branchKind, 'restore')
    assert.deepEqual(f.state().sessions.old, state.sessions.old, 'the old binding is left as it was')
    // restoring an old checkpoint forks the next free generation of its Branch
    await f.s.restore('old', hex('1'))
    assert.deepEqual(forks, [[`${S.branchOf('old')}.r2`, S.branchOf('old'), hex('1')]], '.r1 is taken by the earlier restore')
    assert.equal(f.s.table.of('old')[0].branch, `${S.branchOf('old')}.r2`, 'the restored Branch is the row\'s')
  } finally { await f.close() }
})

test('migration: every earlier projects.json becomes rows (same project, name reused, gone; mentions dropped), then the files go; idempotent', async () => {
  const state = S.initialState()
  state.sessions.legacy = { sessionId: 'legacy', kind: 'project', project: 'st/app', anchor: '/a', scratch: '/s', branch: S.branchOf('legacy'), state: 'closed', createdAt: Date.parse('2026-12-05T00:00:00Z'), updatedAt: Date.parse('2026-12-05T01:00:00Z') }
  const lfs = projectsLfs({ 'st/app': '2026-12-01T00:00:00.000Z', 'st/reused': '2026-12-10T00:00:00.000Z', 'st/restamped': '2026-12-10T00:00:00.000Z', 'st/quiet': '2026-12-10T00:00:00.000Z', 'down/x': undefined })
  delete lfs.projects['down/x']
  lfs.store.list = async () => ({ items: [{ store: 'st', state: 'ready' }, { store: 'down', state: 'broken', reason: 'unreachable' }] })
  const forked = []
  const there = new Set(['st/restamped keep'])
  lfs.branch = {
    fork: async (project, branch) => { forked.push([project, branch]); return { commit: hex('a') } },
    get: async (project, branch) => { if (there.has(`${project} ${branch}`)) return { branch, commit: hex('b') }; throw Object.assign(new Error(`no Branch ${branch}`), { code: 'NotFound' }) },
  }
  const f = await fixture({ state, lfs })
  try {
    const old = (id, record) => {
      mkdirSync(join(f.plugin, 'sessions', id), { recursive: true })
      writeFileSync(join(f.plugin, 'sessions', id, 'projects.json'), JSON.stringify({ version: 1, sessionId: id, ...record }))
      writeFileSync(join(f.plugin, 'sessions', id, 'projects.json.lock'), '')
    }
    const entry = (project, at, extra = {}) => ({ project, branches: [], first: 'r1', at, mentioned: false, writes: 0, ...extra })
    old('s1', {
      projects: [
        entry('st/app', '2026-12-02T00:00:00.000Z', { branches: ['dsh.s1', 'dsh.s1.r1'], writes: 3, last: '2026-12-09T00:00:00.000Z' }),
        entry('st/reused', '2026-12-03T00:00:00.000Z', { branches: ['feat'] }),
        entry('st/gone', '2026-12-03T00:00:00.000Z'),
        entry('down/x', '2026-12-03T00:00:00.000Z'),
        entry('st/said', '2026-12-03T00:00:00.000Z', { mentioned: true, first: null }),
        // created after first use, but the session's Branch is there: LayerFS restamped the time
        entry('st/restamped', '2026-12-03T00:00:00.000Z', { branches: ['keep'] }),
        // created after first use, nothing to look for: kept bound
        entry('st/quiet', '2026-12-03T00:00:00.000Z'),
      ],
      workspaces: { 'box:w': { project: 'st/app', branch: 'dsh.s1' } },
    })
    old('s2', { projects: [entry('st/app', '2026-12-04T00:00:00.000Z')], forkOf: 's1' })
    await f.s.ready()
    const rows = (id) => f.s.table.of(id).map((r) => [r.project, r.created, r.branch, r.removed ?? null])
    assert.deepEqual(rows('s1').sort((a, b) => a[0].localeCompare(b[0])), [
      ['down/x', null, null, null],
      ['st/app', '2026-12-01T00:00:00.000Z', 'dsh.s1.r1', null],
      ['st/gone', null, null, 'gone'],
      ['st/quiet', '2026-12-10T00:00:00.000Z', null, null],
      ['st/restamped', '2026-12-10T00:00:00.000Z', 'keep', null],
      ['st/reused', null, 'feat', 'renamed'],
    ], 'created before first use: the same project; created after with its Branch missing: the name was reused; created after with its Branch there, or nothing to look for: the same project (LayerFS restamps); not listed: gone; a Store down: unknown; a mention: no row')
    assert.equal(f.s.table.of('s1').find((r) => r.project === 'st/app').last, '2026-12-09T00:00:00.000Z', 'the latest call time is kept')
    assert.deepEqual(rows('s2'), [['st/app', '2026-12-01T00:00:00.000Z', null, null]])
    assert.deepEqual(rows('legacy'), [['st/app', '2026-12-01T00:00:00.000Z', S.branchOf('legacy'), null]], 'a legacy project session gets its row')
    assert.equal(f.state().forks.s2, 's1')
    assert.deepEqual(f.state().mounts['box:w'], { project: 'st/app', branch: 'dsh.s1' })
    for (const id of ['s1', 's2']) {
      assert.equal(existsSync(join(f.plugin, 'sessions', id, 'projects.json')), false, `${id}: the old file is gone`)
      assert.equal(existsSync(join(f.plugin, 'sessions', id, 'projects.json.lock')), false)
    }
    // the views: removed rows are flagged, and a project's sessions skip them
    const view = (await f.s.projectsView('s1')).projects
    assert.deepEqual(view.filter((p) => p.state === 'removed').map((p) => [p.project, p.reason]).sort(), [['st/gone', 'gone'], ['st/reused', 'renamed']])
    assert.deepEqual(await f.s.sessionsOf('st/reused'), [])
    assert.deepEqual((await f.s.sessionsOf('st/app')).map((r) => r.session).sort(), ['legacy', 's1', 's2'])
    // again (a restart): nothing new
    const count = f.saved().rows.length
    assert.deepEqual(await f.s.migrateBindings(), { rows: 0, files: 0 })
    assert.equal(f.saved().rows.length, count)
    assert.deepEqual(forked, [], 'no dsh.project.<uuid> Branch is made')
    // a call on the reused name now binds the new project: a new row beside the removed one
    await f.s.noteCall(receipt(['file', 'read', 'st/reused', 'main', '/a'], { sessionId: 's1', at: Date.parse('2026-12-11T12:00:00Z') }))
    assert.deepEqual(rows('s1').filter((r) => r[0] === 'st/reused'), [['st/reused', '2026-12-10T00:00:00.000Z', null, null], ['st/reused', null, 'feat', 'renamed']])
  } finally { await f.close() }
})

test('receipts take their project and Workspace from LayerFS\'s call log line', () => {
  const identity = { origin: 'tool', sessionId: 'root', project: '', toolCallId: 'call-1', caller: 'dsh_root' }
  const commit = S.receiptFromLine({ at: 1, argv: ['workspace', 'commit', 'box:w'], project: 'st/app', workspace: 'box:w', outcome: 'ok', tag: 'call-1:r1', caller: 'dsh_root' }, identity, 'r1')
  assert.equal(commit.project, 'st/app'); assert.equal(commit.workspace, 'box:w')
  const unknownCommit = S.receiptFromLine({ at: 1, argv: ['workspace', 'commit', 'box:w'], outcome: 'ok', tag: 'call-1:r2' }, identity, 'r2')
  assert.equal(unknownCommit.project, '', 'no project logged and not the identity\'s Workspace: unknown')
  const write = S.receiptFromLine({ at: 1, argv: ['file', 'write', 'st/b', 'task', '/a'], outcome: 'ok', tag: 'call-1:r3' }, identity, 'r3')
  assert.equal(write.project, 'st/b')
  assert.deepEqual(S.B.writeTarget(write), { project: 'st/b', branch: 'task' })
  assert.equal(S.B.writeTarget({ operation: 'file.read', argv: ['file', 'read', 'st/b', 'task'] }), undefined)
})

test('sessions an earlier build took out of DSH\'s workspace list go back to the workspace of their folder, Scratch included', async () => {
  const f = await fixture()
  try {
    const work = join(f.dir, 'work')
    mkdirSync(work, { recursive: true })
    const attached = []
    const ws = (id, path) => ({ id, path, title: id, sessionIds: [], attachSession: async (sid) => { attached.push([id, sid]) }, setTitle: async () => {} })
    const workspaces = [ws('w1', work), { ...ws('w2', '/elsewhere'), sessionIds: ['listed'] }]
    f.ctx.workspaceRegistry = {
      archivedSessionIds: ['archived'],
      list: () => workspaces,
      get: (id) => workspaces.find((w) => w.id === id),
      create: async (path, title) => { const made = ws('scratch', path); made.title = title; workspaces.push(made); return made },
    }
    const header = { inWork: { cwd: work }, inScratch: { cwd: f.s.scratchAnchor }, sub: { cwd: work, origin: 'subagent', parentSession: 'inWork' }, archived: { cwd: work }, listed: { cwd: work }, gone: { cwd: join(f.dir, 'deleted') } }
    f.ctx.sessions = { get: (id) => header[id] ? { id, header: { id, ...header[id] } } : undefined }
    const back = await f.s.unhide(['inWork', 'inScratch', 'sub', 'archived', 'listed', 'gone', 'missing'])
    assert.deepEqual(back, ['inWork', 'inScratch'])
    assert.deepEqual(attached, [['w1', 'inWork'], ['scratch', 'inScratch']])
  } finally { await f.close() }
})

test('any session can be deleted: its rows go and its projects\' pages hear of it; its project and Branches are not touched', async () => {
  const f = await fixture()
  try {
    await f.s.noteCall(receipt(['file', 'write', 'st/app', 'task', '/a']))
    await f.s.noteCall(receipt(['file', 'read', 'st/app', 'main', '/a'], { sessionId: 'kept' }))
    assert.deepEqual(f.saved().rows.map((r) => r.session).sort(), ['kept', 'root'], 'bound, recorded')
    assert.deepEqual(await f.s.deleteConversation('root'), ['root'])
    assert.deepEqual(f.s.table.of('root'), [])
    assert.deepEqual(f.saved().rows.map((r) => r.session), ['kept'], 'its rows are gone, others stay')
    assert.equal(existsSync(join(f.dir, 'plugin', 'sessions', 'root')), false, 'its records are gone')
    assert.ok(f.events.some((e) => e.type === 'layerfs-session' && e.data?.sessionId === 'root' && e.data?.deleted), 'the pages hear of it')
    assert.ok(f.events.some((e) => e.type === 'layerfs-workspaces-changed' && e.data?.project === 'st/app'), 'its project\'s pages too')
    assert.deepEqual(await f.s.deleteConversation('never-bound'), ['never-bound'], 'a session that never used LayerFS is not refused')
  } finally { await f.close() }
})
