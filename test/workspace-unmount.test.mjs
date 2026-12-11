// Unmount and what a Workspaces list shows next (2026-12-11 fixes):
// - terminal.ts unmountPlan / refusedUnmount: nothing lost unmounts plainly; otherwise ask, then discard/force (#3)
// - views/mount-choice.ts ownMount / nextOwn: after an unmount, the person's own nearest Workspace or none (#3);
//   withCreating: a Sandbox being made shows at once (#23)
// - host/routes/background-execs.ts: the plugin's own background reads are not "another client" (#34)
//   node --test test/workspace-unmount.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-ws-unmount-'))
const load = async (entry, name) => {
  await build({ absWorkingDir: root, entryPoints: [entry], outfile: join(out, name), bundle: true, format: 'esm', platform: 'node', target: 'node24', logLevel: 'error' })
  return import(pathToFileURL(join(out, name)).href)
}
const T = await load('src/client/machines/terminal.ts', 'terminal.mjs')
const C = await load('src/client/views/mount-choice.ts', 'choice.mjs')
const B = await load('src/host/routes/background-execs.ts', 'background.mjs')
const R = await load('src/host/layerfs/sandbox-records.ts', 'records.mjs')
test.after(() => rmSync(out, { recursive: true, force: true }))

test('unmountPlan: a clean, idle Workspace unmounts plainly with no question (no discard, no force)', () => {
  assert.deepEqual(T.unmountPlan({ changed: 0, pendingMerge: false, running: [] }), { ask: false, lose: [], discard: false, force: false })
})

test('unmountPlan: uncommitted changes, an unread count, a pending merge or a running command ask first and say what goes', () => {
  const dirty = T.unmountPlan({ changed: 3, running: [] })
  assert.equal(dirty.ask, true)
  assert.deepEqual(dirty.lose, [{ key: 'unmountLoseChanges', n: 3 }])
  assert.deepEqual([dirty.discard, dirty.force], [true, false])
  assert.deepEqual(T.unmountPlan({ changed: 1, running: [] }).lose, [{ key: 'unmountLoseChangesOne', n: 1 }])
  const unknown = T.unmountPlan({ changed: null, running: [] })
  assert.deepEqual([unknown.ask, unknown.discard], [true, true], 'a count not read is never taken for clean')
  assert.deepEqual(unknown.lose, [{ key: 'unmountLoseUnknown' }])
  assert.deepEqual(T.unmountPlan({ changed: 0, pendingMerge: true, running: [] }).lose, [{ key: 'unmountLoseMerge' }])
  const busy = T.unmountPlan({ changed: 0, running: ['npm'] })
  assert.deepEqual([busy.ask, busy.discard, busy.force], [true, false, true], 'a running command forces, nothing to discard')
  assert.deepEqual(busy.lose, [{ key: 'unmountLoseRunning', cmd: 'npm' }])
})

test('refusedUnmount: LayerFS refusing the plain unmount (Dirty, CommandRunning, Busy) turns into the question; anything else stays an error', () => {
  const before = { changed: 0, running: [] }
  assert.deepEqual(T.refusedUnmount({ code: 'Dirty', detail: { changes: [{}, {}] } }, before), { changed: 2, running: [] })
  assert.deepEqual(T.refusedUnmount({ code: 'Dirty', detail: {} }, before), { changed: null, running: [] })
  assert.deepEqual(T.refusedUnmount({ code: 'CommandRunning', detail: { running: [{ program: 'make' }] } }, before), { changed: 0, running: ['make'] })
  assert.deepEqual(T.refusedUnmount({ code: 'Busy' }, before).running, [''], 'a running command not named still forces')
  assert.equal(T.refusedUnmount({ code: 'Unknown' }, before), null)
  assert.equal(T.refusedUnmount(new Error('x'), before), null)
  for (const code of ['Dirty', 'CommandRunning']) assert.equal(T.unmountPlan(T.refusedUnmount({ code }, before)).ask, true)
})

test('ownMount: this app (dsh-admin) or this conversation\'s sessions; another caller, or none named, is someone else\'s', () => {
  const mine = new Set(['6680b8fd9dbf4bb098de838fe8336029'])
  assert.equal(C.ownMount({ caller: 'dsh-admin' }), true)
  assert.equal(C.ownMount({ caller: 'dsh_6680b8fd9dbf4bb098de838fe8336029' }, mine), true)
  assert.equal(C.ownMount({ caller: 'dsh_6680b8fd9dbf4bb098de838fe8336029_agent_x' }, mine), true, 'a subagent of the conversation')
  assert.equal(C.ownMount({ caller: 'dsh_1111b8fd9dbf4bb098de838fe8336029' }, mine), false, 'another conversation\'s agent')
  assert.equal(C.ownMount({ caller: 'claude_code_abc' }, mine), false)
  assert.equal(C.ownMount({ caller: null }, mine), false)
})

test('nextOwn: after an unmount, the nearest own Workspace (later first), never another caller\'s; none when there is none', () => {
  const L = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id }))
  const own = (ids) => (x) => ids.includes(x.id)
  assert.equal(C.nextOwn(L, 'c', own(['a', 'b', 'd', 'e'])), 'd', 'the later one at the same distance')
  assert.equal(C.nextOwn(L, 'c', own(['a', 'b'])), 'b')
  assert.equal(C.nextOwn(L, 'c', own(['a'])), 'a')
  assert.equal(C.nextOwn(L, 'c', own(['c'])), null, 'only the one that went: none')
  assert.equal(C.nextOwn(L, 'c', own([])), null, 'only others\' Workspaces: none is chosen (2026-12-11: the × chose another agent\'s)')
  assert.equal(C.nextOwn([], 'x', () => true), null)
})

test('emptyPaneKind: with Workspaces listed and none chosen the pane asks for a pick, not "none mounted"', () => {
  assert.equal(C.emptyPaneKind(1), 'pick')
  assert.equal(C.emptyPaneKind(0), 'none')
})

test('withCreating: a Sandbox being made shows at once as a Starting… place ahead of the rest, once listed it is not doubled', () => {
  const places = [{ sandbox: 'old', machine: 'docker', host: false, state: 'ready', workspaces: [] }]
  const shown = C.withCreating(places, ['fresh', 'old'], 'docker')
  assert.deepEqual(shown.map((p) => [p.sandbox, p.state]), [['fresh', 'busy'], ['old', 'ready']])
  assert.deepEqual(shown[0], { sandbox: 'fresh', machine: 'docker', host: false, state: 'busy', workspaces: [] })
  assert.deepEqual(C.withCreating(places, [], 'docker'), places)
  // a failed create keeps its place too, as a problem (it vanished from the machine page, review 2026-12-11)
  assert.deepEqual(C.withCreating(places, ['bad'], 'docker', 'broken')[0], { sandbox: 'bad', machine: 'docker', host: false, state: 'broken', workspaces: [] })
})

test('BackgroundExecs: the plugin\'s own background exec is left out of running while it runs and a while after; others stay', async () => {
  let now = 1000
  const bg = new B.BackgroundExecs(() => now)
  let seen = null
  let release
  const done = bg.run('box:w', { on_progress: (p) => { seen = p } }, (opts) => {
    opts.on_progress({ exec: 'e-bg' })
    return new Promise((r) => { release = r })
  })
  assert.deepEqual(seen, { exec: 'e-bg' }, 'the caller\'s own on_progress still hears every event')
  assert.equal(bg.has('box:w', 'e-bg'), true)
  assert.equal(bg.has('box:other', 'e-bg'), false, 'per Workspace')
  const row = { ws: 'box:w', running: [{ execId: 'e-bg' }, { execId: 'e-agent' }] }
  assert.deepEqual(bg.strip(row).running.map((r) => r.execId), ['e-agent'])
  release('ok')
  assert.equal(await done, 'ok')
  now += B.BACKGROUND_KEEP_MS - 1
  assert.equal(bg.has('box:w', 'e-bg'), true, 'a kept Sandbox answer read while it ran still lists it')
  now += 2
  assert.equal(bg.has('box:w', 'e-bg'), false)
  const failed = bg.run('box:w', {}, async (opts) => { opts.on_progress({ exec: 'e-2' }); throw new Error('boom') })
  await assert.rejects(failed, /boom/)
  assert.equal(bg.has('box:w', 'e-2'), true, 'ended either way, still left out for a while')
  assert.deepEqual(bg.strip({ ws: 'box:w', running: [{ execId: 'x' }] }).running, [{ execId: 'x' }])
})

test('split after an unmount: the unmounted pane goes, the others stay drawn even with none chosen (review 2026-12-11)', () => {
  assert.deepEqual(C.splitAfterUnmount(['a', 'b', 'c'], 'c'), ['a', 'b'])
  const listed = new Set(['a', 'b'])
  // the person's last own Workspace went: nothing chosen, yet the two other panes still show
  const shown = C.splitPanes(C.splitAfterUnmount(['a', 'b', 'c'], 'c'), listed, null, 4)
  assert.deepEqual(shown, ['a', 'b'])
  assert.equal(C.drawSplit(shown.length, false), true, 'it showed "Choose a Workspace" over two open panes')
  assert.equal(C.drawSplit(1, false), true, 'one pane left, none chosen: still drawn')
  assert.equal(C.drawSplit(1, true), false, 'one pane, chosen: the single pane view')
  assert.equal(C.drawSplit(0, false), false)
  assert.deepEqual(C.splitPanes(['a', 'gone'], listed, 'b', 4), ['a', 'b'], 'a pane no longer listed drops; the chosen one is added')
  assert.deepEqual(C.splitPanes(['a', 'b', 'c', 'd'], new Set(['a', 'b', 'c', 'd', 'e']), 'e', 4), ['b', 'c', 'd', 'e'])
})

test('agentWords: the machine page names who ran a command (You, other clients, a session), never "#other" or a raw id', () => {
  const words = { host: 'You', other: 'Other clients', session: (s) => `session ${s}` }
  const named = (id) => (id === 'abc' ? 'Fix the build' : undefined)
  assert.equal(C.agentWords('#host', named, words), 'You')
  assert.equal(C.agentWords('#other', named, words), 'Other clients')
  assert.equal(C.agentWords('abc', named, words), 'Fix the build')
  assert.equal(C.agentWords('fakesess01234567', named, words), 'session fakesess')
})

test('unheldWorkspaces: records LayerFS lists in a Sandbox that its read does not hold are listed apart; a fresh mount is not', () => {
  const now = Date.parse('2026-12-11T00:10:00Z')
  const rec = (ws, mountedAt) => [ws, { ws, name: ws.slice(ws.indexOf(':') + 1), branch: 'b', project: 'p/q', mountedAt, caller: 'x' }]
  const records = new Map([
    rec('host:alive', now - 600_000), rec('host:dead', now - 600_000), rec('host:fresh', now - 5_000), rec('host:undated', null), rec('box:dead', now - 600_000),
  ])
  const out = R.unheldWorkspaces(records, 'host', ['host:alive'], now)
  assert.deepEqual(out.map((r) => r.ws), ['host:dead', 'host:undated'], 'its daemon ended: still mounted in the records (the machine page dropped it)')
  assert.deepEqual(R.unheldWorkspaces(records, 'host', ['host:alive', 'host:dead', 'host:undated'], now), [])
  assert.deepEqual(R.unheldWorkspaces(records, 'box', [], now).map((r) => r.ws), ['box:dead'], 'only this Sandbox\'s')
  assert.ok(R.UNHELD_GRACE_MS >= 20_000, 'longer than a kept Sandbox answer lives (10 s)')
})

test('unmountPlan: another caller\'s Workspace is never taken away unasked, even clean and idle; the person\'s own still goes plainly', () => {
  const other = T.unmountPlan({ changed: 0, pendingMerge: false, running: [], mountedBy: 'session 1a2b3c4d' })
  assert.deepEqual([other.ask, other.discard, other.force], [true, false, false], 'asked, nothing discarded or forced')
  assert.deepEqual(other.lose, [{ key: 'unmountLoseOther', who: 'session 1a2b3c4d' }])
  assert.equal(T.unmountPlan({ changed: 0, running: [], mountedBy: null }).ask, false, 'own (mountedBy null): plain, as before')
  const both = T.unmountPlan({ changed: 2, running: [], mountedBy: 'user_x' })
  assert.deepEqual(both.lose.map((l) => l.key), ['unmountLoseChanges', 'unmountLoseOther'])
  assert.deepEqual(T.refusedUnmount({ code: 'Dirty', detail: { changes: 1 } }, { changed: 0, running: [], mountedBy: 'user_x' }).mountedBy, 'user_x', 'a refusal keeps who mounted it')
})

test('phone: the Workspace pane is not squeezed under the list (the stacked page grows and scrolls instead)', () => {
  const css = readFileSync(new URL('../src/client/views/sandbox.module.css', import.meta.url), 'utf8')
  const flush = css.indexOf('\n.pageFlush .ide {')
  assert.ok(flush > 0)
  // a phone rule for both pages that comes after the machine page's fixed height (same specificity: last wins)
  const at = css.indexOf('@container workspaces (max-width: 620px)', flush)
  assert.ok(at > flush, 'a phone rule after .pageFlush .ide')
  const body = css.slice(at, css.indexOf('\n}', at))
  assert.match(body, /\.ide, \.pageFlush \.ide \{[^}]*height: auto;[^}]*\}/)
  assert.match(body, /grid-template-rows: auto auto/)
  assert.match(body, /\.ide > \.pane[^{]*\{[^}]*height: max\(360px/)
})
