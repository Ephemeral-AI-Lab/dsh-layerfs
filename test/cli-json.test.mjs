// Every LayerFS call asks for JSON (`--json`, `jsonWords` in src/host/layerfs/cli.ts). LayerFS
// main prints readable text into a pipe since layerfs#899; read as the one JSON line this SDK
// expects, that text was "LayerFS ended without a complete result", and the setup dialog said it
// could not read the LayerFS folder. The fake CLI here answers as that build does: text unless
// `--json` is given, for answers and refusals alike, and a usage error for a repeated `--json`.
//   node --test test/cli-json.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { cliRefusal } from '../tools/cli-refusal.mjs'

const root = mkdtempSync(join(tmpdir(), 'dsh-cli-json-'))
process.on('exit', () => rmSync(root, { recursive: true, force: true }))
await build({
  stdin: {
    contents: "export * from './src/host/layerfs/cli.ts'\nexport { renderCall } from './src/host/layerfs/call-words.ts'\n",
    resolveDir: process.cwd(), loader: 'ts',
  },
  outfile: join(root, 'cli.mjs'), bundle: true, platform: 'node', format: 'esm', target: 'node24',
})
const C = await import(pathToFileURL(join(root, 'cli.mjs')))

const a = (name, kind) => ({ name, kind })
const ROWS = {
  'store.get': [[a('store', 'name')], []],
  'workspace.exec': [[a('workspace', 'text'), a('command', 'text')], []],
}
const calls = [...new Set([...C.REQUIRED_CALLS, ...Object.keys(ROWS)])].map((name) => {
  const [family, call] = name.split('.'), [args, options] = ROWS[name] ?? [[], []]
  return { family, call, args, options, ...(name === 'home.get' ? { form: { with: { platforms: {}, tree: {} } } } : {}) }
})

/** A CLI that answers like LayerFS main: readable text into a pipe unless `--json` is given. */
function textByDefault() {
  const dir = mkdtempSync(join(root, 'cli-'))
  mkdirSync(join(dir, 'home'))
  writeFileSync(join(dir, 'home', 'layerfs.json'), '{}')
  writeFileSync(join(dir, 'help.json'), JSON.stringify({ calls, commands: [], switches: [] }))
  const cli = join(dir, 'layerfs')
  writeFileSync(cli, `#!/usr/bin/env node
import { appendFileSync, readFileSync } from 'node:fs'
const dir = ${JSON.stringify(dir)}, a = process.argv.slice(2)
appendFileSync(dir + '/calls.log', JSON.stringify(a) + '\\n')
const usage = (text) => { process.stderr.write('layerfs: ' + text + '\\n'); process.exit(2) }
if (a[0] === '--version') { if (a.length !== 2 || a[1] !== '--json') usage('use layerfs --version [--json]'); console.log(JSON.stringify({ version: '2.0.0', commit: 'c'.repeat(40), dirty: false, features: [] })); process.exit(0) }
if (a[0] === 'help') { if (a.length !== 2 || a[1] !== '--json') usage('help: text only'); process.stdout.write(readFileSync(dir + '/help.json')); process.exit(0) }
const dash = a.indexOf('--'), words = dash < 0 ? a.slice(2) : a.slice(2, dash), positionals = dash < 0 ? [] : a.slice(dash + 1)
const asked = words.filter((w) => w === '--json').length
if (asked > 1) usage('--json is given more than once')
const json = asked === 1, op = a[0] + '.' + a[1]
const answer = (value, text, exit = 0) => { process.stdout.write(json ? JSON.stringify(value) + '\\n' : text); process.exit(exit) }
const refuse = (value, text) => { process.stderr.write(json ? JSON.stringify(value) + '\\n' : 'layerfs: ' + text + '\\n'); process.exit(125) }
if (op === 'home.get') answer({ home: dir + '/home', state: 'ready', version: '2.0.0' }, 'home     ' + dir + '/home\\nstate    ready\\nversion  2.0.0\\n')
if (op === 'store.get' && positionals[0] === 'missing') refuse({ error: 'NotFound', message: 'no Store named missing', fix: 'layerfs store list' }, 'no Store named missing\\nfix: layerfs store list')
if (op === 'workspace.exec') answer({ exit_code: 3, stdout: 'hi\\n' }, 'hi\\n', 3)
if (op === 'home.doctor') { process.stderr.write(JSON.stringify({ phase: 'records', done: 1, total: 1 }) + '\\n'); answer({ status: 'ok', checked: 1 }, 'ok  1 checked\\n') }
answer({ ok: true }, 'ok\\n')
`, { mode: 0o700 })
  const log = () => existsSync(join(dir, 'calls.log')) ? readFileSync(join(dir, 'calls.log'), 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : []
  return { cli, home: join(dir, 'home'), log }
}

test('the fake answers a pipe in text without --json, as LayerFS main does', () => {
  const f = textByDefault()
  const run = spawnSync(f.cli, ['home', 'get', '--detail', '--'], { encoding: 'utf8' })
  assert.equal(run.status, 0)
  assert.throws(() => JSON.parse(run.stdout), SyntaxError, 'text, not JSON')
  assert.equal(JSON.parse(spawnSync(f.cli, ['home', 'get', '--json', '--detail', '--'], { encoding: 'utf8' }).stdout).state, 'ready')
})

test('every call is spawned with --json after its family and call: answers, refusals, exec and raw argv read as JSON', { timeout: 20000 }, async () => {
  const f = textByDefault()
  const lfs = C.client({ cli: f.cli, home: f.home, keepReads: false })
  // the setup dialog's read: `home get --detail` (text here was "LayerFS ended without a complete result")
  assert.equal((await lfs.home.get({ detail: true })).state, 'ready')
  assert.deepEqual(f.log().find((argv) => argv[0] === 'home' && argv[1] === 'get'), ['home', 'get', '--json', '--detail', '--'])
  // a refusal is its JSON frame on stderr, with its code and fix
  await assert.rejects(lfs.store.get('missing'), (error) => error.code === 'NotFound' && error.transport === 'refusal' && error.fix === 'layerfs store list')
  // workspace exec: the result JSON beside the command's own exit code
  const ran = await lfs.workspace.exec('box:w', 'echo hi')
  assert.deepEqual([ran.exit_code, ran.stdout], [3, 'hi\n'])
  // raw argv (the Doctor page's) is spawned the same way, its progress still read from stderr
  const seen = []
  const report = await C.execute({ cli: f.cli, home: f.home }, ['home', 'doctor', '--detail', '--progress'], { onProgress: (p) => seen.push(p.phase) })
  assert.equal(report.status, 'ok')
  assert.deepEqual(seen, ['records'])
  assert.deepEqual(f.log().find((argv) => argv[1] === 'doctor'), ['home', 'doctor', '--json', '--detail', '--progress'])
  // discovery already names --json and is spawned as it is (the fake refuses a second one)
  assert.deepEqual(f.log().filter((argv) => argv[0] === '--version' || argv[0] === 'help'), [['--version', '--json'], ['help', '--json']])
  assert.ok(f.log().every((argv) => argv.filter((word) => word === '--json').length === 1), 'one --json per call')
})

test('inspection requests JSON even when a positional looks like the switch', async () => {
  const f = textByDefault()
  const result = await C.inspectRead(f, ['machine', 'files', '--', 'box', '--json'])
  assert.deepEqual(result, { ok: true })
  assert.deepEqual(f.log(), [['machine', 'files', '--json', '--', 'box', '--json']])
})

test('fixture readers take the final JSON refusal after progress and accept older codes', () => {
  const frame = { error: 'Busy', message: 'in use', detail: { path: 'x'.repeat(500) } }
  const stderr = '{"phase":"start"}\n' + JSON.stringify(frame) + '\n'
  assert.deepEqual(cliRefusal(stderr), { ...frame, code: 'Busy' })
  assert.deepEqual(cliRefusal('{"code":"Unavailable","message":"down"}'), { code: 'Unavailable', message: 'down' })
  assert.equal(cliRefusal('{"phase":"start"}\n'), null)
  assert.equal(cliRefusal('ordinary stderr'), null)
})

test('jsonWords puts --json in front of options and positionals, leaves discovery alone, and the Logs words hide it', () => {
  assert.deepEqual(C.jsonWords(['file', 'edit', '--old-string', '--', '--', 'p/a', 'b', '/x']), ['file', 'edit', '--json', '--old-string', '--', '--', 'p/a', 'b', '/x'])
  assert.deepEqual(C.jsonWords(['home', 'doctor']), ['home', 'doctor', '--json'])
  assert.deepEqual(C.jsonWords(['--version', '--json']), ['--version', '--json'])
  assert.deepEqual(C.jsonWords(['help', '--json']), ['help', '--json'])
  assert.deepEqual(C.renderCall(C.jsonWords(['store', 'get', '--detail', '--with', 'stats', '--', 's1'])), ['store', 'get', 's1', '--detail', '--with', 'stats'])
})
