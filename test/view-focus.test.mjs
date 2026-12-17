// Cross-tab jumps on DSH 0.3 (docs/specs/conversation-views.md §1): `openView(view, focus)`
// takes a value tagged by `kind`, and DSH drops it unless the view's Conversation target
// lists that kind in `accepts`. Each sender's payload is checked against DSH's gate as
// `@deepseek-ai/dsh-client-ui-conversation` (apply.ts) writes it, and each receiver opens
// at the place its focus names. Mounted with the mini hook runtime; no DOM.
//   node --test test/view-focus.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { miniReact } from './mini-react.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-view-focus-'))
await build({
  absWorkingDir: root,
  stdin: {
    contents: [
      "export { mount, elements } from 'react'",
      "export * from './src/client/views/focus.ts'",
      "export { registerViews, TRAJECTORY_VIEW, FILES_VIEW, HISTORY_VIEW } from './src/client/views/index.tsx'",
      "export { stockTrajectory } from './src/client/views/stock-trajectory.ts'",
      "export { FilesView, HistoryView, ProjectGate } from './src/client/views/FileViews.tsx'",
      "export { ProjectFiles } from './src/client/files/ProjectFiles.tsx'",
      "export { ProjectHistory } from './src/client/files/ProjectHistory.tsx'",
      "export { TrajectoryView } from './src/client/views/TrajectoryView.tsx'",
      "export { ToolBody } from './src/client/views/TrajectoryInspector.tsx'",
      "export { ProjectMarksContext } from './src/client/views/project-marks.tsx'",
    ].join('\n'),
    resolveDir: root, loader: 'tsx',
  },
  outfile: join(out, 'view-focus.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24', logLevel: 'error',
  jsx: 'automatic', loader: { '.module.css': 'local-css', '.css': 'css' }, plugins: [miniReact],
})
const M = await import(pathToFileURL(join(out, 'view-focus.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))

const STOCK = '@deepseek-ai/dsh-client-ui-trajectory'
const MACHINES = { face: { hooks: {} }, t: (key) => key }
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const t = (key) => key
const sessions = { getSnapshot: () => ({ byId: {} }), subscribe: () => () => {} }

/**
 * DSH 0.3's `openView` (ui-conversation `apply.ts`): it selects the view only when the tab is
 * registered and the view's Conversation target lists the focus kind in `accepts`; else nothing happens.
 */
function dshOpenView(harness, view, focus) {
  if (!harness.tabs().includes(view)) return false
  const definition = harness.definitions().find((d) => d.target === view)
  return definition?.accepts?.includes(focus?.kind) === true
}

/** A ctx whose slot entries and Conversation targets are recorded with their disposers; a target name is unique, as in DSH. */
function fakeCtx(entries) {
  const registrations = []
  const targets = []
  const warnings = []
  const ctx = {
    effect: (fn) => fn() ?? (() => {}),
    get: (name) => (name === 'loader' ? { entries: () => entries }
      : name === 'uiConversation' ? {
        views: {
          register(definition) {
            if (targets.some((r) => r.definition.target === definition.target && !r.disposed)) throw new Error(`conversation view target "${definition.target}" is already registered`)
            const record = { definition, disposed: 0 }
            targets.push(record)
            return () => { record.disposed++ }
          },
        },
      } : undefined),
    logger: { warn: (...args) => warnings.push(args) },
    locale: { register: () => () => {}, bind: () => (key) => key },
    slots: {
      register(options, component) {
        const record = { options, component, disposed: 0 }
        registrations.push(record)
        return () => { record.disposed++ }
      },
      inject(_name, fn) { return fn() },
    },
  }
  return {
    ctx, registrations, targets, warnings,
    tabs: () => registrations.filter((r) => r.options.name === 'conversation.view' && !r.disposed).map((r) => r.options.id),
    definitions: () => targets.filter((r) => !r.disposed).map((r) => r.definition),
  }
}

/** `registerViews` in LayerFS mode: the presence header reports one bound session and the mode settles. */
async function viewsOf(entries, before = () => {}) {
  const harness = fakeCtx(entries)
  before(harness)
  M.registerViews(harness.ctx, {
    op: async (op, args) => (op === 'session.projects'
      ? { sessionId: args.sessionId, projects: [{ project: 'st/proj', created: null, branch: 'dsh/session-1', last: 'x' }] }
      : {}),
    onEvent: () => () => {},
  }, MACHINES)
  const header = harness.registrations.find((r) => r.options.name === 'conversation.session.header.actions')
  harness.release = header.options.inject('session-1').report('session-1')
  await wait(800)
  return harness
}

const COMMIT = '12' + 'a'.repeat(64)

test('the payloads: kind-tagged plain JSON, no unset fields', () => {
  assert.deepEqual(M.fileFocus({ project: 'st/proj' }), { kind: 'layerfs-file', project: 'st/proj' })
  const file = M.fileFocus({ project: 'st/proj', branch: 'b1', path: '/a.md', commit: undefined })
  assert.deepEqual(file, { kind: 'layerfs-file', project: 'st/proj', branch: 'b1', path: '/a.md' })
  assert.deepEqual(JSON.parse(JSON.stringify(file)), file, 'DSH persists the request with the session: it survives JSON')
  assert.deepEqual(M.commitFocus({ project: null, branch: 'b1', commit: COMMIT }), { kind: 'layerfs-commit', branch: 'b1', commit: COMMIT })
  assert.deepEqual(M.commitFocus({ project: 'st/proj', branch: 'b1', commit: COMMIT }), { kind: 'layerfs-commit', project: 'st/proj', branch: 'b1', commit: COMMIT })
})

test('the readers take their own kinds and nothing else (a 0.2 JSON string is no focus)', () => {
  assert.deepEqual(M.placeOf({ kind: 'layerfs-file', project: 'st/proj', path: '/a.md', extra: 1 }, M.FILES_ACCEPTS), { project: 'st/proj', path: '/a.md' })
  assert.equal(M.placeOf({ kind: 'layerfs-commit', branch: 'b1', commit: COMMIT }, M.FILES_ACCEPTS), null, 'Files does not take a version')
  assert.deepEqual(M.placeOf({ kind: 'layerfs-commit', branch: 'b1', commit: COMMIT }, M.HISTORY_ACCEPTS), { branch: 'b1', commit: COMMIT })
  assert.equal(M.placeOf({ kind: 'layerfs-commit', commit: COMMIT }, M.HISTORY_ACCEPTS), null, 'a version names its Branch')
  assert.equal(M.placeOf(JSON.stringify({ project: 'st/proj' }), M.FILES_ACCEPTS), null)
  assert.equal(M.placeOf(null, M.FILES_ACCEPTS), null)
  assert.deepEqual(M.trajectoryFocusOf({ kind: 'tool-call', callId: 'call-1' }), { callId: 'call-1' })
  assert.deepEqual(M.trajectoryFocusOf({ kind: 'request', turn: 3, step: 1 }), { turn: 3, step: 1 })
  assert.equal(M.trajectoryFocusOf({ kind: 'request', turn: 3 }), null)
  assert.equal(M.trajectoryFocusOf('call-1'), null, 'the 0.2 bare call id')
  assert.equal(M.trajectoryFocusOf({ kind: 'layerfs-file', project: 'st/proj' }), null)
})

test('every jump passes DSH\'s gate into its tab, and only there; the targets go with the tabs', async () => {
  const entry = { options: { name: STOCK }, disabled: false, update: async () => {} }
  const harness = await viewsOf([entry])
  const accepts = Object.fromEntries(harness.definitions().map((d) => [d.target, [...d.accepts]]))
  assert.deepEqual(accepts, {
    [M.FILES_VIEW]: ['layerfs-file'],
    [M.HISTORY_VIEW]: ['layerfs-commit'],
    [M.TRAJECTORY_VIEW]: ['tool-call', 'request'],
  })
  for (const definition of harness.definitions()) {
    const builder = definition.create()
    assert.equal(builder.replace({ nodes: [], timeline: { turnOrder: [], turns: new Map() } }), null, `${definition.target}: no events feed it`)
  }
  // project tag → Files; History's "open this file" → Files; version chip, Open in History, checkpoint tick → History
  assert.equal(dshOpenView(harness, M.FILES_VIEW, M.fileFocus({ project: 'st/proj' })), true)
  assert.equal(dshOpenView(harness, M.FILES_VIEW, M.fileFocus({ project: 'st/proj', branch: 'b1', path: '/a.md', commit: COMMIT })), true)
  assert.equal(dshOpenView(harness, M.HISTORY_VIEW, M.commitFocus({ branch: 'b1', commit: COMMIT })), true)
  // Chat's Inspect and a request's inspect → Trajectory
  assert.equal(dshOpenView(harness, M.TRAJECTORY_VIEW, { kind: 'tool-call', callId: 'call-1' }), true)
  assert.equal(dshOpenView(harness, M.TRAJECTORY_VIEW, { kind: 'request', turn: 1, step: 1 }), true)
  // the old string payloads, and a kind sent to the wrong tab, are dropped as before
  assert.equal(dshOpenView(harness, M.HISTORY_VIEW, JSON.stringify({ branch: 'b1', commit: COMMIT })), false)
  assert.equal(dshOpenView(harness, M.FILES_VIEW, JSON.stringify({ project: 'st/proj' })), false)
  assert.equal(dshOpenView(harness, M.HISTORY_VIEW, M.fileFocus({ project: 'st/proj' })), false)
  assert.equal(harness.warnings.length, 0)

  harness.release()
  await wait(800)
  assert.deepEqual(harness.tabs(), [], 'DSH mode: no LayerFS tabs')
  assert.deepEqual(harness.definitions(), [], 'and no LayerFS Conversation targets')
})

test('a target another plugin already holds costs that tab its jumps, not the tab; it is warned', async () => {
  const entry = { options: { name: STOCK }, disabled: false, update: async () => {} }
  const harness = await viewsOf([entry], (h) => h.ctx.get('uiConversation').views.register({ target: M.FILES_VIEW, accepts: ['other'], other: true }))
  assert.ok(harness.tabs().includes(M.FILES_VIEW), 'the Files tab is still there')
  assert.equal(harness.warnings.length, 1)
  assert.ok(harness.warnings[0].includes(M.FILES_VIEW), 'the warning names the tab')
  assert.equal(dshOpenView(harness, M.FILES_VIEW, M.fileFocus({ project: 'st/proj' })), false, 'the other target does not accept it')
  assert.equal(dshOpenView(harness, M.HISTORY_VIEW, M.commitFocus({ branch: 'b1', commit: COMMIT })), true, 'the other tabs keep theirs')
  harness.release()
  await wait(800)
  assert.deepEqual(harness.definitions().map((d) => d.other ?? false), [true], 'release leaves the other plugin\'s target')
})

test('the Trajectory target is seated when there is no stock entry, and not when the stock one stays', async () => {
  const none = fakeCtx([])
  const stock = M.stockTrajectory(none.ctx)
  assert.equal(await stock.suspend(), true)
  assert.deepEqual(none.definitions().map((d) => [d.target, [...d.accepts]]), [[M.TRAJECTORY_VIEW, ['tool-call', 'request']]])
  assert.equal(await stock.suspend(), true)
  assert.equal(none.targets.length, 1, 'seated once')
  await stock.resume()
  assert.deepEqual(none.definitions(), [], 'resume takes it away')

  const failing = { options: { name: STOCK }, disabled: false, update: async () => { throw new Error('refused') } }
  const kept = fakeCtx([failing])
  // the stock plugin's own target, which stays when its entry refuses to suspend
  kept.ctx.get('uiConversation').views.register({ target: M.TRAJECTORY_VIEW, accepts: ['tool-call', 'request'], stock: true })
  await assert.rejects(() => M.stockTrajectory(kept.ctx).suspend(), /refused/)
  assert.deepEqual(kept.definitions().map((d) => d.stock ?? false), [true], 'only the stock target: no second one')
})

const ACTIVE = { project: 'st/proj', created: null, branch: 'dsh/session-1', last: 'x' }
const projectsApi = { op: async () => ({}), onEvent: () => () => {} }
/** The view's tree for the active project: ProjectGate is not called by mini-react, so call its render child. */
const opened = (tree) => M.elements(tree).find((e) => e.type === M.ProjectGate).props.children(ACTIVE)

test('Files opens at the project, Branch, file and Commit its layerfs-file focus names', async () => {
  let completed = 0
  const view = M.mount(M.FilesView, {
    api: projectsApi, t, sessionId: 'session-files', sessions, hideComposer: () => () => {},
    viewRequest: { view: M.FILES_VIEW, focus: M.fileFocus({ project: 'st/proj', branch: 'b1', path: '/a.md', commit: COMMIT }) },
    completeViewRequest: () => { completed++ },
  })
  const files = M.elements(opened(await view.settle())).find((e) => e.type === M.ProjectFiles)
  assert.equal(completed, 1, 'the request is taken once')
  assert.equal(files.props.initialBranch, 'b1')
  assert.equal(files.props.initialPath, '/a.md')
  assert.equal(files.props.initialPin, COMMIT)
  view.unmount()

  const plain = M.mount(M.FilesView, {
    api: projectsApi, t, sessionId: 'session-files-string', sessions, hideComposer: () => () => {},
    viewRequest: { view: M.FILES_VIEW, focus: JSON.stringify({ branch: 'b1', path: '/a.md' }) }, completeViewRequest: () => {},
  })
  const unpinned = M.elements(opened(await plain.settle())).find((e) => e.type === M.ProjectFiles)
  assert.equal(unpinned.props.initialBranch, 'dsh/session-1', 'a string focus is no place: the session\'s Branch')
  assert.equal(unpinned.props.initialPath, undefined)
  plain.unmount()
})

test('History opens at the version its layerfs-commit focus names, and opens a file in Files with a layerfs-file focus', async () => {
  const sent = []
  const view = M.mount(M.HistoryView, {
    api: projectsApi, t, sessionId: 'session-history', sessions, hideComposer: () => () => {},
    viewRequest: { view: M.HISTORY_VIEW, focus: M.commitFocus({ project: 'st/proj', branch: 'b1', commit: COMMIT }) },
    completeViewRequest: () => {},
    openView: (view, focus) => sent.push([view, focus]),
  })
  const history = M.elements(opened(await view.settle())).find((e) => e.type === M.ProjectHistory)
  assert.equal(history.props.initialBranch, 'b1')
  assert.equal(history.props.initialCommit, COMMIT)
  history.props.onOpenFile('b1', '/a.md', COMMIT)
  assert.deepEqual(sent, [[M.FILES_VIEW, { kind: 'layerfs-file', project: 'st/proj', branch: 'b1', path: '/a.md', commit: COMMIT }]])
  view.unmount()
})

test('the Summary tab\'s "Open in History" opens each made version in its call\'s project', () => {
  const version = (id) => ({ id, kind: 'Commit', effect: 'created', branch: 'guide-notes' })
  const op = (project, id) => ({ id: `op-${id}`, origin: 'tool', operation: 'file.write', outcome: 'success', argv: ['file', 'write', project, 'guide-notes', '/a.md'], versions: [version(id)] })
  const record = { kind: 'tool', seq: 5, turn: 7, at: 1000, endedAt: 1100, callId: 'call-1', name: 'bash', summary: 'two writes', result: '', ops: [op('demo-starter/bookshelf', 'c1'), op('guide-notes/handbook', 'c2')] }
  const opened = []
  M.ProjectMarksContext.value = { list: [{ project: 'demo-starter/bookshelf' }, { project: 'guide-notes/handbook' }] }
  try {
    const body = M.mount(M.ToolBody, { record, tab: 'summary', detail: {}, t, onOpen: (v, project) => opened.push([v.id, project]), layerfs: true, sessionId: 's' })
    for (const line of M.elements(body.tree).filter((e) => e.props?.version && typeof e.props.onOpen === 'function')) line.props.onOpen(line.props.version)
  } finally {
    M.ProjectMarksContext.value = null
  }
  assert.deepEqual(opened, [['c1', 'demo-starter/bookshelf'], ['c2', 'guide-notes/handbook']])
})

const trajectoryApi = (answer, calls) => ({
  op: async (name, args) => {
    if (name === 'session.projects') return { sessionId: args.sessionId, projects: [] }
    calls.push(name)
    return answer
  },
  onEvent: () => () => {},
})

test('Trajectory selects the request a request focus names; a 0.2 string focus is acknowledged and dropped', async () => {
  const sessionId = 'session-request-focus'
  const records = [
    { kind: 'system', seq: 20, turn: 3, step: 1, at: 1000, text: 'You are a careful agent', source: 'system-prompt' },
    { kind: 'user', seq: 21, turn: 3, at: 1001, source: 'user', text: 'go' },
    { kind: 'request', seq: 22, turn: 3, step: 1, at: 1002, provider: 'deepseek', model: 'deepseek-chat', tools: 3, reason: 'initial', summary: 'deepseek/deepseek-chat · 3 tools' },
    { kind: 'assistant', seq: 23, turn: 3, step: 1, at: 1009, text: 'ok', toolCalls: 0 },
  ]
  const answer = { sessionId, project: 'st/p', branch: 'b1', turns: [{ turn: 3, at: 1000, records, orphanCalls: [], hostOps: [], checkpoints: [] }], logLoaded: true, counts: { versionsCreated: 0, callsWithVersions: 0 }, revision: 'r1', recordTotal: 4 }
  const calls = []
  let completed = 0
  const view = M.mount(M.TrajectoryView, {
    api: trajectoryApi(answer, calls), sessionId, t, sessions, hideComposer: () => () => {},
    viewRequest: { view: M.TRAJECTORY_VIEW, focus: { kind: 'request', turn: 3, step: 1 } },
    completeViewRequest: () => { completed++ },
  })
  await view.settle(); await view.settle(); const tree = await view.settle()
  assert.equal(completed, 1)
  const selected = M.elements(tree).find((e) => e.props?.h?.selected)
  assert.equal(selected?.props.h.selected, 'r:22', 'the request record is selected')
  view.unmount()

  const stale = []
  let acknowledged = 0
  const old = M.mount(M.TrajectoryView, {
    api: trajectoryApi({ ...answer, sessionId: 'session-string-focus' }, stale), sessionId: 'session-string-focus', t, sessions, hideComposer: () => () => {},
    viewRequest: { view: M.TRAJECTORY_VIEW, focus: 'call-1' },
    completeViewRequest: () => { acknowledged++ },
  })
  const after = await old.settle()
  assert.equal(acknowledged, 1, 'acknowledged, so DSH does not keep it')
  assert.equal(stale.length, 1, 'no extra read for a focus that names nothing')
  assert.equal(M.elements(after).find((e) => e.props?.h?.selected)?.props.h.selected ?? null, null)
  old.unmount()
})
