// Forks of project sessions (dsh-layerfs tutorial issues 1, 2, 30, 31, 32, 33):
// DSH's own Chat fork ("Branch into a new conversation") is adopted into its
// source's project, a copy that cannot be matched never keeps its source's
// scratch folder, the row's Fork is titled the way DSH titles its forks, a fork
// carries its inherited checkpoints and calls, Restore on a fork that has not
// run moves where its files start, and the sidebar's Delete/unfold rules.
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

test('DSH\'s Chat fork of a project session is placed in its project at the turn it copied (issue 1)', async () => {
  const f = fixture()
  // "Branch into a new conversation" on turn 1: DSH copies events 0..5 (through turn 1's end)
  const agent = f.forkOf('c', 6)
  assert.equal(await f.s.forkParentOf(agent.session), 'p')
  assert.equal(await f.s.adoptFork(agent), true)
  assert.deepEqual(f.state().pending.c, { project: 'st/app', machine: 'docker', branch: 'dsh.p', commit: hex('a'), session: 'p', turn: 1 })
  assert.deepEqual(f.owners.c, { project: 'st/app' }, 'listed under its project at once (issue 31)')
  assert.deepEqual(f.s.placeOf(agent.session), { kind: 'project', project: 'st/app', anchor: join(f.dir, 'scratch') })
  // its Trajectory shows turn 1's checkpoint, marked as inherited; turn 2 was not copied
  assert.deepEqual(f.s.checkpoints('c').map((c) => [c.kind, c.turn, c.commit, c.inherited]), [['turn', 1, hex('a'), 'p']])
  assert.deepEqual(f.moved, [], 'a matched fork is moved to its own folder at its first bind, not here')
  assert.equal(f.s.forkSourceOf('c'), 'p')
})

test('a fork cut after turn 2 starts from turn 2; one cut before any checkpoint starts where its source started', async () => {
  const f = fixture()
  await f.s.adoptFork(f.forkOf('late', 9))
  assert.equal(f.state().pending.late.commit, hex('b'))
  assert.equal(f.state().pending.late.turn, 2)
  await f.s.adoptFork(f.forkOf('early', 3))
  assert.deepEqual(f.state().pending.early, { project: 'st/app', machine: 'docker', branch: 'dsh.p', commit: hex('0'), session: 'p', turn: 0 })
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

test('fail safe: an unmatched copy that starts in another session\'s scratch folder moves to a folder of its own', async () => {
  const f = fixture()
  const agent = f.forkOf('lost', 6)
  agent.session.snapshotEvents(0, 1)[0].time = 1 // the source's log can't be matched
  assert.equal(await f.s.adoptFork(agent), false)
  assert.equal(f.state().pending.lost, undefined)
  assert.deepEqual(f.moved, [join(f.dir, 'scratch', 'lost')])
  assert.notEqual(f.cwd.get('lost'), f.parentScratch)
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
  const renamed = []
  f.ctx.get = ((get) => (name) => name === 'sessionController' ? {
    fork: async ({ atSeq }) => { const agent = f.forkOf('row', atSeq + 1); await f.s.adoptFork(agent); return { sessionId: 'row' } },
    rename: async (request) => { renamed.push(request) },
  } : get(name))(f.ctx.get)
  f.s.validateExecutionIdentity = async () => {}
  const out = await f.s.branchAt('p', hex('b'), 2)
  assert.equal(out.sessionId, 'row')
  assert.deepEqual(renamed, [{ sessionId: 'row', title: 'renamed later (1)' }])
  assert.equal(f.state().pending.row.commit, hex('b'))
  assert.deepEqual(f.s.checkpoints('row').map((c) => c.turn), [1, 2])
})

test('Restore to here on a fork that has not run moves where its files start (issue 2)', async () => {
  const f = fixture()
  await f.s.adoptFork(f.forkOf('c', 9))
  assert.equal(f.state().pending.c.commit, hex('b'))
  await f.s.restore('c', hex('a'))
  assert.deepEqual(f.state().pending.c, { project: 'st/app', machine: 'docker', branch: 'dsh.p', commit: hex('a'), session: 'p', turn: 1 })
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

test('fail safe moves only out of a scratch folder dsh made for one session: a picked folder keeps its plain forks', async () => {
  const f = fixture()
  // the person picked a folder of their own as p's scratch; a plain session there is forked
  const picked = join(f.dir, 'work')
  mkdirSync(picked, { recursive: true })
  f.state().sessions.p.scratch = picked
  const agent = f.forkOf('plain', 6)
  agent.session.snapshotEvents(0, 1)[0].time = 1 // not a copy of p
  f.cwd.set('plain', picked)
  assert.equal(await f.s.adoptFork(agent), false)
  assert.deepEqual(f.moved, [], 'a fork in a folder the person picked stays where DSH put it')
  // the Scratch workspace's own folder is no session's either
  const scratchWs = f.forkOf('ws', 6)
  scratchWs.session.snapshotEvents(0, 1)[0].time = 1
  f.cwd.set('ws', join(f.dir, 'scratch'))
  assert.equal(await f.s.adoptFork(scratchWs), false)
  assert.deepEqual(f.moved, [])
})

test('a first message sent while a fork is being matched waits for the match (adoption runs in the session lane)', async () => {
  const f = fixture()
  const agent = f.forkOf('c', 6)
  let release
  const gate = new Promise((r) => { release = r })
  const match = f.s.forkParentOf.bind(f.s)
  f.s.forkParentOf = async (session) => { await gate; return match(session) }
  const bound = f.s.bindAgent(agent, 'create')
  // pre-step settles the session's lane before it resolves the place
  const place = f.s.settled('c').then(() => f.s.placeOf(agent.session).kind)
  release()
  assert.equal(await place, 'project')
  await bound
})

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

test('a placed draft that DSH reuses for a plain New Session leaves its project; a fork or a bound session keeps it', async () => {
  const f = fixture()
  const chosen = []
  f.s.choose = async (id, project) => { chosen.push([id, project]) }
  const kept = []
  f.s.keepProjectPreset = async (agent) => { kept.push(agent.id) }
  // a blank placed in st/app from the New Session row, never run
  const blank = liveSession('b', [{ type: 'agent-preset/selected', seq: 0, time: 1, data: { agentPreset: 'layerfs' } }], { cwd: join(f.dir, 'scratch') })
  f.live.set('b', blank)
  f.state().pending.b = { project: 'st/app' }
  await f.s.presetChanged({ id: 'b', session: blank })
  assert.deepEqual(chosen, [['b', null]], 'DSH put its default preset on it: it is a plain session now')
  // a Chat fork waiting for its first message keeps its placement
  const fork = f.forkOf('c', 6)
  await f.s.adoptFork(fork)
  await f.s.presetChanged(fork)
  // a bound project session keeps layerfs
  await f.s.presetChanged({ id: 'p', session: f.live.get('p') })
  assert.deepEqual(chosen, [['b', null]])
  assert.deepEqual(kept, ['c', 'p'])
})

test('deleting conversations removes their Sandboxes for commands (run-<id>), never a subagent\'s parent\'s, without force', async () => {
  const f = fixture()
  const removed = []
  f.ctx.layerfs.lfs = { sandbox: {
    list: async () => ({ items: [{ sandbox: 'run-p' }, { sandbox: 'run-other' }, { sandbox: 'docs' }] }),
    remove: async (name, options) => { removed.push([name, options ?? null]) },
  } }
  f.ctx.workspaceRegistry = { archiveSession: async () => {} }
  f.state().sessions.sub = { sessionId: 'sub', kind: 'shared', parent: 'p', project: 'st/app', anchor: '', scratch: '', state: 'bound', createdAt: 0, updatedAt: 0 }
  const recordsOf = f.ctx.get
  f.ctx.get = (name) => name === 'layerfsRecords' ? { ...recordsOf(name), deleteSessions: async () => {} } : recordsOf(name)
  await f.s.deleteConversation('sub')
  assert.deepEqual(removed, [], 'a subagent shares its parent\'s Sandbox')
  await f.s.deleteConversation('p')
  assert.deepEqual(removed, [['run-p', null]])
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
