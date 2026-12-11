// Records layout 4 (LayerFS b09f95fb51; docs/specs/sandbox-list-reads.md):
// a Sandbox is bound to no project. Its rows name the Stores its daemons
// serve, its Workspaces' projects come from `workspace list --detail`, and an
// earlier build's Sandbox (layout 3) is told apart by its own answers.
//   node --test test/sandbox-layout4.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-layout4-'))
await build({
  absWorkingDir: root,
  stdin: {
    contents: [
      "export { legacySandbox, machineWorkspaces, workspaceProjects, workspaceRecords } from './src/host/layerfs/sandbox-records.ts'",
      "export { sandboxOf } from './src/host/routes/machines.ts'",
      "export { sandboxInfo } from './src/host/routes/projects.ts'",
      "export { processOf } from './src/host/routes/observed.ts'",
      "export { mountedProjects, sandboxPlace, sandboxProjects, sandboxStores } from './src/client/machines/model.ts'",
    ].join('\n'),
    resolveDir: root,
    loader: 'ts',
  },
  outfile: join(out, 'layout4.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  logLevel: 'error',
  loader: { '.module.css': 'local-css', '.css': 'css' },
})
const M = await import(pathToFileURL(join(out, 'layout4.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))

// what the pinned CLI answered for a Sandbox an earlier build made (checked by hand against b09f95fb51)
const LAYOUT3_ROW = { sandbox: 'old1', stores: [], workspaces: [{ workspace: 'old1:b1', branch: 'b1' }], workspaces_not_listed: false, state: 'ready', machine: 'macos-host' }
const LAYOUT3_GET = { state: 'ready', workspaces: [], sandbox: 'old1', stores: [], daemons: [], machine: 'macos-host' }
const REFUSAL = { code: 'Unsupported', message: 'Sandbox old1 was created by an earlier build (one project, one daemon), which this build does not run', fix: 'layerfs sandbox remove old1' }

test('legacySandbox: an earlier build\'s Sandbox by its own answers, never by its name', () => {
  assert.equal(M.legacySandbox(LAYOUT3_ROW), true, 'a list row with Workspaces and no Store daemon')
  assert.equal(M.legacySandbox(LAYOUT3_GET), false, 'get lists no Workspace for it: its records are needed')
  assert.equal(M.legacySandbox(LAYOUT3_GET, 1), true, 'with its Workspace records')
  assert.equal(M.legacySandbox(REFUSAL), true, 'the refusal of a call that would run it')
  assert.equal(M.legacySandbox({ sandbox: 'new', stores: [], workspaces: [] }), false, 'a new Sandbox holds nothing yet')
  assert.equal(M.legacySandbox({ sandbox: 'dsh-x', stores: ['s1'], workspaces: [{ workspace: 'dsh-x:w', branch: 'b' }] }), false)
  assert.equal(M.legacySandbox({ sandbox: 'x', project: 's1/p', workspaces: [{ workspace: 'x:w' }] }), false, 'an earlier CLI\'s rows (no `stores`) are not judged')
  assert.equal(M.legacySandbox({ code: 'Unsupported', message: 'retired docker backend' }), false)
})

test('workspaceProjects reads each Workspace\'s project from workspace list --detail; a failed read names none', async () => {
  const lfs = { workspace: { list: async (o) => ({ items: [{ workspace: 'a:w', project: 's1/p', sandbox: 'a' }, { workspace: 'a:v', project: null }, { workspace: 'b:w', project: 's2/q' }].filter((r) => !o.sandbox || r.workspace.startsWith(`${o.sandbox}:`)) }) } }
  assert.deepEqual([...await M.workspaceProjects(lfs)], [['a:w', 's1/p'], ['b:w', 's2/q']])
  assert.deepEqual([...await M.workspaceRecords(lfs, 'a')], [['a:w', 's1/p'], ['a:v', null]])
  assert.deepEqual([...await M.workspaceProjects({ workspace: { list: async () => { throw new Error('no') } } })], [])
})

test('workspaceRecords hands out each mount\'s caller (sandbox get names none), and sandboxInfo keeps a row\'s caller', async () => {
  const lfs = { workspace: { list: async () => ({ items: [{ workspace: 'a:w', project: 's1/p', caller: 'dsh-admin' }, { workspace: 'a:v', project: 's1/p', caller: 'claude_code_x' }, { workspace: 'a:u', project: 's1/p' }] }) } }
  const callers = new Map()
  await M.workspaceRecords(lfs, 'a', callers)
  assert.deepEqual([...callers], [['a:w', 'dsh-admin'], ['a:v', 'claude_code_x']])
  const info = M.sandboxInfo({ sandbox: 'a', state: 'ready' }, [{ workspace: 'a:w', branch: 'w', caller: 'dsh-admin' }, { workspace: 'a:u', branch: 'u' }])
  assert.deepEqual(info.workspaces.map((w) => w.caller ?? null), ['dsh-admin', null])
})

test('sandboxOf and sandboxInfo carry stores, projects, daemons and the legacy mark', () => {
  const named = new Map([['box:w1', 's1/p'], ['box:w2', 's1/q'], ['box:w3', 's2/r'], ['other:w', 's9/z']])
  const row = M.sandboxOf({ sandbox: 'box', stores: ['s2', 's1'], workspaces: [{ workspace: 'box:w1', branch: 'a' }], state: 'ready', machine: 'docker' }, named)
  assert.deepEqual([row.stores, row.projects, row.project, row.legacy], [['s1', 's2'], ['s1/p', 's1/q', 's2/r'], null, undefined])
  assert.equal(M.sandboxOf(LAYOUT3_ROW).legacy, true)
  const info = M.sandboxInfo({ sandbox: 'box', stores: ['s1', 's2'], daemons: [{ store: 's1', workspaces: 16, started: true, mounted: 2 }, { store: 's2', workspaces: 4, started: false }] },
    [{ workspace: 'box:w1', branch: 'a', path: '/layerfs/workspaces/w1' }, { workspace: 'box:w3', branch: 'c' }], undefined, named)
  assert.deepEqual(info.stores, ['s1', 's2'])
  assert.deepEqual(info.daemons, [
    { store: 's1', workspaces: 16, started: true, mounted: 2, ended: false, message: null },
    { store: 's2', workspaces: 4, started: false, mounted: null, ended: false, message: null },
  ])
  assert.deepEqual(info.workspaces.map((w) => w.project), ['s1/p', 's2/r'])
  assert.deepEqual(info.projects, ['s1/p', 's1/q', 's2/r'])
})

test('client: what a Sandbox holds, from its Workspaces\' projects, else its Stores, else an earlier build\'s project', () => {
  assert.deepEqual(M.sandboxProjects({ projects: ['s1/b'], workspaces: [{ project: 's1/a' }, { project: null }] }), ['s1/a', 's1/b'])
  assert.deepEqual(M.sandboxProjects({ project: 's1/old' }), ['s1/old'])
  assert.deepEqual(M.sandboxStores({ stores: ['b', 'a'] }), ['a', 'b'])
  assert.deepEqual(M.sandboxStores({ project: 's1/old' }), ['s1'])
  assert.equal(M.sandboxPlace({ stores: ['s1'], projects: [] }), 's1')
  assert.equal(M.sandboxPlace({ stores: ['s1'], projects: ['s1/a', 's1/b'] }), 's1/a, s1/b')
  assert.equal(M.sandboxPlace({ stores: [] }), '')
})

test('client: the projects mounted in a Sandbox now, most Workspaces first; a live activity read wins over the list', () => {
  const mounts = [
    { ws: 'b:api', name: 'api', branch: 'a', project: 's/shop' },
    { ws: 'b:ui', name: 'ui', branch: 'u', project: 's/shop' },
    { ws: 'b:docs', name: 'docs', branch: 'd', project: 's/docs' },
  ]
  assert.deepEqual(M.mountedProjects({ project: null, projects: ['s/docs', 's/shop'], mounts, workspaces: 3 }),
    { workspaces: 3, projects: [{ ref: 's/shop', workspaces: 2 }, { ref: 's/docs', workspaces: 1 }] })
  // the list could not list them: unknown, until an activity read names them
  const unlisted = { project: null, projects: [], mounts: null, workspaces: null }
  assert.deepEqual(M.mountedProjects(unlisted), { workspaces: null, projects: [] })
  assert.deepEqual(M.mountedProjects(unlisted, { workspaces: [{ name: 'w', project: 's/p', running: null, changes: null }] }),
    { workspaces: 1, projects: [{ ref: 's/p', workspaces: 1 }] })
  assert.deepEqual(M.mountedProjects({ project: null, projects: ['s/old'], mounts, workspaces: 3 }, { workspaces: [] }), { workspaces: 0, projects: [] })
  // a failed activity read falls back to the list; an earlier build's one project has no count, and none when nothing is mounted
  assert.deepEqual(M.mountedProjects({ project: null, projects: [], mounts, workspaces: 3 }, { workspaces: null, error: { code: 'x', message: 'y' } }).projects.length, 2)
  assert.deepEqual(M.mountedProjects({ project: 's/old', mounts: null, workspaces: null }).projects, [{ ref: 's/old', workspaces: 0 }])
  assert.deepEqual(M.mountedProjects({ project: 's/old', mounts: null, workspaces: 0 }).projects, [])
})

test('host mode: the built-in `host` environment is the host machine\'s, marked builtin; its stats name no daemon, so none is judged', () => {
  const row = M.sandboxOf({ sandbox: 'host', stores: ['s1'], workspaces: [{ workspace: 'host:w', branch: 'w' }] }, new Map([['host:w', 's1/p']]))
  assert.equal(typeof row.machine, 'string')
  assert.ok(row.machine.endsWith('-host'), row.machine)
  assert.deepEqual([row.builtin, row.legacy, row.projects, row.workspaces], [true, undefined, ['s1/p'], 1])
  const info = M.sandboxInfo({ sandbox: 'host', state: 'ready', workspaces: [{ workspace: 'host:w', branch: 'w' }] }, [{ workspace: 'host:w', branch: 'w' }])
  assert.deepEqual([info.builtin, info.machine, info.legacy], [true, row.machine, undefined])
  assert.equal(M.sandboxOf({ sandbox: 'box', machine: 'docker' }).builtin, undefined)
  assert.deepEqual(M.processOf({ stats: { usage_reason: 'host_process', workspaces: [] } }).daemon, undefined, 'no daemon key: no word on a daemon')
  assert.equal(M.processOf({ stats: { daemon: null } }).daemon, null)
})

test('machineWorkspaces: the Workspaces in one machine\'s Sandboxes, newest first, only those naming a project and Branch', async () => {
  const lfs = {
    sandbox: { list: async (o) => ({ items: o.machine === 'macos-host' ? [{ sandbox: 'box' }, { sandbox: 'host' }] : [{ sandbox: 'far' }] }) },
    workspace: { list: async () => ({ items: [
      { workspace: 'box:a', sandbox: 'box', project: 's/p', branch: 'a', mounted_at: '2026-11-30T10:00:00Z' },
      { workspace: 'host:b', sandbox: 'host', project: 's/q', branch: 'b', mounted_at: '2026-11-30T11:00:00Z' },
      { workspace: 'far:c', sandbox: 'far', project: 's/r', branch: 'c', mounted_at: '2026-11-30T12:00:00Z' },
      { workspace: 'box:old', sandbox: 'box', project: null, branch: 'x' },
    ] }) },
  }
  const rows = await M.machineWorkspaces(lfs, 'macos-host')
  assert.deepEqual(rows.map((r) => r.workspace), ['host:b', 'box:a'])
  assert.equal(rows[0].mountedAt, Date.parse('2026-11-30T11:00:00Z'))
  assert.deepEqual(await M.machineWorkspaces({ sandbox: { list: async () => { throw new Error('no') } }, workspace: lfs.workspace }, 'macos-host'), [])
})
