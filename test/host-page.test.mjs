// The host machine's page (this computer): its tabs (machine-tabs.ts
// `hostTabs`) and the page wiring (MachineDetail.tsx, HostTabs.tsx).
//   node --test test/host-page.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = mkdtempSync(join(root, 'lib', '.test-host-page-'))
await build({ absWorkingDir: root, stdin: { contents: "export * from './src/client/machines/machine-tabs.ts'", resolveDir: root, loader: 'ts' }, outfile: join(out, 'host.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24', logLevel: 'warning' })
const T = await import(pathToFileURL(join(out, 'host.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))
const src = (p) => readFileSync(join(root, p), 'utf8')

test('host tabs: a Mac (folders-only Sandboxes) has Workspaces, Stores, Machines, Files and Logs, never Sandboxes or Images', () => {
  assert.deepEqual(T.hostTabs({ isolated: false, images: true, files: true, log: true }), ['overview', 'terminals', 'stores', 'machines', 'files', 'log'])
  assert.deepEqual(T.hostTabs({ isolated: false, images: false, files: false, log: false }), ['overview', 'terminals', 'stores', 'machines'])
})

test('host tabs: a Linux host (namespaces) adds Sandboxes, and Images when the CLI has them', () => {
  assert.deepEqual(T.hostTabs({ isolated: true, images: true, files: true, log: true }), ['overview', 'terminals', 'sandboxes', 'images', 'stores', 'machines', 'files', 'log'])
  assert.deepEqual(T.hostTabs({ isolated: true, images: false, files: true, log: true }), ['overview', 'terminals', 'sandboxes', 'stores', 'machines', 'files', 'log'])
})

test('page wiring: the host reads as This Mac with no power button, and its own tab bodies', () => {
  const page = src('src/client/machines/MachineDetail.tsx')
  assert.match(page, /const host = m\.platform === 'host'/)
  assert.match(page, /hostTabs\(\{ isolated, images: hasImages, files: hasFiles, log: view\.features\?\.inspect\?\.sandboxLog === true && !!hostEnvironment\(view, m\) \}\)/)
  assert.match(page, /\{!host && power\}/)
  assert.match(page, /<HostWorkspaces /)
  assert.match(page, /<HostMachines /)
  assert.match(page, /host \? <HostLogs /)
  const tabs = src('src/client/machines/HostTabs.tsx')
  assert.match(tabs, /kind="sandbox" name=\{HOST_ENVIRONMENT\}/)
  assert.match(tabs, /x\.platform !== 'host'/)
})

test('host mount: with host mode, Mount here opens New workspace for the `host` environment on this machine (POST /api/sandboxes/host/workspaces sends --host)', () => {
  const tabs = src('src/client/machines/HostTabs.tsx')
  assert.match(tabs, /name: HOST_ENVIRONMENT, state: 'ready', image: null, machine: m\.name, workspaces: \[\]/)
  assert.match(tabs, /<NewWorkspace info=\{info\}/)
  assert.match(tabs, /hostMode \? <Button[\s\S]*?data-host-mount/)
  assert.match(src('src/client/machines/SandboxTerminals.tsx'), /'POST', `\/api\/sandboxes\/\$\{enc\(info\.name\)\}\/workspaces`/)
})

