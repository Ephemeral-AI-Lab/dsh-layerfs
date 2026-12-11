// Opening a conversation from the Storage pages: the opening pill (B2) while
// `sessions.open` runs, and the catalog publication before navigating. (The
// sidebar's session rows these tests once covered are gone with the sidebar
// LayerFS view, docs/specs/sessions-bind-by-use.md §5.)
//   node --test test/project-list-open.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { miniReact } from './mini-react.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-project-list-open-'))
await build({
  absWorkingDir: root,
  stdin: {
    contents: [
      "export { mount, elements, text } from 'react'",
      "export { locales as listLocales } from './src/client/projects/list-locale.ts'",
      "export { createApi } from './src/client/api.ts'",
      "export { OpeningConversation } from './src/client/projects/opening.tsx'",
    ].join('\n'),
    resolveDir: root, loader: 'tsx',
  },
  outfile: join(out, 'open.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24', logLevel: 'error',
  jsx: 'automatic', loader: { '.module.css': 'local-css', '.css': 'css' }, plugins: [miniReact],
})
const M = await import(pathToFileURL(join(out, 'open.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))

const fill = (text, vars = {}) => text.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? `{${k}}`))
const t = (key, vars) => fill(M.listLocales.en[key] ?? key, vars)
const find = (tree, pred) => M.elements(tree).filter((e) => pred(e.props ?? {}, e))

// ---------------------------------------------------------------- B2: opening

/** An API whose host answers stay pending until the test resolves them. */
function openingApi() {
  const answers = []
  const opened = []
  const web = {
    call: (request) => new Promise((resolve) => answers.push({ request, resolve })),
    events: async function* () { yield { type: 'ready' }; await new Promise(() => {}) },
  }
  const nav = {
    openPanel() {},
    openWorkspace: async () => {},
    openSession: (id) => opened.push(id),
    knowsSession: () => true,
    currentSessionId: () => undefined,
  }
  return { api: M.createApi(() => web, nav, () => undefined), answers, opened }
}
const flush = async () => { for (let i = 0; i < 3; i++) await new Promise((resolve) => setTimeout(resolve, 0)) }
const openingPill = (tree) => find(tree, (p) => 'data-opening-conversation' in p)

test('B2: the conversation says it is opening while sessions.open runs, and is gone on success', async () => {
  const { api, answers, opened } = openingApi()
  const seen = []
  const off = api.onOpening((opening) => seen.push(opening?.sessionId ?? null))
  const view = M.mount(M.OpeningConversation, { api, t })
  assert.equal(openingPill(view.tree).length, 0, 'nothing is opening at rest')
  // An ordinary op is not an opening.
  const catalog = api.op('projects.catalog')
  await flush()
  assert.equal(api.openingSession(), undefined)
  answers.shift().resolve({ ok: true, value: { rows: [] } })
  await catalog
  const open = api.op('sessions.open', { sessionId: 'stored-1', project: 'demo/app' })
  await flush()
  assert.equal(api.openingSession().sessionId, 'stored-1')
  assert.equal(api.openingSession().project, 'demo/app')
  const tree = await view.settle()
  const pill = openingPill(tree)
  assert.equal(pill.length, 1, 'the pending open is on screen')
  assert.equal(pill[0].props['data-opening-conversation'], 'stored-1')
  assert.equal(pill[0].props['data-opening-project'], 'demo/app')
  assert.equal(pill[0].props['data-opening-pane'], 'conversation', 'it is anchored to the conversation pane, not the window')
  assert.equal(pill[0].props.role, 'status', 'it is a status, not a dialog')
  assert.equal(pill[0].props['aria-live'], 'polite')
  assert.match(M.text(pill[0]), /Opening the conversation/)
  assert.equal(find(pill[0], (p) => typeof p.onClick === 'function').length, 0, 'it offers no action and covers nothing')
  answers[0].resolve({ ok: true, value: { sessionId: 'stored-1', navigate: { sessionId: 'stored-1' } } })
  await open
  await flush()
  assert.equal(api.openingSession(), undefined, 'the answer settles the state')
  assert.equal(openingPill(await view.settle()).length, 0, 'the pill is gone once the conversation is selected')
  assert.deepEqual(opened, ['stored-1'], 'the session is selected after the state clears')
  assert.deepEqual(seen, ['stored-1', null])
  off()
})

test('B2: a refused open clears the opening state too', async () => {
  const { api, answers } = openingApi()
  const view = M.mount(M.OpeningConversation, { api, t })
  const open = api.op('sessions.open', { sessionId: 'stored-2' })
  await flush()
  assert.equal(openingPill(await view.settle()).length, 1, 'it is shown while the refusal is pending')
  answers[0].resolve({ ok: false, error: { code: 'NotFound', message: 'This session is gone' } })
  await assert.rejects(open, /gone/)
  await flush()
  assert.equal(api.openingSession(), undefined)
  assert.equal(openingPill(await view.settle()).length, 0, 'a refusal leaves no opening pill behind')
})

test('B2: the pill takes no pointer events and never covers the composer or tabs', () => {
  const css = readFileSync(join(root, 'src/client/projects/opening.module.css'), 'utf8')
  const rule = /\.opening\s*\{[^}]*\}/.exec(css)?.[0] ?? ''
  assert.match(rule, /pointer-events:\s*none/, 'the status does not take the click')
  assert.doesNotMatch(rule, /inset:\s*0/, 'it is a pill, not a full-frame backdrop')
  assert.match(rule, /top:\s*var\(--lfs-opening-y, 50%\)/, 'the pane measure centres it vertically')
  assert.match(rule, /left:\s*var\(--lfs-opening-x, 50%\)/, 'the pane measure centres it horizontally')
  assert.match(rule, /translate\(-50%, -50%\)/, 'the pill, not its top-left corner, sits at the centre')
  assert.match(rule, /width:\s*max-content/, 'the centred left edge does not squeeze the status into a wrap')
  assert.match(rule, /white-space:\s*nowrap/, 'the status stays one line on a phone')
  assert.doesNotMatch(rule, /--dsh-frame-overlay-top/, 'it no longer hugs the top of the window')
  for (const lang of ['en', 'zh']) assert.ok(M.listLocales[lang].openingConversation, `${lang}.openingConversation`)
})

// ------------------------------------------------- catalog publication on open

test('the open hands the host summary to the catalog before navigating', async () => {
  const admitted = []
  const opened = []
  let known = false
  const summary = { sessionId: 'closed-1', updatedAt: 7, running: false, blank: false }
  const web = {
    call: async () => ({ ok: true, value: { sessionId: 'closed-1', navigate: { sessionId: 'closed-1' }, session: summary } }),
    events: async function* () { yield { type: 'ready' }; await new Promise(() => {}) },
  }
  const nav = {
    openPanel() {}, openWorkspace: async () => {},
    openSession: (id) => { opened.push(id) },
    knowsSession: () => known,
    admitSession: (s) => { admitted.push(s); known = s?.sessionId === 'closed-1' },
    currentSessionId: () => undefined,
  }
  const api = M.createApi(() => web, nav, () => undefined)
  await api.op('sessions.open', { sessionId: 'closed-1' })
  assert.deepEqual(admitted, [summary], 'the host summary seeds the catalog')
  assert.deepEqual(opened, ['closed-1'], 'the selected id is then opened')
  api.dispose()
})

test('an id missing after the wait and one catalog refresh refuses instead of opening', async () => {
  const opened = []
  let refreshes = 0
  const web = {
    call: async () => ({ ok: true, value: { sessionId: 'missing-1', navigate: { sessionId: 'missing-1' } } }),
    events: async function* () { yield { type: 'ready' }; await new Promise(() => {}) },
  }
  const nav = {
    openPanel() {}, openWorkspace: async () => {},
    openSession: (id) => { opened.push(id) },
    knowsSession: () => false,
    refreshSessions: async () => { refreshes++ },
    currentSessionId: () => undefined,
  }
  const api = M.createApi(() => web, nav, () => undefined)
  const failure = await api.op('sessions.open', { sessionId: 'missing-1' }).then(() => null, (e) => e)
  assert.ok(failure, 'the open is refused')
  assert.equal(failure.code, 'session/not-listed', 'a stable code the row can localize')
  assert.match(failure.message, /not in this window.s session list yet/, 'a clear refusal, not a silent blank')
  assert.equal(refreshes, 1, 'the catalog is read again once before refusing')
  assert.deepEqual(opened, [], 'no navigation to an id the catalog does not hold')
  api.dispose()
})

test('the host publishes the opened session summary (event + open answer)', () => {
  const host = readFileSync(join(root, 'src/host/sessions/index.ts'), 'utf8')
  assert.match(host, /const publishSession = \(sessionId: string, agent\?: any\)/, 'the host builds the summary it publishes')
  assert.match(host, /ctx\.emit\('api-session\/added' as never, summary as never\)/, 'it emits the same event DSH publishes on session/created')
  assert.match(host, /summaryFor\?\.\(session\)/, 'from the controller list state, not a hand-made shape')
  const open = host.slice(host.indexOf("'sessions.open'"), host.indexOf("'sessions.close'"))
  assert.match(open, /const summary = publishSession\(sessionId, resolved\?\.agent\)/, 'every open publishes, live agent or not')
  assert.match(open, /session: summary/, 'the answer carries it for a client whose event was lost')
  assert.doesNotMatch(open, /catch \{ \/\* not in the catalog yet \*\/ \}/, 'no swallowed navigation')
})
