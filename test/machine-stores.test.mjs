// A machine's Stores, as data (src/client/storage/machine-stores.ts): the two
// kinds on a machine, the kind the tab opens on and connection URLs.
//   node --test test/machine-stores.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = mkdtempSync(join(root, 'lib', '.test-machine-stores-'))
await build({ absWorkingDir: root, stdin: { contents: "export * from './src/client/storage/machine-stores.ts'; export { pgUsable } from './src/client/machines/model.ts'", resolveDir: root, loader: 'ts' }, outfile: join(out, 'ms.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24', external: ['@deepseek-ai/*'], logLevel: 'warning' })
const M = await import(pathToFileURL(join(out, 'ms.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))

const t = (key, params) => (params ? `${key} ${JSON.stringify(params)}` : key)
// the host's 2.0 StoreRow: the six-state `state` with its companions
const sqlite = (name, machine, bytes) => ({ name, kind: 'sqlite', machine, projects: [name], projectsCount: 1, size: bytes == null ? null : { bytes }, state: 'ready', job: null })
// `on`: the machine attached to it (`store get` `machines`)
const pg = (name, target, on, more = {}) => ({
  name, kind: 'postgresql', machine: null, projects: ['p'], projectsCount: 1, size: null, state: 'ready', job: null,
  postgresql: { url: `postgresql://${target}`, target, server: null, database: target.split('/').at(-1), user: 'app', passwordSaved: true, passwordChangedAt: null, synchronousCommit: null },
  attached: on ? [{ machine: on, reached: 'ok', reach: null }] : [], ...more,
})
// 2.0 `machine list --detail`: `supports` lists what the machine takes
const machine = (name, platform, supports = ['sqlite', 'postgresql_sandbox'], state = 'ready') => ({ name, platform, state, supports })
const view = (stores, machines = [machine('macos-host', 'host'), machine('docker', 'docker')]) => ({ stores, machines, jobs: [], at: 0 })

test('a machine\'s Stores: its SQLite files with their total size, and the PostgreSQL Stores attached to it, by name', () => {
  const v = view([sqlite('b', 'docker', 300), sqlite('a', 'docker', null), sqlite('h', 'macos-host', 5), pg('z', 'u@localhost:5432/z', 'docker'), pg('y', 'u@localhost:5432/y', 'macos-host'), pg('x', 'u@localhost:5432/x', 'macos-host')])
  const s = M.machineStores(v, 'docker', t)
  assert.deepEqual(s.sqlite.map((x) => x.name), ['a', 'b'])
  assert.equal(s.sqliteBytes, 300, 'a Store without a size is left out of the total, never counted as 0')
  assert.deepEqual(s.postgresql.map((x) => x.name), ['z'], 'only the Store attached to docker')
  assert.deepEqual(M.machineStores(v, 'docker', t, new Set(['x'])).postgresql.map((x) => x.name), ['x', 'z'], 'and one with a Sandbox on docker now')
  assert.deepEqual(M.machineStores(v, 'macos-host', t).postgresql.map((x) => x.name), ['x', 'y'])
  assert.equal(s.noSqlite, null)
  assert.equal(M.machineStores(view([sqlite('a', 'docker', null)]), 'docker', t).sqliteBytes, null, 'no size known is null')
  const unseen = { ...pg('w', 'u@db:5432/w', null) }
  assert.deepEqual(M.machineStores(view([unseen]), 'macos-host', t).postgresql.map((x) => x.name), [], 'a Store attached to no machine is on no machine page')
})

test('the Machines board lists a PostgreSQL Store on each machine attached to it, and on any machine holding one of its Sandboxes', () => {
  const fleet = {
    postgresql: [{ name: 'team', projects: 1, attached: [{ machine: 'macos-host', reached: null }, { machine: 'docker', reached: 'ok' }] }, { name: 'lab', projects: 1, attached: [{ machine: 'macos-host', reached: 'ok' }] }, { name: 'idle', projects: 0, attached: [{ machine: 'macos-host', reached: null }] }],
    sandboxes: [{ name: 'b1', machine: 'vm1', project: 'lab/app', workspaces: 1 }, { name: 'b2', machine: 'vm1', project: null, workspaces: 0 }, { name: 'b3', machine: 'docker', project: 'file/app', workspaces: 0 }],
  }
  const on = (name) => M.pgUsable(fleet, { name }).map((s) => s.name)
  assert.deepEqual(on('docker'), ['team'])
  assert.deepEqual(on('macos-host'), ['team', 'lab', 'idle'], 'every Store attached to this computer')
  assert.deepEqual(on('vm1'), ['lab'], 'a Sandbox of its project runs here now')
  assert.deepEqual(on('other'), [], 'no machine lists every Store: a PostgreSQL Store is attached to none')
})

test('a machine that takes neither kind says why; the tab opens on the kind asked for when the machine takes it, else the kind with Stores', () => {
  const v = view([pg('z', 'u@db:5432/z', 'macos-host')], [machine('lima', 'lima', ['sqlite'])])
  const s = M.machineStores(v, 'lima', t)
  assert.equal(s.noPostgresql, 'msNoPostgresql')
  assert.equal(M.startKind(s, 'postgresql'), 'sqlite', 'a kind the machine cannot run, with nothing running there, is not opened')
  const both = M.machineStores(view([sqlite('a', 'docker', 1), pg('z', 'u@db:5432/z', 'docker')]), 'docker', t)
  assert.equal(M.startKind(both, 'postgresql'), 'postgresql')
  assert.equal(M.startKind(both, null), 'sqlite')
  const pgOnly = M.machineStores(view([pg('z', 'u@db:5432/z', 'docker')]), 'docker', t)
  assert.equal(M.startKind(pgOnly, null), 'postgresql', 'with nothing asked, the kind that has Stores here')
})

test('connection URLs: parsed from a URL or a bare target', () => {
  assert.deepEqual(M.parsePgUrl('postgresql://app@db.internal:5432/orders'), { user: 'app', host: 'db.internal:5432', database: 'orders' })
  assert.deepEqual(M.parsePgUrl('ro_user@warehouse.lan:5432/analytics'), { user: 'ro_user', host: 'warehouse.lan:5432', database: 'analytics' })
  assert.equal(M.parsePgUrl(''), null)
})
