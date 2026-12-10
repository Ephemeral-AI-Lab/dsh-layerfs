// Who made a Commit, in words (src/client/files/authors.tsx): dsh's own
// authors read as the session's title or DeepSeek Harness, others as they came.
//   node --test test/author-words.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { miniReact } from './mini-react.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-author-words-'))
await build({
  absWorkingDir: root,
  stdin: { contents: "export { authorWords } from './src/client/files/authors.tsx'; export { filesEn } from './src/client/files/locale.ts'", resolveDir: root, loader: 'tsx' },
  outfile: join(out, 'authors.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24', logLevel: 'error',
  jsx: 'automatic', loader: { '.module.css': 'local-css', '.css': 'css' }, plugins: [miniReact],
})
const M = await import(pathToFileURL(join(out, 'authors.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))

const t = (key, vars = {}) => String(M.filesEn[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''))

test('dsh-admin is DeepSeek Harness; a session reads as its title, else a short id; others as they came', () => {
  const name = (id) => (id === 'session-5ee87071-ef0a' ? 'Fix discount' : undefined)
  assert.equal(M.authorWords('dsh-admin', t), 'DeepSeek Harness')
  assert.equal(M.authorWords('dsh_session-5ee87071-ef0a', t, name), 'Fix discount')
  assert.equal(M.authorWords('dsh_session-1234abcd-9999', t, name), 'Session 1234abcd')
  assert.equal(M.authorWords('dsh_session-root_agent_subagent-1', t, name), 'Session subagent')
  assert.equal(M.authorWords('dsh_root_x', t, name), 'Session root_x')
  assert.equal(M.authorWords('agent-a', t, name), 'agent-a')
})
