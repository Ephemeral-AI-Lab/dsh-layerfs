// A refusal's `fix` line as the page's one action (review UR bug 1): which
// lines run, and the host call each makes (the route the page's own button takes).
//   node --test test/refusal-fix.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-refusal-fix-'))
await build({
  stdin: { contents: "export { fixCall } from './src/client/storage/fix-call.ts'\nexport { runnableFix } from './src/shared/doctor.ts'\n", resolveDir: root, loader: 'ts' },
  bundle: true, platform: 'node', format: 'esm', outfile: join(out, 'fix.mjs'), absWorkingDir: root, target: 'node24', logLevel: 'warning',
})
const M = await import(pathToFileURL(join(out, 'fix.mjs')).href)
process.on('exit', () => rmSync(out, { recursive: true, force: true }))

test('each runnable fix line makes the host call of the page\'s own button', async () => {
  const sent = []
  // a machine job answers its job; this host answers none, so the fix does not wait
  const api = { call: async (...a) => { sent.push(a); return {} }, op: async (...a) => { sent.push(['op', ...a]); return {} } }
  for (const line of [
    'layerfs machine start dev', 'layerfs machine stop dev', 'layerfs machine stop dev && layerfs machine start dev',
    'layerfs machine prune dev --unused', 'layerfs store compact shop', 'layerfs project delete shop/web',
    'layerfs home init', 'layerfs machine remove old',
    'layerfs store remove nokind', 'layerfs sandbox remove lfs-1a2b3c4d-box',
  ]) await M.fixCall(api, M.runnableFix(line))
  assert.deepEqual(sent, [
    ['POST', '/api/machine-jobs', { kind: 'start', name: 'dev', input: {} }],
    ['POST', '/api/machine-jobs', { kind: 'stop', name: 'dev', input: {} }],
    ['POST', '/api/machine-jobs', { kind: 'start', name: 'dev', input: { restart: true } }],
    ['POST', '/api/machines/dev/prune-images', { unused: true }],
    ['POST', '/api/stores/shop/compact', {}],
    ['DELETE', '/api/projects/shop%2Fweb'],
    ['op', 'setup.init'],
    ['POST', '/api/machine-jobs', { kind: 'remove', name: 'old', input: {} }],
    ['DELETE', '/api/stores/nokind?confirm=nokind'],
    ['POST', '/api/sandbox-removes', { name: 'lfs-1a2b3c4d-box', force: false }],
  ])
  // a backup line stays a tip to copy, never a button (backups run from the Store page)
  for (const line of ['layerfs backup create shop r2', 'layerfs backup connect bk https://h/b --access-key K --key-stdin']) assert.equal(M.runnableFix(line), null, line)
})

// CUT (LayerFS 2.0, 2026-11-19): the fixes of old state the page offers as its one action;
// the PostgreSQL connect/attach contract: a connection to change opens Edit connection, an
// unattached machine is attached.
test('the CUT fixes: docker\'s doctor runs, a record without vm_name is removed; a PostgreSQL connection fix opens Edit connection, an attach fix attaches', async () => {
  assert.deepEqual(M.runnableFix('layerfs machine doctor docker'), { kind: 'doctor', machine: 'docker' })
  assert.deepEqual(M.runnableFix('layerfs machine remove old'), { kind: 'removeMachine', machine: 'old' })
  // the cut's review: docker with no vm_name is reset by its remove; a Store with no kind and an lfs- Sandbox are removed (records only)
  assert.deepEqual(M.runnableFix('layerfs machine remove docker'), { kind: 'removeMachine', machine: 'docker' })
  assert.deepEqual(M.runnableFix('layerfs store remove nokind'), { kind: 'removeStore', store: 'nokind' })
  assert.deepEqual(M.runnableFix('layerfs sandbox remove lfs-1a2b3c4d-box'), { kind: 'removeSandbox', sandbox: 'lfs-1a2b3c4d-box' })
  assert.deepEqual(M.runnableFix('layerfs store connect pg postgresql://db.lan:5432/team --user <user> --password-stdin'), { kind: 'connection', store: 'pg' })
  assert.deepEqual(M.runnableFix('layerfs store attach pg --machine docker'), { kind: 'attach', store: 'pg', machine: 'docker' })
  // never run in part: a chain, a retired call or a longer line stays a tip
  for (const line of [
    'layerfs store save-auth pg --user u --password-stdin && layerfs store update pg --auth pg',
    'layerfs store update pg --auth pg',
    'layerfs store connect pg postgresql://h/d && layerfs store attach pg --machine m',
    'layerfs store attach pg --machine m --force',
    'layerfs machine remove old --force',
    'layerfs sandbox remove box --force',
    'layerfs store remove a b',
    'layerfs machine doctor',
    'mv /h /h.old && layerfs home init',
  ]) assert.equal(M.runnableFix(line), null, line)
  // attach is a host call; the two that are Center's own are not
  const calls = []
  await M.fixCall({ call: async (...a) => { calls.push(a) } }, { kind: 'attach', store: 'pg', machine: 'docker' })
  assert.deepEqual(calls, [['POST', '/api/stores/pg/attach', { machines: ['docker'] }]])
  for (const fix of [{ kind: 'connection', store: 'pg' }, { kind: 'doctor', machine: 'docker' }]) await assert.rejects(M.fixCall({ call: async () => assert.fail('no call'), op: async () => assert.fail('no op') }, fix))
})

// docs/specs/progress-and-stop.md §5 item 3: the fix button's prune and attach are host calls (their bar and Stop under the button)
test('a prune or an attach fix sends its host call id; the other fixes do not take one; a refused attach is the fix\'s refusal', async () => {
  const sent = []
  const api = { call: async (...a) => { sent.push(a); return a[1].endsWith('/attach') ? { results: [{ machine: 'docker', ok: true }] } : {} } }
  await M.fixCall(api, { kind: 'prune', machine: 'dev' }, 'c-fix-1')
  await M.fixCall(api, { kind: 'attach', store: 'pg', machine: 'docker' }, 'c-fix-2')
  await M.fixCall(api, { kind: 'compact', store: 'shop' }, 'c-fix-3')
  assert.deepEqual(sent, [
    ['POST', '/api/machines/dev/prune-images', { unused: true, call: 'c-fix-1' }],
    ['POST', '/api/stores/pg/attach', { machines: ['docker'], call: 'c-fix-2' }],
    ['POST', '/api/stores/shop/compact', {}],
  ])
  const refused = { call: async () => ({ results: [{ machine: 'docker', ok: false, error: { code: 'Unreachable', message: 'docker cannot reach pg' } }] }) }
  await assert.rejects(M.fixCall(refused, { kind: 'attach', store: 'pg', machine: 'docker' }), (e) => e.code === 'Unreachable' && e.message === 'docker cannot reach pg')
})

test('a fix the page stopped is not done: it throws Stopped, and a chain runs nothing after it', async () => {
  const sent = []
  const api = { call: async (...a) => { sent.push(a); return a[1].endsWith('/prune-images') ? { stopped: true } : {} } }
  await assert.rejects(M.fixCall(api, { kind: 'prune', machine: 'dev' }, 'c-fix-4'), (e) => e.code === 'Stopped')
  await assert.rejects(M.fixCall(api, { kind: 'chain', steps: [{ kind: 'prune', machine: 'dev' }, { kind: 'compact', store: 'shop' }] }), (e) => e.code === 'Stopped')
  assert.deepEqual(sent.map((a) => a[1]), ['/api/machines/dev/prune-images', '/api/machines/dev/prune-images'], 'compact never ran')
  const ui = (await import('node:fs')).readFileSync(join(root, 'src/client/ui/index.tsx'), 'utf8')
  assert.match(ui, /setFailed\(\(error as \{ code\?: unknown \} \| null\)\?\.code === 'Stopped' \? null : error\)/, 'FixAction shows no refusal for a stopped step')
})
