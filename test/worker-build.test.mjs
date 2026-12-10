// A machine whose worker is of another LayerFS build than dsh's CLI (#92): how both faces word it.
// The shared words (shared/worker-build.ts), the pages' reading of the machines view (model.ts
// otherBuildOf, the confirm's build sentence), a session row's failure (session-failure.ts) and a
// failed create's row (images.ts). Keyed on LayerFS's fields, never its words.
//   node --test test/worker-build.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildWord, otherBuildMessage, otherBuildSides, shortCommit } from '../src/shared/worker-build.ts'
import { cliBuildText, otherBuildOf, otherBuildWords, startBuildWhich, startsWithBuild } from '../src/client/machines/model.ts'
import { failureWords } from '../src/client/machines/images.ts'
import { formatSessionFailure, SESSION_FAILURE_EN, SESSION_FAILURE_ZH } from '../src/client/projects/session-failure.ts'
import { locales as machineLocales } from '../src/client/machines/locale.ts'
import { locales as storageLocales } from '../src/client/storage/locale.ts'

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const OLD = '99f9a742ab65' + '1'.repeat(52), NEW = 'c0ffee' + '2'.repeat(58)
const DETAIL = { worker: { protocol: 3, bundle: OLD }, expected: { protocol: 3, bundle: NEW } }
const fill = (text, vars = {}) => text.replace(/\{(\w+)\}/g, (_, k) => (k in vars ? String(vars[k]) : `{${k}}`))
const tEn = (key, vars) => fill(SESSION_FAILURE_EN[key], vars)
const tZh = (key, vars) => fill(SESSION_FAILURE_ZH[key], vars)

test('shared: the refusal\'s sides, a build\'s word (12 hash characters, else protocol N) and the host sentence', () => {
  assert.deepEqual(otherBuildSides(DETAIL), DETAIL)
  assert.equal(otherBuildSides({ reason: 'outdated' }), null)
  assert.equal(otherBuildSides(null), null)
  // the host worker's hello mismatch names no bundle: not a machine worker of another build
  assert.equal(otherBuildSides({ worker: { protocol: 2, build: 'old' }, expected: { protocol: 2, home_id: 'h', build: 'new' } }), null)
  assert.equal(buildWord(DETAIL.worker), '99f9a742ab65')
  assert.equal(buildWord({ protocol: 2, bundle: null }), 'protocol 2')
  assert.equal(buildWord({ protocol: null, bundle: null }), null)
  assert.equal(buildWord(null), null)
  assert.equal(shortCommit('a1d43f8dbb95f94958f299fcdf379264762646ab'), 'a1d43f8dbb')
  const message = otherBuildMessage({ machine: 'docker', worker: '99f9a742ab65', expected: 'c0ffee222222', sandboxes: 3 })
  assert.equal(message, 'Machine docker runs LayerFS build 99f9a742ab65, not the build of dsh\'s CLI (dsh\'s CLI is build c0ffee222222). Start it with this build on Machines › docker › Start with this build: that replaces its worker and closes the 3 Sandboxes on it. dsh does not do this on its own.')
  assert.match(otherBuildMessage({ machine: 'm', worker: null, expected: null, sandboxes: 0 }), /^Machine m runs another LayerFS build, not the build of dsh's CLI\. [^]*closes any Sandbox on it \(none now\)/)
  assert.match(otherBuildMessage({ machine: 'm', worker: 'x', expected: 'y', sandboxes: null }), /closes the Sandboxes on it/)
  assert.match(otherBuildMessage({ machine: 'm', worker: 'x', expected: 'y', sandboxes: 1 }), /closes the Sandbox on it/)
})

const docker = { name: 'docker', platform: 'docker', state: 'broken', reason: 'outdated', fix: null, stores: [], sandboxes: ['a', 'b'] }
const live = { worker: { protocol: '3', bundle: OLD } }
const build = { commit: 'a1d43f8dbb95f94958f299fcdf379264762646ab', bundle: NEW }

test('model: a machine LayerFS recorded outdated (no fix) is of another build; both builds come from the view', () => {
  assert.equal(startsWithBuild(docker), true)
  assert.deepEqual(otherBuildOf(docker, live, build), { worker: '99f9a742ab65', cli: 'c0ffee222222' })
  assert.deepEqual(otherBuildOf(docker, null, null), { worker: null, cli: null }, 'still of another build when the probe or the build is not known')
  // not another build: a ready, stopped or otherwise broken machine, and an earlier build's record whose fix removes it
  for (const m of [{ ...docker, state: 'ready', reason: null }, { ...docker, state: 'stopped', reason: null }, { ...docker, reason: 'not_answering' }, { ...docker, fix: 'layerfs machine remove docker' }]) {
    assert.equal(otherBuildOf(m, live, build), null, JSON.stringify(m))
  }
  assert.deepEqual(otherBuildWords({ worker: 'w', cli: 'c' }), { key: 'otherBuildBoth', values: { worker: 'w', cli: 'c' } })
  assert.deepEqual(otherBuildWords({ worker: 'w', cli: null }), { key: 'otherBuildWorker', values: { worker: 'w' } })
  assert.deepEqual(otherBuildWords({ worker: null, cli: 'c' }), { key: 'otherBuildCli', values: { cli: 'c' } })
  assert.deepEqual(otherBuildWords({ worker: null, cli: null }), { key: 'otherBuildUnknown' })
})

test('model: the Start with this build confirm names the build it starts (commit and bundle), and the worker\'s now', () => {
  assert.equal(cliBuildText(build), 'commit a1d43f8dbb · bundle c0ffee222222')
  assert.equal(cliBuildText({ commit: null, bundle: NEW }), 'bundle c0ffee222222')
  assert.equal(cliBuildText({ commit: build.commit, bundle: null }), 'commit a1d43f8dbb')
  assert.equal(cliBuildText(null), null)
  assert.deepEqual(startBuildWhich(build, otherBuildOf(docker, live, build)), { key: 'startBuildWhichFrom', values: { worker: '99f9a742ab65', build: 'commit a1d43f8dbb · bundle c0ffee222222' } })
  assert.deepEqual(startBuildWhich(build, null), { key: 'startBuildWhich', values: { build: 'commit a1d43f8dbb · bundle c0ffee222222' } })
  assert.deepEqual(startBuildWhich(null, null), { key: 'startBuildWhichUnknown' })
  for (const L of Object.values(machineLocales)) {
    assert.ok(L.startBuildWhich.includes('{build}') && L.startBuildWhichFrom.includes('{build}') && L.startBuildWhichFrom.includes('{worker}'))
    assert.ok(L.otherBuildBoth.includes('{worker}') && L.otherBuildBoth.includes('{cli}') && L.otherBuildFix)
    for (const k of ['{machine}', '{worker}', '{cli}']) assert.ok(L.createOtherBuild.includes(k), k)
  }
  // the dialog's body is the Sandboxes it closes, then which build it starts, read from the machines view
  const parts = src('src/client/machines/parts.tsx')
  const dialog = parts.slice(parts.indexOf('export function StartWithBuildDialog'), parts.indexOf('/** Confirm stopping a running machine'))
  assert.match(dialog, /startBuildWhich\(build, otherBuildOf\(m, live, build\)\)/)
  assert.match(dialog, /snapshot\.data\.build/)
})

test('session rows: machine_other_build names both builds, the fix and what it closes (en and zh); outdated blocks say another build', () => {
  const f = { code: 'machine_other_build', machine: 'docker', worker: '99f9a742ab65', expected: 'c0ffee222222', sandboxes: 2 }
  const en = formatSessionFailure(f, 'raw', tEn)
  assert.deepEqual([en.code, en.short, en.openMachines, en.openStore], ['machine_other_build', 'Other LayerFS build', true, false])
  assert.equal(en.message, 'Machine docker runs LayerFS build 99f9a742ab65; dsh’s CLI is build c0ffee222222. Start it with this build on Machines › docker (Start with this build), which closes the 2 Sandboxes on it.')
  assert.match(formatSessionFailure({ ...f, sandboxes: 0 }, null, tEn).message, /closes any Sandbox on it \(none now\)/)
  assert.match(formatSessionFailure({ ...f, sandboxes: undefined, worker: undefined }, null, tEn).message, /runs LayerFS build unknown;[^]*closes the Sandboxes on it/)
  const zh = formatSessionFailure(f, null, tZh)
  for (const s of ['docker', '99f9a742ab65', 'c0ffee222222', '2']) assert.ok(zh.message.includes(s), s)
  // a Store blocked by its machine being outdated (LayerFS blocked_by reason outdated)
  const blocked = formatSessionFailure({ code: 'machine_blocked', machine: 'docker', store: 's', reason: 'outdated' }, null, tEn)
  assert.equal(blocked.message, 'Machine docker runs another LayerFS build than dsh’s CLI. Start it with this build on Machines › docker (Start with this build), which closes the Sandboxes on it.')
  assert.equal(formatSessionFailure({ code: 'machine_blocked', machine: 'docker', reason: 'stopped' }, null, tEn).message, 'Machine docker is not available right now. Check it on the Machines page.')
  assert.deepEqual(Object.keys(SESSION_FAILURE_ZH).sort(), Object.keys(SESSION_FAILURE_EN).sort())
})

test('a failed create\'s row: an Unavailable with the other-build detail names both builds, never "is stopped"', () => {
  assert.deepEqual(failureWords({ code: 'Unavailable', message: 'x', detail: { ...DETAIL, machine: 'docker', sandboxes: 1 } }, 'docker'), { key: 'createOtherBuild', values: { machine: 'docker', worker: '99f9a742ab65', cli: 'c0ffee222222' } })
  assert.deepEqual(failureWords({ code: 'Unavailable', message: 'machine docker is stopped' }, 'docker'), { key: 'machineStopped', values: { machine: 'docker' } })
  assert.deepEqual(failureWords({ code: 'Unavailable', message: 'x', detail: { what: 'docker' } }, 'docker'), { key: 'dockerNotRunning' })
})

test('Home and the Machines list show both builds where people look, with Start with this build behind its confirm', () => {
  for (const L of Object.values(storageLocales)) {
    for (const k of ['ovOtherBuild', 'ovOtherBuildStores', 'ovStoreOtherBuild', 'ovStartWithBuild']) assert.ok(L[k].includes('{machine}'), k)
    assert.ok(L.ovBuilds.includes('{worker}') && L.ovBuilds.includes('{cli}'))
  }
  const home = src('src/client/storage/HomeOverview.tsx')
  // its own need, before "not answering", whose action opens the confirm (never a start on its own)
  assert.match(home, /if \(other\) \{\n\s+needs\.push\(\{\n\s+key: `build:\$\{m\.name\}`/)
  assert.match(home, /action: \{ label: t\('ovStartWithBuild', \{ machine: place\(m\.name\) \}\), run: \(\) => setStartBuild\(m\) \}/)
  // a project row's Restart goes through the same confirm when the start closes Sandboxes
  assert.match(home, /if \(confirmsStart\(m\)\) \{ setStartBuild\(m\); return Promise\.resolve\(\) \}/)
  assert.match(home, /onRestart=\{restart\}/)
  assert.match(home, /<StartWithBuildDialog m=\{startBuild\}/)
  // the board row and its Peek, and the machine page, read the view's build and the probe's worker
  const board = src('src/client/machines/Board.tsx')
  assert.equal((board.match(/otherBuildOf\(m, live, view\.build\)/g) ?? []).length, 2)
  assert.match(src('src/client/machines/MachineDetail.tsx'), /otherBuildOf\(m, live, view\.build\)/)
  assert.match(src('src/client/storage/HomeCards.tsx'), /otherBuildOf\(host, fleet\?\.live\[host\.name\], fleet\?\.build\)/)
})
