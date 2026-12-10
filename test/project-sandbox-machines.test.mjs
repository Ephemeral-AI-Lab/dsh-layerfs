// A project's Sandboxes carry their machine (2026-12-11): `workspace list` names none, so the host joins
// `sandbox list --detail`. A PostgreSQL project's Workspaces may sit in Sandboxes on several machines;
// the Workspaces view (views/SandboxView.tsx) names each Sandbox's machine when they span more than one.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-project-sandbox-machines-'))
test.after(() => rmSync(out, { recursive: true, force: true }))
await build({
  absWorkingDir: root,
  stdin: { contents: "export { Projects } from './src/host/routes/projects.ts'; export { mountPlaces } from './src/client/views/model.ts'", resolveDir: root, loader: 'ts' },
  outfile: join(out, 'm.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24', external: ['@deepseek-ai/*'], logLevel: 'silent',
})
const M = await import(pathToFileURL(join(out, 'm.mjs')).href)

/** A LayerFS answering the two reads `sandboxes` makes; `asked` records the Sandbox list's options. */
function fakeLfs(asked) {
  return {
    workspace: {
      list: async () => ({ items: [
        { workspace: 'box-d:web', sandbox: 'box-d', branch: 'web', project: 'pg/web', mounted_at: '2026-12-11T01:00:00Z' },
        { workspace: 'box-m:web-2', sandbox: 'box-m', branch: 'web-2', project: 'pg/web', mounted_at: '2026-12-11T02:00:00Z' },
      ] }),
    },
    sandbox: {
      list: async (o) => {
        asked.push(o)
        // a plain list names no machine; --detail does
        return { items: [{ sandbox: 'box-d', ...(o.detail ? { machine: 'docker' } : {}) }, { sandbox: 'box-m', ...(o.detail ? { machine: 'macos-host' } : {}) }, { sandbox: 'idle', ...(o.detail ? { machine: 'lima' } : {}) }] }
      },
    },
  }
}

test('a PostgreSQL project mounted on two machines: each Sandbox carries its own machine; a Sandbox with no mount of it is left out', async () => {
  const asked = []
  const self = { lfs: fakeLfs(asked), sessionOf: () => undefined }
  const rows = await M.Projects.prototype.sandboxes.call(self, 'pg/web')
  assert.ok(asked.every((o) => o.detail === true), 'the Sandbox list is read with --detail (a plain one names no machine)')
  assert.deepEqual(rows.map((r) => [r.name, r.machine, r.workspaces.length]), [['box-d', 'docker', 1], ['box-m', 'macos-host', 1]])
  const places = M.mountPlaces(rows, {}, 'pg/web')
  assert.deepEqual(places.map((p) => [p.sandbox, p.machine]), [['box-d', 'docker'], ['box-m', 'macos-host']], 'the view gets both machines')
})

test('the Workspaces list names the machine only when a project\'s Sandboxes span more than one', () => {
  const src = readFileSync(join(root, 'src/client/views/SandboxView.tsx'), 'utf8')
  assert.match(src, /const manyMachines = new Set\(\(places \?\? \[\]\)\.map\(\(p\) => p\.machine\)\.filter\(Boolean\)\)\.size > 1/)
  assert.match(src, /\{manyMachines && p\.machine && !p\.host \? <span className=\{css\.placeMachine\}>\{p\.machine\}<\/span> : null\}/)
})
