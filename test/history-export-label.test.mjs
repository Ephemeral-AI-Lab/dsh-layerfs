// History's inspector "Export latest …" button (src/client/exports/Export.tsx ExportInline):
// it names a session Branch by its short name, keeps the raw name in its tip, and its words
// sit in an ellipsis span so a long name never overflows the inspector.
//   node --test test/history-export-label.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { miniReact } from './mini-react.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = mkdtempSync(join(root, 'lib', '.test-history-export-label-'))
await build({
  absWorkingDir: root,
  stdin: {
    contents: `
      export { ExportInline } from './src/client/exports/Export.tsx'
      export { branchLabel } from './src/client/files/labels.ts'
      export { mount, elements, text } from 'react'
    `,
    resolveDir: root,
    loader: 'tsx',
  },
  bundle: true, format: 'esm', platform: 'node', target: 'node24', jsx: 'automatic',
  loader: { '.module.css': 'local-css', '.css': 'css' },
  outfile: join(out, 'export.mjs'), plugins: [miniReact], logLevel: 'warning',
})
const M = await import(pathToFileURL(join(out, 'export.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))

const words = { export_inspectorHead: 'Export latest {branch}', export_inspectorCommit: 'Export this version', files_sessionBranch: 'Session {id}' }
const t = (key, vars = {}) => (words[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''))
const api = { call: async () => ({}), op: async () => ({}), onEvent: () => () => {} }

test('Export latest names a session Branch by its short name; the raw name is the tip', () => {
  const branch = 'dsh.ee46ee0644a643ea8d58e2b203560a61'
  const view = M.mount(M.ExportInline, { api, t, project: 's/p', branch, label: M.branchLabel(branch, t), commit: 'a'.repeat(66), head: true })
  const button = M.elements(view.tree).find((e) => e.props?.['data-export-open'] !== undefined)
  assert.equal(M.text(button).trim(), 'Export latest Session ee46ee0')
  assert.equal(button.props.title, `Export latest ${branch}`)
  const span = M.elements(button).find((e) => e.type === 'span' && typeof e.props.className === 'string')
  assert.ok(span, 'the words sit in their own span (the ellipsis)')
  const css = readFileSync(join(root, 'src/client/exports/Export.module.css'), 'utf8')
  assert.match(css, /\.inspectorButtonText \{[^}]*text-overflow: ellipsis/)
  assert.match(css, /\.inspectorButton \{[^}]*max-width: 100%/)
  view.unmount()
})

test('without a label the Branch name is shown as is; a version that is not the head says so', () => {
  const head = M.mount(M.ExportInline, { api, t, project: 's/p', branch: 'feature', commit: 'a'.repeat(66), head: true })
  assert.equal(M.text(M.elements(head.tree).find((e) => e.props?.['data-export-open'] !== undefined)).trim(), 'Export latest feature')
  const old = M.mount(M.ExportInline, { api, t, project: 's/p', branch: 'feature', commit: 'a'.repeat(66), head: false })
  const button = M.elements(old.tree).find((e) => e.props?.['data-export-open'] !== undefined)
  assert.equal(M.text(button).trim(), 'Export this version')
  assert.equal(button.props.title, undefined)
})
