// Settings ▸ Change version: the runtime picker opens with the saved CLI in its field
// (SetupDialog passes the setup status's `runtime` as `current`), and the saved image
// cache when it was saved in Settings. Renders the real RuntimePicker on React 18
// server markup with stub primitives.
//   node --test test/runtime-picker-current.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-runtime-picker-'))

const STUBS = {
  '@deepseek-ai/dsh-client-ui-primitives': `import { createElement } from 'react'
    export const Button = ({ children, disabled }) => createElement('button', { disabled }, children)
    export const Input = ({ value, placeholder, disabled }) => createElement('input', { value, placeholder, disabled, readOnly: true })`,
  'ui/index.tsx': `import { createElement } from 'react'
    export const Field = ({ label, children }) => createElement('label', null, label, children)`,
}
const plugin = {
  name: 'runtime-picker-stubs',
  setup(b) {
    b.onResolve({ filter: /^@deepseek-ai\/dsh-client-ui-primitives$/ }, (a) => ({ path: a.path, namespace: 'stub' }))
    b.onResolve({ filter: /\/ui\/index\.tsx$/ }, () => ({ path: 'ui/index.tsx', namespace: 'stub' }))
    b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ loader: 'js', contents: STUBS[a.path], resolveDir: root }))
  },
}
await build({
  absWorkingDir: root,
  stdin: { contents: `export { RuntimePicker } from './src/client/setup/RuntimePicker.tsx'`, resolveDir: root, loader: 'tsx' },
  outfile: join(out, 'picker.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24',
  external: ['react', 'react-dom', 'react/jsx-runtime'],
  loader: { '.module.css': 'local-css', '.css': 'css' },
  plugins: [plugin], logLevel: 'error',
})
const M = await import(pathToFileURL(join(out, 'picker.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))

const render = (current) => renderToStaticMarkup(createElement(M.RuntimePicker, { api: { op: async () => ({}) }, t: (k) => k, onDone: () => {}, cancellable: true, current }))
const CLI = '/Users/me/layerfs-builds/a4df65c303/bin/layerfs'

test('the picker\'s CLI field shows the saved CLI, and the cache saved in Settings', () => {
  const html = render({ cli: CLI, source: 'settings', cacheHome: '/Users/me/.cache-images', cacheHomeSource: 'settings' })
  const inputs = (h) => [...h.matchAll(/<input placeholder="([^"]*)" readonly="" value="([^"]*)"\/>/g)].map((m) => ({ placeholder: m[1], value: m[2] }))
  assert.deepEqual(inputs(html).map((i) => i.value), [CLI, '/Users/me/.cache-images'])
  // a cache not saved in Settings is the placeholder, never a value that would be saved back
  const inherited = render({ cli: CLI, source: 'settings', cacheHome: '/Users/me/.cache', cacheHomeSource: 'default' })
  assert.deepEqual(inputs(inherited), [{ placeholder: '/path/to/build/bin/layerfs', value: CLI }, { placeholder: '/Users/me/.cache', value: '' }])
  // nothing saved: an empty field
  assert.deepEqual(inputs(render(undefined)).map((i) => i.value), ['', ''])
})

test('Settings ▸ Change version passes the setup status\'s runtime as current', () => {
  const dialog = readFileSync(join(root, 'src/client/setup/SetupDialog.tsx'), 'utf8')
  assert.match(dialog, /const r = s\.runtime\n/)
  assert.match(dialog, /<RuntimePicker api=\{api\} t=\{t\} current=\{r\} /)
})
