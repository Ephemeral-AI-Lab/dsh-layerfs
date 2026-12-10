// UI pass 2026-12-10 (docs/ux-pass/2026-12-10/findings.md), findings A–E:
// the terminal's running note, the Size of an Init-only project, the project
// ledger forgetting removed Branches, the short History graph, and what a
// Workspace's Commit is called in the commit detail.
//   node --test test/ux-pass-2026-12-10.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { axisSteps } from '../src/client/files/graph-model.ts'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-ux-pass-1210-'))
await build({
  absWorkingDir: root,
  stdin: {
    contents: [
      "export { ProjectStorageLedgers, forgetRemoved } from './src/host/routes/project-storage.ts'",
      "export { projectRowSize, orderProjects } from './src/client/storage/store-page.ts'",
      "export { savedKindWord } from './src/client/files/labels.ts'",
      "export { filesEn, filesZh } from './src/client/files/locale.ts'",
      "export { locales as machineLocales } from './src/client/machines/locale.ts'",
    ].join('\n'),
    resolveDir: root, loader: 'ts',
  },
  outfile: join(out, 'ux.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24', logLevel: 'warning',
  packages: 'external',
})
const M = await import(pathToFileURL(join(out, 'ux.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))
const src = (path) => readFileSync(join(root, path), 'utf8')

test('A: a running command says its output comes when it ends (LayerFS answers exec output only then)', () => {
  assert.equal(M.machineLocales.en.termOutputAtEnd, 'Output appears when the command ends.')
  assert.ok(M.machineLocales.zh.termOutputAtEnd)
  assert.match(src('src/client/machines/TerminalPane.tsx'), /running && !row\.stdout && !row\.stderr \? t\('termOutputAtEnd'\)/)
})

test('B: a project\'s Size is main\'s files on every page, never a packed-bytes figure (tutorial issues 9/10, 2026-12-11)', () => {
  // was "the larger truthful figure" of packed bytes and main's files: two meanings under one label
  const initOnly = { totals: { saves: 0, stored: 0 }, files: { files: 12, bytes: 612_000, complete: true } }
  assert.deepEqual(M.projectRowSize(initOnly), { bytes: 612_000, complete: true })
  assert.deepEqual(M.projectRowSize({ totals: { stored: 4096 }, files: { files: 1, bytes: 9, complete: true } }), { bytes: 9, complete: true }, 'packed bytes are the Stats tab\'s, not the Size')
  assert.deepEqual(M.projectRowSize({ totals: { stored: 0 }, files: { files: 1, bytes: 9, complete: false } }), { bytes: 9, complete: false })
  assert.equal(M.projectRowSize({ totals: { stored: 4096 }, files: { files: 0, complete: true } }), null, 'main not sized: no number made up')
  assert.equal(M.projectRowSize({ totals: null, files: null }), null)
  // the Size order uses the same figure
  const rows = [
    { name: 'a', totals: { stored: 10 }, files: { files: 1, bytes: 20, complete: true }, last: null, created: 1 },
    { name: 'b', totals: { stored: 0 }, files: { files: 3, bytes: 500, complete: true }, last: null, created: 1 },
  ]
  assert.deepEqual(M.orderProjects(rows, 'size', '').map((p) => p.name), ['b', 'a'])
  // the host reads main's raw size beside its file count
  assert.match(src('src/host/routes/projects.ts'), /bytes: typeof stats\.size === 'number' \? stats\.size : null/)
})

test('C: a refresh drops a removed Branch, so the newest save is a live Branch\'s', async () => {
  const home = mkdtempSync(join(tmpdir(), 'ux-ledger-'))
  try {
    let branches = [
      { branch: 'main', commit: 'L1' },
      { branch: 'keep', commit: 'k2', forked_from: 'L1' },
      { branch: 'ux-edit', commit: 'e1', forked_from: 'L1' },
    ]
    const commits = {
      keep: [
        { commit: 'k2', via: 'workspace', created_at: '2026-12-10T10:00:00Z', size: 10, new_stored_bytes: 100, message: 'keep 2' },
        { commit: 'k1', via: 'file', created_at: '2026-12-10T09:00:00Z', size: 10, new_stored_bytes: 50, message: 'keep 1' },
      ],
      'ux-edit': [{ commit: 'e1', via: 'workspace', created_at: '2026-12-10T11:00:00Z', size: 10, new_stored_bytes: 7, message: 'ux pass: edit README' }],
      main: [{ commit: 'L1', via: 'init', source_branch: null, size: 600 }],
    }
    const lfs = () => ({
      branch: { list: async () => ({ items: branches, next_cursor: null }) },
      commit: { list: async (_project, branch) => ({ items: commits[branch] ?? [], next_cursor: null }) },
    })
    const ledgers = new M.ProjectStorageLedgers(home, home, lfs, () => {})
    const read = async () => { await ledgers.view('ux/proj', 1, { refresh: true }); await ledgers.settle('ux/proj', 1); return ledgers.view('ux/proj', 1, { quiet: true }) }
    let view = await read()
    assert.equal(view.recent.at(-1).branch, 'ux-edit')
    assert.equal(view.totals.saves, 3)
    assert.equal(view.totals.savedBranches, 2)
    assert.equal(view.totals.branches, 3, 'every Branch listed, main included')
    assert.equal(view.totals.stored, 157)
    // `layerfs branch remove ux-edit`
    branches = branches.filter((b) => b.branch !== 'ux-edit')
    view = await read()
    assert.equal(view.recent.at(-1).branch, 'keep', 'the row names a live Branch')
    assert.equal(view.recent.at(-1).message, 'keep 2')
    assert.equal(view.totals.saves, 2)
    assert.equal(view.totals.savedBranches, 1)
    assert.equal(view.totals.branches, 2)
    assert.equal(view.totals.stored, 150)
    // kept on disk: a fresh reader sees the same
    const again = await new M.ProjectStorageLedgers(home, home, lfs, () => {}).view('ux/proj', 1, { quiet: true })
    assert.equal(again.recent.at(-1).branch, 'keep')
  } finally { rmSync(home, { recursive: true, force: true }) }
})

test('C: a renamed Branch is walked again under its new name; a listing without main drops nothing', () => {
  const ledger = { heads: { main: 'L', old: 'o1' }, commits: { o1: [1, 'file', 0, 0, 5, 0, 'old', 'm'] } }
  assert.equal(M.forgetRemoved(ledger, [{ branch: 'old' }]), false, 'no main: not trusted')
  assert.deepEqual(Object.keys(ledger.commits), ['o1'])
  assert.equal(M.forgetRemoved(ledger, [{ branch: 'main' }, { branch: 'new' }]), true)
  assert.deepEqual(ledger.commits, {})
  assert.deepEqual(Object.keys(ledger.heads), ['main'])
})

test('D: a short history sits in the middle of the canvas, with no lone "#0" step label', () => {
  const graph = src('src/client/files/HistoryGraph.tsx')
  assert.match(graph, /const pad = k \? Math\.max\(0, \(size\.width - \(LEFT \+ count \* k \+ TAG_ROOM\)\) \/ 2\) : 0/)
  assert.match(graph, /const left = cam\.left - pad/)
  // the axis labels round steps only past one tick, plus the newest step: never a lone "#0"
  assert.deepEqual(axisSteps(0, 3, 4, 40), [3])
  assert.ok(!axisSteps(0, 1, 2, 40).includes(0))
})

test('E: a Workspace Commit (via workspace) is a Commit; a file call\'s save stays a checkpoint', () => {
  const t = (key) => M.filesEn[key] ?? key
  assert.equal(M.savedKindWord('checkpoint', 'workspace', t), 'Commit')
  assert.equal(M.savedKindWord('checkpoint', 'file', t), 'Checkpoint')
  assert.equal(M.savedKindWord('checkpoint', null, t), 'Checkpoint')
  assert.equal(M.savedKindWord('merge', 'merge', t), 'Merge')
  assert.equal(M.savedKindWord('layer', 'init', t), 'Layer on main')
  assert.ok(M.filesZh.files_commitKind)
  assert.match(src('src/client/files/ProjectHistory.tsx'), /savedKindWord\(selected\.kind, selected\.commit\?\.kind, t\)/)
})
