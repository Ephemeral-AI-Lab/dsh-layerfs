// Why a refused call failed (src/client/logs/cause.ts): LayerFS's call log records only the
// outcome code, so the Logs page names a likely cause only from a Store that is not ready now
// (the Storage view), and otherwise says LayerFS did not record why.
//   node --test test/logs-cause.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-logs-cause-'))
await build({
  absWorkingDir: root,
  stdin: { contents: "export * from './src/client/logs/cause.ts'", resolveDir: root, loader: 'ts' },
  outfile: join(out, 'cause.mjs'), bundle: true, platform: 'node', format: 'esm', target: 'node24', external: ['react', '@deepseek-ai/*'],
})
const C = await import(pathToFileURL(join(out, 'cause.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))

const broken = {
  name: 'rpg-m5', kind: 'postgresql', machine: null, projects: ['ra-tree10k'], created: null, size: null, job: null, state: 'broken', reason: 'unreachable',
  postgresql: { passwordSaved: true, host: { at: 1, ok: false, latencyMs: null, version: null, error: 'this computer cannot reach the server at 192.168.2.129:55896: PostgreSQL connection not established; SQLSTATE unavailable; credentials and driver error text omitted' } },
}
const ready = { name: 'lab', kind: 'postgresql', machine: null, projects: ['layerfs'], created: null, size: null, job: null, state: 'ready' }
const failed = (argv, extra = {}) => ({ v: 1, at: 1_000_000, ms: 1, client: 'cli', argv, outcome: 'Failed', caller: 'dsh-admin', ...extra })

test('a call names its project and Store from its words', () => {
  assert.equal(C.callProject(['branch', 'list', 'rpg-m5/ra-tree10k', '--prefix', 'dsh.project.', '--limit', '1000']), 'rpg-m5/ra-tree10k')
  assert.equal(C.callProject(['file', 'read', 'demo/app', 'main', '/src/a.ts']), 'demo/app', 'a path is not a project')
  assert.equal(C.callProject(['workspace', 'list', '--project', 'lab/layerfs']), 'lab/layerfs')
  assert.equal(C.callProject(['workspace', 'exec', 'box:ws', '--', 'cat', 'a/b']), undefined, 'an exec\'s own words never count')
  assert.equal(C.callProject(['home', 'log']), undefined)
  const known = (n) => n === 'rpg-m5'
  assert.equal(C.callStore(['store', 'check', 'rpg-m5'], known), 'rpg-m5')
  assert.equal(C.callStore(['store', 'check', 'nope'], known), undefined)
  assert.equal(C.callStore(['project', 'stats', 'rpg-m5/ra-tree10k'], known), 'rpg-m5')
})

test('a broken Store is the likely cause: its state and the first clause of its last check', () => {
  const st = C.storageT()
  const cause = C.failureCause(failed(['branch', 'list', 'rpg-m5/ra-tree10k']), [broken, ready], st)
  assert.equal(cause.store, 'rpg-m5')
  assert.equal(cause.project, 'rpg-m5/ra-tree10k')
  assert.equal(cause.claim.state, 'Broken · unreachable')
  assert.equal(cause.claim.why, 'this computer cannot reach the server at 192.168.2.129:55896: PostgreSQL connection not established')
})

test('nothing is claimed from a ready or unknown Store, an unknown project or an OK call', () => {
  const st = C.storageT()
  const fine = C.failureCause(failed(['branch', 'list', 'lab/layerfs']), [broken, ready], st)
  assert.equal(fine.store, 'lab'); assert.equal(fine.claim, undefined)
  assert.equal(C.failureCause(failed(['branch', 'list', 'rpg-m5/x']), [{ ...broken, state: 'unknown' }], st).claim, undefined)
  const none = C.failureCause(failed(['home', 'log']), [broken], st)
  assert.equal(none.store, undefined); assert.equal(none.claim, undefined)
  assert.equal(C.failureCause(failed(['branch', 'list', 'gone/x']), [broken], st).store, undefined, 'a Store the view does not know is not named')
  assert.equal(C.failureCause(failed(['branch', 'list', 'rpg-m5/x']), undefined, st).claim, undefined, 'before the view is read')
  assert.equal(C.failureCause({ ...failed(['branch', 'list', 'rpg-m5/x']), outcome: 'ok' }, [broken], st), undefined)
})

test('identical refused calls in the last 10 minutes are counted together', () => {
  const now = 2_000_000
  const lines = [
    failed(['branch', 'list', 'rpg-m5/a'], { at: now - 60_000 }),
    failed(['branch', 'list', 'rpg-m5/a'], { at: now - 120_000 }),
    failed(['branch', 'list', 'rpg-m5/a'], { at: now - C.REPEAT_WINDOW_MS - 1 }),
    failed(['branch', 'list', 'rpg-m5/b'], { at: now - 60_000 }),
    failed(['branch', 'list', 'rpg-m5/a'], { at: now - 60_000, caller: 'user_x' }),
    { ...failed(['branch', 'list', 'rpg-m5/a'], { at: now }), outcome: 'ok' },
  ]
  const counts = C.recentFailures(lines, now)
  assert.equal(counts.get(C.failureKey(lines[0])), 2)
  assert.equal(counts.get(C.failureKey(lines[3])), 1)
  assert.equal(counts.get(C.failureKey(lines[4])), 1, 'another caller is another failure')
})
