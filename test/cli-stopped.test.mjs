// A clean stop (layerfs-os `exit_on`): LayerFS honours SIGINT/SIGTERM at a safe point, writes its
// `Stopped` refusal on stderr and exits 130. The wrapper (src/host/layerfs/cli.ts) reads that as a
// refusal, so a stopped backup ends `stopped`; a 130 without that answer, or any other refusal at
// 130, stays Unknown.
//   node --test test/cli-stopped.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = mkdtempSync(join(tmpdir(), 'dsh-cli-stopped-'))
process.on('exit', () => rmSync(root, { recursive: true, force: true }))
await build({
  stdin: { contents: "export * from './src/host/layerfs/cli.ts'\n", resolveDir: process.cwd(), loader: 'ts' },
  outfile: join(root, 'cli.mjs'), bundle: true, platform: 'node', format: 'esm', target: 'node24', logLevel: 'warning',
})
const C = await import(pathToFileURL(join(root, 'cli.mjs')))

/** A CLI that writes `stderr` lines and exits `code`. */
function fake(lines, code) {
  const dir = mkdtempSync(join(root, 'cli-'))
  mkdirSync(join(dir, 'home'))
  writeFileSync(join(dir, 'home', 'layerfs.json'), '{}')
  const cli = join(dir, 'layerfs')
  writeFileSync(cli, `#!/usr/bin/env node\nfor (const l of ${JSON.stringify(lines)}) process.stderr.write(JSON.stringify(l) + '\\n')\nprocess.exit(${code})\n`)
  chmodSync(cli, 0o755)
  return { cli, home: join(dir, 'home') }
}
const run = (f) => C.execute(f, ['backup', 'create', 'ex378', 'minio', '--detail', '--progress'], { onProgress: () => {} })
const STOPPED = { error: 'Stopped', message: 'stopped in send', fix: null, detail: { phase: 'send', committed: false, where: 'docker' } }

test('exit 130 with Stopped is LayerFS’s refusal', async () => {
  await assert.rejects(run(fake([{ phase: 'send', done: 8, total: 16 }, STOPPED], 130)), (e) =>
    e.code === 'Stopped' && e.transport === 'refusal' && e.detail?.committed === false && e.detail?.phase === 'send')
})

test('exit 130 without an answer, or with another refusal, stays Unknown', async () => {
  await assert.rejects(run(fake([{ phase: 'send', done: 8, total: 16 }], 130)), (e) => e.code === 'Unknown' && e.transport === 'transport-unknown')
  await assert.rejects(run(fake([{ error: 'Busy', message: 'busy' }], 130)), (e) => e.code === 'Unknown' && e.transport === 'transport-unknown')
  // a refusal at 125 is unchanged
  await assert.rejects(run(fake([{ error: 'Busy', message: 'busy' }], 125)), (e) => e.code === 'Busy' && e.transport === 'refusal')
})
