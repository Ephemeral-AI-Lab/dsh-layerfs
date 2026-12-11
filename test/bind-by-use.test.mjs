// Sessions bind LayerFS projects by use (docs/specs/sessions-bind-by-use.md):
// which calls bind (an agent's completed call does, a refusal or a host call
// does not, a subagent's binds its root), `session.projects` order and
// Branches, mentions, multi-Branch checkpoints and restore, the shell
// environment of an unbound session, migration of an earlier build's project
// session, and putting hidden sessions back in their workspaces.
//   node --test test/bind-by-use.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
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
  return { s, dir, records, live, events, ctx: sctx, state: () => value, close }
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
    assert.deepEqual((await f.s.projectsOf('root')).projects, [], 'nothing binds')
    assert.equal(existsSync(join(f.dir, 'plugin', 'sessions', 'root', 'projects.json')), false, 'an unbound session writes no record')

    const read = receipt(['file', 'read', 'st/app', 'main', '/README.md'])
    await f.s.noteCall(read)
    await f.s.noteCall(receipt(['file', 'write', 'st/unsure', 'task', '/a'], { outcome: 'unknown' }))
    // a subagent's call binds the root it leads to, not itself
    f.s.noteParent('sub', 'root')
    f.s.noteParent('subsub', 'sub')
    await f.s.noteCall(receipt(['file', 'read', 'st/deep', 'main', '/a'], { sessionId: 'subsub' }))
    const view = await f.s.projectsView('subsub')
    assert.equal(view.sessionId, 'root', 'a subagent answers its root')
    assert.deepEqual(view.projects.map((p) => p.project), ['st/app', 'st/unsure', 'st/deep'])
    assert.equal(view.projects[0].first, read.id)
    assert.deepEqual(view.projects[0].branches, [], 'a read writes no Branch')
    assert.deepEqual(view.projects[1].branches, ['task'], 'an uncertain write may have written: its Branch is listed')
    assert.equal(view.projects[1].writes, 0, 'but it is not a counted write')
    assert.deepEqual((await f.s.projectsOf('sub')).projects, [])
    // the same receipt seen twice binds once
    await f.s.noteCall(read)
    assert.equal((await f.s.projectsOf('root')).projects.length, 3)
    assert.ok(S.B.readRecord('root', f.records.readProjects('root')).projects.length === 3, 'the record is on disk')
  } finally { await f.close() }
})

test('session.projects: ordered by first use; the Branches each project\'s writes wrote, newest last; health per Store', async () => {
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
    await f.s.noteCall(receipt(['file', 'edit', 'st/b', 'task1', '/a']))
    const view = await f.s.projectsView('root')
    assert.deepEqual(view.projects.map((p) => [p.project, p.branches, p.writes, p.mentioned]), [
      ['st/b', ['task2', 'main', 'task1'], 4, false],
      ['st/a', ['feat', 'other'], 2, false],
    ])
    assert.ok(view.projects.every((p) => typeof p.at === 'string' && !Number.isNaN(Date.parse(p.at))))
    assert.ok(view.projects.every((p) => p.unreachable === undefined))
    // a Store no longer listed: still bound, with the reason
    lfs.store.list = async () => ({ items: [] })
    await f.s.refreshAvailability()
    const down = await f.s.projectsView('root')
    assert.deepEqual(down.projects.map((p) => p.project), ['st/b', 'st/a'], 'nothing is dropped')
    assert.match(down.projects[0].unreachable, /no longer listed/)
    // the view's first project is the first bound one
    const state = await f.s.view('root')
    assert.equal(state.binding.project, 'st/b'); assert.equal(state.binding.branch, 'task1'); assert.equal(state.project, 'st/b')
    assert.equal(state.projects.length, 2)
  } finally { await f.close() }
})

test('mentions: a catalog project named in the person\'s message is listed as mentioned until a call binds it', async () => {
  const lfs = { project: { list: async () => ({ items: [{ project: 'st/c' }, { store: 'lab', name: 'x' }] }) } }
  const f = await fixture({ lfs })
  try {
    await f.s.noteCall(receipt(['file', 'read', 'st/a', 'main', '/a']))
    await f.s.noteMessage('root', 'Please look at st/c, lab/x and not/listed, or path/a/b.')
    let rows = (await f.s.projectsOf('root'))
    assert.deepEqual(S.B.orderedProjects(rows).map((p) => [p.project, p.mentioned, p.first]), [['st/a', false, rows.projects[0].first], ['st/c', true, null], ['lab/x', true, null]])
    const bind = receipt(['file', 'read', 'lab/x', 'main', '/a'])
    await f.s.noteCall(bind)
    rows = await f.s.projectsOf('root')
    assert.deepEqual(S.B.orderedProjects(rows).map((p) => [p.project, p.mentioned]), [['st/a', false], ['lab/x', false], ['st/c', true]])
    assert.equal(rows.projects.find((p) => p.project === 'lab/x').first, bind.id)
    assert.deepEqual(S.B.mentionedNames('`st/app` and (lab/layerfs). https://x.io/a/b c/d/e'), ['st/app', 'lab/layerfs'])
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
    const b = (await f.s.projectsOf('root')).projects.find((p) => p.project === 'st/b')
    assert.equal(b.branches.at(-1), 'task.r1')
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

test('an earlier build\'s project session opens bound to its project with its dsh Branches; its checkpoints read as one entry each', async () => {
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
    const record = await f.s.projectsOf('old')
    assert.deepEqual(record.projects.map((p) => [p.project, p.branches, p.mentioned, p.first]), [['st/app', [S.branchOf('old'), S.branchOf('old', 1)], false, 'r-base']])
    assert.ok(f.records.readProjects('old'), 'the migrated record is written')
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
    // a rebuild from receipts never drops the migrated project
    const rebuilt = await f.s.rebuild('old')
    assert.deepEqual(rebuilt.projects.map((p) => p.project), ['st/app'])
    // restoring an old checkpoint forks the next free generation of its Branch
    await f.s.restore('old', hex('1'))
    assert.deepEqual(forks, [[`${S.branchOf('old')}.r2`, S.branchOf('old'), hex('1')]], '.r1 is taken by the earlier restore')
  } finally { await f.close() }
})

test('a rebuild merges receipts into the kept record and never drops a project; the call log rebuild reads LayerFS outcomes', async () => {
  const f = await fixture()
  try {
    // what collect does: record the receipt, then bind by it
    const kept = receipt(['file', 'write', 'st/kept', 'b1', '/a'])
    await f.records.recordInvocation(kept)
    await f.s.noteCall(kept)
    // a receipt kept in the sidecar but never applied (an older build's), and one of a subagent
    await f.records.recordInvocation(receipt(['branch', 'fork', 'st/late', 'feat', 'main'], { sessionId: 'root' }))
    f.s.noteParent('sub', 'root')
    await f.records.recordInvocation(receipt(['file', 'write', 'st/sub', 'x', '/a'], { sessionId: 'sub' }))
    // a record on disk that holds a project no receipt names and lost one they do (the cache is dropped so it is read)
    f.records.writeProjects('root', { version: 1, sessionId: 'root', projects: [{ project: 'st/only-kept', branches: ['z'], first: null, at: new Date(1).toISOString(), mentioned: false, writes: 1 }] })
    f.s.recordCache = undefined
    const rebuilt = await f.s.rebuild('root')
    assert.deepEqual(rebuilt.projects.map((p) => p.project), ['st/only-kept', 'st/kept', 'st/late', 'st/sub'])
    assert.deepEqual(S.B.readRecord('root', f.records.readProjects('root')).projects.map((p) => p.project), ['st/only-kept', 'st/kept', 'st/late', 'st/sub'])

    const ok = S.receiptOfLine({ at: 5, argv: ['file', 'write', 'st/a', 'b', '/x'], caller: 'dsh_root', tag: 'call-1:abc', outcome: 'ok' })
    assert.equal(ok.outcome, 'success'); assert.equal(ok.id, 'abc'); assert.equal(ok.origin, 'tool'); assert.equal(ok.project, 'st/a')
    assert.equal(S.receiptOfLine({ at: 5, argv: ['file', 'read', 'st/a'], tag: 'call-1:x', outcome: 'Unknown' }).outcome, 'unknown')
    assert.equal(S.receiptOfLine({ at: 5, argv: ['file', 'read', 'st/a'], tag: 'call-1:y', outcome: 'NotFound' }).outcome, 'refusal')
    assert.equal(S.receiptOfLine({ at: 5, argv: ['branch', 'get', 'st/a', 'main'], tag: 'host.view:z', outcome: 'ok' }).origin, 'host')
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

test('a project keeps the session\'s latest call time, saved once a minute; the project\'s session list is ordered by it', () => {
  const r = (at, argv = ['file', 'read', 'st/app', 'main', '/a']) => ({ id: `t${at}`, origin: 'tool', sessionId: 'root', project: argv[2], operation: `${argv[0]}.${argv[1]}`, outcome: 'success', argv, at })
  const record = S.B.emptyRecord('root')
  const t0 = Date.parse('2026-12-11T10:00:00Z')
  assert.equal(S.B.applyReceipt(record, r(t0)).changed, true)
  assert.equal(record.projects[0].last, new Date(t0).toISOString())
  assert.equal(S.B.applyReceipt(record, r(t0 + 10_000)).changed, false, 'a call within the minute is not a change')
  assert.equal(record.projects[0].last, new Date(t0 + 10_000).toISOString(), 'but the time moves')
  assert.equal(S.B.applyReceipt(record, r(t0 + 5_000)).changed, false, 'an older receipt never moves it back')
  assert.equal(record.projects[0].last, new Date(t0 + 10_000).toISOString())
  assert.equal(S.B.applyReceipt(record, r(t0 + 70_000)).changed, true, 'a minute later it is saved')
  assert.equal(record.projects[0].at, new Date(t0).toISOString(), 'first use stays')
  const back = S.B.readRecord('root', JSON.parse(JSON.stringify(record)))
  assert.equal(back.projects[0].last, new Date(t0 + 70_000).toISOString(), 'it survives a read from disk')
  const merged = S.B.mergeRecords(back, { ...S.B.emptyRecord('root'), projects: [{ ...back.projects[0], last: new Date(t0 + 90_000).toISOString() }] })
  assert.equal(merged.projects[0].last, new Date(t0 + 90_000).toISOString(), 'a merge keeps the later one')
})

test('noteCall: a call within the minute moves the session\'s latest call time in memory, without a save; the pages still hear of it', async () => {
  const f = await fixture()
  try {
    const t0 = Date.parse('2026-12-11T10:00:00Z')
    await f.s.noteCall(receipt(['file', 'read', 'st/app', 'main', '/a'], { at: t0 }))
    const saved = JSON.stringify(f.records.readProjects('root'))
    const events = f.events.length
    await f.s.noteCall(receipt(['file', 'read', 'st/app', 'main', '/b'], { at: t0 + 10_000 }))
    assert.equal((await f.s.projectsOf('root')).projects[0].last, new Date(t0 + 10_000).toISOString(), 'the list orders by the latest call')
    assert.equal(JSON.stringify(f.records.readProjects('root')), saved, 'not written to disk')
    await new Promise((resolve) => setTimeout(resolve, 700))
    assert.equal(f.events.filter((e) => e.type === 'layerfs-session' && e.data?.projects).length - f.events.slice(0, events).filter((e) => e.type === 'layerfs-session' && e.data?.projects).length, 1, 'one coalesced event')
  } finally { await f.close() }
})

test('any session can be deleted: one bound by use loses its records here; its project and Branches are not touched', async () => {
  const f = await fixture()
  try {
    await f.s.noteCall(receipt(['file', 'write', 'st/app', 'task', '/a']))
    assert.ok(existsSync(join(f.dir, 'plugin', 'sessions', 'root', 'projects.json')), 'bound, recorded')
    assert.deepEqual(await f.s.deleteConversation('root'), ['root'])
    assert.equal(existsSync(join(f.dir, 'plugin', 'sessions', 'root')), false, 'its records are gone')
    assert.ok(f.events.some((e) => e.type === 'layerfs-session' && e.data?.sessionId === 'root' && e.data?.deleted), 'the pages hear of it')
    assert.ok(f.events.some((e) => e.type === 'layerfs-workspaces-changed' && e.data?.project === 'st/app'), 'its project\'s pages too')
    assert.deepEqual(await f.s.deleteConversation('never-bound'), ['never-bound'], 'a session that never used LayerFS is not refused')
  } finally { await f.close() }
})
