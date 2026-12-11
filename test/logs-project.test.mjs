/** `logs.project`'s scan (`projectCalls`) over LayerFS's call log (`home log --detail`, paged). */
import assert from 'node:assert/strict'
import test from 'node:test'
import { projectCalls } from '../src/host/logs/source.ts'
import { writeRows } from './write-class.mjs'

const line = (at, argv, caller = undefined, outcome = 'ok') => ({ v: 1, at, ms: 5, client: 'cli', argv, outcome, ...(caller ? { caller } : {}), tag: 'call:receipt' })

/** A layerfs whose call log holds `lines` (oldest first); `home log` pages newest first by an offset cursor. */
function home(lines) {
  const items = [...lines].reverse().map((l) => ({ logged_at: new Date(l.at).toISOString(), duration_ms: l.ms, client: l.client, argv: l.argv, outcome: l.outcome, tag: l.tag, ...(l.caller ? { caller: l.caller } : {}) }))
  const log = async ({ cursor, limit }) => {
    const from = Number(cursor ?? 0), page = items.slice(from, from + limit)
    return { items: page, ...(from + page.length < items.length ? { next_cursor: String(from + page.length) } : {}) }
  }
  return { lfs: { home: { log } }, discovery: async () => ({ calls: writeRows() }) }
}

test('projectCalls keeps the project\'s calls and its Sandboxes\' calls, newest first', async () => {
  const layerfs = home([
    line(1, ['sandbox', 'create', 's/p', 'made', 'm']),
    line(2, ['workspace', 'exec', 'made:w', '<9 bytes>']),
    line(3, ['workspace', 'exec', 'known:w', '<9 bytes>']),
    line(4, ['workspace', 'exec', 'foreign:w', '<9 bytes>']),
    line(5, ['sandbox', 'create', 's/q', 'foreign', 'm']),
    line(6, ['file', 'write', 's/p', 'main', 'a.txt']),
    line(7, ['file', 'write', 's/q', 'main', 'a.txt']),
    line(8, ['branch', 'commits', 's/p', 'main']),
    line(9, ['file', 'read', 's/p', 'main', 'a.txt'], 'dsh_session-1'),
    line(10, ['workspace', 'commit', 'made:w', '--message', '<3 bytes>']),
  ])
  const answer = await projectCalls(layerfs, 's/p', ['known'])
  assert.deepEqual(answer.lines.map((l) => l.at), [10, 9, 6, 3, 2, 1],
    'Sandboxes made in the scan or listed count; a read outside a session (branch commits) is left out; a session\'s read is kept')
  assert.equal(answer.source, 'layerfs')
  assert.equal(answer.has_more, false)
  const limited = await projectCalls(layerfs, 's/p', ['known'], 2)
  assert.deepEqual(limited.lines.map((l) => l.at), [10, 9])
})

test('projectCalls stops at its scan budget', async () => {
  const lines = Array.from({ length: 30 }, (_, i) => line(i + 1, ['file', 'write', 's/p', 'main', `f${i}`]))
  const answer = await projectCalls(home(lines), 's/p', [], 500, 10)
  assert.equal(answer.scanned, 10)
  assert.equal(answer.has_more, true)
  assert.deepEqual(answer.lines.map((l) => l.at), [30, 29, 28, 27, 26, 25, 24, 23, 22, 21])
})

test('projectCalls finds a session\'s places from its binding events: its own Sandboxes, and a handle only while it was mounted', async () => {
  const minute = 60_000
  const layerfs = home([
    // layout 4: `sandbox create` names no project, so the scan cannot tie these to it
    line(1 * minute, ['sandbox', 'create', 'dsh-abc']),
    line(2 * minute, ['workspace', 'exec', 'dsh-abc:main', '<9 bytes>']),
    line(3 * minute, ['workspace', 'exec', 'host:feature', '<9 bytes>']),
    line(5 * minute, ['workspace', 'exec', 'host:feature', '<9 bytes>']),
    line(6 * minute, ['workspace', 'exec', 'other:w', '<9 bytes>']),
  ])
  const before = await projectCalls(layerfs, 's/p', [])
  assert.deepEqual(before.lines.map((l) => l.at), [], 'without events nothing ties these calls to the project')
  const places = { sandboxes: ['dsh-abc'], handles: [{ handle: 'host:feature', from: 3 * minute, to: 4 * minute }] }
  const answer = await projectCalls(layerfs, 's/p', [], 500, undefined, places)
  assert.deepEqual(answer.lines.map((l) => l.at), [3 * minute, 2 * minute, 1 * minute], 'host:feature counts only inside its mount; a later reuse of the handle does not')
})

test('projectCalls without events: a layout-4 mount of the project counts its Workspace handle until its unmount, not the whole shared Sandbox', async () => {
  const layerfs = home([
    line(1, ['sandbox', 'create', 'shared', '--machine', 'docker']),
    line(2, ['workspace', 'mount', 's/p', 'feat', '--sandbox', 'shared', '--name', 'w']),
    line(3, ['workspace', 'exec', 'shared:w', '<9 bytes>']),
    line(4, ['workspace', 'exec', 'shared:other', '<9 bytes>']),
    line(5, ['workspace', 'mount', 's/p', 'main', '--host', '--name', 'h']),
    line(6, ['workspace', 'exec', 'host:h', '<9 bytes>']),
    line(7, ['workspace', 'unmount', 'shared:w']),
    line(8, ['workspace', 'exec', 'shared:w', '<9 bytes>']),
    line(9, ['workspace', 'mount', 's/q', 'main', '--sandbox', 'shared', '--name', 'q']),
  ])
  const answer = await projectCalls(layerfs, 's/p', [])
  assert.deepEqual(answer.lines.map((l) => l.at), [7, 6, 5, 3, 2],
    'its mounts and the calls on shared:w and host:h while mounted; another Workspace in the shared Sandbox, a reuse after the unmount and another project\'s mount are left out')
})
