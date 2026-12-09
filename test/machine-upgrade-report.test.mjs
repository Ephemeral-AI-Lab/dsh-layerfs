// What an upgrading `machine start` reports (LayerFS a450128120: `outcome: "upgraded"`,
// `sandboxes` running again, `left` sentences) reaches the Machines page as words, and a
// Store/project refusal's `next.unsaved` Workspaces are named in the refusal. A `left`
// sentence's `sandbox remove` is never a button.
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

test('startResult: an upgrade, its Sandboxes and left sentences; a plain start reports nothing', () => {
  assert.equal(startResult({ ok: true }), undefined)
  assert.equal(startResult({ unchanged: true }), undefined)
  assert.equal(startResult(null), undefined)
  const left = ['Sandbox old is no longer recorded here: released for the worker\'s next start.', 'Sandbox web may start later: run layerfs machine start vm, then layerfs sandbox remove web if it fails the same way.']
  assert.deepEqual(startResult({ ok: true, outcome: 'upgraded', machine: 'vm', sandboxes: ['api', { sandbox: 'db' }], left }), { outcome: 'upgraded', sandboxes: ['api', 'db'], left })
  assert.deepEqual(startResult({ outcome: 'upgraded' }), { outcome: 'upgraded', sandboxes: [], left: [] })
  assert.deepEqual(startResult({ left: ['  ', 7, 'one'] }), { outcome: null, sandboxes: [], left: ['one'] })
})

test('the start keeps its report, and the page shows it as words with no button', () => {
  assert.match(src('src/client/machines/controller.ts'), /const result = startResult\(await request\(\)\)/)
  const parts = src('src/client/machines/parts.tsx')
  const report = parts.slice(parts.indexOf('export function StartReport'), parts.indexOf('/** "Observed 14:02'))
  assert.match(report, /result\.left\.map\(\(line, i\) => <li key=\{i\}>\{line\}<\/li>\)/)
  assert.doesNotMatch(report, /<Button|<button|FixAction|onClick|runnableFix|fixCall/, 'a left sentence never becomes an action')
  assert.match(parts, /status === 'success' && operation\.result \? <StartReport result=\{operation\.result\} \/>/)
  assert.match(src('src/client/machines/Board.tsx'), /startup\?\.status === 'success' && startup\.result \? <div className=\{css\.blockProgress\}><StartReport/)
  for (const key of ['startUpgraded', 'startSandboxesOne', 'startSandboxesMany', 'startLeft']) assert.equal(src('src/client/machines/locale.ts').split(`  ${key}: `).length, 3, `${key} in EN and ZH`)
})

test('an outdated worker\'s Update runs Start alone (no Stop first)', () => {
  const menu = src('src/client/machines/ImageMenu.tsx')
  const hook = menu.slice(menu.indexOf('export function useRestartWorker'), menu.indexOf('/** The menu\'s footer row'))
  assert.match(hook, /await run\('start', \{ kind: 'start'/)
  assert.doesNotMatch(hook, /run\('stop'/)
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
