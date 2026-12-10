// D0 caller values (docs/specs/caller/SPEC.md §4): root, subagent, admin,
// separator cleaning, and the caller helpers shared by host and client.
//   node --test test/caller.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = mkdtempSync(join(tmpdir(), 'dsh-caller-'))
await build({ stdin: { contents: "export * from './src/host/layerfs/caller.ts'; export * from './src/shared/logs.ts'", resolveDir: process.cwd(), loader: 'ts' }, outfile: join(root, 'caller.mjs'), bundle: true, platform: 'node', format: 'esm', target: 'node24' })
const L = await import(pathToFileURL(join(root, 'caller.mjs')))

test('callerFor: root, subagent, and admin callers', () => {
  assert.equal(L.callerFor('session-abc'), 'dsh_session-abc')
  assert.equal(L.callerFor('sub-id', 'session-abc'), 'dsh_session-abc_agent_sub-id')
  assert.equal(L.callerFor({ sessionId: 'sub-id', rootId: 'session-abc' }), 'dsh_session-abc_agent_sub-id')
  assert.equal(L.callerFor(undefined), 'dsh-admin')
  assert.equal(L.callerFor({}), 'dsh-admin')
})

test('caller cleaning: underscore is only the root/subagent separator', () => {
  assert.equal(L.callerPart('a_b c/dé'), 'a-b-c-d-')
  assert.equal(L.callerFor('root_x'), 'dsh_root-x')
  assert.equal(L.callerFor('sub_x', 'root_y'), 'dsh_root-y_agent_sub-x')
  assert.equal(L.parseDshCaller('dsh_root-y_agent_sub-x')?.sessionId, 'sub-x')
  assert.equal(L.parseDshCaller('dsh_root-x')?.sessionId, 'root-x')
  assert.equal(L.parseDshCaller('dsh-admin'), undefined)
})

test('caller prefixes and matching follow LayerFS --by', () => {
  assert.equal(L.callerTreePrefix('root'), 'dsh_root_')
  assert.equal(L.callerMatches('dsh_root', 'dsh_root_'), true)
  assert.equal(L.callerMatches('dsh_root_agent_sub', 'dsh_root_'), true)
  assert.equal(L.callerMatches('dsh_root2', 'dsh_root_'), false)
  assert.equal(L.callerMatches(null, 'dsh_root_'), false)
  assert.equal(L.callerMatches('dsh_root_agent_sub', 'dsh_root_agent_sub'), true)
  assert.equal(L.callerMatches('dsh_root_agent_sub', 'other,dsh_root_'), true)
})

test('receipt tags: the receipt id is the final colon-separated segment', () => {
  assert.equal(L.receiptOfTag('toolcall:abc123'), 'abc123')
  assert.equal(L.receiptOfTag('host.checkpoint:abc123'), 'abc123')
  assert.equal(L.stepOfTag('toolcall:abc123'), 'toolcall')
  assert.equal(L.stepOfTag('host.checkpoint:abc123'), 'host.checkpoint')
  assert.equal(L.receiptOfTag('not-a-receipt'), undefined)
})
