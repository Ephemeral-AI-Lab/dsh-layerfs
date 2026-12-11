// The conversation views follow `session.projects` (docs/specs/sessions-bind-by-use.md
// §3): they show while a session on screen has a bound project, and hide at 0
// bound (a mentioned-only project does not count). A failed read is not an
// answer: it must not drop the views. The one store keeps the last answer,
// retries on the next `layerfs-session` event that says `projects: true` (or a
// reconnect), and only a real answer with nothing bound drops the tabs.
//   node --test test/views-place-read.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { miniReact } from './mini-react.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-views-place-read-'))
await build({
  absWorkingDir: root,
  stdin: {
    contents: [
      "export { registerViews } from './src/client/views/index.tsx'",
    ].join('\n'),
    resolveDir: root, loader: 'tsx',
  },
  outfile: join(out, 'place-read.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24', logLevel: 'error',
  jsx: 'automatic', loader: { '.module.css': 'local-css', '.css': 'css' }, plugins: [miniReact],
})
const M = await import(pathToFileURL(join(out, 'place-read.mjs')).href)

/** The Machines share registerViews hands the Workspaces tab (its pane and Mount form read it). */
const MACHINES = { face: { hooks: {} }, t: (key) => key }
test.after(() => rmSync(out, { recursive: true, force: true }))

/** The store's coalescing window (500 ms) plus the views' 150 ms settle. */
const SETTLE_MS = 800
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** One `session.projects` row. */
const row = (project, extra = {}) => ({ project, branches: [`dsh/${project.split('/')[1]}`], first: `dsh/${project.split('/')[1]}`, at: '2026-12-11T00:00:00Z', mentioned: false, writes: 1, ...extra })

/** A ctx whose slot registrations and disposers are recorded, and a mutable `session.projects` answer. */
function harness() {
  const registrations = []
  const listeners = new Map()
  const calls = []
  let answer = async (_name, args) => ({ sessionId: args.sessionId, projects: [row('st/proj')] })
  const api = {
    op: (name, args) => { calls.push({ name, id: args?.sessionId }); return answer(name, args) },
    onEvent: (name, fn) => {
      const set = listeners.get(name) ?? new Set()
      set.add(fn)
      listeners.set(name, set)
      return () => { set.delete(fn) }
    },
  }
  const ctx = {
    effect: (fn) => fn() ?? (() => {}),
    get: () => undefined,
    logger: { warn: () => {} },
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
    api, ctx, registrations, calls,
    answer: (fn) => { answer = fn },
    emit: (name, data) => { for (const fn of listeners.get(name) ?? []) fn({ data }) },
  }
}

const viewRegs = (registrations) => registrations.filter((r) => r.options.name === 'conversation.view')

test('a failed read keeps the tabs; a projects event retries and nothing bound drops them', async () => {
  const h = harness()
  M.registerViews(h.ctx, h.api, MACHINES)
  const header = h.registrations.find((r) => r.options.name === 'conversation.session.header.actions')
  header.options.inject('session-1').report('session-1')
  await wait(SETTLE_MS)
  assert.equal(viewRegs(h.registrations).length, 5, 'a session with a bound project shows the five views')
  assert.equal(h.calls.length, 1, 'the presence header asked the one store once')
  assert.equal(h.calls[0].name, 'session.projects')
  assert.equal(h.calls[0].id, 'session-1')

  // An event about something else (not `projects: true`) reads nothing.
  h.emit('layerfs-session', { sessionId: 'session-1' })
  await wait(SETTLE_MS)
  assert.equal(h.calls.length, 1, 'only a projects change re-reads')

  // A host blip: the read rejects. It is not an answer, so no view is disposed.
  h.answer(() => Promise.reject(new Error('host unavailable')))
  h.emit('layerfs-session', { sessionId: 'session-1', projects: true })
  await wait(SETTLE_MS)
  assert.equal(h.calls.length, 2, 'the event made the store read again')
  assert.equal(viewRegs(h.registrations).length, 5)
  assert.deepEqual(viewRegs(h.registrations).map((r) => r.disposed), [0, 0, 0, 0, 0], 'a failed read is not an answer')

  // The next event reads again; now the project is only mentioned: 0 bound.
  h.answer(async (_name, args) => ({ sessionId: args.sessionId, projects: [row('st/proj', { branches: [], first: null, mentioned: true, writes: 0 })] }))
  h.emit('layerfs-session', { sessionId: 'session-1', projects: true })
  await wait(SETTLE_MS)
  assert.equal(h.calls.length, 3, 'the next event retried')
  assert.deepEqual(viewRegs(h.registrations).map((r) => r.disposed), [1, 1, 1, 1, 1], 'nothing bound: the tabs go')
})

test('a session with no project at all shows no LayerFS views', async () => {
  const h = harness()
  h.answer(async (_name, args) => ({ sessionId: args.sessionId, projects: [] }))
  M.registerViews(h.ctx, h.api, MACHINES)
  const header = h.registrations.find((r) => r.options.name === 'conversation.session.header.actions')
  header.options.inject('session-1').report('session-1')
  await wait(SETTLE_MS)
  assert.equal(h.calls.length, 1)
  assert.equal(viewRegs(h.registrations).length, 0, 'tabs hidden at 0 bound projects')
})
