// The LayerFS directories every session may write under workspace-write: the
// home's call log, its Store, Sandbox and machine records, and the plugin's
// call outputs, for any session, bound or not (sessions bind by use, §8.2).
//   node --test test/sandbox-policy.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-sandbox-policy-'))
await build({ absWorkingDir: root, entryPoints: [join(root, 'src/host/sandbox-policy.ts')], outfile: join(out, 'policy.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24', external: ['@deepseek-ai/*'], logLevel: 'warning' })
const { layerfsRoots } = await import(pathToFileURL(join(out, 'policy.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))

test('every session may write the home\'s call log, Store, Sandbox and machine records and the plugin\'s call outputs; nothing tied to one project', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-policy-'))
  const home = join(dir, 'home'), state = join(dir, 'state')
  try {
    for (const sub of ['trace', 'store/mine', 'store/other', 'sandbox/a', 'machine/vm', 'project/x']) mkdirSync(join(home, sub), { recursive: true })
    writeFileSync(join(home, 'layerfs.lock'), '')
    const roots = layerfsRoots(home, state)
    assert.deepEqual(roots, [join(state, 'trace'), join(home, 'trace'), join(home, 'store'), join(home, 'sandbox'), join(home, 'machine')])
    for (const r of roots) assert.ok(statSync(r).isDirectory(), `only directories are granted (DSH refuses file roots): ${r}`)
    assert.deepEqual(layerfsRoots(undefined, state), [join(state, 'trace')], 'no home: only the call outputs')
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('a fresh home grants the Sandbox records folder (made) and leaves out what does not exist yet', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-policy-fresh-'))
  const home = join(dir, 'home')
  try {
    mkdirSync(home)
    assert.deepEqual(layerfsRoots(home), [join(home, 'sandbox')])
    assert.ok(statSync(join(home, 'sandbox')).isDirectory(), 'the first `sandbox create` needs its parent')
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
