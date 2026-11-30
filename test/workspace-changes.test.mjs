// A Workspace's Changes panel: the line diff (src/client/machines/line-diff.ts),
// the change route's sides (src/host/routes/workspace-changes.ts) and the
// panel's wiring (TerminalPane.tsx, WorkspaceChanges.tsx).
//   node --test test/workspace-changes.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = mkdtempSync(join(root, 'lib', '.test-ws-changes-'))
await build({ absWorkingDir: root, stdin: { contents: "export * from './src/client/machines/line-diff.ts'; export * from './src/host/routes/workspace-changes.ts'", resolveDir: root, loader: 'ts' }, outfile: join(out, 'wc.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24', logLevel: 'warning' })
const W = await import(pathToFileURL(join(out, 'wc.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))
const src = (p) => readFileSync(join(root, p), 'utf8')
const ops = (rows) => rows.map((r) => (r.op === 'skip' ? `~${r.count}` : `${r.op}${r.text}`))

test('line diff: kept, removed then added lines, numbered on each side', () => {
  const rows = W.diffLines('a\nb\nc\n', 'a\nB\nx\nc\n')
  assert.deepEqual(ops(rows), [' a', '-b', '+B', '+x', ' c'])
  assert.deepEqual(rows.map((r) => [r.left ?? null, r.right ?? null]), [[1, 1], [2, null], [null, 2], [null, 3], [3, 4]])
})

test('line diff: an added file is all added, a removed one all removed, equal texts have no change', () => {
  assert.deepEqual(ops(W.diffLines(null, 'x\ny\n')), ['+x', '+y'])
  assert.deepEqual(ops(W.diffLines('x\n', '')), ['-x'])
  const same = W.foldedDiff('a\nb\n', 'a\nb\n')
  assert.equal(same.added + same.removed, 0)
})

test('line diff: long kept runs fold to a skip row around three lines of context', () => {
  const before = Array.from({ length: 40 }, (_, i) => `l${i}`).join('\n') + '\n'
  const after = before.replace('l20\n', 'L20\n')
  const { rows, added, removed } = W.foldedDiff(before, after)
  assert.deepEqual([added, removed], [1, 1])
  assert.deepEqual(ops(rows), ['~17', ' l17', ' l18', ' l19', '-l20', '+L20', ' l21', ' l22', ' l23', '~16'])
})

test('current side: size line then bytes; -1 is not a file; a NUL is not text; long text is cut to whole lines', () => {
  assert.deepEqual(W.liveSide('6\nhello\n'), { text: 'hello\n', size: 6, binary: false, truncated: false })
  assert.equal(W.liveSide('-1\n'), null)
  assert.deepEqual(W.liveSide('4\na\u0000bc'), { text: null, size: 4, binary: true, truncated: false })
  const many = Array.from({ length: 1500 }, (_, i) => `${i}`).join('\n') + '\n'
  const cut = W.liveSide(`${many.length}\n${many}`)
  assert.equal(cut.truncated, true)
  assert.equal(cut.text.split('\n').length - 1, W.CHANGE_LINES)
  const big = W.liveSide(`${W.CHANGE_BYTES + 10}\nfirst\nsecond line cut mid-wa`)
  assert.deepEqual([big.text, big.truncated], ['first\n', true])
})

test('change route: paths stay inside the Workspace; the sides follow the change; the path goes in the env, never the command', async () => {
  for (const bad of [null, 'rel/x', '/a/../../etc/passwd', '/a\0b']) assert.throws(() => W.changePath(bad), (e) => e.code === 'InvalidInput')
  const calls = []
  const read = {
    file: async (project, branch, path, at) => { calls.push(['file', project, branch, path, at]); return { size: 4, text: 'old\n', next_line: null } },
    exec: async (ws, command, o) => { calls.push(['exec', ws, command, o.env]); return { exit_code: 0, stdout: '4\nnew\n' } },
  }
  const q = (o) => o
  const mod = await W.workspaceChange(read, 'host:agent', q({ path: '/src/a.ts', change: 'modified', project: 's/p', branch: 'b', at: 'c1' }))
  assert.deepEqual([mod.before.text, mod.after.text], ['old\n', 'new\n'])
  assert.deepEqual(calls[0], ['file', 's/p', 'b', '/src/a.ts', 'c1'])
  assert.equal(calls[1][2], W.LIVE_COMMAND)
  assert.ok(!calls[1][2].includes('/src/a.ts'))
  assert.deepEqual(calls[1][3], { LFS_PATH: '/src/a.ts' })
  calls.length = 0
  const added = await W.workspaceChange(read, 'host:agent', q({ path: '/n.ts', change: 'added', project: 's/p', branch: 'b' }))
  assert.equal(added.before, null)
  assert.deepEqual(calls.map((c) => c[0]), ['exec'])
  calls.length = 0
  const removed = await W.workspaceChange(read, 'host:agent', q({ path: '/n.ts', change: 'removed', project: 's/p', branch: 'b' }))
  assert.equal(removed.after, null)
  assert.deepEqual(calls.map((c) => c[0]), ['file'])
  await assert.rejects(() => W.workspaceChange(read, 'host:agent', q({ path: '/x', change: 'renamed' })), (e) => e.code === 'InvalidInput')
})

test('wiring: Changes is a tab of the IDE view, counted from the overlay; the change route is a POST (it runs a read in the Workspace)', () => {
  const pane = src('src/client/machines/TerminalPane.tsx')
  assert.match(pane, /data-ws-tab=\{key\}/)
  assert.match(pane, /key === 'changes' \? \(ws\.pendingMerge \? '!' : /, 'the Changes tab counts the overlay')
  assert.match(pane, /view === 'changes' && <WorkspaceChanges ws=\{ws\} tick=\{changesTick\} \/>/)
  const panel = src('src/client/machines/WorkspaceChanges.tsx')
  assert.match(panel, /\/api\/workspaces\/\$\{enc\(ws\)\}\/changes\?limit=/)
  assert.match(panel, /\/api\/workspaces\/\$\{enc\(ws\)\}\/status/, 'the fallback on a LayerFS without workspace changes')
  assert.match(panel, /refresh: \[tick\]/)
  assert.match(src('src/host/routes/router.ts'), /sub === 'change' && method === 'POST'/)
})

/** A route host whose pinned CLI does (or does not) have `workspace changes`. */
const hostWith = (paged) => ({ discover: async () => ({ calls: paged ? [{ family: 'workspace', call: 'changes', options: [{ name: 'limit' }, { name: 'cursor' }] }] : [], identity: { features: [] } }) })

test('changes route: one page through workspace.changes, its items, next_cursor and partial; the limit is clamped', async () => {
  const sent = []
  const lfs = { workspace: { changes: async (ws, options) => { sent.push([ws, options]); return { items: [{ path: '/a', change: 'added', type: 'dir' }, { path: '/a/x', change: 'added', type: 'file' }, { path: 7 }], next_cursor: 'C2', partial: false } } } }
  const page = await W.workspaceChanges(hostWith(true), lfs, 'host:w', new URLSearchParams('cursor=C1&limit=50'))
  assert.deepEqual(page, { items: [{ path: '/a', change: 'added', type: 'dir' }, { path: '/a/x', change: 'added' }], next_cursor: 'C2', partial: false })
  assert.deepEqual(sent[0], ['host:w', { detail: true, limit: 50, cursor: 'C1' }])
  await W.workspaceChanges(hostWith(true), lfs, 'host:w', new URLSearchParams('limit=99999'))
  assert.deepEqual(sent[1], ['host:w', { detail: true, limit: W.CHANGES_PAGE }])
})

test('changes route: 501 Unsupported on a LayerFS without workspace.changes, and nothing is sent', async () => {
  const lfs = { workspace: { changes: async () => assert.fail('sent') } }
  await assert.rejects(W.workspaceChanges(hostWith(false), lfs, 'host:w', new URLSearchParams()), (e) => e.status === 501 && e.code === 'Unsupported')
  assert.match(src('src/host/routes/router.ts'), /sub === 'changes' && method === 'GET'\) return workspaceChanges\(/)
  const panel = src('src/client/machines/WorkspaceChanges.tsx')
  assert.match(panel, /errorCode\(e\) !== 'Unsupported'/, 'the panel falls back to workspace status')
  assert.match(panel, /data-ws-changes-more/, 'Load more while LayerFS has more')
  assert.match(panel, /!seen\.has\(c\.path\)/, 'a path listed on two pages shows once')
})
