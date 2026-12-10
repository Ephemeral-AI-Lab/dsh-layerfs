// The two homes (docs/specs/homes.md, placed by docs/specs/layerfs-folder.md):
// the LayerFS home (found in the LayerFS folder, LayerFS's root: LAYERFS_ROOT)
// holds LayerFS's records and secrets (secret/); the LayerFS folder's dsh/ holds
// dsh-layerfs's own state. Builds live beside their CLI (layerfs/build.ts); dsh
// never installs into or cleans the home's legacy runtime/<id>/ folders.
//   node --test test/homes.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync as realpath, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
// Inside the checkout, so the external DSH packages resolve from node_modules.
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-homes-'))
await build({
  stdin: {
    contents: "export * from './src/host/layerfs/build.ts'\nexport { LayerfsService } from './src/host/service.ts'\nexport { Context } from '@deepseek-ai/cordis'\n",
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  external: ['@deepseek-ai/*'],
  outfile: join(out, 'homes.mjs'),
  absWorkingDir: root,
  target: 'node24',
  logLevel: 'warning',
})
const H = await import(pathToFileURL(join(out, 'homes.mjs')).href)

/** A scratch folder with a fake CLI, daemon and bundle. */
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-homes-'))
  const src = join(dir, 'src')
  mkdirSync(join(src, 'bundle', 'linux-aarch64'), { recursive: true })
  writeFileSync(join(src, 'layerfs'), '#!/bin/sh\necho cli-1\n', { mode: 0o755 })
  writeFileSync(join(src, 'layerfs-daemon'), 'daemon-1', { mode: 0o755 })
  writeFileSync(join(src, 'bundle', 'linux-aarch64', 'bundle.json'), JSON.stringify({ hash: 'h1' }))
  writeFileSync(join(src, 'bundle', 'linux-aarch64', 'worker'), 'w')
  return { dir, src, home: join(dir, 'home'), done: () => rmSync(dir, { recursive: true, force: true }) }
}

/** A legacy runtime folder `<home>/runtime/<id>/` as older dsh versions made it (a build folder). */
function legacy(home, id, src) {
  const dir = join(home, 'runtime', id)
  mkdirSync(join(dir, 'bin'), { recursive: true })
  writeFileSync(join(dir, 'bin', 'layerfs'), readFileSync(join(src, 'layerfs')), { mode: 0o755 })
  writeFileSync(join(dir, 'bin', 'layerfs-daemon'), 'daemon-1', { mode: 0o755 })
  mkdirSync(join(dir, 'bundle', 'linux-aarch64'), { recursive: true })
  writeFileSync(join(dir, 'bundle', 'linux-aarch64', 'bundle.json'), '{}')
  return { id, dir, cli: join(dir, 'bin', 'layerfs'), daemon: join(dir, 'bin', 'layerfs-daemon'), bundle: join(dir, 'bundle', 'linux-aarch64') }
}

test('one root, one build: dsh has no runtime install, cleanup or pin lease any more', () => {
  for (const gone of ['installRuntime', 'cleanRuntimes', 'planRuntimeCleanup', 'leasePin', 'leased', 'runningCommands', 'runtimeId', 'KEEP_NEWEST']) assert.equal(H[gone], undefined, gone)
  const service = readFileSync(join(root, 'src', 'host', 'service.ts'), 'utf8')
  assert.doesNotMatch(service, /installRuntime|cleanRuntimes|leasePin|machine\.update|ensureHostDaemon/)
})

test('build folder: the daemon and the bundle beside the CLI, links resolved (as LayerFS finds them)', () => {
  const f = fixture()
  try {
    const build = join(f.dir, 'b1')
    mkdirSync(join(build, 'bin'), { recursive: true })
    writeFileSync(join(build, 'bin', 'layerfs'), '#!/bin/sh\n', { mode: 0o755 })
    writeFileSync(join(build, 'bin', 'layerfs-daemon'), 'd', { mode: 0o755 })
    mkdirSync(join(build, 'bundle', 'linux-aarch64'), { recursive: true })
    writeFileSync(join(build, 'bundle', 'linux-aarch64', 'bundle.json'), '{}')
    const real = H.buildOf(join(build, 'bin', 'layerfs'), 'arm64')
    assert.deepEqual(real, { folder: realpath(build), daemon: join(realpath(build), 'bin', 'layerfs-daemon'), bundle: join(realpath(build), 'bundle', 'linux-aarch64') })
    assert.equal(H.buildOf(join(build, 'bin', 'layerfs'), 'x64').bundle, join(realpath(build), 'bundle', 'linux-x86_64'))
    // ~/.local/bin/layerfs -> <build>/bin/layerfs: the build is the link's target's
    mkdirSync(join(f.dir, 'local', 'bin'), { recursive: true })
    symlinkSync(join(build, 'bin', 'layerfs'), join(f.dir, 'local', 'bin', 'layerfs'))
    assert.deepEqual(H.buildOf(join(f.dir, 'local', 'bin', 'layerfs'), 'arm64'), real)
    // what Settings -> Runtime takes: the CLI, the build folder, or its bin folder, saved as the real file; never a relative path
    const cli = realpath(join(build, 'bin', 'layerfs'))
    assert.equal(H.cliOfChoice(join(build, 'bin', 'layerfs')), cli)
    assert.equal(H.cliOfChoice(build), cli)
    assert.equal(H.cliOfChoice(join(build, 'bin')), cli)
    // F3: a link (~/.local/bin/layerfs) is saved as its target, so a later relink never leaves a stale identity
    assert.equal(H.cliOfChoice(join(f.dir, 'local', 'bin', 'layerfs')), cli)
    assert.equal(H.cliOfChoice('b1/bin/layerfs'), null)
    assert.equal(H.cliOfChoice(join(f.dir, 'absent')), null)
    assert.equal(H.cliOfChoice(f.dir), null)
    // F4: a CLI whose folder is not `bin` (…/target/release/layerfs) is not in a build folder: refused
    mkdirSync(join(f.dir, 'target', 'release'), { recursive: true })
    writeFileSync(join(f.dir, 'target', 'release', 'layerfs'), '#!/bin/sh\n', { mode: 0o755 })
    assert.equal(H.cliOfChoice(join(f.dir, 'target', 'release', 'layerfs')), null)
    assert.equal(H.cliOfChoice(join(f.src, 'layerfs')), null)
    assert.match(H.NOT_A_BUILD, /bin\/layerfs, bin\/layerfs-daemon, bundle\/linux-<arch>/)
    assert.deepEqual(H.presentPieces(join(build, 'bin', 'layerfs'), 'darwin'), { daemon: join(realpath(build), 'bin', 'layerfs-daemon'), bundle: process.arch === 'arm64' ? join(realpath(build), 'bundle', 'linux-aarch64') : null })
    assert.equal(H.presentPieces(join(build, 'bin', 'layerfs'), 'linux').daemon, null, 'the host daemon is macOS only')
  } finally { f.done() }
})

test('the saved pin is runtime.json `{cli}` only: no legacy `runtime` id, no PATH, no home/runtime folder; daemon and bundle beside the CLI', () => {
  const f = fixture()
  const keys = ['DSH_HOME', 'LAYERFS_ROOT', 'DSH_LAYERFS_CLI', 'DSH_LAYERFS_DAEMON', 'DSH_LAYERFS_BUNDLE', 'LAYERFS_BUNDLE', 'DSH_LAYERFS_FOLDER', 'DSH_LAYERFS_STATE']
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]))
  try {
    for (const k of keys) delete process.env[k]
    process.env.DSH_HOME = join(f.dir, 'dsh')
    const folder = join(f.dir, 'folder'), home = join(folder, 'home')
    process.env.DSH_LAYERFS_FOLDER = folder
    const a = legacy(home, '2.0.0-aaaaaaaaaaaa', f.src)
    mkdirSync(join(folder, 'dsh'), { recursive: true })
    // an old save by id is not read: no runtime, said plainly
    writeFileSync(join(folder, 'dsh', 'runtime.json'), JSON.stringify({ runtime: a.id }))
    const before = new H.LayerfsService(new H.Context(), {})
    assert.deepEqual([before.cli, before['pin'].source], [null, 'none'])
    // runtime.json {cli}: that CLI, the daemon and bundle beside it
    writeFileSync(join(folder, 'dsh', 'runtime.json'), JSON.stringify({ cli: join(f.src, 'layerfs'), runtime: a.id }))
    const now = new H.LayerfsService(new H.Context(), {})
    assert.equal(now.cli, join(f.src, 'layerfs'))
    assert.equal(now['pin'].source, 'settings')
    assert.equal(now.bundle, join(realpath(f.dir), 'bundle', `linux-${H.linuxArch()}`), 'the bundle beside the CLI (<dir of the CLI>/../bundle/linux-<arch>)')
    // the environment's daemon and bundle pins are gone: only the CLI counts
    process.env.DSH_LAYERFS_BUNDLE = '/elsewhere/bundle'; process.env.LAYERFS_BUNDLE = '/elsewhere/bundle'; process.env.DSH_LAYERFS_DAEMON = '/elsewhere/daemon'
    const env = new H.LayerfsService(new H.Context(), {})
    assert.notEqual(env.bundle, '/elsewhere/bundle')
    assert.notEqual(env.daemon, '/elsewhere/daemon')
    // nothing in dsh lists, picks or cleans home/runtime/<id>
    for (const gone of ['installedRuntimes', 'runtimePieces', 'runtimeRoot', 'pathCli']) assert.equal(H[gone], undefined, gone)
    assert.equal(existsSync(join(root, 'src', 'host', 'layerfs', 'runtime-home.ts')), false)
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v }
    f.done()
  }
})

test('the setup modal\'s folder tree: each home\'s listed folders with counts and first names; open takes listed names only', () => {
  const f = fixture()
  const keys = ['DSH_HOME', 'LAYERFS_ROOT', 'DSH_LAYERFS_CLI', 'DSH_LAYERFS_SESSION_HOME', 'DSH_LAYERFS_SECRETS', 'DSH_LAYERFS_FOLDER', 'DSH_LAYERFS_STATE']
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]))
  try {
    for (const k of keys) delete process.env[k]
    process.env.DSH_HOME = join(f.dir, 'dsh')
    const folder = join(f.dir, 'folder')
    process.env.DSH_LAYERFS_FOLDER = folder
    for (const m of ['lima1', 'docker', 'macos-host']) mkdirSync(join(folder, 'home', 'machine', m), { recursive: true })
    for (let i = 0; i < 8; i++) mkdirSync(join(folder, 'home', 'store', `s${i}`), { recursive: true })
    mkdirSync(join(folder, 'home', 'secret'), { recursive: true })
    // bucket records: backups are turned off, so the folder is neither listed nor opened (it stays as it is)
    mkdirSync(join(folder, 'home', 'backup', 'r2'), { recursive: true })
    writeFileSync(join(folder, 'home', 'store', '.hidden'), '')
    mkdirSync(join(folder, 'dsh', 'scratch', 'a'), { recursive: true })
    const s = new H.LayerfsService(new H.Context(), {})
    const c = s.folderContents()
    // only listed folders that are there, in the list's order; dotfiles, secret/ and backup/ left out; six names at most
    assert.deepEqual(c.home.map((e) => e.name), ['store', 'machine'])
    assert.deepEqual(c.home[0], { name: 'store', count: 8, names: ['s0', 's1', 's2', 's3', 's4', 's5'] })
    assert.deepEqual(c.home[1], { name: 'machine', count: 3, names: ['docker', 'lima1', 'macos-host'] })
    assert.deepEqual(c.dsh.map((e) => e.name), ['scratch'])
    // a name outside the list, or a path, is refused before anything runs
    for (const [which, part] of [['home', 'secret'], ['home', 'backup'], ['home', '../dsh'], ['dsh', 'store'], ['folder', 'store'], ['home', '/etc']]) {
      assert.throws(() => s.openFolder(which, part), (e) => e.code === 'InvalidInput', `${which}/${part}`)
    }
    // a listed folder that is not there yet
    assert.throws(() => s.openFolder('home', 'log'), (e) => e.code === 'NotFound')
    assert.ok(existsSync(join(folder, 'home', 'backup', 'r2')), 'the bucket records stay')
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v }
    f.done()
  }
})

test('service defaults: the LayerFS home is <folder>/home (or the folder itself while it holds layerfs.json) and apart from DSH_HOME; secrets in <home>/secret; plugin state in <folder>/dsh', () => {
  const f = fixture()
  const keys = ['DSH_HOME', 'LAYERFS_ROOT', 'DSH_LAYERFS_CLI', 'DSH_LAYERFS_SESSION_HOME', 'DSH_LAYERFS_SECRETS', 'DSH_LAYERFS_FOLDER', 'DSH_LAYERFS_STATE', 'PATH']
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]))
  try {
    for (const k of keys) delete process.env[k]
    process.env.DSH_HOME = join(f.dir, 'dsh')
    // no `layerfs` on PATH (never the machine's own)
    process.env.PATH = join(f.dir, 'empty-bin')
    // never the real ~/.layerfs: the folder is a temp one (docs/specs/layerfs-folder.md §3)
    const folder = join(f.dir, 'folder'), home = join(folder, 'home')
    process.env.DSH_LAYERFS_FOLDER = folder
    const s = new H.LayerfsService(new H.Context(), {})
    assert.equal(s.home, home)
    assert.ok(!s.home.startsWith(process.env.DSH_HOME))
    assert.equal(s.folder, folder)
    assert.equal(s.state, join(folder, 'dsh'))
    assert.equal(s.secrets, join(home, 'secret'))
    assert.equal(s.projectSessionHome, join(folder, 'dsh', 'sessions'))
    assert.equal(s.outputs, join(folder, 'dsh', 'trace', 'outputs'))
    assert.equal(JSON.parse(readFileSync(join(folder, 'dsh', 'dsh.json'), 'utf8')).owner, join(f.dir, 'dsh'))
    assert.equal(s.cli, null)
    // nothing configured: no runtime (a legacy runtime folder or a `layerfs` on PATH is never picked)
    legacy(home, '2.0.0-aaaaaaaaaaaa', f.src)
    const bin = join(f.dir, 'local-bin')
    mkdirSync(bin, { recursive: true })
    symlinkSync(join(f.src, 'layerfs'), join(bin, 'layerfs'))
    process.env.PATH = bin
    const t = new H.LayerfsService(new H.Context(), {})
    assert.deepEqual([t.cli, t['pin'].source], [null, 'none'])
    // an explicit pin still wins
    const u = new H.LayerfsService(new H.Context(), { cli: join(f.src, 'layerfs') })
    assert.equal(u.cli, join(f.src, 'layerfs'))
    // a home made before the root layout: the folder itself while it holds layerfs.json
    writeFileSync(join(folder, 'layerfs.json'), '{}')
    assert.equal(new H.LayerfsService(new H.Context(), {}).home, folder)
    // LAYERFS_ROOT names the folder when DSH_LAYERFS_FOLDER does not
    const other = join(f.dir, 'other')
    delete process.env.DSH_LAYERFS_FOLDER
    process.env.LAYERFS_ROOT = other
    const w = new H.LayerfsService(new H.Context(), {})
    assert.deepEqual([w.folder, w.home], [other, join(other, 'home')])
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v }
    f.done()
  }
})

test.after(() => rmSync(out, { recursive: true, force: true }))
