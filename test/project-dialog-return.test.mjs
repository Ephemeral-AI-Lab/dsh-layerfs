// The New project dialog's New machine (src/client/projects/dialog.ts): it leaves for Home's
// Add machine keeping the request and the form, and comes back with them when Add machine closes.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-dialog-'))
await build({ entryPoints: [join(root, 'src/client/projects/dialog.ts')], outfile: join(out, 'dialog.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24' })
const { projectDialog } = await import(pathToFileURL(join(out, 'dialog.mjs')))
test.after(() => rmSync(out, { recursive: true, force: true }))

test('New machine leaves the dialog and Add machine brings it back with the form and the machine made', () => {
  const back = { mode: 'pick' }
  projectDialog.open({ mode: 'new', back })
  projectDialog.leave({ mode: 'new', back }, { name: 'tiny-site', machineFor: 'sqlite' })
  assert.equal(projectDialog.get(), null, 'closed while Add machine is open')
  assert.equal(projectDialog.resume('lima2'), true)
  assert.deepEqual(projectDialog.get(), { mode: 'new', back, returned: { restore: { name: 'tiny-site', machineFor: 'sqlite' }, machine: 'lima2' } })
  assert.equal(projectDialog.resume(null), false, 'one return per leave')
  projectDialog.close()
})

test('Add machine closed without a machine still brings the dialog back; a fresh open forgets what was left', () => {
  projectDialog.leave({ mode: 'import' }, { source: '/tmp/x' })
  assert.equal(projectDialog.resume(null), true)
  assert.deepEqual(projectDialog.get()?.returned, { restore: { source: '/tmp/x' }, machine: null })
  projectDialog.leave({ mode: 'new' }, {})
  projectDialog.open({ mode: 'pick' })
  assert.equal(projectDialog.resume('lima2'), false, 'Home opened on its own: its machine page, not a stale dialog')
  projectDialog.close()
})
