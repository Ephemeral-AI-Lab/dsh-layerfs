// The write class (`writesCall`, src/shared/logs.ts) is the pinned CLI's own: each
// `help --json` row's `form.writes` (calls.json v28 `writes`), the same class
// `home log --writes` filters by. "Only writes" must hide exactly the calls that only read.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setWriteClass, writeClassOf, writesCall } from '../src/shared/logs.ts'
import { WRITE_CALLS } from './write-class.mjs'
import { pinned, liveSkipReason } from './routes-helper.mjs'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('words outside the call table are reads; a call is classed by family and call', () => {
  setWriteClass(WRITE_CALLS)
  for (const argv of [['doctor'], ['doctor', 'machine', 'docker'], ['help', '--json'], ['logs', 'list'], ['--version', '--json']]) assert.equal(writesCall(argv), false, argv.join(' '))
  for (const argv of [['machine', 'files', 'docker', '/etc'], ['sandbox', 'files', 'sb'], ['machine', 'stats', 'docker'], ['machine', 'log', 'docker'], ['sandbox', 'log', 'sb'], ['home', 'log'], ['home', 'doctor'], ['machine', 'doctor', 'docker']]) assert.equal(writesCall(argv), false, argv.join(' '))
  for (const argv of [['store', 'verify', 's1'], ['project', 'verify', 's1/p'], ['project', 'export', 's1/p', 'main', '/tmp/x']]) assert.equal(writesCall(argv), false, `${argv.join(' ')}: LayerFS classes it a read`)
  for (const argv of [['file', 'write', 's/p', 'main', '/a'], ['workspace', 'exec', 'sb:w', 'ls'], ['store', 'repair-mount-holders', 's/p'], ['machine', 'load-image', 'docker', 'i']]) assert.equal(writesCall(argv), true, argv.join(' '))
  assert.deepEqual(writeClassOf([{ family: 'a', call: 'b', form: { writes: true } }, { family: 'a', call: 'c', form: { writes: false } }, { family: 'a', call: 'd' }]), new Set(['a.b']), 'a row without the class is a read')
})

test('the pinned CLI classes every call, and the tests\' table is its class', { skip: !pinned() && liveSkipReason() }, () => {
  const root = mkdtempSync(join(tmpdir(), 'lfs-classify-'))
  const help = JSON.parse(execFileSync(pinned().cli, ['help', '--json'], { env: { ...process.env, LAYERFS_ROOT: root }, encoding: 'utf8', timeout: 15000 }))
  rmSync(root, { recursive: true, force: true })
  assert.ok(help.calls.length > 40, `found ${help.calls.length} calls in help --json`)
  assert.deepEqual(help.calls.filter((c) => typeof c.form?.writes !== 'boolean').map((c) => `${c.family}.${c.call}`), [], 'every row says its class (calls.json v28)')
  setWriteClass(help.calls)
  for (const c of help.calls) assert.equal(writesCall([c.family, c.call.replaceAll('_', '-')]), c.form.writes, `${c.family}.${c.call}`)
  assert.deepEqual([...writeClassOf(help.calls)].sort(), [...WRITE_CALLS].sort(), 'test/write-class.mjs holds the pinned CLI\'s write class (update it with the CLI)')
  setWriteClass(WRITE_CALLS)
})
