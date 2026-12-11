// The history tree's name tags (src/client/files/graph-model.ts placeTags): a session
// Branch and the fork that carries on along its lane both keep a selectable tag; and the
// time axis (axisSteps) reaches the newest Commit.
//   node --test test/history-tags.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = mkdtempSync(join(tmpdir(), 'dsh-history-tags-'))
await build({
  absWorkingDir: root, entryPoints: { graph: 'src/client/files/graph-model.ts', tree: 'src/client/files/tree-model.ts' }, outdir: out,
  bundle: true, format: 'esm', platform: 'node', target: 'node24', logLevel: 'warning', outExtension: { '.js': '.mjs' },
})
const { placeTags, axisSteps } = await import(pathToFileURL(join(out, 'graph.mjs')).href)
const { treeLayout } = await import(pathToFileURL(join(out, 'tree.mjs')).href)
process.on('exit', () => rmSync(out, { recursive: true, force: true }))

const branch = (name, head, forkedFrom = null) => ({ name, head, base: '32a', forkedFrom })
const commit = (id, b, parent, at) => ({ id, branch: b, message: id, at, parent })
const run = (name, ids, from, t0) => ({ items: ids.map((id, i) => commit(id, name, i ? ids[i - 1] : from, t0 + i)).reverse(), next: null, head: ids.at(-1) })
const label = (name) => name
const overlaps = (a, b) => a.b.lane === b.b.lane && a.x < b.x + b.w && b.x < a.x + a.w

/** T5: the session Branch's three turns, a fork at its last turn with two more, and two hand Branches from the same point. */
function t5() {
  const branches = [branch('main', '32a'), branch('dsh.ee46ee0', 's3', '32a'), branch('dsh.b381426', 'f2', 's3'), branch('t5-a', 'a1', 's3'), branch('t5-b', 'b1', 's3')]
  const pages = {
    main: { items: [{ id: '32a', branch: 'main', at: null, parent: null }], next: null, head: '32a' },
    'dsh.ee46ee0': run('dsh.ee46ee0', ['s1', 's2', 's3'], '32a', 10),
    'dsh.b381426': run('dsh.b381426', ['f1', 'f2'], 's3', 20),
    't5-a': run('t5-a', ['a1'], 's3', 30),
    't5-b': run('t5-b', ['b1'], 's3', 40),
  }
  return treeLayout(branches, pages)
}

test('placeTags: a Branch whose fork carries on along its lane keeps its tag, after the fork\'s', () => {
  const layout = t5()
  const session = layout.byName.get('dsh.ee46ee0')
  const fork = layout.byName.get('dsh.b381426')
  assert.equal(fork.lane, session.lane, 'the fork carries on along the session Branch\'s lane (the case that hid the tag)')
  for (const selected of [undefined, 'dsh.b381426', 'dsh.ee46ee0']) {
    const tags = placeTags(layout.branches, 10, 18, label, selected)
    const names = tags.map((x) => x.b.name)
    assert.ok(names.includes('dsh.ee46ee0'), `the session Branch is named (focus ${selected})`)
    assert.ok(names.includes('dsh.b381426'), `the fork is named (focus ${selected})`)
    const a = tags.find((x) => x.b.name === 'dsh.b381426'), b = tags.find((x) => x.b.name === 'dsh.ee46ee0')
    assert.ok(b.x >= a.x + a.w, 'the parent\'s tag follows the fork\'s, never under it')
    for (const x of tags) for (const y of tags) if (x !== y) assert.ok(!overlaps(x, y), `${x.b.name} and ${y.b.name} do not overlap`)
  }
})

test('placeTags: a chain of carried-on Branches names each, nearest the lane\'s end first', () => {
  const branches = [branch('main', '32a'), branch('a', 'a2', '32a'), branch('b', 'b2', 'a2'), branch('c', 'c2', 'b2')]
  const pages = {
    main: { items: [{ id: '32a', branch: 'main', at: null, parent: null }], next: null, head: '32a' },
    a: run('a', ['a1', 'a2'], '32a', 10), b: run('b', ['b1', 'b2'], 'a2', 20), c: run('c', ['c1', 'c2'], 'b2', 30),
  }
  const layout = treeLayout(branches, pages)
  assert.equal(new Set(layout.branches.map((x) => x.lane)).size, 1, 'one lane')
  const tags = placeTags(layout.branches, 10, 18, label)
  assert.deepEqual([...tags].sort((p, q) => p.x - q.x).map((x) => x.b.name), ['c', 'b', 'a'])
})

test('placeTags: a Branch on its own lane keeps its tag just past its line', () => {
  const layout = t5()
  const tags = placeTags(layout.branches, 10, 18, label)
  const own = layout.byName.get('t5-a')
  const tag = tags.find((x) => x.b.name === 't5-a')
  assert.equal(tag.x, Math.max(18 + own.last * 10, 18 + own.first * 10 + 3) + 8)
  assert.deepEqual(placeTags(layout.branches, 0, 18, label), [], 'nothing before the camera has a scale')
})

test('axisSteps: the axis labels the newest step, so it moves on as Commits land', () => {
  // T5: 6 steps at 26px a step labelled only #5; three more Commits left it at "#5 · 04:45 AM"
  assert.deepEqual(axisSteps(0, 5, 6, 26), [0, 5])
  assert.deepEqual(axisSteps(0, 9, 10, 26), [0, 5, 9], 'the newest step is labelled too')
  assert.deepEqual(axisSteps(0, 6, 7, 26), [0, 6], 'a round step too close to the newest gives way to it')
  assert.deepEqual(axisSteps(0, 2, 3, 26), [2], 'a short run labels its newest step, never a lone #0')
  assert.deepEqual(axisSteps(0, 0, 1, 26), [], 'one step: no axis')
  assert.deepEqual(axisSteps(0, 120, 400, 4), [0, 50, 100], 'the newest step out of view is not labelled')
  assert.deepEqual(axisSteps(0, 5, 6, 0), [], 'no scale yet')
})
