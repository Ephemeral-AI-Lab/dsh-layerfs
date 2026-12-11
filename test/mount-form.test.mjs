// The Mount a Workspace card's choices (src/client/machines/mount-form.ts):
// projects only from the Stores on (or attached to) the Sandbox's machine, Branch groups,
// a fork's suggested name, and the remembered picks per machine.
//   node --test test/mount-form.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-mount-form-'))
await build({ absWorkingDir: root, entryPoints: ['src/client/machines/mount-form.ts'], outfile: join(out, 'm.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24', logLevel: 'error' })
const M = await import(pathToFileURL(join(out, 'm.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))

const P = (key, kind, machine) => ({ key, name: key.split('/')[1], kind, machine })

test('mountableProjects: the projects of Stores on the machine, grouped by Store; other machines are counted, not offered', () => {
  const list = [P('hh/todo', 'sqlite', 'macos-host'), P('hh/notes', 'sqlite', 'macos-host'), P('big/sdk', 'sqlite', 'macos-host'),
    P('pg/web', 'postgresql', null), P('far/app', 'sqlite', 'docker'), P('far/two', 'sqlite', 'docker')]
  const { groups, elsewhere } = M.mountableProjects(list, 'macos-host')
  assert.deepEqual(groups.map((g) => [g.store, g.projects.map((p) => p.key)]), [['big', ['big/sdk']], ['hh', ['hh/notes', 'hh/todo']]])
  assert.equal(elsewhere, 2, 'pg (attached nowhere known) and far: two Stores, counted once each')
  assert.deepEqual(M.mountableProjects(list, null), { groups: [], elsewhere: 4 }, 'no machine: nothing to mount')
  assert.deepEqual(M.mountableProjects(list, 'docker').groups.map((g) => g.store), ['far'])
})

test('mountableProjects: a PostgreSQL Store attached to the machine is offered there (#4), not elsewhere', () => {
  const list = [P('pg/web', 'postgresql', null), P('pg/api', 'postgresql', null), P('lab/x', 'postgresql', null), P('far/app', 'sqlite', 'docker')]
  const pg = [{ name: 'pg', attached: [{ machine: 'docker' }, { machine: 'macos-host' }] }, { name: 'lab', attached: [{ machine: 'macos-host' }] }]
  const docker = M.mountableProjects(list, 'docker', pg)
  assert.deepEqual(docker.groups.map((g) => [g.store, g.projects.map((p) => p.key)]), [['far', ['far/app']], ['pg', ['pg/api', 'pg/web']]])
  assert.equal(docker.elsewhere, 1, 'lab: attached to the host only')
  assert.deepEqual(M.mountableProjects(list, 'macos-host', pg).groups.map((g) => g.store), ['lab', 'pg'])
})

test('projectMachines: a SQLite project\'s Store machine, a PostgreSQL project\'s attached machines (#6), null when not known', () => {
  const pg = [{ name: 'pg', attached: [{ machine: 'docker' }, { machine: 'lima' }] }]
  assert.deepEqual(M.projectMachines(P('hh/todo', 'sqlite', 'macos-host'), pg), ['macos-host'])
  assert.deepEqual(M.projectMachines(P('pg/web', 'postgresql', null), pg), ['docker', 'lima'])
  assert.deepEqual(M.projectMachines(P('gone/web', 'postgresql', null), pg), [], 'attached nowhere: no Sandbox can run it')
  assert.equal(M.projectMachines(P('pg/web', 'postgresql', null), null), null, 'the attachments not read yet')
  assert.equal(M.projectMachines(null, pg), null)
})

test('branchGroups: main, own Branches, session Branches folded; bookkeeping Branches never', () => {
  const g = M.branchGroups(['review', 'main', 'dsh.abc123', 'dsh.project.x-y', 'dsh.session.abc', 'draft-2', 'dsh.def'])
  assert.deepEqual(g, { main: true, own: ['draft-2', 'review'], session: ['dsh.abc123', 'dsh.def'] })
  assert.equal(M.branchGroups(['a']).main, false)
})

test('forkName: <from>-fork, work-fork for main, a short stem for a session Branch, then numbered past the taken names', () => {
  assert.equal(M.forkName('draft-2', []), 'draft-2-fork')
  assert.equal(M.forkName('main', ['work-fork']), 'work-fork-2')
  assert.equal(M.forkName('dsh.6680b8fd9dbf4bb098de838fe8336029', []), 'session-fork')
  const long = M.forkName('a'.repeat(63), [])
  assert.ok(long.length <= 63 && /^[a-z0-9][a-z0-9._-]{0,62}$/.test(long), long)
  assert.equal(M.forkName('Feature/X', []), 'feature-x-fork')
})

test('recents: newest first, three kept, the same pick once, per machine; a blocked or foreign store remembers nothing', () => {
  const mem = new Map()
  const store = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) }
  M.saveRecent('macos-host', { project: 'hh/notes', branch: 'draft-2', fork: false }, store)
  M.saveRecent('macos-host', { project: 'big/sdk', branch: 'main', fork: true, at: 'b71e0d4' }, store)
  M.saveRecent('macos-host', { project: 'hh/notes', branch: 'draft-2', fork: false }, store)
  M.saveRecent('macos-host', { project: 'hh/todo', branch: 'x', fork: false }, store)
  M.saveRecent('macos-host', { project: 'hh/todo', branch: 'y', fork: false }, store)
  assert.deepEqual(M.readRecents('macos-host', store).map((r) => `${r.project}@${r.branch}`), ['hh/todo@y', 'hh/todo@x', 'hh/notes@draft-2'])
  assert.deepEqual(M.readRecents('docker', store), [])
  mem.set('dsh-layerfs:mount-recent:docker', '{"not":"a list"}')
  assert.deepEqual(M.readRecents('docker', store), [])
  const blocked = { getItem: () => { throw new Error('blocked') }, setItem: () => { throw new Error('blocked') } }
  assert.deepEqual(M.readRecents('macos-host', blocked), [])
  assert.doesNotThrow(() => M.saveRecent('macos-host', { project: 'a/b', branch: 'c', fork: false }, blocked))
})

test('COMMIT_ID takes a Commit id or its prefix, nothing else', () => {
  assert.ok(M.COMMIT_ID.test('b71e0d4') && M.COMMIT_ID.test('12e812e4c465619c35669403cba07cccd74e30acbef2d2fa11ecf8c5825df422f9'))
  assert.ok(!M.COMMIT_ID.test('abc') && !M.COMMIT_ID.test('xyz1234') && !M.COMMIT_ID.test('a'.repeat(129)))
  assert.equal(M.shortCommit('3f9a1c2deadbeef'), '3f9a1c2')
})

test('recentPicks: only this browser\'s own remembered picks (#19: never another caller\'s mounts), each once, only offered projects', () => {
  const keys = new Set(['hh/notes', 'big/sdk', 'hh/todo'])
  const remembered = [{ project: 'big/sdk', branch: 'main', fork: true, at: null }, { project: 'hh/notes', branch: 'draft-2', fork: false, at: null },
    { project: 'big/sdk', branch: 'main', fork: true, at: null }, { project: 'pg/web', branch: 'x', fork: false, at: null }]
  assert.deepEqual(M.recentPicks(remembered, keys).map((r) => `${r.project}@${r.branch}${r.fork ? ' fork' : ''}`), ['big/sdk@main fork', 'hh/notes@draft-2'])
  assert.equal(M.recentPicks(remembered, keys, 1).length, 1)
  assert.deepEqual(M.recentPicks([], keys), [], 'nothing remembered: no chips, nothing preselected')
})

const B = (name, machine, extra = {}) => ({ name, machine, project: null, workspaces: 0, ...extra })

test('mountTargets: a conversation mounts its project only in a Sandbox on the Store\'s machine, never a session\'s own nor an earlier build\'s', () => {
  const list = [B('review', 'docker'), B('dsh-168b042328ef45049834', 'docker'), B('old', 'docker', { legacy: true }), B('alpha', 'docker'), B('far', 'lima')]
  assert.deepEqual(M.mountTargets(list, ['docker']).map((b) => b.name), ['alpha', 'review'])
  assert.deepEqual(M.mountTargets(list, ['docker', 'lima']).map((b) => b.name), ['alpha', 'far', 'review'], 'a PostgreSQL Store attached to both')
  assert.deepEqual(M.mountTargets(list, []).map((b) => b.name), [], 'attached nowhere: none')
  assert.deepEqual(M.mountTargets(list, null).map((b) => b.name), ['alpha', 'far', 'review'], 'not known: any machine\'s')
  assert.equal(M.isSessionSandbox('dsh-168b042328ef45049834'), true)
  assert.equal(M.isSessionSandbox('dsh-layerfs'), true, 'every dsh- name is reserved for sessions')
  assert.equal(M.isSessionSandbox('my-dsh-box'), false)
  assert.equal(M.isSessionSandbox('review'), false)
})

test('firstTarget: the Sandbox chosen last for the project while offered, else this computer alone, else none', () => {
  const two = [B('alpha', 'docker'), B('review', 'docker')]
  assert.equal(M.firstTarget(two, 'review'), 'review')
  assert.equal(M.firstTarget(two, 'gone'), null, 'two offered and the last one gone: the user chooses')
  assert.equal(M.firstTarget([B('review', 'docker')], null), null, 'a lone Sandbox not chosen before is the user\'s to pick')
  assert.equal(M.firstTarget([B('host', 'macos-host')], null), 'host', 'this computer alone is chosen')
  assert.equal(M.firstTarget([], 'review'), null)
})

test('failedCreate: a Sandbox made from Mount a Workspace whose create failed is said as failed (the newest), not "gone"', () => {
  const c = (id, name, phase, startedAt) => ({ id, phase, startedAt, input: { name, machine: 'docker' }, ...(phase === 'failed' ? { error: { code: 'InvalidInput', message: `no image ${id}` } } : {}) })
  const all = { a: c('a', 'box', 'failed', 1), b: c('b', 'box', 'failed', 5), d: c('d', 'other', 'failed', 9), e: c('e', 'run', 'start', 3) }
  assert.equal(M.failedCreate(all, 'box').id, 'b')
  assert.equal(M.failedCreate(all, 'run'), null, 'a create still running is no failure')
  assert.equal(M.failedCreate(all, 'none'), null)
})
