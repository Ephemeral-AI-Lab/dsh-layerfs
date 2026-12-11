// The host broker (src/host/layerfs/broker.ts): the calls an agent's shell cannot make in its
// command sandbox (they take the LayerFS home lock) go through the managed CLI to the host.
//   node --test test/broker.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-broker-'))
await build({
  absWorkingDir: root,
  stdin: { contents: "export * from './src/host/layerfs/broker.ts'\nexport { nativeWrapper } from './src/host/layerfs/tracing.ts'\n", resolveDir: root, loader: 'ts' },
  outfile: join(out, 'broker.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24', external: ['@deepseek-ai/*'], logLevel: 'error',
})
const B = await import(pathToFileURL(join(out, 'broker.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))

const session = { owner: 'session-a', project: 'st/app' }

test('brokerCheck: Sandboxes it names, removes only what it created, mounts of its own project on --host or its Sandbox', () => {
  assert.equal(B.brokerCheck(['sandbox', 'create', 'run-a', '--machine', 'docker'], session, []), null)
  for (const name of ['dsh-abc', 'native', 'docker', 'host']) assert.match(B.brokerCheck(['sandbox', 'create', name], session, []), /reserved/)
  assert.match(B.brokerCheck(['sandbox', 'create'], session, []), /name the Sandbox/)
  assert.equal(B.brokerCheck(['sandbox', 'remove', 'run-a'], session, ['run-a']), null)
  assert.match(B.brokerCheck(['sandbox', 'remove', 'work'], session, ['run-a']), /not created by this conversation/)
  assert.equal(B.brokerCheck(['workspace', 'mount', 'st/app', 'dsh.a', '--sandbox', 'run-a', '--name', 'w'], session, ['run-a']), null)
  assert.equal(B.brokerCheck(['workspace', 'mount', 'st/app', 'dsh.a', '--host', '--name', 'w'], session, []), null)
  assert.match(B.brokerCheck(['workspace', 'mount', 'st/other', 'b', '--host'], session, []), /this conversation's project/)
  assert.match(B.brokerCheck(['workspace', 'mount', 'st/app', 'b', '--sandbox', 'work'], session, ['run-a']), /a Sandbox this conversation created/)
  assert.match(B.brokerCheck(['workspace', 'mount', 'st/app', 'b', '--host', '--force'], session, []), /--force/)
  assert.match(B.brokerCheck(['workspace', 'mount', 'st/app', 'b', '--host', '--path', '/etc'], session, []), /--path/)
  assert.match(B.brokerCheck(['workspace', 'mount', 'st/app', 'b'], session, []), /--sandbox .* or --host/)
  assert.match(B.brokerCheck(['file', 'write', 'st/app'], session, []), /not one of the calls/)
})

test('brokerCheck: a session bound by use (no project set) mounts any project it names, never none', () => {
  const any = { owner: 'session-a' }
  assert.equal(B.brokerCheck(['workspace', 'mount', 'st/other', 'task', '--host', '--name', 'w'], any, []), null)
  assert.equal(B.brokerCheck(['workspace', 'mount', 'lab/layerfs', 'task', '--sandbox', 'run-a'], any, ['run-a']), null)
  assert.match(B.brokerCheck(['workspace', 'mount', '--host'], any, []), /name the project/)
  assert.match(B.brokerCheck(['workspace', 'mount', 'st/app', 'b', '--sandbox', 'work'], any, []), /a Sandbox this conversation created/)
})

/** A managed CLI over `local` (what the shell would run) handing brokered calls to a Broker over `host`. */
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-broker-'))
  const script = (name, word) => { const p = join(dir, name); writeFileSync(p, `#!/bin/bash\necho "${word}: $* tag=$LAYERFS_LOGS_TAG caller=$LAYERFS_CALLER"\n[ "$2" = fail ] && exit 3\nexit 0\n`); chmodSync(p, 0o755); return p }
  const local = script('local', 'local'), hostCli = script('hostcli', 'host')
  const broker = join(dir, 'broker'), raw = join(dir, 'raw')
  mkdirSync(broker)
  const wrapper = join(dir, 'layerfs')
  writeFileSync(wrapper, B.nativeWrapper({ cli: local, home: join(dir, 'home'), cacheHome: null, raw, broker }))
  chmodSync(wrapper, 0o755)
  const sessions = { 'session-a': { owner: 'session-a', project: 'st/app' } }
  const b = new B.Broker({ dir: broker, target: () => ({ cli: hostCli, home: join(dir, 'home'), cacheHome: null }), session: (id) => sessions[id] ?? null, warn: () => {} })
  const run = (...args) => new Promise((resolve) => {
    import('node:child_process').then(({ spawn }) => {
      const child = spawn(wrapper, args, { env: { ...process.env, DSH_LAYERFS_TAG: 'call-1', DSH_LAYERFS_CALLER: 'dsh_session-a' } })
      let stdout = '', stderr = ''
      child.stdout.on('data', (d) => { stdout += d }); child.stderr.on('data', (d) => { stderr += d })
      child.on('close', (code) => resolve({ code, stdout, stderr }))
    })
  })
  return { dir, broker, raw, b, run, close: () => { b.stop(); rmSync(dir, { recursive: true, force: true }) } }
}

test('a brokered call runs on the host with the shell\'s tag and caller; others run in the shell', async () => {
  const f = fixture()
  try {
    f.b.start()
    const made = await f.run('sandbox', 'create', 'run-a', '--machine', 'docker')
    assert.equal(made.code, 0)
    assert.match(made.stdout, /^host: sandbox create run-a --machine docker tag=call-1:[0-9a-f]{8,} caller=dsh_session-a/)
    assert.deepEqual(JSON.parse(readFileSync(join(f.broker, 'owned.json'), 'utf8')), { 'session-a': ['run-a'] }, 'the created Sandbox is the conversation\'s')
    // the output is kept like any tagged call's (logs.output)
    const kept = spawnSync('bash', ['-c', `cat ${f.raw}/*.exit`]).stdout.toString().trim()
    assert.equal(kept, '0')
    const mounted = await f.run('workspace', 'mount', 'st/app', 'dsh.a', '--sandbox', 'run-a', '--name', 'w')
    assert.match(mounted.stdout, /^host: workspace mount/)
    const exec = await f.run('workspace', 'exec', 'run-a:w', 'ls')
    assert.match(exec.stdout, /^local: workspace exec/, 'everything else runs in the shell')
    const refused = await f.run('sandbox', 'remove', 'work')
    assert.equal(refused.code, 125)
    assert.match(refused.stderr, /not created by this conversation/)
    const removed = await f.run('sandbox', 'remove', 'run-a')
    assert.equal(removed.code, 0)
    assert.deepEqual(JSON.parse(readFileSync(join(f.broker, 'owned.json'), 'utf8')), {}, 'a removed Sandbox is no longer owned')
    await new Promise((r) => setTimeout(r, 300)); const left = spawnSync('bash', ['-c', `ls ${f.broker} | grep -v owned.json`]).stdout.toString().trim(); assert.equal(left, '', 'the request files are gone')
  } finally { f.close() }
})

test('a call whose caller names no conversation is refused', async () => {
  const f = fixture()
  try {
    f.b.start()
    const r = await new Promise((resolve) => {
      import('node:child_process').then(({ spawn }) => {
        const child = spawn(join(f.dir, 'layerfs'), ['sandbox', 'create', 'x'], { env: { ...process.env, DSH_LAYERFS_TAG: 'call-1', DSH_LAYERFS_CALLER: 'dsh_session-zzz' } })
        let stderr = ''
        child.stderr.on('data', (d) => { stderr += d })
        child.on('close', (code) => resolve({ code, stderr }))
      })
    })
    assert.equal(r.code, 125)
    assert.match(r.stderr, /names no conversation/)
    assert.equal(existsSync(join(f.broker, 'owned.json')), false)
  } finally { f.close() }
})
