import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { pinnedFirst } from '../src/client/projects/session-visibility.ts'
import { searchSessions, SEARCH_LIMIT } from '../src/client/projects/search.ts'

const rows = (...ids) => ids.map((sessionId) => ({ sessionId }))
const ids = (list) => list.map((s) => s.sessionId)

test('pinned conversations lead their project in pin order; the rest keep theirs', () => {
  assert.deepEqual(ids(pinnedFirst(rows('a', 'b', 'c', 'd'), ['d', 'zz', 'b'])), ['d', 'b', 'a', 'c'])
  assert.deepEqual(ids(pinnedFirst(rows('a', 'b'), undefined)), ['a', 'b'])
  assert.deepEqual(ids(pinnedFirst(rows('a', 'b'), [])), ['a', 'b'])
})

test('the project row orders its sessions pinned-first from DSH\'s pin list', () => {
  const list = readFileSync(new URL('../src/client/projects/ProjectList.tsx', import.meta.url), 'utf8')
  assert.match(list, /pinnedFirst\(visibleProjectSessions\(read\.sessions, titles, selected\), pins\)/)
})

const recent = [
  { project: 's/old', lastActivity: 1, sessionIds: ['s-old-1'] },
  { project: 's/app', projectId: 'p-app', lastActivity: 9, sessionIds: ['s-app-1', 's-app-2', 's-draft'] },
]
const summaries = { 's-app-1': { title: 'Fix the Login page' }, 's-app-2': { title: 'Deploy notes' }, 's-draft': { blank: true }, 's-old-1': { title: 'login audit' } }
const name = (r) => r.project.split('/')[1]

test('search matches title, project name and session id, case-insensitive, newest project first', () => {
  assert.deepEqual(searchSessions('LOGIN', recent, summaries, name).map((h) => h.sessionId), ['s-app-1', 's-old-1'])
  assert.deepEqual(searchSessions('app', recent, summaries, name).map((h) => h.sessionId), ['s-app-1', 's-app-2'], 'project name; the unused draft never matches')
  assert.deepEqual(searchSessions('old-1', recent, summaries, name).map((h) => h.sessionId), ['s-old-1'], 'session id')
  const hit = searchSessions('deploy', recent, summaries, name)[0]
  assert.deepEqual(hit, { sessionId: 's-app-2', title: 'Deploy notes', project: 's/app', projectId: 'p-app', projectName: 'app', archived: false })
})

test('an archived conversation still matches, marked archived (it offers Unarchive)', () => {
  const [hit] = searchSessions('deploy', recent, summaries, name, ['s-app-2'])
  assert.equal(hit.archived, true)
  const view = readFileSync(new URL('../src/client/projects/SearchResults.tsx', import.meta.url), 'utf8')
  assert.match(view, /services\.unarchive!\(hit\.sessionId\)/, 'Unarchive goes through DSH\'s uiWorkspace.unarchiveSession')
  assert.match(view, /hit\.archived\s*\? setNote\(\{ kind: 'info', message: t\('archivedCannotOpen'\) \}\)/, 'pressing an archived result explains instead of opening')
})

test('a blank query finds nothing and results stop at the limit', () => {
  assert.deepEqual(searchSessions('   ', recent, summaries, name), [])
  const many = [{ project: 's/big', lastActivity: 1, sessionIds: Array.from({ length: 30 }, (_, i) => `x${i}`) }]
  assert.equal(searchSessions('x', many, {}, name).length, SEARCH_LIMIT)
})

test('the header switch has no fill: the mark is grey in the DSH view, in its colours in the LayerFS view', () => {
  const view = readFileSync(new URL('../src/client/projects/WorkspacesView.tsx', import.meta.url), 'utf8')
  const styles = readFileSync(new URL('../src/client/projects/workspaces.module.css', import.meta.url), 'utf8')
  assert.match(view, /<LayerfsGlyph size=\{16\} mono=\{!layerfs\} \/>/)
  assert.doesNotMatch(styles.match(/\.switchOn \{[^}]*\}/)[0], /background/)
  assert.match(view, /data-layerfs-search-button/)
  assert.match(view, /<SearchResults query=\{query\}/)
})
