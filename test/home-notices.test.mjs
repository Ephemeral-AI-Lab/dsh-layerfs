import assert from 'node:assert/strict'
import test from 'node:test'
import { compareNeeds, visibleFailures } from '../src/client/storage/home-notices.ts'

test('Home priority is independent of inventory order, including ties', () => {
  const keys = ['setup', 'job:a', 'job:b', 'unavailable:m', 'unreachable:m', 'gone:m', 'record:m', 'needs:m', 'down:s', 'stopped:m']
  assert.deepEqual(keys.toReversed().map(key => ({ key })).sort(compareNeeds).map(n => n.key), keys)
})

test('only an actual later success clears the same failure; dismissed and removed Stores clear', () => {
  const failed = { id: 'a', kind: 'backup', store: 'books', ended: 10, outcome: 'failed' }
  const stores = [{ name: 'books' }]
  const unknown = { ...failed, id: 'b', ended: 11, outcome: 'unknown' }
  const success = { ...unknown, id: 'c', ended: 12, outcome: 'succeeded' }
  assert.deepEqual(visibleFailures([failed, unknown], stores, new Set()), [failed, unknown])
  assert.deepEqual(visibleFailures([failed, unknown, success], stores, new Set()), [])
  assert.deepEqual(visibleFailures([failed], stores, new Set(['a'])), [])
  assert.deepEqual(visibleFailures([failed], [], new Set()), [])
})

test('a failed restore of a Store that does not exist names that, links nowhere and expires after a day', async () => {
  const { storeGone, GONE_STORE_NOTICE_MS } = await import('../src/client/storage/home-notices.ts')
  const day = GONE_STORE_NOTICE_MS
  const restore = { id: 'r', kind: 'restore', store: 'demo-services', target: 'r2', ended: 1000, error: { code: 'InvalidInput', message: 'Store demo-services is a PostgreSQL database' } }
  const stores = [{ name: 'books' }]
  assert.equal(storeGone(restore, stores), true)
  assert.equal(storeGone(restore, [{ name: 'demo-services' }]), false)
  assert.equal(storeGone({ kind: 'backup', store: 'gone' }, stores), false, 'only a restore makes its Store')
  assert.deepEqual(visibleFailures([restore], stores, new Set(), 1000 + day - 1), [restore], 'shown within the day')
  assert.deepEqual(visibleFailures([restore], stores, new Set(), 1000 + day + 1), [], 'expired after it (the 3080 one was 10 days old)')
  assert.deepEqual(visibleFailures([restore], stores, new Set()), [restore], 'no clock: no expiry')
  assert.deepEqual(visibleFailures([restore], stores, new Set(['r'])), [], 'dismissable as before')
  const kept = { ...restore, store: 'books' }
  assert.deepEqual(visibleFailures([kept], stores, new Set(), 1000 + 10 * day), [kept], 'a failure of a Store that exists does not expire')
  const { readFileSync } = await import('node:fs')
  const page = readFileSync(new URL('../src/client/storage/HomeOverview.tsx', import.meta.url), 'utf8')
  assert.match(page, /storeGone\(j, view\.stores\)\s*\? <span data-store-gone=\{j\.store\}>/)
  assert.match(page, /visibleFailures\(props\.jobs, view\.stores, props\.dismissed, now\)/)
})
