// Sessions bind by use, the client half (docs/specs/sessions-bind-by-use.md):
// the `session.projects` read model, the project picker (default = first
// bound, the choice persisted per session, mentioned projects listed apart),
// Stats' session totals, project tags on LayerFS calls, the store's event
// filter, and the Trajectory checkpoint's per-entry Fork/Restore.
//   node --test test/session-projects.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { miniReact } from './mini-react.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-session-projects-'))
await build({
  absWorkingDir: root,
  stdin: {
    contents: [
      "export { mount, elements, text } from 'react'",
      "export * from './src/client/views/session-projects.ts'",
      "export { pickerEntries, ProjectPicker } from './src/client/views/ProjectPicker.tsx'",
      "export { SessionTotalsPanel } from './src/client/views/StatsView.tsx'",
      "export { opProject } from './src/client/views/project-marks.tsx'",
      "export { checkpointTargets, checkpointEntries } from './src/client/views/trajectory-model.ts'",
      "export { CheckpointActions } from './src/client/views/TrajectoryInspector.tsx'",
      "export { locales as viewsLocales } from './src/client/views/locale.ts'",
    ].join('\n'),
    resolveDir: root, loader: 'tsx',
  },
  outfile: join(out, 'session-projects.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24', logLevel: 'error',
  jsx: 'automatic', loader: { '.module.css': 'local-css', '.css': 'css' }, plugins: [miniReact],
})
const M = await import(pathToFileURL(join(out, 'session-projects.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))

const fill = (text, vars = {}) => text.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? `{${k}}`))
const t = (key, vars) => fill(M.viewsLocales.en[key] ?? key, vars)
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const row = (project, extra = {}) => ({ project, branches: [], first: 'r1', at: '2026-12-11T00:00:00Z', mentioned: false, writes: 0, ...extra })
const LIST = [
  row('lab/app', { branches: ['dsh.a', 'dsh.a.r1'], writes: 4 }),
  row('lab/docs', { branches: [], writes: 0 }),
  row('lab/notes', { first: null, mentioned: true }),
  row('lab/site', { branches: ['dsh.s'], writes: 1, unreachable: 'machine docker is stopped' }),
]

// ---------------------------------------------------------------- the read

test('session.projects: the typed wrapper normalizes the answer (first-use order kept, repeats and nameless rows dropped)', async () => {
  const asked = []
  const api = { op: async (name, args) => { asked.push([name, args]); return { sessionId: 's-root', projects: [{ project: 'a/b', branches: ['x', 3, ''], writes: 2 }, { project: '' }, { project: 'a/b', writes: 9 }, { project: 'c/d', mentioned: true, first: null }] } } }
  const answer = await M.readSessionProjects(api, 's-root')
  assert.deepEqual(asked, [['session.projects', { sessionId: 's-root' }]])
  assert.deepEqual(answer.projects.map((p) => [p.project, p.branches, p.writes, p.mentioned, p.first]), [['a/b', ['x'], 2, false, null], ['c/d', [], 0, true, null]])
})

test('bound and mentioned projects are told apart; tabs need one bound project', () => {
  assert.deepEqual(M.boundProjects(LIST).map((p) => p.project), ['lab/app', 'lab/docs', 'lab/site'])
  assert.deepEqual(M.mentionedProjects(LIST).map((p) => p.project), ['lab/notes'])
  assert.equal(M.hasBound(LIST), true)
  assert.equal(M.hasBound([row('lab/notes', { mentioned: true })]), false, 'mentioned only: no tabs')
  assert.equal(M.hasBound([]), false, '0 bound: no tabs')
  assert.equal(M.hasBound(undefined), false)
})

// ---------------------------------------------------------------- the picker

test('the picker defaults to the first bound project, and a choice still listed wins', () => {
  assert.equal(M.defaultActive(LIST), 'lab/app')
  assert.equal(M.resolveActive(LIST, null), 'lab/app')
  assert.equal(M.resolveActive(LIST, 'lab/docs'), 'lab/docs')
  assert.equal(M.resolveActive(LIST, 'lab/notes'), 'lab/notes', 'a mentioned project can be looked at')
  assert.equal(M.resolveActive(LIST, 'lab/gone'), 'lab/app', 'a choice the session no longer lists falls back to the first bound')
  assert.equal(M.resolveActive([row('x/y', { mentioned: true })], null), null, 'nothing bound: nothing active')
  // the first bound is the first by use, not by name
  assert.equal(M.defaultActive([row('z/z', { mentioned: true }), row('m/m'), row('a/a')]), 'm/m')
})

test('the choice persists per session (kept in this browser, the newest 200)', () => {
  const kept = new Map()
  const storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) }
  const a = new M.ActiveProjectChoices(storage)
  let heard = 0
  a.subscribe(() => heard++)
  a.set('s1', 'lab/docs')
  a.set('s2', 'lab/site')
  a.set('s2', 'lab/site')
  assert.equal(heard, 2, 'an unchanged pick is not a change')
  const b = new M.ActiveProjectChoices(storage)
  assert.equal(b.get('s1'), 'lab/docs', 'a reload keeps the pick')
  assert.equal(b.get('s2'), 'lab/site')
  assert.equal(b.get('s3'), null, 'another session has its own')
  for (let i = 0; i < M.ACTIVE_PROJECT_KEEP + 5; i++) b.set(`n${i}`, 'x/y')
  const c = new M.ActiveProjectChoices(storage)
  assert.equal(c.get('s1'), null, 'the oldest go first')
  assert.equal(c.get(`n${M.ACTIVE_PROJECT_KEEP + 4}`), 'x/y')
  assert.equal(new M.ActiveProjectChoices({ getItem: () => '{bad', setItem() {} }).get('s1'), null, 'a broken record reads as none')
})

test('the picker lists bound projects first, then the mentioned ones below a divider; 1/3 counts bound only', () => {
  const entries = M.pickerEntries(LIST, t)
  assert.deepEqual(entries.map((e) => e.type ?? e.id), ['lab/app', 'lab/docs', 'lab/site', 'separator', 'label', 'lab/notes'])
  assert.equal(entries[4].text, t('pickerMentioned'))
  assert.deepEqual(M.pickerEntries(LIST.filter((p) => !p.mentioned), t).map((e) => e.type ?? e.id), ['lab/app', 'lab/docs', 'lab/site'], 'no divider without a mentioned project')
  assert.deepEqual(M.positionOf(LIST, 'lab/docs'), { at: 2, of: 3 })
  assert.equal(M.positionOf(LIST, 'lab/notes'), null, 'a mentioned project has no place among the bound')
  assert.equal(M.positionOf([row('a/a')], 'a/a'), null, 'one bound: no count')
  // a project keeps its colour by first use
  assert.equal(M.projectHue(LIST, 'lab/app'), 0)
  assert.equal(M.projectHue(LIST, 'lab/site'), 3)
  assert.equal(M.projectHue(LIST, 'nope/x'), null)
})

test('the picker: a menu over the projects, the active one checked, Open project page at its foot', () => {
  const picked = []
  const opened = []
  const view = M.mount(M.ProjectPicker, { list: LIST, active: 'lab/docs', onPick: (p) => picked.push(p), onOpenPage: (p) => opened.push(p), t })
  const menu = M.elements(view.tree).find((e) => Array.isArray(e.props?.items) && 'selectedId' in e.props)
  assert.ok(menu, 'one menu')
  assert.equal(menu.props.selectedId, 'lab/docs')
  assert.equal(menu.props.footer.length, 1)
  assert.equal(menu.props.footer[0].label, t('pickerOpenPage'))
  menu.props.onSelect('lab/site')
  menu.props.onSelect(menu.props.footer[0].id)
  assert.deepEqual(picked, ['lab/site'])
  assert.deepEqual(opened, ['lab/docs'], 'the page of the active project')
  const anchor = M.text(menu.props.anchor)
  assert.match(anchor, /docs/, 'the button names the active project')
  assert.match(anchor, /2\/3/, 'and its place among the bound')
})

// ---------------------------------------------------------------- Stats

test('Stats: this session over all projects: saves sum the writes, projects written count those with Branches', () => {
  const totals = M.sessionTotals(LIST)
  assert.equal(totals.saves, 5)
  assert.equal(totals.written, 2)
  assert.deepEqual(totals.rows.map((r) => [r.project, r.writes, r.branches]), [['lab/app', 4, ['dsh.a', 'dsh.a.r1']], ['lab/docs', 0, []], ['lab/site', 1, ['dsh.s']]], 'one row per bound project, mentioned left out')
  const view = M.mount(M.SessionTotalsPanel, { list: LIST, t })
  const els = M.elements(view.tree)
  assert.equal(els.find((e) => 'data-session-saves' in (e.props ?? {})).props['data-session-saves'], 5)
  assert.equal(els.find((e) => 'data-session-written' in (e.props ?? {})).props['data-session-written'], 2)
  assert.deepEqual(els.filter((e) => 'data-session-project' in (e.props ?? {})).map((e) => e.props['data-session-project']), ['lab/app', 'lab/docs', 'lab/site'])
  assert.match(M.text(view.tree), /machine docker is stopped/, 'an unreachable project says why')
  assert.doesNotMatch(M.text(view.tree), /packed/i, 'no packed bytes')
})

// ---------------------------------------------------------------- tags on calls

test('a LayerFS call names its project from its words', () => {
  assert.equal(M.projectOfArgv(['file', 'write', 'lab/app', 'dsh.a', 'x.txt']), 'lab/app')
  assert.equal(M.projectOfArgv(['commit', 'log', 'lab/app']), 'lab/app')
  assert.equal(M.projectOfArgv(['workspace', 'mount', 'lab/docs', '--branch', 'main']), 'lab/docs')
  assert.equal(M.projectOfArgv(['workspace', 'exec', 'w1', '--project', 'lab/site']), 'lab/site')
  assert.equal(M.projectOfArgv(['workspace', 'exec', 'w1', '--project=lab/site']), 'lab/site')
  assert.equal(M.projectOfArgv(['sandbox', 'list']), null)
  assert.equal(M.projectOfArgv(['file', 'read', '<project>']), null, 'a placeholder is not a project')
  assert.equal(M.opProject({ argv: ['file', 'read', 'lab/app', 'main', 'a'] }, LIST), 'lab/app')
})

// ---------------------------------------------------------------- the store

test('the store re-reads on a projects change only, and keeps the last list through a failed read', async () => {
  const listeners = new Map()
  let answer = async (args) => ({ sessionId: args.sessionId, projects: [row('lab/app')] })
  const asked = []
  const api = {
    op: async (name, args) => { asked.push(args.sessionId); return answer(args) },
    onEvent: (name, fn) => { listeners.set(name, fn); return () => listeners.delete(name) },
  }
  const store = new M.SessionProjectsStore(api, 20)
  let heard = 0
  store.subscribe(() => heard++)
  store.refresh(['s1'])
  await wait(5)
  assert.deepEqual(asked, ['s1'], 'a root never read is read at once')
  assert.equal(store.entry('s1').state, 'ready')
  listeners.get('layerfs-session')({ data: { sessionId: 's1' } })
  await wait(40)
  assert.deepEqual(asked, ['s1'], 'another session change reads nothing')
  listeners.get('layerfs-session')({ data: { sessionId: 'other', projects: true } })
  await wait(40)
  assert.deepEqual(asked, ['s1'], 'a session never asked about is not read')
  answer = async () => { throw new Error('host unavailable') }
  listeners.get('layerfs-session')({ data: { sessionId: 's1', projects: true } })
  await wait(40)
  assert.deepEqual(asked, ['s1', 's1'])
  assert.equal(store.entry('s1').state, 'unknown')
  assert.deepEqual(store.entry('s1').projects.map((p) => p.project), ['lab/app'], 'the last list stays')
  assert.ok(heard >= 2)
  store.dispose()
  assert.equal(listeners.size, 0)
})

// ---------------------------------------------------------------- checkpoints

const ENTRIES = [
  { project: 'lab/app', branch: 'dsh.a', head: 'a'.repeat(66), receipt: 'r1' },
  { project: 'lab/site', branch: 'dsh.s', head: 'b'.repeat(66), receipt: 'r2' },
]

test('a checkpoint over several projects offers Fork and Restore per entry, each passing that entry\'s head', () => {
  assert.deepEqual(M.checkpointTargets({ commit: 'c'.repeat(66), entries: ENTRIES }), [
    { commit: 'a'.repeat(66), project: 'lab/app', branch: 'dsh.a' },
    { commit: 'b'.repeat(66), project: 'lab/site', branch: 'dsh.s' },
  ])
  assert.deepEqual(M.checkpointTargets({ commit: 'c'.repeat(66), entries: [ENTRIES[0]] }), [{ commit: 'c'.repeat(66) }], 'one entry: the checkpoint itself')
  assert.deepEqual(M.checkpointTargets({ commit: 'c'.repeat(66) }), [{ commit: 'c'.repeat(66) }], 'no entries (an older record)')
  assert.deepEqual(M.checkpointEntries({ entries: [{ project: 'x/y' }, null, ENTRIES[1]] }).map((e) => e.head), ['b'.repeat(66)], 'an entry without a head is left out')
})

test('the checkpoint\'s buttons: one Fork/Restore pair per entry; each sends its entry head as commit', async () => {
  const sent = []
  const api = { op: async (name, args) => { sent.push([name, args]); return {} } }
  const checkpoint = { commit: 'c'.repeat(66), kind: 'turn', ended: true, entries: ENTRIES }
  const view = M.mount(M.CheckpointActions, { api, sessionId: 's1', checkpoint, turn: 2, branch: 'dsh.a', t })
  const els = M.elements(view.tree)
  const forks = els.filter((e) => 'data-checkpoint-fork' in (e.props ?? {}))
  const restores = els.filter((e) => 'data-checkpoint-restore' in (e.props ?? {}))
  assert.deepEqual(forks.map((e) => e.props['data-checkpoint-fork']), ['a'.repeat(66), 'b'.repeat(66)])
  assert.deepEqual(restores.map((e) => e.props['data-checkpoint-restore']), ['a'.repeat(66), 'b'.repeat(66)])
  assert.match(M.text(forks[1]), /lab\/site/, 'each names its project')
  forks[1].props.onClick()
  await view.settle()
  assert.deepEqual(sent, [['checkpoints.branch', { sessionId: 's1', commit: 'b'.repeat(66), turn: 2 }]])
  // a single-project checkpoint keeps the one pair, on the checkpoint's own commit
  const one = M.mount(M.CheckpointActions, { api, sessionId: 's1', checkpoint: { ...checkpoint, entries: [ENTRIES[0]] }, turn: 2, branch: 'dsh.a', t })
  const oneForks = M.elements(one.tree).filter((e) => 'data-checkpoint-fork' in (e.props ?? {}))
  assert.deepEqual(oneForks.map((e) => e.props['data-checkpoint-fork']), ['c'.repeat(66)])
  assert.equal(M.text(oneForks[0]), t('trajForkHere'))
})

test('locale: every key the bind-by-use views use exists in en and zh', () => {
  for (const key of ['pickerLabel', 'pickerPosition', 'pickerMentioned', 'pickerOpenPage', 'pickerUnreachable', 'historyBySession', 'statsSessionTitle', 'statsSaves', 'statsWritten', 'statsWrites', 'statsWritesOne', 'statsNoBranches', 'statsProjectTitle', 'mountsNoneSession', 'trajForkEntry', 'trajRestoreEntry', 'trajRestoreEntryTitle', 'trajRestoredEntry', 'projectsReadFailed', 'projectsStale']) {
    for (const lang of ['en', 'zh']) assert.ok(M.viewsLocales[lang][key], `${lang}.${key}`)
  }
})
