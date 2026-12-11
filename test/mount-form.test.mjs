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

test('failedCreate: a Sandbox made from Mount a Workspace whose create failed is said as failed (the newest), not "gone"', () => {
  const c = (id, name, phase, startedAt) => ({ id, phase, startedAt, input: { name, machine: 'docker' }, ...(phase === 'failed' ? { error: { code: 'InvalidInput', message: `no image ${id}` } } : {}) })
  const all = { a: c('a', 'box', 'failed', 1), b: c('b', 'box', 'failed', 5), d: c('d', 'other', 'failed', 9), e: c('e', 'run', 'start', 3) }
  assert.equal(M.failedCreate(all, 'box').id, 'b')
  assert.equal(M.failedCreate(all, 'run'), null, 'a create still running is no failure')
  assert.equal(M.failedCreate(all, 'none'), null)
})

// ---------- Mount a Workspace for a project, machine first ----------

const Mach = (name, platform, state = 'ready', supports = ['sqlite', 'postgresql_sandbox']) => ({ name, platform, state, supports })
const host = Mach('macos-host', 'host')
const docker = Mach('docker', 'docker')
const lima = Mach('vm1', 'lima', 'stopped')
const pgProject = P('notes-pg/journal', 'postgresql', null)
const sqliteDocker = P('box/app', 'sqlite', 'docker')

test('machineFit: the action offered per machine state — Start, Attach, a line with none', () => {
  const pg = [{ name: 'notes-pg', attached: [{ machine: 'docker' }] }]
  // PostgreSQL: attached and running takes it; not attached is always Attach (its Attach starts a stopped one first), never Start
  assert.deepEqual(M.machineFit(docker, pgProject, pg), { machine: 'docker', kind: 'ready', usable: true, action: null })
  assert.deepEqual(M.machineFit(host, pgProject, pg), { machine: 'macos-host', kind: 'attach', usable: false, action: 'attach' }, 'host mode needs the host attached too')
  assert.deepEqual(M.machineFit(lima, pgProject, pg), { machine: 'vm1', kind: 'attach', usable: false, action: 'attach' }, 'stopped and not attached: Attach, never Start (a start alone does not make it usable)')
  assert.deepEqual(M.machineFit({ ...docker, state: 'stopped' }, pgProject, pg), { machine: 'docker', kind: 'stopped', usable: false, action: 'start' })
  assert.equal(M.machineFit(Mach('ac', 'apple-container', 'ready', ['sqlite']), pgProject, pg).kind, 'unsupported', 'no PostgreSQL Sandboxes there: no action')
  assert.equal(M.machineFit(Mach('ac', 'apple-container', 'ready', ['sqlite']), pgProject, pg).action, null)
  // SQLite: its Store's machine takes it; another machine says where the Store lives, with no action
  assert.deepEqual(M.machineFit(docker, sqliteDocker, pg), { machine: 'docker', kind: 'ready', usable: true, action: null })
  assert.deepEqual(M.machineFit(host, sqliteDocker, pg), { machine: 'macos-host', kind: 'elsewhere', usable: false, action: null, storeMachine: 'docker' })
  // broken, starting, blocked
  assert.deepEqual(M.machineFit({ ...docker, state: 'broken' }, sqliteDocker, pg), { machine: 'docker', kind: 'broken', usable: false, action: null })
  assert.equal(M.machineFit({ ...docker, state: 'busy' }, sqliteDocker, pg).kind, 'busy')
  assert.equal(M.machineFit({ ...docker, state: 'stopped' }, sqliteDocker, pg, { starting: true }).kind, 'busy', 'a start running here waits')
  assert.deepEqual(M.machineFit(docker, sqliteDocker, pg, { block: 'engine' }), { machine: 'docker', kind: 'blocked', usable: false, action: 'start' }, 'Start launches the Docker Engine')
  assert.equal(M.machineFit(docker, sqliteDocker, pg, { block: true }).action, null)
  // no project fixed (a machine page): only its state counts
  assert.equal(M.machineFit(host, null, pg).kind, 'ready')
  assert.equal(M.machineFit(lima, null, pg).action, 'start')
})

test('machineRows: usable machines first, then what Start or Attach fixes, the rest last; host, Docker, then by name', () => {
  const pg = [{ name: 'notes-pg', attached: [{ machine: 'vm2' }, { machine: 'docker' }] }]
  const ms = [host, lima, Mach('vm2', 'lima'), docker, Mach('dead', 'lima', 'broken')]
  const rows = M.machineRows(ms.map((m) => ({ m, fit: M.machineFit(m, pgProject, pg) })))
  assert.deepEqual(rows.map((r) => `${r.m.name}:${r.fit.kind}`), ['docker:ready', 'vm2:ready', 'macos-host:attach', 'vm1:attach', 'dead:broken'])
})

test('attachedNowhere: a PostgreSQL Store attached to no machine is the empty state; SQLite and not-yet-read never are', () => {
  assert.equal(M.attachedNowhere(pgProject, []), true, 'not listed: attached nowhere')
  assert.equal(M.attachedNowhere(pgProject, [{ name: 'notes-pg', attached: [] }]), true)
  assert.equal(M.attachedNowhere(pgProject, [{ name: 'notes-pg', attached: [{ machine: 'docker' }] }]), false)
  assert.equal(M.attachedNowhere(pgProject, null), false, 'the attachments not read yet')
  assert.equal(M.attachedNowhere(sqliteDocker, []), false)
  assert.equal(M.attachedNowhere(null, []), false)
  // nothing usable there: Mount says to attach a machine first; New Sandbox never shows without a usable machine
  const fits = [host, docker].map((m) => M.machineFit(m, pgProject, []))
  assert.ok(fits.every((f) => !f.usable && f.kind === 'attach'))
  assert.deepEqual(M.mountBlocker(fits, null, 0), { key: 'mountWhyAttach' })
  assert.deepEqual(M.mountBlocker(fits, 'docker', 0), { key: 'mountWhyAttach' }, 'an unusable machine is never the picked one')
})

test('firstPick: the target chosen last while its machine is usable, else the one usable machine (host mode on the host), else none', () => {
  const boxes = [B('journal-a', 'docker'), B('journal-b', 'docker'), B('far', 'vm2')]
  const ready = (...names) => names.map((n) => ({ machine: n, kind: 'ready', usable: true, action: null }))
  const off = (n) => ({ machine: n, kind: 'stopped', usable: false, action: 'start' })
  assert.deepEqual(M.firstPick([...ready('docker', 'vm2')], boxes, 'journal-b', 'macos-host'), { machine: 'docker', target: 'journal-b' })
  assert.deepEqual(M.firstPick([...ready('vm2'), off('docker')], boxes, 'journal-b', 'macos-host'), { machine: 'vm2', target: null }, 'the remembered Sandbox\'s machine is stopped: the one usable machine, no Sandbox chosen for the person')
  assert.deepEqual(M.firstPick(ready('docker', 'vm2'), boxes, null, 'macos-host'), { machine: null, target: null }, 'two usable: the person picks')
  assert.deepEqual(M.firstPick(ready('macos-host'), boxes, null, 'macos-host'), { machine: 'macos-host', target: 'host' }, 'This Mac alone: host mode')
  assert.deepEqual(M.firstPick(ready('docker', 'macos-host'), boxes, 'host', 'macos-host'), { machine: 'macos-host', target: 'host' }, 'host mode chosen last')
  assert.deepEqual(M.firstPick([off('docker')], boxes, 'journal-a', 'macos-host'), { machine: null, target: null })
})

test('mountLabel: the Mount button names its target; mountBlocker says why it waits', () => {
  assert.deepEqual(M.mountLabel('journal-a', false, 'This Mac'), { key: 'mountInTarget', values: { name: 'journal-a' } })
  assert.deepEqual(M.mountLabel('journal-a', true, 'This Mac'), { key: 'mountForkInTarget', values: { name: 'journal-a' } })
  assert.deepEqual(M.mountLabel('host', false, 'This Mac'), { key: 'mountOnHost', values: { name: 'This Mac' } })
  assert.deepEqual(M.mountLabel('host', true, 'This Mac'), { key: 'mountForkOnHost', values: { name: 'This Mac' } })
  const fits = [{ machine: 'docker', kind: 'ready', usable: true, action: null }, { machine: 'vm1', kind: 'stopped', usable: false, action: 'start' }]
  assert.deepEqual(M.mountBlocker(fits, 'docker', 2), { key: 'mountWhyChip', values: { machine: 'docker' } })
  assert.deepEqual(M.mountBlocker(fits, 'docker', 0), { key: 'mountWhyNewSandbox', values: { machine: 'docker' } })
  assert.deepEqual(M.mountBlocker(fits, null, 0), { key: 'mountWhyMachine' })
  assert.deepEqual(M.mountBlocker([fits[1]], null, 0), { key: 'mountWhyStart' })
  assert.deepEqual(M.mountBlocker([{ machine: 'macos-host', kind: 'elsewhere', usable: false, action: null }], null, 0), { key: 'mountWhyNone' })
})

test('foldRows: the stopped machines a Store is not attached to fold behind one row; a tail of one shows; many that can never take it fold too', () => {
  const pg = [{ name: 'notes-pg', attached: [] }]
  const limas = ['lima1', 't3-box', 't3v-box', 'tutorial-box', 'unk-lima'].map((n) => Mach(n, 'lima', 'stopped'))
  const rows = M.machineRows([host, docker, ...limas].map((m) => ({ m, fit: M.machineFit(m, pgProject, pg) })))
  const { shown, folded } = M.foldRows(rows)
  assert.deepEqual(shown.map((r) => r.m.name), ['macos-host', 'docker'], 'This Mac and the running ones, one Attach from usable')
  assert.deepEqual(folded.map((r) => r.m.name), ['lima1', 't3-box', 't3v-box', 'tutorial-box', 'unk-lima'])
  assert.ok(rows.every((r) => r.fit.action === 'attach'), 'every one offers Attach, none Start')
  // attached but stopped: one Start from usable, never folded
  const one = M.foldRows(M.machineRows([host, docker, limas[0], limas[1]].map((m) => ({ m, fit: M.machineFit(m, pgProject, [{ name: 'notes-pg', attached: [{ machine: 'lima1' }] }]) }))))
  assert.deepEqual(one.shown.map((r) => `${r.m.name}:${r.fit.kind}`), ['lima1:stopped', 'macos-host:attach', 'docker:attach', 't3-box:attach'], 'a tail of one shows')
  assert.deepEqual(one.folded, [])
  // SQLite on docker: two machines that can never take it show; three fold
  const sq = (ms) => M.foldRows(M.machineRows(ms.map((m) => ({ m, fit: M.machineFit(m, sqliteDocker, null) }))))
  assert.deepEqual(sq([docker, host, Mach('vm2', 'lima')]).folded, [])
  assert.deepEqual(sq([docker, host, Mach('vm2', 'lima'), Mach('vm3', 'lima')]).folded.map((r) => r.m.name), ['macos-host', 'vm2', 'vm3'])
})
