// A blank placed in a project never leaks into a later New Session (the flaky
// "a Scratch-workspace session binds to nothing" e2e step, 2026-12-11): the New
// Session row's New project / Import place the row's own blank instead of
// opening a second one beside it (which left the first placed in its earlier
// project, for DSH to reuse at the next New Session in the Scratch workspace).
//   node --test test/placed-draft.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const { outputFiles } = await build({ entryPoints: [fileURLToPath(new URL('../src/client/api.ts', import.meta.url))], bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'warning' })
const { createApi } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`)

/** The client API over a fake Remote answering `answer(op, args)` (undefined: ok). */
function clientOver(t, answer) {
  const events = { [Symbol.asyncIterator]: () => ({ next: () => new Promise(() => {}) }), dispose() {} }
  const ops = []
  const remote = { events: () => events, async call(request) { ops.push(request); return (await answer(request.op, request.args)) ?? { ok: true, value: {} } } }
  const made = [], opened = []
  const api = createApi(() => remote, {
    createSession: async (workspaceId) => { made.push(workspaceId); return `session-${made.length}` },
    openSession: (id) => opened.push(id),
    openPanel() {}, openWorkspace: async () => {},
  }, () => undefined)
  t.after(() => api.dispose())
  return { api, ops, made, opened }
}

test('New project from the New Session row places that row\'s blank: no second blank is made', async (t) => {
  const { api, ops, made, opened } = clientOver(t, async (op) => op === 'sessions.prepareScratch' ? { ok: true, value: { workspaceId: 'scratch' } } : undefined)
  const out = await api.openProjectSession('st/blank', undefined, undefined, 'docker', 'session-row')
  assert.equal(out.sessionId, 'session-row')
  assert.deepEqual(ops.map((r) => r.op), ['sessions.checkPlacement', 'sessions.choose'])
  assert.deepEqual({ ...ops[1].args, projectId: undefined }, { sessionId: 'session-row', project: 'st/blank', projectId: undefined, machine: 'docker' })
  assert.deepEqual(made, [], 'nothing new beside the row\'s blank')
  assert.deepEqual(opened, ['session-row'])
})

test('a row blank that has started meanwhile is left alone: the project opens in a new session', async (t) => {
  const { api, ops, made, opened } = clientOver(t, async (op, args) => {
    if (op === 'sessions.prepareScratch') return { ok: true, value: { workspaceId: 'scratch' } }
    if (op === 'sessions.choose' && args.sessionId === 'session-row') return { ok: false, error: { code: 'SessionStarted', message: 'Start a new session to change its project' } }
    return undefined
  })
  const out = await api.openProjectSession('st/blank', undefined, undefined, undefined, 'session-row')
  assert.equal(out.sessionId, 'session-1')
  assert.deepEqual(ops.map((r) => r.op), ['sessions.checkPlacement', 'sessions.choose', 'sessions.prepareScratch', 'sessions.choose'])
  assert.deepEqual(made, ['scratch'])
  assert.deepEqual(opened, ['session-1'])
})
