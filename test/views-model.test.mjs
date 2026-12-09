import assert from 'node:assert/strict'
import test from 'node:test'
import { isSessionWorkspace, recentBranchModel, recentBranches, wallAt, LIVE_BRANCH_WINDOW_MS, agentTree, buildSandboxMap, liveFromMachines, countEnded, execWords, indexEvents, isQuietCall, lastEnded, mergeCalls, startedBy, windowAt, innerCommand, mountedAt, phaseOf, stepClock, stepIndex, stepTarget, sanitizeCommand, rootOf, targetsOf, FLASH_S, IDLE_MARK_MS, RESULT_S, STEP_LAND_S, STEP_S, TAIL_S, requestS, workspacesAt } from '../src/client/views/model.ts'

const byId = {
  root: { running: false },
  kid: { origin: 'subagent', parentId: 'root', running: true },
  grandkid: { origin: 'subagent', parentId: 'kid' },
  fork: { parentId: 'root' },
  orphan: { origin: 'subagent', parentId: 'gone' },
}

test('rootOf walks subagent parents and stops at forks and orphans', () => {
  assert.equal(rootOf('grandkid', byId), 'root')
  assert.equal(rootOf('kid', byId), 'root')
  assert.equal(rootOf('fork', byId), 'fork')
  assert.equal(rootOf('orphan', byId), 'orphan')
  assert.equal(rootOf('unknown', byId), 'unknown')
  assert.ok(['a', 'b'].includes(rootOf('a', { a: { origin: 'subagent', parentId: 'b' }, b: { origin: 'subagent', parentId: 'a' } })), 'a cycle ends')
})

test('agentTree lists the root, then each subagent after its parent', () => {
  assert.deepEqual(agentTree('root', byId), [
    { id: 'root', depth: 0, running: false },
    { id: 'kid', depth: 1, running: true, parent: 'root' },
    { id: 'grandkid', depth: 2, running: false, parent: 'kid' },
  ])
})

test('targetsOf reads branches, workspaces and sandboxes from CLI words', () => {
  assert.deepEqual(targetsOf(['file', 'write', 'st/p', 'main', 'a.txt', '<3 bytes>']), { branch: 'main' })
  assert.deepEqual(targetsOf(['branch', 'fork', 'st/p', 'feature', 'main']), { branch: 'feature' })
  assert.deepEqual(targetsOf(['branch', 'list', 'st/p']), {})
  assert.deepEqual(targetsOf(['sandbox', 'create', 'st/p', 'sbx', 'docker']), { sandbox: 'sbx', machine: 'docker' })
  assert.deepEqual(targetsOf(['sandbox', 'close', 'sbx']), { sandbox: 'sbx' })
  assert.deepEqual(targetsOf(['workspace', 'mount', 'sbx', 'main', '--name', 'ws']), { sandbox: 'sbx', branch: 'main', ws: 'sbx:ws' })
  assert.deepEqual(targetsOf(['workspace', 'exec', 'sbx:ws', '<12 bytes>']), { ws: 'sbx:ws', sandbox: 'sbx' })
  // records layout 4: Sandboxes belong to no project
  assert.deepEqual(targetsOf(['sandbox', 'create', 'sbx', '--workspaces', '16', '--machine', 'docker']), { sandbox: 'sbx', machine: 'docker' })
  assert.deepEqual(targetsOf(['sandbox', 'remove', 'sbx']), { sandbox: 'sbx' })
  assert.deepEqual(targetsOf(['workspace', 'mount', 'st/p', 'main', '--sandbox', 'sbx', '--name', 'ws']), { sandbox: 'sbx', branch: 'main', ws: 'sbx:ws' })
  assert.deepEqual(targetsOf(['workspace', 'mount', 'st/p', 'review', '--host', '--path', '/tmp/x']), { sandbox: 'host', branch: 'review' })
  assert.deepEqual(targetsOf(['workspace', 'commit', 'sbx:ws', '--message', '<9 bytes>']), { ws: 'sbx:ws', sandbox: 'sbx' })
})

const call = (agent, at, argv, ms = 10, extra = {}) => ({ agent, line: { v: 1, at, ms, client: 'cli', argv, outcome: 'ok', ...extra } })
const W = (b) => ['file', 'write', 'st/p', b, '/a', '<1 bytes>']
const R = (b) => ['file', 'read', 'st/p', b, '/a']

test('stepClock: one uniform step per call, whatever its real length and the gaps between', () => {
  const { calls, steps } = stepClock([call('A', 0, W('a'), 5), call('A', 100, W('a'), 600_000), call('A', 600_200, W('a'), 5), call('A', 3_600_000, W('a'), 5)])
  assert.deepEqual(calls.map((c) => c.step), [0, 1, 2, 3])
  assert.deepEqual(calls.map((c) => c.start), [0, STEP_S, 2 * STEP_S, 3 * STEP_S], 'each step is STEP_S long')
  assert.deepEqual(calls.map((c) => c.resultStep), [1, 2, 3, 4], 'one agent\'s calls end before its next one starts')
  assert.equal(calls[3].end, 4 * STEP_S, 'the last call holds until the end')
  assert.deepEqual(steps.map((s) => s.at), [0, 100, 600_200, 3_600_000], 'steps keep their real start')
  assert.deepEqual(steps.map((s) => s.gapMs), [0, 100, 600_100, 2_999_800])
  assert.deepEqual(steps.map((s) => s.idleMs), [0, 95, 100, 2_999_795])
  assert.deepEqual(stepClock([]), { calls: [], steps: [] })
})

test('stepClock: calls from different agents that overlapped share a step (a wave); one agent never shares one', () => {
  const { calls } = stepClock([
    call('A', 0, W('a'), 100),
    call('B', 50, W('b'), 100),    // overlaps A: same step
    call('C', 120, W('c'), 100),   // overlaps B: same wave
    call('A', 130, W('a'), 10),    // A is in the wave already: next step
    call('B', 400, W('b'), 10),    // overlapped nothing: its own step
  ])
  assert.deepEqual(calls.map((c) => c.step), [0, 0, 0, 1, 2])
  assert.deepEqual(calls.map((c) => c.start), [0, 0, 0, STEP_S, 2 * STEP_S])
})

test('stepClock: a long call stays open across steps and its result comes home in its true order', () => {
  const { calls } = stepClock([
    call('A', 0, ['workspace', 'exec', 'sb:w', '<9 bytes>'], 10_000),   // a 10 s build
    call('B', 1000, W('b'), 100),
    call('B', 2000, W('b'), 100),
    call('B', 11_000, W('b'), 100),  // the first call started after the build ended
    call('B', 12_000, W('b'), 100),
  ])
  const [build, b1, b2, b3] = calls
  assert.deepEqual([build.step, b1.step, b2.step, b3.step], [0, 0, 1, 2], 'B\'s first call overlapped the build: same wave')
  assert.equal(build.resultStep, 2, 'its result comes home at the step of the first call that started after it ended')
  assert.equal(build.end, 2 * STEP_S)
  assert.equal(b1.resultStep, 1)
  assert.ok(build.resultStep > b1.resultStep && build.resultStep <= b3.step, 'results keep their real order')
  const tail = stepClock([call('A', 0, W('a'), 60_000), call('B', 10, W('b'), 5), call('B', 20, W('b'), 5)]).calls
  assert.equal(tail[0].resultStep, 2, 'nothing started after it ended: it comes home at the end')
})

test('stepClock: a run of one agent\'s reads folds into one step, broken by a write, a new turn or an idle gap', () => {
  const flat = [
    call('A', 0, R('a')), call('A', 100, R('a')), call('A', 200, ['branch', 'commits', 'st/p', 'a']),
    call('B', 150, W('b'), 10),
    call('A', 300, W('a')),
    call('A', 400, R('a')), call('A', 400 + IDLE_MARK_MS + 500, R('a')),
    call('A', 400 + IDLE_MARK_MS + 600, R('a'), 10, { dsh: { turn: 2 } }),
  ]
  const { calls, steps } = stepClock(flat)
  assert.deepEqual(calls.slice(0, 3).map((c) => c.step), [0, 0, 0])
  assert.deepEqual(calls[0].folded, { first: 0, n: 3 })
  assert.equal(calls[0].resultStep, calls[2].resultStep, 'the run comes home once')
  assert.equal(calls[3].step, 1, 'B\'s write after the first read is the next step')
  assert.equal(calls[4].step, 2, 'a write ends the run')
  assert.equal(calls[4].folded, undefined)
  assert.notEqual(calls[5].step, calls[6].step, 'an idle gap ends the run')
  assert.notEqual(calls[6].step, calls[7].step, 'a new turn ends the run')
  assert.equal(steps.length, 6)
})

test('stepClock marks idle gaps, main agents\' turn starts and checkpoints', () => {
  const t0 = 1_000_000
  const commit = ['workspace', 'commit', 'dsh-abc:main', '--message', '<9 bytes>']
  const { steps } = stepClock([
    call('root', t0, W('a'), 10, { dsh: { turn: 1 } }),
    call('root', t0 + 1000, commit, 10, { dsh: { turn: 1 } }),
    call('kid', t0 + 2000, W('b'), 10, { dsh: { turn: 1 } }),
    call('root', t0 + 3000 + 3 * 60_000, W('a'), 10, { dsh: { turn: 2 } }),
    call('root', t0 + 4000 + 3 * 60_000, commit, 10, { dsh: { turn: 2 }, outcome: 'Refused' }),
  ], new Set(['root']))
  assert.deepEqual(steps.map((s) => s.turn), [1, undefined, undefined, 2, undefined], 'only the main agent\'s turns are marked')
  assert.deepEqual(steps.map((s) => !!s.checkpoint), [false, true, false, false, false], 'a refused save is no checkpoint')
  assert.deepEqual(steps.map((s) => s.idleMs > IDLE_MARK_MS), [false, false, false, true, false])
  assert.equal(steps[3].idleMs, 3 * 60_000 + 1000 - 10)
})

test('calls dated to the same second (the call log\'s resolution) keep log order and do not look like they overlapped', () => {
  const line = (at, argv, ms, turn) => ({ v: 1, at, ms, client: 'cli', argv, outcome: 'ok', dsh: { turn } })
  // The page keeps each agent's lines newest first; within one second that is the reverse of the order they finished.
  const root = [
    line(56_000, ['workspace', 'commit', 'dsh-abc:main', '--message', '<9 bytes>'], 5, 3),
    line(55_000, ['workspace', 'commit', 'dsh-abc:main', '--message', '<9 bytes>'], 5, 2),
    line(55_000, ['file', 'read', 's/p', 'b', '/x'], 3, 2),
    line(55_000, ['file', 'read', 's/p', 'b', '/y'], 3, 2),
    line(55_000, ['workspace', 'exec', 'sb:w', '<9 bytes>'], 12, 2),
  ]
  const model = buildSandboxMap([{ id: 'root', depth: 0, running: false }], null, { root })
  assert.deepEqual(model.events.map((e) => `${e.step}:${e.method}`), ['0:workspace.exec', '1:file.read', '1:file.read', '2:workspace.commit', '3:workspace.commit'])
  assert.deepEqual(model.events.map((e) => e.resultStep - e.step), [1, 1, 1, 1, 1], 'each comes home at the next step')
  assert.deepEqual(model.steps.map((s) => s.turn), [2, undefined, undefined, 3])
  assert.deepEqual(model.steps.map((s) => !!s.checkpoint), [false, false, true, true])
})

test('stepIndex and stepTarget: the step under the playhead, and where ← and → go', () => {
  assert.equal(stepIndex(0, 4), 0)
  assert.equal(stepIndex(STEP_S * 2.5, 4), 2)
  assert.equal(stepIndex(STEP_S * 4, 4), 4, 'past the last step: the end')
  assert.equal(stepTarget(0, 4, 1), STEP_LAND_S, 'the first step lands before moving on')
  assert.equal(stepTarget(STEP_LAND_S, 4, 1), STEP_S + STEP_LAND_S)
  assert.equal(stepTarget(3 * STEP_S + STEP_LAND_S, 4, 1), 4 * STEP_S + TAIL_S, 'after the last step: the end, at rest')
  assert.equal(stepTarget(4 * STEP_S + TAIL_S, 4, -1), 3 * STEP_S + STEP_LAND_S, 'back from the end: the last step')
  assert.equal(stepTarget(2 * STEP_S + 0.1, 4, -1), STEP_S + STEP_LAND_S)
  assert.equal(stepTarget(0.1, 4, -1), STEP_LAND_S, 'the first step is as far back as it goes')
})

test('buildSandboxMap places calls on nodes and the replay clock', () => {
  const agents = agentTree('root', byId)
  const line = (at, argv, outcome = 'ok', ms = 10) => ({ v: 1, at, ms, client: 'cli', argv, outcome })
  const model = buildSandboxMap(agents, { project: 'st/p', branch: 'main', sandbox: 'sbx', ws: 'sbx:dsh', machine: 'macos-host' }, {
    root: [line(1000, ['workspace', 'exec', 'sbx:dsh', '<5 bytes>'], 'ok', 2000), line(2000, ['workspace', 'status', 'sbx:dsh'])],
    kid: [
      line(1500, ['workspace', 'mount', 'sbx2', 'feature', '--name', 'w2']),
      line(90_000, ['workspace', 'exec', 'sbx2:w2', '<3 bytes>'], 'Refused'),
    ],
  })
  assert.deepEqual(model.branches, ['main', 'feature'])
  assert.deepEqual(model.sandboxes.map((s) => [s.name, s.machine, s.workspaces.map((w) => `${w.id}@${w.branch}`)]), [
    ['sbx', 'macos-host', ['sbx:dsh@main']],
    ['sbx2', undefined, ['sbx2:w2@feature']],
  ])
  assert.equal(model.events.length, 3, 'status polls are left out')
  const [exec, mount, late] = model.events
  assert.equal(exec.branch, 'main', 'a workspace call inherits its workspace branch')
  assert.equal(exec.end, STEP_S, 'the exec\'s result comes home at the next step')
  assert.equal(mount.start, exec.start, 'the kid\'s mount overlapped the exec: same step')
  assert.equal(mount.end - mount.start, STEP_S)
  assert.equal(late.branch, 'feature')
  assert.equal(late.outcome, 'Refused')
  assert.equal(late.start, STEP_S, 'the long idle gap takes no replay time')
  assert.equal(model.steps.length, 2)
  assert.equal(model.steps[1].idleMs, 87_000, 'the step keeps the real gap for the strip')
  assert.equal(model.duration, 2 * STEP_S + TAIL_S)
  assert.ok(model.duration > late.end)
})

test('binding events place Workspaces under their place (this computer, a Sandbox) without changing the calls', () => {
  const agents = agentTree('root', byId)
  const line = (at, argv, outcome = 'ok', ms = 10, dsh) => ({ v: 1, at, ms, client: 'cli', argv, outcome, ...(dsh ? { dsh } : {}) })
  const calls = {
    root: [line(1000, ['workspace', 'exec', 'host:feature', '<5 bytes>'], 'ok', 100)],
    kid: [line(1500, ['workspace', 'exec', 'box:w2', '<3 bytes>']), line(4000, ['workspace', 'exec', '<redacted>', '<3 bytes>'], 'ok', 10, { target: { workspace: 'box:w2', branch: 'feature2' } })],
  }
  const ev = (id, at, kind, handle, place, extra = {}) => ({ v: 1, id, at, sessionId: 'root', kind, by: { origin: 'tool' }, workspace: { handle, name: handle.split(':')[1] }, place, ...extra })
  const hostPlace = { kind: 'host', machine: 'macos-host', sandbox: 'host' }, boxPlace = { kind: 'sandbox', machine: 'lima1', sandbox: 'box' }
  const bindings = [
    ev('r:1', 900, 'mount', 'host:feature', hostPlace, { branch: 'feature', workspace: { handle: 'host:feature', id: 'ws-1', name: 'feature' } }),
    ev('r:2', 1400, 'mount', 'box:w2', boxPlace, { branch: 'feature2', sessionId: 'kid' }),
    ev('r:3', 3000, 'unmount', 'host:feature', hostPlace),
  ]
  const plain = buildSandboxMap(agents, null, calls)
  const placed = buildSandboxMap(agents, null, calls, undefined, bindings)
  // Without events the map is as before; with them, calls keep their order, timing and travel.
  assert.equal(plain.mounts, undefined)
  assert.deepEqual(placed.events.slice(0, 2).map((e) => [e.agent, e.start, e.end, e.ws, e.sandbox]), plain.events.slice(0, 2).map((e) => [e.agent, e.start, e.end, e.ws, e.sandbox]))
  const box = (name) => placed.sandboxes.find((s) => s.name === name)
  assert.equal(box('host').place, 'host'); assert.equal(box('host').machine, 'macos-host')
  assert.equal(box('box').place, 'sandbox'); assert.equal(box('box').machine, 'lima1', 'the machine comes from the mount event')
  assert.deepEqual(box('host').workspaces.map((w) => [w.id, w.wsId, w.place?.kind]), [['host:feature', 'ws-1', 'host']])
  // A call whose words lost the handle attaches by its receipt target.
  assert.equal(placed.events[2].ws, 'box:w2'); assert.equal(placed.events[2].branch, 'feature2')
  const untargeted = buildSandboxMap(agents, null, { ...calls, kid: calls.kid.map(({ dsh, ...rest }) => rest) })
  assert.equal(untargeted.events[2].ws, undefined, 'without a target the words decide, as before')
  // Replay: between mount and unmount the Workspace is on its place; after, it is still drawn, not mounted (dashed).
  assert.deepEqual(workspacesAt(placed, 2000).map((w) => [w.id, w.place.kind, w.mounted]), [['host:feature', 'host', true], ['box:w2', 'sandbox', true]])
  assert.deepEqual(workspacesAt(placed, 3500).map((w) => [w.id, w.mounted]), [['host:feature', false], ['box:w2', true]])
  assert.deepEqual(workspacesAt(placed, 500), [], 'nothing before its mount')
  assert.deepEqual(workspacesAt(plain, 2000), [], 'no events: the call words decide')
})

test('replay pacing: every call gets one step, a long call holds the replay until a later call, folded reads list each read', () => {
  const agents = agentTree('root', byId)
  const line = (at, argv, ms = 5) => ({ v: 1, at, ms, client: 'cli', argv, outcome: 'ok' })
  const model = buildSandboxMap(agents, null, {
    root: [
      line(0, ['branch', 'fork', 'st/p', 'b1']),
      line(10, ['sandbox', 'create', 'st/p', 'sbx', 'macos-host']),
      line(20, ['workspace', 'mount', 'sbx', 'b1', '--name', 'w']),
      line(30, ['workspace', 'exec', 'sbx:w', '<9 bytes>'], 600_000),
      line(600_100, ['project', 'get', 'st/p']),
    ],
    kid: [line(15, ['file', 'read', 'st/p', 'b1', '/a']), line(16, ['file', 'read', 'st/p', 'b1', '/b']), line(700_000, ['file', 'write', 'st/p', 'b1', '/c'])],
  })
  assert.equal(model.events.length, 7, 'project.get is a quiet read')
  const [fork, create, read1, read2, mount, exec, write] = model.events
  assert.deepEqual([fork, create, read1, read2, mount, exec, write].map((e) => e.step), [0, 1, 2, 2, 3, 4, 5])
  assert.deepEqual(model.events.map((e) => e.start), model.events.map((e) => e.step * STEP_S), 'uniform steps')
  assert.equal(create.start, fork.end, 'the next call starts as the one before comes home')
  assert.deepEqual(read1.folded, { id: read1.id, n: 2 }, 'the kid\'s two reads fold into one step')
  assert.deepEqual(read2.folded, read1.folded, 'each read keeps its own event')
  assert.equal(exec.resultStep, 5, 'the ten-minute exec holds until the write that started after it ended')
  assert.equal(model.duration, 6 * STEP_S + TAIL_S)
})

test('phaseOf: a request travels out once, holds, its result comes back once and fades', () => {
  const e = { start: 10, end: 14 }
  const req = requestS(e)
  assert.equal(phaseOf(e, 9), null)
  assert.deepEqual(phaseOf(e, 10), { kind: 'request', u: 0 })
  const mid = phaseOf(e, 10 + req / 2)
  assert.equal(mid.kind, 'request'); assert.ok(Math.abs(mid.u - 0.5) < 1e-9)
  assert.equal(phaseOf(e, 10 + req + 1).kind, 'held', 'no looping while the call runs')
  const back = phaseOf(e, 14 + RESULT_S / 2)
  assert.equal(back.kind, 'result'); assert.ok(Math.abs(back.u - 0.5) < 1e-9)
  const fade = phaseOf(e, 14 + RESULT_S + FLASH_S / 2)
  assert.equal(fade.kind, 'flash'); assert.ok(Math.abs(fade.f - 0.5) < 1e-9)
  assert.equal(phaseOf(e, 14 + TAIL_S), null)
  // Reduced motion: no travel, a steady result colour for the tail.
  assert.equal(phaseOf(e, 10, true).kind, 'held')
  assert.deepEqual(phaseOf(e, 15, true), { kind: 'flash', u: 0, f: 1 })
})

test('a refused call adds no node; it still names the nodes that exist', () => {
  const agents = agentTree('root', byId)
  const line = (at, argv, outcome = 'ok') => ({ v: 1, at, ms: 5, client: 'cli', argv, outcome })
  const model = buildSandboxMap(agents, { project: 'st/p', branch: 'main', sandbox: 'sbx', ws: 'sbx:dsh' }, {
    root: [
      line(0, ['sandbox', 'create', 'st/p', 'box2', 'macos-host'], 'Failed'),
      line(10, ['branch', 'fork', 'st/p', 'feat', 'main']),
      line(20, ['workspace', 'mount', 'sbx', 'feat', '--name', 'w'], 'Failed'),
      line(30, ['workspace', 'exec', 'sbx:dsh', '<3 bytes>'], 'Failed'),
    ],
  })
  assert.deepEqual(model.sandboxes.map((s) => [s.name, s.workspaces.map((w) => w.id)]), [['sbx', ['sbx:dsh']]], 'no box2, no sbx:w')
  assert.deepEqual(model.branches, ['main', 'feat'])
  const [create, , mount, exec] = model.events
  assert.equal(create.sandbox, undefined, 'the refused create names no sandbox that exists')
  assert.equal(mount.ws, undefined)
  assert.equal(mount.sandbox, 'sbx', 'the refused mount still names the sandbox it was refused in')
  assert.equal(mount.branch, 'feat')
  assert.equal(exec.ws, 'sbx:dsh', 'a refused call on an existing workspace stays on it')
  assert.equal(exec.branch, 'main')
})

test('a project map: open Sandboxes seed the map, closed ones retire, a re-created one reopens', () => {
  const line = (at, argv, outcome = 'ok') => ({ v: 1, at, ms: 5, client: 'cli', argv, outcome })
  const agents = [{ id: 'host', depth: 0, running: false }]
  const live = { at: 3500, sandboxes: [{ name: 'box', machine: 'm1', workspaces: [{ id: 'box:main', branch: 'main' }] }] }
  const model = buildSandboxMap(agents, null, { host: [
    line(1000, ['sandbox', 'create', 's/p', 'old', 'm2']),
    line(2000, ['sandbox', 'close', 'old']),
    line(3000, ['sandbox', 'create', 's/p', 'old', 'm2']),
    line(4000, ['sandbox', 'create', 's/p', 'gone', 'm2']),
  ] }, live)
  const byName = Object.fromEntries(model.sandboxes.map((b) => [b.name, b]))
  assert.deepEqual(byName.box, { name: 'box', machine: 'm1', workspaces: [{ id: 'box:main', name: 'main', branch: 'main' }], closed: false })
  assert.equal(byName.old.closed, true, 'not open now: closed, although re-created in the calls')
  assert.equal(byName.gone.closed, false, 'a call newer than the list: still open')
  assert.equal(buildSandboxMap(agents, null, { host: [line(4000, ['sandbox', 'create', 's/p', 'gone', 'm2'])] }, { ...live, at: 5000 }).sandboxes.find((b) => b.name === 'gone').closed, true)
  const reopened = buildSandboxMap(agents, null, { host: [line(1000, ['sandbox', 'close', 'x']), line(2000, ['sandbox', 'create', 's/p', 'x', 'm'])] })
  assert.equal(reopened.sandboxes[0].closed, false, 'a create after a close reopens')
})

test('a conversation map: the machines list marks a deleted Sandbox closed, adds no other, and never closes host', () => {
  const line = (at, argv, outcome = 'ok') => ({ v: 1, at, ms: 5, client: 'cli', argv, outcome })
  const agents = [{ id: 'root', depth: 0, running: false }]
  const view = { available: true, sandboxes: [{ name: 'box', machine: 'm1' }, { name: 'other', machine: 'm1' }, { name: 'dead', state: 'gone' }] }
  const live = liveFromMachines(view, 5000)
  assert.deepEqual(live.sandboxes.map((b) => b.name), ['box', 'other', 'host'])
  const model = buildSandboxMap(agents, { sandbox: 'dsh-6e9b', ws: 'dsh-6e9b:main', branch: 'dsh.x' }, { root: [
    line(1000, ['workspace', 'mount', 's/p', 'dsh.x', '--sandbox', 'dsh-6e9b']),
    line(2000, ['workspace', 'exec', 'box:w', '--', 'ls']),
    line(3000, ['workspace', 'exec', 'host:t', '--', 'ls']),
    line(3500, ['workspace', 'exec', 'dead:z', '--', 'ls']),
  ] }, live)
  const byName = Object.fromEntries(model.sandboxes.map((b) => [b.name, b.closed]))
  assert.deepEqual(byName, { 'dsh-6e9b': true, box: false, host: false, dead: true }, 'no "other": the list seeds nothing')
  assert.equal(liveFromMachines({ available: false }, 1), undefined)
  assert.equal(liveFromMachines({ available: true, sandboxes: [], readErrors: { sandboxes: {} } }, 1), undefined, 'a failed read closes nothing')
})

test('mountedAt: a workspace shows from its mount until an unmount after it ends', () => {
  const line = (at, argv, outcome = 'ok') => ({ v: 1, at, ms: 5, client: 'cli', argv, outcome })
  const agents = [{ id: 'a', depth: 0, running: false }]
  const model = buildSandboxMap(agents, null, { a: [
    line(1000, ['workspace', 'mount', 'box', 'main', '--name', 'w']),
    line(1100, ['workspace', 'unmount', 'box:w']),
    line(1200, ['workspace', 'unmount', 'box:w'], 'Busy'),
    line(1300, ['workspace', 'mount', 'box', 'main', '--name', 'w']),
  ] })
  const [mount1, unmount, busy, mount2] = model.events
  assert.equal(busy.outcome, 'Busy')
  assert.equal(mountedAt(model.events, 'box:w', mount1.start - 0.01), false, 'before its first mount')
  assert.equal(mountedAt(model.events, 'box:w', mount1.start), true)
  assert.equal(mountedAt(model.events, 'box:w', unmount.end - 0.01), true, 'until the unmount ends')
  assert.equal(mountedAt(model.events, 'box:w', unmount.end), false)
  assert.equal(mountedAt(model.events, 'box:w', mount2.start), true, 'mounted again')
  assert.equal(mountedAt(model.events, 'other:w', 0), true, 'no mount in the calls: always shown')
})

test('innerCommand: a plain workspace exec shows the command it ran; anything else stays as typed', () => {
  assert.equal(innerCommand(`"$DSH_LAYERFS_CLI" workspace exec "$DSH_LAYERFS_WS" 'ls' --stream`), 'ls')
  assert.equal(innerCommand(`"$DSH_LAYERFS_CLI" workspace exec "$DSH_LAYERFS_WS" 'mkdir -p notes && echo "a b" > notes/x.md' --stream`), 'mkdir -p notes && echo "a b" > notes/x.md')
  assert.equal(innerCommand(`layerfs workspace exec sbx:main -- 'it'\\''s'`), "it's")
  assert.equal(innerCommand('npm test && npm run build'), 'npm test && npm run build')
  assert.equal(innerCommand(`"$DSH_LAYERFS_CLI" workspace exec "$DSH_LAYERFS_WS" 'a' && echo done`), `"$DSH_LAYERFS_CLI" workspace exec "$DSH_LAYERFS_WS" 'a' && echo done`)
})

test('sanitizeCommand and execWords: terminal lines without the plugin plumbing', () => {
  assert.equal(sanitizeCommand(`"$DSH_LAYERFS_CLI" workspace exec "$DSH_LAYERFS_WS" 'npm test' --stream`, 'main'), 'npm test')
  assert.equal(sanitizeCommand(`cd x && "$DSH_LAYERFS_CLI" workspace commit "$DSH_LAYERFS_WS" --stream`, 'main'), 'cd x && layerfs workspace commit main')
  assert.equal(sanitizeCommand(`"$DSH_LAYERFS_CLI" workspace exec "$DSH_LAYERFS_WS" 'ls'\n"$DSH_LAYERFS_CLI" workspace exec "$DSH_LAYERFS_WS" 'pwd'`, 'w'), 'ls\npwd')
  assert.equal(sanitizeCommand(`test -n "$DSH_LAYERFS_WS" && "$DSH_LAYERFS_CLI" workspace exec "$DSH_LAYERFS_WS" 'ls' --stream`, 'main'), 'ls')
  assert.equal(sanitizeCommand(`test -n "$DSH_LAYERFS_WS" && "$DSH_LAYERFS_CLI" workspace exec "$DSH_LAYERFS_WS" 'mkdir -p a && echo "x && y" > a/b' --stream`, 'main'), 'mkdir -p a && echo "x && y" > a/b')
  assert.equal(execWords(['workspace', 'exec', 'sbx:main', '<65 bytes>', '--stream']), null)
  assert.equal(execWords(['workspace', 'exec', 'sbx:main', '--', 'npm', 'test']), 'npm test')
})

test('mergeCalls keeps one copy of each line, newest first, at most keep', () => {
  const line = (at, tag, argv = ['file', 'write']) => ({ v: 1, at, ms: 5, client: 'cli', argv, outcome: 'ok', tag })
  const kept = [line(30, 'dsh:a:3'), line(20, 'dsh:a:2'), line(10, 'dsh:a:1')]
  const fresh = [line(40, 'dsh:a:4'), line(30, 'dsh:a:3'), line(25, 'dsh:a:late')]
  assert.deepEqual(mergeCalls(kept, fresh, 10).map((l) => l.tag), ['dsh:a:4', 'dsh:a:3', 'dsh:a:late', 'dsh:a:2', 'dsh:a:1'])
  assert.deepEqual(mergeCalls(kept, fresh, 2).map((l) => l.tag), ['dsh:a:4', 'dsh:a:3'])
  assert.equal(mergeCalls([], [line(1, 'x', ['a']), line(1, 'x', ['b'])], 10).length, 2, 'same tag and time, different call')
})

test('isQuietCall names the state polls the map leaves out', () => {
  assert.equal(isQuietCall({ argv: ['workspace', 'status', 'sb:main'] }), true)
  assert.equal(isQuietCall({ argv: ['branch', 'list', 'p'] }), true)
  assert.equal(isQuietCall({ argv: ['workspace', 'exec', 'sb:w', 'ls'] }), false)
  assert.equal(isQuietCall({ argv: ['file', 'write', 'p', 'b', '/x'] }), false)
})

test('indexEvents answers per-node questions the map asks every frame, as a full scan would', () => {
  const ev = (id, agent, start, end, more = {}) => ({ id, agent, method: 'file.write', outcome: 'ok', at: start * 1000, ms: 5, start, end, argv: [], ...more })
  const events = [
    ev('a1', 'A', 0, 2, { branch: 'b1' }),
    ev('m1', 'A', 1, 3, { method: 'workspace.mount', ws: 'sb:w', branch: 'b1', sandbox: 'sb' }),
    ev('c1', 'B', 2, 8, { method: 'workspace.commit', ws: 'sb:w', branch: 'b1', sandbox: 'sb' }),
    ev('a2', 'A', 4, 5, { branch: 'b1', outcome: 'Busy' }),
    ev('u1', 'B', 9, 10, { method: 'workspace.unmount', ws: 'sb:w', branch: 'b1', sandbox: 'sb' }),
  ]
  const index = indexEvents(events)
  assert.equal(index.maxSpan, 6)
  for (const t of [0, 1.5, 3, 4.5, 6, 8, 9.5, 11]) {
    const full = events.filter((e) => e.start <= t && t < e.end + 2).map((e) => e.id)
    assert.deepEqual(windowAt(index, t, index.maxSpan + 2).filter((e) => t < e.end + 2).map((e) => e.id), full, `window at ${t}`)
    const lastA = events.filter((e) => e.agent === 'A' && e.end <= t).sort((x, y) => x.end - y.end).at(-1)
    assert.equal(lastEnded(index.endedByAgent.get('A'), t)?.id, lastA?.id, `last of A at ${t}`)
    assert.equal(countEnded(index.savesByBranch.get('b1'), t), t >= 8 ? 1 : 0, `saves at ${t}`)
    assert.equal(startedBy(events, t), events.filter((e) => e.start <= t).length)
  }
  assert.equal(lastEnded(index.endedOnBranch.get('b1'), 6)?.id, 'a2', 'branch calls without a Workspace')
  assert.deepEqual(index.usersByWs.get('sb:w'), [{ agent: 'A', first: 1 }, { agent: 'B', first: 2 }])
  assert.deepEqual(index.mountsByWs.get('sb:w').map((e) => e.id), ['m1', 'u1'])
})

test('mergeCalls returns the kept array itself when a refresh adds nothing', () => {
  const line = (at, tag) => ({ v: 1, at, ms: 5, client: 'cli', argv: ['file', 'write'], outcome: 'ok', tag })
  const kept = [line(20, 'b'), line(10, 'a')]
  assert.equal(mergeCalls(kept, [line(20, 'b')], 10), kept)
  assert.equal(mergeCalls(kept, [], 10), kept)
  assert.notEqual(mergeCalls(kept, [line(30, 'c')], 10), kept)
})

test('a Workspace name reused across mounts takes each mount\'s Branch, and is mounted only between mount and unmount', () => {
  const line = (at, argv, ms = 100) => ({ v: 1, at, ms, client: 'cli', argv, outcome: 'ok' })
  const calls = { A: [
    line(1000, ['workspace', 'mount', 'sb', 'b1', '--name', 'w']),
    line(2000, ['workspace', 'exec', 'sb:w', 'ls']),
    line(3000, ['workspace', 'unmount', 'sb:w']),
    line(4000, ['workspace', 'mount', 'sb', 'b2', '--name', 'w']),
    line(5000, ['workspace', 'exec', 'sb:w', 'ls']),
    line(6000, ['workspace', 'unmount', 'sb:w']),
  ] }
  const model = buildSandboxMap([{ id: 'A', depth: 0, running: false }], null, calls)
  const execs = model.events.filter((e) => e.method === 'workspace.exec')
  assert.deepEqual(execs.map((e) => e.branch), ['b1', 'b2'])
  const mounts = model.events.filter((e) => e.ws === 'sb:w' && /mount$/.test(e.method))
  const [m1, u1, m2, u2] = mounts
  assert.equal(mountedAt(mounts, 'sb:w', m1.start), true)
  assert.equal(mountedAt(mounts, 'sb:w', u1.end - 0.01), true, 'until its unmount ends')
  assert.equal(u1.end, m2.start, 'on the step clock the next mount starts as the unmount comes home')
  assert.equal(mountedAt(mounts, 'sb:w', m2.start), true, 'back at the next mount')
  assert.equal(mountedAt(mounts, 'sb:w', u2.end + 0.01), false)
})

test('recentBranchModel keeps Branches active in the last 5 minutes, mounted ones and the session Branch', () => {
  const now = Date.parse('2026-11-13T10:00:00Z'), min = 60_000
  const ev = (id, branch, agoMin, extra = {}) => ({ id, agent: 'a', method: 'file.write', outcome: 'ok', at: now - agoMin * min, ms: 100, start: 0, end: 1, branch, argv: [], ...extra })
  const model = {
    agents: [], sandboxes: [], duration: 10,
    branches: ['dsh.s', 'old', 'recent', 'built', 'unmounted'],
    events: [
      ev('1', 'old', 30),
      ev('2', 'recent', 2),
      ev('3', 'built', 20, { method: 'workspace.mount', ws: 'sb:w1' }),
      ev('4', 'unmounted', 20, { method: 'workspace.mount', ws: 'sb:w2' }),
      ev('5', 'unmounted', 19, { method: 'workspace.unmount', ws: 'sb:w2' }),
    ],
  }
  const live = recentBranchModel(model, now, ['dsh.s'])
  assert.deepEqual(live.branches, ['dsh.s', 'recent', 'built'])
  assert.equal(live.events.find((e) => e.id === '1').branch, undefined, 'a hidden Branch loses its calls\' wires')
  assert.equal(live.events.length, model.events.length, 'calls stay on the clock')
  assert.equal(live.duration, model.duration)
  assert.equal(recentBranchModel(model, now - 60 * min, ['dsh.s']), model, 'nothing hidden: the same model')
  assert.equal(LIVE_BRANCH_WINDOW_MS, 5 * min)
})

test('a replay shows the Branches active in the 5 minutes before the playhead', () => {
  const t0 = Date.parse('2026-11-13T10:00:00Z'), min = 60_000
  const line = (atMin, argv) => ({ v: 1, at: t0 + atMin * min, ms: 2000, client: 'cli', argv, outcome: 'ok' })
  const model = buildSandboxMap([{ id: 'a', depth: 0, running: false }], null, { a: [
    line(0, ['file', 'write', 's/p', 'a', '/x']),
    line(1, ['workspace', 'mount', 'sb', 'w', '--name', 'w']),
    line(10, ['file', 'write', 's/p', 'b', '/x']),
    line(11, ['workspace', 'unmount', 'sb:w']),
    line(30, ['file', 'write', 's/p', 'c', '/x']),
  ] })
  const mid = (k, f = 0.5) => (k + f) * STEP_S
  assert.equal(wallAt(model, -1), -Infinity, 'before the first call')
  assert.equal(wallAt(model, 0), t0, 'a step starts at its real time')
  assert.equal(wallAt(model, mid(2)), t0 + 10 * min + 1000, 'halfway through step 3: halfway through its call')
  assert.ok(Math.abs(wallAt(model, 4 * STEP_S - 1e-9) - (t0 + 11 * min + 2000)) < 1, 'before an idle gap: the end of the call before it')
  assert.equal(wallAt(model, 10 * STEP_S), t0 + 30 * min + 2000, 'after the last step: the end of the last call')
  const at = (t) => [...recentBranches(model, wallAt(model, t), [], undefined, t)].sort()
  assert.deepEqual(at(mid(0)), ['a'])
  assert.deepEqual(at(mid(1)), ['a', 'w'], 'w mounted')
  assert.deepEqual(at(mid(2)), ['b', 'w'], 'a went quiet 10 minutes before; w still mounted')
  assert.deepEqual(at(mid(3)), ['b', 'w'], 'w unmounting, its unmount call under 5 minutes old')
  assert.deepEqual(at(mid(4)), ['c'], 'a call 19 minutes later')
  assert.deepEqual(at(mid(3, 0.99)), ['b', 'w'], 'an idle gap holds the moment before it; c not yet shown before it starts')
})

test('dsh\'s own session Workspace stays off the map but keeps its slot', () => {
  assert.equal(isSessionWorkspace('dsh-939f81ffc31646d8914d:main'), true)
  assert.equal(isSessionWorkspace('dsh-939f81ffc31646d8914d:w-t1'), false)
  assert.equal(isSessionWorkspace('lane-store:main'), false)
  const SB = 'dsh-939f81ffc31646d8914d', B = 'dsh.939f81ffc31646d8914df60a5d3c2c79'
  const line = (at, argv) => ({ v: 1, at, ms: 50, client: 'cli', argv, outcome: 'ok', tag: 'dsh:root:x' })
  const model = buildSandboxMap([{ id: 'root', depth: 0, running: true }], { project: 'p/q', branch: B, sandbox: SB, ws: `${SB}:main`, machine: 'docker' }, {
    root: [
      line(1000, ['workspace', 'commit', `${SB}:main`, '--message', '<9 bytes>']),
      line(2000, ['workspace', 'mount', SB, 'tools-r1', '--name', 'w-t1']),
      line(3000, ['workspace', 'exec', `${SB}:w-t1`, 'cargo build']),
    ],
  })
  const box = model.sandboxes.find((b) => b.name === SB)
  assert.deepEqual(box.workspaces.map((w) => w.name), ['w-t1'])
  assert.equal(box.reserved, 1)
  const commit = model.events.find((e) => e.method === 'workspace.commit')
  assert.equal(commit.ws, undefined)
  assert.equal(commit.sandbox, SB)
  assert.equal(commit.branch, B, 'a checkpoint Commit lands on the session Branch')
})

test('mountPlaces: what mounts the project now, this computer first, only the project\'s Workspaces', async () => {
  const { mountPlaces } = await import('../src/client/views/model.ts')
  const boxes = [
    { name: 'sbx', machine: 'docker', state: 'ready', workspaces: [
      { ws: 'sbx:a', branch: 'b1', project: 'st/p', mountedAt: 10, running: [{ execId: 'x1', started: 5, tag: 'dsh:s1:r1', program: 'make' }] },
      { ws: 'sbx:b', branch: 'b2', project: 'st/p', mountedAt: 20 },
      { ws: 'sbx:other', branch: 'main', project: 'st/q' },
      { ws: 'sbx:unknown', branch: 'x', project: null },
    ] },
    { name: 'host', machine: 'macos-host', state: 'ready', workspaces: [{ ws: 'host:src', branch: 'b3', project: 'st/p' }] },
    { name: 'late', machine: 'lima', state: 'ready', unread: true, workspaces: [] },
    { name: 'gone', machine: 'docker', state: 'gone', workspaces: [{ ws: 'gone:a', project: 'st/p' }] },
    { name: 'idle', machine: 'docker', state: 'ready', workspaces: [{ ws: 'idle:q', project: 'st/q' }] },
  ]
  const places = mountPlaces(boxes, { late: [{ ws: 'late:w', name: 'w', branch: 'b4', project: 'st/p' }] }, 'st/p')
  assert.deepEqual(places.map((p) => [p.sandbox, p.host]), [['host', true], ['late', false], ['sbx', false]], 'this computer first, then Sandboxes by name; gone and unrelated left out')
  assert.deepEqual(places[2].workspaces.map((w) => w.id), ['sbx:b', 'sbx:a'], 'newest mount first; another project and an unnamed one left out')
  assert.deepEqual(places[2].workspaces[1].running, [{ execId: 'x1', started: 5, tag: 'dsh:s1:r1', program: 'make' }])
  assert.equal(places[0].workspaces[0].name, 'src')
  assert.deepEqual(places[1].workspaces.map((w) => w.id), ['late:w'], 'an unread Sandbox takes its Workspaces from sandbox get')
  assert.deepEqual(mountPlaces(boxes, {}, 'st/none'), [])
})

test('execWs: every workspace exec keeps where it ran, refused before any mount was seen and dsh\'s own Workspace included', () => {
  const agents = agentTree('root', byId)
  const line = (at, argv, outcome = 'ok', dsh) => ({ v: 1, at, ms: 10, client: 'cli', argv, outcome, ...(dsh ? { dsh } : {}) })
  const model = buildSandboxMap(agents, null, {
    root: [
      line(1000, ['workspace', 'exec', 'host:docs', '<9 bytes>'], 'Failed'),
      line(2000, ['workspace', 'exec', 'dsh-abc:main', '<5 bytes>']),
      line(3000, ['workspace', 'exec', '<redacted>', '<5 bytes>'], 'ok', { target: { workspace: 'box:w' } }),
      line(4000, ['workspace', 'mount', 'st/p', 'b', '--sandbox', 'box', '--name', 'w2']),
    ],
  })
  assert.deepEqual(model.events.map((e) => e.execWs), ['host:docs', 'dsh-abc:main', 'box:w', undefined])
  assert.equal(model.events[0].ws, undefined, 'the map still adds no node for a refused call')
})
