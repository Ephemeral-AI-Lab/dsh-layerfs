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
  assert.match(page, /\{line\.caller\s*\? <LinkButton[^>]*onClick=\{\(\) => onCaller\(line\.caller!\)\}>\{line\.caller\}<\/LinkButton>\s*: <span className=\{css\.muted\}>—<\/span>\}/)
  const work = readFileSync(new URL('../src/client/logs/WorkView.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(work, /CallerName|callerName/, 'the rail and group rows show the id, not a kind + short name')
  assert.match(work, /<CallerId id=\{entry\.root\}/)
  assert.match(work, /<CallerId id=\{root\}/)
  assert.match(page, /onCaller=\{\(by\) => set\(\{ by, tag: undefined \}\)\}/)
})

test('the call detail lists the caller', () => {
  assert.match(detail, /<Fact label=\{t\('factCaller'\)\} mono>\{line\.caller\}<\/Fact>/)
})
