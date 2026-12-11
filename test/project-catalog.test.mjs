import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-catalog-'))
await build({ entryPoints: [join(root, 'src/host/sessions/catalog.ts')], outfile: join(out, 'catalog.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24' })
const { ProjectCatalog, uuidOfBranches, identityBranch, UNCLAIMED_MS } = await import(pathToFileURL(join(out, 'catalog.mjs')))
test.after(() => rmSync(out, { recursive: true, force: true }))

const A = '00000000-0000-4000-8000-00000000000a'
const B = '00000000-0000-4000-8000-00000000000b'
const fail = (code) => Object.assign(new Error(code), { code })
// a 2.0 `project get --detail` / list row
const info = (key, created = 100, machine = 'macos-host') => ({ project: key, store: key.split('/')[0], engine: 'sqlite', machine, created_at: new Date(created).toISOString() })

/** A fake LayerFS 2.0: projects by address, each with its branch names; refusals by 2.0 code. */
function fixture() {
  const dir = mkdtempSync(join(root, '.dev-test-catalog-'))
  const state = { projects: new Map([['store/app', { info: info('store/app'), branches: ['main'] }]]), offline: null, forks: 0, beforeFork: null }
  const project = (key) => {
    if (state.offline) throw fail('Unavailable')
    const p = state.projects.get(key)
    if (!p) throw fail('NotFound')
    return p
  }
  const lfs = {
    project: {
      list: async () => { if (state.offline === 'global') throw fail('Unavailable'); return { items: state.offline ? [] : [...state.projects.values()].map((p) => p.info) } },
      get: async (key) => project(key).info,
    },
    branch: {
      list: async (key, o = {}) => ({ items: project(key).branches.filter((name) => !o.prefix || name.startsWith(o.prefix)).map((branch) => ({ branch })) }),
      fork: async (key, name, from) => {
        const p = project(key)
        state.forks++
        state.beforeFork?.(p)
        if (!p.branches.includes(from)) throw fail('NotFound')
        if (p.branches.includes(name)) throw fail('Exists')
        p.branches.push(name)
        return { commit: `32${'a'.repeat(64)}` }
      },
    },
    // a listing reads every Store's state from one `store list` (records), never one `store get` per Store
    store: {
      list: async () => { state.storeLists = (state.storeLists ?? 0) + 1; return { items: [...new Set([...state.projects.keys()].map((k) => k.split('/')[0]))].map((store) => ({ store, ...(state.offline ? { state: 'blocked', blocked_by: { machine: 'macos-host', reason: 'stopped' } } : { state: 'ready' }) })) } },
      get: async () => { throw new Error('a listing reads Store states with one store list') },
    },
  }
  const catalog = new ProjectCatalog(() => lfs, dir)
  /** A project an earlier build claimed (its `dsh.project.<uuid>` Branch), resolved: this build only reads markers. */
  const claimed = async (key, id = A) => {
    const p = state.projects.get(key)
    if (!p.branches.some((b) => b.startsWith('dsh.project.'))) p.branches.push(identityBranch(id))
    return catalog.resolve(key)
  }
  return { state, dir, catalog, claimed, close: () => rmSync(dir, { recursive: true, force: true }) }
}

test('the identity is the smallest UUID among dsh.project.* branches', () => {
  assert.equal(uuidOfBranches(['main', identityBranch(B), identityBranch(A), 'dsh.project.not-a-uuid']), A)
  assert.equal(uuidOfBranches(['main', 'dsh.session.x']), null)
})

test('listing and resolving never write a marker; an earlier build\'s UUID survives machine changes', async () => {
  const f = fixture()
  try {
    const listed = (await f.catalog.list())[0]
    assert.equal(listed.projectId, 'unclaimed:store/app')
    await assert.rejects(f.catalog.resolve('store/app'), { code: 'ProjectIdentityChanged' }, 'a project with no marker is refused, never minted')
    assert.equal(f.state.forks, 0, 'nothing is written to the project')
    const claimed = await f.claimed('store/app')
    assert.equal(claimed.projectId, A)
    f.state.projects.get('store/app').info.machine = 'vm'
    const again = await f.catalog.resolve('store/app')
    assert.equal(again.projectId, claimed.projectId)
    assert.equal(f.state.forks, 0)
    const row = (await f.catalog.list())[0]
    assert.equal(row.projectId, claimed.projectId)
    assert.equal(row.machine, 'vm')
  } finally { f.close() }
})

test('two markers an earlier build left: the smallest UUID wins', async () => {
  const f = fixture()
  try {
    f.state.projects.get('store/app').branches.push(identityBranch(B), identityBranch(A))
    assert.equal((await f.catalog.resolve('store/app')).projectId, A)
  } finally { f.close() }
})

test('a claimed id must match the marker the project carries', async () => {
  const f = fixture()
  try {
    const row = await f.claimed('store/app')
    assert.equal((await f.catalog.assert('store/app', row.projectId)).projectId, row.projectId)
    await assert.rejects(f.catalog.assert('store/app', B), { code: 'ProjectIdentityChanged' })
    assert.equal(f.state.forks, 0)
  } finally { f.close() }
})

test('the live projects: names and creation times from one listing, kept until a change; a project made since is read once', async () => {
  const f = fixture()
  try {
    const live = await f.catalog.liveProjects()
    assert.deepEqual([...live.projects], [['store/app', new Date(100).toISOString()]])
    assert.deepEqual([...live.down], [])
    assert.equal(await f.catalog.liveProjects({ cached: true }), live, 'kept')
    assert.equal(await f.catalog.createdOf('store/app'), new Date(100).toISOString())
    f.state.projects.set('store/new', { info: info('store/new', 300), branches: ['main'] })
    assert.equal(await f.catalog.createdOf('store/new'), new Date(300).toISOString(), 'one project get for a project made since')
    assert.equal(await f.catalog.createdOf('store/none'), undefined, 'none there')
    f.state.projects.set('store/app', { info: info('store/app', 500), branches: ['main'] })
    assert.equal(await f.catalog.createdOf('store/app'), new Date(100).toISOString(), 'kept until a change')
    f.catalog.forgetLive()
    assert.equal(await f.catalog.liveProjects({ cached: true }), null, 'forgotten')
    assert.equal(await f.catalog.createdOf('store/app'), new Date(500).toISOString())
    f.state.offline = 'global'
    f.catalog.forgetLive()
    assert.equal(await f.catalog.liveProjects(), null, 'a failed listing is unknown, not empty')
  } finally { f.close() }
})

test('reads with an unclaimed id never claim; they accept the address as it is', async () => {
  const f = fixture()
  try {
    const read = await f.catalog.assert('store/app', 'unclaimed:store/app')
    assert.equal(read.projectId, 'unclaimed:store/app')
    assert.equal(read.key, 'store/app')
    assert.equal(f.state.forks, 0, 'a read forks no identity branch')
    assert.deepEqual(f.state.projects.get('store/app').branches, ['main'])
    assert.equal(f.catalog.retained().length, 0, 'an unclaimed read is not remembered')
    await assert.rejects(f.catalog.assert('store/app', 'unclaimed:store/other'), { code: 'ProjectIdentityChanged' })
    await assert.rejects(f.catalog.assert('store/gone', 'unclaimed:store/gone'), { code: 'NotFound' })
    // Claimed since the listing (a conversation was placed): reads answer the new UUID.
    f.state.projects.get('store/app').branches.push(identityBranch(A))
    assert.equal((await f.catalog.assert('store/app', 'unclaimed:store/app')).projectId, A)
    assert.equal(f.state.forks, 0)
  } finally { f.close() }
})

test('unavailable and deleted projects remain in the durable catalog across restarts', async () => {
  const f = fixture()
  try {
    const original = await f.claimed('store/app')
    f.state.offline = 'global'
    assert.equal((await f.catalog.list())[0].catalogState, 'unavailable')
    assert.equal(new ProjectCatalog(() => ({}), f.dir).retained()[0].projectId, original.projectId)
    f.state.offline = null; f.state.projects.clear()
    const removed = (await f.catalog.list())[0]
    assert.equal(removed.catalogState, 'removed')
    assert.equal(removed.projectId, original.projectId)
  } finally { f.close() }
})

test('a removed project is read from the listings, never asked about one by one; without store list, once per GONE_MS', async (t) => {
  const f = fixture()
  try {
    await f.claimed('store/app')
    f.state.projects.set('store/other', { info: info('store/other'), branches: ['main'] })
    f.state.projects.delete('store/app')
    let gets = 0
    const lfs = f.catalog['lfs']()
    const get = lfs.project.get
    lfs.project.get = async (key) => { gets++; return get(key) }
    // its Store is listed ready and no longer lists it: removed, with no project.get
    for (let i = 0; i < 3; i++) assert.equal((await f.catalog.list()).find((r) => r.key === 'store/app').catalogState, 'removed')
    assert.equal(gets, 0, 'the listings answer it')
    // store list itself failed: ask LayerFS, once per GONE_MS
    lfs.store.list = async () => { throw fail('Unavailable') }
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
    for (let i = 0; i < 3; i++) assert.equal((await f.catalog.list()).find((r) => r.key === 'store/app').catalogState, 'removed')
    assert.equal(gets, 1, 'one project.get for three listings')
    t.mock.timers.tick(10 * 60_000)
    await f.catalog.list()
    assert.equal(gets, 2, 'asked again after GONE_MS')
  } finally { f.close() }
})

test('a remembered project of a Store reported down is unavailable with its reason, never asked about', async () => {
  const f = fixture()
  try {
    await f.claimed('store/app')
    f.state.offline = 'machine'
    let gets = 0
    const lfs = f.catalog['lfs']()
    lfs.project.get = async () => { gets++; throw fail('Unavailable') }
    const row = (await f.catalog.list())[0]
    assert.equal(row.catalogState, 'unavailable')
    assert.equal(row.catalogError, 'store: blocked · stopped')
    assert.equal(gets, 0)
  } finally { f.close() }
})

test('a live project of a broken Store reads no Branches until the Store works again', async () => {
  const f = fixture()
  try {
    let lists = 0
    const lfs = f.catalog['lfs']()
    const list = lfs.branch.list
    lfs.branch.list = async (key, paging) => { lists++; return list(key, paging) }
    let broken = true
    const stores = lfs.store.list
    lfs.store.list = async () => broken ? { items: [{ store: 'store', state: 'broken', reason: 'unreachable' }] } : stores()
    for (let i = 0; i < 3; i++) {
      const row = (await f.catalog.list())[0]
      assert.equal(row.catalogState, 'unavailable')
      assert.equal(row.catalogError, 'store: broken · unreachable')
      assert.equal(row.storeState, 'broken')
    }
    assert.equal(lists, 0, 'no branch list while the Store is reported broken')
    broken = false
    assert.equal((await f.catalog.list())[0].catalogState, 'available')
    assert.equal(lists, 1, 'read once the Store works again')
  } finally { f.close() }
})

test('listings asked at once share one read, and each caller gets its own rows', async () => {
  const f = fixture()
  try {
    let projectLists = 0
    const lfs = f.catalog['lfs']()
    const list = lfs.project.list
    lfs.project.list = async (o) => { projectLists++; return list(o) }
    const [a, b, c] = await Promise.all([f.catalog.list(), f.catalog.list(), f.catalog.list()])
    assert.equal(projectLists, 1, 'one project list for three callers')
    assert.notEqual(a, b)
    a.push({ key: 'x' })
    assert.equal(b.length, 1)
    assert.equal(c.length, 1)
    await f.catalog.list()
    assert.equal(projectLists, 2, 'a later listing reads again')
  } finally { f.close() }
})

test('a failed observation never proves removal and a returning Store reconnects the same identity', async () => {
  const f = fixture()
  try {
    const original = await f.claimed('store/app')
    f.state.offline = 'machine'
    assert.equal((await f.catalog.list())[0].catalogState, 'unavailable')
    f.state.offline = null
    const ready = (await f.catalog.list())[0]
    assert.equal(ready.projectId, original.projectId)
    assert.equal(ready.catalogState, 'available')
  } finally { f.close() }
})

test('a project recreated under the same name is a different project', async () => {
  const f = fixture()
  try {
    const original = await f.claimed('store/app')
    f.state.projects.set('store/app', { info: info('store/app', 200), branches: ['main'] })
    const rows = await f.catalog.list()
    assert.equal(rows.length, 2)
    assert.equal(rows.find((row) => row.projectId === original.projectId).catalogState, 'identity-mismatch')
    assert.equal(rows.find((row) => row.projectId === 'unclaimed:store/app').catalogState, 'available')
    await assert.rejects(f.catalog.assert('store/app', original.projectId), { code: 'ProjectIdentityChanged' })
  } finally { f.close() }
})

test('a moved project keeps its identity at the new address', async () => {
  const f = fixture()
  try {
    const original = await f.claimed('store/app')
    const moved = f.state.projects.get('store/app')
    f.state.projects.clear()
    f.state.projects.set('other/app', { info: info('other/app', 300), branches: moved.branches })
    const rows = await f.catalog.list()
    assert.equal(rows.length, 1)
    assert.equal(rows[0].key, 'other/app')
    assert.equal(rows[0].projectId, original.projectId)
    assert.equal(rows[0].catalogState, 'available')
  } finally { f.close() }
})

test('a restored copy beside its original does not take over the identity', async () => {
  const f = fixture()
  try {
    const original = await f.claimed('store/app')
    f.state.projects.set('store/copy', { info: info('store/copy', 400), branches: [...f.state.projects.get('store/app').branches] })
    const rows = await f.catalog.list()
    assert.equal(rows.find((row) => row.key === 'store/app').catalogState, 'available')
    const copy = rows.find((row) => row.key === 'store/copy')
    assert.equal(copy.projectId, original.projectId)
    assert.equal(copy.catalogState, 'identity-mismatch')
    assert.match(copy.catalogError, /store\/app/)
  } finally { f.close() }
})

test('a damaged durable catalog is reported instead of silently replaced', async () => {
  const f = fixture()
  try {
    writeFileSync(join(f.dir, 'projects.json'), '{broken')
    assert.throws(() => f.catalog.retained(), SyntaxError)
  } finally { f.close() }
})

test('parallel identity lookups of one project share one read; a refusal is one attempt', async () => {
  const f = fixture()
  try {
    const lfs = f.catalog['lfs']()
    const list = lfs.branch.list
    let reads = 0, refuse = 1
    lfs.branch.list = async (key, paging) => {
      reads++
      await new Promise((r) => setTimeout(r, 20))
      if (refuse-- > 0) throw Object.assign(new Error('Os { code: 2, kind: NotFound, message: "No such file or directory" }'), { code: 'Failed' })
      return list(key, paging)
    }
    f.state.projects.get('store/app').branches.push(identityBranch(A))
    const refused = await Promise.allSettled([1, 2, 3].map(() => f.catalog.uuidOf('store/app')))
    assert.deepEqual(refused.map((r) => r.status), ['rejected', 'rejected', 'rejected'], 'the shared read was refused: never run again')
    assert.equal(reads, 1, 'three callers, one read')
    const ids = await Promise.all([1, 2, 3].map(() => f.catalog.uuidOf('store/app')))
    assert.deepEqual(ids, [A, A, A])
    assert.equal(reads, 2, 'the next lookup is its own read, shared again')
  } finally { f.close() }
})

test('a listing reads an unclaimed project\'s Branches once per UNCLAIMED_MS; claims and placement reads stay live', async (t) => {
  const f = fixture()
  try {
    let lists = 0
    const lfs = f.catalog['lfs']()
    const list = lfs.branch.list
    lfs.branch.list = async (key, paging) => { lists++; return list(key, paging) }
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
    for (let i = 0; i < 3; i++) assert.equal((await f.catalog.list())[0].projectId, 'unclaimed:store/app')
    assert.equal(lists, 1, 'one branch list for three listings')
    // Another computer claims: placement reads see it at once, listings within UNCLAIMED_MS.
    f.state.projects.get('store/app').branches.push(identityBranch(A))
    assert.equal((await f.catalog.assert('store/app', 'unclaimed:store/app')).projectId, A)
    t.mock.timers.tick(UNCLAIMED_MS)
    assert.equal((await f.catalog.list())[0].projectId, A)
    // A project recreated under the same name (new `created`) is read again at once.
    f.state.projects.set('store/new', { info: info('store/new', 200), branches: ['main'] })
    await f.catalog.list()
    f.state.projects.set('store/new', { info: info('store/new', 300), branches: ['main'] })
    const before = lists
    await f.catalog.list()
    assert.equal(lists, before + 1, 'a new `created` is a new project')
  } finally { f.close() }
})

test('a listing never trusts an unclaimed read that failed, and reads a failing Store once per FAILING_MS', async (t) => {
  const f = fixture()
  try {
    let lists = 0, failing = true
    const lfs = f.catalog['lfs']()
    const list = lfs.branch.list
    lfs.branch.list = async (key, paging) => { lists++; if (failing) throw fail('Unavailable'); return list(key, paging) }
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
    for (let i = 0; i < 3; i++) {
      assert.equal((await f.catalog.list())[0].catalogState, 'unavailable')
      // other clients' writes (projects unknown) arrive all the time: they keep the back-off
      f.catalog.changed(null)
    }
    assert.equal(lists, 1, 'one branch list for three listings while the Store is down')
    failing = false
    t.mock.timers.tick(60_000)
    assert.equal((await f.catalog.list())[0].catalogState, 'available')
    assert.equal(lists, 2, 'read again after FAILING_MS')
  } finally { f.close() }
})

test('a project whose Store was deleted counts as removed: from store list, or NoSuchStore once per GONE_MS', async () => {
  const f = fixture()
  try {
    await f.claimed('store/app')
    f.state.projects.clear()
    let gets = 0
    const lfs = f.catalog['lfs']()
    lfs.project.get = async () => { gets++; throw fail('NoSuchStore') }
    const gone = (await f.catalog.list())[0]
    assert.equal(gone.catalogState, 'removed')
    assert.equal(gone.catalogError, 'The Store store no longer exists.')
    assert.equal(gets, 0, 'store list no longer names the Store')
    lfs.store.list = async () => { throw fail('Unavailable') }
    for (let i = 0; i < 3; i++) assert.equal((await f.catalog.list())[0].catalogState, 'removed')
    assert.equal(gets, 1)
  } finally { f.close() }
})

test('a Branch written through any client (the call log) makes a listing read that project\'s Branches again', async () => {
  const f = fixture()
  try {
    let lists = 0
    const lfs = f.catalog['lfs']()
    const list = lfs.branch.list
    lfs.branch.list = async (key, paging) => { lists++; return list(key, paging) }
    f.state.projects.set('store/other', { info: info('store/other', 200), branches: ['main'] })
    await f.catalog.list()
    assert.equal(lists, 2)
    await f.catalog.list()
    assert.equal(lists, 2, 'unclaimed answers are trusted')
    // another installation on this home claims store/app: its branch.fork is in the call log
    f.state.projects.get('store/app').branches.push(identityBranch(A))
    f.catalog.changed(['store/app'])
    const rows = await f.catalog.list()
    assert.equal(lists, 3, 'only the changed project is read again')
    assert.equal(rows.find((r) => r.key === 'store/app').projectId, A)
    // a change the log could not name: every unclaimed project is read again
    f.catalog.changed(null)
    await f.catalog.list()
    assert.equal(lists, 4, 'store/app is claimed now: only store/other is read')
    assert.equal(f.state.storeLists, 4, 'one store list per listing')
  } finally { f.close() }
})
