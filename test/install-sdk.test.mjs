// scripts/install-sdk.mjs: the SDK lands in `<out>/<commit>/` for a clean build and
// `<out>/<commit>-dirty/` for a dirty one, `sdk.json` records `dirty` (the build's own
// `layerfs --version --json`), and a dirty build never replaces the clean install.
// A fake sealed build stands in (its `layerfs` is a script answering --version --json).
//   node --test test/install-sdk.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { spawnSync } from 'node:child_process'

const root = mkdtempSync(join(tmpdir(), 'dsh-install-sdk-'))
test.after(() => rmSync(root, { recursive: true, force: true }))
const commit = 'd'.repeat(40)

/** A sealed build of `commit` whose CLI reports `dirty`; the addon's bytes name the build. */
function sealed(name, dirty, at = commit) {
  const dir = join(root, name), files = {}
  const put = (path, text, mode) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
    if (mode) chmodSync(join(dir, path), mode)
    files[path] = createHash('sha256').update(text).digest('hex')
  }
  put('layerfs', `#!/bin/sh\necho '${JSON.stringify({ version: '2.0.0', commit: at, dirty, features: [] })}'\n`, 0o755)
  put('layerfs.node', name)
  put('api/node/package.json', '{"type":"module"}')
  put('api/node/src/index.js', 'export {}')
  put('api/node/src/native.js', 'export {}')
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ version: 1, status: 'sealed', platform: 'macos', profile: 'release', source: { head: commit }, files }))
  return dir
}

const install = (build, out) => spawnSync(process.execPath, ['scripts/install-sdk.mjs', build, '--out', out], { encoding: 'utf8' })

test('a dirty build installs beside the clean one and never replaces it', () => {
  const out = join(root, 'out')
  let r = install(sealed('clean', false), out)
  assert.equal(r.status, 0, r.stderr)
  r = install(sealed('dirty', true), out)
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, / dirty /)
  const clean = JSON.parse(readFileSync(join(out, commit, 'sdk.json'), 'utf8'))
  const dirty = JSON.parse(readFileSync(join(out, `${commit}-dirty`, 'sdk.json'), 'utf8'))
  assert.equal(clean.dirty, false)
  assert.equal(dirty.dirty, true)
  assert.equal(readFileSync(join(out, commit, 'layerfs.node'), 'utf8'), 'clean', 'the clean install is untouched')
  assert.equal(readFileSync(join(out, `${commit}-dirty`, 'layerfs.node'), 'utf8'), 'dirty')
})

test('a build whose CLI names another commit is refused', () => {
  const r = install(sealed('other', false, 'e'.repeat(40)), join(root, 'out-other'))
  assert.notEqual(r.status, 0)
  assert.match(r.stderr, /the manifest says/)
})

test('a layerfs whose sha256 differs from the manifest is refused, and nothing is installed', () => {
  const build = sealed('tampered', false)
  writeFileSync(join(build, 'layerfs'), `#!/bin/sh\necho '${JSON.stringify({ version: '2.0.0', commit, dirty: false, features: [] })}' # changed\n`)
  const out = join(root, 'out-tampered')
  const r = install(build, out)
  assert.notEqual(r.status, 0)
  assert.match(r.stderr, /the sealed build's layerfs does not match the manifest/)
  assert.equal(existsSync(join(out, commit)), false)
})

test('a manifest with no layerfs entry is refused, and nothing is installed', () => {
  const build = sealed('no-cli', false)
  const manifest = JSON.parse(readFileSync(join(build, 'manifest.json'), 'utf8'))
  delete manifest.files.layerfs
  writeFileSync(join(build, 'manifest.json'), JSON.stringify(manifest))
  const out = join(root, 'out-no-cli')
  const r = install(build, out)
  assert.notEqual(r.status, 0)
  assert.match(r.stderr, /the sealed build's manifest lists no layerfs/)
  assert.equal(existsSync(join(out, commit)), false)
})
