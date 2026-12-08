#!/usr/bin/env node
// Regenerates test/fixtures/doctor-examples.json from REAL LayerFS answers
// (dsh-layerfs#76): it builds a throwaway home with the given CLI, puts it in
// each scenario, and records what `home get --with tree`, the `<kind> tree`,
// `<family> doctor` and `store|project verify` calls answer, progress lines
// included.
//
//   DOCTOR_CAPTURE_CLI=<layerfs of a build with tree, doctor and verify> \
//     node test/fixtures/doctor-capture.mjs <new empty folder> [out.json]
//
// The folder becomes the home's LAYERFS_ROOT (never ~/.layerfs). The script
// kills only daemons whose command line names that folder, and leaves the
// folder for you to remove. Paths in the answers are rewritten to /capture
// (the folder), /runtime (the CLI's runtime) and /Users/me (your home folder).
//
// What no CLI call can reproduce on one host without a Docker machine (a
// warning, a remedy of each safety, the other not_checked reasons, a Verify
// problem list longer than it shows) is in `derived`: each entry is a real
// answer above with the named change, shaped as LayerFS 27dcb85dc6 builds it
// (control/crates/layerfs-inspect/src/doctor/{answer,remedy}.rs and
// probe/store/mount_holders.rs). Tests say which they use.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import '../support/env.mjs' // LAYERFS_AUTHOR for every captured call
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const cli = process.env.DOCTOR_CAPTURE_CLI
const root = process.argv[2] && resolve(process.argv[2])
const out = resolve(process.argv[3] ?? fileURLToPath(new URL('./doctor-examples.json', import.meta.url)))
if (!cli || !root) { process.stderr.write('usage: DOCTOR_CAPTURE_CLI=<layerfs> node doctor-capture.mjs <new empty folder> [out.json]\n'); process.exit(2) }
if (resolve(root).startsWith(join(homedir(), '.layerfs'))) { process.stderr.write('refused: never capture in ~/.layerfs\n'); process.exit(2) }
if (existsSync(root) && readdirSync(root).length) { process.stderr.write(`refused: ${root} is not empty\n`); process.exit(2) }
mkdirSync(root, { recursive: true })
const env = { ...process.env, LAYERFS_ROOT: root }
delete env.LAYERFS_LOGS_TAG

/** One call: its answer (stdout JSON) and progress lines (stderr JSON). */
function call(...argv) {
  const r = spawnSync(cli, [...argv, '--json'], { env, encoding: 'utf8', maxBuffer: 1 << 28 })
  const lines = (r.stderr ?? '').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l) } catch { return l } })
  if (r.status !== 0) throw new Error(`layerfs ${argv.join(' ')} exited ${r.status}: ${r.stderr}`)
  return { answer: JSON.parse(r.stdout), progress: lines }
}
const answer = (...argv) => call(...argv).answer
/** A call stopped by SIGTERM after `ms`, as the host's Stop and Cancel end one: its partial answer. */
function stopped(argv, ms) {
  return new Promise((done, fail) => {
    const child = spawn(cli, [...argv, '--json'], { env })
    let stdout = '', stderr = ''
    child.stdout.on('data', (d) => { stdout += d })
    child.stderr.on('data', (d) => { stderr += d })
    const timer = setTimeout(() => child.kill('SIGTERM'), ms)
    child.on('error', fail)
    child.on('close', (code) => {
      clearTimeout(timer)
      try { done({ code, answer: JSON.parse(stdout), progress: stderr.split('\n').filter(Boolean).map((l) => JSON.parse(l)) }) } catch (error) { fail(error) }
    })
  })
}
/** Retries `stopped` with growing delays until the answer says `cancelled`. */
async function cancelled(argv) {
  for (const ms of [20, 40, 80, 160, 320, 480, 640]) {
    const got = await stopped(argv, ms)
    if (JSON.stringify(got.answer).includes('"cancelled"')) return { ...got, after_ms: ms }
  }
  throw new Error(`${argv.join(' ')} finished before every stop`)
}

const seed = (name, files) => {
  const dir = join(root, 'seed', name)
  for (const [path, text] of Object.entries(files)) { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), text) }
  return dir
}

const examples = {}
const record = (name, value) => { examples[name] = value }

// ---------------------------------------------------------------- healthy: a sqlite Store, two projects, one host mount
answer('home', 'init')
const small = seed('small', { 'readme.txt': 'hello\n', 'src/x.py': 'x = 1\n' })
answer('store', 'create', 'local')
answer('project', 'init', 'local/shop', small)
answer('project', 'init', 'local/notes', small)
answer('branch', 'fork', 'local/shop', 'work', 'main')
const mountpoint = join(root, 'mnt', 'shop')
mkdirSync(mountpoint, { recursive: true })
answer('workspace', 'mount', 'local/shop', 'work', '--host', '--path', mountpoint, '--name', 'shop')

record('home.get.tree', answer('home', 'get', '--with', 'tree', '--detail'))
record('machine.tree.macos-host', answer('machine', 'tree', 'macos-host', '--full', '--detail'))
record('machine.tree.docker', answer('machine', 'tree', 'docker', '--full', '--detail'))
record('sandbox.tree.host', answer('sandbox', 'tree', 'host', '--full', '--detail'))
record('store.tree.local', answer('store', 'tree', 'local', '--full', '--detail'))
record('home.doctor.healthy', call('home', 'doctor', '--full', '--detail', '--progress'))
record('machine.doctor.docker', call('machine', 'doctor', 'docker', '--full', '--detail', '--progress'))
record('store.doctor.local', call('store', 'doctor', 'local', '--full', '--detail', '--progress'))
record('sandbox.doctor.host', call('sandbox', 'doctor', 'host', '--full', '--detail', '--progress'))
record('workspace.doctor.host:shop', call('workspace', 'doctor', 'host:shop', '--detail', '--progress'))
record('project.doctor.local/shop', call('project', 'doctor', 'local/shop', '--detail', '--progress'))
record('store.verify.local', call('store', 'verify', 'local', '--progress'))
record('project.verify.local/shop', call('project', 'verify', 'local/shop', '--progress'))

// ---------------------------------------------------------------- a Store whose file is gone: an error that blocks its projects
answer('store', 'create', 'gone')
answer('project', 'init', 'gone/app', small)
execFileSync('mv', [join(root, 'home', 'store', 'gone', 'store.sqlite'), join(root, 'home', 'store', 'gone', 'store.sqlite.moved')])
record('store.doctor.gone', call('store', 'doctor', 'gone', '--full', '--detail', '--progress'))
record('store.verify.gone', call('store', 'verify', 'gone', '--progress'))

// ---------------------------------------------------------------- more than 20 projects: the list is cut and counted
const tiny = seed('tiny', { 't.txt': 't\n' })
for (let i = 1; i <= 23; i++) answer('project', 'init', `local/p${String(i).padStart(2, '0')}`, tiny)
record('store.tree.local.many', answer('store', 'tree', 'local', '--full', '--detail'))

// ---------------------------------------------------------------- a large Store: Verify and a full doctor stopped part way
const many = {}
for (let i = 0; i < 40_000; i++) many[`d${String(Math.floor(i / 400)).padStart(3, '0')}/f${String(i).padStart(5, '0')}.txt`] = `file ${i} ${'x'.repeat(i % 97)}\n`
answer('store', 'create', 'big')
answer('project', 'init', 'big/many', seed('big', many))
record('store.verify.big.cancelled', await cancelled(['store', 'verify', 'big', '--progress']))

// ---------------------------------------------------------------- the host Sandbox's daemon killed: an error with no proven remedy, its Workspace blocked
execFileSync('pkill', ['-9', '-f', join(root, 'home', 'machine')], { stdio: 'ignore' })
spawnSync('umount', ['-f', mountpoint], { stdio: 'ignore' })
record('home.doctor.daemon-down', call('home', 'doctor', '--full', '--detail', '--progress'))
record('sandbox.doctor.host.daemon-down', call('sandbox', 'doctor', 'host', '--full', '--detail', '--progress'))
record('home.doctor.cancelled', await cancelled(['home', 'doctor', '--full', '--detail', '--progress']))

// ---------------------------------------------------------------- the call table and identity the host discovers
const help = answer('help')
const version = answer('--version')
// the rows the host's discovery requires (src/host/layerfs/cli.ts REQUIRED_CALLS) and the ones the Doctor page sends
const NEEDED = new Set([
  'project.init', 'project.list', 'project.get', 'project.export', 'branch.fork', 'branch.list', 'commit.list', 'commit.diff',
  'file.read', 'file.list', 'file.apply', 'sandbox.create', 'sandbox.list', 'sandbox.get', 'sandbox.remove',
  'workspace.mount', 'workspace.commit', 'workspace.status', 'workspace.unmount', 'workspace.exec', 'workspace.cancel',
  'store.list', 'store.get', 'store.create', 'home.get', 'home.init', 'home.log', 'home.clear_log', 'machine.list', 'machine.get', 'home.move',
  'home.doctor', 'machine.doctor', 'machine.tree', 'store.doctor', 'store.tree', 'store.verify', 'store.repair_mount_holders',
  'sandbox.doctor', 'sandbox.tree', 'workspace.doctor', 'project.doctor', 'project.verify', 'backup.doctor',
])
record('help', { ...help, calls: help.calls.filter((c) => NEEDED.has(`${c.family}.${c.call}`)) })
record('version', version)

// ---------------------------------------------------------------- derived (see the header)
const clone = (v) => JSON.parse(JSON.stringify(v))
const derived = {}
{
  // a warning: the healthy home with macos-host's data disk under 2 GiB (machine.disk, D10)
  const a = clone(examples['home.doctor.healthy'].answer)
  const host = a.machines.find((m) => m.machine === 'macos-host')
  Object.assign(host, { status: 'warning', check: 'machine.disk', message: 'its data disk has 1.4 GiB free, under 2 GiB', evidence: { free_bytes: 1503238553, path: '/capture/home' }, remedy: null, no_fix_reason: 'no call frees disk space for you: remove what you no longer need' })
  host.rollup = { ...host.rollup, status: 'warning', ok: host.rollup.ok - 1, warning: 1 }
  a.rollup = { ...a.rollup, status: a.rollup.status === 'not_checked' ? 'not_checked' : 'warning', ok: a.rollup.ok - 1, warning: 1 }
  derived['home.doctor.warning'] = { from: 'home.doctor.healthy', change: 'macos-host: machine.disk warning', answer: a }
}
{
  // the #748 remedy as mount_holders.rs builds it: settle then release of one dead holder (disruptive)
  const op = '0d849bddff808574173d45e9fbd1417e'
  const step = (action) => ({
    call: 'store.repair-mount-holders',
    args: { project: 'local/shop', branch: 'work', action, op, expect_dead: true },
    argv: ['store', 'repair-mount-holders', 'local/shop', 'work', action, '--op', op, '--expect-dead'],
    safety: 'disruptive',
  })
  const remedy = {
    id: 'store.mount_holders.settle_release', steps: [step('settle'), step('release')], safety: 'disruptive',
    impact: 'ends the Store\'s mount admission of 1 holder(s) left by Sandbox sb: nothing mounts through them, and the Branch they hold can then be removed and the Store compacted',
    proven_by: 'tests/standalone/doctor_remedy_proofs.rs::store_mount_holders_settle_release',
  }
  const store = (r, extra = {}) => {
    const a = clone(examples['store.doctor.local'].answer)
    Object.assign(a, {
      status: 'error', check: 'store.mount_holders',
      message: `mount holder ${op} of Sandbox sb on dev (project shop, Branch work) is dead: no Sandbox of this home holds it, and it keeps the Branch from removal and the Store from compaction`,
      evidence: { holders: [{ operation: op, sandbox: 'sb', machine: 'dev', project: 'shop', branch: 'work', status: 'live', liveness: 'dead' }], holder_count: 1 },
      remedy: r, ...extra,
    })
    a.rollup = { ...a.rollup, status: 'error', ok: a.rollup.ok - 1, error: 1 }
    return a
  }
  derived['store.doctor.remedy.disruptive'] = { from: 'store.doctor.local', change: 'store.mount_holders error with its proven remedy (mount_holders.rs remedy())', answer: store(remedy) }
  // the other safety words: no remedy of LayerFS 27dcb85dc6 is proven at them yet, so they are the same finding with that step's safety
  const preview = { call: 'store.repair-mount-holders', args: { project: 'local/shop', branch: 'work', action: 'preview' }, argv: ['store', 'repair-mount-holders', 'local/shop', 'work', 'preview'], safety: 'read' }
  derived['store.doctor.remedy.read'] = { from: 'store.doctor.local', change: 'a one-step read remedy', answer: store({ ...remedy, id: 'test.read', steps: [preview], safety: 'read', impact: 'changes nothing' }) }
  derived['store.doctor.remedy.safe'] = { from: 'store.doctor.local', change: 'a one-step safe remedy', answer: store({ ...remedy, id: 'test.safe', steps: [{ ...step('settle'), safety: 'safe' }], safety: 'safe', impact: 'records the holder as settled; nothing is interrupted' }) }
  derived['store.doctor.remedy.destructive'] = {
    from: 'store.doctor.local', change: 'a destructive remedy as home/records.rs Finding::candidate shapes it (sandbox remove)',
    answer: store({ id: 'test.destructive', steps: [{ call: 'sandbox.remove', args: { sandbox: 'sb' }, argv: ['sandbox', 'remove', 'sb'], safety: 'destructive' }], safety: 'destructive', impact: 'removes sandbox sb and what it holds', proven_by: 'test' }),
  }
}
{
  // not_checked for each reason the doctor gives without a blocker (answer.rs `unchecked`)
  for (const reason of ['timeout', 'busy', 'lost', 'incomplete']) {
    const a = clone(examples['store.doctor.local'].answer)
    const project = a.projects[1]
    for (const k of Object.keys(project)) if (!['project', 'id', 'store'].includes(k)) delete project[k]
    Object.assign(project, { status: 'not_checked', reason })
    a.rollup = { ...a.rollup, status: 'not_checked', ok: a.rollup.ok - 1, not_checked: 1 }
    derived[`store.doctor.not_checked.${reason}`] = { from: 'store.doctor.local', change: `local/shop not_checked with reason ${reason}`, answer: a }
  }
}
{
  // a Verify that found content problems, more than it lists (§3.3: the first 64 in detail, then problems_count)
  const a = clone(examples['store.verify.local'].answer)
  a.status = 'error'
  a.layers = a.layers.map((l) => (l.layer === 'content' ? { layer: 'content', status: 'error', problems: 3 } : l))
  a.problems = [
    { layer: 'content', check: 'store.objects.delta', object: 'b3f1a07c9e', message: 'delta base missing', reached_by: [{ project: 'local/shop', branch: 'main' }, { project: 'local/shop', branch: 'work' }], reached_by_count: 2 },
    { layer: 'content', check: 'store.objects.read', object: '9e04d11a2b', message: 'object cannot be read', reached_by: [], live: false },
  ]
  a.problems_count = 3
  derived['store.verify.problems'] = { from: 'store.verify.local', change: 'two content problems listed of three', answer: a }
}
record('derived', derived)

// ---------------------------------------------------------------- paths out, then write
let text = JSON.stringify({
  _: 'Real LayerFS answers for the Doctor page (dsh-layerfs#76), regenerated by test/fixtures/doctor-capture.mjs. `derived` holds the scenarios no CLI call reproduces on one host; each names the real answer it changes.',
  layerfs: { version: version.version, commit: version.commit },
  examples,
}, null, 1)
const runtime = dirname(dirname(resolve(cli)))
for (const [from, to] of [[root, '/capture'], [runtime, '/runtime'], [homedir(), '/Users/me']]) text = text.split(from).join(to)
writeFileSync(out, `${text}\n`)
process.stderr.write(`wrote ${out}; remove ${root} when done (its daemons end on their own about 60 s after the last unmount)\n`)
