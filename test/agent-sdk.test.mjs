// The LayerFS Node SDK agents import as $DSH_LAYERFS_SDK (src/host/layerfs/agent-sdk.ts):
// finding an installed SDK by commit, the generated module's families and call shapes,
// receipt tags passed as `log_tag` (LayerFS writes the call log line), output records,
// and no output for arguments the SDK refuses before calling.
// A stub @layerfs/node stands in for the real one (no addon needed); test/agent-sdk-live
// runs the installed SDK when one is present.
//   node --test test/agent-sdk.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const root = mkdtempSync(join(tmpdir(), 'dsh-agent-sdk-'))
await build({ stdin: { contents: "export * from './src/host/layerfs/agent-sdk.ts'", resolveDir: process.cwd(), loader: 'ts' }, outfile: join(root, 'sdk.mjs'), bundle: true, platform: 'node', format: 'esm', target: 'node24' })
const S = await import(pathToFileURL(join(root, 'sdk.mjs')))
const commit = 'b'.repeat(40), head = '12' + 'c'.repeat(64)

// A stub of @layerfs/node: the same table shape, a client whose calls record what they got.
const STUB = `
export class LayerFSError extends Error { constructor(code, message, detail) { super(message); this.name = 'LayerFSError'; this.code = code; this.detail = detail } }
export const table = [
  { family: 'file', call: 'read', args: [{ name: 'project', kind: 'project' }, { name: 'branch', kind: 'name' }, { name: 'path', kind: 'text' }, { name: 'commit', kind: 'name', optional: true }], options: [{ name: 'start_line', kind: 'int' }] },
  { family: 'file', call: 'write', args: [{ name: 'project', kind: 'project' }, { name: 'branch', kind: 'name' }, { name: 'path', kind: 'text' }, { name: 'content', kind: 'content' }], options: [{ name: 'message', kind: 'text' }] },
  { family: 'workspace', call: 'exec', args: [{ name: 'ws', kind: 'text' }, { name: 'command', kind: 'text' }], options: [{ name: 'stream', kind: 'bool' }, { name: 'stdout', kind: 'function' }] },
  { family: 'store', call: 'remove', args: [{ name: 'name', kind: 'name' }], options: [] },
];
export const seen = globalThis.__seen = [];
let closed = 0;
export function close() { closed++; globalThis.__closed = closed; return 1 }
export function client(options = {}) {
  // as @layerfs/node since LAYERFS_ROOT: a root, never a home
  if ('home' in options) throw new LayerFSError('InvalidInput', 'client: unknown option "home"; name the root', null);
  const { root } = options;
  const made = {};
  for (const spec of table) (made[spec.family] ??= {})[spec.call] = async (...given) => {
    seen.push({ call: spec.family + '.' + spec.call, given, root, env: { root: process.env.LAYERFS_ROOT, home: process.env.LAYERFS_HOME ?? null, addon: process.env.LAYERFS_NATIVE, caller: process.env.LAYERFS_CALLER ?? null, author: process.env.LAYERFS_AUTHOR ?? null, build: process.env.LAYERFS_BUILD ?? null, bundle: process.env.LAYERFS_BUNDLE ?? null } });
    const options = given.at(-1) && typeof given.at(-1) === 'object' ? given.at(-1) : {};
    for (const key of Object.keys(options)) if (!['start_line', 'message', 'stream', 'stdout', 'log_tag'].includes(key)) throw new LayerFSError('InvalidInput', spec.family + '.' + spec.call + ': unknown option "' + key + '"', null);
    if (given[2] === '/missing') throw new LayerFSError('NoSuchPath', '/missing does not exist', { path: '/missing' });
    if (spec.call === 'write') return { commit: '${head}' };
    if (spec.call === 'exec') return { exit_code: 3, stdout: 'out', stderr: '' };
    return { kind: 'ok', text: 'hi' };
  };
  return made;
}`

function install(dir, at = commit, dirty = false) {
  mkdirSync(join(dir, 'api', 'node', 'src'), { recursive: true })
  writeFileSync(join(dir, 'api', 'node', 'package.json'), '{"type":"module"}')
  writeFileSync(join(dir, 'api', 'node', 'src', 'index.js'), STUB)
  writeFileSync(join(dir, 'layerfs.node'), '')
  writeFileSync(join(dir, 'sdk.json'), JSON.stringify({ commit: at, dirty }))
  return dir
}

/** Run a script against a generated module in a child process (fresh env); answer its JSON stdout. */
function run(file, script, env = {}) {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `const m = await import(${JSON.stringify(pathToFileURL(file).href)}); ${script}`], { encoding: 'utf8', env: { PATH: process.env.PATH, ...env } })
  assert.equal(r.status, 0, r.stderr)
  return r.stdout.trim() ? JSON.parse(r.stdout.trim().split('\n').at(-1)) : null
}

const records = (base) => {
  const dir = join(base, 'trace', 'outputs')
  return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8'))) : []
}
const trace = (sessionId = 'session-1') => JSON.stringify({ sessionId, scope: 'ab12' })

test('findSdk answers an install only for its own commit', () => {
  const dir = install(mkdtempSync(join(root, 'find-')))
  assert.equal(S.findSdk(dir, commit, false)?.commit, commit)
  assert.equal(S.findSdk(dir, 'a'.repeat(40), false), null)
  assert.equal(S.findSdk(join(root, 'nowhere'), commit, false), null)
  assert.equal(S.findSdk(null, commit, false), null)
})

test('the module binds the root of the home and the addon and exposes the six families only', () => {
  const dir = install(mkdtempSync(join(root, 'bind-'))), base = mkdtempSync(join(root, 'r-'))
  // the home LayerFS finds in a root without layerfs.json: <root>/home, so the root is its parent
  const lfsRoot = join(base, 'lfs'), home = join(lfsRoot, 'home')
  const file = S.managedSdk({ root: base, sdk: S.findSdk(dir, commit, false), home, outputs: join(base, 'trace', 'outputs') })
  assert.equal(file, join(base, 'bin', 'sdk.mjs'))
  const out = run(file, `const r = await m.default.file.read('s/p', 'work', '/a.js'); console.log(JSON.stringify({ r, keys: Object.keys(m.default).sort(), store: 'store' in m.default, seen: globalThis.__seen, table: m.table.map((t) => t.family) }))`)
  assert.deepEqual(out.r, { kind: 'ok', text: 'hi' })
  assert.equal(out.store, false)
  assert.deepEqual(out.table, ['file', 'file', 'workspace'])
  assert.equal(out.seen[0].root, lfsRoot)
  assert.equal(out.seen[0].env.root, lfsRoot)
  assert.equal(out.seen[0].env.home, null, 'no LAYERFS_HOME: LayerFS no longer reads it')
  assert.equal(out.seen[0].env.addon, join(dir, 'layerfs.node'))
  // a home holding layerfs.json is a root of its own
  const legacy = join(base, 'legacy-home')
  mkdirSync(legacy); writeFileSync(join(legacy, 'layerfs.json'), '{}')
  const again = S.managedSdk({ root: mkdtempSync(join(root, 'r-')), sdk: S.findSdk(dir, commit, false), home: legacy })
  assert.equal(run(again, `await m.default.file.read('s/p', 'work', '/a.js'); console.log(JSON.stringify(globalThis.__seen[0].root))`), legacy)
  // Rewriting the same options keeps the file as it is.
  const before = S.sdkDigest(file)
  S.managedSdk({ root: base, sdk: S.findSdk(dir, commit, false), home, outputs: join(base, 'trace', 'outputs') })
  assert.equal(S.sdkDigest(file), before)
})

test('one root, one build: the module sets LAYERFS_BUILD to the pinned CLI\'s build folder (Node is not a LayerFS CLI), never LAYERFS_BUNDLE', () => {
  const dir = install(mkdtempSync(join(root, 'build-'))), base = mkdtempSync(join(root, 'r-'))
  const build = join(base, 'b1')
  const file = S.managedSdk({ root: base, sdk: S.findSdk(dir, commit, false), home: '/h', build, outputs: null })
  const out = run(file, `await m.default.file.read('s/p', 'work', '/a.js'); console.log(JSON.stringify(globalThis.__seen[0].env))`)
  assert.equal(out.build, build)
  assert.equal(out.bundle, null)
  assert.doesNotMatch(readFileSync(file, 'utf8'), /process\.env\.LAYERFS_BUNDLE\s*=/)
  // without a build (nothing pinned) the variable is left alone
  const none = S.managedSdk({ root: mkdtempSync(join(root, 'r-')), sdk: S.findSdk(dir, commit, false), home: '/h', outputs: null })
  assert.equal(run(none, `await m.default.file.read('s/p', 'work', '/a.js'); console.log(JSON.stringify(globalThis.__seen[0].env.build))`), null)
})

test('each traced call passes its receipt tag as log_tag and keeps its output record', () => {
  const dir = install(mkdtempSync(join(root, 'tagged-'))), base = mkdtempSync(join(root, 'r-'))
  const file = S.managedSdk({ root: base, sdk: S.findSdk(dir, commit, false), home: '/h', outputs: join(base, 'trace', 'outputs') })
  const out = run(file, `
    const l = m.default;
    await l.file.write('s/p', 'work', '/notes.md', 'hello', { message: 'secret words' });
    await l.workspace.exec('sb:w', 'npm test --token=abc', { stream: false });
    await l.file.read('s/p', 'work', '/a.js', { start_line: 2 });
    try { await l.file.read('s/p', 'work', '/missing') } catch (e) { if (e.code !== 'NoSuchPath' || e.name !== 'LayerFSError') throw e }
    console.log(JSON.stringify(globalThis.__seen.map((s) => s.given)))`, { DSH_LAYERFS_CALLER: 'dsh_session-1', DSH_LAYERFS_TAG: 'call-1' })
  const tags = out.map((given) => given.at(-1).log_tag)
  for (const tag of tags) assert.match(tag, /^call-1:[0-9a-f]{8,32}$/)
  assert.equal(new Set(tags).size, 4)
  assert.equal(out[0].at(-1).message, 'secret words'); assert.equal(out[2].at(-1).start_line, 2, 'the caller\'s options stay')
  const got = records(base)
  assert.equal(got.length, 4)
  assert.deepEqual(new Set(got.map((r) => r.tag)), new Set(tags), 'each record is the call\'s tag')
  assert.ok(got.find((r) => r.exit === 125), 'the refusal has an output record with exit 125')
  assert.ok(got.some((r) => r.exit === 0 && r.stdout.includes(head)), 'the write\'s record holds its 2.0 answer')
  assert.ok(got.some((r) => r.exit === 3), 'the exec\'s record exits with the command\'s code')
})

test('no trace context: no log_tag and no output record', () => {
  const dir = install(mkdtempSync(join(root, 'untag-'))), base = mkdtempSync(join(root, 'r-'))
  const file = S.managedSdk({ root: base, sdk: S.findSdk(dir, commit, false), home: '/h', outputs: join(base, 'trace', 'outputs') })
  const out = run(file, `await m.default.file.read('s/p', 'work', '/a.js'); console.log(JSON.stringify(globalThis.__seen.map((s) => s.given)))`)
  assert.deepEqual(out, [['s/p', 'work', '/a.js']])
  assert.deepEqual(records(base), [])
})

test('LAYERFS_CALLER: the session caller, else dsh-admin; inherited author and caller are overridden', () => {
  const dir = install(mkdtempSync(join(root, 'author-'))), base = mkdtempSync(join(root, 'r-'))
  const file = S.managedSdk({ root: base, sdk: S.findSdk(dir, commit, false), home: '/h', outputs: join(base, 'trace', 'outputs') })
  assert.match(readFileSync(file, 'utf8'), /process\.env\.LAYERFS_CALLER = caller;\nconst sdk = await import/, 'set before the library loads')
  const authors = (env) => run(file, `await m.default.file.read('s/p', 'work', '/a.js'); console.log(JSON.stringify(globalThis.__seen.map((s) => [s.env.caller, s.env.author])))`, env)
  assert.deepEqual(authors({ DSH_LAYERFS_CALLER: 'dsh_root_agent_sub', LAYERFS_AUTHOR: 'inherited', LAYERFS_CALLER: 'inherited' }), [['dsh_root_agent_sub', null]])
  assert.deepEqual(authors({ LAYERFS_AUTHOR: 'inherited' }), [['dsh-admin', null]])
  assert.deepEqual(authors({ DSH_LAYERFS_CALLER: 'bad\n' }), [['dsh-admin', null]])
})

test('arguments the SDK refuses before calling keep no output', () => {
  const dir = install(mkdtempSync(join(root, 'bad-'))), base = mkdtempSync(join(root, 'r-'))
  const file = S.managedSdk({ root: base, sdk: S.findSdk(dir, commit, false), home: '/h', outputs: join(base, 'trace', 'outputs') })
  run(file, `try { await m.default.file.read('s/p', 'work', '/a.js', { nope: 1 }) } catch (e) { if (e.code !== 'InvalidInput') throw e } console.log('null')`, { DSH_LAYERFS_CALLER: 'dsh_session-1', DSH_LAYERFS_TAG: 'call-1' })
  assert.deepEqual(records(base), [])
})

test('the Stores close when the script ends', () => {
  const dir = install(mkdtempSync(join(root, 'close-'))), base = mkdtempSync(join(root, 'r-'))
  const file = S.managedSdk({ root: base, sdk: S.findSdk(dir, commit, false), home: '/h', outputs: null })
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `await import(${JSON.stringify(pathToFileURL(file).href)}); process.on('exit', () => console.log('closed=' + globalThis.__closed))`], { encoding: 'utf8', env: { PATH: process.env.PATH } })
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /closed=[1-9]/)
})

test('a workspace exec output record is its one result JSON, exiting with the command\'s code (2.0)', () => {
  const dir = install(mkdtempSync(join(root, 'exec-'))), base = mkdtempSync(join(root, 'r-'))
  const file = S.managedSdk({ root: base, sdk: S.findSdk(dir, commit, false), home: '/h', outputs: join(base, 'trace', 'outputs') })
  run(file, `await m.default.workspace.exec('sb:w', 'false'); console.log('null')`, { DSH_LAYERFS_CALLER: 'dsh_session-1', DSH_LAYERFS_TAG: 'call-1' })
  const [name] = readdirSync(join(base, 'trace', 'outputs')).filter((f) => f.endsWith('.json'))
  const record = JSON.parse(readFileSync(join(base, 'trace', 'outputs', name), 'utf8'))
  assert.equal(record.exit, 3)
  assert.deepEqual(JSON.parse(record.stdout), { exit_code: 3, stdout: 'out', stderr: '' })
})

test('findSdk answers an install only for the CLI\'s dirty flag; a dirty build has its own folder', () => {
  const parent = mkdtempSync(join(root, 'dirty-'))
  install(join(parent, commit))
  assert.equal(S.findSdk(parent, commit, true), null, 'a dirty CLI never loads the clean SDK of its commit')
  install(join(parent, `${commit}-dirty`), commit, true)
  assert.equal(S.findSdk(parent, commit, true)?.dir, join(parent, `${commit}-dirty`))
  assert.equal(S.findSdk(parent, commit, true)?.dirty, true)
  assert.equal(S.findSdk(parent, commit, false)?.dir, join(parent, commit))
  assert.equal(S.findSdk(join(parent, commit), commit, true), null, 'one install named directly is checked too')
  assert.equal(S.findSdk(join(parent, `${commit}-dirty`), commit, false), null)
  // an sdk.json without dirty is not this build's (no reading of pre-migration installs)
  const old = mkdtempSync(join(root, 'old-'))
  install(old); writeFileSync(join(old, 'sdk.json'), JSON.stringify({ commit }))
  assert.equal(S.findSdk(old, commit, false), null)
  assert.equal(S.findSdk(parent, commit, null), null)
})

test('findSdk takes the folder of installs as well as one install', () => {
  const parent = mkdtempSync(join(root, 'parent-'))
  install(join(parent, commit))
  assert.equal(S.findSdk(parent, commit, false)?.dir, join(parent, commit))
  assert.equal(S.findSdk(join(parent, commit), commit, false)?.dir, join(parent, commit))
})
