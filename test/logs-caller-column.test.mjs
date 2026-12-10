import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'

const page = readFileSync(new URL('../src/client/logs/LogsPage.tsx', import.meta.url), 'utf8')
const detail = readFileSync(new URL('../src/client/logs/CallDetail.tsx', import.meta.url), 'utf8')

test('the Logs table\'s last column is the caller (it replaced Session)', () => {
  assert.doesNotMatch(page, /t\('colSession'\)/)
  const heads = [...page.matchAll(/<th role="columnheader"[^>]*>\{t\('(col\w+)'\)\}/g)].map((m) => m[1])
  assert.deepEqual(heads, ['colTime', 'colClient', 'colCommand', 'colOutcome', 'colMs', 'colSaved', 'colCaller'])
})

test('every call shows its caller id (a session too, its title in the tip) and filters on press', () => {
  assert.doesNotMatch(page, /SessionLabel/)
  assert.match(page, /\{line\.caller\s*\? <LinkButton[^>]*onClick=\{\(\) => onCaller\(line\.caller!\)\}>\{shortCaller\(line\.caller\)\}<\/LinkButton>\s*: <span className=\{css\.muted\}>—<\/span>\}/)
  const work = readFileSync(new URL('../src/client/logs/WorkView.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(work, /CallerName|callerName/, 'the rail and group rows show the id, not a kind + short name')
  assert.match(work, /<CallerId id=\{entry\.root\}/)
  assert.match(page, /onCaller=\{\(by\) => set\(\{ by, tag: undefined \}\)\}/)
})

test('the call detail lists the caller', () => {
  assert.match(detail, /<DetailFact label=\{t\('factCaller'\)\} mono>\{line\.caller\}<\/DetailFact>/)
})

test('a caller shows as its short id: the kind prefix dropped, a session id cut to 8, never mid-word', async () => {
  const { shortCaller } = await import('../src/client/logs/view.ts')
  assert.equal(shortCaller('claude_code_a5903689-62b1-4c3d-9e8f-0123456789ab'), 'a5903689')
  assert.equal(shortCaller('claude_code_a5903689-62b1-4c3d-9e8f-0123456789ab_agent_review'), 'a5903689_agent_review')
  assert.equal(shortCaller('codex_019a2b3c-4d5e-6f70-8192-a3b4c5d6e7f8'), '019a2b3c')
  assert.equal(shortCaller('dsh_session-20261211-abcdef'), '20261211')
  assert.equal(shortCaller('user_yifan'), 'yifan')
  assert.equal(shortCaller('dsh-admin'), 'dsh-admin')
  assert.equal(shortCaller('claude_code_design_spec_fixture'), 'design_spec_fixture')
})
