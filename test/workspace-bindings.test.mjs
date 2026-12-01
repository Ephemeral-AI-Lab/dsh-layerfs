// Workspace bindings (docs/specs/workspace-bindings.md): the host's binding
// events in `layerfs/bindings.jsonl`, the events made from agent receipts, the
// receipt target, and the fold that must equal the session's `Binding`.
//   node --test test/workspace-bindings.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Context } from '@deepseek-ai/cordis'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-workspace-bindings-'))
await build({
  absWorkingDir: root,
  stdin: {
    contents: [
      "export * from './src/host/sessions/service.ts'",
      "export { initialState } from './src/host/sessions/state.ts'",
      "export * as bindings from './src/shared/bindings.ts'",
      "export * as tracing from './src/host/layerfs/tracing.ts'",
      "export * as persistence from './src/host/session-persistence.ts'",
    ].join('\n'),
    resolveDir: root,
    loader: 'ts',
  },
  outfile: join(out, 'bindings.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24', external: ['@deepseek-ai/*'], logLevel: 'warning',
})
const S = await import(pathToFileURL(join(out, 'bindings.mjs')).href)
const B = S.bindings
test.after(() => rmSync(out, { recursive: true, force: true }))

class Refusal extends Error { constructor(code, message = code) { super(message); this.code = code } }
const hex = (c) => c.repeat(66)

/** An in-memory persistence: receipts and binding events by session. */
function memoryPersistence() {
  const events = new Map(), receipts = []
  return {
    events, receipts,
    recordInvocation: async (row) => { receipts.push(row) },
    updateSidecar: async () => {},
    recordBindingEvent: async (event) => {
      const list = events.get(event.sessionId) ?? []
      if (list.some((e) => e.id === event.id)) return false
      list.push(event); events.set(event.sessionId, list); return true
    },
    readBindingEvents: async (id) => events.get(id) ?? [],
  }
}

/** A LayerfsSessions over an in-memory state, a fake lfs and a memory persistence, without cordis. */
function service(lfs) {
  const s = Object.create(S.LayerfsSessions.prototype)
  const persistence = memoryPersistence()
  const dir = mkdtempSync(join(tmpdir(), 'dsh-bindings-'))
  const ctx = {
    layerfs: { state: dir, lfs, emit: () => {}, ensureHostDaemon: async () => {} },
    sessions: { get: () => undefined },
    workingDirectory: { get: () => dir, set: async () => {} },
    logger: () => ({ warn() {}, info() {} }),
    get: (name) => name === 'sessionPersistence' ? persistence : undefined,
  }
  let value = S.initialState()
  Object.defineProperty(s, 'ctx', { value: ctx })
  Object.defineProperty(s, 'state', { value: { read: () => value, update(fn) { const d = structuredClone(value); value = fn(d) ?? d; return value } } })
  for (const field of ['lanes', 'storeHealth', 'serverChecked']) Object.defineProperty(s, field, { value: new Map() })
  return { s, persistence, state: () => value, close: () => rmSync(dir, { recursive: true, force: true }) }
}

/** A LayerFS that keeps one Sandbox's Workspaces: mounts, unmounts, forks and saves answer as 2.0 does. */
function fakeLayerfs() {
  const sandboxes = new Map()
  const calls = []
  let n = 0
  const lfs = {
    project: { get: async () => ({ store: 'st', engine: 'sqlite', machine: 'macos-host', state: 'ready' }) },
    branch: { fork: async (project, branch, from, o) => { calls.push(['fork', branch, from, o?.at ?? null]); return { commit: hex('f') } } },
    sandbox: {
      get: async (name) => { const box = sandboxes.get(name); if (!box) throw new Refusal('NotFound'); return { sandbox: name, state: 'ready', workspaces: [...box.values()] } },
      // `sandbox create <name>` (layout 4) or the earlier `sandbox create <project> <name>`
      create: async (...args) => { const name = typeof args[1] === 'string' ? args[1] : args[0]; calls.push(['create', name]); sandboxes.set(name, new Map()); return { ok: true } },
      remove: async (name) => { calls.push(['remove', name]); sandboxes.delete(name); return { ok: true } },
    },
    workspace: {
      mount: async (sandbox, branch, o) => {
        const handle = `${sandbox}:${o.name}`
        sandboxes.get(sandbox).set(handle, { workspace: handle, branch, path: `/mnt/${o.name}` })
        calls.push(['mount', handle, branch])
        return { workspace: handle, path: `/mnt/${o.name}`, commit: hex(String(++n % 10)), id: `ws-${n}` }
      },
      unmount: async (handle) => { const box = sandboxes.get(handle.split(':')[0]); box?.delete(handle); calls.push(['unmount', handle]); return { ok: true } },
      status: async () => ({ changes_count: 0 }),
      commit: async () => ({ commit: hex('c'), unchanged: true }),
    },
  }
  return { lfs, sandboxes, calls }
}

const agentOf = (id, dir) => ({ id, session: { id, header: { id, cwd: dir }, snapshotEvents: () => [], seq: 0, append: () => {} } })

/** What `Binding` and the fold must agree on. */
const pick = (b) => ({ project: b.project, branch: b.branch, sandbox: b.sandbox, ws: b.ws, machine: b.machine, base: b.base ?? undefined, state: b.state })
const assertFold = (f, id, step) => {
  const binding = f.state().sessions[id]
  const fold = B.foldOwn(f.persistence.events.get(id) ?? [])
  assert.deepEqual(pick({ ...fold, base: fold.base ?? undefined }), pick(binding), `the fold equals Binding after ${step}`)
}

test('the fold of the events equals Binding for the own Workspace across bind, mount, remount, restore and close', async () => {
  const fake = fakeLayerfs()
  const f = service(fake.lfs)
  try {
    f.state().pending.n1 = { project: 'st/app' }
    const agent = agentOf('n1', f.s.ctx.layerfs.state)
    // bind + first mount
    await f.s.ensureBound(agent)
    assertFold(f, 'n1', 'the first activation')
    const first = f.persistence.events.get('n1')
    assert.deepEqual(first.map((e) => e.kind), ['fork', 'mount', 'bind'])
    assert.ok(first.every((e) => e.own === true && e.by.origin === 'host' && /^h:/.test(e.id)))
    const mount = first[1]
    assert.deepEqual(mount.place, { kind: 'sandbox', machine: 'macos-host', sandbox: 'dsh-n1' })
    assert.deepEqual(mount.workspace, { handle: 'dsh-n1:main', id: 'ws-1', name: 'main' }, 'the Workspace id from the mount answer; no path for a Sandbox mount')
    assert.equal(mount.receipt, undefined, 'an untraced fake call names no receipt')
    assert.equal(first[0].from.branch, 'main')
    // remount: execution was interrupted, and the Sandbox still holds the Workspace on another Branch
    f.state().sessions.n1 = { ...f.state().sessions.n1, state: 'closed', executionState: 'interrupted', ws: undefined, mount: undefined }
    fake.sandboxes.get('dsh-n1').get('dsh-n1:main').branch = 'elsewhere'
    await f.s.ensureBound(agent)
    assertFold(f, 'n1', 'a remount')
    assert.deepEqual(f.persistence.events.get('n1').slice(3).map((e) => [e.kind, e.reason]), [['unmount', 'remount'], ['mount', undefined], ['bind', undefined]])
    // restore
    f.state().checkpoints.n1.push({ kind: 'turn', turn: 1, seq: 1, endSeq: 2, commit: hex('7'), branch: f.state().sessions.n1.branch, changed: 1, message: 't1', at: 1 })
    await f.s.restore('n1', hex('7'))
    assertFold(f, 'n1', 'a restore')
    const restore = f.persistence.events.get('n1').slice(6)
    assert.deepEqual(restore.map((e) => [e.kind, e.reason]), [['fork', undefined], ['rebind', undefined], ['unmount', 'restore'], ['mount', undefined]])
    assert.equal(restore[1].branch, 'dsh.n1.r1')
    assert.deepEqual(restore[1].from, { branch: 'dsh.n1', commit: hex('7') })
    // close
    await f.s.close('n1', 'idle')
    assertFold(f, 'n1', 'a close')
    assert.deepEqual(f.persistence.events.get('n1').slice(10).map((e) => [e.kind, e.reason]), [['unmount', 'idle'], ['close', 'idle']])
    // the Workspace folds as mounted until the close's unmount, on its Sandbox
    const ws = B.foldWorkspaces(f.persistence.events.get('n1'))
    assert.equal(ws.length, 3)
    assert.deepEqual(ws.map((w) => w.reason), ['remount', 'restore', 'idle'])
    assert.equal(B.foldWorkspaces(f.persistence.events.get('n1'), Infinity, { open: true }).length, 0)
  } finally { f.close() }
})

test('a refused mount adds no event, except the one that fails the binding', async () => {
  const fake = fakeLayerfs()
  const f = service(fake.lfs)
  try {
    f.state().pending.n2 = { project: 'st/app' }
    const agent = agentOf('n2', f.s.ctx.layerfs.state)
    await f.s.ensureBound(agent)
    const before = f.persistence.events.get('n2').length
    // a refused agent mount is only a receipt
    assert.equal(B.eventFromReceipt({ id: 'x', sessionId: 'n2', origin: 'tool', operation: 'workspace.mount', outcome: 'refusal', argv: ['workspace', 'mount', 'st/app', 'w', '--host'] }, { hostMachine: 'macos-host' }), undefined)
    // a restore whose mount fails leaves the binding failed: one failed unmount records it
    f.state().checkpoints.n2.push({ kind: 'turn', turn: 1, seq: 1, endSeq: 2, commit: hex('8'), branch: 'dsh.n2', changed: 1, message: 't1', at: 1 })
    fake.lfs.workspace.mount = async () => { throw new Refusal('Unavailable', 'worker gone') }
    await assert.rejects(f.s.restore('n2', hex('8')))
    const added = f.persistence.events.get('n2').slice(before)
    assert.deepEqual(added.map((e) => [e.kind, e.reason, e.outcome, e.code]), [['fork', undefined, 'ok', undefined], ['rebind', undefined, undefined, undefined], ['unmount', 'restore', 'ok', undefined], ['unmount', 'failed', 'refused', 'Unavailable']])
    assertFold(f, 'n2', 'a failed mount')
    assert.equal(f.state().sessions.n2.state, 'failed')
  } finally { f.close() }
})

test('a subagent sharing its parent\'s Workspace records a bind via the parent and no mount', async () => {
  const fake = fakeLayerfs()
  const f = service(fake.lfs)
  try {
    f.state().pending.p = { project: 'st/app' }
    await f.s.ensureBound(agentOf('p', f.s.ctx.layerfs.state))
    const child = agentOf('kid', f.s.ctx.layerfs.state)
    child.session.header = { id: 'kid', origin: 'subagent', parentSession: 'p', cwd: f.s.ctx.layerfs.state }
    await f.s.ensureBound(child)
    const [bind] = f.persistence.events.get('kid')
    assert.equal(f.persistence.events.get('kid').length, 1)
    assert.equal(bind.kind, 'bind'); assert.equal(bind.via, 'p'); assert.equal(bind.own, undefined)
    assert.equal(bind.workspace.handle, 'dsh-p:main')
    // the views read the tree's events in time order
    const tree = await f.s.treeBindingEvents('p')
    assert.deepEqual(tree.map((e) => e.sessionId), [...f.persistence.events.get('p').map(() => 'p'), 'kid'])
  } finally { f.close() }
})

test('events made from agent receipts: Workspace and place from the stored answer, else the words; id r:<receipt>', () => {
  const receipt = (operation, argv, extra = {}) => ({ id: 'abcd1234.ff', sessionId: 's', origin: 'tool', operation, outcome: 'success', at: 100, turn: 2, toolCallId: 'bash-1', argv, ...extra })
  const host = B.eventFromReceipt(receipt('workspace.mount', ['workspace', 'mount', 'st/app', 'feature', '--host', '--path', '<local path>']), {
    hostMachine: 'macos-host', answer: { workspace: 'host:feature', path: '/Users/me/w', id: 'ws-9', commit: hex('a') },
  })
  assert.deepEqual(host, {
    v: 1, id: 'r:abcd1234.ff', at: 100, sessionId: 's', by: { origin: 'tool', turn: 2, toolCallId: 'bash-1' }, receipt: 'abcd1234.ff', outcome: 'ok', kind: 'mount',
    project: 'st/app', branch: 'feature', base: hex('a'), workspace: { handle: 'host:feature', id: 'ws-9', name: 'feature', path: '/Users/me/w' }, place: { kind: 'host', machine: 'macos-host', sandbox: 'host' },
  })
  // no answer kept: the words; the Sandbox's machine from the host's kept read; no id, no base, no path
  const boxed = B.eventFromReceipt(receipt('workspace.mount', ['workspace', 'mount', 'st/app', 'feature', '--sandbox', 'box', '--name', 'w2']), { hostMachine: 'macos-host', machineOf: (s) => s === 'box' ? 'lima1' : undefined })
  assert.deepEqual(boxed.workspace, { handle: 'box:w2', name: 'w2' })
  assert.deepEqual(boxed.place, { kind: 'sandbox', sandbox: 'box', machine: 'lima1' })
  assert.equal('base' in boxed, false)
  // the name defaults to the Branch's
  assert.equal(B.eventFromReceipt(receipt('workspace.mount', ['workspace', 'mount', 'st/app', 'feature', '--sandbox', 'box']), { hostMachine: 'macos-host' }).workspace.handle, 'box:feature')
  // a Sandbox LayerFS no longer knew: no machine, never guessed
  assert.deepEqual(B.eventFromReceipt(receipt('workspace.mount', ['workspace', 'mount', 'st/app', 'f', '--sandbox', 'gone']), { hostMachine: 'macos-host', machineOf: () => undefined }).place, { kind: 'sandbox', sandbox: 'gone' })
  const unmount = B.eventFromReceipt(receipt('workspace.unmount', ['workspace', 'unmount', 'host:feature']), { hostMachine: 'macos-host' })
  assert.equal(unmount.kind, 'unmount'); assert.deepEqual(unmount.place, { kind: 'host', machine: 'macos-host', sandbox: 'host' })
  const fork = B.eventFromReceipt(receipt('branch.fork', ['branch', 'fork', 'st/app', 'feature', 'dsh.s', '--at', hex('b')]), { hostMachine: 'macos-host', answer: { commit: hex('b') } })
  assert.deepEqual([fork.kind, fork.project, fork.branch, fork.from, fork.base], ['fork', 'st/app', 'feature', { branch: 'dsh.s', commit: hex('b') }, hex('b')])
  assert.equal(B.eventFromReceipt(receipt('workspace.exec', ['workspace', 'exec', 'host:feature', '<9 bytes>']), { hostMachine: 'macos-host' }), undefined)
  // a cut or --text answer is no answer
  assert.equal(B.answerOf({ stdout: '{"workspace":"x:y"', truncated: { stdout: true } }), undefined)
  assert.deepEqual(B.answerOf({ stdout: '{"workspace":"x:y"}\n' }), { workspace: 'x:y' })
})

test('the receipt target: from the words, from the trace context\'s Workspace, and from the latest mount before the call', () => {
  const T = (op, argv, ws) => B.targetOfCall(op, argv, ws, 'macos-host')
  assert.deepEqual(T('workspace.exec', ['workspace', 'exec', 'box:w', '<4 bytes>']), { workspace: 'box:w', place: { kind: 'sandbox', sandbox: 'box' } })
  assert.deepEqual(T('workspace.exec', ['workspace', 'exec', '<redacted>', '<4 bytes>'], 'dsh-a:main'), { workspace: 'dsh-a:main', place: { kind: 'sandbox', sandbox: 'dsh-a' } })
  assert.deepEqual(T('workspace.commit', ['workspace', 'commit', 'host:f']), { workspace: 'host:f', place: { kind: 'host', machine: 'macos-host', sandbox: 'host' } })
  assert.deepEqual(T('sandbox.create', ['sandbox', 'create', 'box', '--machine', 'lima1']), { place: { kind: 'sandbox', sandbox: 'box', machine: 'lima1' } })
  assert.deepEqual(T('branch.merge', ['branch', 'merge', 'st/app', 'feature']), { project: 'st/app', branch: 'feature' })
  assert.deepEqual(T('file.write', ['file', 'write', 'st/app', 'feature', '/a', '<3 bytes>']), { project: 'st/app', branch: 'feature' })
  assert.equal(T('home.get', ['home', 'get']), undefined, 'unknown: left out')
  // the tracing writers fill it once
  const line = { v: 1, at: 50, ms: 1, client: 'cli', argv: ['workspace', 'exec', 'box:w', '<4 bytes>'], outcome: 'ok', tag: 'dsh:s:ab.cd' }
  assert.deepEqual(S.tracing.receiptFromLine(line, { origin: 'tool', sessionId: 's', project: 'st/app' }, 'ab.cd').target, { workspace: 'box:w', place: { kind: 'sandbox', sandbox: 'box' } })
  // completion: the latest mount of the handle at or before the call
  const mount = (id, at, branch, wsId, machine) => ({ v: 1, id, at, sessionId: 's', kind: 'mount', by: { origin: 'tool' }, project: 'st/app', branch, workspace: { handle: 'box:w', id: wsId, name: 'w' }, place: { kind: 'sandbox', sandbox: 'box', machine } })
  const events = [mount('r:1', 10, 'one', 'ws-1', 'lima1'), { v: 1, id: 'r:2', at: 20, sessionId: 's', kind: 'unmount', by: { origin: 'tool' }, workspace: { handle: 'box:w', name: 'w' } }, mount('r:3', 30, 'two', 'ws-2', 'lima1')]
  const base = { workspace: 'box:w', place: { kind: 'sandbox', sandbox: 'box' } }
  assert.deepEqual(B.completeTarget(base, events, 15), { workspace: 'box:w', workspaceId: 'ws-1', place: { kind: 'sandbox', sandbox: 'box', machine: 'lima1' }, project: 'st/app', branch: 'one' })
  assert.deepEqual(B.completeTarget(base, events, 35).workspaceId, 'ws-2', 'a reused handle joins the mount made before the call')
  assert.deepEqual(B.completeTarget(base, events, 5), base, 'before any mount: as the words said')
  assert.deepEqual(B.completeTarget({ place: { kind: 'sandbox', sandbox: 'box' } }, events, 40), { place: { kind: 'sandbox', sandbox: 'box', machine: 'lima1' } })
  // a mount makes a new Workspace: it never takes an earlier mount's id, only its Sandbox's machine
  assert.deepEqual(B.completeTarget(base, events, 35, 'workspace.mount'), { workspace: 'box:w', place: { kind: 'sandbox', sandbox: 'box', machine: 'lima1' } })
})

/** The real persistence row over a temporary project-session home. */
async function persistenceFixture() {
  const dir = mkdtempSync(join(root, '.dev-test-bindings-'))
  const ctx = new Context()
  const info = (key) => ({ project: key, store: key.split('/')[0], engine: 'sqlite', machine: 'macos-host', created_at: '1970-01-01T00:00:00.100Z' })
  const branches = ['main']
  ctx.provide('layerfs', { state: join(dir, 'plugin'), projectSessionHome: join(dir, 'project-home'), home: join(dir, 'layerfs', 'home'), lfs: {
    project: { list: async () => ({ items: [info('store/project')] }), get: async (key) => info(key) },
    branch: { list: async (_, o = {}) => ({ items: branches.filter((name) => !o.prefix || name.startsWith(o.prefix)).map((branch) => ({ branch })) }), fork: async (_, name) => { if (!branches.includes(name)) branches.push(name); return { commit: hex('a') } } },
    store: { get: async () => ({ state: 'ready' }) },
  } })
  const fork = ctx.plugin(S.persistence, { root: join(dir, 'normal') })
  await fork.await()
  const p = ctx.get('sessionPersistence')
  const log = await p.create({ version: 4, id: 'proj', createdAt: 1, cwd: '/x', isSeeded: false })
  await log.flush()
  await p.migrateProject('proj', 'store/project')
  const file = join(dirname((await p.stat('proj')).location.path), 'layerfs', 'bindings.jsonl')
  return { p, file, log, close: async () => { await log.close(); await fork.dispose(); rmSync(dir, { recursive: true, force: true }) } }
}

test('bindings.jsonl: one append per event beside calls.jsonl, an event from a receipt is idempotent across a rebuild, capped behind a marker', async () => {
  const f = await persistenceFixture()
  try {
    const receipt = { id: 'sc.1', sessionId: 'proj', origin: 'tool', operation: 'workspace.mount', outcome: 'success', at: 5, argv: ['workspace', 'mount', 'store/project', 'w', '--host'] }
    const event = B.eventFromReceipt(receipt, { hostMachine: 'macos-host', answer: { workspace: 'host:w', path: '/tmp/w' } })
    assert.equal(await f.p.recordBindingEvent(event), true)
    // a rebuild from the log makes the same event again: a no-op
    assert.equal(await f.p.recordBindingEvent(B.eventFromReceipt(receipt, { hostMachine: 'macos-host' })), false)
    assert.equal(readFileSync(f.file, 'utf8').trim().split('\n').length, 1)
    // the receipt recorded after it gets its target completed from that mount
    await f.p.recordInvocation({ ...receipt, id: 'sc.2', operation: 'workspace.exec', at: 6, argv: ['workspace', 'exec', 'host:w', '<2 bytes>'], target: { workspace: 'host:w', place: { kind: 'host', machine: 'macos-host', sandbox: 'host' } } })
    const [stored] = (await f.p.readReceipts('proj')).invocations
    assert.deepEqual(stored.target, { workspace: 'host:w', place: { kind: 'host', machine: 'macos-host', sandbox: 'host' }, project: 'store/project', branch: 'w' })
    // the cap keeps the newest lines behind a marker
    Object.defineProperty(f.p, 'bindingCap', { value: 3, configurable: true })
    for (let i = 0; i < 4; i++) await f.p.recordBindingEvent({ v: 1, id: `h:${i}`, at: 10 + i, sessionId: 'proj', kind: 'close', by: { origin: 'host' } })
    const lines = readFileSync(f.file, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
    assert.equal(lines[0][B.BINDINGS_MARKER].dropped, 2)
    assert.deepEqual((await f.p.readBindingEvents('proj')).map((e) => e.id), ['h:1', 'h:2', 'h:3'])
    // a non-project session keeps none
    assert.equal(await f.p.recordBindingEvent({ ...event, id: 'r:other', sessionId: 'elsewhere' }), false)
  } finally { await f.close() }
})
