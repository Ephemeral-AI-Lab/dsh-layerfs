// sandbox.get's monitoring fields (layerfs-project#178 "Fields"): the host's
// answer (routes/projects.ts) and the Sandbox page's model
// (src/client/machines/model.ts). Fields are read by presence: an older
// worker's answer keeps the old behaviour.
//   node --test test/inspect-fields.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { loadRoutes, testHost } from './routes-helper.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = mkdtempSync(join(root, 'lib', '.test-inspect-fields-'))
await build({
  absWorkingDir: root,
  stdin: { contents: "export { SANDBOX_CAPACITY, alsoRunning, runnerOf, runningSummary, workspaceCapacity, workspaceMemory, workspaceUse, fullStoreOf } from './src/client/machines/model.ts'", resolveDir: root, loader: 'ts' },
  outfile: join(out, 'model.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24', external: ['@deepseek-ai/*'], logLevel: 'warning',
})
const M = await import(pathToFileURL(join(out, 'model.mjs')).href)
const R = await loadRoutes()
test.after(() => rmSync(out, { recursive: true, force: true }))

// 2.0 `sandbox get --detail [--with stats]`: Workspaces `{ workspace, branch, path, commands }`, their overlay and usage in `stats.workspaces`
const item = (n, more = {}) => ({ workspace: `sb:w${n}`, branch: `b${n}`, path: `/run/workspaces/${n}`, ...more })
const record = (workspaces, more = {}) => ({ sandbox: 'sb', project: 's/p', machine: 'macos-host', workspaces, ...more })
const iso = (ms) => new Date(ms).toISOString()

function routes(answer, { labelTags, own = [] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-fields-'))
  const lfs = { sandbox: { get: async () => answer } }
  const { host } = testHost({ lfs, root: dir, home: dir, discovery: async () => ({ identity: {}, calls: [] }) })
  if (labelTags) host.labelTags = labelTags
  const groups = R.createGroups(host, async () => ({}))
  // what the router wires from commands.ts, with a chosen set of own exec ids
  groups.projects.ownExec = (ws, id) => own.includes(`${ws} ${id}`)
  return { groups, done: () => rmSync(dir, { recursive: true, force: true }) }
}
const get = async (groups, name = 'sb') => (await R.handle(groups, { method: 'GET', path: `/api/sandboxes/${name}` })).body

test('host: an older answer has none of the fields (absent stays absent)', async () => {
  const { groups, done } = routes(record([item(1)]))
  try {
    const info = await get(groups)
    assert.equal('workspaceCapacity' in info, false)
    assert.equal('running' in info.workspaces[0], false)
    assert.equal('overlayBytes' in info.workspaces[0], false)
  } finally { done() }
})

test('host: a Workspace on a fork with no Commit of its own has its Layer as base, as `workspace status` names it', async () => {
  const { groups, done } = routes(record([item(1, { commit: null, base_layer: 'L1' }), item(2, { commit: 'C2', base_layer: 'L2' }), item(3)]))
  try {
    const [fork, saved, older] = (await get(groups)).workspaces
    assert.deepEqual([fork.base, fork.baseLayer], ['L1', 'L1'], 'commit null: the base Layer lists its saved files')
    assert.deepEqual([saved.base, saved.baseLayer], ['C2', 'L2'], 'a base Commit wins')
    assert.deepEqual([older.base, older.baseLayer], [null, null], 'neither named: no base')
  } finally { done() }
})

test('host: workspace_capacity, running (oldest first, own marked by exact exec id, sessions labelled) and overlay_bytes', async () => {
  const tag = 'call_1:rcpt-1'
  const answer = record([
    item(1, { commands: [
      { exec: 'x-late', started_at: iso(1763290000500), tag: null, program: 'npm' },
      { exec: 'dsh-own', started_at: iso(1763290000100), tag: 'host.view:host-1', caller: 'dsh_sess-other', program: 'ls' },
      { exec: 'dsh-lookalike', started_at: iso(1763290000300), tag, caller: 'dsh_sess-1234abcd', program: 'sleep' },
      { started_at: iso(5), program: 'no-id' },
    ] }),
    item(2),
    item(3, { running: [] }),
  ], { workspace_capacity: 16, stats: { workspaces: [{ workspace: 'sb:w1', overlay_bytes: 81920 }, { workspace: 'sb:w2', overlay_bytes: null }] } })
  const asked = []
  const { groups, done } = routes(answer, { own: ['sb:w1 dsh-own'], labelTags: async (commands) => { asked.push(...commands.map((c) => `${c.caller} ${c.tag}`)); return { [tag]: { sessionId: 'sess-1234abcd', match: 'tag', title: 'Build the shop', turn: 3 } } } })
  try {
    const info = await get(groups)
    assert.equal(info.workspaceCapacity, 16)
    const [a, b, c] = info.workspaces
    assert.deepEqual(a.running.map((r) => r.execId), ['dsh-own', 'dsh-lookalike', 'x-late'])
    // own is the exact id this host started, never the `dsh-` prefix
    assert.deepEqual(a.running.map((r) => r.own), [true, false, false])
    assert.deepEqual(a.running[1].session, { sessionId: 'sess-1234abcd', match: 'tag', title: 'Build the shop', turn: 3 })
    assert.equal(a.running[0].session, undefined)
    assert.deepEqual(a.running[2], { execId: 'x-late', started: 1763290000500, tag: null, caller: null, program: 'npm', own: false })
    assert.equal(a.running[1].caller, 'dsh_sess-1234abcd', 'the caller LayerFS recorded')
    assert.equal(a.overlayBytes, 81920)
    assert.equal('running' in b, false, 'no commands listed: absent')
    assert.equal(b.overlayBytes, null)
    assert.deepEqual(c.running, [])
    assert.equal(c.overlayBytes, null, 'stats read, the Workspace not in them: not observed')
    assert.deepEqual(asked.sort(), ['dsh_sess-other host.view:host-1', `dsh_sess-1234abcd ${tag}`].sort())
  } finally { done() }
})

test('host: a Workspace\'s own usage (its ws-<id> cgroup), by presence', async () => {
  const answer = record([item(1), item(2), item(3)], { stats: { workspaces: [
    { workspace: 'sb:w1', usage: { cpu_ms: 2500, memory_bytes: 52428800, memory_peak_bytes: 104857600, pid_count: 3 } },
    { workspace: 'sb:w2', usage: null, usage_reason: 'not_observed' },
  ] } })
  const { groups, done } = routes(answer)
  try {
    const [a, b, c] = (await get(groups)).workspaces
    assert.deepEqual(a.usage, { cpuUsec: 2500000, memoryCurrent: 52428800, memoryPeak: 104857600, pids: 3 })
    assert.equal('usageReason' in a, false)
    assert.equal(b.usage, null)
    assert.equal(b.usageReason, 'not_observed')
    // a Workspace the stats do not list: null (not observed), never a zero
    assert.equal(c.usage, null)
    assert.equal('usageReason' in c, false)
  } finally { done() }
})

test('host: a label that fails leaves the answer whole', async () => {
  const { groups, done } = routes(record([item(1, { commands: [{ exec: 'e1', started_at: iso(1), tag: 'dsh:s:r', program: 'sleep' }] })]), { labelTags: async () => { throw new Error('no sessions service') } })
  try {
    const info = await get(groups)
    assert.equal(info.workspaces[0].running[0].program, 'sleep')
    assert.equal(info.workspaces[0].running[0].session, undefined)
  } finally { done() }
})

test('host: commands.started knows the exact ids this host ran in a Workspace', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-fields-'))
  let release
  // 2.0: the start event (`--progress`) names the LayerFS exec id
  const lfs = { workspace: { exec: (_ws, _command, o) => { o.on_progress?.({ exec: 'exec-a1' }); return new Promise((resolve) => { release = resolve }) } } }
  const { host, events } = testHost({ lfs, root: dir, home: dir, discovery: async () => ({ identity: {}, calls: [] }) })
  const groups = R.createGroups(host, async () => ({}))
  try {
    const entry = groups.commands.start('sb:w1', { command: 'sleep 5' })
    assert.equal(groups.commands.started('sb:w1', 'exec-a1'), true)
    assert.equal(groups.commands.started('sb:w2', 'exec-a1'), false)
    assert.equal(groups.commands.started('sb:w1', entry.id), false, 'the host\'s own id is not LayerFS\'s exec id')
    // a start is published too, so pages read sandbox.get again
    assert.deepEqual(events.filter((e) => e.type === 'sandbox-command').map((e) => e.data.state), ['running'])
    release({ exit_code: 0, stdout: '', stderr: '', exec: 'exec-a1' })
    await new Promise((r) => setTimeout(r, 20))
    assert.equal(groups.commands.started('sb:w1', 'exec-a1'), true, 'still known from the kept log')
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('model: capacity falls back to 16 only when sandbox.get does not say', () => {
  assert.equal(M.workspaceCapacity({ workspaceCapacity: 8 }), 8)
  assert.equal(M.workspaceCapacity({}), M.SANDBOX_CAPACITY)
  assert.equal(M.workspaceCapacity(null), 16)
  assert.equal(M.workspaceCapacity({ workspaceCapacity: 0 }), 16)
})

test('model: records layout 4 counts the limit per Store daemon; a Sandbox is full only when every daemon is and no daemon slot is free', () => {
  const d = (store, mounted, workspaces = 16, ended = false) => ({ store, workspaces, mounted, started: true, ended, message: null })
  const slots = (vacant) => ({ admission: { pool_vacant: vacant, pool_running: 3, reserved_vacant: 0, reserved_running: 0 } })
  const ld = { workspaceCapacity: 16, daemons: [d('ld1', 16), d('ld2', 4), d('ld3', 4)], daemonCapacity: slots(7), workspaces: [] }
  const use = M.workspaceUse(ld, 24)
  assert.equal(use.perStore, true)
  assert.equal(use.share, 1, 'the fullest daemon')
  assert.equal(use.full, false, 'ld2 and ld3 have room')
  assert.deepEqual(use.stores.map((r) => [r.store, r.mounted, r.full]), [['ld1', 16, true], ['ld2', 4, false], ['ld3', 4, false]])
  assert.equal(M.fullStoreOf(use, 'ld1/app1')?.store, 'ld1')
  assert.equal(M.fullStoreOf(use, 'ld2/app1'), null)
  assert.equal(M.fullStoreOf(use, null), null)
  assert.equal(M.workspaceUse({ ...ld, daemons: [d('ld1', 16), d('ld2', 16)], daemonCapacity: slots(0) }, 32).full, true, 'all full, no daemon slot for another Store')
  assert.equal(M.workspaceUse({ ...ld, daemons: [d('ld1', 16), d('ld2', 16)], daemonCapacity: slots(2) }, 32).full, false, 'another Store can start a daemon')
  assert.equal(M.workspaceUse({ ...ld, daemons: [d('ld1', 16, 16, true)], daemonCapacity: slots(0) }, 0).full, false, 'an ended daemon starts again')
  // mounted unknown: the Workspaces from that Store
  const counted = M.workspaceUse({ workspaceCapacity: 2, daemons: [{ store: 's', workspaces: null, mounted: null, started: true, ended: false, message: null }], workspaces: [{ project: 's/a' }, { project: 's/b' }, { project: 't/c' }] }, 3)
  assert.deepEqual(counted.stores.map((r) => [r.mounted, r.max, r.full]), [[2, 2, true]])
  // an earlier build: one K for the whole Sandbox
  assert.deepEqual(M.workspaceUse({ workspaceCapacity: 16 }, 16), { perStore: false, capacity: 16, share: 1, full: true, stores: [] })
  assert.equal(M.workspaceUse(null, 3).full, false)
})

test('model: "also running" leaves out own commands by exact id; absent and null show nothing', () => {
  const running = [
    { execId: 'dsh-aaaa', started: 1, tag: null, program: 'sleep', own: true },
    { execId: 'dsh-bbbb', started: 2, tag: null, program: 'make', own: false },
    { execId: 'x-1', started: 3, tag: 'dsh:s1:r1', program: 'npm', own: false },
  ]
  assert.deepEqual(M.alsoRunning({ running }).map((r) => r.execId), ['dsh-bbbb', 'x-1'])
  assert.deepEqual(M.alsoRunning({ running }, new Set(['x-1'])).map((r) => r.execId), ['dsh-bbbb'])
  assert.deepEqual(M.alsoRunning({}), [])
  assert.deepEqual(M.alsoRunning({ running: null }), [])
})

test('model: a Workspace\'s memory chip is what programs hold; file cache is apart', () => {
  // the build of the screenshot: 8.5 GB charged, 7.9 GB of it file cache
  assert.deepEqual(M.workspaceMemory({ memoryCurrent: 8_500, memoryFile: 7_900 }), { programs: 600, cache: 7_900 })
  // a build before memory_file_bytes: everything counts as programs
  assert.deepEqual(M.workspaceMemory({ memoryCurrent: 500 }), { programs: 500, cache: null })
  assert.deepEqual(M.workspaceMemory({ memoryCurrent: 500, memoryFile: null }), { programs: 500, cache: null })
  // two reads a moment apart never show a negative figure
  assert.deepEqual(M.workspaceMemory({ memoryCurrent: 100, memoryFile: 130 }), { programs: 0, cache: 100 })
  assert.equal(M.workspaceMemory({ memoryCurrent: null, memoryFile: 10 }), null)
  assert.equal(M.workspaceMemory(null), null)
  assert.equal(M.workspaceMemory(undefined), null)
})

test('model: the toolbar summary counts all running and those by another client, and names the Workspace to show', () => {
  const ws = (id, running) => ({ ws: id, running })
  assert.deepEqual(M.runningSummary([ws('a', []), ws('b', undefined), ws('c', null)]), { running: 0, others: 0, first: null })
  assert.deepEqual(M.runningSummary([ws('a', [{ execId: '1', own: true }]), ws('e', [{ execId: '2', own: false }, { execId: '3', own: true }])]), { running: 3, others: 1, first: 'e' })
  assert.deepEqual(M.runningSummary([ws('a', [{ execId: '1', own: true }])]), { running: 1, others: 0, first: 'a' })
})

test('model: who started a command, from its caller', () => {
  assert.deepEqual(M.runnerOf({ tag: 'call_1:rcpt', caller: 'dsh_sess-9', session: { sessionId: 'sess-9', match: 'tag', title: 'T' } }), { kind: 'session', sessionId: 'sess-9', title: 'T' })
  assert.deepEqual(M.runnerOf({ tag: 'call_1:rcpt', caller: 'dsh_sess-9' }), { kind: 'session', sessionId: 'sess-9', title: null })
  assert.deepEqual(M.runnerOf({ tag: 'call_1:rcpt', caller: 'dsh_sess-9_agent_sub-1' }), { kind: 'session', sessionId: 'sub-1', title: null }, 'a subagent names itself')
  assert.deepEqual(M.runnerOf({ tag: null, caller: 'dsh-admin' }), { kind: 'dsh' })
  assert.deepEqual(M.runnerOf({ tag: null, caller: 'claude_code_x' }), { kind: 'tag', tag: 'claude_code_x' })
  assert.deepEqual(M.runnerOf({ tag: 'ci-run-7' }), { kind: 'tag', tag: 'ci-run-7' })
  assert.deepEqual(M.runnerOf({ tag: null }), { kind: 'other' })
})
