// The records service's sidecar cache (src/host/sessions/record-store.ts): a
// `readSidecar` reuses one session's parsed `binding.json` while the file keeps
// the same identity, and every write, delete or foreign change drops it.
//   node --test test/record-cache.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-cache-'))
await build({
  absWorkingDir: root,
  stdin: { contents: "export * as records from './src/host/sessions/record-store.ts'\n", resolveDir: root, loader: 'ts' },
  outfile: join(out, 'records.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  external: ['@deepseek-ai/*'],
  logLevel: 'warning',
})
const R = await import(pathToFileURL(join(out, 'records.mjs')).href)
const scratch = mkdtempSync(join(tmpdir(), 'dsh-record-cache-'))
test.after(() => { rmSync(out, { recursive: true, force: true }); rmSync(scratch, { recursive: true, force: true }) })
/** An owner's key and identity: the project UUID. */
const PROJECT_ID = '00000000-0000-4000-8000-000000000001'
const owner = { project: 'st/app', key: PROJECT_ID, identity: { id: PROJECT_ID, name: 'app', created: 1 } }

/** The records service over `home`, without cordis (the tests' usual pattern). */
function persistence(home, { owners, registry } = {}) {
  const w = Object.create(R.records.LayerfsRecords.prototype)
  Object.defineProperty(w, 'ctx', { value: { get: (name) => (name === 'layerfs' ? { projectSessionHome: home } : name === 'workspaceRegistry' ? registry : undefined), logger: () => ({ warn() {}, info() {} }) } })
  // The class fields a constructor would install (this fake skips it).
  Object.defineProperty(w, 'sidecars', { value: new Map() })
  Object.defineProperty(w, 'sidecarPaths', { value: new Map() })
  Object.defineProperty(w, 'sidecarBytes', { value: 0, writable: true })
  if (owners) writeFileSync(join(home, 'index.json'), JSON.stringify({ version: 1, sessions: owners, deleted: {} }))
  return w
}

/** A project-session home with one session's records folder (`<home>/s1/binding.json`). */
function sidecarFixture(name, id = 's1') {
  const home = join(scratch, name)
  mkdirSync(join(home, id), { recursive: true })
  return { home, sidecar: join(home, id, 'binding.json') }
}
const sidecarValue = (title, extra = {}) => ({ version: 1, sessionId: 's1', project: 'st/app', title, ...extra })
/** Count the cache's real file reads (the method is overridable for exactly this). */
function countingReads(w) {
  const counts = { reads: 0 }
  const real = w.readSidecarFile.bind(w)
  w.readSidecarFile = (path) => { counts.reads++; return real(path) }
  return counts
}

test('readSidecar reads one file while it is unchanged, and every caller gets its own copy', async () => {
  const f = sidecarFixture('sidecar-copy')
  writeFileSync(f.sidecar, JSON.stringify(sidecarValue('one', { checkpoints: [{ commit: 'c1', changed: 2 }] })))
  const w = persistence(f.home)
  const reads = countingReads(w)
  const first = await w.readSidecar('s1')
  assert.equal(first.title, 'one')
  const copy = await w.readSidecar('s1')
  assert.deepEqual(copy, first)
  assert.notEqual(copy, first, 'a cached sidecar is copied, never shared')
  assert.notEqual(copy.checkpoints, first.checkpoints)
  assert.equal(reads.reads, 1)
  first.checkpoints.push({ commit: 'poison', changed: 1 })
  first.invocations.push({ id: 'poison' })
  const again = await w.readSidecar('s1')
  assert.deepEqual(again.checkpoints, [{ commit: 'c1', changed: 2 }])
  assert.deepEqual(again.invocations, [])
  assert.equal(reads.reads, 1)
})

test('an absent sidecar is never cached: one written later shows on the next read', async () => {
  const f = sidecarFixture('sidecar-absent')
  const w = persistence(f.home)
  const reads = countingReads(w)
  assert.equal(await w.readSidecar('s1'), undefined)
  assert.equal(w.sidecarPaths.has('s1'), false)
  writeFileSync(f.sidecar, JSON.stringify(sidecarValue('appeared')))
  assert.equal((await w.readSidecar('s1')).title, 'appeared')
  assert.equal(reads.reads, 1)
  assert.equal(w.sidecarPaths.has('s1'), true)
})

test('another process changing the sidecar file is re-read', async () => {
  const f = sidecarFixture('sidecar-external')
  writeFileSync(f.sidecar, JSON.stringify(sidecarValue('before')))
  const w = persistence(f.home)
  const reads = countingReads(w)
  assert.equal((await w.readSidecar('s1')).title, 'before')
  assert.equal(reads.reads, 1)
  // A second writer (the same path, another process): a new inode/size/mtime/ctime.
  writeFileSync(f.sidecar, JSON.stringify(sidecarValue('after')))
  writeFileSync(join(dirname(f.sidecar), 'calls.jsonl'), `${JSON.stringify({ id: 'external' })}\n`)
  const after = await w.readSidecar('s1')
  assert.equal(after.title, 'after')
  assert.deepEqual(after.invocations, [{ id: 'external' }])
  assert.equal(reads.reads, 2)
})

test('updateSidecar is visible to the next read, then another writer invalidates it', async () => {
  const f = sidecarFixture('sidecar-update')
  writeFileSync(f.sidecar, JSON.stringify(sidecarValue('old')))
  const w = persistence(f.home, { owners: { s1: owner } })
  const reads = countingReads(w)
  assert.equal((await w.readSidecar('s1')).title, 'old')
  assert.equal(reads.reads, 1)
  await w.updateSidecar('s1', (value) => { value.title = 'new'; value.checkpoints = [{ commit: 'c2', changed: 1 }] })
  const fresh = await w.readSidecar('s1')
  assert.equal(fresh.title, 'new', 'the value just written is the next read')
  assert.deepEqual(fresh.checkpoints, [{ commit: 'c2', changed: 1 }])
  assert.equal(reads.reads, 1, 'the write refreshed the entry instead of forcing a re-read')
  // Same path, another writer: the identity moves and the next read sees it.
  writeFileSync(f.sidecar, JSON.stringify(sidecarValue('external')))
  assert.equal((await w.readSidecar('s1')).title, 'external')
  assert.equal(reads.reads, 2)
})

test('deleteSessions archives in DSH, drops the cached sidecar and records, and keeps a deletion record', async () => {
  const f = sidecarFixture('sidecar-delete', 's6')
  writeFileSync(f.sidecar, JSON.stringify({ version: 1, sessionId: 's6', project: 'st/app' }))
  const archived = []
  const w = persistence(f.home, { owners: { s6: owner }, registry: { archiveSession: async (id) => { archived.push(id) } } })
  assert.ok(await w.readSidecar('s6'))
  assert.equal(w.sidecarPaths.has('s6'), true)
  // any session can be deleted (owner 2026-12-11): one not owned is archived and its records go too
  assert.deepEqual(await w.deleteSessions(['s6', 'not-owned']), ['s6', 'not-owned'])
  assert.deepEqual(archived, ['s6', 'not-owned'], 'DSH has no session delete: the log is archived, never removed')
  assert.equal(w.sidecarPaths.has('s6'), false)
  assert.equal(await w.readSidecar('s6'), undefined, 'the records folder is gone')
  assert.equal(w.ownerOf('s6'), undefined)
  assert.equal(w.isDeleted('s6'), true)
  w.undelete('s6')
  assert.equal(w.isDeleted('s6'), false)
})

test('the sidecar cache is bounded to 1024 entries', async () => {
  const home = join(scratch, 'sidecar-bound')
  for (let i = 0; i < 1100; i++) {
    const id = `id-${String(i).padStart(4, '0')}`
    mkdirSync(join(home, id), { recursive: true })
    writeFileSync(join(home, id, 'binding.json'), JSON.stringify(sidecarValue(id)))
  }
  const w = persistence(home)
  for (let i = 0; i < 1100; i++) await w.readSidecar(`id-${String(i).padStart(4, '0')}`)
  assert.equal(w.sidecars.size, 1024)
  assert.equal(w.sidecarPaths.has('id-0000'), false)
  assert.equal(w.sidecarPaths.has('id-1099'), true)
})
