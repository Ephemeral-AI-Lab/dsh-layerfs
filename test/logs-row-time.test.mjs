// The Logs table's Time column fits every row's time: an earlier day of this
// year drops the year ("Dec 10, 4:45 AM", not "Dec 10, 2026, 4:45 AM" cut to
// "Dec 10, 20…"), and the column is wide enough for it.
//   node --test test/logs-row-time.test.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { rowTime } from '../src/client/logs/format.ts'

const t = (key, p = {}) => `${key}${p.n ?? ''}`
const at = (iso) => new Date(iso).getTime()

test('a row time is short: relative, then clock, then day without year, then date', () => {
  const now = at('2026-12-11T09:00:00')
  assert.equal(rowTime(now - 10_000, now, t), 'justNow')
  assert.equal(rowTime(now - 5 * 60_000, now, t), 'minutesAgo5')
  const earlier = rowTime(at('2026-12-10T04:45:00'), now, t)
  assert.doesNotMatch(earlier, /2026/, 'no year for this year')
  assert.match(earlier, /Dec 10/)
  assert.match(earlier, /4:45/)
  assert.ok(earlier.length <= 16, `${earlier} fits the column`)
  assert.match(rowTime(at('2025-03-02T08:00:00'), now, t), /2025/, 'an older year keeps its year')
})

test('the Time column is wide enough for "Dec 10, 12:45 PM"', () => {
  const css = readFileSync(new URL('../src/client/logs/logs.module.css', import.meta.url), 'utf8')
  const width = Number(/\.wTime \{ width: (\d+)px; \}/.exec(css)?.[1])
  assert.ok(width >= 104, `${width}px`)
})
