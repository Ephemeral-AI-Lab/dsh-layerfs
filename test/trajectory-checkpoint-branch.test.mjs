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

const words = { files_sessionBranch: 'Session {id}', files_sessionRestore: '{label} · restore {n}' }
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
