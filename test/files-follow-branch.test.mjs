// Files follows the session Branch: after a restore moves the session to a new
// Branch (`dsh.<id>.rN`), the Files tab opens there, even while its kept Branch
// list predates it, instead of falling back to main (rev-host review 2026-12-11).
//   node --test test/files-follow-branch.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-files-follow-'))

// React, the DSH primitives and clsx are stubbed: the test reads the modules' pure exports, it renders nothing.
// Each importer gets a stub exporting exactly the names it imports from that package.
const stub = {
  name: 'stub-ui',
  setup(b) {
    b.onResolve({ filter: /^(react|react-dom|clsx|@deepseek-ai\/.*)(\/.*)?$/ }, (a) => ({ path: `${a.path}|${a.importer}`, namespace: 'stub' }))
    b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => {
      const [spec, importer] = a.path.split('|')
      const text = readFileSync(importer, 'utf8')
      // the automatic JSX runtime's own names, imported by esbuild rather than the source
      const names = new Set(spec.endsWith('jsx-runtime') ? ['jsx', 'jsxs', 'Fragment'] : [])
      const quoted = spec.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
      for (const m of text.matchAll(new RegExp(`import\\s+(type\\s+)?([^'";]*?)\\s+from\\s+['"]${quoted}['"]`, 'g'))) {
        if (m[1]) continue
        const braces = /\{([^}]*)\}/.exec(m[2])
        for (const part of braces ? braces[1].split(',') : []) {
          const w = part.trim()
          if (!w || w.startsWith('type ')) continue
          names.add(w.split(/\s+as\s+/)[0].trim())
        }
      }
      const lines = ['const f = function Stub() { return null }', 'export default f', ...[...names].map((n) => `export const ${n} = f`)]
      return { contents: lines.join('\n'), loader: 'js' }
    })
  },
}
await build({
  absWorkingDir: root,
  stdin: { contents: "export { branchesShown } from './src/client/files/ProjectFiles.tsx'", resolveDir: root, loader: 'tsx' },
  outfile: join(out, 'files.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24', logLevel: 'error',
  jsx: 'automatic', loader: { '.module.css': 'local-css', '.css': 'css' }, plugins: [stub],
})
const M = await import(pathToFileURL(join(out, 'files.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))

const branch = (name) => ({ name, head: 'c'.repeat(66), parent: null, forkedFrom: null, state: 'open', commits: 1 })

test('Files opens on the session Branch a restore just made, before the Branch list has it', () => {
  const kept = [branch('main'), branch('dsh.abc')]
  assert.deepEqual(M.branchesShown(kept, 'dsh.abc.r1').map((b) => [b.name, b.head]), [['main', 'c'.repeat(66)], ['dsh.abc', 'c'.repeat(66)], ['dsh.abc.r1', null]])
  assert.deepEqual(M.branchesShown(kept, 'dsh.abc').map((b) => b.name), ['main', 'dsh.abc'], 'a listed Branch is not added twice')
  assert.deepEqual(M.branchesShown(null, 'dsh.abc').map((b) => b.name), ['dsh.abc'], 'before the list: the Branch alone, read at its tip')
  assert.deepEqual(M.branchesShown(null, undefined), [])
  assert.deepEqual(M.branchesShown([], 'dsh.abc'), [], 'a project with no Branches says so')
})

test('the Files and History tabs remount on the session\'s newest Branch of the active project (a restore moves it)', () => {
  const views = readFileSync(join(root, 'src/client/views/FileViews.tsx'), 'utf8')
  assert.match(views, /<ProjectFiles key=\{`\$\{active\.project\}:\$\{n\}:\$\{branch\}`\}/)
  assert.match(views, /<ProjectHistory key=\{`\$\{active\.project\}:\$\{n\}:\$\{openingBranch\(active\)\}`\}/)
})
