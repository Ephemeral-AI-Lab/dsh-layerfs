import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { defaultStoreName, locationsOf, preferredStore, slugify } from '../src/client/picker/location.ts'

test('slugify turns free text into a project name', () => {
  assert.equal(slugify('My App'), 'my-app')
  assert.equal(slugify('  --Hello, World!!  '), 'hello-world')
  assert.equal(slugify('v1.2_beta'), 'v1.2_beta')
  assert.equal(slugify('x'.repeat(80)).length, 63)
  assert.equal(slugify('***'), '')
})

test('locations: host machine SQLite then PostgreSQL, never other machines', () => {
  const view = { stores: [
    { name: 'team', kind: 'postgresql', postgresql: { target: 'db.lan:5432/app' }, attached: [{ machine: 'macos-host', reached: 'ok' }, { machine: 'vm2', reached: null }] },
    { name: 'local', kind: 'sqlite', machine: 'macos-host' },
    { name: 'far', kind: 'sqlite', machine: 'vm1' },
  ] }
  assert.deepEqual(locationsOf(view), [
    { store: 'local', kind: 'sqlite', server: null, attached: [] },
    { store: 'team', kind: 'postgresql', server: 'db.lan:5432/app', attached: ['macos-host', 'vm2'] },
  ])
  assert.equal(defaultStoreName(view), 'projects')
  assert.equal(defaultStoreName({ stores: [{ name: 'projects' }, { name: 'projects-2' }] }), 'projects-3')
})


test('the last Store is preselected while it is still offered', () => {
  const locations = [{ store: 'a' }, { store: 'b' }]
  assert.equal(preferredStore(locations, 'b'), 'b')
  assert.equal(preferredStore(locations, 'gone'), 'a')
  assert.equal(preferredStore([], null), '')
})

test('the Center launcher stays inside public extension points', () => {
  const read = (path) => readFileSync(new URL(`../src/client/${path}`, import.meta.url), 'utf8')
  assert.doesNotMatch(read('storage/index.tsx'), /createPortal|MutationObserver|document\.(?:querySelector|addEventListener)|:global\(\[class\*=/, 'storage/index.tsx')
})
