// Machine jobs (src/host/routes/machine-jobs.ts, docs/specs/progress-and-stop.md
// §3A, §4): create, start, stop, remove and load-image run as host jobs. A Stop
// in each phase LayerFS can stop in ends the job `stopped` with no error after
// ONE SIGTERM; a Stop past the point of no return is `409 Busy` and the job
// ends as LayerFS answers; a Stop while queued never spawns a process; exit 3
// ends `unknown`; a restart's Stop between its two calls keeps the start from
// starting. The routes check what they can before anything runs.
//   node --test test/machine-jobs.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadRoutes, testHost } from './routes-helper.mjs'

const R = await loadRoutes()
const { MachineJobs, MACHINE_NO_STOP } = R.machineJobs
const refusal = (code, message, detail = null) => Object.assign(new Error(message), { code, detail, transport: 'refusal' })
const stopped = (phase) => refusal('Stopped', `stopped in ${phase}`, { phase, committed: false, where: 'm1' })
const unstarted = () => refusal('Stopped', 'Stopped before it started: it was still waiting its turn', { phase: null, committed: false })
const until = async (fn, ms = 5000) => {
  const end = Date.now() + ms
  while (!fn()) { if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 2)) }
}

/** A job table whose one job's call is driven by hand: its hooks, its answer, its refusal. */
function table() {
  const events = [], kills = []
  const jobs = new MachineJobs((type, data) => events.push([type, data]), (pid, signal) => kills.push([pid, signal]))
  // the SIGTERM path: a CLI that declares the call stoppable (signalStop)
  const admit = (kind, input = {}, opts = { signalStop: true }) => {
    const ctl = {}
    const job = jobs.admit(kind, 'm1', input, (hooks) => new Promise((resolve, reject) => Object.assign(ctl, { hooks, resolve, reject })), opts)
    return { job, ctl }
  }
  return { jobs, events, kills, admit }
}

const PHASES = {
  create: ['bundle', 'boot', 'worker'],
  start: ['bundle', 'image', 'boot', 'worker'],
  stop: ['check', 'stop'],
  remove: ['check', 'delete'],
  'load-image': ['inspect', 'lock', 'export', 'send', 'unpack'],
}

test('every kind stops in each phase LayerFS stops in: one SIGTERM, stopped, no error', async () => {
  for (const [kind, phases] of Object.entries(PHASES)) {
    for (const phase of phases.filter((p) => !MACHINE_NO_STOP[kind].includes(p))) {
      const { jobs, kills, admit, events } = table()
      const { job, ctl } = admit(kind)
      await until(() => ctl.hooks)
      ctl.hooks.on_spawn(700)
      ctl.hooks.on_progress({ phase, done: 0, total: phases.length })
      const asked = jobs.stop(job.id)
      assert.equal(asked.stopping, true, `${kind} in ${phase}`)
      jobs.stop(job.id)
      assert.deepEqual(kills, [[700, 'SIGTERM']], `${kind} in ${phase}: one SIGTERM to the process group, never a second`)
      ctl.reject(stopped(phase))
      const ended = await jobs.done(job.id)
      assert.deepEqual([ended.outcome, ended.step, ended.error], ['stopped', 'stopped', null], `${kind} in ${phase} ends stopped`)
      assert.ok(events.some(([type, e]) => type === 'machine-job' && e.job.id === job.id && e.job.outcome === 'stopped'), 'its end is an event')
      assert.throws(() => jobs.stop(job.id), (e) => e.status === 409 && e.code === 'Conflict', 'an ended job is not stopped again')
    }
  }
})

test('past the point of no return a Stop is 409 Busy with the reason, nothing is signalled, and the job ends as LayerFS answers', async () => {
  const words = { boot: /booting/, worker: /worker is starting/, stop: /Past the point/, delete: /Past the point/, unpack: /Past the point/ }
  for (const [kind, phases] of Object.entries(PHASES)) {
    for (const phase of phases.filter((p) => MACHINE_NO_STOP[kind].includes(p))) {
      const { jobs, kills, admit } = table()
      const { job, ctl } = admit(kind)
      await until(() => ctl.hooks)
      ctl.hooks.on_spawn(701)
      ctl.hooks.on_progress({ phase })
      assert.throws(() => jobs.stop(job.id), (e) => e.status === 409 && e.code === 'Busy' && words[phase].test(e.message), `${kind} refuses in ${phase}`)
      assert.deepEqual(kills, [])
      ctl.resolve({ ok: true })
      const ended = await jobs.done(job.id)
      assert.equal(ended.outcome, 'succeeded', `${kind} in ${phase} goes on to its end`)
      assert.notEqual(ended.stopping, true)
    }
  }
})

test('a Stop while it waits its turn aborts the wait: no process starts, it ends stopped', async () => {
  for (const kind of Object.keys(PHASES)) {
    const { jobs, kills, admit } = table()
    const { job, ctl } = admit(kind)
    await until(() => ctl.hooks)
    ctl.hooks.on_wait({ lane: 'machines', running: 4 })
    assert.deepEqual(jobs.get(job.id).waiting, { lane: 'machines', running: 4 })
    jobs.stop(job.id)
    assert.equal(ctl.hooks.wait_signal.aborted, true, `${kind}: the queued call is dropped`)
    assert.deepEqual(kills, [], `${kind}: no process to signal`)
    ctl.reject(unstarted())
    const ended = await jobs.done(job.id)
    assert.deepEqual([ended.outcome, ended.waiting], ['stopped', null])
  }
})

test('a Stop asked before the CLI spawns is sent once it spawns; exit 3 ends unknown; any other refusal failed', async () => {
  const one = table()
  const a = one.admit('create')
  await until(() => a.ctl.hooks)
  // the host is still busy before the call (a docker start's Engine launch): the wait is aborted
  a.ctl.hooks.on_progress({ stage: 'docker-engine', state: 'started' })
  assert.equal(one.jobs.get(a.job.id).step, 'engine')
  one.jobs.stop(a.job.id)
  assert.equal(a.ctl.hooks.wait_signal.aborted, true)
  // a CLI already handed its lane spawns anyway: on_spawn sends the Stop
  a.ctl.hooks.on_spawn(702)
  a.ctl.hooks.on_spawn(702)
  assert.deepEqual(one.kills, [[702, 'SIGTERM']])
  a.ctl.reject(Object.assign(new Error('a second signal ended it before its answer'), { code: 'Unknown', transport: 'transport-unknown', detail: null }))
  const lost = await one.jobs.done(a.job.id)
  assert.deepEqual([lost.outcome, lost.step, lost.error.code], ['unknown', 'unknown', 'Unknown'])
  const two = table()
  const b = two.admit('remove')
  await until(() => b.ctl.hooks)
  b.ctl.reject(Object.assign(refusal('InUse', 'Sandboxes are on it', { sandboxes: ['s1'] }), { fix: 'layerfs sandbox remove s1 && layerfs machine remove m1' }))
  const failed = await two.jobs.done(b.job.id)
  assert.deepEqual([failed.outcome, failed.error.code, failed.error.fix], ['failed', 'InUse', 'layerfs sandbox remove s1 && layerfs machine remove m1'])
})

test('a CLI that does not declare the call stoppable (LayerFS 75615173): Stop only while it waits; once it runs, 409 Busy and no signal', async () => {
  for (const kind of Object.keys(PHASES)) {
    const { jobs, kills, admit } = table()
    const { job, ctl } = admit(kind, {}, {})
    await until(() => ctl.hooks)
    assert.equal(jobs.get(job.id).signalStop, false)
    ctl.hooks.on_spawn(704)
    ctl.hooks.on_progress({ phase: PHASES[kind][0] })
    assert.equal(jobs.get(job.id).spawned, true)
    assert.throws(() => jobs.stop(job.id), (e) => e.status === 409 && e.code === 'Busy' && /can't stop it once it runs/.test(e.message), `${kind}: no SIGTERM to a call the CLI dies from`)
    assert.deepEqual(kills, [])
    ctl.resolve({ ok: true })
    assert.deepEqual([(await jobs.done(job.id)).outcome, (await jobs.done(job.id)).spawned], ['succeeded', false])
    // while it still waits its turn it stops: no process ever starts
    const two = table()
    const queued = two.admit(kind, {}, {})
    await until(() => queued.ctl.hooks)
    queued.ctl.hooks.on_wait({ store: 's1' })
    two.jobs.stop(queued.job.id)
    assert.equal(queued.ctl.hooks.wait_signal.aborted, true)
    queued.ctl.reject(unstarted())
    assert.equal((await two.jobs.done(queued.job.id)).outcome, 'stopped')
    assert.deepEqual(two.kills, [])
  }
})

test('a restart: a Stop between its stop and its start keeps the start from starting', async () => {
  const { jobs, kills } = table()
  const calls = []
  const gates = []
  const gate = () => new Promise((r) => gates.push(r))
  const job = jobs.admit('start', 'm1', { restart: true }, async (hooks) => {
    calls.push('stop'); hooks.on_spawn(703); hooks.on_progress({ phase: 'check' }); hooks.on_progress({ phase: 'stop' })
    await gate()
    hooks.idle()
    await gate()
    if (hooks.wait_signal.aborted) throw unstarted()
    calls.push('start')
  })
  await until(() => gates.length === 1)
  assert.throws(() => jobs.stop(job.id), (e) => e.code === 'Busy', 'its stop is past the point of no return')
  gates[0]()
  await until(() => jobs.get(job.id).step === 'queued')
  jobs.stop(job.id)
  assert.deepEqual(kills, [], 'the stop\'s process ended: nothing is signalled')
  await until(() => gates.length === 2)
  gates[1]()
  const ended = await jobs.done(job.id)
  assert.equal(ended.outcome, 'stopped', 'the machine stays stopped')
  assert.deepEqual(calls, ['stop'])
})

test('a restart: a Stop whose SIGTERM met a stop call that finished anyway keeps the start from starting', async () => {
  const { jobs, kills } = table()
  const calls = []
  const gates = []
  const gate = () => new Promise((r) => gates.push(r))
  const job = jobs.admit('start', 'm1', { restart: true }, async (hooks) => {
    calls.push('stop'); hooks.on_spawn(704); hooks.on_progress({ phase: 'check' })
    await gate()
    // the stop call answered (it was past caring about the SIGTERM): the start is next
    hooks.idle()
    if (hooks.wait_signal.aborted) throw unstarted()
    calls.push('start')
  }, { signalStop: true })
  await until(() => gates.length === 1)
  jobs.stop(job.id)
  assert.equal(kills.length, 1, 'one SIGTERM to the stop call')
  gates[0]()
  const ended = await jobs.done(job.id)
  assert.equal(ended.outcome, 'stopped')
  assert.deepEqual(calls, ['stop'], 'the start never ran')
})

test('a remove job names only what its machine holds: another machine\'s Store or Sandbox is refused before it runs', async () => {
  const lfs = {
    machine: { list: async () => ({ items: [{ machine: 'm1', stores: ['listed'] }, { machine: 'm2', stores: ['far'] }] }) },
    store: { list: async () => ({ items: [{ store: 's1', machine: 'm1', engine: 'sqlite' }, { store: 'far', machine: 'm2', engine: 'sqlite' }, { store: 'pg', engine: 'postgresql' }] }) },
    sandbox: { list: async ({ machine }) => ({ items: [{ sandbox: 'b1', machine: 'm1' }, { sandbox: 'b2', machine: 'm2' }].filter((b) => !machine || b.machine === machine) }) },
  }
  const dir = mkdtempSync(join(tmpdir(), 'dsh-remove-held-'))
  try {
    const t = testHost({ lfs, root: dir, home: join(dir, 'home'), discovery: async () => ({ identity: { version: '2.0.0-test', features: [] }, calls: [] }) })
    const groups = R.createGroups(t.host, async () => ({}))
    const post = (input) => R.handle(groups, { method: 'POST', path: '/api/machine-jobs', body: { kind: 'remove', name: 'm1', input } })
    for (const input of [{ stores: ['far'] }, { stores: ['pg'] }, { sandboxes: ['b2'] }, { stores: ['s1'], sandboxes: ['b1', 'nowhere'] }]) {
      const a = await post(input)
      assert.equal(a.status, 400, JSON.stringify(input))
      assert.equal(a.body.code, 'InvalidInput')
      assert.match(a.body.message, /not on m1/)
    }
    const ok = await post({ stores: ['s1', 'listed'], sandboxes: ['b1'] })
    assert.equal(ok.status, 202, 'what m1 holds is admitted')
    await new Promise((r) => setTimeout(r, 20))
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('one create, start, stop or remove of a machine at a time; copies run beside them; ended jobs are dismissed', async () => {
  const { jobs, admit } = table()
  const { job, ctl } = admit('start')
  assert.throws(() => admit('stop'), (e) => e.status === 409 && e.code === 'Busy' && e.detail.job === job.id)
  const copy = admit('load-image', { image: 'sha256:x' })
  assert.equal(copy.job.kind, 'load-image')
  assert.throws(() => jobs.dismiss(job.id), (e) => e.code === 'Busy')
  await until(() => ctl.hooks)
  ctl.resolve({ ok: true, message: 'started', closed: [] })
  const ended = await jobs.done(job.id)
  assert.deepEqual(ended.result, { ok: true, message: 'started', closed: [] })
  assert.deepEqual(jobs.dismiss(job.id).jobs.map((j) => j.id), [copy.job.id])
})

test('a guided Remove is one job: its Sandboxes, then its Stores, then the machine; a Stop between two of them keeps the machine', async () => {
  const f = routes()
  try {
    const done = []
    let gate
    f.groups.machines.removeHeld = {
      sandbox: async (name) => { done.push(`sandbox ${name}`); await new Promise((r) => { gate = r }) },
      store: async (name) => { done.push(`store ${name}`) },
    }
    assert.equal((await f.http('POST', '/api/machine-jobs', { kind: 'remove', name: 'm9', input: { sandboxes: 'b1' } })).status, 400, 'a list of names')
    const job = (await f.http('POST', '/api/machine-jobs', { kind: 'remove', name: 'm9', input: { sandboxes: ['b1', 'b2'], stores: ['s1'] } })).body.job
    await until(() => gate)
    const now = f.groups.machines.jobs.get(job.id)
    assert.deepEqual([now.step, now.progress.done, now.progress.total], ['held', 0, 3])
    // a Stop in `held`: no process to signal; the Sandbox being removed finishes, nothing after it starts
    assert.equal((await f.http('POST', `/api/machine-jobs/${job.id}/stop`)).status, 200)
    assert.deepEqual(f.kills, [])
    gate()
    const ended = await f.groups.machines.jobs.done(job.id)
    assert.deepEqual([ended.outcome, ended.error], ['stopped', null])
    assert.deepEqual(done, ['sandbox b1'])
    assert.deepEqual(f.calls.filter(([c]) => c === 'remove'), [], 'the machine is never removed')
    // to its end: every one in order, then machine.remove
    gate = null
    const again = (await f.http('POST', '/api/machine-jobs', { kind: 'remove', name: 'm9', input: { sandboxes: ['b1'], stores: ['s1', 's2'] } })).body.job
    await until(() => gate)
    gate()
    await until(() => f.waits.length === 1)
    assert.deepEqual(done.slice(1), ['sandbox b1', 'store s1', 'store s2'])
    f.waits[0].resolve({ ok: true })
    assert.equal((await f.groups.machines.jobs.done(again.id)).outcome, 'succeeded')
    assert.deepEqual(f.groups.machines.jobs.get(again.id).phases.map((p) => p.phase), ['held'], 'this fake remove reports no phase of its own')
  } finally { f.close() }
})

/** The routes over a fake home: machine.create/start/stop/remove wait for `release`. */
function routes() {
  const calls = []
  const waits = []
  const call = (name) => (...args) => { calls.push([name, args[0]]); return new Promise((resolve, reject) => waits.push({ resolve, reject, opts: args.at(-1) })) }
  const lfs = {
    machine: { create: call('create'), start: call('start'), stop: call('stop'), remove: call('remove'), get: async (name) => ({ machine: name, platform: 'lima', state: 'stopped' }), list: async () => ({ items: [] }) },
    home: { get: async () => ({ platforms: { host: { os: 'macos' }, items: [{ platform: 'lima', how: 'created', ready: true, options: [{ option: 'cpus' }, { option: 'memory' }, { option: 'disk' }] }] } }) },
    // what m9 holds: a guided Remove names only these (Machines.checkHeld)
    store: { list: async () => ({ items: [{ store: 's1', machine: 'm9', engine: 'sqlite' }, { store: 's2', machine: 'm9', engine: 'sqlite' }] }) },
    sandbox: { list: async () => ({ items: [{ sandbox: 'b1', machine: 'm9' }, { sandbox: 'b2', machine: 'm9' }] }) },
  }
  const dir = mkdtempSync(join(tmpdir(), 'dsh-machine-jobs-'))
  // this CLI declares machine.create stoppable on a signal; machine.start not
  const t = testHost({ lfs, root: dir, home: join(dir, 'home'), discovery: async () => ({ identity: { version: '2.0.0-test' }, calls: [{ family: 'machine', call: 'stop', args: [], options: [{ name: 'force', kind: 'bool' }] }, { family: 'machine', call: 'create', args: [], options: [], form: { stoppable: true } }] }) })
  const groups = R.createGroups(t.host, async () => ({}))
  const kills = []
  groups.machines.jobs.kill = (pid, signal) => kills.push([pid, signal])
  return { groups, calls, waits, kills, events: t.events, http: (method, path, body) => R.handle(groups, { method, path, body }), close: () => rmSync(dir, { recursive: true, force: true }) }
}

test('routes: 202 with the job, its hooks reach the CLI call, Stop over HTTP, refusals before anything runs', async () => {
  const f = routes()
  try {
    assert.equal((await f.http('POST', '/api/machine-jobs', { kind: 'reboot', name: 'm1' })).status, 400)
    assert.equal((await f.http('POST', '/api/machine-jobs', { kind: 'create', name: 'x', input: { platform: 'ssh' } })).status, 501, 'a platform turned off is refused, not admitted')
    const made = await f.http('POST', '/api/machine-jobs', { kind: 'create', name: 'stop-probe-1', input: { platform: 'lima', cpus: 2 } })
    assert.equal(made.status, 202)
    const id = made.body.job.id
    assert.equal(made.body.job.signalStop, true)
    await until(() => f.waits.length === 1)
    assert.deepEqual(f.calls, [['create', 'stop-probe-1']])
    const opts = f.waits[0].opts
    assert.equal(opts.cpus, 2)
    assert.deepEqual(['on_progress', 'on_spawn', 'on_wait', 'wait_signal'].map((k) => k in opts), [true, true, true, true])
    opts.on_spawn(900)
    opts.on_progress({ phase: 'bundle', done: 0, total: 3 })
    assert.equal((await f.http('POST', `/api/machine-jobs/${id}/stop`)).status, 200)
    assert.deepEqual(f.kills, [[900, 'SIGTERM']])
    f.waits[0].reject(stopped('bundle'))
    await until(() => (f.groups.machines.jobs.jobs.get(id)?.ended))
    const ended = (await f.http('GET', `/api/machine-jobs/${id}`)).body
    assert.deepEqual([ended.outcome, ended.error], ['stopped', null])
    assert.equal((await f.http('POST', `/api/machine-jobs/${id}/stop`)).status, 409)
    // one job per machine: a second while one runs is refused, naming it
    const start = (await f.http('POST', '/api/machine-jobs', { kind: 'start', name: 'lima1' })).body.job
    assert.equal(start.signalStop, false)
    const busy = await f.http('POST', '/api/machine-jobs', { kind: 'stop', name: 'lima1' })
    assert.deepEqual([busy.status, busy.body.code], [409, 'Busy'])
    await until(() => f.waits.length === 2)
    f.waits[1].opts.on_spawn(901)
    const refused = await f.http('POST', `/api/machine-jobs/${start.id}/stop`)
    assert.deepEqual([refused.status, refused.body.code, f.kills.length], [409, 'Busy', 1], 'a running start this CLI cannot stop gets no SIGTERM')
    f.waits[1].resolve({ ok: true })
    await until(() => (f.groups.machines.jobs.jobs.get(start.id)?.ended))
    assert.ok(f.events.some((e) => e.type === 'machine-job' && e.data.job.id === start.id && e.data.job.outcome === 'succeeded'))
  } finally { f.close() }
})
