// Issue #56 T7b: the trajectory timeline folds. Its decision
// (`resolveTimelineOpen`: the remembered choice, a phone, the stored choice,
// then the turn count), its CSS (the toggle line is the header; the block opens
// only through `data-open`), its markup (chevron + name + counts, `aria-controls`
// naming the block, `aria-expanded` following it) and its guards (the view still
// mounts without `matchMedia`/`localStorage`) are pinned here. Rendered with the
// project's mini React runtime (test/mini-react.mjs), so the assertions are on
// elements and text: no DOM.
//   node --test test/trajectory-timeline-fold.test.mjs
import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { miniReact } from './mini-react.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-trajectory-timeline-fold-'))
await build({
  absWorkingDir: root,
  stdin: {
    contents: [
      "export { mount, elements, text } from 'react'",
      "export { TrajectoryView } from './src/client/views/TrajectoryView.tsx'",
      "export { resolveTimelineOpen } from './src/client/views/trajectory-model.ts'",
      "export { locales } from './src/client/views/locale.ts'",
    ].join('\n'),
    resolveDir: root, loader: 'tsx',
  },
  outfile: join(out, 'timeline-fold.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24', logLevel: 'error',
  jsx: 'automatic', loader: { '.module.css': 'local-css', '.css': 'css' }, plugins: [miniReact],
})
const M = await import(pathToFileURL(join(out, 'timeline-fold.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))

const t = (key, vars = {}) => {
  const text = M.locales.en[key]
  return text === undefined ? key : String(text).replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? ''))
}

// ---------------------------------------------------------------- the decision

test('the fold decision: remembered, phone, stored, then the turn count', () => {
  const decide = (options) => M.resolveTimelineOpen({ phone: false, turns: 0, ...options })
  assert.equal(decide({ turns: 0 }), false, '0 turns on desktop start folded')
  assert.equal(decide({ turns: 1 }), false, '1 turn on desktop starts folded')
  assert.equal(decide({ turns: 2 }), true, '2 turns on desktop start open')
  assert.equal(decide({ turns: 2, phone: true }), false, 'a phone starts folded')
  assert.equal(decide({ phone: true, remembered: true, turns: 2 }), true, 'the remembered choice wins on a phone')
  assert.equal(decide({ phone: true, remembered: false, turns: 2 }), false, 'a remembered fold stays folded')
  assert.equal(decide({ stored: false, turns: 2 }), false, 'a stored fold wins over 2 turns')
  assert.equal(decide({ stored: true, turns: 1 }), true, 'a stored open wins over 1 turn')
  assert.equal(decide({ phone: true, stored: true, turns: 2 }), false, 'a phone beats the stored open')
})

// --------------------------------------------------------------------- the CSS

const css = readFileSync(join(root, 'src/client/views/trajectory.module.css'), 'utf8')
const stripped = (source) => source.replace(/\/\*[\s\S]*?\*\//g, '')

/* Every rule of the stylesheet with the at-rule enclosing it (`''` is the base
 * layer), so an assertion can tell a base declaration from a container override
 * instead of matching text that happens to look right. */
function parseRules(source) {
  const text = stripped(source)
  const rules = []
  const walk = (chunk, at) => {
    let i = 0
    let start = 0
    while (i < chunk.length) {
      if (chunk[i] === '{') {
        const selector = chunk.slice(start, i).trim().replace(/\s+/g, ' ')
        let end = i + 1
        let depth = 1
        while (end < chunk.length && depth > 0) {
          if (chunk[end] === '{') depth += 1
          else if (chunk[end] === '}') depth -= 1
          end += 1
        }
        const body = chunk.slice(i + 1, end - 1)
        if (/^@(media|container|supports)\b/.test(selector)) walk(body, at ? `${at} ${selector}` : selector)
        else if (!selector.startsWith('@')) rules.push({ selector, body, at })
        i = end
        start = end
        continue
      }
      i += 1
    }
  }
  walk(text, '')
  return rules
}

const rules = parseRules(css)
const selectors = (rule) => rule.selector.split(',').map((s) => s.trim())
const matches = (rule, selector) => selectors(rule).includes(selector)
const baseRules = (selector) => rules.filter((rule) => rule.at === '' && matches(rule, selector))

/* The declarations a selector ends up with in the base layer (last wins). */
function effective(selector) {
  const found = baseRules(selector)
  assert.ok(found.length > 0, `${selector} has a base rule`)
  const declarations = new Map()
  for (const rule of found) {
    for (const part of rule.body.split(';')) {
      const colon = part.indexOf(':')
      if (colon < 0) continue
      declarations.set(part.slice(0, colon).trim(), part.slice(colon + 1).trim().replace(/\s+/g, ' '))
    }
  }
  return declarations
}

test('the toggle line is a base-layer inline-flex, not a width-gated row', () => {
  assert.equal(effective('.timelineToggle').get('display'), 'inline-flex', '.timelineToggle is inline-flex')
  const gated = rules.filter((rule) => rule.at !== '' && matches(rule, '.timelineToggle') && /display/.test(rule.body))
  assert.deepEqual(gated.map((rule) => rule.selector), [], 'no media/container query hides or re-shows the toggle')
})

test('the block is folded by default and unfolds only through [data-open]', () => {
  assert.equal(effective('.timelineBlock').get('display'), 'none', '.timelineBlock is display: none')
  assert.equal(effective('.timelineBlock[data-open]').get('display'), 'block', '[data-open] is display: block')
  const gated = rules.filter((rule) => rule.at !== '' && matches(rule, '.timelineBlock'))
  assert.deepEqual(gated.map((rule) => rule.selector), [], 'no media/container query changes the block')
})

test('the counts ride on the toggle: one line, at its right edge', () => {
  const counts = effective('.timelineToggle .counts')
  assert.equal(counts.get('white-space'), 'nowrap', 'the counts never wrap in the toggle')
  assert.equal(counts.get('margin-left'), 'auto', 'the counts sit at the toggle\'s right edge')
})

test('the replaced head row and the summary are gone from the stylesheet', () => {
  const head = rules.filter((rule) => /\.timelineHead(?![-\w])/.test(rule.selector))
  assert.deepEqual(head.map((rule) => rule.selector), [], 'no .timelineHead rule remains')
  assert.equal(stripped(css).includes('.timelineSummary'), false, 'no .timelineSummary rule exists')
})

test('the timeline name is styled in the base layer, not width-gated', () => {
  const gated = rules.filter((rule) => rule.at !== '' && matches(rule, '.timelineName'))
  assert.deepEqual(gated.map((rule) => rule.selector), [], 'no media/container query restyles the name')
  assert.equal(effective('.timelineName').get('color'), 'var(--dsw-alias-label-tertiary)', 'the name keeps its muted label color')
})

// ------------------------------------------------------------------ the markup

const sessions = { getSnapshot: () => ({ byId: {} }), subscribe: () => () => {} }
const record = (seq, turn) => ({ kind: 'user', seq, turn, at: 1000 + seq, source: 'user', text: `record ${seq}` })
const turn = (n) => ({ turn: n, at: 1000 + n, endAt: 2000 + n, records: [record(n, n)], orphanCalls: [], hostOps: [], checkpoints: [] })
const answerOf = (sessionId, turns) => ({
  sessionId, project: 'st/p', branch: 'b1', turns, logLoaded: true,
  counts: { versionsCreated: 2, callsWithVersions: 1 }, revision: 'r1',
})
function fakeApi(answer) {
  const listeners = new Map()
  return {
    api: {
      op: async (name, args) => (name === 'session.projects' ? { sessionId: args.sessionId, projects: [] } : answer),
      onEvent: (name, listener) => {
        const list = listeners.get(name) ?? []
        list.push(listener)
        listeners.set(name, list)
        return () => {}
      },
    },
  }
}
/** Replies in order (an Error rejects, a Promise is awaited); the last reply repeats. */
function fakeApiSequence(replies) {
  const calls = []
  return {
    calls,
    api: {
      op: async (name, args) => {
        // the session's bound projects (docs/specs/sessions-bind-by-use.md): none, and not one of the trajectory reads counted here
        if (name === 'session.projects') return { sessionId: args.sessionId, projects: [] }
        const reply = replies[Math.min(calls.length, replies.length - 1)]
        calls.push({ name, args })
        if (reply instanceof Error) throw reply
        return typeof reply === 'function' ? reply() : reply
      },
      onEvent: () => () => {},
    },
  }
}
const mountView = (api, sessionId) => M.mount(M.TrajectoryView, { api, sessionId, t, sessions, hideComposer: () => () => {} })
/** Renders until no effect has queued a state change: the fold decision is one render after the answer's. */
async function settled(view) {
  for (let pass = 0; pass < 6; pass++) {
    const tree = await view.settle()
    if (!view.dirty) return tree
  }
  return view.tree
}
const toggleOf = (tree) => M.elements(tree).find((element) => element.props?.['aria-controls'] !== undefined)
const blockOf = (tree, toggle) => M.elements(tree).find((element) => element.props?.id === toggle.props['aria-controls'])

test('the toggle is the header: chevron, name and counts', async () => {
  const sessionId = 'timeline-fold-tree'
  const view = mountView(fakeApi(answerOf(sessionId, [turn(1), turn(2)])).api, sessionId)
  try {
    const tree = await settled(view)
    const toggle = toggleOf(tree)
    assert.ok(toggle, 'the timeline toggle is in the tree')
    assert.equal(toggle.type, 'button', 'the header is a button')
    const inside = M.elements(toggle)
    assert.ok(inside.some((element) => /chevron/.test(element.props?.className ?? '')), 'the chevron is in the toggle')
    assert.match(M.text(toggle), /Trajectory timeline/, 'the timeline name is in the toggle')
    assert.match(M.text(toggle), /Versions created: 2 · by tool calls: 1/, 'the counts are in the toggle')
    const counts = inside.find((element) => /counts/.test(element.props?.className ?? ''))
    assert.ok(counts, 'the counts have their own element')
  } finally {
    view.unmount()
  }
})

test('a failed fresh read leaves a cached answer undecided; a retry decides', async () => {
  const sessionId = 'timeline-fold-stale-failure'
  const seed = mountView(fakeApi(answerOf(sessionId, [turn(1), turn(2)])).api, sessionId)
  try {
    assert.equal(toggleOf(await settled(seed)).props['aria-expanded'], true, 'the cache is seeded with an open 2-turn page')
  } finally {
    seed.unmount()
  }

  const fresh = answerOf(sessionId, [turn(1), turn(2), turn(3)])
  const { api, calls } = fakeApiSequence([new Error('trajectory read failed'), fresh])
  const props = { api, sessionId, t, sessions, hideComposer: () => () => {} }
  const view = M.mount(M.TrajectoryView, props)
  try {
    let tree = await settled(view)
    assert.equal(calls.length, 1, 'the fresh read ran and failed')
    assert.equal(toggleOf(tree).props['aria-expanded'], false, 'the cached 2-turn page did not decide the fold')
    // A view request makes the mounted view read again without a retry button.
    view.render({ ...props, viewRequest: { view: 'trajectory', focus: { kind: 'tool-call', callId: 'retry' } } })
    tree = await settled(view)
    assert.equal(calls.length, 2, 'the retry read ran')
    assert.equal(toggleOf(tree).props['aria-expanded'], true, 'the successful read decided from its 3 turns')
  } finally {
    view.unmount()
  }
})

test('a successful read decides from its own page, not the cached answer, and only once', async () => {
  const sessionId = 'timeline-fold-fresh-page'
  const seed = mountView(fakeApi(answerOf(sessionId, [turn(1), turn(2)])).api, sessionId)
  try {
    assert.equal(toggleOf(await settled(seed)).props['aria-expanded'], true, 'the cache is seeded with an open 2-turn page')
  } finally {
    seed.unmount()
  }

  let release
  const pending = new Promise((resolve) => { release = resolve })
  const later = answerOf(sessionId, [turn(1), turn(2), turn(3)])
  const { api, calls } = fakeApiSequence([pending, later])
  const props = { api, sessionId, t, sessions, hideComposer: () => () => {} }
  const view = M.mount(M.TrajectoryView, props)
  try {
    let tree = await settled(view)
    assert.equal(calls.length, 1, 'the fresh read is in flight')
    assert.equal(toggleOf(tree).props['aria-expanded'], false, 'the cached 2-turn answer does not decide while loading')
    release(answerOf(sessionId, [turn(1)]))
    tree = await settled(view)
    assert.equal(toggleOf(tree).props['aria-expanded'], false, 'the fresh 1-turn page decides folded')
    view.render({ ...props, viewRequest: { view: 'trajectory', focus: { kind: 'tool-call', callId: 'later' } } })
    tree = await settled(view)
    assert.equal(calls.length, 2, 'a later read ran')
    assert.equal(toggleOf(tree).props['aria-expanded'], false, 'the fold was decided once; 3 later turns do not reopen it')
  } finally {
    view.unmount()
  }
})

/** Leaves a cached answer behind for `sessionId`, opening the timeline by a click when asked. */
async function seed(sessionId, turns, { click = false } = {}) {
  const view = mountView(fakeApi(answerOf(sessionId, turns)).api, sessionId)
  try {
    const tree = await settled(view)
    if (click) {
      toggleOf(tree).props.onClick()
      await settled(view)
    }
  } finally {
    view.unmount()
  }
}
const neverAnswers = () => fakeApiSequence([new Promise(() => {})]).api

test("a session's own choice draws at once on a remount, before and without a fresh read", async () => {
  const sessionId = 'timeline-fold-saved-remount'
  await seed(sessionId, [turn(1)], { click: true })
  for (const [what, api] of [['pending', neverAnswers()], ['failed', fakeApiSequence([new Error('busy')]).api]]) {
    const view = mountView(api, sessionId)
    try {
      assert.equal(toggleOf(view.tree).props['aria-expanded'], true, `${what} read: the first frame is already open`)
      assert.equal(toggleOf(await settled(view)).props['aria-expanded'], true, `${what} read: it stays open`)
    } finally {
      view.unmount()
    }
  }
})

test('the stored choice draws before a fresh read lands', async () => {
  const sessionId = 'timeline-fold-stored-early'
  await seed(sessionId, [turn(1)])
  await withStoredChoice('open', async () => {
    const view = mountView(neverAnswers(), sessionId)
    try {
      assert.equal(toggleOf(view.tree).props['aria-expanded'], true, 'the first frame is already open')
      assert.equal(toggleOf(await settled(view)).props['aria-expanded'], true, 'it stays open')
    } finally {
      view.unmount()
    }
  })
})

test("switching sessions takes the new session's choice at once, never the old one's", async () => {
  const opened = 'timeline-fold-switch-open'
  const untouched = 'timeline-fold-switch-plain'
  await seed(opened, [turn(1)], { click: true })
  await seed(untouched, [turn(1)])
  const api = neverAnswers()
  const props = { api, sessionId: untouched, t, sessions, hideComposer: () => () => {} }
  const view = M.mount(M.TrajectoryView, props)
  try {
    assert.equal(toggleOf(await settled(view)).props['aria-expanded'], false, 'no choice yet')
    view.render({ ...props, sessionId: opened })
    assert.equal(toggleOf(await settled(view)).props['aria-expanded'], true, 'its own choice, with the read still pending')
    view.render({ ...props, sessionId: untouched })
    assert.equal(toggleOf(await settled(view)).props['aria-expanded'], false, 'and not carried back')
  } finally {
    view.unmount()
  }
})

test('aria-controls names the block and aria-expanded follows data-open', async () => {
  const sessionId = 'timeline-fold-aria'
  const view = mountView(fakeApi(answerOf(sessionId, [turn(1), turn(2)])).api, sessionId)
  try {
    let tree = await settled(view)
    let toggle = toggleOf(tree)
    let block = blockOf(tree, toggle)
    assert.ok(block, 'the controlled block exists')
    assert.equal(block.props.id, toggle.props['aria-controls'], 'aria-controls is the block\'s id')
    assert.equal(toggle.props['aria-expanded'], true, '2 desktop turns open the timeline')
    assert.ok(block.props['data-open'], 'an open timeline carries data-open')

    toggle.props.onClick()
    tree = await settled(view)
    toggle = toggleOf(tree); block = blockOf(tree, toggle)
    assert.equal(toggle.props['aria-expanded'], false, 'the click folds the timeline')
    assert.equal(block.props['data-open'], undefined, 'a folded timeline has no data-open')

    toggle.props.onClick()
    tree = await settled(view)
    toggle = toggleOf(tree); block = blockOf(tree, toggle)
    assert.equal(toggle.props['aria-expanded'], true, 'the next click opens it again')
    assert.ok(block.props['data-open'], 'the reopened timeline carries data-open')

    assert.equal(M.elements(tree).filter((element) => /timelineSummary/.test(element.props?.className ?? '')).length, 0, 'no summary row element')
  } finally {
    view.unmount()
  }
})

// ------------------------------------------------------------------- the guards

/** Runs `fn` without the named globals, restoring whatever was there. */
async function withoutGlobals(names, fn) {
  const saved = names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)])
  for (const name of names) {
    try { delete globalThis[name] } catch { /* a non-configurable global stays; the guard must still hold */ }
  }
  try {
    return await fn()
  } finally {
    for (const [name, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor)
    }
  }
}

/** Runs `fn` with a `localStorage` that answers `value` for every key. */
async function withStoredChoice(value, fn) {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: { getItem: () => value, setItem() {} } })
  try {
    return await fn()
  } finally {
    if (saved) Object.defineProperty(globalThis, 'localStorage', saved)
    else delete globalThis.localStorage
  }
}

test('mounting without matchMedia or localStorage does not throw', async () => {
  await withoutGlobals(['matchMedia', 'localStorage'], async () => {
    assert.equal(typeof globalThis.matchMedia, 'undefined', 'the test really runs without matchMedia')
    assert.equal(typeof globalThis.localStorage, 'undefined', 'the test really runs without localStorage')
    const sessionId = 'timeline-fold-guarded'
    const view = mountView(fakeApi(answerOf(sessionId, [turn(1), turn(2)])).api, sessionId)
    try {
      const tree = await settled(view)
      assert.equal(toggleOf(tree).props['aria-expanded'], true, 'the guarded read settles on the turn count')
    } finally {
      view.unmount()
    }
  })
})

test('an unrecognised stored value is treated as no stored choice', async () => {
  await withStoredChoice('sideways', async () => {
    const openId = 'timeline-fold-junk-open'
    const open = mountView(fakeApi(answerOf(openId, [turn(1), turn(2)])).api, openId)
    try {
      assert.equal(toggleOf(await settled(open)).props['aria-expanded'], true, '2 turns start open when storage is junk')
    } finally {
      open.unmount()
    }
    const foldedId = 'timeline-fold-junk-folded'
    const folded = mountView(fakeApi(answerOf(foldedId, [turn(1)])).api, foldedId)
    try {
      assert.equal(toggleOf(await settled(folded)).props['aria-expanded'], false, '1 turn starts folded when storage is junk')
    } finally {
      folded.unmount()
    }
  })
})
