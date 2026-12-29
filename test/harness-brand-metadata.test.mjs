// Host-side DeepSeek Harness brand metadata: one canonical object on every
// invocation receipt, preserved into TraceOp/CallLabel, never in CLI argv or
// Commit text, and never duplicated by repeated calls or receipt merges.
//   node --test test/harness-brand-metadata.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-harness-meta-'))
await build({
  absWorkingDir: root,
  stdin: {
    contents: [
      "export * from './src/host/layerfs/tracing.ts'",
      "export { toOp } from './src/host/sessions/trace.ts'",
      "export * from './src/shared/harness-meta.ts'",
    ].join('\n'),
    resolveDir: root,
    loader: 'ts',
  },
  outfile: join(out, 'meta.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  logLevel: 'error',
})
const M = await import(pathToFileURL(join(out, 'meta.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))

const COMMIT = '12' + 'a'.repeat(64)
const EXPECTED = {
  source: 'deepseek-harness',
  integration: 'dsh-layerfs',
  brand: 'DeepSeek Harness',
  productLabel: 'LayerFS powered by DeepSeek Harness',
}
const line = (extra = {}) => ({
  v: 1, at: 100, ms: 5, client: 'cli',
  argv: ['workspace', 'commit', 'ws', '--message', '<12 bytes>'],
  outcome: 'ok', kind: 'Committed', commit: COMMIT,
  caller: 'dsh_session-1', tag: 'call-1:r1', ...extra,
})
const identity = {
  origin: 'tool', sessionId: 'session-1', project: 'store/project', turn: 2,
  toolCallId: 'call-1', caller: 'dsh_session-1', workspace: 'ws',
}

test('receiptFromLine adds one canonical brand object and preserves provenance fields', () => {
  const receipt = M.receiptFromLine(line(), identity, 'r1')
  assert.deepEqual(receipt.brand, EXPECTED)
  assert.deepEqual(Object.keys(receipt.brand).sort(), ['brand', 'integration', 'productLabel', 'source'])
  assert.equal(receipt.origin, 'tool')
  assert.equal(receipt.sessionId, 'session-1')
  assert.equal(receipt.turn, 2)
  assert.equal(receipt.toolCallId, 'call-1')
  assert.equal(receipt.caller, 'dsh_session-1')
  assert.equal(receipt.project, 'store/project')
  assert.equal(receipt.versions[0].id, COMMIT)
  assert.equal(receipt.at, 100)
  assert.equal(receipt.ms, 5)
  assert.deepEqual(receipt.argv, M.portableArgv(line().argv))
  assert.doesNotMatch(receipt.argv.join(' '), /DeepSeek Harness|LayerFS powered by/)
})

test('traceInvocation carries brand metadata for Agent and Host calls without changing origin/tagging', async () => {
  const receipts = []
  const run = (extra) => M.withTraceContext({ ...identity, ...extra, record: async (row) => receipts.push(row) }, () =>
    M.traceInvocation('file.write', async () => ({ commit: COMMIT }), 'store/project', undefined,
      () => ({ argv: ['file', 'write', 'store/project', 'main', '/src/a.ts'] })))
  await run({})
  await run({ origin: 'host', hostKind: 'checkpoint', toolCallId: undefined })
  assert.equal(receipts.length, 2)
  for (const receipt of receipts) {
    assert.deepEqual(receipt.brand, EXPECTED)
    assert.equal(Object.keys(receipt.brand).length, 4)
    assert.doesNotMatch(receipt.argv.join(' '), /DeepSeek Harness|LayerFS powered by/)
  }
  assert.equal(receipts[0].origin, 'tool')
  assert.equal(receipts[0].turn, 2)
  assert.equal(receipts[0].toolCallId, 'call-1')
  assert.match(receipts[0].tag, /^call-1:/)
  assert.equal(receipts[1].origin, 'host')
  assert.match(receipts[1].tag, /^host\.checkpoint:/)
  assert.notEqual(receipts[0].tag, receipts[1].tag)
})

test('repeated receipts and receipt merges never nest or duplicate the brand object', () => {
  const a = M.receiptFromLine(line(), identity, 'r1')
  const b = M.receiptFromLine(line({ tag: 'call-1:r2' }), identity, 'r2')
  const merged = M.mergeInvocations([a], [b, { ...a, brand: { ...EXPECTED, token: 'must-not-survive' } }])
  assert.equal(merged.length, 2)
  for (const row of merged) {
    assert.equal(Object.keys(row).filter((key) => key === 'brand').length, 1)
    assert.deepEqual(row.brand, EXPECTED)
    assert.deepEqual(Object.keys(row.brand).sort(), ['brand', 'integration', 'productLabel', 'source'])
  }
  assert.equal(JSON.parse(JSON.stringify(a)).brand.productLabel, EXPECTED.productLabel)
  assert.equal(Object.keys(a).filter((key) => key === 'brand').length, 1)
  assert.equal(JSON.stringify(a).match(/"brand":\{"source"/g)?.length, 1)
})

test('toOp preserves the receipt brand for the UI-facing Trajectory contract', () => {
  const receipt = M.receiptFromLine(line(), identity, 'r1')
  const op = M.toOp(receipt, [], 'main')
  assert.deepEqual(op.brand, EXPECTED)
  assert.equal(op.id, 'r1')
  assert.equal(op.origin, 'tool')
  assert.equal(op.operation, 'workspace.commit')
  assert.equal(op.versions[0].id, COMMIT)
  assert.equal(op.versions[0].effect, 'created')
})

test('brandMetadataOf keeps only the four canonical fields', () => {
  const clean = M.brandMetadataOf({ ...EXPECTED, token: 'secret', absolutePath: '/x' })
  assert.deepEqual(clean, EXPECTED)
  assert.equal(Object.keys(clean).length, 4)
  assert.equal(M.brandMetadataOf({ source: 'other' }), undefined)
  assert.equal(M.brandMetadataOf(null), undefined)
  assert.equal(M.HARNESS_BRAND_METADATA.productLabel, 'LayerFS powered by DeepSeek Harness')
})

test('the Logs host join exposes the canonical brand on CallLabel', () => {
  const source = readFileSync(new URL('../src/host/logs/index.ts', import.meta.url), 'utf8')
  assert.match(source, /brandMetadataOf\(receipt\?\.brand\)/)
  assert.match(source, /\.\.\.\(brand \? \{ brand \} : \{\}\)/)
  const traceSource = readFileSync(new URL('../src/host/sessions/trace.ts', import.meta.url), 'utf8')
  assert.match(traceSource, /brandMetadataOf\(receipt\?\.brand\)/)
})
