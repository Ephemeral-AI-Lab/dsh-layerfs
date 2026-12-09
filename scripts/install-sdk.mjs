#!/usr/bin/env node
// Install the LayerFS Node SDK (`@layerfs/node` and its native addon) that project
// sessions get as `$DSH_LAYERFS_SDK`, from a sealed LayerFS build:
//
//   node scripts/install-sdk.mjs <sealed build dir> [--out <dir>]
//
// The build dir is what `python3 tools/worktree.py build --platform macos` prints in
// a LayerFS worktree of `main` (it holds manifest.json, layerfs.node and
// api/node/src). Every copied file is checked against the manifest's sha256. The SDK
// lands in `<out>/<commit>/`, or `<out>/<commit>-dirty/` for a dirty build (default
// `.layerfs-sdk/` in this checkout, git-ignored), and `sdk.json` records `dirty`: a
// dirty build never replaces the clean install of its commit. The host uses the one
// whose commit and dirty flag equal the pinned CLI's, so build it from the same
// LayerFS source as the CLI (`layerfs --version --json`). The build's dirty flag is
// its own `layerfs --version --json` (the manifest does not record it).
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const args = process.argv.slice(2)
const outAt = args.indexOf('--out')
const out = resolve(outAt >= 0 ? args.splice(outAt, 2)[1] : join(dirname(fileURLToPath(import.meta.url)), '..', '.layerfs-sdk'))
const [from] = args
if (!from || args.length !== 1) {
  console.error('usage: node scripts/install-sdk.mjs <sealed LayerFS build dir> [--out <dir>]')
  process.exit(2)
}
const build = resolve(from)
const manifest = JSON.parse(readFileSync(join(build, 'manifest.json'), 'utf8'))
const commit = manifest?.source?.head
if (manifest.status !== 'sealed' || !/^[a-f0-9]{40}$/.test(commit ?? '')) throw new Error(`${build}: not a sealed LayerFS build with a source commit`)
const hashes = new Map(Array.isArray(manifest.files) ? manifest.files : Object.entries(manifest.files ?? {}))
// The SDK itself: the addon, the package manifests (ESM "type") and its sources.
const wanted = [...hashes.keys()].filter((path) => path === 'layerfs.node' || path === 'api/package.json' || path === 'api/node/package.json' || /^api\/node\/src\/[^/]+$/.test(path))
for (const need of ['layerfs.node', 'api/node/package.json', 'api/node/src/index.js', 'api/node/src/native.js']) {
  if (!wanted.includes(need)) throw new Error(`${build}: the sealed build has no ${need}`)
}
// The build's own identity: the same answer the host compares (commit, dirty).
const cli = join(build, 'layerfs')
if (!hashes.has('layerfs')) throw new Error(`${build}: the sealed build's manifest lists no layerfs`)
if (createHash('sha256').update(readFileSync(cli)).digest('hex') !== hashes.get('layerfs')) throw new Error(`${build}: the sealed build's layerfs does not match the manifest`)
const identity = JSON.parse(execFileSync(cli, ['--version', '--json'], { encoding: 'utf8' }))
if (identity?.commit !== commit || typeof identity?.dirty !== 'boolean') throw new Error(`${build}: layerfs --version --json answers commit ${identity?.commit} dirty ${identity?.dirty}; the manifest says ${commit}`)
const dirty = identity.dirty
const target = join(out, dirty ? `${commit}-dirty` : commit)
const staging = `${target}.${process.pid}.tmp`
rmSync(staging, { recursive: true, force: true })
for (const path of wanted) {
  const source = join(build, path)
  const sum = createHash('sha256').update(readFileSync(source)).digest('hex')
  if (sum !== hashes.get(path)) throw new Error(`${path}: sha256 ${sum} does not match the manifest`)
  mkdirSync(dirname(join(staging, path)), { recursive: true })
  copyFileSync(source, join(staging, path))
}
writeFileSync(join(staging, 'sdk.json'), JSON.stringify({
  commit, dirty, version: manifest.version, platform: manifest.platform, profile: manifest.profile,
  build: manifest.build_id ?? null, from: build, files: wanted.map((path) => [path, hashes.get(path)]),
}, null, 2) + '\n')
if (existsSync(target)) rmSync(target, { recursive: true, force: true })
renameSync(staging, target)
console.log(`Installed the LayerFS Node SDK ${commit.slice(0, 10)}${dirty ? ' dirty' : ''} (${manifest.platform}, ${manifest.profile}) at ${target}`)
