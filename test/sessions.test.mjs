// The sessions service over fakes: availability, conversation deletion,
// receipts and host-read folding, the session view of a legacy binding and the
// sessions.list / annotations / receipts operations. Binding by use is
// test/bind-by-use.test.mjs.
//   node --test test/sessions.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Context } from '@deepseek-ai/cordis'

const root = fileURLToPath(new URL('..', import.meta.url))
// Inside the checkout, so the external DSH packages resolve from node_modules.
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-sessions-'))
await build({
  absWorkingDir: root,
  stdin: {
    contents: "export * from './src/host/sessions/service.ts'\nexport * from './src/host/placement.ts'\nexport * as persistence from './src/host/sessions/record-store.ts'\nexport { initialState } from './src/host/sessions/state.ts'\nexport * from './src/host/sessions/availability.ts'\nexport * as tracing from './src/host/layerfs/tracing.ts'\nexport { apply as applySessionsIndex } from './src/host/sessions/index.ts'\nexport { buildTrajectory, trajectoryRevision } from './src/host/sessions/trace.ts'\n",
    resolveDir: root,
    loader: 'ts',
  },
  outfile: join(out, 'sessions.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  external: ['@deepseek-ai/*'],
  logLevel: 'warning',
})
const S = await import(pathToFileURL(join(out, 'sessions.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))

class Refusal extends Error {
  constructor(code, message = code) { super(message); this.code = code }
}

/** A LayerfsSessions over an in-memory state and a fake lfs, without cordis. */
function sessions({ state = S.initialState(), lfs = {}, layerfsRoot = '/lfs-root' } = {}) {
  const s = Object.create(S.LayerfsSessions.prototype)
  const events = []
  const ctx = {
    layerfs: { state: layerfsRoot, lfs, emit: (type, data) => events.push({ type, data }), ensureHostDaemon: async () => {} },
    sessions: { get: () => undefined },
    logger: () => ({ warn() {}, info() {} }),
  }
  let value = state
  Object.defineProperty(s, 'ctx', { value: ctx })
  Object.defineProperty(s, 'state', { value: { read: () => value, update(fn) { const d = structuredClone(value); value = fn(d) ?? d; return value } } })
  Object.defineProperty(s, 'lanes', { value: new Map() })
  Object.defineProperty(s, 'storeHealth', { value: new Map() })
  Object.defineProperty(s, 'serverChecked', { value: new Map() })
  return { s, events, state: () => value }
}

const session = (id, header, events = []) => ({ id, header: { id, ...header }, snapshotEvents: () => events })
const ran = [{ type: 'turn/start', data: { turn: 1 } }]

/** The `layerfs-session` events fired, each with the execution state saved when it fired. */
function sessionSaves(s, state) {
  const saves = []
  s.ctx.layerfs.emit = (type, data) => {
    if (type === 'layerfs-session') saves.push({ sessionId: data.sessionId, executionState: state().sessions[data.sessionId]?.executionState })
  }
  return saves
}

function leftover(answer, extra = []) {
  const root = mkdtempSync(join(tmpdir(), 'dsh-remount-'))
  const state = S.initialState(), calls = []
  state.sessions.live = { sessionId: 'live', kind: 'project', project: 'st/p', machine: 'vm', sandbox: 'box', branch: 'saved-branch', scratch: root, anchor: root, state: 'closed' }
  const f = sessions({ state, layerfsRoot: root, lfs: {
    branch: { get: async () => ({ commit: 'saved' }) },
    sandbox: {
      get: async (name) => ({ sandbox: name, state: 'ready', workspaces: [{ workspace: 'box:main', branch: 'saved-branch', path: '/x' }, ...extra] }),
      remove: async (name) => { calls.push(['remove', name]); return { ok: true } },
    },
    workspace: {
      unmount: async (ws, options) => { calls.push(['unmount', ws, options]); return answer(options) },
      mount: async (name, b) => { calls.push(['mount', name, b]) },
    },
  } })
  f.s.ctx.get = () => undefined
  f.s.ctx.workingDirectory = { get: () => root }
  return { f, calls, root }
}

test('project removal retains bindings, archive progress and checkpoint references', async () => {
  const state = S.initialState()
  state.sessions.history = { sessionId: 'history', kind: 'project', project: 'store/app', anchor: '/anchor', scratch: '/scratch', state: 'closed' }
  state.checkpoints.history = [{ commit: 'saved' }]
  state.mirror.history = { count: 5, project: 'store/app', branch: 'archive' }
  state.projects['store/app'] = { project: 'store/app', anchor: '/anchor', createdAt: 1 }
  const f = sessions({ state })
  await f.s.forgetProject('store/app')
  assert.deepEqual(f.state().sessions, state.sessions)
  assert.ok(f.events.some((e) => e.type === 'layerfs-workspaces-changed' && e.data.project === 'store/app'))
  assert.deepEqual(f.state().checkpoints, state.checkpoints)
  assert.deepEqual(f.state().mirror, state.mirror)
  assert.deepEqual(f.state().projects, state.projects)
})

test('classifyStore: the 2.0 six states: blocked and broken are unavailable, busy waits, unknown never deactivates', () => {
  assert.equal(S.classifyStore({ store: 's', state: 'ready' }).state, 'available')
  assert.equal(S.classifyStore({ store: 's' }).state, 'available', 'a ready row may leave state out')
  assert.equal(S.classifyStore({ store: 's', state: 'busy', op: { name: 'move' } }).state, 'transient')
  assert.equal(S.classifyStore({ store: 's', state: 'ready', op: { name: 'compact' } }).state, 'transient')
  const blocked = S.classifyStore({ store: 's', state: 'blocked', blocked_by: { machine: 'vm', reason: 'stopped' } })
  assert.deepEqual(blocked, {
    state: 'unavailable',
    reason: 'The machine of Store s (vm) is stopped.',
    failure: { code: 'machine_blocked', store: 's', machine: 'vm', reason: 'stopped' },
  })
  assert.equal(S.classifyStore({ store: 's', state: 'broken', reason: 'unresolved', fix: 'layerfs store move s vm' }).state, 'unavailable')
  assert.match(S.classifyStore({ store: 's', state: 'broken', reason: 'unresolved', fix: 'layerfs store move s vm' }).reason, /Fix: layerfs store move s vm/)
  assert.equal(S.classifyStore(undefined).state, 'removed')
  // a PostgreSQL Store: the live read (`store get --with live`) decides
  assert.equal(S.classifyStore({ store: 'pg', engine: 'postgresql', state: 'ready' }, { store: 'pg', state: 'broken', reason: 'unreachable' }).state, 'unavailable')
  assert.equal(S.classifyStore({ store: 'pg', engine: 'postgresql', state: 'ready' }, { store: 'pg', state: 'ready' }).state, 'available')
  assert.equal(S.classifyStore({ store: 's', state: 'unknown' }).state, 'unknown')
  assert.equal(S.classifyStore({ store: 's', state: 'mystery' }).state, 'unknown')
  // a PostgreSQL Store with no saved password is unavailable, and says what fixes it; never a missing SQLite file or the "Storage page"
  const noLogin = S.classifyStore({ store: 'old', engine: 'postgresql', state: 'broken', reason: 'failed', password_saved: false, fix: 'layerfs store connect old postgresql://db/old --user <user> --password-stdin' })
  assert.equal(noLogin.state, 'unavailable')
  assert.equal(noLogin.failure?.code, 'pg_no_login')
  assert.match(noLogin.reason, /PostgreSQL Store old has no saved password; give one with Edit connection on its Store page/)
  assert.doesNotMatch(noLogin.reason, /file of Store|Storage page/i)
  const priv = S.classifyStore({ store: 'billing', engine: 'postgresql', state: 'broken', reason: 'unreachable', message: 'role app lacks USAGE on schema layerfs (2 privilege(s) missing in all)' })
  assert.equal(priv.failure?.code, 'pg_privilege')
  assert.match(priv.reason, /lacks USAGE on schema layerfs/)
  const dns = S.classifyStore({ store: 'dev', engine: 'postgresql', state: 'broken', reason: 'unreachable', message: 'pack persistence: Refused { status: "Closed" }' })
  assert.equal(dns.failure?.code, 'pg_daemon_dns')
})

/** Store health poll fixture: an active owner + its subagent on `st`, another active session on `ok`. */
function polled(stores, statuses = {}) {
  const state = S.initialState()
  state.sessions.owner = { sessionId: 'owner', kind: 'project', project: 'st/app', machine: 'vm', sandbox: 'box', branch: 'dsh.owner', ws: 'box:main', mount: '/m', scratch: '/scratch', anchor: '/anchor', state: 'bound', executionState: 'active' }
  state.sessions.child = { sessionId: 'child', kind: 'shared', project: 'st/app', parent: 'owner', mount: '/m', scratch: '/scratch', anchor: '/anchor', state: 'bound', executionState: 'active' }
  state.sessions.calm = { sessionId: 'calm', kind: 'project', project: 'ok/app', machine: 'macos-host', sandbox: 'calm-box', ws: 'calm-box:main', scratch: '/s2', anchor: '/a2', state: 'bound', executionState: 'active' }
  state.checkpoints.owner = [{ commit: 'saved', branch: 'dsh.owner' }]
  const calls = []
  const f = sessions({ state, lfs: {
    // 2.0: `store list --detail` rows, and a PostgreSQL Store's `store get --with live`
    store: {
      list: async () => { calls.push('list'); if (stores instanceof Error) throw stores; return { items: stores() } },
      get: async (name) => { calls.push(`get:${name}`); return statuses[name]?.() ?? { store: name, state: 'ready' } },
    },
    workspace: { mount: async () => { calls.push('mount') } }, sandbox: { create: async () => { calls.push('create') }, remove: async () => { calls.push('remove') } },
  } })
  return { ...f, calls }
}

test('the availability poll never deactivates on a busy Store, an unknown state or a failed list', async () => {
  const busy = polled(() => [{ store: 'st', state: 'busy', op: { name: 'move' } }, { store: 'ok', state: 'unknown' }])
  await busy.s.refreshAvailability()
  assert.equal(busy.state().sessions.owner.state, 'bound')
  assert.equal(busy.state().sessions.calm.state, 'bound')
  const offline = polled(Object.assign(new Error('cli gone'), { code: 'Unavailable' }))
  await offline.s.refreshAvailability()
  assert.equal(offline.state().sessions.owner.state, 'bound')
})

test('pgPlacement: the last machine while attached and placeable, else the only attached one, else none; placeable means running, PostgreSQL Sandboxes, not broken (spec v23)', () => {
  const m = (name, more = {}) => ({ name, supports: ['sqlite', 'postgresql_sandbox'], ...more })
  const fleet = [m('macos-host'), m('docker'), m('vm1', { state: 'stopped' }), m('vm2', { state: 'broken' })]
  assert.equal(S.pgPlacement(fleet, { last: 'docker', attached: ['docker'] }), 'docker')
  assert.equal(S.pgPlacement(fleet, { last: 'docker', attached: ['macos-host'] }), 'macos-host', 'a last machine no longer attached is not chosen: the only attached one')
  assert.equal(S.pgPlacement(fleet, { last: 'vm1', attached: ['vm1', 'vm2', 'docker'] }), null, 'a stopped last machine, several attached: LayerFS asks for one')
  assert.equal(S.pgPlacement(fleet, { last: 'gone', attached: [] }), null, 'none attached: not even the host machine')
  assert.equal(S.pgPlacement([], { attached: ['vm1'] }), 'vm1', 'the only attached machine, as LayerFS picks it')
  assert.deepEqual(S.attachedFrom({ machines: [{ machine: 'macos-host', reached: null }, { machine: 'docker', reached: 'failed' }, { machine: 'vm', reached: 'ok' }] }), ['vm', 'macos-host', 'docker'], 'a machine that reached the database first')
  assert.deepEqual(S.attachedFrom({ machines: ['a', 'b'] }), ['a', 'b'], 'store list names only')
  assert.deepEqual(S.attachedFrom({}), [])
  assert.equal(S.lastUsed([{ machine: 'a', created_at: '2026-01-01T00:00:00Z' }, { machine: 'b', created_at: '2026-02-01T00:00:00Z' }]), 'b')
  assert.equal(S.placeable({ name: 'x' }), true, 'a machine that says nothing about support or state is placeable')
})

test('deleting a project\'s conversations: loaded ones are archived with activity stopped first, other projects stay', async () => {
  const state = S.initialState()
  state.sessions.bound = { sessionId: 'bound', kind: 'project', project: 'demo/app', sandbox: 'dsh-bound', anchor: '/a', scratch: '/s', state: 'bound' }
  state.sessions.child = { sessionId: 'child', kind: 'shared', project: 'demo/app', parent: 'bound', anchor: '/a', scratch: '/s', state: 'bound' }
  state.sessions.folder = { sessionId: 'folder', kind: 'project', project: 'other/app', anchor: '/a', scratch: '/s', state: 'closed' }
  state.checkpoints.bound = [{ commit: 'c1' }]
  state.mirror.bound = { count: 3, project: 'demo/app', branch: 'dsh.session.bound' }
  state.projects['demo/app'] = { project: 'demo/app', anchor: '/a', createdAt: 1 }
  const closed = [], archived = [], deleted = [], forgotten = []
  const f = sessions({ state, lfs: { sandbox: { remove: async (name, options) => { closed.push([name, options]); return { ok: true } } } } })
  // Owner routes: two of this project, one of another.
  const owners = { bound: { project: 'demo/app' }, archivedOnly: { project: 'demo/app' }, foreign: { project: 'other/app' } }
  const persistence = {
    ownedSessionIds: () => Object.keys(owners),
    ownerOf: (id) => owners[id] && { project: owners[id].project },
    deleteSessions: async (ids) => { deleted.push(...ids); return ids },
  }
  Object.assign(f.s.ctx, {
    get: (name) => ((name === 'sessionPersistence' || name === 'layerfsRecords') ? persistence : undefined),
    sessions: { get: (id) => (id === 'bound' ? { id } : undefined) },
    workspaceRegistry: { archiveSession: async (id, options) => { archived.push([id, options]) } },
  })
  Object.defineProperty(f.s, 'store', { value: { forget: (id) => forgotten.push(id) } })
  const ids = await f.s.deleteConversationsOfProject('demo/app')
  assert.deepEqual(ids.sort(), ['archivedOnly', 'bound', 'child'])
  assert.deepEqual(archived, [['bound', { stopActivity: true }]], 'only the loaded session is archived, with its activity stopped')
  assert.deepEqual(closed, [['dsh-bound', { force: true }]], 'the session Sandbox an earlier build made goes with its conversation')
  assert.deepEqual(deleted.sort(), ids.sort())
  assert.deepEqual(forgotten.sort(), ids.sort())
  assert.deepEqual(Object.keys(f.state().sessions), ['folder'], 'another project\'s binding stays')
  assert.deepEqual(f.state().checkpoints, {})
  assert.deepEqual(f.state().mirror, {})
  assert.deepEqual(Object.keys(f.state().projects), ['demo/app'], 'project workspaces are not this step\'s to drop')
  assert.ok(f.events.some((e) => e.type === 'layerfs-workspaces-changed' && e.data.project === 'demo/app'))
})

function removeFixture() {
  const state = S.initialState()
  state.sessions.bound = { sessionId: 'bound', kind: 'project', project: 'demo/app', sandbox: 'dsh-bound', anchor: '/a', scratch: '/s', state: 'closed' }
  state.sessions.other = { sessionId: 'other', kind: 'project', project: 'live/app', anchor: '/a', scratch: '/s', state: 'closed' }
  state.sessions.folder = { sessionId: 'folder', kind: 'folder', anchor: '/a', scratch: '/s', state: 'closed' }
  const deleted = [], closed = []
  const f = sessions({ state, lfs: { sandbox: { remove: async (name) => { closed.push(name); return { ok: true } } } } })
  // `renamed` routes to the project's old address; `reused` is another project that took its address since.
  const owners = { routed: { project: 'demo/app' }, renamed: { project: 'demo/old-name' }, reused: { project: 'demo/app' }, foreign: { project: 'live/app' } }
  const ids = { routed: 'P1', renamed: 'P1', reused: 'P9', foreign: 'P2', bound: 'P1' }
  const persistence = {
    ownedSessionIds: () => Object.keys(owners),
    ownerOf: (id) => owners[id],
    projectIdOf: (id) => ids[id],
    deleteSessions: async (list) => { deleted.push(...list); return list },
  }
  Object.assign(f.s.ctx, {
    get: (name) => ((name === 'sessionPersistence' || name === 'layerfsRecords') ? persistence : undefined),
    sessions: { get: () => undefined },
    workspaceRegistry: { archiveSession: async () => {} },
  })
  Object.defineProperty(f.s, 'store', { value: { forget: () => {} } })
  return { ...f, deleted, closed }
}

test('Remove on a project row deletes its conversations by identity, live project or not', async () => {
  const f = removeFixture()
  const removed = await f.s.deleteConversationsOfProject('demo/app', 'P1')
  assert.deepEqual(removed, ['bound', 'renamed', 'routed'], 'by identity, plus the address for a conversation that records none')
  assert.deepEqual(f.deleted.sort(), removed)
  assert.deepEqual(f.closed, ['dsh-bound'])
  assert.deepEqual(Object.keys(f.state().sessions).sort(), ['folder', 'other'])
  const g = removeFixture()
  assert.deepEqual(await g.s.deleteConversationsOfProject('demo/app'), ['bound', 'reused', 'routed'], 'without an identity the address decides')
})

test('Delete on a conversation row deletes that conversation only; any session can be deleted', async () => {
  const f = removeFixture()
  assert.deepEqual(await f.s.deleteConversation('renamed'), ['renamed'])
  assert.deepEqual(await f.s.deleteConversation('bound'), ['bound'])
  assert.deepEqual(f.deleted, ['renamed', 'bound'])
  assert.deepEqual(Object.keys(f.state().sessions).sort(), ['folder', 'other'])
  // owner 2026-12-11: sessions may be deleted freely, a DSH folder conversation included
  assert.deepEqual(await f.s.deleteConversation('folder'), ['folder'])
  assert.deepEqual(Object.keys(f.state().sessions).sort(), ['other'])
})

// ---------------------------------------------------------------- checkpoint receipts

const hex = (c) => c.repeat(66)
/** A fake lfs whose calls go through the real trace path (receipt id + log tag). */
function traced(operation, answer, tags, target) {
  return (...args) => S.tracing.traceInvocation(operation, async (tag) => { tags.push(tag); return answer(...args) }, undefined, target?.(...args))
}
function receiptFixture(lfs, state) {
  const recorded = []
  const f = sessions({ state, lfs })
  f.s.ctx.get = (name) => (name === 'sessionPersistence' || name === 'layerfsRecords') ? { recordInvocation: async (row) => { recorded.push(row) }, updateSidecar: async () => {} } : undefined
  return { ...f, recorded }
}
const boundState = (extra = {}) => {
  const state = S.initialState()
  state.sessions.a = { sessionId: 'a', kind: 'project', project: 'st/app', state: 'bound', ws: 'sb:main', sandbox: 'sb', branch: 'internal', ...extra }
  return state
}

test('archive writes stay untagged and record no receipt', async () => {
  const recorded = [], tags = []
  await S.tracing.withTraceContext({ origin: 'host', sessionId: 'a', project: 'st/app', record: async (row) => { recorded.push(row) } }, () =>
    S.tracing.withoutTraceContext(() => S.tracing.traceInvocation('file.apply', async (tag) => { tags.push(tag); return { commit: hex('e') } })))
  assert.deepEqual(tags, [undefined]); assert.deepEqual(recorded, [])
})

// A session's own host reads (the checkpoint's head reads, any host call made
// for it) run in its trace context: a successful read folds into the sidecar
// counter, while a tool read and a write keep their receipts. Every session has
// these records, owned by a project or not. The receipt policy itself is
// covered in test/receipt-policy.test.mjs.
test('a session\'s host reads fold into its sidecar; a tool read and a write keep receipts; an unowned session has them too', async () => {
  const dir = mkdtempSync(join(root, '.dev-test-receipt-wiring-'))
  const tags = []
  const info = { project: 'store/app', store: 'store', engine: 'sqlite', machine: 'vm', created_at: '1970-01-01T00:00:00.100Z' }
  // the UUID an earlier build claimed (this build only reads it)
  const branches = ['dsh.project.00000000-0000-4000-8000-00000000000a']
  const lfs = {
    project: { get: traced('project.get', () => info, tags), list: async () => ({ items: [info] }) },
    branch: { get: traced('branch.get', () => ({ commit: hex('a') }), tags), list: async () => ({ items: branches.map((branch) => ({ branch })) }), fork: async (_, branch) => { branches.push(branch); return { commit: hex('a') } } },
    workspace: { status: traced('workspace.status', () => ({ changes_count: 0 }), tags) },
  }
  const ctx = new Context()
  ctx.provide('layerfs', { state: join(dir, 'plugin'), projectSessionHome: join(dir, 'project-home'), home: join(dir, 'layerfs', 'home'), lfs })
  const fork = ctx.plugin(S.persistence.LayerfsRecords)
  try {
    await fork.await()
    const p = ctx.get('layerfsRecords')
    await p.migrateProject('live', 'store/app')
    tags.length = 0
    const attached = () => {
      const f = sessions({ lfs })
      f.s.ctx.get = (name) => name === 'layerfsRecords' ? p : name === 'layerfsSessions' ? f.s : undefined
      return f.s
    }
    const live = attached()
    const poll = (s, id) => s.hostOperation(id, 'store/app', 'view', undefined, async () => { await lfs.project.get('store/app'); await lfs.workspace.status('box:main') })
    await poll(live, 'live')
    const observed = tags.filter((tag) => tag !== undefined)
    assert.equal(observed.length, 2, 'the host made its reads')
    assert.ok(observed.every((tag) => /^host\.view:[0-9a-f]+$/.test(tag)), 'each call carries a host step tag')
    const annotations = await p.readSidecar('live')
    assert.equal(annotations.receipts.readsTotal, 2, 'successful host reads folded')
    assert.equal(annotations.receipts.reads['workspace.status'].count, 1)
    assert.deepEqual(annotations.invocations, [], 'a folded read writes no receipt')

    const events = [
      { type: 'turn/start', seq: 1, time: 10, data: { turn: 1 } },
      { type: 'user/message', seq: 2, time: 11, data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'go' }] } },
      { type: 'turn/end', seq: 3, time: 12, data: { turn: 1 } },
    ]
    const input = { sessionId: 'live', project: 'store/app', branch: 'internal', events, invocations: annotations.invocations, checkpoints: [], receipts: annotations.receipts }
    const revision = S.trajectoryRevision(input)
    const observation = S.buildTrajectory(input).turns.flatMap((turn) => turn.records).find((record) => record.kind === 'observation')
    assert.ok(observation, 'the trajectory carries the observation record')
    assert.equal(observation.reads, annotations.receipts.readsTotal)
    assert.ok(observation.top.some((line) => line.startsWith('workspace status: ')))

    for (let i = 0; i < 20; i++) await poll(live, 'live')
    const polled = await p.readSidecar('live')
    assert.equal(polled.receipts.readsTotal, 42, 'every poll folded')
    assert.deepEqual(polled.invocations, [], 'a poll loop writes no receipts')
    assert.notEqual(S.trajectoryRevision({ ...input, receipts: polled.receipts }), revision)

    // An agent's own read is a command: one receipt, no fold.
    await p.recordInvocation({ id: 'tool-read', origin: 'tool', sessionId: 'live', project: 'store/app', operation: 'file.read',
      outcome: 'success', versions: [], at: 2, argv: ['file', 'read', 'store/app', 'internal', '/README.md'] })
    await p.recordInvocation({ id: 'write', origin: 'host', sessionId: 'live', project: 'store/app', operation: 'file.write',
      outcome: 'success', versions: [{ kind: 'Commit', id: hex('b'), effect: 'created' }], at: 3, argv: ['file', 'write', 'store/app', 'internal', '/README.md'] })
    const written = await p.readSidecar('live')
    assert.deepEqual(written.invocations.map((row) => row.id), ['tool-read', 'write'])
    assert.equal(written.receipts.readsTotal, 42, 'a command and a write bump no read')

    // A session no project owns (any ordinary DSH session) keeps receipts and folds reads too.
    const plain = attached()
    await poll(plain, 'plain')
    await p.recordInvocation({ id: 'own-call', origin: 'tool', sessionId: 'plain', project: 'store/app', operation: 'file.write',
      outcome: 'success', versions: [], at: 4, argv: ['file', 'write', 'store/app', 'task', '/a'] })
    const unowned = await p.readSidecar('plain')
    assert.equal(unowned.receipts.readsTotal, 2)
    assert.deepEqual(unowned.invocations.map((row) => row.id), ['own-call'])
    assert.equal(unowned.project, undefined, 'no owner is made up')
    assert.equal(tags.filter((tag) => tag === undefined).length, 0, 'no host read of a session is untagged')
  } finally {
    await fork.dispose().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
})

// ---------------------------------------------------------------- review fixes

test('session.state names the branch kind the host returned, without touching the saved binding', async () => {
  const cases = [
    ['own', S.branchOf('abc'), 'own', undefined],
    ['restore', S.branchOf('abc', 2), 'restore', 2],
    ['resume', `${S.branchOf('abc')}.resume.0123456789ab`, 'resume', undefined],
    ['other', 'feature/x', 'other', undefined],
  ]
  for (const [name, branch, kind, restore] of cases) {
    const state = S.initialState()
    state.sessions.abc = { sessionId: 'abc', kind: 'project', project: 'store/app', anchor: '/anchor', scratch: '/scratch', state: 'closed', branch }
    const f = sessions({ state })
    const before = structuredClone(state.sessions.abc)
    const view = await f.s.view('abc')
    assert.equal(view.binding.branch, branch, name)
    assert.equal(view.binding.branchKind, kind, name)
    assert.equal(view.binding.restore, restore, name)
    assert.deepEqual(f.state().sessions.abc, before, `${name}: the persisted binding is untouched`)
    assert.equal(f.state().sessions.abc.branchKind, undefined, name)
  }
})

test('sessions.list rows carry the branch kind too, from the row\'s branch and its own session id', async () => {
  const state = S.initialState()
  const row = (sessionId, branch, updatedAt) => ({ sessionId, kind: 'project', project: 'st/app', anchor: '/a', scratch: '/s', state: 'closed', branch, createdAt: 0, updatedAt })
  state.sessions.own = row('own', S.branchOf('own'), 1)
  state.sessions.restored = row('restored', S.branchOf('restored', 2), 2)
  state.sessions.resumed = row('resumed', `${S.branchOf('resumed')}.resume.0123456789ab`, 3)
  state.sessions.plain = row('plain', 'feature/x', 4)
  const ops = {}
  const ctx = {
    layerfs: { state: '/lfs-root', lfs: {}, emit() {}, outputs: '/lfs-root/trace/outputs' },
    layerfsSessions: { state: { read: () => state }, checkpoints: (id) => state.checkpoints[id] ?? [], ready: async () => {}, sessionsOf: async () => [], table: { rows: () => [] } },
    layerfsRemote: { operate: (_ctx, table) => Object.assign(ops, table) },
    plugin() {},
    // The one scoped injection `apply` needs to register its operations.
    inject: (deps, callback) => { if (deps.includes('layerfsSessions')) callback(ctx) },
    on() {},
    effect() {},
    get: (name) => (name === 'sessionPersistence' || name === 'layerfsRecords') ? { stat: async () => undefined, ownedSessionIds: () => [] } : undefined,
    logger: () => ({ warn() {}, info() {} }),
    workspaceRegistry: { archivedSessionIds: [] },
  }
  S.applySessionsIndex(ctx)
  const { sessions: listed } = await ops['sessions.list']({ project: 'st/app', localOnly: true })
  const byId = Object.fromEntries(listed.map((r) => [r.sessionId, r]))
  assert.deepEqual(Object.keys(byId).sort(), ['own', 'plain', 'restored', 'resumed'])
  assert.equal(byId.own.branchKind, 'own')
  assert.equal(byId.restored.branchKind, 'restore')
  assert.equal(byId.restored.restore, 2)
  assert.equal(byId.resumed.branchKind, 'resume')
  assert.equal(byId.plain.branchKind, 'other')
  assert.equal('restore' in byId.own, false)
  for (const id of Object.keys(byId)) assert.equal(state.sessions[id].branchKind, undefined, id)
})

test('sessions.list reads each session\'s log and sidecar once per call', async () => {
  const state = S.initialState()
  const row = (sessionId, updatedAt) => ({ sessionId, kind: 'project', project: 'st/app', anchor: '/a', scratch: '/s', state: 'closed', createdAt: 0, updatedAt })
  state.sessions.local1 = row('local1', 4)
  state.sessions.local2 = row('local2', 3)
  const stats = new Map(), sidecars = new Map()
  const persistence = {
    local: { stat: async (id) => { stats.set(id, (stats.get(id) ?? 0) + 1); return { header: { id, createdAt: 1 } } } },
    stat: async (id) => { stats.set(id, (stats.get(id) ?? 0) + 1); return { header: { id, createdAt: 1 } } },
    readSidecar: async (id) => { sidecars.set(id, (sidecars.get(id) ?? 0) + 1); return { title: `sidecar ${id}`, checkpoints: [{ commit: 'c', changed: 1 }] } },
    ownedSessionIds: () => ['local1', 'local2', 'pend1', 'owned1'],
    projectIdOf: () => 'pid-1',
    catalog: { assert: async () => ({ projectId: 'pid-1' }) },
  }
  const ops = {}
  const ctx = {
    layerfs: { state: '/lfs-root', lfs: { branch: { list: async () => ({ items: [] }) } }, emit() {}, outputs: '/lfs-root/trace/outputs' },
    layerfsSessions: sessions({ state }).s,
    layerfsRemote: { operate: (_ctx, table) => Object.assign(ops, table) },
    plugin() {}, inject: (deps, callback) => { if (deps.includes('layerfsSessions')) callback(ctx) }, on() {}, effect() {},
    get: (name) => (name === 'sessionPersistence' || name === 'layerfsRecords') ? persistence : undefined,
    logger: () => ({ warn() {}, info() {} }),
    workspaceRegistry: { archivedSessionIds: [] },
  }
  S.applySessionsIndex(ctx)
  const { sessions: listed } = await ops['sessions.list']({ project: 'st/app', projectId: 'pid-1', localOnly: false })
  assert.deepEqual(listed.map((r) => r.sessionId).sort(), ['local1', 'local2', 'owned1', 'pend1'])
  for (const id of ['local1', 'local2', 'pend1', 'owned1']) {
    assert.equal(stats.get(id), 1, `${id}: one log stat`)
    assert.equal(sidecars.get(id), 1, `${id}: one sidecar read`)
  }
  // The already-read sidecar feeds the title and the checkpoint/stored fields.
  const owned = listed.find((r) => r.sessionId === 'owned1')
  assert.equal(owned.title, 'sidecar owned1')
  assert.equal(owned.checkpoints, 1)
})

test('a cold sessions.list answers known rows at once, then the walk lands and its event brings the stored session', async () => {
  let branchLists = 0, manifestReads = 0, head = 'c1'
  // Keep the first walk's manifest read pending: a list must not wait for it.
  let release, holding = true
  const walkGate = new Promise((resolve) => { release = resolve })
  const manifest = {
    version: 3, kind: 'dsh-session', sessionId: 'stored1', projectId: 'pid-1', title: 'Stored one',
    count: 1, checkpoints: [], updatedAt: 10, bindingKind: 'project',
    header: { version: 4, id: 'stored1', createdAt: 10, isSeeded: false, delegationDepth: 0 },
  }
  const lfs = {
    branch: { list: async () => { branchLists++; return { items: [{ branch: 'dsh.session.stored1', commit: head }] } } },
    file: {
      read: async () => {
        manifestReads++
        if (holding) await walkGate
        const text = `${JSON.stringify(manifest)}\n`
        return { text, size: Buffer.byteLength(text), start_line: 1, line_truncated: false, next_line: null }
      },
    },
  }
  const persistence = {
    stat: async () => undefined,
    readSidecar: async () => undefined,
    ownedSessionIds: () => [],
    projectIdOf: () => undefined,
    catalog: { assert: async () => ({ projectId: 'pid-1' }) },
  }
  const state = S.initialState()
  const f = sessions({ state })
  const ops = {}
  const events = []
  const ctx = {
    layerfs: { state: '/lfs-root', lfs, emit: (type, data) => events.push({ type, data }), outputs: '/lfs-root/trace/outputs' },
    layerfsSessions: f.s,
    layerfsRemote: { operate: (_ctx, table) => Object.assign(ops, table) },
    plugin() {}, inject: (deps, callback) => { if (deps.includes('layerfsSessions')) callback(ctx) }, on() {}, effect() {},
    get: (name) => (name === 'sessionPersistence' || name === 'layerfsRecords') ? persistence : undefined,
    logger: () => ({ warn() {}, info() {} }),
    workspaceRegistry: { archivedSessionIds: [] },
  }
  S.applySessionsIndex(ctx)
  const list = () => ops['sessions.list']({ project: 'st/app', projectId: 'pid-1', localOnly: false })
  const announcements = () => events.filter((e) => e.type === 'layerfs-session' && e.data?.discovery === true)
  const until = async (ready) => { for (let i = 0; i < 200; i++) { if (ready()) return; await new Promise((r) => setTimeout(r, 0)) } throw new Error('timed out') }

  // The cold read answers what is known (nothing) now; the walk finishes behind it.
  const first = await list()
  assert.deepEqual(first.sessions, [])
  assert.equal(branchLists, 1, 'one Branch list inline: the change token')
  assert.equal(manifestReads, 1, 'the walk started behind the call')
  // A second read while the walk runs answers known rows and starts no second walk.
  const second = await list()
  assert.deepEqual(second.sessions, [])
  assert.equal(branchLists, 2, 'every read lists the Branches')
  assert.equal(manifestReads, 1, 'the running walk is not started twice')
  holding = false
  release()
  await until(() => announcements().length === 1)
  assert.deepEqual(announcements()[0].data, { project: 'st/app', discovery: true })
  const third = await list()
  assert.deepEqual(third.sessions.map((r) => r.sessionId), ['stored1'], 'the stored row shows on the event-driven read')
  assert.equal(branchLists, 3)
  assert.equal(manifestReads, 1, 'unchanged heads: no stored manifest is read again')
  // A stored session saved by another process moves its Branch head: the next
  // read answers the known row at once, and the walk behind it rereads it.
  head = 'c2'
  manifest.title = 'Stored one @ c2'
  f.s.store.forget('stored1')
  const moved = await list()
  assert.deepEqual(moved.sessions.map((r) => r.sessionId), ['stored1'], 'the known row is not dropped while the walk runs')
  await until(() => announcements().length === 2)
  assert.equal(branchLists, 4, 'a moved head re-walks the Store')
  assert.equal(manifestReads, 2)
})

// The metadata projection the UI's annotations read uses: title, checkpoints,
// the receipt counter and archive, never the lazy receipts array. The lazy
// getter throwing proves the op never materializes it; the paged receipts op is
// the only way to read rows, and it is bounded.
test('session.annotations answers sidecar metadata only; session.receipts pages the rows', async () => {
  const ops = {}
  const calls = []
  let reads = 0
  const sidecar = {
    version: 1, sessionId: 'live', project: 'st/app', title: 'A long session',
    checkpoints: [{ commit: 'c1' }, { commit: 'c2' }],
    receipts: { version: 1, reads: { 'workspace.status': { count: 83_250, lastAt: 1, lastOutcome: 'success' } }, readsTotal: 83_250, dropped: 0, cap: 5000, truncated: false },
    archive: { count: 1, updatedAt: 2 },
  }
  Object.defineProperty(sidecar, 'invocations', {
    enumerable: true, configurable: true,
    get: () => { reads++; throw new Error('session.annotations read the receipts array') },
  })
  const persistence = {
    readSidecar: async (id, options) => { calls.push({ read: 'sidecar', id, options }); return sidecar },
    readReceipts: async (id, options) => {
      calls.push({ read: 'receipts', id, options })
      return { invocations: [{ id: 'r1' }], total: 1, from: 0, truncated: false, dropped: 0, skipped: 0, bytes: 0 }
    },
  }
  const ctx = {
    layerfs: { state: '/lfs-root', lfs: {}, emit() {}, outputs: '/lfs-root/trace/outputs' },
    layerfsSessions: { ready: async () => {}, sessionsOf: async () => [], table: { rows: () => [] } },
    layerfsRemote: { operate: (_ctx, table) => Object.assign(ops, table) },
    plugin() {},
    inject: (deps, callback) => { if (deps.includes('layerfsSessions')) callback(ctx) },
    on() {},
    effect() {},
    get: (name) => (name === 'sessionPersistence' || name === 'layerfsRecords') ? persistence : undefined,
    logger: () => ({ warn() {}, info() {} }),
    workspaceRegistry: { archivedSessionIds: [] },
  }
  S.applySessionsIndex(ctx)
  const annotations = await ops['session.annotations']({ sessionId: 'live' })
  assert.equal(reads, 0, 'the metadata answer never touched the receipts array')
  assert.deepEqual(calls, [{ read: 'sidecar', id: 'live', options: { cached: true } }])
  assert.equal('invocations' in annotations, false, 'no receipts array in the answer')
  assert.equal(annotations.title, 'A long session')
  assert.deepEqual(annotations.checkpoints, [{ commit: 'c1' }, { commit: 'c2' }])
  assert.equal(annotations.receipts.readsTotal, 83_250)
  assert.deepEqual(annotations.archive, { count: 1, updatedAt: 2 })
  assert.ok(Buffer.byteLength(JSON.stringify(annotations)) < 2048, 'metadata-sized, not sidecar-sized')

  const page = await ops['session.receipts']({ sessionId: 'live', from: -1 })
  assert.deepEqual(page.invocations, [{ id: 'r1' }])
  assert.deepEqual(calls.at(-1), { read: 'receipts', id: 'live', options: { from: -1, limit: 1000 } })
  await ops['session.receipts']({ sessionId: 'live' })
  assert.deepEqual(calls.at(-1), { read: 'receipts', id: 'live', options: { limit: 1000 } })

  for (const bad of [{}, { sessionId: '' }, { sessionId: 'live', from: 1.5 }, { sessionId: 'live', from: '1' },
    { sessionId: 'live', limit: 0 }, { sessionId: 'live', limit: 1001 }, { sessionId: 'live', limit: 1.5 }]) {
    await assert.rejects(() => ops['session.receipts'](bad), (error) => error.code === 'InvalidInput')
  }
})
