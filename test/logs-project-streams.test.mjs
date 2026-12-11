// A Store search (the Store page's Activity, "All in Logs", `<store>/` in the
// Logs page's search box) is LayerFS's own `home log --store`: one native page,
// never partial, removed projects included. A CLI without `--store`, and any
// other project search, reads each matching project with `home log --project`,
// merged newest first: other projects' calls (dsh-admin's polling of another
// Store) never fill the scan budget, so a Store's writes are found however much
// else the home logged since. "More" walks the merged set with no gap and no
// repeat, and a search the project list cannot serve is filtered here as before.
//   node --test test/logs-project-streams.test.mjs
import assert from 'node:assert/strict'
import test from 'node:test'
import { FILTER_BUDGET, PROJECT_STREAMS, forgetProjects, readCalls } from '../src/host/logs/source.ts'
import { writeRows, writesCall } from './write-class.mjs'

/**
 * A fake native home: `home.log --detail` pages over `lines` (newest first),
 * applying `--project` (and, for a CLI with them, `--store` and `--writes`)
 * exactly as LayerFS does; `project.list` lists `projects`.
 */
function nativeHome(lines, projects, { listFails = false, native = [] } = {}) {
  let calls = 0
  const lfs = {
    discovery: async () => ({
      calls: [{ family: 'home', call: 'log', options: ['call', 'project', 'client', 'tag', 'outcome', 'since', 'limit', 'cursor', ...native].map((name) => ({ name })) }, ...writeRows()],
    }),
    lfs: {
      project: {
        list: async () => {
          if (listFails) throw Object.assign(new Error('Store down'), { code: 'Unavailable' })
          return { items: projects.map((project) => ({ project })) }
        },
      },
      home: {
        log: async ({ limit = 100, cursor, project, store, writes } = {}) => {
          calls++
          const filtered = lines.filter((entry) => (!project || entry.project === project)
            && (!store || entry.project?.split('/')[0] === store) && (!writes || writesCall(entry.argv)))
          const start = cursor ? Number(cursor.split(':')[1]) : 0
          const page = filtered.slice(start, start + limit)
          const next = start + page.length < filtered.length ? `${project ?? '*'}:${start + page.length}` : undefined
          return {
            items: page.map((entry) => ({
              logged_at: new Date(entry.at).toISOString(), duration_ms: 1, client: 'cli', argv: entry.argv, outcome: 'ok',
              caller: entry.caller, ...(entry.project ? { project: entry.project } : {}),
            })),
            ...(next ? { next_cursor: next } : {}), skipped: 0,
          }
        },
      },
    },
  }
  return { lfs, calls: () => calls }
}

const T0 = Date.parse('2026-12-11T00:00:00Z')
/** `n` lines newest first, one a second; `pick(i)` makes line `i`. */
function log(n, pick) {
  return Array.from({ length: n }, (_, i) => ({ at: T0 - i * 1000, ...pick(i) }))
}
const read = (project) => ({ caller: 'dsh-admin', project, argv: ['file', 'read', project, 'main', '/a'] })
const write = (project, call = 'fork') => ({ caller: 'agent', project, argv: ['branch', call, project, 'main', 'b'] })

/** Every page of a read, following `next`. */
async function walk(lfs, args) {
  const all = []
  let cursor
  for (let round = 0; round < 200; round++) {
    const page = await readCalls(lfs, { ...args, ...(cursor ? { cursor } : {}) })
    all.push(...page.lines)
    if (!page.has_more) return all
    cursor = page.next
  }
  throw new Error('walk did not end')
}

test('Store Activity is one native --store --writes page: never partial, removed projects included', async () => {
  // 20 000 newest lines are dsh-admin reads of another Store; tutorial's writes come after them,
  // some on a project that was removed since (no longer in the project list).
  const lines = log(30_000, (i) => i < 20_000 ? read('lab/layerfs') : i % 50 === 0 ? write(i % 100 ? 'tutorial/tiny-site' : 'tutorial/gone') : read('tutorial/tiny-site'))
  const { lfs, calls } = nativeHome(lines, ['lab/layerfs', 'tutorial/tiny-site'], { native: ['store', 'writes'] })
  forgetProjects(lfs)
  const expected = lines.filter((l) => l.project?.startsWith('tutorial/') && writesCall(l.argv)).slice(0, 20).map((l) => `${l.at}|${l.project}`)
  for (const args of [{ store: 'tutorial', writes: true, limit: 20 }, { project: 'tutorial/', writes: true, limit: 20 }]) {
    const before = calls()
    const page = await readCalls(lfs, args)
    assert.equal(calls() - before, 1, `one CLI page: ${JSON.stringify(args)}`)
    assert.equal(page.partial, undefined)
    assert.deepEqual(page.lines.map((l) => `${l.at}|${l.project}`), expected, 'newest first, the removed project\'s writes included')
  }
})

test('a CLI without --store: a Store\'s writes are found under thousands of newer reads on another Store', async () => {
  // 20 000 newest lines are dsh-admin reads of another Store; tutorial's writes come after them.
  const lines = log(30_000, (i) => i < 20_000 ? read('lab/layerfs') : i % 50 === 0 ? write(i % 100 ? 'tutorial/tiny-site' : 'tutorial/notes') : read('tutorial/tiny-site'))
  const { lfs, calls } = nativeHome(lines, ['lab/layerfs', 'tutorial/notes', 'tutorial/tiny-site'])
  forgetProjects(lfs)
  const page = await readCalls(lfs, { project: 'tutorial/', writes: true, limit: 20 })
  assert.equal(page.lines.length, 20, 'the newest 20 writes, not an empty partial answer')
  assert.equal(page.partial, undefined)
  const expected = lines.filter((l) => l.project?.startsWith('tutorial/') && writesCall(l.argv)).slice(0, 20).map((l) => l.at)
  assert.deepEqual(page.lines.map((l) => l.at), expected, 'newest first, both projects merged')
  assert.ok(page.lines.every((l) => l.project?.startsWith('tutorial/')), 'each line keeps LayerFS\'s project')
  assert.ok(calls() <= FILTER_BUDGET + 1, `bounded: ${calls()} CLI pages`)
})

test('a project search walks the merged set with no gap and no repeat', async () => {
  const projects = ['s/a', 's/b', 's/c', 'other/a']
  // irregular interleaving: some projects quiet for long stretches
  const lines = log(12_000, (i) => {
    const p = i % 7 === 0 ? 's/a' : i % 11 === 0 ? 's/b' : i > 6000 && i % 13 === 0 ? 's/c' : 'other/a'
    return i % 3 === 0 ? write(p) : read(p)
  })
  const { lfs } = nativeHome(lines, projects)
  forgetProjects(lfs)
  for (const args of [{ project: 's/', limit: 50 }, { project: 's/', writes: true, limit: 37 }, { project: 'S/B', writes: true, limit: 100 }]) {
    const got = await walk(lfs, args)
    const text = args.project.toLowerCase()
    const expected = lines.filter((l) => l.project.includes(text) && (!args.writes || writesCall(l.argv)))
    assert.deepEqual(got.map((l) => `${l.at}|${l.project}`), expected.map((l) => `${l.at}|${l.project}`), JSON.stringify(args))
  }
})

test('a budget-stopped merge returns only lines no unread page can precede, and carries on', async () => {
  // s/a writes are rare (deep in its stream); s/b has writes at the top.
  const lines = log(40_000, (i) => {
    if (i % 2 === 0) return i === 39_998 ? write('s/a') : read('s/a')
    return i < 200 ? write('s/b') : read('s/b')
  })
  const { lfs } = nativeHome(lines, ['s/a', 's/b'])
  forgetProjects(lfs)
  const first = await readCalls(lfs, { project: 's/', writes: true, limit: 500 })
  assert.equal(first.has_more, true)
  // s/a's unread pages are older than what was scanned of it, so s/b's newer writes are safe to show.
  assert.equal(first.lines.length, 100, 'the writes newer than every unread page are shown')
  assert.equal(first.partial, true, 'the scan stopped at its budget')
  for (let i = 1; i < first.lines.length; i++) assert.ok(first.lines[i - 1].at >= first.lines[i].at, 'newest first')
  const all = await walk(lfs, { project: 's/', writes: true, limit: 500 })
  const expected = lines.filter((l) => writesCall(l.argv)).map((l) => l.at)
  assert.deepEqual(all.map((l) => l.at), expected, 'the walk ends with every write, once')
})

test('a search the project list cannot serve is filtered over the whole log, as before', async () => {
  const many = Array.from({ length: PROJECT_STREAMS + 1 }, (_, i) => `s/p${i}`)
  const lines = log(3000, (i) => i % 5 === 0 ? write(many[i % many.length]) : read(many[i % many.length]))
  for (const [projects, options, search] of [[many, {}, 's/p'], [many, { listFails: true }, 's/p1']]) {
    const { lfs } = nativeHome(lines, projects, options)
    forgetProjects(lfs)
    const got = await walk(lfs, { project: search, writes: true, limit: 100 })
    const expected = lines.filter((l) => l.project.includes(search) && writesCall(l.argv)).map((l) => l.at)
    assert.deepEqual(got.map((l) => l.at), expected)
  }
})
