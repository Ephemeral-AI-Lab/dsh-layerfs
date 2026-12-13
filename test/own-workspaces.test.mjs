// A Workspace mounted from a conversation's Workspaces tab is its agent's
// (owner 2026-12-12): the mount route runs it for the conversation
// (`session` in the body → host.forSession, caller dsh_<root>), and the agent's
// system-prompt context names the Workspaces LayerFS records with its caller
// (src/host/sessions/own-workspaces.ts). A machine's or project's page sends no
// session: the app mounts it and no agent is told.
//   node --test test/own-workspaces.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { loadRoutes, testHost } from './routes-helper.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-own-workspaces-'))
await build({ absWorkingDir: root, entryPoints: ['src/host/sessions/own-workspaces.ts'], outfile: join(out, 'ow.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24', logLevel: 'error' })
const O = await import(pathToFileURL(join(out, 'ow.mjs')).href)
const R = await loadRoutes()
test.after(() => rmSync(out, { recursive: true, force: true }))

const discovery = async () => ({ identity: { version: '2.0.0-test', commit: 'a'.repeat(40), dirty: false, features: [] }, calls: [], commands: [], switches: [] })

function mountHost(forSession) {
  const mounted = []
  const lfs = new Proxy({ spec: { cli: '/fake/layerfs', home: '/fake/home' } }, {
    get(target, family) {
      if (family in target) return target[family]
      return new Proxy({}, { get: (_t, call) => async (...args) => {
        if (`${family}.${call}` === 'workspace.mount') { mounted.push(args); return { workspace: 'sb:w', branch: args[1] } }
        if (`${family}.${call}` === 'sandbox.get') return { sandbox: 'sb', state: 'ready' }
        return null
      } })
    },
  })
  const dir = mkdtempSync(join(tmpdir(), 'dsh-own-ws-'))
  const t = testHost({ lfs, root: dir, home: join(dir, 'home'), discovery })
  if (forSession) t.host.forSession = forSession
  const groups = R.createGroups(t.host, async () => ({ ok: true }))
  return { mounted, http: (method, path, body) => R.handle(groups, { method, path, body }), done: () => rmSync(dir, { recursive: true, force: true }) }
}

test('a mount naming a session runs for that conversation; one without runs as the app', async () => {
  const asked = []
  const h = mountHost(async (session, project, kind, run) => { asked.push([session, project, kind]); return run() })
  try {
    const mine = await h.http('POST', '/api/sandboxes/sb/workspaces', { project: 's/p', branch: 'side', name: 'w', session: 'session-abc' })
    assert.equal(mine.status, 200, JSON.stringify(mine.body))
    assert.deepEqual(asked, [['session-abc', 's/p', 'mount']])
    const app = await h.http('POST', '/api/sandboxes/sb/workspaces', { project: 's/p', branch: 'side', name: 'w2' })
    assert.equal(app.status, 200, JSON.stringify(app.body))
    assert.equal(asked.length, 1, 'no session: not run for a conversation')
    assert.equal(h.mounted.length, 2)
    const bad = await h.http('POST', '/api/sandboxes/sb/workspaces', { project: 's/p', branch: 'side', session: 7 })
    assert.equal(bad.status, 400)
  } finally { h.done() }
})

test('a host that mounts for no conversation refuses a session, and mounts nothing', async () => {
  const h = mountHost(null)
  try {
    const r = await h.http('POST', '/api/sandboxes/sb/workspaces', { project: 's/p', branch: 'side', session: 'session-abc' })
    assert.equal(r.status, 501)
    assert.equal(h.mounted.length, 0)
  } finally { h.done() }
})

test('the agent is told its own Workspaces (exactly its caller, newest first); none, no note', () => {
  const rows = O.ownRows([
    { workspace: 'sb:old', project: 's/p', branch: 'a', caller: 'dsh_session-abc', mounted_at: '2026-12-12T10:00:00Z' },
    { workspace: 'sb:new', project: 's/p', branch: 'b', caller: 'dsh_session-abc', mounted_at: '2026-12-12T11:00:00Z' },
    { workspace: 'sb:sub', project: 's/p', branch: 'c', caller: 'dsh_session-abc_agent_session-x', mounted_at: '2026-12-12T12:00:00Z' },
    { workspace: 'sb:app', project: 's/p', branch: 'd', caller: 'dsh-admin' },
  ], 'dsh_session-abc')
  assert.deepEqual(rows.map((r) => r.ws), ['sb:new', 'sb:old'])
  const note = O.ownWorkspacesNote(rows)
  assert.match(note, /^## Your LayerFS Workspaces\n/)
  assert.match(note, /workspace exec <workspace>/)
  assert.match(note, /- `sb:new`: project `s\/p`, Branch `b`\n- `sb:old`/)
  assert.equal(O.ownWorkspacesNote([]), '')
  const many = Array.from({ length: O.NOTE_MAX + 3 }, (_, i) => ({ ws: `sb:w${i}`, project: null, branch: null }))
  assert.match(O.ownWorkspacesNote(many), /- and 3 more/)
})

test('rows are read again when old or after a mount was logged, and a slow read does not hold the step', async () => {
  let now = 1_000_000, reads = 0, items = [{ workspace: 'sb:w', caller: 'dsh_r' }]
  const own = new O.OwnWorkspaces(async () => { reads++; return items }, () => now)
  await own.warm('r', 'dsh_r')
  assert.deepEqual(own.rows('r').map((r) => r.ws), ['sb:w'])
  await own.warm('r', 'dsh_r')
  assert.equal(reads, 1, 'fresh: kept')
  now += 1; own.stale(); now += 1
  items = []
  await own.warm('r', 'dsh_r')
  assert.equal(reads, 2, 'a mount or unmount was logged: read again')
  assert.deepEqual(own.rows('r'), [])
  now += O.FRESH_MS + 1
  await own.warm('r', 'dsh_r')
  assert.equal(reads, 3, 'old: read again')
  const slow = new O.OwnWorkspaces(() => new Promise(() => {}), () => now)
  const t0 = Date.now()
  await slow.warm('r', 'dsh_r', 30)
  assert.ok(Date.now() - t0 < 1000, 'waited at most the cap')
  assert.deepEqual(slow.rows('r'), [])
})

test('wiring: a root agent\'s context, warmed before its step; the service runs a session\'s host mount as its root', () => {
  const index = readFileSync(join(root, 'src/host/sessions/index.ts'), 'utf8')
  assert.match(index, /name: 'layerfs:workspaces',/)
  assert.match(index, /sessions\.rootOf\(String\(id\)\) !== String\(id\)\) return ''/)
  assert.match(index, /if \(hasCall\(change, \['workspace\.mount', 'workspace\.unmount'\]\)\) ownWorkspaces\.stale\(\)/)
  assert.match(index, /await ownWorkspaces\.warm\(id, callerFor\(id, id\)\)\n\s*return next\(\)/)
  const service = readFileSync(join(root, 'src/host/sessions/service.ts'), 'utf8')
  assert.match(service, /async forSession<T>\(sessionId: string, project: string, kind: string, run: \(\) => Promise<T>\): Promise<T> \{/)
  assert.match(service, /return this\.hostOperation\(root, project, kind, undefined, run\)/)
})
