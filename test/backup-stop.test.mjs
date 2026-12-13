// Stop on a backup or restore (src/host/routes/storage.ts stop(), jobs.ts
// backupOutcome, src/client/storage/model.ts stopBlocked, JobProgress.tsx):
// SIGTERM to the CLI, which LayerFS turns into a stop at its next safe point;
// its `Stopped` reply (nothing committed) ends the job `stopped`, worded as
// "the copy is unchanged". A restore's install, one rename, can't stop.
//   node --test test/backup-stop.test.mjs
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-backup-stop-'))
after(() => rmSync(out, { recursive: true, force: true }))
const bundle = async (contents, name) => {
  await build({ absWorkingDir: root, stdin: { contents, resolveDir: root, loader: 'ts' }, outfile: join(out, name), bundle: true, format: 'esm', platform: 'node', target: 'node24', logLevel: 'warning' })
  return import(pathToFileURL(join(out, name)).href)
}
const H = await bundle("export { Storage } from './src/host/routes/storage.ts'\nexport * from './src/host/routes/jobs.ts'", 'host.mjs')
const M = await bundle("export * from './src/client/storage/model.ts'", 'model.mjs')
const src = (p) => readFileSync(join(root, p), 'utf8')
const t = (key, vars = {}) => `${key}${Object.keys(vars).length ? ' ' + JSON.stringify(vars) : ''}`
const refusal = (code, message, detail = null) => Object.assign(new Error(message), { code, detail, transport: 'refusal' })
const until = async (fn, ms = 5000) => {
  const end = Date.now() + ms
  while (!fn()) { if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 5)) }
}

let n = 0
function fixture() {
  const dir = join(out, `home-${n++}`)
  const lfs = { store: { list: async () => ({ items: [] }), get: async () => ({}) }, machine: { list: async () => ({ items: [] }) }, home: { get: async () => ({ tree: { buckets: [] } }) } }
  const kills = []
  const host = { home: join(dir, 'home'), jobs: join(dir, 'jobs'), stats: join(dir, 'stats'), lfs: () => lfs, discover: async () => ({ calls: [] }), emit: () => {}, log: () => {} }
  const svc = new H.Storage(host, (pid, signal) => kills.push([pid, signal]))
  const ctl = {}
  const begin = (kind) => svc.start(kind, 'ex378', 'minio', null, (on_progress, _step, hooks) => new Promise((resolve, reject) => Object.assign(ctl, { resolve, reject, spawn: (pid) => hooks.on_spawn(pid), phase: (phase) => on_progress({ phase }) })))
  return { svc, ctl, kills, begin }
}

test('backupOutcome: a Stopped reply with nothing committed is stopped; a committed one or a stop in install is not', () => {
  assert.equal(H.backupOutcome(refusal('Stopped', 'stopped in upload', { phase: 'upload', committed: false }), 'upload'), 'stopped')
  assert.equal(H.backupOutcome(refusal('Stopped', 'stopped in download', { phase: 'download', committed: false }), 'download'), 'stopped')
  assert.equal(H.backupOutcome(refusal('Stopped', 'stopped', { committed: true }), 'install'), 'unknown')
  assert.equal(H.backupOutcome(refusal('Failed', 'no space'), 'send'), 'failed')
  assert.equal(H.backupOutcome(Object.assign(new Error('lost'), { code: 'Stopped', transport: 'exit' }), 'upload'), 'unknown')
})

test('host: Stop on a backup sends SIGTERM once and its Stopped reply ends it stopped', async () => {
  const { svc, ctl, kills, begin } = fixture()
  const job = begin('backup')
  ctl.spawn(901)
  ctl.phase('snapshot')
  assert.equal(svc.stop(job.id).stopping, true)
  assert.deepEqual(kills, [[901, 'SIGTERM']])
  svc.stop(job.id)
  assert.equal(kills.length, 1, 'a second press sends nothing more')
  ctl.reject(refusal('Stopped', 'stopped in snapshot', { phase: 'snapshot', committed: false }))
  await until(() => svc.jobs.get(job.id).ended)
  assert.equal(svc.jobs.get(job.id).outcome, 'stopped')
  assert.throws(() => svc.stop(job.id), (e) => e.status === 409)
})

test('host: a restore stops before install and refuses in install; a compaction stops before its install', async () => {
  const { svc, ctl, kills, begin } = fixture()
  const job = begin('restore')
  ctl.spawn(902)
  ctl.phase('install')
  assert.throws(() => svc.stop(job.id), (e) => e.status === 409 && e.code === 'Busy' && /installing/.test(e.message))
  assert.deepEqual(kills, [])
  ctl.resolve({ outcome: 'replaced' })
  await until(() => svc.jobs.get(job.id).ended)
  const other = fixture()
  const compact = other.begin('compact')
  other.ctl.spawn(903)
  other.ctl.phase('build')
  assert.equal(other.svc.stop(compact.id).stopping, true)
  assert.deepEqual(other.kills, [[903, 'SIGTERM']])
})

test('the card: Stop on a running backup or restore, its reason in install; the end says nothing changed', () => {
  const j = (over) => ({ kind: 'backup', store: 'ex378', target: 'minio', ended: null, phase: 'send', ...over })
  assert.equal(M.stopBlocked(j({}), t), null)
  assert.equal(M.stopBlocked(j({ kind: 'restore', phase: 'download' }), t), null)
  assert.equal(M.stopBlocked(j({ kind: 'restore', phase: 'install' }), t), 'jobStopInstalling')
  assert.equal(M.stopBlocked(j({ kind: 'compact' }), t), null)
  assert.equal(M.stopBlocked(j({ kind: 'compact', phase: 'install' }), t), 'jobStopPast {"step":"' + M.stepWords('install', t) + '"}')
  assert.equal(M.stopBlocked(j({ ended: 9 }), t), 'jobCantStop')
  assert.equal(M.endedWords(j({ ended: 9, outcome: 'stopped' }), t), 'jobBackupStopped {"place":"minio"}')
  assert.equal(M.endedWords(j({ kind: 'restore', ended: 9, outcome: 'stopped' }), t), 'jobRestoreStopped {"store":"ex378"}')
  const card = src('src/client/storage/JobProgress.tsx')
  assert.match(card, /running && onStop && j\.kind !== 'upgrade'/)
  assert.match(card, /data-job-stop=/)
  assert.match(src('src/client/storage/StorePage.tsx'), /onStop=\{on\.stopJob \? \(\) => on\.stopJob!\(current\) : undefined\}/)
  assert.match(src('src/client/storage/BucketPage.tsx'), /onStop=\{on\.stop \? \(\) => on\.stop!\(j\) : undefined\}/)
  assert.match(src('src/client/storage/StoragePage.tsx'), /stop: stopJob,/)
})

test('a stopped job is a neutral end, not a failure: no red dot, no Retry', () => {
  const card = src('src/client/storage/JobProgress.tsx')
  assert.match(card, /const failed = !!j\.ended && !stopped && /)
  assert.match(card, /stopped \? 'idle' : 'done'/)
})
