// Project session row actions (#83): the menu's groups and actions, the row's
// rename/copy/reveal/pin wiring, the rename dialog's rules, the checkpoint a
// fork chooses, and the local-title merge precedence.
//   node --test test/project-session-actions.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { miniReact } from './mini-react.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-session-actions-'))
await build({
  absWorkingDir: root,
  stdin: {
    contents: [
      "export { mount, elements, text } from 'react'",
      "export { SessionRowMenu, RenameSessionDialog, lastFinishedForkTarget, forkProjectSession, sessionCallsTag } from './src/client/projects/session-actions.tsx'",
      "export { SessionLine } from './src/client/projects/ProjectList.tsx'",
      "export { sessionReadiness } from './src/client/projects/session-readiness.ts'",
      "export { mergeSessionRows } from './src/client/projects/hooks.ts'",
      "export { locales as listLocales } from './src/client/projects/list-locale.ts'",
    ].join('\n'),
    resolveDir: root, loader: 'tsx',
  },
  outfile: join(out, 'actions.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24', logLevel: 'error',
  jsx: 'automatic', loader: { '.module.css': 'local-css', '.css': 'css' }, plugins: [miniReact],
})
const M = await import(pathToFileURL(join(out, 'actions.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))

const fill = (text, vars = {}) => text.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? `{${k}}`))
const t = (key, vars) => fill(M.listLocales.en[key] ?? key, vars)
const find = (tree, pred) => M.elements(tree).filter((e) => pred(e.props ?? {}, e))

test('the row menu is DSH-shaped: pin/rename/fork, separated copy/reveal/calls, separated archive/delete with delete red', async () => {
  const calls = []
  const props = {
    sessionId: 's1', title: 'Chat', pinned: false, canPin: true, canArchive: true, canDelete: true, canReveal: true, t,
    open: true, setOpen() {}, onPin: () => calls.push('pin'), onRename: () => calls.push('rename'), onFork: () => calls.push('fork'),
    onCopy: () => calls.push('copy'), onReveal: () => calls.push('reveal'), onCalls: () => calls.push('calls'), onArchive: () => calls.push('archive'), onDelete: () => calls.push('delete'),
  }
  const view = M.mount(M.SessionRowMenu, props)
  const items = find(view.tree, (p) => typeof p.onSelect === 'function')
  assert.deepEqual(items.map((x) => M.text(x)), ['Pin', 'Rename…', 'Fork', 'Copy session ID', 'Reveal scratch folder', 'Show LayerFS calls', 'Archive…', 'Delete…'])
  assert.equal(items[3].props.separatorBefore, true, 'copy starts the second group')
  assert.equal(items[6].props.separatorBefore, true, 'archive starts the destructive group')
  assert.equal(items[7].props.danger, true, 'delete is red')
  for (const [i, name] of [[0, 'pin'], [1, 'rename'], [2, 'fork'], [3, 'copy'], [4, 'reveal'], [5, 'calls'], [6, 'archive'], [7, 'delete']]) {
    calls.length = 0
    items[i].props.onSelect()
    assert.deepEqual(calls, [name])
  }
})

test('a pinned row offers Unpin; no DSH pin service hides that row action', () => {
  const base = { sessionId: 's1', title: 'Chat', pinned: true, canPin: true, canArchive: false, canDelete: false, canReveal: false, t, open: true, setOpen() {}, onPin() {}, onRename() {}, onFork() {}, onCopy() {}, onReveal() {}, onCalls() {}, onArchive() {}, onDelete() {} }
  assert.equal(M.text(find(M.mount(M.SessionRowMenu, base).tree, (p) => typeof p.onSelect === 'function')[0]), 'Unpin')
  const hidden = find(M.mount(M.SessionRowMenu, { ...base, canPin: false }).tree, (p) => M.text(p) === 'Unpin' || M.text(p) === 'Pin')
  assert.equal(hidden.length, 0)
})

test('fork chooses the newest finished turn checkpoint, skipping ongoing, failed and commitless rows', () => {
  const cp = (kind, turn, commit, endSeq, error) => ({ kind, turn, commit, ...(endSeq !== undefined ? { endSeq } : {}), ...(error ? { error } : {}) })
  assert.deepEqual(M.lastFinishedForkTarget([
    cp('base', 0, 'base', 0), cp('turn', 1, 'one', 4), cp('turn', 2, null, 8), cp('turn', 3, 'three', 12, true), cp('turn', 4, 'four'),
  ]), { turn: 1, commit: 'one' })
  assert.equal(M.lastFinishedForkTarget([cp('base', 0, 'base', 0)]), null)
  assert.equal(M.sessionCallsTag('session-abc'), 'dsh:session-abc:', 'Show LayerFS calls filters Logs by the session tag prefix')
})

test('forkProjectSession reads state and branches exactly at that checkpoint', async () => {
  const ops = []
  const api = { op: async (op, args) => {
    ops.push([op, args])
    if (op === 'session.state') return { checkpoints: [{ kind: 'turn', turn: 1, commit: 'one', endSeq: 3 }, { kind: 'turn', turn: 2, commit: 'two', endSeq: 8 }] }
    return { sessionId: 'child' }
  } }
  assert.deepEqual(await M.forkProjectSession(api, 'root'), { sessionId: 'child' })
  assert.deepEqual(ops, [
    ['session.state', { sessionId: 'root', observe: true }],
    ['checkpoints.branch', { sessionId: 'root', commit: 'two', turn: 2 }],
  ])
  await assert.rejects(M.forkProjectSession({ op: async () => ({ checkpoints: [] }) }, 'root'), /no finished turn/)
})

test('a local DSH rename wins over the older archive mirror title', () => {
  const row = (sessionId, title, extra = {}) => ({ sessionId, title, local: true, state: 'local', updatedAt: 1, ...extra })
  const merged = M.mergeSessionRows([row('s', 'Local name')], [row('s', 'Archived name', { state: 'stored', local: false })], new Map())
  assert.equal(merged[0].title, 'Local name')
  const fallback = M.mergeSessionRows([row('s', null)], [row('s', 'Archived name', { state: 'stored', local: false })], new Map())
  assert.equal(fallback[0].title, 'Archived name', 'the mirror still fills an untitled local row')
})

const canRun = { state: 'available', machine: 'docker', canStart: false, canRun: true, storageBlocked: false }
const local = { sessionId: 's1', title: 'Chat', local: true, updatedAt: 1, state: 'closed' }
const line = (extra = {}) => ({
  session: local, title: 'Chat', selected: false, t, readiness: M.sessionReadiness(local, canRun, 'demo', t),
  onOpen: async () => {}, onArchive: async () => null, ...extra,
})
const menuOf = (tree) => find(tree, (p) => typeof p.onRename === 'function' && typeof p.onCopy === 'function')[0]
const pins = (ids) => ({ getSnapshot: () => ({ pinnedSessionIds: ids }), subscribe: () => () => {} })

test('double-click renames: the dialog starts from the own title, and from an empty draft when the session is unnamed', async () => {
  const services = { rename: async () => {} }
  const named = M.mount(M.SessionLine, line({ ownTitle: 'Chat', services }))
  find(named.tree, (p) => p['data-open-session'] === 's1')[0].props.onDoubleClick({ preventDefault() {} })
  let tree = named.render()
  assert.equal(find(tree, (p) => typeof p.rename === 'function')[0].props.title, 'Chat')
  const unnamed = M.mount(M.SessionLine, line({ title: 'Untitled', ownTitle: '', services }))
  find(unnamed.tree, (p) => p['data-open-session'] === 's1')[0].props.onDoubleClick({ preventDefault() {} })
  tree = unnamed.render()
  assert.equal(find(tree, (p) => typeof p.rename === 'function')[0].props.title, '', 'not the row\'s Untitled word')
  const none = M.mount(M.SessionLine, line())
  find(none.tree, (p) => p['data-open-session'] === 's1')[0].props.onDoubleClick({ preventDefault() {} })
  assert.equal(find(none.render(), (p) => typeof p.rename === 'function').length, 0, 'no rename service, no dialog')
})

test('right-click opens the same row menu', () => {
  const view = M.mount(M.SessionLine, line())
  assert.equal(menuOf(view.tree).props.open, false)
  find(view.tree, (p) => p['data-open-session'] === 's1')[0].props.onContextMenu({ preventDefault() {}, stopPropagation() {} })
  assert.equal(menuOf(view.render()).props.open, true)
})

test('the rename dialog refuses an empty draft and saves an unchanged title', async () => {
  const renamed = []
  let closed = 0
  const view = M.mount(M.RenameSessionDialog, { sessionId: 's1', title: '', t, rename: async (id, title) => { renamed.push([id, title]) }, onClose: () => { closed++ } })
  const save = (tree) => find(tree, (p) => p.variant === 'primary')[0]
  assert.equal(save(view.tree).props.disabled, true, 'an empty draft cannot be saved')
  find(view.tree, (p) => typeof p.onSubmit === 'function')[0].props.onSubmit({ preventDefault() {} })
  await view.settle()
  assert.deepEqual(renamed, [], 'submitting an empty draft renames nothing')

  const same = M.mount(M.RenameSessionDialog, { sessionId: 's1', title: 'Chat', t, rename: async (id, title) => { renamed.push([id, title]) }, onClose: () => { closed++ } })
  assert.equal(save(same.tree).props.disabled, false, 'an unchanged title can be saved')
  save(same.tree).props.onClick()
  await same.settle()
  assert.deepEqual(renamed, [['s1', 'Chat']])
  assert.equal(closed, 1)
})

test('Reveal shows only with a scratch path and DSH\'s reveal; Copy session ID writes the clipboard and says so at the row', async () => {
  assert.equal(menuOf(M.mount(M.SessionLine, line({ services: { reveal: async () => {} } })).tree).props.canReveal, false, 'no path: hidden')
  assert.equal(menuOf(M.mount(M.SessionLine, line({ revealPath: '/scratch/s1' })).tree).props.canReveal, false, 'no reveal service: hidden')
  const revealed = []
  const view = M.mount(M.SessionLine, line({ revealPath: '/scratch/s1', services: { reveal: async (path) => { revealed.push(path) } } }))
  assert.equal(menuOf(view.tree).props.canReveal, true)
  menuOf(view.tree).props.onReveal()
  await view.settle()
  assert.deepEqual(revealed, ['/scratch/s1'])

  const written = []
  const had = Object.getOwnPropertyDescriptor(globalThis.navigator, 'clipboard')
  Object.defineProperty(globalThis.navigator, 'clipboard', { configurable: true, value: { writeText: async (text) => { written.push(text) } } })
  try {
    const copy = M.mount(M.SessionLine, line())
    menuOf(copy.tree).props.onCopy()
    const tree = await copy.settle()
    assert.deepEqual(written, ['s1'])
    const note = find(tree, (p) => p['data-session-action-note'] === 's1')
    assert.equal(note.length, 1)
    assert.equal(M.text(note[0]), t('copiedSessionId'))
  } finally {
    if (had) Object.defineProperty(globalThis.navigator, 'clipboard', had)
    else delete globalThis.navigator.clipboard
  }
})

test('a pinned row shows the pin at rest and Unpin on hover; pin and unpin go to DSH\'s workspace service', async () => {
  const asked = []
  const services = { pinSource: pins(['s1']), pin: async (id) => { asked.push(['pin', id]) }, unpin: async (id) => { asked.push(['unpin', id]) } }
  const pinned = M.mount(M.SessionLine, line({ services }))
  assert.equal(find(pinned.tree, (p) => p['aria-label'] === t('pinned')).length, 1, 'pin mark at rest')
  const unpin = find(pinned.tree, (p) => p['data-unpin-session'] === 's1')
  assert.equal(unpin.length, 1, 'hover Unpin button')
  unpin[0].props.onClick()
  assert.equal(menuOf(pinned.tree).props.pinned, true)
  const loose = M.mount(M.SessionLine, line({ services: { ...services, pinSource: pins([]) } }))
  assert.equal(find(loose.tree, (p) => p['data-unpin-session'] === 's1').length, 0)
  menuOf(loose.tree).props.onPin()
  await loose.settle()
  assert.deepEqual(asked, [['unpin', 's1'], ['pin', 's1']])
})

test('an archivable row has Archive and Delete in the menu; a stored-only row has neither', () => {
  const both = menuOf(M.mount(M.SessionLine, line({ onDelete: async () => {} })).tree).props
  assert.equal(both.canArchive, true)
  assert.equal(both.canDelete, true)
  const stored = { ...local, local: false, state: 'stored' }
  const none = menuOf(M.mount(M.SessionLine, line({ session: stored, readiness: M.sessionReadiness(stored, canRun, 'demo', t), onDelete: async () => {} })).tree).props
  assert.equal(none.canArchive, false)
  assert.equal(none.canDelete, false)
})
