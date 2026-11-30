// The Trajectory toggle header carries the counts; the old folded summary line
// (duration · versions · checkpoints with singular wording) is gone.
//   node --test test/trajectory-toggle-counts.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8')

test('the toggle header renders the counts in both languages', () => {
  const locale = read('../src/client/views/locale.ts')
  assert.match(locale, /trajCounts: 'Versions created: \{n\} · by tool calls: \{m\}'/)
  assert.match(locale, /trajCountsWindow: 'Versions created: \{n\} · by tool calls: \{m\} · in the loaded window'/)
})

test('the removed folded summary has no locale keys or markup left', () => {
  const locale = read('../src/client/views/locale.ts')
  const view = read('../src/client/views/TrajectoryView.tsx')
  for (const key of ['trajSummaryCheckpointOne', 'trajSummaryVersionOne', 'trajSummaryVersionOneWindow', 'trajSummaryVersions', 'trajSummaryCheckpoints']) {
    assert.ok(!locale.includes(key), `locale still has ${key}`)
    assert.ok(!view.includes(key), `view still has ${key}`)
  }
  assert.ok(!view.includes('timelineSummary'))
})
