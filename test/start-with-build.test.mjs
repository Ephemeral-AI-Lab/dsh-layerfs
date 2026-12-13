// Start with this build on a running machine (one root, one build; review B1): LayerFS reads a worker of
// another build as plain `ready` (no reason, no fix), so every ready worker machine but the host offers it in
// its ⋯ menu (board and detail), behind a confirm naming its Sandboxes; the start posts /machines/<m>/start.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { confirmsStart, startBuildBody, startsReadyWithBuild, powerOf, fixAction } from '../src/client/machines/model.ts'
import { locales } from '../src/client/machines/locale.ts'
const { en, zh } = locales

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const docker = { name: 'docker', platform: 'docker', state: 'ready', reason: null, fix: null, stores: [], sandboxes: ['e2edock', 'tests'] }

test('a ready docker machine (a worker of another build reads ready, reason null, fix null) offers Start with this build', () => {
  assert.equal(startsReadyWithBuild(docker), true)
  assert.equal(powerOf(docker), 'stop', 'its power button stays Stop')
  assert.equal(fixAction(docker), null)
  assert.equal(startsReadyWithBuild({ ...docker, platform: 'lima', name: 'vm' }), true)
  // not the host, not a stopped or broken machine (a stopped one has plain Start)
  assert.equal(startsReadyWithBuild({ ...docker, name: 'macos-host', platform: 'host' }), false)
  for (const state of ['stopped', 'broken', 'busy', 'unknown']) assert.equal(startsReadyWithBuild({ ...docker, state }), false, state)
})

test('the confirm names the Sandboxes on it and says a worker of another build is replaced, this build\'s left as it is', () => {
  const body = startBuildBody(docker)
  assert.deepEqual(body, { key: 'startBuildBody', vars: { name: 'docker', names: 'e2edock, tests' } })
  assert.deepEqual(startBuildBody({ ...docker, sandboxes: [] }), { key: 'startBuildBodyNone', vars: { name: 'docker' } })
  for (const L of [en, zh]) {
    assert.ok(L.startBuildBody.includes('{names}') && L.startBuildBody.includes('{name}'))
    assert.ok(L.startBuildTitle.includes('{name}') && L.startBuildBodyNone.includes('{name}'))
  }
  assert.match(en.startBuildBody, /another LayerFS build, this start replaces it and closes the Sandboxes on it: \{names\}/)
  assert.equal(en.restartWorker, 'Start with this build')
})

test('board and detail menus open the confirm; the confirm runs start, which posts /machines/<m>/start', () => {
  const parts = src('src/client/machines/parts.tsx')
  assert.match(parts, /startsReadyWithBuild\(m\) && \([^]*?onDialog\('start-build'\)/, 'the board\'s ⋯ menu')
  assert.match(src('src/client/machines/MachineDetail.tsx'), /startsReadyWithBuild\(m\) && \([^]*?setDialog\('start-build'\)/, 'the detail page\'s ⋯ menu')
  assert.match(parts, /if \(dialog === 'start-build'\) return <Contained><StartWithBuildDialog/)
  const dialog = parts.slice(parts.indexOf('export function StartWithBuildDialog'), parts.indexOf('/** Confirm stopping a running machine'))
  // the Sandboxes it closes, then which build it starts (#92)
  assert.match(dialog, /body=\{`\$\{t\(body\.key, body\.vars\)\} \$\{which\}`\}/)
  assert.match(dialog, /run\('start', \{ kind: 'start', name: m\.name, platform: m\.platform, background: true \}, \{ rethrow: true \}\)/)
  assert.match(src('src/client/machines/controller.ts'), /case 'start':\n\s+case 'restart': \{\n\s+const started = await job\('start', action\.name, action\.kind === 'restart' \? \{ restart: true \} : \{\}, action\.background\)/)
})

// N4: a broken machine's Start (reason outdated / not_answering / failed) asks the same confirm, naming the Sandboxes it closes
test('a broken machine\'s Start with this build asks the same confirm, naming the Sandboxes it closes', () => {
  for (const reason of ['outdated', 'not_answering', 'failed']) {
    const m = { ...docker, state: 'broken', reason, fix: null }
    assert.equal(confirmsStart(m), true, reason)
    assert.deepEqual(fixAction(m), { kind: 'start' }, reason)
    assert.deepEqual(startBuildBody(m), { key: 'startBrokenBody', vars: { name: 'docker', names: 'e2edock, tests' } }, reason)
    assert.deepEqual(startBuildBody({ ...m, sandboxes: [] }), { key: 'startBrokenBodyNone', vars: { name: 'docker' } }, reason)
  }
  assert.equal(confirmsStart(docker), true, 'the ready case')
  // a stopped machine's plain Start, and other broken reasons, run as before
  assert.equal(confirmsStart({ ...docker, state: 'stopped' }), false)
  assert.equal(confirmsStart({ ...docker, state: 'broken', reason: 'missing' }), false, 'missing')
  for (const L of [en, zh]) assert.ok(L.startBrokenBody.includes('{names}') && L.startBrokenBody.includes('{name}') && L.startBrokenBodyNone.includes('{name}'))
  assert.match(en.startBrokenBody, /closes the Sandboxes on it: \{names\}/)
})

test('every broken Start (the fix button, the board and detail ⋯ items) opens the confirm instead of starting', () => {
  const parts = src('src/client/machines/parts.tsx')
  // the fix button: a confirmed start opens StartWithBuildDialog
  assert.match(parts, /fix\.kind === 'start' && confirmsStart\(m\)\) setConfirmStart\(true\)/)
  assert.match(parts, /confirmStart && <Contained><StartWithBuildDialog m=\{m\}/)
  // the ⋯ items of a down machine: restart runs, a confirmed start opens the dialog, any other start runs
  assert.match(parts, /else if \(confirmsStart\(m\)\) onDialog\('start-build'\)/)
  assert.match(src('src/client/machines/MachineDetail.tsx'), /else if \(confirmsStart\(m\)\) setDialog\('start-build'\)/)
  // no forced kind is left
  assert.doesNotMatch(parts + src('src/client/machines/MachineDetail.tsx') + src('src/client/machines/model.ts'), /'forced'|fixForced/)
})

// FU-2: a machine LayerFS cannot reach (unreachable, engine_down) asks the confirm while Sandboxes are recorded on it
test('an unreachable or engine_down machine with Sandboxes asks the confirm before its start; without Sandboxes it starts', () => {
  for (const reason of ['unreachable', 'engine_down']) {
    const m = { ...docker, state: 'broken', reason, fix: null }
    assert.equal(confirmsStart(m), true, reason)
    assert.deepEqual(startBuildBody(m), { key: 'startBrokenBody', vars: { name: 'docker', names: 'e2edock, tests' } }, reason)
    assert.equal(confirmsStart({ ...m, sandboxes: [] }), false, `${reason}, no Sandboxes`)
    // the count, not the cut name list
    assert.equal(confirmsStart({ ...m, sandboxes: [], sandboxesCount: 3 }), true, `${reason}, counted`)
  }
  // the power button's Start (engine_down: Start Docker and machine) and the ⋯ items take the confirm too
  const parts = src('src/client/machines/parts.tsx')
  assert.equal(parts.match(/else if \(confirmsStart\(m\)\) setConfirmStart\(true\)/g)?.length, 2, 'the compact and the full power button')
  assert.equal(parts.match(/confirmStart && <Contained><StartWithBuildDialog m=\{m\}/g)?.length, 3)
})

// FU-1: the images page's Start with this build on a WorkerOutdated read opens the same confirm
test('the images page\'s Start with this build opens the confirm (menu row and notice button)', () => {
  const menu = src('src/client/machines/ImageMenu.tsx')
  assert.match(menu, /const confirm = asking \? <Contained><StartWithBuildDialog m=\{machine\} run=\{confirmed\} onClose=\{\(\) => setAsking\(false\)\} \/><\/Contained> : null/)
  assert.match(menu, /\{restarting\.confirm\}/)
  assert.match(src('src/client/machines/MachineImages.tsx'), /\{restarting\.confirm\}/)
  // a confirmed start reads the images again
  assert.match(menu, /try \{ return await run\(key, action, options\) \} finally \{ reread\(\) \}/)
})
