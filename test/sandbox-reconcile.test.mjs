// A deleted Sandbox leaves the machines view at once: a stale probe's names lose to the Sandbox list (verification pass 2026-12-11).
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = mkdtempSync(join(tmpdir(), 'dsh-sandbox-reconcile-'))
await build({
  absWorkingDir: root, entryPoints: { machines: 'src/host/routes/machines.ts' },
  outdir: out, bundle: true, format: 'esm', platform: 'node', target: 'node24', logLevel: 'warning', outExtension: { '.js': '.mjs' },
  packages: 'external',
})
const { reconcileSandboxes } = await import(pathToFileURL(join(out, 'machines.mjs')).href)
process.on('exit', () => rmSync(out, { recursive: true, force: true }))

test('a name the Sandbox list no longer holds is dropped, and the count follows', () => {
  const m = { name: 'docker', sandboxes: ['uxv-ws-a', 'uxv-ws-b'], sandboxesCount: 2 }
  assert.deepEqual(reconcileSandboxes(m, new Set(['uxv-ws-b'])), { name: 'docker', sandboxes: ['uxv-ws-b'], sandboxesCount: 1 })
})

test('nothing to drop: the same record back', () => {
  const m = { sandboxes: ['a'], sandboxesCount: 1 }
  assert.equal(reconcileSandboxes(m, new Set(['a', 'b'])), m)
})

test('a cut name list (more than LayerFS lists) is left as it is', () => {
  const m = { sandboxes: ['a', 'b'], sandboxesCount: 25 }
  assert.equal(reconcileSandboxes(m, new Set(['b'])), m)
})
