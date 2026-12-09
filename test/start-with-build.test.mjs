// Start with this build on a running machine (one root, one build; review B1): LayerFS reads a worker of
// another build as plain `ready` (no reason, no fix), so every ready worker machine but the host offers it in
// its ⋯ menu (board and detail), behind a confirm naming its Sandboxes; the start posts /machines/<m>/start.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { startBuildBody, startsReadyWithBuild, powerOf, fixAction } from '../src/client/machines/model.ts'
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
  assert.match(dialog, /body=\{t\(body\.key, body\.vars\)\}/)
  assert.match(dialog, /run\('start', \{ kind: 'start', name: m\.name, platform: m\.platform \}, \{ rethrow: true \}\)/)
  assert.match(src('src/client/machines/controller.ts'), /case 'start':\n[^\n]*api\.call\('POST', `\/api\/machines\/\$\{enc\(action\.name\)\}\/start`\)/)
})
