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

test('a DSH session\'s call names its session; another caller is shown as given and filters on press', () => {
  assert.match(page, /line\.dsh\s*\? <SessionLabel api=\{api\} t=\{t\} label=\{line\.dsh\} \/>\s*: line\.caller\s*\? <LinkButton[^>]*onClick=\{\(\) => onCaller\(line\.caller!\)\}>\{line\.caller\}<\/LinkButton>\s*: <span className=\{css\.muted\}>—<\/span>/)
  assert.match(page, /onCaller=\{\(by\) => set\(\{ by \}\)\}/)
})

test('the call detail lists the caller', () => {
  assert.match(detail, /<Fact label=\{t\('factCaller'\)\} mono>\{line\.caller\}<\/Fact>/)
})
