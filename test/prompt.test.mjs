// The runtime-context block a LayerFS project session's agent reads (src/host/sessions/prompt.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = mkdtempSync(join(tmpdir(), 'dsh-layerfs-prompt-'))
await build({ stdin: { contents: "export * from './src/host/sessions/prompt.ts'", resolveDir: process.cwd(), loader: 'ts' }, outfile: join(root, 'prompt.mjs'), bundle: true, platform: 'node', format: 'esm', target: 'node24' })
const { projectContext, sessionSandboxName } = await import(pathToFileURL(join(root, 'prompt.mjs')))

const bound = { project: 'acme/app', machine: 'docker', branch: 'dsh.abc', scratch: '/tmp/scratch', sandbox: 'run-abc' }

test('names every project setting with its value and variable', () => {
  const text = projectContext(bound, { checkpoints: true })
  assert.match(text, /^## LayerFS project session/)
  assert.match(text, /\*\*not\*\* in the local working directory/)
  for (const [value, variable] of [['"acme/app"', '$DSH_LAYERFS_PROJECT'], ['"dsh.abc"', '$DSH_LAYERFS_BRANCH'], ['"run-abc"', '$DSH_LAYERFS_SANDBOX']]) {
    const row = text.split('\n').find((line) => line.includes(variable) && line.startsWith('|'))
    assert.ok(row?.includes(value), `${variable} row shows ${value}: ${row}`)
  }
  assert.match(text, /\| Machine \| "docker" \| `\$DSH_LAYERFS_MACHINE` \|/)
  assert.match(text, /\$DSH_LAYERFS_CLI` \/ `\$DSH_LAYERFS_SDK/)
  assert.match(text, /Load the `dsh-layerfs` skill before your first LayerFS call/)
  assert.match(text, /with `file` calls on the session Branch/)
  assert.match(text, /mount, exec, commit, unmount in one bash call/)
  assert.match(text, /relative to the Workspace root, never its mount path/)
  // dsh makes no Sandbox or Workspace for the session: where commands run is the agent's choice
  assert.doesNotMatch(text, /Session Sandbox|DSH_LAYERFS_WS|dsh's Workspace/)
  assert.match(text, /dsh mounts nothing for you/)
  // one Sandbox for the whole conversation, never created and removed per turn (#82/83)
  assert.match(text, /keep it for the whole conversation \(never remove it at the end of a turn\)/)
  assert.doesNotMatch(text, /close the Sandboxes you created/)
  assert.match(text, /unmount every Workspace you mounted/)
  assert.match(text, /never read, write or `cd` into them directly/)
  assert.doesNotMatch(text, /checkpoint controls/)
})

test('a main agent and a subagent are told different checkpoint and sharing rules', () => {
  const main = projectContext(bound, { checkpoints: true })
  const sub = projectContext(bound, { checkpoints: true, subagent: true })
  assert.match(main, /at the end of every turn in which the session Branch moved/)
  assert.match(main, /\*\*Subagents\*\* you start share/)
  assert.match(sub, /your own turns record none/)
  assert.match(sub, /\*\*You are a subagent:\*\*/)
  assert.doesNotMatch(sub, /at the end of every turn/)
})

test('missing values read as not set, and checkpoints off is said', () => {
  const text = projectContext({ project: 'acme/app', scratch: '/s' }, { checkpoints: false })
  assert.match(text, /\| \(not set yet\) \| `\$DSH_LAYERFS_BRANCH` \|/)
  assert.match(text, /\| Machine \| \(unknown\)/)
  assert.match(text, /Checkpoints are off/)
})


test('the session Sandbox name is one per conversation, valid for LayerFS and never a retired dsh- name', () => {
  const id = 'session-ee46ee06-44a6-43ea-8d58-e2b203560a61'
  assert.equal(sessionSandboxName(id), 'run-ee46ee0644a6')
  assert.equal(sessionSandboxName(id), sessionSandboxName(id))
  assert.notEqual(sessionSandboxName(id), sessionSandboxName('session-69ab1724-d961-4dff-8c6e-fdca0119b194'))
  assert.match(sessionSandboxName(id), /^[a-z0-9][a-z0-9_.-]{0,62}$/)
  assert.doesNotMatch(sessionSandboxName(id), /^dsh-/)
})
