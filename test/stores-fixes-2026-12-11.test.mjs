// The stores area's fixes from the 2026-12-11 tutorial pass
// (docs/ux-pass/2026-12-11/tutorial-issues.md; the lead's list numbers):
// Stats following Commits (7), the Init counted apart (8), one meaning per
// figure (9/10), and the dialogs' and pages' rules that follow.
//   node --test test/stores-fixes-2026-12-11.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-stores-1211-'))
await build({
  absWorkingDir: root,
  stdin: {
    contents: [
      "export { ProjectStorageLedgers, ledgerWrites } from './src/host/routes/project-storage.ts'",
      "export { wroteHistory } from './src/client/storage/history-changes.ts'",
      "export { storeUsage, shareParts, commitTotal, commitsOf } from './src/client/storage/store-page.ts'",
    ].join('\n'),
    resolveDir: root, loader: 'ts',
  },
  outfile: join(out, 'm.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24', logLevel: 'warning',
  packages: 'external',
})
const M = await import(pathToFileURL(join(out, 'm.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))

/** A ledger over a fake CLI whose history the test moves. */
function ledgerFixture() {
  const home = mkdtempSync(join(tmpdir(), 'stores-ledger-'))
  const state = {
    branches: [{ branch: 'main', commit: 'L1' }, { branch: 'work', commit: 'w1', forked_from: 'L1' }, { branch: 'idle', commit: 'L1', forked_from: 'L1' }],
    commits: {
      work: [{ commit: 'w1', via: 'workspace', created_at: '2026-12-11T10:00:00Z', size: 20, new_stored_bytes: 956, message: 'one' }],
      main: [{ commit: 'L1', via: 'init', size: 16_000 }],
    },
  }
  const lfs = () => ({
    branch: { list: async () => ({ items: state.branches, next_cursor: null }) },
    commit: { list: async (_p, branch) => ({ items: state.commits[branch] ?? [], next_cursor: null }), },
  })
  let now = 1_000_000
  const ledgers = new M.ProjectStorageLedgers(home, home, lfs, () => {}, () => now)
  const view = async () => { await ledgers.view('t4/todo', 1); await ledgers.settle('t4/todo', 1); return ledgers.view('t4/todo', 1, { quiet: true }) }
  return { home, state, ledgers, view, tick: (ms) => { now += ms } }
}

test('7: a Commit seen in the call log is counted on the next read, not 15 s later', async () => {
  const f = ledgerFixture()
  try {
    assert.equal((await f.view()).totals.saves, 1)
    // a second Commit 3 s later (the tutorial's "1 saves" with 2 Commits)
    f.state.commits.work.unshift({ commit: 'w2', via: 'workspace', created_at: '2026-12-11T10:00:03Z', size: 20, new_stored_bytes: 400, message: 'two' })
    f.state.branches[1] = { ...f.state.branches[1], commit: 'w2' }
    f.tick(3000)
    assert.equal((await f.view()).totals.saves, 1, 'no write seen: the count of 3 s ago is reused (a page asks often)')
    f.ledgers.changed(['t4/todo'])
    f.tick(1)
    const after = await f.view()
    assert.equal(after.totals.saves, 2, 'the write seen in the call log makes this read count again')
    assert.equal(after.totals.stored, 1356)
    // a write to another project leaves this one's count alone; an unreadable log ('all') does not
    f.tick(1000)
    f.ledgers.changed(['t4/other'])
    f.state.commits.work.unshift({ commit: 'w3', via: 'workspace', created_at: '2026-12-11T10:00:05Z', size: 20, new_stored_bytes: 1, message: 'three' })
    f.state.branches[1] = { ...f.state.branches[1], commit: 'w3' }
    assert.equal((await f.view()).totals.saves, 2)
    f.ledgers.changed('all')
    assert.equal((await f.view()).totals.saves, 3)
  } finally { rmSync(f.home, { recursive: true, force: true }) }
})

test('7: a write seen while a count runs leaves the next read counting again', async () => {
  const f = ledgerFixture()
  try {
    // the count starts, then the write lands before it ends
    const first = f.ledgers.view('t4/todo', 1)
    f.ledgers.changed(['t4/todo'])
    await first
    await f.ledgers.settle('t4/todo', 1)
    f.state.commits.work.unshift({ commit: 'w2', via: 'workspace', created_at: '2026-12-11T10:00:03Z', size: 20, new_stored_bytes: 4, message: 'two' })
    f.state.branches[1] = { ...f.state.branches[1], commit: 'w2' }
    assert.equal((await f.view()).totals.saves, 2, 'the running count read before the write: it is not reused')
  } finally { rmSync(f.home, { recursive: true, force: true }) }
})

test('8: the Init is counted apart from the publications; every Commit and every Branch are counted', async () => {
  const f = ledgerFixture()
  try {
    f.state.commits.main.unshift({ commit: 'L2', via: 'publish', source_branch: 'work', size: 16_020 })
    f.state.branches[0] = { branch: 'main', commit: 'L2' }
    const t = (await f.view()).totals
    assert.equal(t.init, 1)
    assert.equal(t.initLogical, 16_000)
    assert.equal(t.publications, 1, 'the Init is no publication ("Publications to main 1" was the import)')
    assert.equal(t.commits, 3, 'the save, the publication and the Init')
    assert.equal(t.branches, 3, 'main, work and idle (no save of its own) are all Branches')
    assert.equal(t.savedBranches, 1)
  } finally { rmSync(f.home, { recursive: true, force: true }) }
})

test('7: which call-log batches recount which ledgers', () => {
  assert.deepEqual(M.ledgerWrites({ calls: ['file.write'], projects: ['s/p'], unknown: false }), ['s/p'])
  // `workspace commit box:work` names the Workspace, not the project
  assert.equal(M.ledgerWrites({ calls: ['workspace.commit'], projects: [], unknown: false }), 'all')
  assert.equal(M.ledgerWrites({ calls: ['workspace.mount'], projects: [], unknown: false }), null)
  assert.equal(M.ledgerWrites({ calls: ['machine.start', 'sandbox.create'], projects: [], unknown: false }), null)
  assert.equal(M.ledgerWrites({ calls: [], projects: [], unknown: true }), 'all')
  assert.deepEqual(M.ledgerWrites({ calls: ['branch.fork', 'machine.stop'], projects: ['s/p'], unknown: false }), ['s/p'])
})

test('7: the pages read again on a write to their project or Store', () => {
  const ev = (data) => ({ type: 'layerfs-changed', data })
  const of = { store: 't4', project: 't4/todo' }
  assert.equal(M.wroteHistory(ev({ calls: ['file.write'], families: ['file'], projects: ['t4/todo'], stores: ['t4'] }), of), true)
  assert.equal(M.wroteHistory(ev({ calls: ['file.write'], families: ['file'], projects: ['t4/other'], stores: ['t4'] }), of), false)
  assert.equal(M.wroteHistory(ev({ calls: ['file.write'], families: ['file'], projects: ['t4/other'], stores: ['t4'] }), { store: 't4' }), true, 'the Store page follows every project of it')
  assert.equal(M.wroteHistory(ev({ calls: ['workspace.commit'], families: ['workspace'], projects: [], stores: [] }), of), true)
  assert.equal(M.wroteHistory(ev({ calls: ['workspace.unmount'], families: ['workspace'], projects: [], stores: [] }), of), false)
  assert.equal(M.wroteHistory(ev({ calls: ['machine.start'], families: ['machine'], projects: [], stores: [] }), of), false)
  assert.equal(M.wroteHistory(ev({ unknown: true }), of), true)
  assert.equal(M.wroteHistory(undefined, of), false)
})

test('9/10: a Store\'s Usage adds up to the Size the head shows; packed data splits into saves and the rest', () => {
  // t3-sqlite after the tutorial: the head said "Size 17.0 KB" (packed data) while Stats said "Store file 324 KB"
  const stats = { engine: 'sqlite', size: 331_776, file_bytes: 323_584, stored_bytes: 17_000, metadata_bytes: 280_000, reusable_bytes: 28_672 }
  const projects = [
    { name: 'todo', totals: { saves: 1, stored: 956 }, partial: false },
    { name: 'notes', totals: { saves: 2, stored: 2044 }, partial: false },
  ]
  const u = M.storeUsage(stats, projects)
  assert.equal(u.size, 331_776, 'the Size is LayerFS\'s `size`, the file with its write-ahead log')
  assert.equal(u.parts.reduce((a, p) => a + p.bytes, 0), 331_776, 'the parts add up to the Size')
  assert.deepEqual(u.parts.map((p) => p.key), ['stored', 'metadata', 'free', 'wal'])
  assert.equal(u.packed, 17_000)
  assert.deepEqual(u.projects, [{ name: 'notes', bytes: 2044 }, { name: 'todo', bytes: 956 }])
  assert.equal(u.rest, 14_000, 'Init imports and publications: in the Store\'s packed data, in no save')
  // a ledger still counting: no rest is claimed
  assert.equal(M.storeUsage(stats, [{ name: 'todo', totals: null, partial: true }]).rest, null)
  // after a compaction LayerFS's packed data is 0 while the file is 268 KiB: the Size stays the file
  const compacted = M.storeUsage({ engine: 'sqlite', size: 274_432, file_bytes: 274_432, stored_bytes: 0, metadata_bytes: 274_432, reusable_bytes: 0 }, [])
  assert.equal(compacted.size, 274_432)
  assert.equal(compacted.rest, 0)
})

test('8: the share bar names the rest by what it is (this project\'s Init and publications, other projects)', () => {
  // t4-store: todo's one save 956 B of 17.0 KB packed; the rest was "rest of the Store", though it was todo's import
  assert.deepEqual(M.shareParts(956, 17_000, 1), { pct: 5.6, rest: 16_044, others: 0 })
  assert.deepEqual(M.shareParts(956, 17_000, 3), { pct: 5.6, rest: 16_044, others: 2 })
  assert.equal(M.shareParts(956, null, 1), null)
})

test('9/10: a Store\'s History counts every Commit (Init and publications too), not only side-Branch saves', () => {
  const p = (totals) => ({ name: 'x', totals, partial: false, building: null, error: null })
  // the t3 Store after Init and two forks: "History 0 commits" before
  assert.equal(M.commitTotal([p({ commits: 1, saves: 0, branches: 3 })]).commits, 1)
  assert.equal(M.commitsOf({ saves: 4 }), 4, 'an answer without `commits` counts its saves')
  assert.equal(M.commitsOf(null), null)
})

import { readFileSync } from 'node:fs'
const src = (p) => readFileSync(join(root, p), 'utf8')
/** The declarations of `selector`'s top-level rule in a CSS file. */
const rule = (css, selector) => css.match(new RegExp(`(?:^|\\n)${selector.replace('.', '\\.')}\\s*\\{([^}]*)\\}`))?.[1] ?? ''

test('13: the export dialog\'s version map keeps its controls in the map, not at the page\'s bottom right', () => {
  // History's dock goes `position: fixed` when its container is ≤900px wide, and the dialog is 920px with padding
  const history = src('src/client/files/History.module.css')
  assert.match(history, /@container history \(max-width: 900px\)\s*\{\s*\.dock\s*\{[^}]*position: fixed/)
  // so the map's wrapper is the containing block of fixed descendants (contain: layout)
  assert.match(rule(src('src/client/exports/ExportDialog.module.css'), '.fill'), /contain:\s*layout/)
  assert.match(src('src/client/exports/ExportDialog.tsx'), /<ProjectHistory [^>]*className=\{css\.fill\}/)
})

test('35: an export reading its version says so, never "Waiting for another export" (no export waits for another)', async () => {
  const o = mkdtempSync(join(root, 'lib', '.test-stores-1211-x-'))
  try {
    await build({ absWorkingDir: root, stdin: { contents: "export { ProjectExports } from './src/host/routes/project-exports.ts'\nexport { exportEn, exportZh } from './src/client/exports/locale.ts'", resolveDir: root, loader: 'ts' },
      outfile: join(o, 'x.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24', logLevel: 'warning', packages: 'external' })
    const X = await import(pathToFileURL(join(o, 'x.mjs')).href)
    const folder = mkdtempSync(join(tmpdir(), 'stores-export-'))
    const asked = []
    const pending = new Promise(() => {})
    const host = { lfs: () => ({ project: { stats: async (p) => { asked.push(p); return pending } } }), emit: () => {}, log: () => {} }
    const exports = new X.ProjectExports(host)
    const job = exports.start({ project: 't4/todo', folder })
    await new Promise((r) => setTimeout(r, 0))
    // the one export, in its first phase, is reading its version (project stats) at once
    assert.equal(job.phase, 'queued')
    assert.deepEqual(asked, ['t4/todo'])
    assert.equal(exports.list().exports.filter((j) => j.id !== job.id).length, 0)
    assert.doesNotMatch(X.exportEn.export_queued, /another/i)
    assert.doesNotMatch(X.exportZh.export_queued, /另一个/)
    rmSync(folder, { recursive: true, force: true })
  } finally { rmSync(o, { recursive: true, force: true }) }
})

test('12: Browse opens the host\'s folder dialog only for a person on that computer, and fills only their pick', async () => {
  const o = mkdtempSync(join(root, 'lib', '.test-stores-1211-p-'))
  try {
    await build({ absWorkingDir: root, stdin: { contents: "export * from './src/client/picker/host-picker.ts'", resolveDir: root, loader: 'ts' },
      outfile: join(o, 'p.mjs'), bundle: true, format: 'esm', platform: 'neutral', target: 'es2022', logLevel: 'warning', packages: 'external' })
    const P = await import(pathToFileURL(join(o, 'p.mjs')).href)
    let opened = 0, answer = '/Users/me/notes', typed = null
    const api = { pickDirectory: async () => { opened++; if (typed !== null) field = typed; return answer } }
    let field = ''
    const here = { hostname: '127.0.0.1', webdriver: false }
    // the tutorial's headless browser and a browser on another computer: nothing opens on the host
    assert.equal(await P.pickFolderHere(api, () => field, { hostname: '127.0.0.1', webdriver: true }), 'elsewhere')
    assert.equal(await P.pickFolderHere(api, () => field, { hostname: '192.168.1.20', webdriver: false }), 'elsewhere')
    assert.equal(opened, 0)
    assert.equal(P.pickHereAllowed({ hostname: 'localhost', webdriver: false }), true)
    assert.equal(P.pickHereAllowed({ hostname: '[::1]', webdriver: false }), true)
    // the person's pick
    assert.equal(await P.pickFolderHere(api, () => field, here), '/Users/me/notes')
    // Cancel, or an answer that is no folder path: the field stays
    answer = null
    assert.equal(await P.pickFolderHere(api, () => field, here), null)
    answer = 'notes'
    assert.equal(await P.pickFolderHere(api, () => field, here), null)
    // the person typed while the dialog was open: their typing wins
    answer = '/Users/me/other'; typed = '/Users/me/typed'
    assert.equal(await P.pickFolderHere(api, () => field, here), null)
    // every native pick in the stores area goes through this rule
    for (const f of ['src/client/picker/NewProjectForm.tsx', 'src/client/projects/setup/ProjectDialog.tsx', 'src/client/exports/Export.tsx']) {
      assert.doesNotMatch(src(f), /api\.pickDirectory\(\)/, f)
      assert.match(src(f), /pickFolderHere\(api,/, f)
    }
  } finally { rmSync(o, { recursive: true, force: true }) }
})

test('20, 21, 36: Create keeps the person\'s machine and their own last Store; drafts are not counted; a project can be made without a session', async () => {
  const o = mkdtempSync(join(root, 'lib', '.test-stores-1211-s-'))
  try {
    await build({ absWorkingDir: root, stdin: { contents: "export { machineAfterChoice, lastUsedStore } from './src/client/projects/setup/model.ts'\nexport { countedSessions } from './src/client/storage/project-list.ts'", resolveDir: root, loader: 'ts' },
      outfile: join(o, 's.mjs'), bundle: true, format: 'esm', platform: 'neutral', target: 'es2022', logLevel: 'warning', packages: 'external' })
    const S = await import(pathToFileURL(join(o, 's.mjs')).href)
    // existing `tutorial` on docker shown, then New SQLite Store: the Machine stays docker (it moved to macos-host)
    assert.equal(S.machineAfterChoice({ kind: 'sqlite' }, 'sqlite', 'docker'), 'docker')
    assert.equal(S.machineAfterChoice({ kind: 'existing', store: 'notes' }, 'sqlite', 'docker'), null, 'an existing Store shows its own machine')
    assert.equal(S.machineAfterChoice({ kind: 'sqlite' }, 'postgresql', 'docker'), null, 'from PostgreSQL: the default machine')
    // Import and open's draft is not "1 session"
    assert.deepEqual(S.countedSessions([{ sessionId: 'a', state: 'pending' }, { sessionId: 'b', state: 'bound' }, { sessionId: 'c', state: 'local' }]).map((s) => s.sessionId), ['b', 'c'])
    const dialog = src('src/client/projects/setup/ProjectDialog.tsx')
    assert.match(dialog, /lastUsedStore\(lastStore\(\), stores\)/, 'the last-used Store is this browser\'s')
    assert.match(dialog, /if \(step\.id === 'init'\) rememberStore\(/)
    assert.match(dialog, /filter\(\(step\) => open \|\| step\.id !== 'open'\)/, 'Create / Import alone runs no open step')
    // 36: a tile says its machine and count, and last used beside them (not instead of the count)
    assert.match(dialog, /\[machineWord\(s\.machine \?\? ''\), countWords\(s\), s\.name === last\?\.name \? t\('lastUsedNote'\) : null\]/)
    assert.match(src('src/client/storage/ProjectTable.tsx'), /const local = r\.sessions \? countedSessions\(r\.sessions\) : null/)
  } finally { rmSync(o, { recursive: true, force: true }) }
})

test('25: deleting a project lands on its Store\'s page (from the project page) and says so', async () => {
  const page = src('src/client/storage/StoragePage.tsx')
  assert.match(page, /onRemoved=\{\(\) => \{ reload\(\); reloadCatalog\(\); close\(id\); open\(`store:\$\{store\}`\); say\(t\('toastProjectDeleted'/)
  assert.match(page, /close\(`project:\$\{store\}\/\$\{project\}`\); say\(t\('toastProjectDeleted'/, 'from Home too, a toast')
  // the page history this relies on: closing the project and visiting its Store leaves the Store current
  const o = mkdtempSync(join(root, 'lib', '.test-stores-1211-t-'))
  try {
    await build({ absWorkingDir: root, stdin: { contents: "export * from './src/client/storage/tabs.ts'", resolveDir: root, loader: 'ts' },
      outfile: join(o, 't.mjs'), bundle: true, format: 'esm', platform: 'neutral', target: 'es2022', logLevel: 'warning', packages: 'external' })
    const T = await import(pathToFileURL(join(o, 't.mjs')).href)
    // Home, then a machine page, then the project: "returned to the previous page" was the machine page
    let h = { stack: ['overview', 'machine:docker', 'project:t4/todo'], at: 2 }
    h = T.forgetPages(h, (p) => T.underPage(p, 'project:t4/todo'))
    assert.equal(h.stack[h.at], 'machine:docker')
    h = T.visitPage(h, 'store:t4')
    assert.equal(h.stack[h.at], 'store:t4')
  } finally { rmSync(o, { recursive: true, force: true }) }
})

test('24, 26/27, 38/40: a Store\'s machine row says why it can\'t be detached, confirms Detach, shows a new Sandbox; one word per action', async () => {
  const o = mkdtempSync(join(root, 'lib', '.test-stores-1211-m-'))
  try {
    await build({ absWorkingDir: root, stdin: { contents: "export { detachBlocked, newSandboxRows } from './src/client/storage/store-page.ts'\nexport { locales } from './src/client/storage/locale.ts'", resolveDir: root, loader: 'ts' },
      outfile: join(o, 'm.mjs'), bundle: true, format: 'esm', platform: 'neutral', target: 'es2022', logLevel: 'warning', packages: 'external' })
    const L = await import(pathToFileURL(join(o, 'm.mjs')).href)
    const en = L.locales.en
    const words = (key, vars) => en[key].replace(/\{(\w+)\}/g, (_, k) => String(vars[k]))
    assert.equal(L.detachBlocked(0, 'docker', words), null)
    assert.equal(L.detachBlocked(1, 'docker', words), 'A Sandbox of this Store is on docker: delete it to detach the machine')
    assert.match(L.detachBlocked(2, 'docker', words), /^2 Sandboxes .*delete them/, 'no "1 Sandboxes", and the verb is the menu\'s (Delete Sandbox), not "close"')
    // a Sandbox made from the row shows at once, then with its state, and leaves once it is the Store's
    assert.deepEqual(L.newSandboxRows([{ name: 'sandbox-1' }], [], []), [{ name: 'sandbox-1', state: null }])
    assert.deepEqual(L.newSandboxRows([{ name: 'sandbox-1' }], [], [{ name: 'sandbox-1', state: 'ready' }]), [{ name: 'sandbox-1', state: 'ready' }])
    assert.deepEqual(L.newSandboxRows([{ name: 'sandbox-1' }], ['sandbox-1'], [{ name: 'sandbox-1', state: 'ready' }]), [])
    // one verb per action in the stores area
    assert.equal(en.smRemoveSandbox, 'Delete Sandbox…')
    assert.equal(en.moveTo, en.ssMoveTo)
    assert.equal(en.rowAttachMachineMenu, en.rowAttachMachine)
    assert.equal(en.msPushHere, 'Move a Store here')
  } finally { rmSync(o, { recursive: true, force: true }) }
  const page = src('src/client/storage/StoragePage.tsx')
  assert.match(page, /detach: \(machine\) => setDialog\(\{\s*kind: 'confirm', title: t\('detachTitle'/, 'Detach is confirmed')
  assert.match(page, /say\(t\('toastDetached'/)
  const machines = src('src/client/storage/StoreMachines.tsx')
  assert.match(machines, /data-detach-blocked=\{name\}>\{busy\}/, 'the reason is in the row')
  assert.doesNotMatch(machines, /project=\{s\.projects\[0\]/, 'no Sandbox named after an arbitrary project')
  assert.match(machines, /onCreated=\{\(input\) => setMade/)
})

test('28: Add machine says a taken name as it is typed and keeps Create off; the VM being made is not one of "your other VMs"', async () => {
  const o = mkdtempSync(join(root, 'lib', '.test-stores-1211-a-'))
  try {
    await build({ absWorkingDir: root, stdin: { contents: "export { vmErrors, roomOf } from './src/client/machines/model.ts'", resolveDir: root, loader: 'ts' },
      outfile: join(o, 'a.mjs'), bundle: true, format: 'esm', platform: 'neutral', target: 'es2022', logLevel: 'warning', packages: 'external' })
    const A = await import(pathToFileURL(join(o, 'a.mjs')).href)
    const dialog = src('src/client/machines/AddMachineDialog.tsx')
    // the dialog's own rule, its types stripped
    const live = new Function(`return (${dialog.match(/export const liveErrors = (\([^\n]+)/)[1].replace(/: FormErrors/g, '')})`)()
    const machines = [{ name: 'lima1', platform: 'lima', cpus: 2, memory: 4 * 2 ** 30 }]
    const form = { name: 'lima1', cpus: '2', memory: '4G', disk: '20G' }
    assert.equal(live(A.vmErrors(form, machines)).name.key, 'errNameTaken')
    assert.equal(live(A.vmErrors({ ...form, name: 'docker' }, machines)).name.key, 'errNameBuiltIn')
    assert.deepEqual(live(A.vmErrors({ ...form, name: 'lima2', cpus: 'x' }, machines)), {}, 'a bad size waits for Create')
    assert.match(dialog, /disabled=\{busy \|\| !!liveErrors\(errors\)\.name\}/)
    // while lima2 is made it is listed: the room line and the name check use the others
    assert.match(dialog, /const others = submitted \? view\.machines\.filter\(\(m\) => m\.name !== submitted\) : view\.machines/)
    assert.match(dialog, /<RoomLine view=\{view\} machines=\{others\}/)
    const making = [...machines, { name: 'lima2', platform: 'lima', cpus: 2, memory: 4 * 2 ** 30 }]
    assert.equal(A.roomOf({ cpus: 8, memory: 16 * 2 ** 30, diskFree: null }, making.filter((m) => m.name !== 'lima2'), { cpus: 2, memory: null, disk: null }).others.count, 1)
    // the keep-open note is its own line, not in the sticky actions row
    assert.match(dialog, /\{busy && <p className=\{css\.muted\} role="status" data-keep-open="">/)
  } finally { rmSync(o, { recursive: true, force: true }) }
})

test('29: Jump to puts a Store or machine named exactly as typed above the projects in it', async () => {
  const o = mkdtempSync(join(root, 'lib', '.test-stores-1211-j-'))
  try {
    await build({ absWorkingDir: root, stdin: { contents: "export { rankJump } from './src/client/storage/jump-rank.ts'", resolveDir: root, loader: 'ts' },
      outfile: join(o, 'j.mjs'), bundle: true, format: 'esm', platform: 'neutral', target: 'es2022', logLevel: 'warning', packages: 'external' })
    assert.match(src('src/client/storage/Nav.tsx'), /return rankJump\(entries, q\)/)
    const { rankJump } = await import(pathToFileURL(join(o, 'j.mjs')).href)
    const rows = [
      { label: 'todo', where: 't3-sqlite', group: 'Projects' },
      { label: 'notes', where: 't3-sqlite', group: 'Projects' },
      { label: 't3-sqlite', where: 'docker', group: 'Stores' },
      { label: 't3-sqlite-old', where: 'docker', group: 'Stores' },
      { label: 'docker', where: '', group: 'Machines' },
    ]
    assert.deepEqual(rankJump(rows, 't3-sqlite').map((r) => r.label), ['t3-sqlite', 'todo', 'notes', 't3-sqlite-old'])
    assert.equal(rankJump(rows, 'Docker')[0].label, 'docker')
    // a partial query keeps the groups' order
    assert.deepEqual(rankJump(rows, 't3').map((r) => r.label), ['todo', 'notes', 't3-sqlite', 't3-sqlite-old'])
  } finally { rmSync(o, { recursive: true, force: true }) }
})

test('87: Lima\'s mark is the "L" cut out of a tile in its blue, not a bare letter; other marks fill as before', () => {
  const icons = src('src/client/machines/icons.tsx')
  const lima = icons.match(/const LIMA: BrandMark = \{([\s\S]*?)\n\}/)[1]
  assert.match(lima, /viewBox: '0 0 16 16'/)
  assert.match(lima, /evenodd: true/)
  // two subpaths: the tile and the L, so even-odd leaves the L as a hole
  assert.equal(lima.match(/path: '([^']+)'/)[1].match(/[Mm]/g).length, 2)
  assert.match(icons, /fillRule=\{icon\.evenodd \? 'evenodd' : undefined\}/)
})

test('38: counts in the stores area have a form for one (no "1 merges", "+1 machines", "1 projects will")', () => {
  const uses = (file, one, many) => assert.match(src(file), new RegExp(`=== 1 \\? '${one}' : '${many}'`), `${file}: ${many}`)
  uses('src/client/storage/ProjectTable.tsx', 'pkMergesOne', 'pkMergesN')
  uses('src/client/storage/StoreRows.tsx', 'pkUsedByOne', 'pkUsedBy')
  uses('src/client/storage/StoreRows.tsx', 'rowMoreMachinesOne', 'rowMoreMachines')
  uses('src/client/storage/StoragePage.tsx', 'pgDisconnectBodyOne', 'pgDisconnectBody')
  uses('src/client/storage/ProjectStorage.tsx', 'psSavesOne', 'psSavesN')
})
