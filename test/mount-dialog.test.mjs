// Mount a Workspace, machine first (src/client/machines/MountForProject.tsx), driven with the mini hook
// runtime: the machines as rows (usable first, the one usable machine chosen with its Sandboxes under it),
// the PostgreSQL Store attached to no machine (said once, Attach a machine, never New Sandbox), each
// row's one action (Start, Attach, none), and the Mount button naming its target.
//   node --test test/mount-dialog.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { miniReact } from './mini-react.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-mount-dialog-'))
test.after(() => rmSync(out, { recursive: true, force: true }))

const fakes = {
  name: 'mount-dialog-fakes',
  setup(b) {
    b.onResolve({ filter: /(^|\/)context\.tsx$/ }, () => ({ path: 'context', namespace: 'fakes' }))
    b.onLoad({ filter: /.*/, namespace: 'fakes' }, () => ({
      loader: 'js',
      contents: [
        'export const useMachinesContext = () => globalThis.__mount.ctx',
        'export const useMachinesMaybe = () => globalThis.__mount?.ctx ?? null',
        'export const MachinesProvider = ({ children }) => children',
      ].join('\n'),
    }))
  },
}
await build({
  absWorkingDir: root,
  stdin: {
    contents: [
      "export { mount, elements, text } from 'react'",
      "export { MountForProjectDialog, MachineRow } from './src/client/machines/MountForProject.tsx'",
      "export { machineFit } from './src/client/machines/mount-form.ts'",
      "export { locales } from './src/client/machines/locale.ts'",
    ].join('\n'),
    resolveDir: root,
    loader: 'tsx',
  },
  outfile: join(out, 'm.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24', logLevel: 'error', jsx: 'automatic',
  loader: { '.module.css': 'local-css', '.css': 'css' }, plugins: [miniReact, fakes],
})
const M = await import(pathToFileURL(join(out, 'm.mjs')).href)

const machine = (name, platform, state = 'ready') => ({ name, platform, backend: null, state, supports: ['sqlite', 'postgresql_sandbox'], cpus: null, memory: null, disk: null, stores: [], sandboxes: [] })
const view = (over = {}) => ({
  available: true, computer: { os: 'macos', name: null, arch: 'arm64' }, layerfs: null, platforms: [], stores: [], live: {},
  machines: [machine('macos-host', 'host'), machine('docker', 'docker')], postgresql: [], sandboxes: [], ...over,
})
const box = (name, machine) => ({ name, machine, project: null, workspaces: 0, state: 'ready' })
const words = (k, v) => (v ? `${k}${JSON.stringify(v)}` : k)
function ctx(fleet, projects) {
  return {
    t: words, tw: (w) => words(w.key, w.values), kind: (p) => p, stateWord: (look) => look.label ?? look.raw ?? 'unknown', storageT: words,
    refusal: {}, api: { call: async () => ({}) }, reload: () => {}, act: async () => {}, activate: () => () => {},
    projects: async () => projects,
    useMachines: (sel) => sel({ data: fleet }), useCreations: (sel) => sel({}), useStartups: (sel) => sel({}),
  }
}
const props = (over) => ({ onClose: () => {}, onMounted: () => {}, ...over })
async function open(fleet, projects, over) {
  globalThis.__mount = { ctx: ctx(fleet, projects) }
  const d = M.mount(M.MountForProjectDialog, props(over))
  await d.settle(); await d.settle()
  return d
}
const rowsOf = (tree) => M.elements(tree).filter((e) => e.type === M.MachineRow)
const PG = { key: 'notes-pg/journal', name: 'journal', kind: 'postgresql', machine: null }
const SQ = { key: 'mnt-sq/journal', name: 'journal', kind: 'sqlite', machine: 'docker' }

test('machine ordering and preselection: usable machines first; the one usable machine is chosen with its Sandboxes under it', async () => {
  const d = await open(view({ sandboxes: [box('journal-a', 'docker'), box('dsh-0123', 'docker')] }), [SQ], { project: SQ.key })
  const rows = rowsOf(d.tree)
  assert.deepEqual(rows.map((r) => `${r.props.m.name}:${r.props.fit.kind}`), ['docker:ready', 'macos-host:elsewhere'])
  assert.equal(rows[0].props.selected, true, 'the one usable machine is chosen')
  assert.equal(rows[1].props.selected, false)
  // its targets: the Sandboxes on it (never a session's own); no Sandbox chosen for the person
  const targets = M.elements(rows[0].props.children)[0]
  assert.deepEqual(targets.props.boxes.map((b) => b.name), ['journal-a'])
  assert.equal(targets.props.where, '')
  const why = M.elements(d.tree).find((e) => e.props?.['data-mount-why'])
  assert.equal(why.props['data-mount-why'], 'mountWhyChip')
  assert.equal(M.elements(d.tree).find((e) => e.props?.['data-mount-submit']).props.disabled, true, 'Mount waits, with its reason')
})

test('the target chosen last is chosen again, and the Mount button names it', async () => {
  const store = new Map([['dsh-layerfs:mount-for:mnt-sq/journal', 'journal-a']])
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }
  try {
    const d = await open(view({ sandboxes: [box('journal-a', 'docker'), box('journal-b', 'docker')] }), [SQ], { project: SQ.key })
    const chosen = M.elements(d.tree).find((e) => e.props?.name === 'journal-a' && typeof e.props.submitWords === 'function')
    assert.ok(chosen, 'the Mount form follows for journal-a')
    assert.equal(chosen.props.submitWords(false), 'mountInTarget{"name":"journal-a"}')
    assert.equal(chosen.props.submitWords(true), 'mountForkInTarget{"name":"journal-a"}')
    assert.equal(M.locales.en.mountInTarget.replace('{name}', 'journal-a'), 'Mount in journal-a')
  } finally { delete globalThis.localStorage }
})

test('This Mac alone takes the project: host mode is chosen, the button says "Mount on This Mac"', async () => {
  const fleet = view({ postgresql: [{ name: 'notes-pg', attached: [{ machine: 'macos-host', reached: null }] }] })
  const d = await open(fleet, [PG], { project: PG.key })
  const rows = rowsOf(d.tree)
  assert.deepEqual(rows.map((r) => `${r.props.m.name}:${r.props.fit.kind}`), ['macos-host:ready', 'docker:attach'])
  const chosen = M.elements(d.tree).find((e) => e.props?.name === 'host' && typeof e.props.submitWords === 'function')
  assert.ok(chosen, 'host mode chosen')
  assert.equal(chosen.props.submitWords(false), 'mountOnHost{"name":"hostMac"}')
  assert.equal(M.locales.en.mountOnHost.replace('{name}', M.locales.en.hostMac), 'Mount on This Mac')
})

test('a PostgreSQL Store attached to no machine: said plainly, Attach a machine and each row\'s Attach; no New Sandbox, Mount waits', async () => {
  const d = await open(view(), [PG], { project: PG.key })
  const all = M.elements(d.tree)
  const nowhere = all.find((e) => e.props?.['data-mount-nowhere'] === 'notes-pg')
  assert.ok(nowhere, 'the empty state')
  assert.match(M.text(nowhere) + JSON.stringify(M.elements(nowhere).map((e) => e.props.title ?? '')), /mountNowhereTitle/)
  assert.ok(all.some((e) => e.props?.['data-mount-attach-any'] !== undefined), 'Attach a machine')
  const rows = rowsOf(d.tree)
  assert.ok(rows.every((r) => r.props.fit.kind === 'attach' && r.props.fit.action === 'attach' && !r.props.selected), 'every row offers Attach; none is chosen')
  assert.ok(rows.every((r) => !r.props.children), 'no Sandboxes and no New Sandbox under a machine that cannot take it')
  assert.equal(all.find((e) => e.props?.['data-mount-why']).props['data-mount-why'], 'mountWhyAttach')
  assert.match(M.locales.en.mountNowhereTitle, /runs on no machine yet/)
  assert.ok(M.locales.zh.mountNowhereTitle && M.locales.zh.mountAttachAny)
})

test('each row\'s one action: Attach, Start, or a line with none; an unusable row keeps its colours and says why', () => {
  const fleet = view()
  globalThis.__mount = { ctx: ctx(fleet, []) }
  const row = (m, fit, project) => M.mount(M.MachineRow, { m, fit, view: fleet, store: project ? project.key.split('/')[0] : '', project, host: m.platform === 'host', hostMachine: 'macos-host', hostName: 'This Mac', selected: false, onChoose: () => {}, children: null }).tree
  const attach = M.elements(row(machine('docker', 'docker'), M.machineFit(machine('docker', 'docker'), PG, []), PG))
  assert.ok(attach.some((e) => e.props?.['data-mount-attach'] === 'docker'), 'Attach')
  assert.equal(attach.find((e) => e.props?.['data-mount-fit'])?.props['data-mount-fit'], 'attach')
  assert.ok(!attach.some((e) => e.props?.role === 'radio'), 'not a choice')
  const stopped = machine('docker', 'docker', 'stopped')
  const start = M.elements(row(stopped, M.machineFit(stopped, SQ, []), SQ))
  const power = start.find((e) => e.type?.name === 'PowerButton')
  assert.ok(power, 'Start: the machine card\'s own power button')
  assert.equal(power.props.startLabel, 'mountStart')
  const host = machine('macos-host', 'host')
  const away = M.elements(row(host, M.machineFit(host, SQ, []), SQ))
  assert.equal(away.find((e) => e.props?.['data-mount-fit'])?.props.children, 'mountFitElsewhere{"machine":"docker"}', 'where the Store lives, no action')
  assert.ok(!away.some((e) => e.type?.name === 'PowerButton' || e.props?.['data-mount-attach']))
  const broken = { ...machine('docker', 'docker', 'broken'), reason: 'unreachable', message: 'docker did not answer' }
  const bad = M.elements(row(broken, M.machineFit(broken, SQ, []), SQ))
  const chip = bad.find((e) => e.props?.['data-mount-fit'])
  assert.equal(chip.props['data-tone'], 'danger')
  assert.equal(chip.props.children, 'docker did not answer', 'the reason, in LayerFS\'s words')
  const ready = M.elements(row(machine('docker', 'docker'), M.machineFit(machine('docker', 'docker'), SQ, []), SQ))
  assert.ok(ready.some((e) => e.props?.role === 'radio' && e.props['data-mount-choose'] === 'docker'), 'a usable row is a choice')
})
