// The trajectory inspector's checkpoint shows its Branch by the short name
// History uses ("Session ee46ee0"), on one line, with the full name as the tip
// (it wrapped mid-id: "dsh.ee46…560a6" / "1").
//   node --test test/trajectory-checkpoint-branch.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { miniReact } from './mini-react.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-trajectory-checkpoint-branch-'))
await build({
  absWorkingDir: root,
  stdin: {
    contents: [
      "export { mount, elements, text } from 'react'",
      "export { CheckpointBody } from './src/client/views/TrajectoryInspector.tsx'",
    ].join('\n'),
    resolveDir: root, loader: 'tsx',
  },
  outfile: join(out, 'checkpoint.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24', logLevel: 'error',
  jsx: 'automatic', loader: { '.module.css': 'local-css', '.css': 'css' }, plugins: [miniReact],
})
const M = await import(pathToFileURL(join(out, 'checkpoint.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))

const words = { trajSessionBranch: 'Session {id}', trajSessionRestore: '{label} · restore {n}' }
const t = (key, vars = {}) => String(words[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''))

test('a checkpoint names its session Branch short, the full name as the tip, in Branch and in Version', () => {
  const branch = 'dsh.ee46ee0644a643ea8d58e2b203560a61'
  const checkpoint = { kind: 'turn', at: 1, message: 'dsh turn 2', changed: 1, branch, commit: '12ab332f4e9744' + '0'.repeat(50) }
  const view = M.mount(M.CheckpointBody, { checkpoint, tab: 'summary', t, sessionId: 's1', onOpen() {}, onOpenLogs() {} })
  // the field holds BranchName; the version line is one more component level down
  const field = M.elements(view.tree).filter((e) => e.props?.branch === branch && typeof e.type === 'function')
  const lines = M.elements(view.tree).filter((e) => e.type?.name === 'VersionLine').flatMap((e) => M.elements(e.type(e.props)))
    .filter((e) => e.props?.branch === branch && typeof e.type === 'function')
  const names = [...field, ...lines].map((e) => e.type(e.props))
  assert.equal(names.length, 2, 'the Branch field and the version line')
  for (const name of names) {
    assert.equal(name.props.title, branch)
    assert.equal(name.props.children, 'Session ee46ee0')
  }
  const css = readFileSync(join(root, 'src/client/views/trajectory.module.css'), 'utf8')
  assert.match(css, /\.branchName \{[^}]*white-space: nowrap/, 'never broken inside the name')
})

test('a checkpoint that wrote two projects shows one version per entry, each opening History in its own project', () => {
  const head = (c) => c.repeat(66)
  const entries = [
    { project: 'demo-starter/bookshelf', branch: 'guide-notes', head: head('a') },
    { project: 'guide-notes/handbook', branch: 'guide-notes', head: head('b') },
  ]
  const checkpoint = { kind: 'turn', at: 1, message: 'dsh turn 7', changed: 2, branch: 'guide-notes', commit: head('a'), entries }
  const opened = []
  const view = M.mount(M.CheckpointBody, { checkpoint, tab: 'summary', t, sessionId: 's1', onOpen: (v, project) => opened.push([v.id, project]), onOpenLogs() {} })
  const lines = M.elements(view.tree).filter((e) => e.type?.name === 'VersionLine')
  assert.deepEqual(lines.map((e) => [e.props.project, e.props.version.id, e.props.version.branch]), entries.map((e) => [e.project, e.head, e.branch]))
  for (const line of lines) line.props.onOpen(line.props.version)
  assert.deepEqual(opened, entries.map((e) => [e.head, e.project]))
  // the entries name their Branches: no separate Branch field naming only the first
  assert.equal(M.elements(view.tree).filter((e) => typeof e.type === 'function' && e.type.name === 'BranchName').length, 0)
})

test('each entry of a several-Branch checkpoint has its own effect, Branch and key', () => {
  const head = (c) => c.repeat(66)
  // a manual checkpoint on two projects where only the first changed; then a fork in one turn: same project and head
  const entries = [
    { project: 'st/a', branch: 'task', head: head('a'), changed: 3 },
    { project: 'st/b', branch: 'task', head: head('b'), changed: 0 },
    { project: 'st/a', branch: 'task-2', head: head('a'), changed: 0 },
    { project: 'st/c', branch: '', head: head('c') },
  ]
  const checkpoint = { kind: 'turn', at: 1, message: 'dsh turn 8', changed: 3, branch: 'task', commit: head('a'), entries }
  const view = M.mount(M.CheckpointBody, { checkpoint, tab: 'summary', t, sessionId: 's1', onOpen() {}, onOpenLogs() {} })
  const lines = M.elements(view.tree).filter((e) => e.type?.name === 'VersionLine')
  assert.deepEqual(lines.map((e) => e.props.version.effect), ['created', 'unchanged', 'unchanged', 'created'], 'an entry with no count keeps the checkpoint\'s effect')
  assert.deepEqual(lines.map((e) => e.props.version.branch), ['task', 'task', 'task-2', undefined], 'no Branch borrowed from the first entry')
  assert.equal(new Set(lines.map((e) => e.key)).size, lines.length, 'keys are unique')
})
