// project.stats kept by Commit (src/host/routes/project-stats.ts, issue #128): one walk per
// project, Commit and path across every reader and across a restart, readers in flight
// sharing one walk, a bounded cache, and a storage view that never waits for a walk.
//   node --test test/project-stats.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadRoutes, testHost } from './routes-helper.mjs'

const R = await loadRoutes()
const { ProjectStatsCache, STATS_KEEP } = R.projectStats
const commitId = (n) => `12${String(n).padStart(64, '0')}`
const H1 = commitId(1), H2 = commitId(2)
const P = encodeURIComponent('s1/p')
const until = async (fn, ms = 5000) => {
  const end = Date.now() + ms
  while (!fn()) { if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 5)) }
}

/**
 * A fake SDK over Store `s1` and its one project `s1/p`, main at `state.head`. `calls`
 * records every `family.call`, `asked` each project.stats call's arguments; a call the
 * fake lacks is refused, as LayerFS refuses one it does not know.
 */
function fixture({ stats } = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'dsh-project-stats-')))
  const state = { head: H1, calls: [], asked: [] }
  const impl = {
    project: {
      get: async (key) => ({ project: key, store: 's1', engine: 'sqlite', machine: 'macos-host', created_at: new Date(7).toISOString() }),
      list: async () => ({ items: [{ project: 's1/p', store: 's1', created_at: new Date(7).toISOString() }], next_cursor: null }),
      stats: async (project, options) => {
        state.asked.push([project, options])
        return stats ? stats(project, options) : { commit: options.at, file_count: 3, dir_count: 1, symlink_count: 0, size: 100, root: 'r' }
      },
      export: async (_project, dest) => { mkdirSync(dest); return { file_count: 3, size: 100 } },
    },
    store: { get: async (name, o) => ({ store: name, engine: 'sqlite', state: 'ready', projects: ['p'], projects_count: 1, ...(o?.with?.includes('stats') ? { stats: { stored_bytes: 50, size: 4096 } } : {}) }) },
    branch: { get: async (_project, branch) => ({ branch, commit: state.head }), list: async () => ({ items: [] }) },
    commit: { list: async () => ({ items: [] }) },
  }
  const lfs = new Proxy({ spec: { cli: '/fake/layerfs', home: '/fake/home' } }, {
    get(target, family) {
      if (family in target) return target[family]
      return new Proxy({}, {
        get(_t, call) {
          return async (...args) => {
            state.calls.push(`${String(family)}.${String(call)}`)
            const fn = impl[family]?.[call]
            if (!fn) throw Object.assign(new Error(`fake has no ${String(family)}.${String(call)}`), { code: 'Unsupported' })
            return fn(...args)
          }
        },
      })
    },
  })
  const home = join(root, 'home')
  mkdirSync(home)
  const t = testHost({ lfs, root: join(root, 'plugin'), home, discovery: async () => ({}) })
  return {
    root, home, state, lfs, host: t.host,
    statDir: join(home, 'stat'),
    // a new host process over the same home: fresh route groups, nothing in memory
    groups: () => R.createGroups(t.host, async () => ({})),
    walks: () => state.calls.filter((c) => c === 'project.stats').length,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  }
}

const get = async (groups, path) => {
  const answer = await R.handle(groups, { method: 'GET', path })
  assert.equal(answer.status, 200, `${path}: ${JSON.stringify(answer.body)}`)
  return answer.body
}
const close = async (groups) => { groups.exports.close(); await groups.projects.close() }

test('one project.stats per project and Commit, whichever page or export asks; asked at the Commit with --detail', async () => {
  const f = fixture()
  const g = f.groups()
  try {
    // the Store listing (Home's rows and Size), the Stats tab's main counts, an export of main's head
    const listing = await get(g, '/api/stores/s1/projects')
    assert.deepEqual(listing.projects[0].files, { files: 3, bytes: 100, complete: true })
    assert.deepEqual(await get(g, `/api/projects/${P}/stats?branch=main`), { files: 3, directories: 1, symlinks: 0, logical: 100, complete: true, projectKey: 's1/p' })
    assert.deepEqual(await get(g, `/api/projects/${P}/stats?branch=main&pin=${H1}`), { files: 3, directories: 1, symlinks: 0, logical: 100, complete: true, projectKey: 's1/p' })
    const out = join(f.root, 'out')
    mkdirSync(out)
    const job = g.exports.start({ project: 's1/p', folder: out })
    await until(() => g.exports.get(job.id).endedAt)
    assert.deepEqual([g.exports.get(job.id).phase, g.exports.get(job.id).commit, g.exports.get(job.id).files], ['done', H1, 3])
    assert.equal(f.walks(), 1, 'the listing, the stats route and the export share one walk')
    assert.deepEqual(f.state.asked, [['s1/p', { branch: 'main', at: H1, detail: true }]])
    // a path is a tree of its own
    const part = g.exports.start({ project: 's1/p', folder: out, path: '/src' })
    await until(() => g.exports.get(part.id).endedAt)
    assert.deepEqual(f.state.asked.at(-1), ['s1/p', { branch: 'main', at: H1, path: '/src', detail: true }])
    assert.equal(f.walks(), 2)
    // main moves: the new head is walked once, by whichever reader comes first
    f.state.head = H2
    await get(g, `/api/projects/${P}/stats?branch=main`)
    await get(g, '/api/stores/s1/projects')
    assert.equal(f.walks(), 3)
    assert.deepEqual(f.state.asked.at(-1), ['s1/p', { branch: 'main', at: H2, detail: true }])
  } finally { await close(g); f.cleanup() }
})

test('a restart walks no tree again: the answers are kept in <stat>/project-stats.json', async () => {
  const f = fixture()
  let g = f.groups()
  try {
    await get(g, `/api/projects/${P}/stats?branch=main`)
    assert.equal(f.walks(), 1)
    const file = join(f.statDir, 'project-stats.json')
    assert.ok(existsSync(file))
    const kept = JSON.parse(readFileSync(file, 'utf8'))
    assert.equal(kept.format, 2)
    assert.deepEqual(kept.entries, [[`s1/p|main|${H1}|/`, { commit: H1, files: 3, directories: 1, symlinks: 0, logical: 100, complete: true }]])
    await close(g)
    g = f.groups()
    assert.equal((await get(g, `/api/projects/${P}/stats?branch=main`)).files, 3)
    assert.deepEqual((await get(g, '/api/stores/s1/projects')).projects[0].files, { files: 3, bytes: 100, complete: true })
    assert.equal(f.walks(), 1, 'neither the stats route nor the listing walks the tree after the restart')
    // a file that cannot be read is an empty cache, not a failure
    rmSync(file)
    await close(g)
    g = f.groups()
    await get(g, `/api/projects/${P}/stats?branch=main`)
    assert.equal(f.walks(), 2)
  } finally { await close(g); f.cleanup() }
})

test('readers of one Commit at once share one walk; a refusal is not kept', async () => {
  let open
  let gate = new Promise((resolve) => { open = resolve })
  let refuse = false
  const f = fixture({
    stats: async (_project, options) => {
      await gate
      if (refuse) throw Object.assign(new Error('the Store is busy'), { code: 'Busy' })
      return { commit: options.at, file_count: 3, size: 100 }
    },
  })
  const cache = new ProjectStatsCache(f.statDir, () => f.lfs)
  try {
    const reads = [cache.at('s1/p', 'main', H1), cache.at('s1/p', 'main', H1), cache.head('s1/p', 'main')]
    await until(() => f.state.calls.includes('branch.get'))
    await new Promise((resolve) => setTimeout(resolve, 10))
    open()
    const answers = await Promise.all(reads)
    assert.equal(f.walks(), 1, 'three readers, one walk')
    assert.ok(answers.every((a) => a === answers[0]))
    refuse = true
    await assert.rejects(cache.at('s1/p', 'main', H2), /busy/)
    refuse = false
    assert.equal((await cache.at('s1/p', 'main', H2)).files, 3)
    assert.equal(f.walks(), 3, 'the refused read is asked again')
    gate = Promise.resolve()
  } finally { f.cleanup() }
})

test('a partial count is kept as LayerFS answered it; a prefix finds the full id after', async () => {
  const full = commitId(7)
  const f = fixture({ stats: async () => ({ commit: full, file_count: 10000, size: 5, partial: true }) })
  const cache = new ProjectStatsCache(f.statDir, () => f.lfs, async () => 'b1')
  try {
    const first = await cache.at('s1/p', 'main', full.slice(0, 12))
    assert.deepEqual(first, { commit: full, files: 10000, directories: null, symlinks: null, logical: 5, complete: false })
    assert.equal(await cache.at('s1/p', 'main', full), first)
    assert.equal(await cache.at('s1/p', 'main', full.slice(0, 12)), first)
    assert.equal(f.walks(), 1)
  } finally { f.cleanup() }
})

test('kept per Branch: a Commit kept for one Branch never answers for another; LayerFS\'s refusal there is passed through, not kept', async () => {
  // Branch `work` was forked before H1: LayerFS refuses an --at outside its history
  const f = fixture({
    stats: async (_project, options) => {
      if (options.branch === 'work') throw Object.assign(new Error(`no Commit ${options.at} in the history of work`), { code: 'NoSuchCommit' })
      return { commit: options.at, file_count: 3, size: 100 }
    },
  })
  const cache = new ProjectStatsCache(f.statDir, () => f.lfs)
  try {
    assert.equal((await cache.at('s1/p', 'main', H1)).files, 3)
    assert.equal((await cache.at('s1/p', 'main', H1)).files, 3)
    assert.equal(f.walks(), 1, 'kept for main')
    await assert.rejects(cache.at('s1/p', 'work', H1), (e) => e.code === 'NoSuchCommit')
    assert.deepEqual(f.state.asked.at(-1), ['s1/p', { branch: 'work', at: H1, detail: true }], 'work makes its own call')
    await assert.rejects(cache.at('s1/p', 'work', H1), (e) => e.code === 'NoSuchCommit')
    assert.equal(f.walks(), 3, 'the refusal is asked again, never kept')
    assert.equal(cache.size, 1)
    // through the route: a pin outside the Branch is LayerFS's refusal
    const g = f.groups()
    try {
      const refused = await R.handle(g, { method: 'GET', path: `/api/projects/${P}/stats?branch=work&pin=${H1}` })
      assert.notEqual(refused.status, 200)
      assert.equal(refused.body.code, 'NoSuchCommit')
    } finally { await close(g) }
  } finally { f.cleanup() }
})

test('the cache is bounded: the answer used longest ago goes first, in memory and in its file', async () => {
  assert.equal(STATS_KEEP, 1000)
  const f = fixture()
  const cache = new ProjectStatsCache(f.statDir, () => f.lfs, undefined, 3)
  try {
    for (const n of [1, 2, 3]) await cache.at('s1/p', 'main', commitId(n))
    await cache.at('s1/p', 'main', commitId(1))
    await cache.at('s1/p', 'main', commitId(4))
    assert.equal(cache.size, 3)
    assert.equal(f.walks(), 4)
    for (const n of [1, 3, 4]) await cache.at('s1/p', 'main', commitId(n))
    assert.equal(f.walks(), 4, '1 was used again, so 2 went')
    const kept = JSON.parse(readFileSync(join(f.statDir, 'project-stats.json'), 'utf8'))
    assert.deepEqual(kept.entries.map(([key]) => key), [3, 1, 4].map((n) => `s1/p|main|${commitId(n)}|/`))
    const restarted = new ProjectStatsCache(f.statDir, () => f.lfs, undefined, 3)
    assert.equal(restarted.size, 3)
    await restarted.at('s1/p', 'main', commitId(2))
    assert.equal(f.walks(), 5)
    assert.equal(restarted.size, 3)
  } finally { f.cleanup() }
})

test('a partial answer belongs to the LayerFS build that counted it; a complete one to no build', async () => {
  // H1's count stops at its work bound; H2's completes
  const f = fixture({ stats: async (_project, options) => ({ commit: options.at, file_count: options.at === H1 ? 10000 : 3, size: 5, partial: options.at === H1 }) })
  let build = 'b1'
  const make = () => new ProjectStatsCache(f.statDir, () => f.lfs, async () => build)
  const file = () => JSON.parse(readFileSync(join(f.statDir, 'project-stats.json'), 'utf8'))
  try {
    const first = make()
    assert.equal((await first.at('s1/p', 'main', H1)).complete, false)
    assert.equal((await first.at('s1/p', 'main', H2)).complete, true)
    assert.equal(file().build, 'b1', 'the file names the build its partial answers belong to')
    // a restart on the same build: both kept
    const same = make()
    await same.at('s1/p', 'main', H1)
    await same.at('s1/p', 'main', H2)
    assert.equal(f.walks(), 2)
    // the runtime changed under a running host: the partial count is asked again, the complete one is not
    build = 'b2'
    await same.at('s1/p', 'main', H1)
    await same.at('s1/p', 'main', H2)
    assert.equal(f.walks(), 3)
    assert.equal(file().build, 'b2')
    // a restart on another build: the partial answer is dropped on load, the complete one kept
    build = 'b3'
    const other = make()
    await other.at('s1/p', 'main', H2)
    assert.equal(f.walks(), 3)
    await other.at('s1/p', 'main', H1)
    assert.equal(f.walks(), 4)
    // an unknown build (a dirty one, no discovery) keeps no partial answer at all
    build = null
    const unknown = make()
    await unknown.at('s1/p', 'main', H1)
    await unknown.at('s1/p', 'main', H1)
    assert.equal(f.walks(), 6)
    await unknown.at('s1/p', 'main', H2)
    assert.equal(f.walks(), 6)
    assert.equal(R.projectStats.buildOf({ identity: { commit: 'abc123', dirty: false } }), 'abc123')
    assert.equal(R.projectStats.buildOf({ identity: { commit: 'abc123', dirty: true } }), null)
    assert.equal(R.projectStats.buildOf({}), null)
  } finally { f.cleanup() }
})

test('a cache, or an export host, made without the host\'s shared cache keeps answers in memory and writes no file', async () => {
  const f = fixture()
  try {
    const memory = new ProjectStatsCache(null, () => f.lfs)
    assert.equal(memory.path, null)
    await memory.at('s1/p', 'main', H1)
    await memory.at('s1/p', 'main', H1)
    assert.equal(f.walks(), 1)
    const exports = new R.exportsModule.ProjectExports(f.host)
    const out = join(f.root, 'out')
    mkdirSync(out)
    const job = exports.start({ project: 's1/p', folder: out })
    await until(() => exports.get(job.id).endedAt)
    assert.equal(exports.get(job.id).phase, 'done')
    assert.equal(f.walks(), 2)
    assert.equal(existsSync(join(f.statDir, 'project-stats.json')), false, 'only the host\'s shared cache writes the file')
    exports.close()
  } finally { f.cleanup() }
})

test('the storage view answers while a tree walk is still running', async () => {
  // a walk that never ends: a storage view that waited on it would never answer
  const f = fixture({ stats: () => new Promise(() => {}) })
  const g = f.groups()
  try {
    const answer = await Promise.race([
      R.handle(g, { method: 'GET', path: `/api/projects/${P}/storage` }),
      new Promise((resolve) => setTimeout(() => resolve('waited'), 5000)),
    ])
    assert.notEqual(answer, 'waited', 'the storage view waited for a tree walk')
    assert.equal(answer.status, 200, JSON.stringify(answer.body))
    assert.equal('main' in answer.body, false, 'main\'s counts are the stats route\'s')
    assert.equal('size' in answer.body, false, 'the Size is the size route\'s')
    assert.equal(answer.body.store.size, 4096)
    assert.equal(f.walks(), 0)
  } finally { await close(g); f.cleanup() }
})
