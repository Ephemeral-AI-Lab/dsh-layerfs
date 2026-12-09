// A finished `machine start`'s message reaches the Machines page as words (nothing built on
// its outcome or Sandbox list: LayerFS is changing them, owner 2026-12-09), and a
// Store/project refusal's `next.unsaved` Workspaces are named in the refusal.
//   node --test test/machine-upgrade-report.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startResult } from '../src/client/machines/model.ts'
import { unsavedOf } from '../src/client/ui/refusal-next.ts'
import { refusalOf } from '../src/host/layerfs/cli.ts'

const root = fileURLToPath(new URL('..', import.meta.url))
const src = (rel) => readFileSync(join(root, rel), 'utf8')

test('startResult: the answer\'s message and the Sandboxes it closed; nothing built on outcome (one root §3.1)', () => {
  assert.equal(startResult({ ok: true }), undefined)
  assert.equal(startResult({ ok: true, outcome: 'upgraded', sandboxes: ['api'], left: ['x'] }), undefined, 'an outcome alone says nothing')
  assert.equal(startResult(null), undefined)
  assert.equal(startResult({ message: '  ' }), undefined)
  assert.deepEqual(startResult({ ok: true, message: 'Worker replaced.' }), { message: 'Worker replaced.', closed: [] })
  // LayerFS one-root's answer to a start that replaced a worker of another build (side-server e2e, 2026-12-09)
  assert.deepEqual(startResult({ ok: true, unchanged: false, outcome: 'started', machine: 'docker', closed: ['e2edock', '', 3], left: null }), { message: '', closed: ['e2edock'] })
})

test('the start keeps its message, and the page shows it as words with no button', () => {
  assert.match(src('src/client/machines/controller.ts'), /const result = startResult\(await request\(\)\)/)
  const parts = src('src/client/machines/parts.tsx')
  const report = parts.slice(parts.indexOf('export function StartReport'), parts.indexOf('/** "Observed 14:02'))
  assert.match(report, /\{result\.message\}/)
  assert.match(report, /t\('startClosed', \{ names: result\.closed\.join\(', '\) \}\)/)
  assert.doesNotMatch(report, /<Button|<button|FixAction|onClick|runnableFix|fixCall|upgraded|sandboxes|left/, 'words only; no outcome UI')
  assert.match(parts, /status === 'success' && operation\.result \? <StartReport result=\{operation\.result\} \/>/)
  assert.match(src('src/client/machines/Board.tsx'), /startup\?\.status === 'success' && startup\.result \? <div className=\{css\.blockProgress\}><StartReport/)
  for (const key of ['startUpgraded', 'startSandboxesOne', 'startSandboxesMany', 'startLeft']) assert.doesNotMatch(src('src/client/machines/locale.ts'), new RegExp(`  ${key}: `))
})

test('an outdated worker\'s Start with this build asks the confirm, then runs Start alone (no Stop first)', () => {
  const menu = src('src/client/machines/ImageMenu.tsx')
  const hook = menu.slice(menu.indexOf('export function useRestartWorker'), menu.indexOf('/** The menu\'s footer row'))
  // the press opens the confirm naming the Sandboxes; the dialog's run is the start (StartWithBuildDialog)
  assert.match(hook, /restart: \(\) => setAsking\(true\)/)
  assert.match(hook, /<StartWithBuildDialog m=\{machine\} run=\{confirmed\}/)
  assert.doesNotMatch(hook, /run\('stop'|kind: 'start'/)
  const parts = src('src/client/machines/parts.tsx')
  const dialog = parts.slice(parts.indexOf('export function StartWithBuildDialog'), parts.indexOf('/** Confirm stopping a running machine'))
  assert.match(dialog, /run\('start', \{ kind: 'start', name: m\.name, platform: m\.platform \}, \{ rethrow: true \}\)/)
})

test('a Store refusal\'s next.unsaved reaches the page and is named in the refusal', () => {
  const frame = { error: 'InUse', message: 'Store lab is held by host:w1 and host:w2; host:w2 holds unsaved changes: layerfs workspace unmount host:w2 --discard drops them', next: { workspaces: ['host:w1', 'host:w2'], unsaved: ['host:w2'] } }
  const r = refusalOf(frame)
  assert.equal(r.fix, null)
  assert.deepEqual(unsavedOf(r.detail), ['host:w2'])
  assert.deepEqual(unsavedOf(null), [])
  assert.deepEqual(unsavedOf({ next: { unsaved: [1, '', 'a:b'] } }), ['a:b'])
  const ui = src('src/client/ui/index.tsx')
  assert.match(ui, /const unsaved = unsavedOf\(d\)/)
  assert.match(ui, /\{unsaved\.map\(\(ws\) => <li key=\{ws\}><code>\{ws\}<\/code><\/li>\)\}/)
  assert.match(src('src/client/storage/parts.tsx'), /unsaved: t\('unsavedIn'\)/)
  assert.match(src('src/client/projects/ProjectList.tsx'), /unsaved: t\('unsavedIn'\)/)
})
