import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import * as view from '../src/client/logs/view.ts'
import { callerRoot, familiesOf, isBackground, railOf, rootFilter, rootOfFilter, whoOf } from '../src/client/logs/view.ts'
import { callerMatches } from '../src/shared/logs.ts'
import { marked } from './write-class.mjs'

const T = 1_765_000_000_000
const line = (at, caller, argv, extra = {}) => marked({ v: 1, at, ms: 1, client: 'cli', argv, outcome: 'ok', ...(caller ? { caller } : {}), ...extra })

test('callers: who, root and the filter a root becomes', () => {
  assert.equal(whoOf('dsh-admin'), 'background')
  assert.equal(whoOf('dsh_session-1'), 'session')
  assert.equal(whoOf('claude_code_abc'), 'agent')
  assert.equal(whoOf('codex_t1'), 'agent')
  assert.equal(whoOf('user_yifan'), 'person')
  assert.equal(whoOf(undefined), 'other')
  assert.equal(callerRoot('claude_code_abc-1_agent_poll'), 'claude_code_abc-1')
  assert.equal(callerRoot('claude_code_abc-1_fork_x'), 'claude_code_abc-1')
  assert.equal(callerRoot('claude_code_abc-1_btw'), 'claude_code_abc-1')
  assert.equal(callerRoot('codex_t9_agent_a'), 'codex_t9')
  assert.equal(callerRoot('dsh_session-1_agent_session-2'), 'dsh_session-1')
  assert.equal(callerRoot('user_yifan'), 'user_yifan')
  // a root's filter covers what nests below it, with LayerFS's own `--by` rule
  for (const c of ['claude_code_abc-1', 'claude_code_abc-1_agent_poll', 'claude_code_abc-1_btw']) assert.ok(callerMatches(c, rootFilter('claude_code_abc-1')), c)
  assert.ok(!callerMatches('claude_code_abc-12', rootFilter('claude_code_abc-1')) || rootFilter('claude_code_abc-1').endsWith('_'))
  assert.equal(rootFilter('dsh-admin'), 'dsh-admin')
  assert.equal(rootOfFilter(rootFilter('dsh_session-1')), 'dsh_session-1')
  assert.equal(rootOfFilter('dsh-admin'), 'dsh-admin')
  assert.equal(rootOfFilter('a,b'), undefined)
})

test('background is a read DSH made for itself; writes, refusals, agents and tool calls are work', () => {
  assert.equal(isBackground(line(T, 'dsh-admin', ['branch', 'list'])), true)
  assert.equal(isBackground(line(T, 'dsh_s1', ['store', 'get', 'lab'])), true, 'a session screen refreshing')
  assert.equal(isBackground(line(T, 'dsh_s1', ['workspace', 'status'], { tag: 'call_1:r1' })), false, 'the session agent\'s own call')
  assert.equal(isBackground(line(T, 'dsh_s1', ['workspace', 'status'], { tag: 'host.view:r2' })), true, 'the host viewing the session')
  assert.equal(isBackground(line(T, 'dsh_s1', ['workspace', 'commit', 's:w'], { tag: 'host.checkpoint:r3' })), false, 'a checkpoint save is a write')
  assert.equal(isBackground(line(T, 'dsh-admin', ['workspace', 'mount', 'x'])), false, 'a write')
  assert.equal(isBackground(line(T, 'dsh-admin', ['branch', 'list'], { outcome: 'NotFound' })), false, 'a refusal')
  assert.equal(isBackground(line(T, 'claude_code_a', ['branch', 'list'])), false, 'an agent read')
})

test('every call is its own row: nothing is batched into bursts or folds', () => {
  for (const name of ['arrange', 'burstSteps', 'foldSummary', 'BURST_GAP_MS', 'FOLD_MS']) assert.equal(view[name], undefined, name)
  const page = readFileSync(new URL('../src/client/logs/LogsPage.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(page, /GroupRow|openGroups/)
  assert.match(page, /\{shown\.map\(\(line\) => \{/)
  assert.match(page, /const shown = counted/, 'the rows are the loaded calls, background left out unless shown')
})

test('rail groups callers (agents first, background last) with calls and writes; families keep a fixed order', () => {
  const lines = [
    line(T + 3, 'dsh-admin', ['branch', 'list']),
    line(T + 2, 'user_me', ['store', 'list']),
    line(T + 1, 'claude_code_a_btw', ['workspace', 'mount', 'p']),
    line(T, 'claude_code_a', ['workspace', 'list']),
  ]
  const rail = railOf(lines)
  assert.deepEqual(rail.map((e) => [e.root, e.who, e.calls, e.writes]), [['claude_code_a', 'agent', 2, 1], ['user_me', 'person', 1, 0], ['dsh-admin', 'background', 1, 0]])
  const families = familiesOf([...lines, line(T, 'x', ['zeta', 'go']), line(T, 'x', ['file', 'write', 'f'])])
  assert.deepEqual(families.map((f) => f.family), ['workspace', 'branch', 'file', 'store', 'zeta'])
  assert.deepEqual(families[0], { family: 'workspace', calls: 2, writes: 1, ops: [{ op: 'workspace.list', calls: 1 }, { op: 'workspace.mount', calls: 1 }] })
})

test('rail: a chosen caller counts the calls loaded for it now, the others keep theirs', () => {
  const T = Date.parse('2026-12-11T00:00:00Z')
  const before = railOf([
    line(T, 'dsh_10686abd', ['branch', 'fork', 'tutorial/tiny-site', 'b']), line(T - 1, 'dsh_10686abd', ['file', 'read', 'a/b']),
    line(T - 2, 'claude_code_x', ['file', 'write', 'a/b']),
  ])
  assert.equal(before.find((e) => e.root === 'dsh_10686abd').calls, 2)
  // Load older: 90 of the session's calls (its subagents' too) are loaded under its filter
  const loaded = Array.from({ length: 90 }, (_, i) => line(T - 10 - i, i % 3 ? 'dsh_10686abd' : 'dsh_10686abd_agent_s2', i % 2 ? ['workspace', 'status', 's:w'] : ['branch', 'fork', 'a/b', `b${i}`]))
  const rail = view.railWith(before, loaded, 'dsh_10686abd')
  const chosen = rail.find((e) => e.root === 'dsh_10686abd')
  assert.equal(chosen.calls, 90, 'the rail says what the table holds')
  assert.equal(chosen.writes, 45)
  assert.equal(rail.find((e) => e.root === 'claude_code_x').calls, 1, 'other callers keep their counts')
  // nothing loaded for it (yet): 0, still listed
  assert.equal(view.railWith(before, [], 'dsh_10686abd').find((e) => e.root === 'dsh_10686abd').calls, 0)
})
