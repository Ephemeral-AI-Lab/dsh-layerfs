// Sandbox create and remove jobs (src/host/routes/sandbox-creates.ts,
// docs/specs/progress-and-stop.md §3A, §4): a Stop in each phase LayerFS can
// stop in ends the job `stopped` with no error after ONE SIGTERM; a Stop past
// the point of no return (create `start`, `mount`; remove `stop`, `delete`) is
// `409 Busy` and the job ends as LayerFS answers; a Stop while queued never
// spawns a process; a Stop while the host starts the create's machine keeps
// sandbox.create from running and never signals the start; exit 3 ends
// `unknown`. The routes pass the hooks to the CLI call.
//   node --test test/sandbox-jobs.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadRoutes, testHost } from './routes-helper.mjs'

const R = await loadRoutes()
const { SandboxCreates, SandboxRemoves, CREATE_STOP_WINDOWS, REMOVE_STOP_WINDOWS } = R.creates
const refusal = (code, message, detail = null) => Object.assign(new Error(message), { code, detail, transport: 'refusal' })
const stopped = (phase) => refusal('Stopped', `stopped in ${phase}`, { phase, committed: false })
const unstarted = () => refusal('Stopped', 'Stopped before it started: it was still waiting its turn', { phase: null, committed: false })
const lost = () => Object.assign(new Error('a second signal ended it before its answer'), { code: 'Unknown', transport: 'transport-unknown', detail: null })
const until = async (fn, ms = 5000) => {
  const end = Date.now() + ms
  while (!fn()) { if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 2)) }
}

const CREATE_PHASES = ['queued', 'inspect', 'lock', 'export', 'send', 'unpack', 'start', 'mount']
const REMOVE_PHASES = ['cancel', 'stop', 'delete']

/** A create table whose one job is driven by hand: its report, hooks, answer and refusal. */
function creates() {
  const events = [], kills = []
  const jobs = new SandboxCreates((type, data) => events.push([type, data]), () => {}, (pid, signal) => kills.push([pid, signal]))
  // the SIGTERM path: a CLI that declares sandbox.create stoppable (signalStop)
  const admit = (opts = { signalStop: true }) => {
    const ctl = {}
    const job = jobs.admit({ name: 'b1', machine: 'docker', image: 'sha256:x' }, (report, hooks) => new Promise((resolve, reject) => Object.assign(ctl, { report, hooks, resolve, reject })), opts)
    return { job, ctl }
  }
  const get = (id) => jobs.list().creations.find((c) => c.id === id)
  return { jobs, events, kills, admit, get }
}

test('the stop windows: a create stops until start, a remove until stop', () => {
  assert.deepEqual(CREATE_STOP_WINDOWS, ['queued', 'machine', 'inspect', 'lock', 'export', 'send', 'unpack'])
  assert.deepEqual(REMOVE_STOP_WINDOWS, ['queued', 'cancel'])
})

test('a create stops in each phase LayerFS stops in: one SIGTERM, phase stopped, no error', async () => {
  for (const phase of CREATE_PHASES.filter((p) => p !== 'queued' && CREATE_STOP_WINDOWS.includes(p))) {
    const { jobs, events, kills, admit, get } = creates()
    const { job, ctl } = admit()
    await until(() => ctl.hooks)
    ctl.hooks.on_spawn(700)
    ctl.report({ phase, ...(phase === 'send' ? { done: 10, total: 100 } : {}) })
    assert.equal(jobs.stop(job.id).stopping, true, phase)
    jobs.stop(job.id)
    assert.deepEqual(kills, [[700, 'SIGTERM']], `${phase}: one SIGTERM to the process group, never a second`)
    assert.equal(ctl.hooks.wait_signal.aborted, false, 'a running CLI is signalled, not dropped from a queue')
    ctl.reject(stopped(phase))
    await until(() => get(job.id)?.phase === 'stopped')
    const ended = get(job.id)
    assert.deepEqual([ended.outcome, ended.error, ended.spawned], ['stopped', undefined, true], `${phase} ends stopped`)
    assert.ok(events.some(([type, e]) => type === 'sandbox-progress' && e.creation.id === job.id && e.creation.phase === 'stopped'), 'its end is an event')
    assert.throws(() => jobs.stop(job.id), (e) => e.status === 409 && e.code === 'Conflict', 'an ended job is not stopped again')
    // listed like a failed one until dismissed
    assert.deepEqual(jobs.dismiss(job.id).creations, [])
  }
})

test('a create past its point of no return: 409 Busy with the reason, nothing signalled, it ends as LayerFS answers', async () => {
  for (const [phase, words] of [['start', /starting/], ['mount', /mounted/]]) {
    const { jobs, events, kills, admit } = creates()
    const { job, ctl } = admit()
    await until(() => ctl.hooks)
    ctl.hooks.on_spawn(701)
    ctl.report({ phase })
    assert.throws(() => jobs.stop(job.id), (e) => e.status === 409 && e.code === 'Busy' && words.test(e.message) && e.detail.phase === phase, `refused in ${phase}`)
    assert.deepEqual(kills, [])
    ctl.resolve({ ok: true })
    await until(() => events.some(([, e]) => e.creation.id === job.id && e.creation.phase === 'done'))
    const end = events.at(-1)[1].creation
    assert.deepEqual([end.outcome, end.stopping], ['succeeded', undefined], `${phase} goes on to its end`)
  }
})

test('a create stopped while it waits its turn never spawns: the wait is aborted, it ends stopped', async () => {
  const { jobs, kills, admit, get } = creates()
  const { job, ctl } = admit()
  await until(() => ctl.hooks)
  ctl.hooks.on_wait({ lane: 'machines', running: 4 })
  assert.deepEqual(get(job.id).waiting, { lane: 'machines', running: 4 })
  jobs.stop(job.id)
  assert.equal(ctl.hooks.wait_signal.aborted, true, 'the queued call is dropped')
  assert.deepEqual(kills, [], 'no process to signal')
  ctl.reject(unstarted())
  await until(() => get(job.id)?.phase === 'stopped')
  assert.deepEqual([get(job.id).waiting, get(job.id).spawned], [null, undefined], 'nothing ran: no record to remove')
})

test('a create: a Stop asked before the CLI spawns is sent once it spawns; exit 3 ends unknown; any other refusal failed', async () => {
  const one = creates()
  const a = one.admit()
  await until(() => a.ctl.hooks)
  one.jobs.stop(a.job.id)
  // a CLI already handed its lane spawns anyway: on_spawn sends the Stop, once
  a.ctl.hooks.on_spawn(702)
  a.ctl.hooks.on_spawn(702)
  assert.deepEqual(one.kills, [[702, 'SIGTERM']])
  a.ctl.reject(lost())
  await until(() => one.get(a.job.id)?.phase === 'failed')
  assert.deepEqual([one.get(a.job.id).outcome, one.get(a.job.id).error.code, one.get(a.job.id).error.transport], ['unknown', 'Unknown', 'transport-unknown'])
  const two = creates()
  const b = two.admit()
  await until(() => b.ctl.hooks)
  b.ctl.reject(refusal('Capacity', 'not enough space', { needed_bytes: 10, free_bytes: 1, path: '/var' }))
  await until(() => two.get(b.job.id)?.phase === 'failed')
  assert.deepEqual([two.get(b.job.id).outcome, two.get(b.job.id).error.code], ['failed', 'Capacity'])
})

test('a CLI that does not declare sandbox.create or sandbox.remove stoppable (LayerFS 75615173): Stop only while it waits; once it runs, 409 Busy and no signal', async () => {
  const c = creates()
  const a = c.admit({})
  await until(() => a.ctl.hooks)
  a.ctl.hooks.on_spawn(810)
  a.ctl.report({ phase: 'send', done: 1, total: 9 })
  assert.deepEqual([c.get(a.job.id).spawned, c.get(a.job.id).signalStop], [true, false])
  assert.throws(() => c.jobs.stop(a.job.id), (e) => e.status === 409 && e.code === 'Busy' && /can't stop it once it runs/.test(e.message))
  assert.deepEqual(c.kills, [])
  const q = creates()
  const b = q.admit({})
  await until(() => b.ctl.hooks)
  b.ctl.hooks.on_wait({ lane: 'machines', running: 4 })
  q.jobs.stop(b.job.id)
  assert.equal(b.ctl.hooks.wait_signal.aborted, true, 'a queued create still stops')
  const r = removes()
  const x = r.admit(true, {})
  await until(() => x.ctl.hooks)
  x.ctl.hooks.on_spawn(811)
  x.ctl.hooks.on_progress({ phase: 'cancel' })
  assert.throws(() => r.jobs.stop(x.job.id), (e) => e.status === 409 && e.code === 'Busy')
  assert.deepEqual(r.kills, [])
})

/** A remove table whose one job is driven by hand. */
function removes() {
  const events = [], kills = []
  const jobs = new SandboxRemoves((type, data) => events.push([type, data]), (pid, signal) => kills.push([pid, signal]))
  const admit = (force = true, opts = { signalStop: true }) => {
    const ctl = {}
    const job = jobs.admit({ name: 'b1', force }, (hooks) => new Promise((resolve, reject) => Object.assign(ctl, { hooks, resolve, reject })), opts)
    return { job, ctl }
  }
  return { jobs, events, kills, admit }
}

test('a remove stops in cancel: one SIGTERM, stopped, no error; past it (stop, delete) 409 Busy and it ends as LayerFS answers', async () => {
  for (const phase of REMOVE_PHASES) {
    const { jobs, events, kills, admit } = removes()
    const { job, ctl } = admit()
    await until(() => ctl.hooks)
    ctl.hooks.on_spawn(710)
    ctl.hooks.on_progress({ phase })
    assert.equal(jobs.jobs.get(job.id).step, phase)
    if (REMOVE_STOP_WINDOWS.includes(phase)) {
      assert.equal(jobs.stop(job.id).stopping, true)
      jobs.stop(job.id)
      assert.deepEqual(kills, [[710, 'SIGTERM']], `${phase}: one SIGTERM, never a second`)
      ctl.reject(stopped(phase))
      const ended = await jobs.done(job.id)
      assert.deepEqual([ended.outcome, ended.step, ended.error], ['stopped', 'stopped', null], `${phase} ends stopped`)
      assert.ok(events.some(([type, e]) => type === 'sandbox-remove' && e.removal.id === job.id && e.removal.outcome === 'stopped'))
      assert.throws(() => jobs.stop(job.id), (e) => e.status === 409 && e.code === 'Conflict')
    } else {
      assert.throws(() => jobs.stop(job.id), (e) => e.status === 409 && e.code === 'Busy' && /Past the point/.test(e.message), `refused in ${phase}`)
      assert.deepEqual(kills, [])
      ctl.resolve({ ok: true, outcome: 'removed', sandbox: 'b1', unmounted: ['b1:w'] })
      const ended = await jobs.done(job.id)
      assert.deepEqual([ended.outcome, ended.result.unmounted], ['succeeded', ['b1:w']], `${phase} goes on to its end`)
    }
  }
})

test('a remove stopped while queued never spawns; exit 3 ends unknown; one remove of a Sandbox at a time; ended ones are dismissed', async () => {
  const one = removes()
  const a = one.admit(false)
  assert.throws(() => one.admit(), (e) => e.status === 409 && e.code === 'Busy' && e.detail.removal === a.job.id)
  await until(() => a.ctl.hooks)
  a.ctl.hooks.on_wait({ store: 's1' })
  one.jobs.stop(a.job.id)
  assert.equal(a.ctl.hooks.wait_signal.aborted, true)
  assert.deepEqual(one.kills, [])
  assert.throws(() => one.jobs.dismiss(a.job.id), (e) => e.code === 'Busy')
  a.ctl.reject(unstarted())
  assert.deepEqual([(await one.jobs.done(a.job.id)).outcome, (await one.jobs.done(a.job.id)).waiting], ['stopped', null])
  assert.deepEqual(one.jobs.dismiss(a.job.id).removals, [])
  const b = one.admit()
  await until(() => b.ctl.hooks)
  b.ctl.hooks.on_spawn(711)
  one.jobs.stop(b.job.id)
  b.ctl.reject(lost())
  const unknown = await one.jobs.done(b.job.id)
  assert.deepEqual([unknown.outcome, unknown.step, unknown.error.code, one.kills.length], ['unknown', 'unknown', 'Unknown', 1])
})

/** The routes over a fake home: sandbox.create, sandbox.remove and machine.start wait for their gates. */
function routes() {
  const order = [], waits = []
  const call = (name) => (...args) => { order.push(`${name} ${args[0]}`); return new Promise((resolve, reject) => waits.push({ name, resolve, reject, opts: args.at(-1) })) }
  const lfs = {
    store: { get: async (name) => ({ store: name, engine: 'sqlite', machine: 'lima1', state: 'ready' }) },
    machine: { get: async (name) => ({ machine: name, state: 'stopped' }), start: call('start') },
    sandbox: { create: call('create'), remove: call('remove') },
  }
  const dir = mkdtempSync(join(tmpdir(), 'dsh-sandbox-jobs-'))
  const calls = [
    { family: 'sandbox', call: 'create', args: [], options: [{ name: 'image', kind: 'text' }, { name: 'on_progress', kind: 'function' }], form: { stoppable: true } },
    { family: 'sandbox', call: 'remove', args: [], options: [{ name: 'force', kind: 'bool' }, { name: 'on_progress', kind: 'function' }], form: { stoppable: true } },
    { family: 'workspace', call: 'mount', args: [], options: [{ name: 'sandbox', kind: 'text' }] },
  ]
  const t = testHost({ lfs, root: dir, home: join(dir, 'home'), discovery: async () => ({ identity: { version: '2.0.0-test', features: [] }, calls }) })
  const groups = R.createGroups(t.host, async () => ({}))
  const kills = [], machineKills = []
  groups.sandboxCreates.kill = (pid, signal) => kills.push([pid, signal])
  groups.sandboxRemoves.kill = (pid, signal) => kills.push([pid, signal])
  groups.machines.jobs.kill = (pid, signal) => machineKills.push([pid, signal])
  const creation = (id) => groups.sandboxCreates.list().creations.find((c) => c.id === id)
  return { groups, order, waits, kills, machineKills, events: t.events, creation, http: (method, path, body) => R.handle(groups, { method, path, body }), close: () => rmSync(dir, { recursive: true, force: true }) }
}

test('routes: a create\'s hooks reach sandbox.create; Stop over HTTP; Busy in start', async () => {
  const f = routes()
  try {
    const made = await f.http('POST', '/api/sandboxes', { name: 'b1', machine: 'lima1', background: true })
    assert.equal(made.status, 202)
    const id = made.body.creation.id
    await until(() => f.waits.length === 1)
    const opts = f.waits[0].opts
    assert.deepEqual(['on_progress', 'on_spawn', 'on_wait', 'wait_signal'].map((k) => k in opts), [true, true, true, true])
    opts.on_spawn(900)
    opts.on_progress({ phase: 'send', done: 5, total: 50 })
    assert.equal((await f.http('POST', `/api/sandbox-creates/${id}/stop`)).status, 200)
    assert.deepEqual(f.kills, [[900, 'SIGTERM']])
    f.waits[0].reject(stopped('send'))
    await until(() => f.creation(id)?.phase === 'stopped')
    assert.equal((await f.http('POST', `/api/sandbox-creates/${id}/stop`)).status, 409)
    assert.equal((await f.http('POST', '/api/sandbox-creates/c-none/stop')).status, 404)
    // Retry: the same input again is a new job; the stopped one leaves the list
    const again = (await f.http('POST', '/api/sandboxes', { name: 'b1', machine: 'lima1', background: true })).body.creation
    assert.deepEqual((await f.http('GET', '/api/sandbox-creates')).body.creations.map((c) => c.id), [again.id])
    await until(() => f.waits.length === 2)
    f.waits[1].opts.on_progress({ phase: 'start' })
    const busy = await f.http('POST', `/api/sandbox-creates/${again.id}/stop`)
    assert.deepEqual([busy.status, busy.body.code], [409, 'Busy'])
    f.waits[1].resolve({ ok: true })
    await until(() => f.events.some((e) => e.type === 'sandbox-progress' && e.data.creation.id === again.id && e.data.creation.phase === 'done'))
  } finally { f.close() }
})

test('routes: a Stop while the host starts the machine keeps sandbox.create from running and never signals the start', async () => {
  const f = routes()
  try {
    const id = (await f.http('POST', '/api/sandboxes', { name: 'b2', machine: 'lima1', start: true, background: true })).body.creation.id
    await until(() => f.waits.length === 1 && f.creation(id)?.phase === 'machine')
    f.waits[0].opts.on_spawn?.(901)
    const asked = await f.http('POST', `/api/sandbox-creates/${id}/stop`)
    assert.deepEqual([asked.status, asked.body.stopping], [200, true])
    assert.deepEqual([f.kills, f.machineKills], [[], []], 'the start job has its own Stop: nothing is signalled')
    f.waits[0].resolve({ ok: true, machine: 'lima1' })
    await until(() => f.creation(id)?.phase === 'stopped')
    assert.deepEqual(f.order, ['start lima1'], 'sandbox.create never ran')
    assert.equal(f.creation(id).error, undefined)
  } finally { f.close() }
})

test('routes: a remove is a job: 202, its hooks and progress reach sandbox.remove, Stop in cancel, dismiss; the host is refused; no synchronous route is left', async () => {
  const f = routes()
  try {
    assert.equal((await f.http('POST', '/api/sandbox-removes', { name: 'host' })).status, 400, 'the host environment is never removed')
    assert.equal((await f.http('POST', '/api/sandbox-removes', {})).status, 400)
    assert.equal((await f.http('DELETE', '/api/sandboxes/b1')).status, 404, 'the synchronous remove is gone')
    const made = await f.http('POST', '/api/sandbox-removes', { name: 'b1', force: true })
    assert.equal(made.status, 202)
    const id = made.body.removal.id
    await until(() => f.waits.length === 1)
    const { opts } = f.waits[0]
    assert.deepEqual([opts.detail, opts.force], [true, true])
    assert.deepEqual(['on_progress', 'on_spawn', 'on_wait', 'wait_signal'].map((k) => k in opts), [true, true, true, true])
    opts.on_spawn(902)
    opts.on_progress({ phase: 'cancel' })
    assert.equal((await f.http('POST', `/api/sandbox-removes/${id}/stop`)).status, 200)
    assert.deepEqual(f.kills, [[902, 'SIGTERM']])
    assert.equal((await f.http('DELETE', `/api/sandbox-removes/${id}`)).status, 409, 'a running remove is not dismissed')
    f.waits[0].reject(stopped('cancel'))
    await until(() => f.groups.sandboxRemoves.jobs.get(id)?.ended)
    const listed = (await f.http('GET', '/api/sandbox-removes')).body.removals
    assert.deepEqual(listed.map((r) => [r.id, r.outcome, r.error]), [[id, 'stopped', null]])
    assert.ok(f.events.some((e) => e.type === 'sandbox-remove' && e.data.removal.id === id && e.data.removal.outcome === 'stopped'))
    assert.deepEqual((await f.http('DELETE', `/api/sandbox-removes/${id}`)).body.removals, [])
    // a plain remove: stop and delete are past the point
    const plain = (await f.http('POST', '/api/sandbox-removes', { name: 'b1' })).body.removal
    await until(() => f.waits.length === 2)
    f.waits[1].opts.on_progress({ phase: 'stop' })
    assert.equal((await f.http('POST', `/api/sandbox-removes/${plain.id}/stop`)).body.code, 'Busy')
    f.waits[1].resolve({ ok: true, outcome: 'removed', sandbox: 'b1', unmounted: [] })
    const done = await f.groups.sandboxRemoves.done(plain.id)
    assert.deepEqual([done.outcome, done.result.outcome], ['succeeded', 'removed'])
  } finally { f.close() }
})
