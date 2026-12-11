// The Store page's tabs and numbers (src/client/storage/store-page.ts): tabs
// per family, the database file's parts, growth runs broken at gaps, project
// shares and hues, card order and search, running Sandboxes and file words.
//   node --test test/store-page.test.mjs
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-store-page-'))
after(() => rmSync(out, { recursive: true, force: true }))
await build({ absWorkingDir: root, stdin: { contents: "export * from './src/client/storage/store-page.ts'\nexport { locales as storageLocales } from './src/client/storage/locale.ts'", resolveDir: root, loader: 'ts' }, outfile: join(out, 'page.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24', logLevel: 'warning' })
const P = await import(pathToFileURL(join(out, 'page.mjs')).href)

const project = (name, over = {}) => ({ name, created: 1000, totals: null, last: null, files: null, partial: false, building: null, error: null, ...over })
const totals = (saves, stored) => ({ saves, merges: 0, branches: 1, stored, metadata: 0, commitLogical: 0, canonical: 0 })

test('the tabs follow the Store family: no Backups tab (backups are turned off)', () => {
  assert.deepEqual(P.storeTabs('sqlite'), ['projects'])
  assert.deepEqual(P.storeTabs('postgresql'), ['projects', 'machines'], 'Machines, where its Sandboxes run')
})

test('file parts are shares of what LayerFS reported (2.0 `stats` bytes); unknown parts are left out', () => {
  const parts = P.fileParts({ stored_bytes: 2001045, metadata_bytes: 227705, reusable_bytes: 0, file_bytes: 2228224 })
  assert.deepEqual(parts.map((p) => p.key), ['stored', 'metadata', 'free'])
  assert.ok(Math.abs(parts.reduce((a, p) => a + p.share, 0) - 1) < 1e-9)
  assert.deepEqual(P.fileParts({ stored_bytes: 10, metadata_bytes: 5, reusable_bytes: null }).map((p) => p.key), ['stored', 'metadata'])
  assert.equal(P.fileParts({ stored_bytes: null, metadata_bytes: null, reusable_bytes: null }), null)
  assert.equal(P.fileParts(undefined), null)
  assert.equal(P.compressionOf({ canonical_bytes: 500, stored_bytes: 100 }), 5)
  assert.equal(P.compressionOf({ canonical_bytes: 500, stored_bytes: 0 }), null)
})

test('metadata packs counted in both stored and metadata are drawn once (demo-studio, 2.0 stats)', () => {
  // LayerFS: stored = every pack body; metadata = metadata packs + page overhead (file - free - stored)
  const stats = { stored_bytes: 46499, metadata_bytes: 344582, reusable_bytes: 0, file_bytes: 372736 }
  assert.equal(P.metadataPackOverlap(stats), 18345)
  const parts = P.fileParts(stats)
  assert.deepEqual(parts.map((p) => [p.key, p.bytes]), [['stored', 28154], ['metadata', 344582], ['free', 0]])
  assert.equal(parts.reduce((a, p) => a + p.bytes, 0), stats.file_bytes, 'the parts add up to the file')
  // nothing reported to subtract from: no overlap, nothing guessed
  assert.equal(P.metadataPackOverlap({ stored_bytes: 10, metadata_bytes: 5, reusable_bytes: null }), 0)
  assert.equal(P.metadataPackOverlap({ stored_bytes: 10, metadata_bytes: 5, file_bytes: 100 }), 0)
  const [[point]] = P.growthRuns({ gapAfterMs: 100, series: [{ identity: 'a', startedAt: 0, points: [{ observedAt: 1, stats }] }] })
  assert.deepEqual([point.stored, point.metadata, point.file], [28154, 344582, 372736])
})

test('growth uses the newest series and breaks at gaps over the journal gap', () => {
  const pt = (observedAt, file) => ({ observedAt, stats: { file_bytes: file, stored_bytes: file / 2, metadata_bytes: 1 } })
  const journal = { gapAfterMs: 100, series: [
    { identity: 'old', startedAt: 0, points: [pt(1, 9)] },
    { identity: 'new', startedAt: 10, points: [pt(30, 3), pt(10, 1), pt(50, 4), pt(300, 8), pt(350, 9)] },
  ] }
  const runs = P.growthRuns(journal)
  assert.deepEqual(runs.map((r) => r.map((p) => p.at)), [[10, 30, 50], [300, 350]])
  assert.equal(runs[1][0].file, 8)
  assert.deepEqual(P.growthRuns({ gapAfterMs: 100, series: [] }), [])
})

test('shares skip projects with nothing counted and keep a hue by name order', () => {
  const rows = [project('web', { totals: totals(3, 300) }), project('api', { totals: totals(1, 100) }), project('docs')]
  const shares = P.projectShares(rows)
  assert.deepEqual(shares.map((s) => [s.name, s.share]), [['web', 0.75], ['api', 0.25]])
  assert.equal(P.hueOf('api', rows), 0)
  assert.equal(P.hueOf('docs', rows), 1)
  assert.equal(P.hueOf('web', rows), 2)
})

test('rows order by last commit, name, commits, branches or size, and search by name', () => {
  const rows = [
    project('b', { last: { id: 'x', time: 50, branch: 'main', message: '' }, totals: totals(1, 10) }),
    project('a', { created: 10, totals: totals(0, 99) }),
    project('c', { last: { id: 'y', time: 90, branch: 'main', message: '' }, totals: totals(2, 5) }),
  ]
  assert.deepEqual(P.orderProjects(rows, 'recent', '').map((p) => p.name), ['c', 'b', 'a'])
  assert.deepEqual(P.orderProjects(rows, 'name', '').map((p) => p.name), ['a', 'b', 'c'])
  assert.deepEqual(P.orderProjects(rows, 'size', '').map((p) => p.name), ['a', 'b', 'c'])
  assert.deepEqual(P.orderProjects(rows, 'commits', '').map((p) => p.name), ['c', 'b', 'a'])
  assert.deepEqual(P.orderProjects(rows, 'branches', '').map((p) => p.name), ['a', 'b', 'c'])
  assert.deepEqual(P.orderProjects(rows, 'name', ' B ').map((p) => p.name), ['b'])
  assert.deepEqual(rows.map((p) => p.name), ['b', 'a', 'c'], 'the input is not reordered')
})

test('a session-store save reads as its session and event range; other Commits keep their first line', () => {
  assert.deepEqual(P.commitLine({ id: 'x', time: 1, branch: 'dsh.session.939f81ffc31646d8914df60a5d', message: 'dsh session 939f81ff: events 7591..7616 (54925 bytes)' }),
    { session: { id: '939f81ff', range: '7591–7616' }, message: 'dsh session 939f81ff: events 7591..7616 (54925 bytes)', branch: null })
  assert.deepEqual(P.commitLine({ id: 'y', time: 1, branch: 'c1', message: 'b\n\nmore detail' }), { session: null, message: 'b', branch: 'c1' })
  assert.equal(P.commitLine({ id: 'z', time: 1, branch: 'main', message: '' }).message, '')
})

test('running Sandboxes count live daemons of this Store only', () => {
  const counts = P.runningByProject('s', [
    { project: 's/web', live: true }, { project: 's/web', live: true }, { project: 's/web', live: false },
    { project: 's/api', state: 'running' }, { project: 's/api', state: 'running', live: null },
    { project: 'other/web', live: true }, { project: null, live: true },
  ])
  assert.deepEqual([...counts], [['web', 2], ['api', 1]])
})

test('runningByProject counts a 2.0 ready Sandbox when live is not reported', () => {
  assert.deepEqual([...P.runningByProject('s', [{ project: 's/web', state: 'ready' }, { project: 's/web', state: 'ready', live: false }])], [['web', 1]])
})

test('Running now: each running Sandbox holding the Store once, by a daemon of it or a Workspace of its projects', () => {
  // the 3080 lab case: host holds two lab/layerfs Workspaces, sandbox-1/unk/work run a daemon of lab
  const names = P.runningSandboxesOf('lab', [
    { name: 'host', state: 'ready', live: true, stores: ['lab'], projects: ['lab/layerfs'], mounts: [{ project: 'lab/layerfs' }, { project: 'lab/layerfs' }], workspaces: 2 },
    { name: 'sandbox-1', state: 'ready', stores: ['lab'], workspaces: 0 },
    { name: 'unk', state: 'ready', live: null, stores: ['lab'] },
    { name: 'work', state: 'ready', stores: ['build', 'lab'] },
    { name: 'unk-l', state: 'ready', stores: ['unk'] },
    { name: 'gone', state: 'ready', live: false, stores: ['lab'] },
    { name: 'broken', state: 'broken', stores: ['lab'] },
    { name: 'old', state: 'running', project: 'lab/app' },
  ])
  assert.deepEqual(names, ['host', 'old', 'sandbox-1', 'unk', 'work'])
  assert.deepEqual(P.runningSandboxesOf('lab', null), [])
})

test('commit totals say whether every ledger finished, and the file figure marks a cut walk', () => {
  assert.deepEqual(P.commitTotal([project('a', { totals: totals(3, 1) }), project('b', { totals: totals(4, 1) })]), { commits: 7, complete: true, refused: null })
  assert.deepEqual(P.commitTotal([project('a', { totals: totals(3, 1), partial: true })]), { commits: 3, complete: false, refused: null })
  const refused = project('pg', { partial: true, error: { code: 'Unsupported', message: 'no PostgreSQL engine' } })
  assert.deepEqual(P.commitTotal([refused]), { commits: 0, complete: false, refused: 'no PostgreSQL engine' })
  assert.equal(P.stillCounting(refused), false, 'a refused ledger is not polled')
  assert.equal(P.stillCounting(project('a', { partial: true })), true)
  assert.equal(P.stillCounting({ ...refused, building: { branches: 0, branchesTotal: 1, saves: 0 } }), true, 'a new read after a refusal is polled')
  assert.equal(P.stillCounting(project('done', { totals: totals(1, 1) })), false)
  assert.equal(P.filesNumber({ files: 1234, complete: true }), (1234).toLocaleString())
  assert.equal(P.filesNumber({ files: 10000, complete: false }), `${(10000).toLocaleString()}+`)
  assert.equal(P.filesNumber({ files: null, complete: true }), null)
  assert.equal(P.filesNumber(null), null)
})

test('a refused Store read: an older-format Store is outdated with LayerFS’s sentence alone, anything else keeps its message', () => {
  const said = 'SQLite Store schema version 2 (before each Commit recorded its attempt, #776): not supported by this release and not migrated; create a new Store'
  // LayerFS with #776's code: `Unsupported`, raised `OldStore`, with its fix
  assert.deepEqual(P.storeUnread({ code: 'Unsupported', message: said, detail: { code: 'OldStore' }, fix: 'layerfs store remove hh' }),
    { outdated: true, message: said, fix: 'layerfs store remove hh' })
  // a build before it: `Failed`, the sentence inside the open error's Debug text
  const raw = `Store open: physical Store I/O: pack persistence: Refused { status: "${said}" }`
  // keyed on detail.code alone (#804): the sentence of a build before it is cut out, never read as Outdated
  assert.deepEqual(P.storeUnread({ code: 'Failed', message: raw, detail: null }), { outdated: false, message: said, fix: null })
  assert.equal(P.storeUnread({ code: 'Unsupported', message: 'any new wording', detail: { code: 'OldStore' }, fix: 'layerfs store upgrade hh' }).outdated, true)
  const pg = 'PostgreSQL Store schema version 2 (before 2.0\'s ancestor lists and pack directories, #758): not supported by this release and not migrated; create a new Store'
  assert.equal(P.storeUnread({ code: 'Failed', message: `Store open: ${pg}` }).message, pg)
  assert.deepEqual(P.storeUnread({ code: 'Busy', message: 'held', fix: 'layerfs store doctor s' }), { outdated: false, message: 'held', fix: 'layerfs store doctor s' })
  assert.equal(P.storeUnread(undefined), null)
})

test('Activity: a page cut short by its scan budget never reads as "no calls yet"', async () => {
  const { storeActivityView } = await import('../src/client/storage/store-page.ts')
  const write = (at) => ({ at, argv: ['branch', 'fork', 'tutorial/tiny-site', 'main', 'b'], outcome: 'ok' })
  // the scan stopped before a match: there may be older ones
  assert.deepEqual(storeActivityView([{ lines: [], next: 'c1', has_more: true, partial: true }]), { lines: [], older: 'c1', empty: 'notRecent' })
  // the scan reached the end: the Store has none
  assert.deepEqual(storeActivityView([{ lines: [], has_more: false }]), { lines: [], empty: 'none' })
  // nothing read yet
  assert.deepEqual(storeActivityView([]), { lines: [] })
  // Show older appends; a line read twice (a refresh moved the window) shows once, newest first
  const view = storeActivityView([{ lines: [write(30), write(20)], next: 'c1', has_more: true }, { lines: [write(20), write(10)], has_more: false }])
  assert.deepEqual(view.lines.map((l) => l.at), [30, 20, 10])
  assert.equal(view.older, undefined)
  assert.equal(view.empty, undefined)
})

/** The storage locale's words, as the page's `t` says them. */
const say = (lang) => (key, vars = {}) => (P.storageLocales[lang][key] ?? P.storageLocales.en[key]).replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? `{${k}}`)

test('the Store head never says 0 for History it has not counted (stores-act: "0 commits · 1 project · 0 Branches")', () => {
  const t = say('en')
  // the Init and 25 forks with no Commit of their own: the ledger counts the Init and lists every Branch
  const forks = project('site', { totals: { ...totals(0, 0), commits: 1, branches: 26 } })
  assert.deepEqual(P.historyWords(P.storeHistory([forks]), 1, t), { text: '1 commit · 1 project · 26 Branches', tip: null, state: 'counted' })
  // the ledger's read failed before anything was counted: "—" with LayerFS's refusal, never 0
  const refused = project('site', { partial: true, error: { code: 'Busy', message: 'the Store is busy' } })
  const unknown = P.historyWords(P.storeHistory([refused]), 1, t)
  assert.equal(unknown.text, '— commits · 1 project · — Branches')
  assert.equal(unknown.state, 'unknown')
  assert.match(unknown.tip, /LayerFS gives no Commit or Branch count/)
  assert.match(unknown.tip, /\(the Store is busy\)$/)
  assert.doesNotMatch(unknown.text, /\b0\b/)
  // a first read still running: counting, polled, never "0 commits"
  const first = project('site', { partial: true, building: { branches: 0, branchesTotal: 0, saves: 0 } })
  const counting = P.historyWords(P.storeHistory([first]), 1, t)
  assert.equal(counting.text, 'counting commits… · 1 project · — Branches')
  assert.equal(counting.state, 'counting')
  // part way: the Branches are listed, the Commits counted so far
  const part = project('site', { partial: true, building: { branches: 3, branchesTotal: 25, saves: 40 }, totals: { ...totals(40, 0), commits: 40, branches: 26 } })
  assert.equal(P.historyWords(P.storeHistory([part, forks]), 2, t).text, '41 commits so far · 2 projects · 52 Branches')
  // one project not counted makes the Store's sum unknown, not the other project's figure alone
  assert.equal(P.storeHistory([forks, refused]).commits.state, 'unknown')
  // before the projects answered: only the Store record's project count; an empty Store counts 0 for real
  assert.deepEqual(P.historyWords(P.storeHistory(undefined), 1, t), { text: '1 project', tip: null, state: null })
  assert.equal(P.historyWords(P.storeHistory([]), 0, t).text, '0 commits · 0 projects · 0 Branches')
  // the Chinese copy has every word
  assert.equal(P.historyWords(P.storeHistory([refused]), 1, say('zh')).text, '— 次提交 · 1 个项目 · — 个 Branch')
})
