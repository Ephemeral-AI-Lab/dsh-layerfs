import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { devOverlay } from '../scripts/dev-overlay.mjs'

const overlay = new URL('../dev/fake-llm.overlay.yml', import.meta.url)

function fakeName(patch) {
  const row = patch.match(/- id: fake-llm\r?\n +name: (.+)/)
  assert.ok(row)
  return JSON.parse(row[1])
}

test('the bundled overlay imports the fake model from this checkout', async () => {
  const name = fakeName(devOverlay(overlay))
  assert.equal(name, new URL('../dev/fake-llm/index.js', import.meta.url).href)
  assert.equal((await import(name)).name, 'dsh-layerfs-fake-llm')
})

test('fake model URLs preserve Windows and POSIX worktree paths', () => {
  for (const [path, windows] of [['D:\\work trees\\#1%\\', true], ['/tmp/work trees/#1%/', false]]) {
    const root = pathToFileURL(path, { windows })
    const name = fakeName(devOverlay(overlay, root))
    assert.equal(name, pathToFileURL(path + 'dev/fake-llm/index.js', { windows }).href)
  }
})

test('no overlay gives an empty patch and custom overlays pass through unchanged', (t) => {
  assert.equal(devOverlay(), '[]\n')
  const dir = mkdtempSync(join(tmpdir(), 'dev-overlay-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'custom.yml')
  const patch = '- insert:\n    - id: fake-llm\n      name: ./my-model.js\n      config: !!js "process.env.CONFIG"\n'
  writeFileSync(file, patch)
  assert.equal(devOverlay(file), patch)
})
