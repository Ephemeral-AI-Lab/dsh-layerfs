// The one-time layout 2 → 3 migration (docs/specs/stock-session-logs.md §7):
// project logs move from the plugin's own store into DSH's, verified; records
// move to <state>/sessions/<id>/; owners.json + deleted.json become index.json.
//   node --test test/layout3.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import * as jsonl from '@deepseek-ai/dsh-session-persistence-jsonl'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-layout3-'))
await build({
  absWorkingDir: root,
  stdin: { contents: "export * from './src/host/sessions/layout3.ts'\n", resolveDir: root, loader: 'ts' },
  outfile: join(out, 'layout3.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24', external: ['@deepseek-ai/*'], logLevel: 'warning',
})
const M = await import(pathToFileURL(join(out, 'layout3.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))

const UUID = '00000000-0000-4000-8000-000000000001'
const owner = { project: 'store/app', key: UUID, identity: { id: UUID, name: 'app', created: 1 } }
const header = (id, extra = {}) => ({ version: 4, id, createdAt: 1, cwd: '/scratch', isSeeded: false, ...extra })
const ev = (seq, n) => ({ seq, time: 100 + seq, type: 'plugin:layerfs/test', ignorable: true, data: { n } })

/** A layout-2 home: logs in <state>/sessions/store, records in layerfs/ beside them, owners.json and deleted.json. */
async function layout2(dir, sessions) {
  const state = join(dir, 'state')
  const home = join(state, 'sessions')
  mkdirSync(home, { recursive: true })
  writeFileSync(join(state, 'dsh.json'), JSON.stringify({ version: 1, owner: '/dsh', install: 'a'.repeat(64), layout: 2 }))
  const ctx = new Context()
  const fork = ctx.plugin(jsonl, { root: join(home, 'store'), compression: 'none' })
  await fork.await()
  const old = ctx.get('sessionPersistence')
  for (const s of sessions) {
    if (s.noLog) continue
    const handle = await old.create(s.header, s.inherited ? { inheritedEventCount: s.inherited } : undefined)
    if (s.events.length) await handle.append(s.events)
    await handle.flush(); await handle.close()
    const dirOf = join(dirname((await old.stat(s.header.id)).location.path), 'layerfs')
    mkdirSync(dirOf, { recursive: true })
    writeFileSync(join(dirOf, 'binding.json'), JSON.stringify({ version: 1, sessionId: s.header.id, project: 'store/app', title: `t ${s.header.id}` }))
    writeFileSync(join(dirOf, 'calls.jsonl'), `${JSON.stringify({ id: `r-${s.header.id}` })}\n`)
  }
  await fork.dispose()
  writeFileSync(join(home, 'owners.json'), JSON.stringify({ version: 1, sessions: Object.fromEntries(sessions.map((s) => [s.header.id, owner])) }))
  writeFileSync(join(home, 'deleted.json'), JSON.stringify({ version: 1, sessions: { gone: { project: 'store/app', at: 5 } } }))
  return { state, home }
}

/** DSH's own store, where layout 3 keeps every log. */
async function dshStore(dir) {
  const ctx = new Context()
  const fork = ctx.plugin(jsonl, { root: join(dir, 'dsh-sessions'), compression: 'none' })
  await fork.await()
  return { ctx, stock: ctx.get('sessionPersistence'), close: () => fork.dispose() }
}

test('layout 3 copies each project log into DSH, verified, with its records and the index; a second run does nothing', async () => {
  const dir = mkdtempSync(join(root, '.dev-test-layout3-'))
  try {
    const parent = { header: header('session-parent'), events: [ev(0, 1), ev(1, 2)] }
    const child = { header: header('session-child', { parentSession: 'session-parent', isSeeded: true }), inherited: 1, events: [ev(0, 1), { seq: 1, time: 101, type: 'session/end-seed', data: { inherited: true } }] }
    const draft = { header: header('session-draft'), noLog: true, events: [] }
    // A fork listed first: the migration orders parents before their forks.
    const { state, home } = await layout2(dir, [child, parent, draft])
    const dsh = await dshStore(dir)
    try {
      const report = await M.migrateToLayout3(dsh.ctx, state)
      assert.deepEqual(report.failed, [])
      assert.deepEqual(report.copied.sort(), ['session-child', 'session-parent'])
      assert.deepEqual(report.noLog, ['session-draft'])
      assert.equal(report.done, true)
      for (const s of [parent, child]) {
        const reader = await dsh.stock.open(s.header.id, 'read')
        try {
          assert.deepEqual((await reader.read()).events, s.events, 'native events, ids and seqs unchanged')
          assert.equal(reader.inheritedEventCount, s.inherited ?? 0)
        } finally { await reader.close() }
        assert.equal(JSON.parse(readFileSync(join(home, s.header.id, 'binding.json'), 'utf8')).title, `t ${s.header.id}`)
        assert.equal(readFileSync(join(home, s.header.id, 'calls.jsonl'), 'utf8').trim(), JSON.stringify({ id: `r-${s.header.id}` }))
      }
      const index = JSON.parse(readFileSync(join(home, 'index.json'), 'utf8'))
      assert.deepEqual(Object.keys(index.sessions).sort(), ['session-child', 'session-draft', 'session-parent'])
      assert.deepEqual(index.deleted, { gone: { project: 'store/app', at: 5 } })
      assert.equal(JSON.parse(readFileSync(join(state, 'dsh.json'), 'utf8')).layout, 3)
      // Kept for a rollback to a layout-2 build.
      for (const kept of ['store', 'owners.json', 'deleted.json']) assert.ok(existsSync(join(home, kept)), `${kept} is left in place`)
      assert.equal((await M.migrateToLayout3(dsh.ctx, state)).skipped, true)
    } finally { await dsh.close() }
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('a different history already in DSH under the same id fails that session and keeps layout 2; a rerun of the rest is idempotent', async () => {
  const dir = mkdtempSync(join(root, '.dev-test-layout3-'))
  try {
    const one = { header: header('session-one'), events: [ev(0, 1)] }
    const two = { header: header('session-two'), events: [ev(0, 2)] }
    const { state, home } = await layout2(dir, [one, two])
    const dsh = await dshStore(dir)
    try {
      const clash = await dsh.stock.create(header('session-two'))
      await clash.append([ev(0, 99)]); await clash.flush(); await clash.close()
      const report = await M.migrateToLayout3(dsh.ctx, state)
      assert.deepEqual(report.copied, ['session-one'])
      assert.deepEqual(report.failed.map((f) => f.id), ['session-two'])
      assert.equal(report.done, false)
      assert.equal(JSON.parse(readFileSync(join(state, 'dsh.json'), 'utf8')).layout, 2, 'the layout stays 2 so the next start retries')
      const reader = await dsh.stock.open('session-two', 'read')
      try { assert.deepEqual((await reader.read()).events, [ev(0, 99)], 'the existing history is left alone') } finally { await reader.close() }
      // The next start: the copied one is recognised as already there.
      const again = await M.migrateToLayout3(dsh.ctx, state)
      assert.deepEqual(again.present, ['session-one'])
      assert.deepEqual(again.copied, [])
      assert.ok(existsSync(join(home, 'index.json')))
    } finally { await dsh.close() }
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('a layout-3 or fresh home is left alone', async () => {
  const dir = mkdtempSync(join(root, '.dev-test-layout3-'))
  try {
    const state = join(dir, 'state')
    mkdirSync(state, { recursive: true })
    writeFileSync(join(state, 'dsh.json'), JSON.stringify({ version: 1, owner: '/dsh', install: 'a'.repeat(64), layout: 3 }))
    const dsh = await dshStore(dir)
    try {
      assert.equal((await M.migrateToLayout3(dsh.ctx, state)).skipped, true)
      assert.equal(existsSync(join(state, 'sessions', 'index.json')), false)
    } finally { await dsh.close() }
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
