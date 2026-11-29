// The Trajectory toolbar when there is nothing to act on: a fold button with no
// row to fold is disabled (it used to look pressable and do nothing), and a
// filter never rescales the timeline or the header's total.
//   node --test test/trajectory-toolbar-filter.test.mjs
import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { miniReact } from './mini-react.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-trajectory-toolbar-'))
await build({
  absWorkingDir: root,
  stdin: {
    contents: [
      "export { mount, elements, text } from 'react'",
      "export { TrajectoryView } from './src/client/views/TrajectoryView.tsx'",
      "export { locales } from './src/client/views/locale.ts'",
    ].join('\n'),
    resolveDir: root, loader: 'tsx',
  },
  outfile: join(out, 'toolbar.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24', logLevel: 'error',
  jsx: 'automatic', loader: { '.module.css': 'local-css', '.css': 'css' }, plugins: [miniReact],
})
const M = await import(pathToFileURL(join(out, 'toolbar.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))

const t = (key, vars = {}) => {
  const text = M.locales.en[key]
  return text === undefined ? key : String(text).replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? ''))
}

const sessions = { getSnapshot: () => ({ byId: {} }), subscribe: () => () => {} }
const tool = (seq, ops) => ({ kind: 'tool', seq, turn: 1, at: 10_000 + seq * 1000, endedAt: 10_500 + seq * 1000, callId: `c${seq}`, name: 'bash', summary: 'ls', ops })
const read = { id: 'op1', at: 12_000, operation: 'file.read', argv: ['file', 'read'], outcome: 'success', versions: [] }
const answerOf = (sessionId, ops) => ({
  sessionId, project: 'st/p', branch: 'b1', logLoaded: true, revision: 'r1',
  counts: { versionsCreated: 0, callsWithVersions: 0 },
  checkpoints: [{ turn: 0, kind: 'base', at: 1000, message: 'Started', changed: 0 }],
  turns: [{ turn: 1, at: 11_000, endAt: 121_000, records: [tool(1, ops), tool(2, [])], orphanCalls: [], hostOps: [], checkpoints: [] }],
})

async function settled(view) {
  for (let pass = 0; pass < 6; pass++) {
    const tree = await view.settle()
    if (!view.dirty) return tree
  }
  return view.tree
}
const mountView = (sessionId, ops) => M.mount(M.TrajectoryView, {
  api: { op: async () => answerOf(sessionId, ops), onEvent: () => () => {} }, sessionId, t, sessions, hideComposer: () => () => {},
})
/** The two fold buttons, rendered (the mini runtime leaves nested components as elements). */
const folds = (tree) => Object.fromEntries(M.elements(tree)
  .filter((el) => typeof el.type === 'function' && el.type.name === 'FoldToggle')
  .map((el) => [el.props.label, el.type(el.props)]))
const writesFilter = (tree) => M.elements(tree).find((el) => el.props?.role === 'checkbox')
const timelineSpan = (tree) => M.elements(tree).find((el) => typeof el.type === 'function' && 'span' in (el.props ?? {})).props.span
const header = (tree) => M.text(M.elements(tree).find((el) => el.props?.['aria-controls'] !== undefined))

test('LayerFS calls is disabled, and says why, when no tool call has a LayerFS line', async () => {
  const view = mountView('toolbar-no-calls', [])
  try {
    const { Turns, 'LayerFS calls': calls } = folds(await settled(view))
    assert.equal(calls.props.disabled, true, 'nothing to fold')
    assert.equal(calls.props.title, 'No LayerFS calls to fold')
    assert.equal(Turns.props.disabled, false, 'there are turns to fold')
  } finally {
    view.unmount()
  }
})

test('LayerFS calls works when a tool call has a LayerFS line', async () => {
  const view = mountView('toolbar-calls', [read])
  try {
    const calls = folds(await settled(view))['LayerFS calls']
    assert.equal(calls.props.disabled, false)
    assert.equal(calls.props.title, 'Collapse LayerFS calls')
  } finally {
    view.unmount()
  }
})

test('a filter that matches nothing disables both fold buttons and keeps the time axis', async () => {
  const view = mountView('toolbar-filtered', [read])
  try {
    let tree = await settled(view)
    const span = timelineSpan(tree)
    assert.deepEqual(span, { start: 1000, end: 121_000 })
    assert.match(header(tree), /Total 2 min 0 s/)

    writesFilter(tree).props.onClick()
    tree = await settled(view)
    assert.equal(writesFilter(tree).props['aria-checked'], true, 'the filter is on')
    const { Turns, 'LayerFS calls': calls } = folds(tree)
    assert.equal(Turns.props.disabled, true, 'no turn is shown')
    assert.equal(calls.props.disabled, true, 'no call line is shown')
    assert.deepEqual(timelineSpan(tree), span, 'the axis still covers the conversation')
    assert.match(header(tree), /Total 2 min 0 s/, 'the total is not the filtered rows\'')
    assert.equal(writesFilter(tree).props.disabled, undefined, 'the filter itself stays pressable')
  } finally {
    view.unmount()
  }
})

test('a disabled toolbar button does not light up on hover', () => {
  const css = readFileSync(join(root, 'src/client/views/trajectory.module.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  assert.match(css, /\.action:not\(:disabled\):hover\s*\{/)
  assert.doesNotMatch(css, /\.action:hover\s*\{/)
  assert.match(css, /\.action:disabled\s*\{[^}]*cursor:\s*default/)
})
