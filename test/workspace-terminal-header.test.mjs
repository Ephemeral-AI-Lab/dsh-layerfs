// A Workspace's commands on the Workspaces tab: a transcript of what ran,
// with no replay (no "Replay" badge, no replay clock), and what LayerFS says
// runs there now at the bottom. Mounted through mini-react, like
// test/trajectory-logs-link.
//   node --test test/workspace-terminal-header.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { miniReact } from './mini-react.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-workspace-terminal-header-'))
await build({
  absWorkingDir: root,
  stdin: {
    contents: [
      "export { mount, elements, text } from 'react'",
      "export { WorkspaceTerminal } from './src/client/views/WorkspaceTerminal.tsx'",
    ].join('\n'),
    resolveDir: root, loader: 'tsx',
  },
  outfile: join(out, 'workspace-terminal-header.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24', logLevel: 'error',
  jsx: 'automatic', loader: { '.module.css': 'local-css', '.css': 'css' }, plugins: [miniReact],
})
const M = await import(pathToFileURL(join(out, 'workspace-terminal-header.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))

const t = (key, vars = {}) => String(key).replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''))
const find = (tree, pred) => M.elements(tree).filter((e) => pred(e))
const badge = (tree) => find(tree, (e) => e.props?.children === 'wsReplay')
const exec = {
  id: 'e1', agent: 'agent-1', method: 'workspace.exec', outcome: 'ok', at: 0, ms: 120, start: 0, end: 1,
  argv: ['workspace', 'exec', 'ws-1', 'bash', '-c', 'ls'], ws: 'ws-1',
}

function mount(extra = {}) {
  return M.mount(M.WorkspaceTerminal, {
    api: {}, t, events: [], wsName: 'ws-1', agentName: (id) => `name:${id}`, laneOf: () => 'lane-0', ...extra,
  })
}

test('no replay: no Replay badge, and an empty Workspace says nothing ran', async () => {
  const view = mount()
  await view.settle()
  assert.equal(badge(view.tree).length, 0)
  assert.match(M.text(view.tree), /wsTerminalEmpty/)
})

test('the commands log names who ran each command', async () => {
  const view = mount({ events: [exec] })
  await view.settle()
  const log = find(view.tree, (e) => e.props?.role === 'log')
  assert.equal(log.length, 1)
  assert.equal(log[0].props['aria-label'], 'wsCommandsLabel')
  assert.match(M.text(view.tree), /name:agent-1/)
})

test('a command LayerFS says is running shows at the bottom, under the agent its caller names', async () => {
  const view = mount({ running: [{ execId: 'exec-9', started: 1000, tag: 'call_1:r1', caller: 'dsh_sess-1', program: 'cargo' }] })
  await view.settle()
  assert.doesNotMatch(M.text(view.tree), /wsTerminalEmpty/)
  const row = find(view.tree, (e) => e.props?.['data-running'] === 'exec-9')
  assert.equal(row.length, 1)
  assert.match(M.text(view.tree), /name:sess-1/)
  assert.match(M.text(view.tree), /cargo/)
  assert.match(M.text(view.tree), /wsRunningNow/)
})
