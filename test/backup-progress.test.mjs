// A backup's progress (src/client/storage/model.ts): the bar moves at the pace the work does
// (weights measured on 3080), the steps that move bytes say where they go, the end says how much
// and how long, Add project stays on while a backup shares the Store, and a bucket's page lists
// the backups and restores through it.
//   node --test test/backup-progress.test.mjs
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-backup-progress-'))
after(() => rmSync(out, { recursive: true, force: true }))
await build({ absWorkingDir: root, stdin: { contents: "export * from './src/client/storage/model.ts'", resolveDir: root, loader: 'ts' }, outfile: join(out, 'model.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24', logLevel: 'warning' })
const M = await import(pathToFileURL(join(out, 'model.mjs')).href)
const src = (p) => readFileSync(join(root, p), 'utf8')

const t = (key, vars = {}) => `${key}${Object.keys(vars).length ? ' ' + JSON.stringify(vars) : ''}`
const phases = (...names) => names.map((phase, i) => ({ phase, half: null, at: 1000 + i }))
const backup = (over = {}) => ({ id: 'b', kind: 'backup', store: 'ex378', target: 'minio', file: null, started: 1000, ended: null, phase: null, done: null, total: null, error: null, phases: [], ...over })

test('a backup’s bar follows the measured pace: the snapshot and the copy are most of it, the hash a sliver', () => {
  const at = (phase, done = null, total = null, seen = []) => M.jobPercent(backup({ phase, done, total, phases: phases(...seen, phase) }))
  assert.equal(at('check'), 0)
  assert.equal(at('snapshot', null, null, ['check']), 1)
  assert.equal(at('send', 0, 100, ['check', 'snapshot']), 39)
  assert.equal(at('send', 50, 100, ['check', 'snapshot']), 61)
  assert.equal(at('hash', null, null, ['check', 'snapshot', 'send']), 83)
  assert.equal(at('upload', 50, 100, ['check', 'snapshot', 'send', 'hash']), 93)
  // a Store on this computer has no send: past it, it weighs nothing
  assert.equal(at('upload', 0, 100, ['check', 'snapshot', 'hash']), 73)
  // other kinds keep equal steps
  assert.equal(M.jobPercent({ ...backup({ kind: 'restore', phase: 'download', done: 50, total: 100, phases: phases('check', 'download') }) }), 38)
})

test('the steps that move bytes say where to; the end says how much and how long', () => {
  assert.equal(M.jobStepWords(backup({ phase: 'send' }), t), 'stepCopyHere')
  assert.equal(M.jobStepWords(backup({ phase: 'upload' }), t), 'stepUploadTo {"place":"minio"}')
  assert.equal(M.jobStepWords(backup({ kind: 'restore', phase: 'download' }), t), 'stepDownloadFrom {"place":"minio"}')
  assert.equal(M.jobStepWords(backup({ phase: 'snapshot' }), t), 'stepSnapshot')
  assert.equal(M.stepStartedAt(backup({ phase: 'send', phases: phases('check', 'snapshot', 'send') })), 1002)
  assert.equal(M.stepStartedAt(backup({ phase: null })), 1000)
  const size = (n) => `${n}B`
  const done = backup({ ended: 117_000, outcome: 'succeeded', total: 1100 })
  assert.equal(M.endedWords(done, t, size), 'jobBackedUpIn {"place":"minio","size":"1100B","time":"1:56"}')
  assert.equal(M.endedWords({ ...done, result: { size: 1200 } }, t, size), 'jobBackedUpIn {"place":"minio","size":"1200B","time":"1:56"}')
  assert.equal(M.endedWords({ ...done, total: null }, t, size), 'jobBackedUp {"place":"minio","size":"","time":"1:56"}')
  assert.equal(M.endedWords({ ...done, kind: 'restore' }, t, size), 'jobRestoredIn {"place":"minio","size":"1100B","time":"1:56"}')
})

test('a backup or compaction shares its Store (LayerFS intent::exclusive): Add project stays on; other operations do not', () => {
  const s = (over) => ({ name: 'ex378', state: 'busy', op: { name: 'backup', phase: 'send' }, ...over })
  assert.equal(M.runsBeside(s({})), true)
  assert.equal(M.runsBeside(s({ op: { name: 'compact' } })), true)
  assert.equal(M.runsBeside(s({ op: { name: 'move' } })), false)
  assert.equal(M.runsBeside(s({ op: { name: 'restore' } })), false)
  assert.equal(M.runsBeside(s({ state: 'ready', op: null })), false)
  assert.equal(M.runsBeside(s({ state: 'ready', op: null }), { kind: 'backup', ended: null }), true)
  assert.equal(M.runsBeside(s({ state: 'ready', op: null }), { kind: 'move', ended: null }), false)
  assert.equal(M.runsBeside(s({ state: 'broken', op: null }), { kind: 'backup', ended: null }), false)
  assert.match(src('src/client/storage/StorePage.tsx'), /runsBeside\(s, current\) \? null : storeWaitsFor/)
})

test('a bucket’s page lists the backups and restores through it: running first, then each Store’s last a minute after it ended', () => {
  const jobs = [
    backup({ id: 'a', store: 's1', ended: null, started: 10 }),
    backup({ id: 'b', store: 's2', ended: 50_000, started: 20 }),
    backup({ id: 'c', store: 's3', ended: 1_000, started: 5 }),
    backup({ id: 'd', store: 's4', target: 'r2', ended: null }),
    backup({ id: 'e', kind: 'compact', store: 's5', target: 's5', ended: null }),
  ]
  assert.deepEqual(M.bucketJobs(jobs, 'minio', new Set(), 70_000).map((j) => j.id), ['a', 'b'])
  assert.deepEqual(M.bucketJobs(jobs, 'minio', new Set(['b']), 70_000).map((j) => j.id), ['a'])
  const page = src('src/client/storage/BucketPage.tsx')
  assert.match(page, /<JobPanel job=\{j\} t=\{t\} label=\{jobLabel\(j, t\)\}/)
  assert.match(src('src/client/storage/StoragePage.tsx'), /jobs=\{bucketJobs\(jobs, name, dismissed, now\)\}/)
})

test('the job card: speed and time left while bytes move; the step’s time and a sweeping bar while none do', () => {
  const card = src('src/client/storage/JobProgress.tsx')
  assert.match(card, /t\('jobRate', \{ rate: bytes\(rate\) \}\)/)
  assert.match(card, /t\('jobLeft', \{ time: elapsedWords\(left\) \}\)/)
  assert.match(card, /<ProgressBar percent=\{pct\} sweep=\{busyStep\}/)
  const css = src('src/client/ui/ProgressBar.module.css')
  assert.match(css, /\.bar\[data-sweep\]::after \{[^}]*animation: lfsBarSweep/)
  assert.match(css, /prefers-reduced-motion: reduce\) \{\n  \.bar\[data-sweep\]::after \{\n    animation: none;/)
})

test('a busy Store names what runs, and its tip says what still works', () => {
  assert.equal(M.opWord('backup.create'), 'backup')
  assert.equal(M.opWord('backup.restore'), 'restore')
  assert.equal(M.opWord('store.move'), 'move')
  assert.equal(M.opWord('compact'), 'compact')
  const s = (op) => ({ state: 'busy', op: op ? { name: op } : null })
  assert.equal(M.busyOp(s('backup.create')), 'backup')
  assert.equal(M.busyOp({ state: 'ready', op: null }, { kind: 'restore', ended: null }), 'restore')
  assert.equal(M.busyOp({ state: 'ready', op: null }, { kind: 'push', ended: null }), 'move')
  assert.equal(M.busyOp({ state: 'ready', op: null }, { kind: 'backup', ended: 5 }), null)
  assert.equal(M.busyWords('backup', t), 'stateBackingUp')
  assert.equal(M.busyWords('restore', t), 'stateRestoring')
  assert.equal(M.busyWords('create', t), 'stateBusy')
  assert.equal(M.busyTip('backup', t), 'busyTipShared')
  assert.equal(M.busyTip('compact', t), 'busyTipShared')
  assert.equal(M.busyTip('restore', t), 'busyTipExclusive')
  assert.equal(M.runsBeside(s('backup.create')), true)
  const page = src('src/client/storage/StorePage.tsx')
  assert.match(page, /opNow \? busyWords\(opNow, t\) : storeStateWords\(s\.state, t\)\} title=\{opNow \? busyTip\(opNow, t\) : undefined\}/)
  assert.match(src('src/client/storage/StoreRows.tsx'), /const stateWord = opNow \? busyWords\(opNow, t\)/)
})

test('a restore waits for the Store’s Workspaces; while it (or another exclusive operation) runs, sessions can’t open', () => {
  assert.equal(M.restoreWaitsFor({ name: 'ex378' }, 0, t), null)
  assert.equal(M.restoreWaitsFor({ name: 'ex378' }, 3, t), 'bkRestoreNeedsClosed {"count":3,"store":"ex378"}')
  for (const p of ['src/client/storage/Backups.tsx', 'src/client/storage/BucketPage.tsx']) {
    assert.match(src(p), /const why = blocked \?\? restoreWaitsFor\(s, /, p)
  }
  const s = (state, op) => ({ name: 'ex378', state, op: op ? { name: op } : null })
  assert.equal(M.sessionsUnavailable(s('busy', 'backup.restore')), true)
  assert.equal(M.sessionsUnavailable(s('busy', 'store.move')), true)
  assert.equal(M.sessionsUnavailable(s('busy', 'backup.create')), false)
  assert.equal(M.sessionsUnavailable(s('busy', 'compact')), false)
  assert.equal(M.sessionsUnavailable(s('busy', null)), false)
  assert.equal(M.sessionsUnavailable(s('ready', null)), false)
  assert.equal(M.sessionsUnavailable(s('broken', null)), true)
  assert.equal(M.sessionsBlockedWhy(s('busy', 'backup.restore'), t), 'ovSessionBusy {"what":"stateRestoring"}')
  assert.equal(M.sessionsBlockedWhy(s('broken', null), t), 'ovSessionBlocked')
  assert.match(src('src/client/storage/ProjectSessions.tsx'), /title=\{down \? sessionsBlockedWhy\(store, t\) : t\('sessionsNewTitle'\)\}/)
})
