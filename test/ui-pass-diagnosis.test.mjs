// UI pass 2026-12-10 (Doctor off, so the pages carry the diagnosis): a broken
// PostgreSQL Store's tip falls back to this computer's last check, the visible
// line is its first clause, and an in-use refusal names its own holders.
//   node --test test/ui-pass-diagnosis.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-ui-diagnosis-'))
await build({
  absWorkingDir: root,
  stdin: { contents: "export { storeTip, tipLine, inUseLine } from './src/client/storage/model.ts'\nexport { locales } from './src/client/storage/locale.ts'\n", resolveDir: root, loader: 'ts' },
  outfile: join(out, 'm.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24', logLevel: 'warning',
  external: ['react', 'react-dom', 'clsx', '@deepseek-ai/*'],
})
const M = await import(pathToFileURL(join(out, 'm.mjs')).href)
rmSync(out, { recursive: true, force: true })
const en = M.locales['en-US'] ?? Object.values(M.locales)[0]
const t = (key, vars = {}) => String(en[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? `{${k}}`)

const ERR = 'this computer cannot reach the server at 192.168.2.129:55896: PostgreSQL connection not established; SQLSTATE unavailable; credentials and driver error text omitted'

test('a broken PostgreSQL Store with no sentence of its own: the tip is the last check, the line its first clause', () => {
  const s = { name: 'rpg-m5', kind: 'postgresql', state: 'broken', reason: 'unreachable', message: null, fix: null, postgresql: { host: { ok: false, error: ERR } } }
  assert.equal(M.storeTip(s, t), ERR)
  assert.equal(M.tipLine(ERR), 'this computer cannot reach the server at 192.168.2.129:55896: PostgreSQL connection not established')
  assert.equal(M.storeTip({ ...s, message: 'LayerFS says so' }, t), 'LayerFS says so', 'LayerFS\'s own sentence first')
  assert.equal(M.storeTip({ ...s, state: 'ready' }, t), undefined, 'only a broken Store')
})

test('an in-use refusal names its holders in words; none named, no line', () => {
  const holders = [...Array(5)].map(() => ({ kind: 'mount', entity: 'work', sandbox: null })).concat([{ entity: 'ci' }])
  const j = { error: { code: 'InUse', message: 'mounts active: 6 holder(s)', detail: { holders } } }
  // the holders are the ones at the failure, not now (finding Q): the line says so, and dates them when it can
  assert.equal(M.inUseLine(j, t), 'When it failed, 6 mounts from work, ci held it. Retry once they are unmounted.')
  assert.equal(M.inUseLine(j, t, '07:12'), 'When it failed at 07:12, 6 mounts from work, ci held it. Retry once they are unmounted.')
  assert.equal(M.inUseLine({ error: { code: 'InUse', message: 'x', detail: {} } }, t), null)
  assert.equal(M.inUseLine({ error: { code: 'Failed', message: 'x', detail: { holders } } }, t), null, 'only an in-use refusal')
})
