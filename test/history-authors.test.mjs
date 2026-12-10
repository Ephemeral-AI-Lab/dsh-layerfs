// Each Commit names who made it (LayerFS's `caller`: dsh_<session>, dsh-admin, claude_code_*):
// the host passes it through (test/routes.test.mjs "pass each Commit's caller through",
// test/routes-features.test.mjs for file history and blame), and the views show it: the
// History inspector, the graph's hover tips (a Commit's author, a Branch's authors), file
// History rows and Blame owners.
//   node --test test/history-authors.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { miniReact } from './mini-react.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-history-authors-'))
await build({
  absWorkingDir: root,
  stdin: {
    contents: [
      "export { branchAuthors } from './src/client/files/HistoryGraph.tsx'",
      "export { commitInfo, callerOf } from './src/host/routes/projects.ts'",
      "export { filesEn, filesZh } from './src/client/files/locale.ts'",
    ].join('\n'),
    resolveDir: root, loader: 'tsx',
  },
  outfile: join(out, 'authors.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24', logLevel: 'error',
  jsx: 'automatic', loader: { '.module.css': 'local-css', '.css': 'css' }, plugins: [miniReact],
  external: ['@deepseek-ai/*'],
})
const M = await import(pathToFileURL(join(out, 'authors.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))
const src = (rel) => readFileSync(join(root, rel), 'utf8')

test('commitInfo keeps the caller; none recorded (or not a name) is null', () => {
  const id = 'a'.repeat(66)
  assert.equal(M.commitInfo({ commit: id, caller: 'dsh_s1' }, 'feat').caller, 'dsh_s1')
  assert.equal(M.commitInfo({ commit: id }, 'feat').caller, null)
  assert.equal(M.commitInfo({ commit: id, caller: '' }, 'feat').caller, null)
  assert.equal(M.callerOf({ caller: 7 }), null)
})

test("a Branch's authors: newest first, each once, none recorded left out", () => {
  const rows = [{ commit: { caller: 'dsh-admin' } }, { commit: { caller: null } }, { commit: { caller: 'dsh_s1' } }, { commit: null }, { commit: { caller: 'dsh-admin' } }]
  assert.deepEqual(M.branchAuthors(rows), ['dsh-admin', 'dsh_s1'])
  assert.deepEqual(M.branchAuthors(undefined), [])
  assert.deepEqual(M.branchAuthors([{ commit: {} }]), [])
})

test('the views show the author: inspector row, graph tips, file History rows and Blame owners', () => {
  const history = src('src/client/files/ProjectHistory.tsx')
  assert.match(history, /const selectedCaller = detail\.data\?\.item\.caller \|\| selectedCommit\?\.caller \|\| null/)
  assert.match(history, /<dt>\{t\('files_author'\)\}<\/dt><dd data-author=\{selectedCaller\}/)
  const graph = src('src/client/files/HistoryGraph.tsx')
  assert.match(graph, /hover\.row\.commit\?\.caller \? <div data-author=/)
  assert.match(graph, /const tipAuthors = branchAuthors\(tipBranch\?\.rows\)/)
  assert.match(graph, /t\('files_authors', \{ authors: tipAuthors\.map\(author\)\.join\(', '\) \}\)/, 'authors in words (files/authors.tsx)')
  assert.match(src('src/client/files/FileHistory.tsx'), /\{v\.caller \? <span className=\{css\.author\} data-author=\{v\.caller\}/)
  assert.match(src('src/client/files/FileBlame.tsx'), /\{owner\.caller \? <span className=\{css\.author\} data-author=\{owner\.caller\}/)
  assert.match(src('src/client/files/Files.module.css'), /\.author \{\s*color: var\(--dsw-alias-label-secondary\);/)
})

test('the author words exist in both locales with their placeholders', () => {
  for (const words of [M.filesEn, M.filesZh]) {
    assert.ok(words.files_author)
    assert.match(words.files_authorBy, /\{author\}/)
    assert.match(words.files_authors, /\{authors\}/)
  }
})
