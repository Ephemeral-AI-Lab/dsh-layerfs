// The one-time layout 3 → 4 migration: binding-event files go, checkpoints
// move into binding.json alone, and layout-2 leftovers go only after DSH's own
// store is found to hold each log. Private temporary homes only.
//   node --test test/layout4.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import * as jsonl from '@deepseek-ai/dsh-session-persistence-jsonl'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-layout4-'))
await build({
  absWorkingDir: root,
  stdin: { contents: "export * from './src/host/sessions/layout4.ts'\n", resolveDir: root, loader: 'ts' },
  outfile: join(out, 'layout4.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24', external: ['@deepseek-ai/*'], logLevel: 'warning',
})
const M = await import(pathToFileURL(join(out, 'layout4.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))

const header = (id) => ({ version: 4, id, createdAt: 1, cwd: '/scratch', isSeeded: false })
const ev = (seq, n) => ({ seq, time: 100 + seq, type: 'plugin:layerfs/test', ignorable: true, data: { n } })
async function storeAt(rootDir, ids) {
  const ctx = new Context()
  const fork = ctx.plugin(jsonl, { root: rootDir, compression: 'none' })
  await fork.await()
  const stock = ctx.get('sessionPersistence')
  for (const id of ids) {
    const handle = await stock.create(header(id))
    await handle.append([ev(0, id.length)])
    await handle.flush(); await handle.close()
  }
  return { ctx, stock, close: () => fork.dispose() }
}

test('layout 4 deletes exactly what it owns, moves checkpoints once, keeps unmatched layout-2 logs, and is idempotent', async () => {
  const dir = mkdtempSync(join(root, '.dev-test-layout4-'))
  try {
    const state = join(dir, 'state'), home = join(state, 'sessions')
    mkdirSync(join(home, 'a'), { recursive: true })
    mkdirSync(join(home, 'b'), { recursive: true })
    writeFileSync(join(state, 'dsh.json'), JSON.stringify({ version: 1, owner: '/dsh', install: 'a'.repeat(64), layout: 3 }))
    writeFileSync(join(home, 'index.json'), JSON.stringify({ version: 1, sessions: {}, deleted: {} }))
    writeFileSync(join(home, 'a', 'binding.json'), JSON.stringify({ version: 1, sessionId: 'a', project: 'store/app' }))
    writeFileSync(join(home, 'b', 'binding.json'), JSON.stringify({ version: 1, sessionId: 'b', project: 'store/app', checkpoints: [{ turn: 9 }] }))
    writeFileSync(join(home, 'a', 'bindings.jsonl'), '{"v":1}\n')
    writeFileSync(join(home, 'b', 'bindings.jsonl'), '{"v":1}\n')
    const checkpoints = [{ kind: 'turn', turn: 1, commit: 'c' }]
    writeFileSync(join(home, 'state.json'), JSON.stringify({
      version: 1, sessions: {}, pending: {},
      checkpoints: { a: checkpoints, b: [{ turn: 8 }] },
      mirror: { a: { count: 1, segments: [], streams: { log: { lines: 1, digest: 'x' }, invocations: { lines: 1, digest: 'y' }, bindings: { lines: 1, digest: 'z' } }, updatedAt: 1 } },
    }))
    writeFileSync(join(home, 'owners.json'), '{}')
    writeFileSync(join(home, 'deleted.json'), '{}')
    mkdirSync(join(home, 'backups'), { recursive: true })

    const oldStore = join(home, 'store')
    const old = await storeAt(oldStore, ['matched', 'unmatched'])
    await old.close()
    const dsh = await storeAt(join(dir, 'dsh-sessions'), ['matched'])
    try {
      const report = await M.migrateToLayout4(dsh.ctx, state)
      assert.equal(report.done, true)
      assert.deepEqual(report.bindingsRemoved.sort(), ['a', 'b'])
      assert.equal(existsSync(join(home, 'a', 'bindings.jsonl')), false)
      assert.equal(existsSync(join(home, 'b', 'bindings.jsonl')), false)
      assert.deepEqual(JSON.parse(readFileSync(join(home, 'a', 'binding.json'), 'utf8')).checkpoints, checkpoints)
      assert.deepEqual(JSON.parse(readFileSync(join(home, 'b', 'binding.json'), 'utf8')).checkpoints, [{ turn: 9 }], 'an existing copy wins')
      const after = JSON.parse(readFileSync(join(home, 'state.json'), 'utf8'))
      assert.deepEqual(after.checkpoints, {})
      assert.equal(after.mirror.a.streams.bindings, undefined)
      assert.deepEqual(report.leftoversRemoved, ['matched'])
      assert.deepEqual(report.leftoversKept.map((x) => x.id), ['unmatched'])
      assert.equal(existsSync(join(home, 'owners.json')), true, 'unmatched layout-2 logs keep the rollback files')
      assert.equal(JSON.parse(readFileSync(join(state, 'dsh.json'), 'utf8')).layout, 4)

      const again = await M.migrateToLayout4(dsh.ctx, state)
      assert.equal(again.skipped, true)
      assert.deepEqual(JSON.parse(readFileSync(join(home, 'a', 'binding.json'), 'utf8')).checkpoints, checkpoints, 'one copy')
    } finally { await dsh.close() }
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
