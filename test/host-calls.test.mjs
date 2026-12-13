// Host calls (src/host/routes/host-calls.ts, docs/specs/progress-and-stop.md
// §3B, §3C, §4): calls that stay synchronous requests and that LayerFS can't
// stop once they run. A prune of chosen images stops between images: no further
// call starts, the running one's answer is kept, the answer lists what went and
// what was not tried. `--unused` and each class C call (machine update, store
// connect, attach, detach, bucket connect) stop only while they wait their turn:
// the wait is aborted, no process starts, the call ends stopped; once running a
// Stop is 409 Busy and nothing is aborted or signalled.
//   node --test test/host-calls.test.mjs
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { loadRoutes, testHost } from './routes-helper.mjs'

const R = await loadRoutes()
const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-host-calls-'))
after(() => rmSync(out, { recursive: true, force: true }))
await build({ absWorkingDir: root, stdin: { contents: "export * from './src/client/ui/host-call.ts'", resolveDir: root, loader: 'ts' }, outfile: join(out, 'host-call.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24', logLevel: 'warning', packages: 'external' })
const client = await import(pathToFileURL(join(out, 'host-call.mjs')).href)
const src = (p) => readFileSync(join(root, p), 'utf8')
const D = (c) => `sha256:${c.repeat(64)}`
const [A, B, C] = [D('a'), D('b'), D('c')]
const until = async (fn, ms = 5000) => {
  const end = Date.now() + ms
  while (!fn()) { if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 2)) }
}
const entry = (family, call) => ({ family, call, args: [], options: [] })

/**
 * The routes over a fake home whose long calls behave as cli.ts's: each waits
 * its turn (`on_wait`) until the test starts it (`spawn`, then `on_spawn`); an
 * abort of `wait_signal` before that drops it with `Stopped`, nothing committed,
 * and no process.
 */
function routes() {
  const pending = []
  const gate = (name) => (...args) => new Promise((resolve, reject) => {
    const opts = args.at(-1) ?? {}
    const p = { name, args, opts, spawned: false, dropped: false, resolve, reject }
    p.spawn = (pid = 4242) => { p.spawned = true; opts.on_spawn?.(pid) }
    opts.wait_signal?.addEventListener('abort', () => {
      if (p.spawned) return
      p.dropped = true
      reject(Object.assign(new Error('Stopped before it started: it was still waiting its turn'), { code: 'Stopped', detail: { phase: null, committed: false }, transport: 'refusal' }))
    })
    opts.on_wait?.({ lane: 'jobs', running: 4 })
    pending.push(p)
  })
  const lfs = {
    home: { get: async () => ({ state: 'ready', tree: { buckets: [] }, platforms: { host: 'macos', items: [] } }) },
    machine: {
      list: async () => ({ items: [] }), get: async (name) => ({ machine: name, platform: 'docker', state: 'ready' }),
      update: gate('update'), prune: gate('prune'),
    },
    store: {
      list: async () => ({ items: [] }), get: async (name) => ({ store: name, engine: 'postgresql', url: 'postgresql://db.example:5432/shop', user: 'app' }),
      connect: gate('connect'), attach: gate('attach'), detach: gate('detach'), doctor: async () => ({ findings: [] }),
    },
    project: { list: async () => ({ items: [], next_cursor: null }) },
    sandbox: { list: async () => ({ items: [], next_cursor: null }) },
    backup: { connect: gate('bucket'), list: async () => ({ items: [] }) },
  }
  const dir = mkdtempSync(join(tmpdir(), 'dsh-host-calls-'))
  const t = testHost({ lfs, root: dir, home: join(dir, 'home'), discovery: async () => ({ identity: { version: '2.0.0-test' }, calls: [entry('machine', 'list'), entry('machine', 'images'), entry('machine', 'load_image'), entry('machine', 'prune')] }) })
  const groups = R.createGroups(t.host, async () => ({}))
  const kills = []
  groups.machines.jobs.kill = (pid, signal) => kills.push([pid, signal])
  const calls = (id) => t.events.filter((e) => e.type === 'host-call' && e.data.call.id === id).map((e) => e.data.call)
  return { groups, pending, kills, events: t.events, calls, last: (id) => calls(id).at(-1), http: (method, path, body) => R.handle(groups, { method, path, body }), close: () => rmSync(dir, { recursive: true, force: true }) }
}

test('prune stops between images: the running one finishes and its answer is kept; the next never starts', async () => {
  const f = routes()
  try {
    const answer = f.http('POST', '/api/machines/lima1/prune-images', { images: [A, B, C], call: 'c-prune-1' })
    await until(() => f.pending.length === 1)
    assert.deepEqual(f.last('c-prune-1').waiting, { lane: 'jobs', running: 4 }, 'waiting its turn is an event')
    f.pending[0].spawn()
    assert.deepEqual([f.last('c-prune-1').running, f.last('c-prune-1').progress, f.last('c-prune-1').stoppable], [true, { done: 0, total: 3 }, 'between'])
    const asked = await f.http('POST', '/api/host-calls/c-prune-1/stop')
    assert.deepEqual([asked.status, asked.body.stopping], [200, true], 'a Stop while an image is removed (more come after it) is taken')
    assert.equal(f.pending[0].opts.wait_signal.aborted, false, 'the running call is left alone')
    f.pending[0].resolve({ removed: [A], freed_bytes: 100 })
    const ended = await answer
    assert.deepEqual([ended.status, ended.body], [200, { removed: [A], freed: 100, refused: [], stopped: true, untried: [B, C] }])
    assert.equal(f.pending.length, 1, 'no further machine prune started')
    assert.deepEqual([f.last('c-prune-1').outcome, typeof f.last('c-prune-1').ended], ['stopped', 'number'])
    assert.deepEqual(f.kills, [])
    assert.equal((await f.http('POST', '/api/host-calls/c-prune-1/stop')).status, 409, 'an ended call is not stopped again')
  } finally { f.close() }
})

test('prune: a Stop while the next image waits its turn drops it with no process; the last image running is 409 Busy', async () => {
  const f = routes()
  try {
    const answer = f.http('POST', '/api/machines/lima1/prune-images', { images: [A, B, C], call: 'c-prune-2' })
    await until(() => f.pending.length === 1)
    f.pending[0].spawn()
    f.pending[0].resolve({ removed: [A], freed_bytes: 10 })
    await until(() => f.pending.length === 2)
    assert.deepEqual(f.last('c-prune-2').progress, { done: 1, total: 3 })
    assert.equal((await f.http('POST', '/api/host-calls/c-prune-2/stop')).status, 200)
    assert.deepEqual([f.pending[1].dropped, f.pending[1].spawned], [true, false], 'its wait aborted: no process started')
    assert.deepEqual((await answer).body, { removed: [A], freed: 10, refused: [], stopped: true, untried: [B, C] })
    assert.equal(f.pending.length, 2)

    const last = f.http('POST', '/api/machines/lima1/prune-images', { images: [A, B], call: 'c-prune-3' })
    await until(() => f.pending.length === 3)
    f.pending[2].spawn()
    f.pending[2].resolve({ removed: [A], freed_bytes: 1 })
    await until(() => f.pending.length === 4)
    f.pending[3].spawn()
    const busy = await f.http('POST', '/api/host-calls/c-prune-3/stop')
    assert.deepEqual([busy.status, busy.body.code], [409, 'Busy'])
    assert.match(busy.body.message, /One call that LayerFS can't stop; it ends on its own/)
    f.pending[3].resolve({ removed: [B], freed_bytes: 2 })
    assert.deepEqual((await last).body, { removed: [A, B], freed: 3, refused: [], })
    assert.equal(f.last('c-prune-3').outcome, 'succeeded')
  } finally { f.close() }
})

test('prune --unused: stoppable only while it waits its turn', async () => {
  const f = routes()
  try {
    const queued = f.http('POST', '/api/machines/lima1/prune-images', { unused: true, call: 'c-unused-1' })
    await until(() => f.pending.length === 1)
    assert.equal(f.last('c-unused-1').stoppable, 'queued')
    assert.equal((await f.http('POST', '/api/host-calls/c-unused-1/stop')).status, 200)
    assert.deepEqual([f.pending[0].dropped, f.pending[0].spawned], [true, false])
    assert.deepEqual((await queued).body, { removed: [], freed: 0, refused: [], stopped: true, untried: [] })
    assert.equal(f.last('c-unused-1').outcome, 'stopped')

    const running = f.http('POST', '/api/machines/lima1/prune-images', { unused: true, call: 'c-unused-2' })
    await until(() => f.pending.length === 2)
    f.pending[1].spawn()
    const busy = await f.http('POST', '/api/host-calls/c-unused-2/stop')
    assert.deepEqual([busy.status, busy.body.code, busy.body.detail.running], [409, 'Busy', true])
    assert.equal(f.pending[1].opts.wait_signal.aborted, false, 'nothing is aborted once it runs')
    f.pending[1].resolve({ removed: [A, B], freed_bytes: 900 })
    assert.deepEqual((await running).body, { removed: [A, B], freed: 900, refused: [] })
    assert.deepEqual(f.kills, [])
  } finally { f.close() }
})

/** Each class C call: its route, its body (with `call`), the LayerFS call, and what a stopped request answers. */
const CLASS_C = [
  { kind: 'machine-update', call: 'update', path: '/api/machines/docker/update', body: { docker: '/var/run/docker.sock' } },
  { kind: 'store-connect', call: 'connect', path: '/api/stores/postgresql', body: { name: 'pg1', url: 'postgresql://db.example:5432/shop', user: 'app', passwordValue: 'secret' } },
  { kind: 'store-connect', call: 'connect', path: '/api/stores/pg1/connection', body: { user: 'other' } },
  { kind: 'store-attach', call: 'attach', path: '/api/stores/pg1/attach', body: { machines: ['docker'] }, stopped: (answer) => answer.status === 200 && answer.body.stopped === true && answer.body.results[0].error.code === 'Stopped' },
  { kind: 'store-detach', call: 'detach', path: '/api/stores/pg1/detach', body: { machine: 'docker' } },
  { kind: 'bucket-connect', call: 'bucket', path: '/api/buckets', body: { name: 'bk1', url: 'http://minio.example:9000/backups', accessKey: 'AKIA', secretKey: 'shh' } },
]

test('class C: a Stop while the call waits its turn aborts its wait; it ends stopped and no process starts', async () => {
  for (const [i, c] of CLASS_C.entries()) {
    const f = routes()
    try {
      const id = `c-queued-${i}`
      const answer = f.http('POST', c.path, { ...c.body, call: id })
      await until(() => f.pending.length === 1)
      assert.equal(f.pending[0].name, c.call)
      assert.deepEqual(['on_wait', 'on_spawn', 'wait_signal'].map((k) => k in f.pending[0].opts), [true, true, true], `${c.path}: the hooks reach the LayerFS call`)
      assert.deepEqual([f.last(id).kind, f.last(id).stoppable, f.last(id).waiting], [c.kind, 'queued', { lane: 'jobs', running: 4 }])
      const asked = await f.http('POST', `/api/host-calls/${id}/stop`)
      assert.deepEqual([asked.status, asked.body.stopping], [200, true], c.path)
      assert.deepEqual([f.pending[0].opts.wait_signal.aborted, f.pending[0].dropped, f.pending[0].spawned], [true, true, false], `${c.path}: no process`)
      const ended = await answer
      if (c.stopped) assert.ok(c.stopped(ended), `${c.path}: ${JSON.stringify(ended)}`)
      else assert.deepEqual([ended.status, ended.body.code], [409, 'Stopped'], c.path)
      assert.equal(f.last(id).outcome, 'stopped', c.path)
      assert.equal(f.pending.length, 1, `${c.path}: called once`)
      assert.deepEqual(f.kills, [])
    } finally { f.close() }
  }
})

test('class C: once the call runs a Stop is 409 Busy with the reason, nothing is aborted, and it ends as LayerFS answers', async () => {
  for (const [i, c] of CLASS_C.entries()) {
    const f = routes()
    try {
      const id = `c-running-${i}`
      const answer = f.http('POST', c.path, { ...c.body, call: id })
      await until(() => f.pending.length === 1)
      f.pending[0].spawn()
      assert.equal(f.last(id).running, true)
      const busy = await f.http('POST', `/api/host-calls/${id}/stop`)
      assert.deepEqual([busy.status, busy.body.code], [409, 'Busy'], c.path)
      assert.match(busy.body.message, /LayerFS can't stop this check; it ends on its own/)
      assert.equal(f.pending[0].opts.wait_signal.aborted, false, `${c.path}: nothing aborted`)
      f.pending[0].resolve({ outcome: 'connected' })
      const ended = await answer
      assert.equal(ended.status, 200, `${c.path}: ${JSON.stringify(ended.body)}`)
      assert.deepEqual([f.last(id).outcome, f.last(id).stopping], ['succeeded', false])
      assert.deepEqual(f.kills, [])
    } finally { f.close() }
  }
})

test('attach of several machines stops between machines: the ones not tried answer Stopped', async () => {
  const f = routes()
  try {
    const answer = f.http('POST', '/api/stores/pg1/attach', { machines: ['docker', 'lima1', 'lima2'], call: 'c-attach-many' })
    await until(() => f.pending.length === 1)
    f.pending[0].spawn()
    assert.deepEqual([f.last('c-attach-many').stoppable, f.last('c-attach-many').progress], ['between', { done: 0, total: 3 }])
    assert.equal((await f.http('POST', '/api/host-calls/c-attach-many/stop')).status, 200)
    f.pending[0].resolve({ outcome: 'attached', latency_ms: 3 })
    const ended = (await answer).body
    assert.equal(ended.stopped, true)
    assert.deepEqual(ended.results.map((r) => [r.machine, r.ok, r.error?.code ?? null]), [['docker', true, null], ['lima1', false, 'Stopped'], ['lima2', false, 'Stopped']])
    assert.equal(f.pending.length, 1)
  } finally { f.close() }
})

test('a call id is checked before anything runs; one id runs once at a time; GET lists the calls', async () => {
  const f = routes()
  try {
    const bad = await f.http('POST', '/api/machines/docker/update', { docker: '/x', call: 'not an id' })
    assert.deepEqual([bad.status, bad.body.code, f.pending.length], [400, 'InvalidInput', 0])
    const first = f.http('POST', '/api/machines/docker/update', { docker: '/x', call: 'c-twice' })
    await until(() => f.pending.length === 1)
    const again = await f.http('POST', '/api/stores/pg1/detach', { machine: 'docker', call: 'c-twice' })
    assert.deepEqual([again.status, again.body.code, f.pending.length], [409, 'Conflict', 1])
    assert.deepEqual((await f.http('GET', '/api/host-calls')).body.calls.map((c) => [c.id, c.kind, c.subject, c.ended]), [['c-twice', 'machine-update', 'docker', null]])
    assert.equal((await f.http('GET', '/api/host-calls/c-twice')).body.subject, 'docker')
    assert.equal((await f.http('POST', '/api/host-calls/c-none/stop')).status, 404)
    f.pending[0].spawn()
    f.pending[0].resolve({ machine: 'docker' })
    assert.equal((await first).status, 200)
    // a request without `call` passes no hooks, as before
    const plain = f.http('POST', '/api/machines/docker/update', { docker: '/y' })
    await until(() => f.pending.length === 2)
    assert.deepEqual(f.pending[1].opts, { docker: '/y', detail: true })
    f.pending[1].resolve({})
    assert.equal((await plain).status, 200)
  } finally { f.close() }
})

test('no host call is ever signalled: no SIGTERM or kill in the registry or the calls it runs', () => {
  const registry = readFileSync(join(root, 'src/host/routes/host-calls.ts'), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')
  assert.doesNotMatch(registry, /SIGTERM|SIGINT|SIGKILL|\bkill\w*\(/)
  const body = (file, start) => {
    const src = readFileSync(join(root, file), 'utf8')
    const at = src.indexOf(start)
    assert.ok(at >= 0, `${file}: ${start}`)
    const next = src.slice(at + start.length).search(/\n {2}(?:async |private |readonly |get |\/\*\*)/)
    return src.slice(at, next < 0 ? undefined : at + start.length + next)
  }
  for (const [file, start] of [
    ['src/host/routes/machines.ts', 'async pruneImages('], ['src/host/routes/machines.ts', 'async update('],
    ['src/host/routes/storage.ts', 'async connectPostgresql('], ['src/host/routes/storage.ts', 'async updateConnection('],
    ['src/host/routes/storage.ts', 'async attach('], ['src/host/routes/storage.ts', 'async detach('], ['src/host/routes/storage.ts', 'async connectBucket('],
  ]) {
    const text = body(file, start)
    assert.match(text, /this\.calls\.run\(/, `${start} runs as a host call`)
    assert.doesNotMatch(text, /SIGTERM|\bkill\w*\(|\.signal\(/, `${start} never signals its CLI`)
  }
})

test('the client: a call id the host takes, when a Stop is greyed, and which call of a run goes', async () => {
  const id = client.newCallId()
  assert.match(id, /^c-[a-z0-9-]{1,40}$/)
  const f = routes()
  try {
    const answer = f.http('POST', '/api/machines/docker/update', { docker: '/x', call: id })
    await until(() => f.pending.length === 1)
    assert.equal(f.last(id).id, id, 'the host takes the id the page makes')
    f.pending[0].resolve({})
    assert.equal((await answer).status, 200)
  } finally { f.close() }
  const c = (over) => ({ ended: null, running: false, stoppable: 'queued', progress: null, ...over })
  assert.equal(client.hostCallBlocked(null), false, 'no word from the host yet: the Stop is ready')
  assert.equal(client.hostCallBlocked(c({ waiting: { lane: 'jobs', running: 4 } })), false, 'waiting its turn')
  assert.equal(client.hostCallBlocked(c({ running: true })), true, 'one call that runs')
  assert.equal(client.hostCallBlocked(c({ running: true, stoppable: 'between', progress: { done: 1, total: 3 } })), false, 'images still to come')
  assert.equal(client.hostCallBlocked(c({ running: true, stoppable: 'between', progress: { done: 2, total: 3 } })), true, 'the last image runs')
  assert.equal(client.hostCallBlocked(c({ ended: 1 })), true, 'ended while its request goes on (the check after a save)')
  assert.deepEqual(client.callAt({ progress: { done: 1, total: 5 } }), { at: 2, of: 5 })
  assert.deepEqual(client.callAt({ progress: { done: 5, total: 5 } }), { at: 5, of: 5 })
  assert.equal(client.callAt({ progress: { done: 0, total: 1 } }), null)
  assert.equal(client.callAt({ progress: null }), null)
})

test('the client: every view that starts one of these calls sends its id and draws CallProgress, the one bar with its Stop', () => {
  const bar = src('src/client/ui/CallProgress.tsx')
  assert.match(bar, /<ProgressBar /)
  assert.match(bar, /<StopIcon label=\{words\.stop\} blocked=\{hostCallBlocked\(c\) \? words\.cantStop : null\}/)
  assert.match(bar, /onStop=\{\(\) => stopHostCall\(api, id\)\}/)
  assert.doesNotMatch(bar, /role="progressbar"/, 'ProgressBar stays the only progressbar')
  const sites = [
    ['src/client/machines/parts.tsx', /changes: \{ docker, wsl: wsl \|\| undefined, call: hc\.begin\(\) \}/, /<CallProgress api=\{api\} call=\{hc\} step=\{t\('callSaving'\)\}/],
    ['src/client/machines/MachineImages.tsx', /pruneImages\(m\.name, \[id\], hc\.begin\(\)\)/, /<PruneProgress hc=\{hc\} machine=\{m\.name\} \/>/],
    ['src/client/machines/MachineImages.tsx', /pruneImages\(machine\.name, checked, hc\.begin\(\)\)/, /<PruneProgress hc=\{hc\} machine=\{machine\.name\} \/>/],
    ['src/client/storage/PgDialogs.tsx', /'\/api\/stores\/postgresql', \{[^}]*call: hc\.begin\(\) \}/, /step=\{t\('callChecking'\)\} words=\{callWords\(t, t\('callStopConnect', \{ name \}\)\)\}/],
    ['src/client/storage/PgDialogs.tsx', /\/connection`, \{ \.\.\.body, call: hc\.begin\(\) \}/, /words=\{callWords\(t, t\('callStopConnect', \{ name: store \}\)\)\}/],
    ['src/client/storage/PgDialogs.tsx', /attachStore\(api, st, machines\.split\('\\u0000'\), hc\.begin\(\)\)/, /t\('callAttachingOf', at\)/],
    ['src/client/storage/BucketDialogs.tsx', /secretKey: val\('secretKey'\), call: hc\.begin\(\),/, /step=\{t\('callConnectingBucket'\)\}/],
  ]
  for (const [file, sends, draws] of sites) {
    const text = src(file)
    assert.match(text, sends, `${file} sends the call id`)
    assert.match(text, draws, `${file} draws the progress`)
    assert.match(text, /\.finally\(hc\.end\)|finally \{ hc\.end\(\)/, `${file} stops following when the answer comes`)
  }
  for (const file of ['src/client/machines/locale.ts', 'src/client/storage/locale.ts']) {
    const text = src(file)
    for (const key of ['callWaiting', 'callElapsed']) assert.equal(text.match(new RegExp(`\\n  ${key}: `, 'g'))?.length, 2, `${file}: ${key} in en and zh`)
  }
})

// §5 item 3: the fix button's prune and attach, and the setup dialog's attach step
test('the client: a prune or attach fix and the setup dialog\'s attach step send their id and draw CallProgress', () => {
  const action = src('src/client/ui/index.tsx')
  assert.match(action, /const draw = runner\.api \? runner\.callOf\?\.\(steps\[i\]!\) \?\? null : null/)
  assert.match(action, /try \{ await runner\.run\(steps\[i\]!, hc\.begin\(\)\) \} finally \{ hc\.end\(\); setDrawing\(null\) \}/, 'sends the id; stops following when the answer comes')
  assert.match(action, /\{step === 'busy' && drawing \? drawing\(hc\) : null\}/, 'the progress under the button')
  const page = src('src/client/storage/StoragePage.tsx')
  assert.match(page, /try \{ return await fixCall\(api, fix, call\) \}/)
  assert.match(page, /step=\{t\('callRemovingUnused'\)\} words=\{\{ \.\.\.callWords\(t, t\('callStopPrune', \{ machine: fix\.machine \}\)\), cantStop: t\('callCantStopOne'\) \}\}/)
  assert.match(page, /step=\{t\('callAttaching'\)\} words=\{callWords\(t, t\('callStopAttach', \{ name: fix\.store \}\)\)\}/)
  const dialog = src('src/client/projects/setup/ProjectDialog.tsx')
  assert.match(dialog, /const call = step\.id\.startsWith\('attach:'\) \? attachCall\.begin\(\) : undefined/)
  assert.match(dialog, /try \{ await runStep\(api, p, step, setInitJob, call\) \} finally \{ if \(call\) attachCall\.end\(\) \}/)
  assert.match(dialog, /<CallProgress api=\{api\} call=\{call\} step=\{t\('callAttaching'\)\}/)
  assert.match(src('src/client/projects/setup/run.ts'), /\{ machines: \[step\.machine!\], \.\.\.\(call \? \{ call \} : \{\}\) \}/)
  assert.doesNotMatch(src('src/client/projects/setup/run.ts'), /export async function (attachMachines|detachMachine)/, 'no attach or detach that bypasses the host call')
  for (const [file, keys] of [['src/client/storage/locale.ts', ['callRemovingUnused', 'callStopPrune', 'callCantStopOne']], ['src/client/projects/setup/locale.ts', ['callAttaching', 'callStopAttach', 'callWaiting', 'callStopping', 'callCantStop', 'callElapsed']]]) {
    const text = src(file)
    for (const key of keys) assert.equal(text.match(new RegExp(`[\\n ]${key}: `, 'g'))?.length, 2, `${file}: ${key} in en and zh`)
  }
})
