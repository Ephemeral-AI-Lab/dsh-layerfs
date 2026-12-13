// A progress bar and Stop for every long operation (docs/specs/progress-and-stop.md §4,
// client side): ProgressBar is the only bar element in src/client; every machine job view
// (Add machine dialog, machine row, machine page, Images copy row, nav chip) draws it with
// its Stop; the Add machine dialog's Close is never disabled; the machine job store's step,
// percent and stop words; runMachineJob waits for the end and throws a refusal.
//   node --test test/progress-stop.test.mjs
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-progress-stop-'))
after(() => rmSync(out, { recursive: true, force: true }))
await build({ absWorkingDir: root, stdin: { contents: "export * from './src/client/machines/machine-jobs.ts'", resolveDir: root, loader: 'ts' }, outfile: join(out, 'jobs.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24', logLevel: 'warning', packages: 'external' })
const J = await import(pathToFileURL(join(out, 'jobs.mjs')).href)
const src = (p) => readFileSync(join(root, p), 'utf8')

const files = (dir) => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? files(p) : [p] })

test('ProgressBar is the only bar element (role="progressbar") in src/client', () => {
  const with_ = files(join(root, 'src/client')).filter((p) => /\.tsx?$/.test(p) && /role[=:] ?["']progressbar["']/.test(readFileSync(p, 'utf8'))).map((p) => relative(root, p))
  assert.deepEqual(with_, ['src/client/ui/ProgressBar.tsx'])
  // and no copy of the old bars is left: the fill custom property is set only by ProgressBar among progress views
  for (const p of ['src/client/exports/Export.tsx', 'src/client/storage/JobProgress.tsx', 'src/client/storage/InitProgress.tsx', 'src/client/storage/Nav.tsx', 'src/client/machines/MachineImages.tsx', 'src/client/machines/parts.tsx']) {
    assert.match(src(p), /<ProgressBar /, `${p} draws ProgressBar`)
    assert.doesNotMatch(src(p), /jobBar|jobFill|jobsFill|imgBar\b|data-indeterminate/, `${p} keeps no bar of its own`)
  }
})

test('every machine job bar has its Stop: Add machine dialog, machine row, machine page, Images copy row, nav chip', () => {
  const parts = src('src/client/machines/parts.tsx')
  const progress = parts.slice(parts.indexOf('export function MachineProgress'), parts.indexOf('export function MachineJobBar'))
  assert.match(progress, /<ProgressBar percent=\{pct\} fill=\{fill\} muted=\{!!job\.stopping\}/)
  assert.match(progress, /<StopIcon label=\{t\('jobStopOf', \{ what: title \}\)\} blocked=\{blocked \? t\(blocked\) : null\} stopping=\{!!job\.stopping\}/)
  const bar = parts.slice(parts.indexOf('export function MachineJobBar'), parts.indexOf('export function StartReport'))
  assert.match(bar, /<ProgressBar [^\n]*\/>\n\s+<StopIcon /)
  assert.match(src('src/client/machines/Board.tsx'), /\{startingNow \? <MachineJobBar name=\{m\.name\} \/> : null\}/, 'the board row\'s state cell')
  assert.match(src('src/client/machines/MachineDetail.tsx'), /<MachineProgress name=\{m\.name\} failedAction=\{logLink\} quietError=/, 'the machine page header')
  assert.match(src('src/client/machines/AddMachineDialog.tsx'), /\{submitted && <MachineProgress name=\{submitted\} compact \/>\}/, 'the Add machine dialog')
  const images = src('src/client/machines/MachineImages.tsx')
  assert.match(images, /<ProgressBar className=\{css\.imgCopyBar\}[^\n]*\/>/)
  assert.match(images, /<StopIcon label=\{t\('imgCopyStop'/)
  // the nav chip: machine jobs come with their Stop
  assert.match(src('src/client/storage/StoragePage.tsx'), /stop: \{ label: mc\.t\('jobStopOf', \{ what: label \}\), blocked: blocked \? mc\.t\(blocked\) : null, stopping: !!j\.stopping, run: \(\) => stopMachineJob\(api, j\.id\) \}/)
  assert.match(src('src/client/storage/Nav.tsx'), /\.\.\.more,\n\s+\]/)
})

test('the Add machine dialog\'s Close is never disabled, and closing keeps the job', () => {
  const dialog = src('src/client/machines/AddMachineDialog.tsx')
  assert.match(dialog, /<DialogFrame wide onClose=\{onClose\} title=\{t\('addTitle'\)\} closeLabel/)
  assert.doesNotMatch(dialog, /<DialogFrame[^\n]*busy=|if \(!busy\) onClose\(\)/)
  const close = dialog.match(/<Button[^\n]*data-add-machine-close[^\n]*/)[0]
  assert.doesNotMatch(close, /disabled/)
  // the create is a host job: nothing in the dialog stops it when it closes
  assert.match(src('src/client/machines/controller.ts'), /return await runMachineJob\(api, 'create', name, input\)/)
  assert.doesNotMatch(dialog, /stopMachineJob|DELETE/)
})

test('no machine or Sandbox dialog blocks while its job runs', () => {
  const parts = src('src/client/machines/parts.tsx')
  // Start with this build, Stop and Force stop close once the host admitted the job
  for (const re of [/run\('start', \{ kind: 'start', name: m\.name, platform: m\.platform, background: true \}, \{ rethrow: true \}\)/, /run\('stop', \{ kind: 'stop', name: m\.name, background: true \}, \{ rethrow: true \}\)/, /run\('stop', \{ kind: 'stop', name: m\.name, force: true, background: true \}, \{ rethrow: true \}\)/]) assert.match(parts, re)
  assert.match(src('src/client/machines/controller.ts'), /background \? startMachineJob\(api, kind, name, input\) : runMachineJob\(api, kind, name, input\)/)
  // Remove machine and Delete Sandbox stay open to show the job, and close at any time
  const remove = parts.slice(parts.indexOf('function RemoveDialog'))
  assert.match(remove, /<ConfirmDialog\n\s+closable/)
  assert.match(remove, /\{removing \? <MachineProgress name=\{m\.name\} job=\{removing\} compact \/> : null\}/)
  assert.doesNotMatch(remove, /closeSandbox\(|removeStore\(/, 'what the machine holds is removed in the host job, not from the page')
  assert.match(src('src/client/machines/DeleteSandbox.tsx'), /<ConfirmDialog\n\s+\/\/ [^\n]*\n\s+closable/)
  const confirm = src('src/client/ui/ConfirmDialog.tsx')
  assert.match(confirm, /onClose=\{\(\) => \{ if \(!busy \|\| closable\) onClose\(\) \}\}/)
  assert.match(confirm, /disabled=\{busy && !closable\}/)
  // a Start inside a dialog shows the start job's bar and Stop
  assert.match(src('src/client/projects/setup/MachineTiles.tsx'), /\{busy === m && machines \? <MachineJobBar name=\{m\} \/> : null\}/)
})

const job = (over) => ({ id: 'm-1', kind: 'create', name: 'lima9', input: {}, started: 0, ended: null, step: 'queued', phases: [], progress: null, waiting: null, rev: 1, outcome: null, error: null, ...over })
const at = (...phases) => phases.map((phase, i) => ({ phase, at: i }))

test('steps, percent and the Stop\'s reason of a machine job', () => {
  assert.deepEqual(J.machineJobSteps(job({})), ['bundle', 'boot', 'worker'])
  assert.deepEqual(J.machineJobSteps(job({ kind: 'start', step: 'boot', phases: at('engine', 'bundle', 'boot') })), ['engine', 'bundle', 'boot', 'worker'], 'a lima start skips image; the Engine launch is a step once seen')
  assert.deepEqual(J.machineJobSteps(job({ kind: 'start', input: { restart: true } })), ['check', 'stop', 'bundle', 'image', 'boot', 'worker'])
  assert.deepEqual(J.machineJobSteps(job({ kind: 'load-image' })), ['inspect', 'export', 'send', 'unpack'], 'lock only once another copy holds the image')
  assert.deepEqual(J.machineJobPercent(job({})), { pct: 0, fill: 0 })
  assert.deepEqual(J.machineJobPercent(job({ step: 'boot', phases: at('bundle', 'boot') })), { pct: null, fill: 33 }, 'a boot sweeps inside its share')
  assert.deepEqual(J.machineJobPercent(job({ kind: 'load-image', step: 'send', phases: at('inspect', 'export', 'send'), progress: { phase: 'send', done: 50, total: 100 } })), { pct: 50, fill: 50 }, 'a copy is its bytes')
  assert.deepEqual(J.machineJobPercent(job({ kind: 'load-image', step: 'export', phases: at('inspect', 'export') })), { pct: null, fill: 0 })
  assert.deepEqual(J.machineJobPercent(job({ kind: 'load-image', step: 'unpack', phases: at('inspect', 'export', 'send', 'unpack') })), { pct: null, fill: 100 })
  assert.deepEqual(J.machineJobPercent(job({ ended: 5, outcome: 'succeeded' })), { pct: 100, fill: 100 })
  assert.equal(J.machineStopBlocked(job({ step: 'bundle' })), null)
  assert.equal(J.machineStopBlocked(job({ step: 'boot' })), 'jobStopBoot')
  assert.equal(J.machineStopBlocked(job({ step: 'worker' })), 'jobStopWorker')
  assert.equal(J.machineStopBlocked(job({ kind: 'remove', step: 'delete' })), 'jobStopPast')
  assert.equal(J.machineStopBlocked(job({ kind: 'load-image', step: 'send' })), null)
  assert.equal(J.machineStopBlocked(job({ kind: 'stop', step: 'stop', ended: 3 })), null, 'an ended job has no Stop')
  assert.equal(J.machineStopBlocked(job({ step: 'bundle', spawned: true, signalStop: false })), 'jobStopRunning', 'a CLI that dies from a SIGTERM: no Stop once it runs')
  assert.equal(J.machineStopBlocked(job({ step: 'bundle', spawned: true, signalStop: true })), null)
  assert.equal(J.machineStopBlocked(job({ step: 'queued', waiting: { lane: 'machines', running: 4 }, spawned: false, signalStop: false })), null, 'while it waits its turn it stops')
})

test('runMachineJob: admits, follows the job\'s events, answers a succeeded or stopped end and throws a refusal', async () => {
  const listeners = new Map()
  const posts = []
  let answer
  const api = {
    connected: () => true,
    onEvent: (type, fn) => { listeners.set(type, fn); return () => listeners.delete(type) },
    call: async (method, path, body) => { if (method === 'POST') { posts.push(body); return { job: answer } } return { jobs: [] } },
  }
  const emit = (j) => listeners.get('machine-job')?.({ type: 'machine-job', data: { type: 'machine-job', job: j } })
  answer = job({ id: 'm-a' })
  const run = J.runMachineJob(api, 'create', 'lima9', { platform: 'lima' })
  await new Promise((r) => setImmediate(r))
  emit(job({ id: 'm-a', step: 'bundle', rev: 2 }))
  emit(job({ id: 'm-a', step: 'stopped', outcome: 'stopped', ended: 9, rev: 3 }))
  assert.equal((await run).outcome, 'stopped')
  assert.deepEqual(posts, [{ kind: 'create', name: 'lima9', input: { platform: 'lima' } }])
  answer = job({ id: 'm-b', kind: 'remove' })
  const refused = J.runMachineJob(api, 'remove', 'lima9')
  await new Promise((r) => setImmediate(r))
  emit(job({ id: 'm-b', kind: 'remove', step: 'failed', outcome: 'failed', ended: 9, rev: 2, error: { code: 'InUse', message: 'Sandboxes are on it', fix: 'layerfs sandbox remove s1' } }))
  await assert.rejects(refused, (e) => e.code === 'InUse' && e.fix === 'layerfs sandbox remove s1' && e.status === 409)
  // an older copy never replaces a newer one
  answer = job({ id: 'm-c', kind: 'stop', rev: 1 })
  const late = J.runMachineJob(api, 'stop', 'lima9')
  await new Promise((r) => setImmediate(r))
  emit(job({ id: 'm-c', kind: 'stop', step: 'done', outcome: 'succeeded', ended: 9, rev: 4 }))
  assert.equal((await late).outcome, 'succeeded')
})
