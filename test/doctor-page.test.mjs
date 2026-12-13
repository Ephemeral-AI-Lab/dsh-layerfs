// The Doctor page's scenarios (dsh-layerfs#76), driven through the page
// itself: its controller hook, rail, header and rows over a host that answers
// with the real answers of doctor-examples.json (mini-react: no DOM, the
// components run with their hooks and are pressed through their handlers).
//
// Covered: each status, a rollup, a blocked node, a `not_checked` reason, a
// remedy at each safety level, an in-place confirmation, a `no_fix_reason`,
// Check progress and Stop, Verify progress and Cancel, "N more", Problems.
//   node --test test/doctor-page.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { miniReact } from './mini-react.mjs'
import { answerFor, callKey, doneRun, real, treeAnswer } from './fixtures/doctor-scenarios.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-doctor-page-'))
await build({
  absWorkingDir: root,
  stdin: {
    contents: [
      "export { mount, elements, text } from 'react'",
      "export { DoctorBody, Rail, Head, Sections } from './src/client/doctor/DoctorPage.tsx'",
      "export { Row, Finding, RemedyConfirm, NotChecked, ProblemEntry, VerifyResult, wordsOf } from './src/client/doctor/Row.tsx'",
      "export * as dm from './src/client/doctor/model.ts'",
      "export { locales } from './src/client/doctor/locale.ts'",
    ].join('\n'),
    resolveDir: root, loader: 'tsx',
  },
  outfile: join(out, 'page.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24', logLevel: 'error',
  jsx: 'automatic', loader: { '.module.css': 'local-css', '.css': 'css' }, plugins: [miniReact],
})
const M = await import(pathToFileURL(join(out, 'page.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))

const fill = (s, vars = {}) => s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? `{${k}}`))
const tOf = (lang) => (key, vars) => fill(M.locales[lang][key] ?? key, vars)
const t = tOf('en')
const w = M.wordsOf(t)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** Renders an element tree all the way down: each function component is mounted with its hooks. */
function deep(node) {
  if (Array.isArray(node)) return node.map(deep)
  if (!node || typeof node !== 'object' || !('props' in node)) return node
  if (typeof node.type === 'function') return deep(M.mount(node.type, node.props).tree)
  const { children } = node.props
  return { ...node, props: { ...node.props, ...(children !== undefined ? { children: deep(children) } : {}) } }
}
const all = (tree) => M.elements(tree)
/** The text of a tree, a space between elements (as a reader hears it). */
const spaced = (node) => (node == null || typeof node === 'boolean' ? '' : typeof node !== 'object' ? String(node) : Array.isArray(node) ? node.map(spaced).join(' ') : ` ${spaced(node.props?.children)} `)
const words = (tree) => spaced(tree).replace(/\s+/g, ' ').trim()
const byType = (tree, type) => all(tree).filter((e) => e.type === type)
const button = (tree, label) => all(tree).find((e) => (e.type === 'Button' || e.type === 'button') && M.text(e).trim() === label)

/** A host that answers the page's calls in one scenario and lets the test send its events. */
function fakeHost(scenario, held = {}) {
  const calls = []
  const listeners = new Map()
  const results = { last: [], running: [], remedies: [], verifies: [], ...held }
  const api = {
    call: async (method, path, body) => {
      calls.push({ method, path, body })
      if (method === 'GET' && path === '/api/doctor/tree') return { at: 1, home: { home: '/capture/home', state: 'ready', version: '2.0.0', generation: 19, reason: null, fix: null }, tree: treeAnswer(scenario).tree }
      if (method === 'GET' && path.startsWith('/api/doctor/tree/')) {
        const [kind, name] = path.slice('/api/doctor/tree/'.length).split('/')
        const got = answerFor(scenario, callKey('tree', kind, decodeURIComponent(name)))
        if (!got) throw Object.assign(new Error('no such place'), { code: 'NotFound' })
        return { at: 2, node: got.answer }
      }
      if (method === 'GET' && path === '/api/doctor/results') return results
      if (method === 'POST' && path === '/api/doctor/runs') return { runs: body.runs, already: [] }
      if (method === 'POST' && path === '/api/doctor/verifies') return { verify: { ...body, state: 'queued' }, already: false }
      return { stopped: true }
    },
    onEvent: (type, fn) => {
      listeners.set(type, [...(listeners.get(type) ?? []), fn])
      return () => listeners.set(type, (listeners.get(type) ?? []).filter((f) => f !== fn))
    },
  }
  const emit = (type, data) => { for (const fn of listeners.get(type) ?? []) fn({ type, data }) }
  const posts = (path) => calls.filter((c) => c.method === 'POST' && c.path === path)
  return { api, calls, emit, posts }
}

/** Pages mounted by the test that runs now: unmounted after it (their clock and event listeners end). */
const mounted = []
test.afterEach(() => { for (const page of mounted.splice(0)) page.unmount() })

/** The page mounted over a host; `select` opens a place as the rail does. */
async function open(scenario, held) {
  const host = fakeHost(scenario, held)
  const page = M.mount(M.DoctorBody, { api: host.api, t, ts: (k) => k, refreshKey: 0 })
  mounted.push(page)
  await page.settle()
  const view = () => deep(page.tree)
  const rail = () => byType(page.tree, M.Rail)[0].props
  const select = async (id) => { rail().select(id); page.render(); await page.settle() }
  const head = () => byType(page.tree, M.Head)[0].props
  return { ...host, page, view, select, head, settle: () => page.settle() }
}
const homeRun = (scenario) => doneRun('home', null, answerFor(scenario, 'doctor:home').answer, Date.now())

// ---------------------------------------------------------------- statuses

test('opening the page reads the tree and the held results; it runs no doctor', async () => {
  const p = await open('healthy')
  assert.deepEqual(p.calls.map((c) => `${c.method} ${c.path}`).sort(), ['GET /api/doctor/results', 'GET /api/doctor/tree'])
  const text = words(p.view())
  assert.match(text, /Home/)
  assert.match(text, /Machines.*docker.*macos-host.*Stores.*local.*Sandboxes.*host/)
  assert.doesNotMatch(text, /Buckets/, 'no Buckets group: Home › Buckets checks buckets')
  assert.match(text, /Not checked/, 'no result yet: not checked')
  assert.match(text, /Nothing checked yet/)
})

test('each status shows its word and tone; the header says the worst with its count', async () => {
  const p = await open('down', { last: [homeRun('down')] })
  let text = words(p.view())
  assert.match(text, /2 errors/)
  assert.match(text, /Problems/)
  // Problems: each a path of places and the message; blocked nodes are left out
  const problems = byType(p.view(), 'div').filter((e) => e.props['data-id'] && /daemon:|store:gone/.test(e.props['data-id']))
  assert.ok(problems.some((e) => /Sandbox host/.test(M.text(e)) && /does not answer/.test(M.text(e))))
  assert.doesNotMatch(text, /workspace:host:shop/)
  await p.select('machine:docker')
  text = words(p.view())
  assert.match(text, /This machine.*docker.*machine\.provider.*its provider answers; it is stopped.*Notice/, 'a notice keeps its message in the row, its check in mono')
  assert.match(text, /Worker.*docker.*Not checked: blocked by machine docker/)
  const tones = new Set(all(p.view()).filter((e) => e.props?.['data-tone'] && e.type === 'span').map((e) => e.props['data-tone']))
  for (const tone of ['notice', 'nc']) assert.ok(tones.has(tone), tone)
  await p.select('sandbox:host')
  text = words(p.view())
  assert.match(text, /Daemons.*local.*Error/)
  assert.match(text, /Workspaces.*shop.*Not checked: blocked by daemon host\/local/, 'a blocked node names its blocker')
  await p.select('home')
  const warn = await open('warning', { last: [homeRun('warning')] })
  await warn.select('machine:macos-host')
  text = words(warn.view())
  assert.match(text, /1 warning/)
  assert.match(text, /machine\.disk/)
  const ok = await open('healthy', { last: [homeRun('healthy')] })
  assert.match(words(ok.view()), /OK/)
  assert.match(words(ok.view()), /This home Home OK/, 'the home\'s own row is named')
  assert.doesNotMatch(words(ok.view()), /errors?|warnings?/)
})

test('a rollup: a place\'s dot is the worst under it, its own row its own verdict', async () => {
  const p = await open('down', { last: [homeRun('down')] })
  await p.select('machine:macos-host')
  const v = p.view()
  // the rail's dot for macos-host: error (a daemon under its Sandbox); "This machine" is OK
  const item = all(v).find((e) => e.type === 'button' && /macos-host/.test(M.text(e)) && 'aria-current' in e.props)
  assert.equal(all(item).find((e) => e.props?.['data-tone'] && e.type === 'span').props['data-tone'], 'error')
  assert.match(words(v), /This machine.*macos-host.*OK.*Sandboxes.*host.*Error/)
})

test('a blocked node\'s blocker is a link to its place', async () => {
  const p = await open('down', { last: [homeRun('down')] })
  await p.select('machine:docker')
  const link = all(p.view()).find((e) => e.type === 'button' && M.text(e).trim() === 'machine docker')
  assert.ok(link, 'the blocker links')
  link.props.onClick({ stopPropagation() {} })
  p.page.render(); await p.settle()
  assert.equal(p.head().item.id, 'machine:docker')
})

test('a `not_checked` node shows its reason; Problems lists it', async () => {
  for (const reason of ['timeout', 'busy', 'lost', 'incomplete']) {
    const p = await open(`nc-${reason}`, { last: [doneRun('store', 'local', answerFor(`nc-${reason}`, 'doctor:store:local').answer, Date.now())] })
    const text = words(p.view())
    assert.match(text, new RegExp(`Problems.*shop.*Not checked`), reason)
    await p.select('store:local')
    assert.match(words(p.view()), new RegExp(`Not checked: ${w.why(reason)}`), reason)
  }
})

// ---------------------------------------------------------------- findings and remedies

const findingOf = (scenario) => answerFor(scenario, 'doctor:store:local').answer
function finding(node, remedy) {
  const f = M.mount(M.Finding, { id: 'store:local', node, w, run: null, refused: undefined, remedy })
  return { f, view: () => deep(f.tree) }
}

test('a finding shows its message, check and evidence; with no remedy, "No fix yet: <no_fix_reason>"', async () => {
  const gone = real('store.doctor.gone')
  const { view } = finding(gone, () => assert.fail('nothing to run'))
  const text = words(view())
  assert.match(text, /machine macos-host has no file where its record says/)
  assert.match(text, /store\.connection/)
  assert.ok(all(view()).some((e) => e.props?.title === 'reason' && M.text(e) === 'missing'), 'each evidence value has its key as tooltip')
  assert.match(text, /No fix yet: no call restores the file in place/)
  assert.equal(all(view()).filter((e) => e.type === 'Button').length, 0, 'no button, and never the shell fix line')
})

for (const safety of ['read', 'safe']) {
  test(`a ${safety} remedy runs on the press: its label comes from its steps, its safety beside it`, () => {
    const pressed = []
    const node = findingOf(`remedy-${safety}`)
    const { f, view } = finding(node, (...a) => pressed.push(a))
    const label = safety === 'read' ? 'Preview' : 'Settle'
    assert.ok(button(view(), label), label)
    assert.match(words(view()), new RegExp(`${label} ${safety}`))
    button(view(), label).props.onClick()
    f.render()
    assert.deepEqual(pressed, [['store:local', node.remedy]], 'no confirmation')
  })
}

for (const safety of ['disruptive', 'destructive']) {
  test(`a ${safety} remedy confirms in place, with its impact, before it runs`, () => {
    const pressed = []
    const node = findingOf(`remedy-${safety}`)
    const { f, view } = finding(node, (...a) => pressed.push(a))
    const label = safety === 'disruptive' ? 'Settle and release' : 'Remove'
    button(view(), label).props.onClick()
    f.render()
    assert.deepEqual(pressed, [], 'the press only asks')
    let v = view()
    const box = all(v).find((e) => e.props?.['data-confirm'])
    assert.equal(box.props['data-confirm'], safety, 'the finding box itself is the confirmation: no modal')
    assert.match(words(v), new RegExp(`This remedy is ${safety}\\. ${node.remedy.impact.replace(/[()]/g, '.')}`))
    assert.ok(button(v, 'Cancel'))
    const action = button(v, label)
    assert.equal(action.props['data-safety'], safety)
    assert.match(action.props.className ?? '', safety === 'destructive' ? /danger/ : /warnSolid/)
    // Cancel goes back to the finding; the action then runs it, confirmed with its safety word
    button(v, 'Cancel').props.onClick()
    f.render()
    assert.equal(all(view()).find((e) => e.props?.['data-confirm']), undefined)
    button(view(), label).props.onClick(); f.render()
    v = view()
    button(v, label).props.onClick(); f.render()
    assert.deepEqual(pressed, [['store:local', node.remedy, safety]])
  })
}

test('a step worse than its remedy decides the confirmation: a "safe" remedy with a destructive step confirms destructive', () => {
  const pressed = []
  const node = structuredClone(findingOf('remedy-safe'))
  node.remedy.steps[0].safety = 'destructive'
  const { f, view } = finding(node, (...a) => pressed.push(a))
  assert.match(words(view()), /Settle destructive/, 'the safety shown is the worst')
  button(view(), 'Settle').props.onClick(); f.render()
  assert.deepEqual(pressed, [], 'the press only asks')
  const box = all(view()).find((e) => e.props?.['data-confirm'])
  assert.equal(box.props['data-confirm'], 'destructive')
  button(view(), 'Settle').props.onClick(); f.render()
  assert.deepEqual(pressed, [['store:local', node.remedy, 'destructive']])
})

test('R FAIL 4: a remedy\'s button and its confirmation\'s action name the node they act on; the visible words stay short', () => {
  const node = findingOf('remedy-destructive')
  const { f, view } = finding(node, () => {})
  const press = button(view(), 'Remove')
  assert.equal(press.props['aria-label'], 'Remove: Store local')
  press.props.onClick(); f.render()
  const box = all(view()).find((e) => e.props?.['data-confirm'])
  assert.equal(box.props['aria-label'], 'Remove: Store local')
  assert.equal(button(view(), 'Remove').props['aria-label'], 'Remove: Store local')
  assert.equal(w.node('home'), 'Home')
  assert.equal(w.node('daemon:host'), 'daemon host')
  for (const lang of ['en', 'zh']) assert.ok(M.locales[lang].dpRemedyNamed.includes('{remedy}') && M.locales[lang].dpRemedyNamed.includes('{node}'), lang)
})

test('after its steps the remedy stays busy, reading Done, until the node\'s doctor answers again', () => {
  const node = findingOf('remedy-safe')
  const run = { id: 'r', node: 'store:local', remedy: node.remedy.id, step: 0, steps: ['settle'], state: 'done', check: 'chk-r' }
  const pressed = []
  const checking = M.mount(M.Finding, { id: 'store:local', node, w, run, checking: true, refused: undefined, remedy: (...a) => pressed.push(a) })
  let v = deep(checking.tree)
  assert.equal(button(v, 'Settle').props['aria-disabled'], true)
  assert.match(words(v), /Done\. Checking again…/)
  button(v, 'Settle').props.onClick()
  assert.deepEqual(pressed, [], 'no second run while it is checked again')
  const after = M.mount(M.Finding, { id: 'store:local', node, w, run, checking: false, refused: undefined, remedy: () => {} })
  v = deep(after.tree)
  assert.doesNotMatch(words(v), /Done/, 'once it answered, the answer speaks for the node')
  for (const m of [checking, after]) m.unmount()
})

test('a remedy through the page: POSTed with its confirmation, its steps and outcome shown on the row', async () => {
  const node = findingOf('remedy-disruptive')
  const p = await open('remedy-disruptive', { last: [doneRun('store', 'local', node, Date.now())] })
  await p.select('store:local')
  const row = byType(p.page.tree, M.Sections)[0].props
  row.doctor.remedy('store:local', node.remedy, 'disruptive')
  await p.settle()
  const post = p.posts('/api/doctor/remedies')[0]
  assert.deepEqual({ ...post.body, id: 'x' }, { id: 'x', node: 'store:local', remedy: 'store.mount_holders.settle_release', confirm: 'disruptive' })
  p.emit('doctor-remedy', { id: post.body.id, node: 'store:local', remedy: node.remedy.id, step: 1, steps: ['settle', 'release'], state: 'running' })
  p.page.render()
  assert.match(words(p.view()), /release… \(2 of 2\)/)
  p.emit('doctor-remedy', { id: post.body.id, node: 'store:local', remedy: node.remedy.id, step: 1, steps: ['settle', 'release'], state: 'refused', refusal: { code: 'Conflict', message: 'the holder is live' } })
  p.page.render()
  assert.match(words(p.view()), /Refused: the holder is live/)
})

// ---------------------------------------------------------------- Check and Verify

test('Check: the header shows the progress and Stop; dots follow each finished node; Stop asks the host', async () => {
  const p = await open('down')
  p.head().doctor.check('home')
  await p.settle()
  const post = p.posts('/api/doctor/runs')[0]
  const run = post.body.runs[0]
  assert.equal(run.kind, 'home')
  const lines = answerFor('down', 'doctor:home').progress
  for (const line of lines.slice(0, 3)) p.emit('doctor-run', { id: run.id, kind: 'home', name: null, group: null, state: 'running', started: 1, ended: null, progress: line })
  p.page.render()
  const third = lines[2]
  assert.match(words(p.view()), new RegExp(`Checking · ${third.phase} · ${third.done} of ${third.total}`))
  assert.ok(button(p.view(), 'Stop'))
  button(p.view(), 'Stop').props.onClick()
  await p.settle()
  assert.equal(p.posts(`/api/doctor/runs/${run.id}/stop`).length, 1)
  assert.match(words(p.view()), /Stopping…/)
  p.emit('doctor-run', { id: run.id, kind: 'home', name: null, group: null, state: 'done', started: 1, ended: Date.now(), answer: real('home.doctor.cancelled'), stopped: true })
  p.page.render(); await p.settle()
  const text = words(p.view())
  assert.match(text, /Stopped: what it reached is shown\./)
  assert.ok(button(p.view(), 'Check'))
})

test('F12: a Check the host has not started reads Waiting to start with Stop, after a moment; never a silent Checking', async () => {
  const p = await open('down')
  p.head().doctor.check('home')
  await p.settle()
  const run = p.posts('/api/doctor/runs')[0].body.runs[0]
  assert.match(words(p.view()), /Checking…/, 'just pressed: a moment to start first')
  // the host holds it queued (its turn is another call's) for longer than that moment
  p.emit('doctor-run', { id: run.id, kind: 'home', name: null, group: null, state: 'queued', started: Date.now() - M.dm.WAIT_SHOWN_MS - 1000, ended: null })
  p.page.render()
  assert.match(words(p.view()), /Waiting to start/)
  assert.doesNotMatch(words(p.view()), /Checking…/)
  const waiting = all(p.view()).find((e) => M.text(e) === 'Waiting to start')
  assert.equal(waiting.props.title, t('dpWaitingTip'))
  assert.ok(button(p.view(), 'Stop'), 'Stop ends the wait')
  // its process started: Checking
  p.emit('doctor-run', { id: run.id, kind: 'home', name: null, group: null, state: 'running', started: Date.now() - 5000, ended: null })
  p.page.render()
  assert.match(words(p.view()), /Checking…/)
  assert.doesNotMatch(words(p.view()), /Waiting to start/)
  for (const lang of ['en', 'zh']) assert.ok(M.locales[lang].dpWaitingTurn && M.locales[lang].dpWaitingTip, lang)
})

test('Verify data: progress and Cancel in the header; a cancelled result shows its layers not checked, never as corruption', async () => {
  const p = await open('healthy')
  await p.select('store:local')
  button(p.view(), 'Verify data').props.onClick()
  await p.settle()
  const post = p.posts('/api/doctor/verifies')[0]
  assert.deepEqual({ ...post.body, id: 'x' }, { id: 'x', kind: 'store', name: 'local' })
  const base = { id: post.body.id, kind: 'store', name: 'local', started: 1, ended: null }
  p.emit('doctor-verify', { ...base, state: 'running', progress: { phase: 'structural', done: 1, total: 4 } })
  p.page.render()
  assert.match(words(p.view()), /Verifying · Structural · 1 of 4/)
  p.emit('doctor-verify', { ...base, state: 'running', progress: { phase: 'content', done: 7, total: null } })
  p.page.render()
  assert.match(words(p.view()), /Verifying · Content · 7/)
  button(p.view(), 'Cancel').props.onClick()
  await p.settle()
  assert.equal(p.posts(`/api/doctor/verifies/${post.body.id}/stop`).length, 1)
  const partial = structuredClone(real('store.verify.big.cancelled').answer ?? real('store.verify.big.cancelled'))
  p.emit('doctor-verify', { ...base, state: 'done', ended: 2, stopped: true, answer: { ...partial, store: 'local' } })
  p.page.render()
  const text = words(p.view())
  assert.match(text, /Verify data.*Cancelled: the layers it did not reach are not checked\./)
  assert.match(text, /Physical.*Not checked: cancelled.*Structural.*Not checked: cancelled.*Content.*Not checked: cancelled/)
  assert.doesNotMatch(text, /Error/, 'not checked is never shown as corruption')
})

test('Verify data\'s problems: each with its check, object and what reaches it; "N more" from problems_count', () => {
  const run = { id: 'v', kind: 'store', name: 'local', state: 'done', started: 1, ended: 2, answer: answerFor('corrupt', 'verify:store:local').answer }
  const text = words(deep(M.mount(M.VerifyResult, { run, w }).tree))
  assert.match(text, /Content.*3 problems/)
  assert.match(text, /delta base missing.*store\.objects\.delta.*b3f1a07c9e.*reached by local\/shop · main, local\/shop · work/)
  assert.match(text, /object cannot be read.*no Branch reaches it/)
  assert.match(text, /1 more problem not listed/)
  // a project's Verify: its Store-wide layer is not checked for its scope
  const project = { ...run, kind: 'project', name: 'local/shop', answer: real('project.verify.local/shop') }
  assert.match(words(deep(M.mount(M.VerifyResult, { run: project, w }).tree)), /Physical.*Not checked: Store-wide layer/)
})

test('a project row offers Verify data; a Store of 25 projects lists 20 and "5 more"', async () => {
  const p = await open('many')
  await p.select('store:local')
  const text = words(p.view())
  assert.match(text, /Projects/)
  assert.match(text, /5 more/)
  const rows = byType(p.view(), 'div').filter((e) => /^project:/.test(e.props['data-id'] ?? ''))
  assert.equal(rows.length, 20)
  assert.ok(button(rows[0], 'Verify data'), 'on hover and on focus (CSS); in the tree always')
})

test('a project\'s Verify data: its progress under the row and Cancel on the row', async () => {
  const p = await open('healthy')
  await p.select('store:local')
  const row = () => byType(p.view(), 'div').find((e) => e.props['data-id'] === 'project:local/shop')
  button(row(), 'Verify data').props.onClick({ stopPropagation() {} })
  await p.settle()
  const post = p.posts('/api/doctor/verifies')[0]
  assert.deepEqual({ ...post.body, id: 'x' }, { id: 'x', kind: 'project', name: 'local/shop' })
  const base = { id: post.body.id, kind: 'project', name: 'local/shop', started: 1, ended: null }
  p.emit('doctor-verify', { ...base, state: 'running', progress: { phase: 'content', done: 2, total: 5 } })
  p.page.render()
  assert.match(words(row()), /Verifying · Content · 2 of 5/)
  assert.equal(button(row(), 'Verify data'), undefined)
  button(row(), 'Cancel').props.onClick({ stopPropagation() {} })
  await p.settle()
  assert.equal(p.posts(`/api/doctor/verifies/${post.body.id}/stop`).length, 1)
})

test('a node not checked with no reason reads plain "Not checked", never a reason LayerFS did not give', () => {
  const v = deep(M.mount(M.NotChecked, { node: { id: 'store:local', status: 'not_checked' }, w, go: () => {} }).tree)
  assert.equal(words(v).trim(), 'Not checked')
})

test('the locale: en and zh have the same keys; no 医生', () => {
  assert.deepEqual(Object.keys(M.locales.zh).sort(), Object.keys(M.locales.en).sort())
  assert.ok(!Object.values(M.locales.zh).some((v) => v.includes('医生')))
  for (const key of ['diagnoseHost', 'runDiagnostics', 'checkIntegrity', 'testConnection']) assert.ok(M.locales.en[key] && M.locales.zh[key], key)
  // the page's words come from the answers: no check list of its own
  const src = readFileSync(join(root, 'src/client/doctor/locale.ts'), 'utf8')
  assert.doesNotMatch(src, /chk_/)
})
