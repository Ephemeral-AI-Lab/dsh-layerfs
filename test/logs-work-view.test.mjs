import assert from 'node:assert/strict'
import test from 'node:test'
import { arrange, BURST_GAP_MS, burstSteps, callerRoot, familiesOf, foldSummary, isBackground, railOf, rootFilter, rootOfFilter, whoOf } from '../src/client/logs/view.ts'
import { callerMatches } from '../src/shared/logs.ts'

const T = 1_765_000_000_000
const line = (at, caller, argv, extra = {}) => ({ v: 1, at, ms: 1, client: 'cli', argv, outcome: 'ok', ...(caller ? { caller } : {}), ...extra })
const key = (l) => `${l.at}|${l.argv.join(' ')}|${l.caller}`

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
  assert.equal(isBackground(line(T, 'dsh_s1', ['commit', 'create'], { tag: 'host.checkpoint:r3' })), false, 'a checkpoint save is a write')
  assert.equal(isBackground(line(T, 'dsh-admin', ['workspace', 'mount', 'x'])), false, 'a write')
  assert.equal(isBackground(line(T, 'dsh-admin', ['branch', 'list'], { outcome: 'NotFound' })), false, 'a refusal')
  assert.equal(isBackground(line(T, 'claude_code_a', ['branch', 'list'])), false, 'an agent read')
})

test('arrange: background folds by minute, one caller\'s work becomes a burst, others stay single', () => {
  const lines = [
    line(T + 50_000, 'dsh-admin', ['store', 'list']),
    line(T + 40_000, 'claude_code_a', ['workspace', 'unmount', 'h:x']),
    line(T + 39_000, 'dsh-admin', ['branch', 'list']),
    line(T + 30_000, 'claude_code_a_agent_s', ['workspace', 'exec', 'h:x']),
    line(T + 20_000, 'claude_code_a', ['workspace', 'mount', 'p']),
    line(T + 10_000, 'user_me', ['branch', 'get', 'p', 'main']),
  ]
  const items = arrange(lines, key, false)
  assert.deepEqual(items.map((i) => i.kind), ['fold', 'burst', 'line'])
  assert.equal(items[0].lines.length, 2, 'both dsh-admin reads of that minute')
  assert.equal(items[1].root, 'claude_code_a')
  assert.deepEqual(items[1].lines.map((l) => l.argv[1]), ['unmount', 'exec', 'mount'], 'the subagent joins its root\'s burst')
  assert.equal(items[2].line.caller, 'user_me')
  const shown = arrange(lines, key, true)
  assert.equal(shown.filter((i) => i.kind === 'line' && i.background).length, 2, 'shown background reads are greyed lines')
  assert.equal(shown.filter((i) => i.kind === 'fold').length, 0)
})

test('a gap longer than BURST_GAP_MS, or another caller between, ends a burst', () => {
  const lines = [
    line(T + BURST_GAP_MS + 2_000, 'codex_t', ['file', 'write', 'a']),
    line(T + 1_000, 'codex_t', ['file', 'write', 'b']),
    line(T + 500, 'user_me', ['file', 'write', 'c']),
    line(T, 'codex_t', ['file', 'write', 'd']),
  ]
  assert.deepEqual(arrange(lines, key, false).map((i) => i.kind), ['line', 'line', 'line', 'line'])
})

test('burst steps run oldest first, repeats counted; fold summary names its calls and callers', () => {
  const lines = [
    line(T + 4, 'c', ['workspace', 'unmount']), line(T + 3, 'c', ['workspace', 'exec']), line(T + 2, 'c', ['workspace', 'exec']),
    line(T + 1, 'c', ['workspace', 'exec']), line(T, 'c', ['workspace', 'mount']),
  ]
  assert.deepEqual(burstSteps(lines), [{ op: 'workspace mount', times: 1 }, { op: 'workspace exec', times: 3 }, { op: 'workspace unmount', times: 1 }])
  const fold = foldSummary([line(T, 'dsh-admin', ['branch', 'list']), line(T, 'dsh-admin', ['branch', 'list']), line(T, 'dsh_s1', ['store', 'get'], { dsh: { sessionId: 's1', title: 'Greeting', match: 'tag' } })])
  assert.deepEqual(fold.ops, [{ op: 'branch.list', calls: 2 }, { op: 'store.get', calls: 1 }])
  assert.deepEqual(fold.callers, [{ root: 'dsh-admin', calls: 2 }, { root: 'dsh_s1', calls: 1, title: 'Greeting' }])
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
