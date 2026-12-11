// LayerFS's changes from its own call log (src/host/layerfs/changes.ts): writes by any client
// are seen from the appended lines of `<home>/trace/calls.jsonl`, reads (this host's polling
// included) are not, batches are handed on at most once per CHANGES_GAP_MS, and a rotated or
// unreadable log is a change of everything.
//   node --test test/layerfs-changes.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { appendFileSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { WRITE_CALLS } from './write-class.mjs'

const dir = mkdtempSync(join(tmpdir(), 'dsh-changes-'))
process.on('exit', () => rmSync(dir, { recursive: true, force: true }))
await build({
  stdin: { contents: "export * from './src/host/layerfs/changes.ts'\nexport { setWriteClass } from './src/shared/logs.ts'\n", resolveDir: process.cwd(), loader: 'ts' },
  outfile: join(dir, 'changes.mjs'), bundle: true, platform: 'node', format: 'esm', target: 'node24', logLevel: 'warning',
})
const C = await import(pathToFileURL(join(dir, 'changes.mjs')))
// the bundle's own copy of the table in use: LayerFS main's write class
C.setWriteClass(WRITE_CALLS)

const line = (argv, more = {}) => JSON.stringify({ v: 1, at: 1, ms: 1, client: 'cli', argv, outcome: 'ok', caller: 'agent', ...more }) + '\n'

function home() {
  const h = mkdtempSync(join(dir, 'home-'))
  mkdirSync(join(h, 'trace'))
  const log = join(h, 'trace', 'calls.jsonl')
  writeFileSync(log, line(['project', 'init', 'old/p']))
  let now = 1_000_000
  const clock = { now: () => now, setInterval: () => 1, clearInterval: () => {} }
  const seen = [], batches = []
  const changes = new C.LayerfsChanges(h, { clock, seen: (c) => seen.push(c) })
  changes.on((c) => batches.push(c))
  return { log, changes, seen, batches, move: (ms) => { now += ms }, write: (...lines) => appendFileSync(log, lines.join('')) }
}

test('a write is a change; reads, commands run in a Workspace and lines before the start are not', () => {
  assert.equal(C.changesOf([line(['branch', 'list', 'lab/layerfs']), line(['store', 'get', 'lab', '--detail']), line(['home', 'log'])]), null)
  assert.equal(C.changesOf([line(['workspace', 'exec', 'host:w', 'npm test'])]), null, 'workspace.exec changes nothing a page lists')
  const change = C.changesOf([line(['workspace', 'mount', 'lab/layerfs', 'mac-lane-t4', '--sandbox', 'host']), line(['store', 'create', 'shop']), line(['machine', 'stop', 'docker'])])
  assert.deepEqual(change, { calls: ['machine.stop', 'store.create', 'workspace.mount'], families: ['machine', 'store', 'workspace'], projects: ['lab/layerfs'], stores: ['lab', 'shop'], unknown: false })
  assert.deepEqual(C.changesOf(['{"not":"a call line"}']).unknown, true, 'a line of another shape is a change of everything')
  assert.deepEqual(C.targetOf(['branch', 'fork', '--', 'a/b', 'x']), { project: 'a/b', store: 'a' })
  assert.deepEqual(C.targetOf(['workspace', 'unmount', 'host:w']), {})
  assert.ok(C.touches({ families: ['store'], unknown: false }, ['store', 'backup']))
  assert.ok(!C.touches({ families: ['file'], unknown: false }, ['store']))
  assert.ok(C.touches({ families: [], unknown: true }, ['store']))
  assert.ok(C.hasCall({ calls: ['workspace.unmount'], unknown: false }, ['workspace.mount', 'workspace.unmount']))
})

test('the log is followed from its end: appended writes are seen at once and handed on in batches', () => {
  const h = home()
  h.changes.start()
  assert.ok(h.changes.following, 'the call log is there')
  h.changes.tick()
  assert.equal(h.batches.length, 0, 'what was logged before the start is no change')
  h.write(line(['branch', 'list', 'lab/layerfs']), line(['store', 'list']))
  h.changes.tick()
  assert.equal(h.seen.length + h.batches.length, 0, 'reads are no change')
  h.write(line(['workspace', 'mount', 'lab/layerfs', 'mac-lane-t4']))
  h.changes.sync()
  assert.equal(h.seen.length, 1, 'a page read looks at once (sync): the change is seen before any batch')
  h.changes.tick()
  assert.equal(h.batches.length, 1)
  assert.deepEqual(h.batches[0].calls, ['workspace.mount'])
  // a burst inside the gap waits, then goes as one batch
  h.write(line(['file', 'write', 'lab/layerfs', 'b', '/a']))
  h.move(500); h.changes.tick()
  h.write(line(['workspace', 'unmount', 'host:w']))
  h.move(500); h.changes.tick()
  assert.equal(h.batches.length, 1, 'at most one batch per CHANGES_GAP_MS')
  h.move(C.CHANGES_GAP_MS); h.changes.tick()
  assert.equal(h.batches.length, 2)
  assert.deepEqual(h.batches[1].calls, ['file.write', 'workspace.unmount'])
  // a line still being written waits for its newline
  appendFileSync(h.log, line(['store', 'create', 'half']).slice(0, 20))
  h.move(C.CHANGES_GAP_MS); h.changes.tick()
  assert.equal(h.batches.length, 2)
  appendFileSync(h.log, line(['store', 'create', 'half']).slice(20))
  h.changes.tick()
  assert.deepEqual(h.batches[2].stores, ['half'])
  h.changes.stop()
})

test('a rotated log is a change of everything, and the new file is followed from its start', () => {
  const h = home()
  h.changes.start()
  renameSync(h.log, h.log.replace('calls.jsonl', 'calls.1.jsonl'))
  writeFileSync(h.log, line(['project', 'delete', 'a/b']))
  h.changes.tick()
  assert.equal(h.batches.length, 1)
  assert.equal(h.batches[0].unknown, true)
  assert.deepEqual(h.batches[0].calls, ['project.delete'])
  h.write(line(['store', 'list']))
  h.move(C.CHANGES_GAP_MS); h.changes.tick()
  assert.equal(h.batches.length, 1, 'only what was appended since')
  h.changes.stop()
})

test('without a call log nothing is followed', () => {
  const h = mkdtempSync(join(dir, 'empty-'))
  const changes = new C.LayerfsChanges(h, { clock: { now: () => 0, setInterval: () => 1, clearInterval: () => {} } })
  changes.start()
  assert.equal(changes.following, false)
  changes.stop()
  assert.equal(changes.following, false)
})
