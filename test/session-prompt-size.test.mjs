// What dsh-layerfs puts into every project session's model context stays small
// (dsh-layerfs #82/83: a 3-turn tiny conversation cost 76–137K tokens a turn).
// The runtime-context block and the `dsh-layerfs` skill body are re-sent with every
// model step of every turn, so each byte here is paid many times over. Raise a cap
// only for guidance the agent needs to be correct, and move detail into the
// skill's reference pages (read on demand) instead.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = mkdtempSync(join(tmpdir(), 'dsh-layerfs-prompt-size-'))
await build({ stdin: { contents: "export * from './src/host/sessions/prompt.ts'", resolveDir: process.cwd(), loader: 'ts' }, outfile: join(root, 'prompt.mjs'), bundle: true, platform: 'node', format: 'esm', target: 'node24' })
const { projectContext, sessionSandboxName } = await import(pathToFileURL(join(root, 'prompt.mjs')))

const bytes = (text) => Buffer.byteLength(text, 'utf8')
const id = 'session-ee46ee06-44a6-43ea-8d58-e2b203560a61'
const binding = { project: 'tutorial/t5-site', machine: 'docker', branch: 'dsh.ee46ee0644a643ea8d58e2b203560a61', scratch: `/Users/someone/.layerfs/dsh/scratch/${id}`, sandbox: sessionSandboxName(id) }

// Before the cut (2026-12-11): context 2,983 B, SKILL.md 26,979 B (catalog description 535 B);
// after: 2,133 B, 10,452 B, 274 B.
test('the runtime-context block stays under 2.8 KB', () => {
  for (const options of [{ checkpoints: true }, { checkpoints: true, subagent: true }, { checkpoints: false }]) {
    const size = bytes(projectContext(binding, options))
    assert.ok(size <= 2800, `projectContext(${JSON.stringify(options)}) is ${size} B`)
  }
})

test('the dsh-layerfs skill body stays under 11 KB and its catalog line under 300 B', () => {
  const skill = readFileSync(new URL('../skills/dsh-layerfs/SKILL.md', import.meta.url), 'utf8')
  const description = /^description: (.*)$/m.exec(skill)?.[1] ?? ''
  assert.ok(description, 'the skill has a description')
  assert.ok(bytes(skill) <= 11_000, `SKILL.md is ${bytes(skill)} B`)
  assert.ok(bytes(description) <= 300, `the catalog description is ${bytes(description)} B`)
})

test('the skill guides one Sandbox per conversation, reused across turns', () => {
  const skill = readFileSync(new URL('../skills/dsh-layerfs/SKILL.md', import.meta.url), 'utf8')
  assert.match(skill, /SB=\$DSH_LAYERFS_SANDBOX/)
  assert.match(skill, /sandbox get "\$SB" >\/dev\/null 2>&1 \|\| layerfs sandbox create "\$SB"/)
  assert.match(skill, /Never remove it at the end of a turn/)
  assert.doesNotMatch(skill, /\*\*Remove it\*\* \(`layerfs sandbox remove "\$SB"`\)/)
})
