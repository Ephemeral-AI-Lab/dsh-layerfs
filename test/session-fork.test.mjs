// Forks of bound sessions (dsh-layerfs tutorial issues 1, 2, 30, 31, 32, 33):
// DSH's own Chat fork ("Branch into a new conversation") starts bound to its
// source's projects, the row's Fork is titled the way DSH titles its forks and
// gets Branches of its own, a fork carries its inherited checkpoints and calls,
// Restore on a fork forks a new Branch, and the sidebar's Delete/unfold rules.
//   node --test test/session-fork.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { checkpointActions, shortBranch } from '../src/client/views/trajectory-model.ts'
import { deletable, ownsSession } from '../src/client/projects/session-visibility.ts'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-session-fork-'))
await build({
  absWorkingDir: root,
  stdin: {
    contents: "export * from './src/host/sessions/service.ts'\nexport { initialState } from './src/host/sessions/state.ts'\nexport { inheritedReceipts } from './src/host/sessions/trace.ts'\n",
    resolveDir: root,
    loader: 'ts',
  },
  outfile: join(out, 'fork.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  external: ['@deepseek-ai/*'],
  logLevel: 'warning',
})
const S = await import(pathToFileURL(join(out, 'fork.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))

const hex = (c) => c.repeat(66)

/** A live DSH session over an event array (`snapshotEvents(from, to)` as DSH slices it). */
function liveSession(id, events, header = {}, inheritedEventCount = 0) {
  return {
    id, header: { id, isSeeded: inheritedEventCount > 0, ...header }, inheritedEventCount,
    get seq() { return events.length },
    snapshotEvents: (from = 0, to = events.length) => events.slice(from, to),
  }
}

/** The parent's log: two finished turns, a working-directory move into its scratch folder. */
function parentLog(scratch) {
  const ev = (seq, type, data = {}) => ({ type, seq, time: 1000 + seq, data })
  return [
    ev(0, 'permission/preset', { preset: 'workspace-write' }),
    ev(1, 'agent-preset/selected', { agentPreset: 'layerfs' }),
    ev(2, 'turn/start', { turn: 1 }),
    ev(3, 'working-directory/change', { cwd: scratch }),
    ev(4, 'tool/call', { turn: 1, callId: 'call-1', name: 'bash' }),
    ev(5, 'turn/end', { turn: 1 }),
    ev(6, 'turn/start', { turn: 2 }),
    ev(7, 'tool/call', { turn: 2, callId: 'call-2', name: 'bash' }),
    ev(8, 'turn/end', { turn: 2 }),
    ev(9, 'session/title', { title: 't5 greet' }),
  ]
}

/** A LayerfsSessions over in-memory state, live sessions and a fake records service. */
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-fork-'))
  const state = S.initialState()
  const parentScratch = join(dir, 'scratch', 'session-p')
  state.sessions.p = { sessionId: 'p', kind: 'project', project: 'st/app', machine: 'docker', anchor: join(dir, 'scratch'), scratch: parentScratch, branch: 'dsh.p', base: hex('0'), state: 'bound', createdAt: 0, updatedAt: 0 }
  state.checkpoints.p = [
    { kind: 'base', turn: 0, seq: 0, endSeq: 0, commit: hex('0'), branch: 'dsh.p', changed: 0, message: 'start', at: 1 },
    { kind: 'turn', turn: 1, seq: 5, endSeq: 5, commit: hex('a'), branch: 'dsh.p', changed: 1, message: 't1', at: 2 },
    { kind: 'turn', turn: 2, seq: 8, endSeq: 8, commit: hex('b'), branch: 'dsh.p', changed: 1, message: 't2', at: 3 },
  ]
  const live = new Map()
  const cwd = new Map()
  const owners = {}
  const moved = []
  const events = []
  const records = {
    ownerOf: (id) => owners[id],
    migrateProject: async (session, project) => { owners[typeof session === 'string' ? session : session.id] = { project } },
    updateSidecar: async () => {},
    readSidecar: async () => undefined,
    projectIdOf: () => undefined,
  }
  const s = Object.create(S.LayerfsSessions.prototype)
  let value = state
  const ctx = {
    layerfs: { state: dir, lfs: {}, emit: (type, data) => events.push({ type, data }) },
    sessions: { get: (id) => live.get(id) },
    workingDirectory: { get: (session) => cwd.get(session.id), set: async (agent, d) => { cwd.set(agent.id, d); moved.push(d) } },
    logger: () => ({ warn() {}, info() {} }),
    get: (name) => name === 'layerfsRecords' ? records : undefined,
  }
  Object.defineProperty(s, 'ctx', { value: ctx })
  Object.defineProperty(s, 'state', { value: { read: () => value, update(fn) { const d = structuredClone(value); value = fn(d) ?? d; return value } } })
  Object.defineProperty(s, 'lanes', { value: new Map() })
  const parentEvents = parentLog(parentScratch)
  const parent = liveSession('p', parentEvents)
  live.set('p', parent)
  cwd.set('p', parentScratch)
  /** DSH's fork: the source's first `count` events, the cut marker, and the source's working directory. */
  const forkOf = (id, count, extra = []) => {
    const copy = [...structuredClone(parent.snapshotEvents(0, count)), { type: 'session/end-seed', seq: count, time: 9999, data: { inherited: true } }, ...extra]
    const child = liveSession(id, copy, { cwd: join(dir, 'scratch') }, count)
    live.set(id, child)
    cwd.set(id, parentScratch)
    // a fresh agent's working-directory move is an appended event (moveTo)
    return { id, session: Object.assign(child, { append: (type, data) => { copy.push({ type, seq: copy.length, time: 0, data }); if (type === 'working-directory/change') { cwd.set(id, data.cwd); moved.push(data.cwd) } } }) }
  }
  return { s, dir, parentEvents, state: () => value, owners, moved, events, live, cwd, forkOf, parentScratch, ctx }
}

test('DSH\'s Chat fork of a bound session starts bound to its source\'s projects at the turn it copied (issue 1)', async () => {
  const f = fixture()
  // "Branch into a new conversation" on turn 1: DSH copies events 0..5 (through turn 1's end)
  const agent = f.forkOf('c', 6)
  assert.equal(await f.s.forkParentOf(agent.session), 'p')
  assert.equal(await f.s.adoptFork(agent), true)
  const record = await f.s.projectsOf('c')
  assert.deepEqual(record.projects.map((p) => [p.project, p.branches, p.mentioned]), [['st/app', ['dsh.p'], false]], 'bound to the project, on the source\'s Branch until it forks its own')
  assert.equal(record.forkOf, 'p')
  // its Trajectory shows turn 1's checkpoint, marked as inherited; turn 2 was not copied
  assert.deepEqual(f.s.checkpoints('c').map((c) => [c.kind, c.turn, c.commit, c.inherited]), [['turn', 1, hex('a'), 'p']])
  assert.deepEqual(f.moved, [], 'nothing moves its working directory')
  assert.equal(f.s.forkSourceOf('c'), 'p')
  assert.equal(f.owners.c, undefined, 'no owner is made: a fork is an ordinary session')
})

test('a fork cut after turn 2 inherits turn 2\'s checkpoint; one cut before any turn inherits none', async () => {
  const f = fixture()
  await f.s.adoptFork(f.forkOf('late', 9))
  assert.deepEqual(f.s.checkpoints('late').map((c) => c.commit), [hex('a'), hex('b')])
  await f.s.adoptFork(f.forkOf('early', 3))
  assert.deepEqual(f.s.checkpoints('early'), [])
  assert.deepEqual((await f.s.projectsOf('early')).projects.map((p) => p.project), ['st/app'])
})

test('a copy whose events are not its source\'s, or that already ran a turn of its own, is not adopted', async () => {
  const f = fixture()
  const other = f.forkOf('x', 6)
  // same length, different history: not a copy of p
  other.session.snapshotEvents(5, 6)[0].time = 1
  assert.equal(await f.s.forkParentOf(other.session), undefined)
  const ran = f.forkOf('ran', 6, [{ type: 'turn/start', seq: 7, time: 5000, data: { turn: 2 } }])
  assert.equal(await f.s.forkParentOf(ran.session), undefined, 'an older copy that ran as a folder session stays one')
  assert.equal(await f.s.adoptFork(ran), false)
  // a session that is not a fork at all
  assert.equal(await f.s.adoptFork({ id: 'plain', session: { id: 'plain', header: { id: 'plain', isSeeded: false } } }), false)
})

test('the row\'s Fork titles the copy as DSH numbers its forks, from the current (renamed) title (issue 30)', async () => {
  assert.equal(S.increasedForkTitle('t5 greet'), 't5 greet (1)')
  assert.equal(S.increasedForkTitle('t5 greet (1)'), 't5 greet (2)')
  assert.equal(S.increasedForkTitle('问候（3）'), '问候（4）')
  const f = fixture()
  // the session was renamed after its first title
  const parentEvents = f.parentEvents
  assert.equal(await f.s.currentTitle('p'), 't5 greet')
  parentEvents.push({ type: 'session/title', seq: 10, time: 2000, data: { title: 'renamed later' } })
  const renamed = [], forked = []
  f.ctx.layerfs.lfs = { branch: { fork: async (project, branch, from, options) => { forked.push([project, branch, from, options?.at]); return { commit: hex('b') } } } }
  f.ctx.get = ((get) => (name) => name === 'sessionController' ? {
    fork: async ({ atSeq }) => { const agent = f.forkOf('row', atSeq + 1); await f.s.adoptFork(agent); return { sessionId: 'row' } },
    rename: async (request) => { renamed.push(request) },
  } : get(name))(f.ctx.get)
  const out = await f.s.branchAt('p', hex('b'), 2)
  assert.equal(out.sessionId, 'row')
  assert.deepEqual(renamed, [{ sessionId: 'row', title: 'renamed later (1)' }])
  assert.deepEqual(forked, [['st/app', 'dsh.p.r1', 'dsh.p', hex('b')]], 'its own Branch, forked at the checkpoint; the source\'s never moves')
  assert.deepEqual((await f.s.projectsOf('row')).projects[0].branches, ['dsh.p', 'dsh.p.r1'])
  assert.deepEqual(f.s.checkpoints('row').map((c) => c.turn), [1, 2])
})

test('Restore to here on a fork forks a new Branch at the inherited checkpoint (issue 2)', async () => {
  const f = fixture()
  const forked = []
  f.ctx.layerfs.lfs = { branch: { fork: async (project, branch, from, options) => { forked.push([branch, from, options?.at]); return { commit: options?.at } } } }
  await f.s.adoptFork(f.forkOf('c', 9))
  const out = await f.s.restore('c', hex('a'))
  assert.deepEqual(out.restored, [{ project: 'st/app', from: 'dsh.p', branch: 'dsh.p.r1', commit: hex('a') }])
  assert.deepEqual(forked, [['dsh.p.r1', 'dsh.p', hex('a')]])
  assert.equal(f.s.checkpoints('c').at(-1).kind, 'restore')
  assert.deepEqual((await f.s.projectsOf('c')).projects[0].branches, ['dsh.p', 'dsh.p.r1'], 'the restored Branch is the newest')
  await assert.rejects(f.s.restore('c', hex('f')), (e) => e.code === 'NotFound')
})

test('a fork\'s inherited turns carry its source\'s LayerFS calls (issue 31)', () => {
  const events = [{ type: 'tool/call', data: { callId: 'call-1' } }, { type: 'tool/call', data: { callId: 'own' } }]
  const source = [{ id: 'r1', toolCallId: 'call-1' }, { id: 'r2', toolCallId: 'call-2' }, { id: 'h', operation: 'branch.fork' }]
  assert.deepEqual(S.inheritedReceipts(events, source).map((r) => r.id), ['r1'])
  assert.deepEqual(S.inheritedReceipts(events, undefined), [])
})

test('the sameEvent match: kind, seq, time and data', () => {
  const e = { type: 'turn/end', seq: 5, time: 10, data: { turn: 1 } }
  assert.equal(S.sameEvent(e, { ...e, data: { turn: 1 } }), true)
  assert.equal(S.sameEvent(e, { ...e, time: 11 }), false)
  assert.equal(S.sameEvent(e, undefined), false)
})

test('Trajectory checkpoint actions: Fork needs a finished turn, Restore any saved checkpoint', () => {
  assert.deepEqual(checkpointActions({ kind: 'turn', commit: hex('a'), ended: true }, 1), { fork: true, restore: true })
  assert.deepEqual(checkpointActions({ kind: 'turn', commit: hex('a') }, 1), { fork: false, restore: true }, 'a turn still running')
  assert.deepEqual(checkpointActions({ kind: 'base', commit: hex('0'), ended: true }, 0), { fork: false, restore: true })
  assert.deepEqual(checkpointActions({ kind: 'turn', commit: null, ended: true }, 1), { fork: false, restore: false })
  assert.deepEqual(checkpointActions({ kind: 'turn', commit: hex('a'), ended: true, error: { code: 'Unknown', message: '' } }, 1), { fork: false, restore: false })
})

test('sidebar: Delete is offered for an idle bound session, not while it runs (issue 33); a session opens its project (issue 32)', () => {
  const bound = { local: true, state: 'bound', executionState: 'active' }
  assert.equal(deletable(bound, { running: false }), true)
  assert.equal(deletable(bound, { running: true }), false)
  assert.equal(deletable({ local: true, state: 'stored' }), false)
  assert.equal(deletable({ local: false, state: 'closed' }), false)
  assert.equal(ownsSession({ key: 'st/app', projectId: 'u1' }, { state: 'project', project: 'st/app', projectId: 'u1' }), true)
  assert.equal(ownsSession({ key: 'st/app', projectId: 'u1' }, { state: 'project', project: 'st/app', projectId: 'u2' }), false)
  assert.equal(ownsSession({ key: 'st/app' }, { state: 'project', project: 'st/app' }), true)
  assert.equal(ownsSession({ key: 'st/app' }, { state: 'unknown', project: 'st/app' }), false)
})

test('Restore\'s words name a session Branch by its short id', () => {
  const t = (key, p = {}) => key === 'trajSessionBranch' ? `Session ${p.id}` : key === 'trajSessionRestore' ? `${p.label} · restore ${p.n}` : key
  assert.equal(shortBranch('dsh.e48821909a1d46fe94a1c994ddca644a.r2', t), 'Session e488219 · restore 2')
  assert.equal(shortBranch('dsh.e48821909a1d46fe94a1c994ddca644a', t), 'Session e488219')
  assert.equal(shortBranch('main', t), 'main')
})

// ---- review fixes (2026-12-11, rev-host) ----

test('Restore to here is refused while the conversation runs a turn; Fork from an ended turn is not', async () => {
  const f = fixture()
  f.s.validateExecutionIdentity = async () => {}
  f.parentEvents.push({ type: 'turn/start', seq: 10, time: 3000, data: { turn: 3 } })
  await assert.rejects(f.s.restore('p', hex('a')), (e) => e.code === 'Busy')
  assert.equal(f.state().sessions.p.branch, 'dsh.p', 'the Branch did not move')
  assert.equal(f.s.turnRunning('p'), true)
  f.parentEvents.push({ type: 'turn/end', seq: 11, time: 3001, data: { turn: 3 } })
  assert.equal(f.s.turnRunning('p'), false)
})

test('removing a project closes its conversations\' Sandboxes for commands (they keep its Store daemon running), not other projects\'', async () => {
  const f = fixture()
  const removed = []
  f.ctx.layerfs.lfs = {
    sandbox: {
      // `sandbox list --project` names every Sandbox running a daemon of the project's Store
      list: async () => ({ items: [{ sandbox: 'run-p', stores: ['st'], workspaces: [] }, { sandbox: 'run-q', stores: ['st'], workspaces: [] }, { sandbox: 'run-mixed', stores: ['st'], workspaces: [] }, { sandbox: 'team', stores: ['st'], workspaces: [] }] }),
      remove: async (name, options) => { removed.push([name, options?.force === true]) },
    },
    workspace: { list: async () => ({ items: [{ workspace: 'run-mixed:w', project: 'st/other' }] }) },
  }
  f.s.close = async () => {}
  // q: a conversation of another project in the same Store; mixed: this project's conversation with another project's Workspace
  f.state().sessions.q = { sessionId: 'q', kind: 'project', project: 'st/other', anchor: '', scratch: '', state: 'closed', createdAt: 0, updatedAt: 0 }
  f.state().sessions.mixed = { sessionId: 'mixed', kind: 'project', project: 'st/app', anchor: '', scratch: '', state: 'closed', createdAt: 0, updatedAt: 0 }
  const recordsOf = f.ctx.get
  f.ctx.get = (name) => name === 'layerfsRecords' ? { ...recordsOf(name), ownedSessionIds: () => [] } : recordsOf(name)
  await f.s.closeProject('st/app')
  assert.deepEqual(removed, [['run-p', true]])
})
