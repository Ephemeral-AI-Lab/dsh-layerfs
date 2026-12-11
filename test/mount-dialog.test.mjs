// Mount a Workspace, layout A (src/client/machines/MountForProject.tsx), driven with the mini hook runtime:
// one flat list of machines (usable first, the one usable machine chosen with its Sandboxes as radio rows
// under it), the PostgreSQL Store attached to no machine (one accent line, Attach a machine, never New
// Sandbox), each row's one action (Start, Attach, none) and short tag, This Mac's header as the host-mode
// choice, and the Mount form (NewWorkspace, compact) naming its target or saying why it waits.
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
      "export { NewWorkspace } from './src/client/machines/SandboxTerminals.tsx'",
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
    // a Sandbox runs; host mode answers NotFound before its first mount
    readSandbox: async (name) => {
      if (name === 'host') throw Object.assign(new Error('no host environment yet'), { code: 'NotFound' })
      const b = fleet.sandboxes.find((x) => x.name === name)
      return { id: name, name, state: 'ready', image: null, machine: b?.machine ?? null, workspaces: [] }
    },
    useMachines: (sel) => sel({ data: fleet }), useCreations: (sel) => sel({}), useStartups: (sel) => sel({}),
  }
}
const props = (over) => ({ onClose: () => {}, onMounted: () => {}, ...over })
async function open(fleet, projects, over) {
  globalThis.__mount = { ctx: ctx(fleet, projects) }
  const d = M.mount(M.MountForProjectDialog, props(over))
  await d.settle(); await d.settle(); await d.settle()
  return d
}
const rowsOf = (tree) => M.elements(tree).filter((e) => e.type === M.MachineRow)
const formOf = (tree) => M.elements(tree).find((e) => e.type === M.NewWorkspace)
/** The "Where it runs" list the form carries under its fields. */
const listOf = (tree) => formOf(tree).props.where
const PG = { key: 'notes-pg/journal', name: 'journal', kind: 'postgresql', machine: null }
const SQ = { key: 'mnt-sq/journal', name: 'journal', kind: 'sqlite', machine: 'docker' }

test('layout A: the title names the project with its Store after it; the form is compact, the list under its fields', async () => {
  const d = await open(view({ sandboxes: [box('journal-a', 'docker')] }), [SQ], { project: SQ.key })
  const all = M.elements(d.tree)
  const h2 = all.find((e) => e.type === 'h2')
  assert.match(M.text(h2), /^mountTitle\{"project":"journal"\}mnt-sq$/)
  const form = formOf(d.tree)
  assert.equal(form.props.project, SQ.key, 'the project fixed: the form leaves its field out')
  assert.ok(form.props.where, 'Where it runs, under the fields')
  assert.equal(M.locales.en.mountTitle.replace('{project}', 'journal'), 'Mount journal')
  assert.ok(M.locales.zh.mountTitle && M.locales.zh.mountNewSandboxOn && M.locales.zh.mountUseForkShort)
})

test('machine ordering and preselection: usable machines first; the one usable machine is chosen with its Sandboxes under it', async () => {
  const d = await open(view({ sandboxes: [box('journal-a', 'docker'), box('dsh-0123', 'docker')] }), [SQ], { project: SQ.key })
  const rows = rowsOf(listOf(d.tree))
  assert.deepEqual(rows.map((r) => `${r.props.m.name}:${r.props.fit.kind}`), ['docker:ready', 'macos-host:elsewhere'])
  // its Sandboxes as radio rows (never a session's own); no Sandbox chosen for the person
  const targets = M.elements(rows[0].props.children)[0]
  assert.deepEqual(targets.props.boxes.map((b) => b.name), ['journal-a'])
  assert.equal(targets.props.where, '')
  assert.ok(!rows[1].props.children, 'no Sandboxes under a machine that cannot take it')
  const form = formOf(d.tree)
  assert.equal(form.props.waiting.why, 'mountWhyChip', 'Mount waits, with its reason in the footer')
  assert.equal(form.props.waiting.words, 'mountWhyChip{"machine":"docker"}')
})

test('the target chosen last is chosen again, and the Mount button names it', async () => {
  const store = new Map([['dsh-layerfs:mount-for:mnt-sq/journal', 'journal-a']])
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }
  try {
    const d = await open(view({ sandboxes: [box('journal-a', 'docker'), box('journal-b', 'docker')] }), [SQ], { project: SQ.key })
    const targets = M.elements(rowsOf(listOf(d.tree))[0].props.children)[0]
    assert.equal(targets.props.where, 'journal-a', 'its row is the chosen one')
    const form = formOf(d.tree)
    assert.equal(form.props.info.name, 'journal-a', 'the Mount form mounts in journal-a')
    assert.equal(form.props.waiting, null, 'nothing to wait for')
    assert.equal(form.props.submitWords(false), 'mountInTarget{"name":"journal-a"}')
    assert.equal(form.props.submitWords(true), 'mountForkInTarget{"name":"journal-a"}')
    assert.equal(M.locales.en.mountInTarget.replace('{name}', 'journal-a'), 'Mount in journal-a')
  } finally { delete globalThis.localStorage }
})

test('This Mac alone takes the project: host mode is chosen, the button says "Mount on This Mac"', async () => {
  const fleet = view({ postgresql: [{ name: 'notes-pg', attached: [{ machine: 'macos-host', reached: null }] }] })
  const d = await open(fleet, [PG], { project: PG.key })
  const rows = rowsOf(listOf(d.tree))
  assert.deepEqual(rows.map((r) => `${r.props.m.name}:${r.props.fit.kind}`), ['macos-host:ready', 'docker:attach'])
  assert.equal(rows[0].props.selected, true, 'This Mac\'s header is the chosen one')
  const form = formOf(d.tree)
  assert.equal(form.props.info.name, 'host', 'host mode (the host environment before its first mount)')
  assert.equal(form.props.waiting, null)
  assert.equal(form.props.submitWords(false), 'mountOnHost{"name":"hostMac"}')
  assert.equal(M.locales.en.mountOnHost.replace('{name}', M.locales.en.hostMac), 'Mount on This Mac')
})

test('a PostgreSQL Store attached to no machine: one accent line, Attach a machine and each row\'s Attach; no New Sandbox, Mount waits', async () => {
  const d = await open(view(), [PG], { project: PG.key })
  const list = M.elements(listOf(d.tree))
  const nowhere = list.find((e) => e.props?.['data-mount-nowhere'] === 'notes-pg')
  assert.ok(nowhere, 'the line')
  assert.match(M.text(nowhere), /mountNowhereLine\{"store":"notes-pg"\}/)
  assert.ok(list.some((e) => e.props?.['data-mount-attach-any'] !== undefined), 'Attach a machine')
  const rows = rowsOf(listOf(d.tree))
  assert.ok(rows.every((r) => r.props.fit.kind === 'attach' && r.props.fit.action === 'attach' && !r.props.selected), 'every row offers Attach; none is chosen')
  assert.ok(rows.every((r) => !r.props.children), 'no Sandboxes and no New Sandbox under a machine that cannot take it')
  assert.equal(formOf(d.tree).props.waiting.why, 'mountWhyAttach')
  assert.equal(M.locales.en.mountNowhereLine, 'Runs on no machine', 'less prose: the title already names the Store')
  assert.ok(M.locales.zh.mountNowhereLine && M.locales.zh.mountAttachAny)
})

test('each row\'s one action and one short tag: Attach, Start, or none; an unusable row keeps its colours and says why', () => {
  const fleet = view()
  globalThis.__mount = { ctx: ctx(fleet, []) }
  const row = (m, fit, project) => M.mount(M.MachineRow, { m, fit, view: fleet, store: project ? project.key.split('/')[0] : '', project, host: m.platform === 'host', hostMachine: 'macos-host', hostName: 'This Mac', selected: false, onChoose: () => {}, children: null }).tree
  const attach = M.elements(row(machine('docker', 'docker'), M.machineFit(machine('docker', 'docker'), PG, []), PG))
  assert.ok(attach.some((e) => e.props?.['data-mount-attach'] === 'docker'), 'Attach')
  const notAttached = attach.find((e) => e.props?.['data-mount-fit'])
  assert.equal(notAttached.props['data-mount-fit'], 'attach')
  assert.equal(notAttached.props.children, 'mountTagNotAttached')
  assert.ok(!attach.some((e) => e.props?.role === 'radio'), 'not a choice')
  const stopped = machine('docker', 'docker', 'stopped')
  const start = M.elements(row(stopped, M.machineFit(stopped, SQ, []), SQ))
  const power = start.find((e) => e.type?.name === 'PowerButton')
  assert.ok(power, 'Start: the machine card\'s own power button')
  assert.equal(power.props.startLabel, 'mountStart')
  assert.equal(power.props.quiet, true, 'Start is a secondary button: the footer\'s Mount is the one primary')
  assert.equal(start.find((e) => e.props?.['data-mount-fit'])?.props.children, 'mountTagStopped')
  assert.equal(start.find((e) => e.props?.['data-tone'] && e.type === 'span' && !e.props['data-mount-fit'])?.props['data-tone'], 'warning', 'its state dot')
  const host = machine('macos-host', 'host')
  const away = M.elements(row(host, M.machineFit(host, SQ, []), SQ))
  assert.equal(away.find((e) => e.props?.['data-mount-fit'])?.props.children, 'mountTagElsewhere{"machine":"docker"}', 'where the Store lives, no action')
  assert.ok(!away.some((e) => e.type?.name === 'PowerButton' || e.props?.['data-mount-attach']))
  assert.ok(!away.some((e) => e.props?.role === 'radio'), 'This Mac that cannot take it is no choice')
  const broken = { ...machine('docker', 'docker', 'broken'), reason: 'unreachable', message: 'docker did not answer' }
  const bad = M.elements(row(broken, M.machineFit(broken, SQ, []), SQ))
  const tag = bad.find((e) => e.props?.['data-mount-fit'])
  assert.equal(tag.props['data-tone'], 'danger')
  assert.equal(tag.props.children, 'docker did not answer', 'the reason, in LayerFS\'s words')
  const ready = M.elements(row(machine('docker', 'docker'), M.machineFit(machine('docker', 'docker'), SQ, []), SQ))
  assert.equal(ready.find((e) => e.props?.['data-mount-fit'])?.props.children, 'mountTagHolds')
  assert.ok(!ready.some((e) => e.props?.role === 'radio'), 'a usable Sandbox machine\'s header is no choice: its Sandboxes are')
  const mac = M.elements(row(host, M.machineFit(host, { ...SQ, machine: 'macos-host' }, []), { ...SQ, machine: 'macos-host' }))
  assert.ok(mac.some((e) => e.props?.role === 'radio' && e.props['data-mount-choose'] === 'macos-host'), 'This Mac\'s header is the host-mode choice')
  assert.equal(M.locales.en.mountTagElsewhere.replace('{machine}', 'docker'), 'Store is on docker')
})

const fleetPg = (machines, attached = []) => view({ machines, postgresql: [{ name: 'notes-pg', attached: attached.map((m) => ({ machine: m, reached: null })) }] })

test('a machine the Store is not attached to always offers Attach, never Start; row actions are never primary', () => {
  const fleet = view()
  globalThis.__mount = { ctx: ctx(fleet, []) }
  const row = (m, fit, project) => M.elements(M.mount(M.MachineRow, { m, fit, view: fleet, store: 'notes-pg', project, host: false, hostMachine: 'macos-host', hostName: 'This Mac', selected: false, onChoose: () => {}, children: null }).tree)
  const lima = machine('lima1', 'lima', 'stopped')
  const els = row(lima, M.machineFit(lima, PG, []), PG)
  assert.ok(els.some((e) => e.props?.['data-mount-attach'] === 'lima1'), 'Attach')
  assert.ok(!els.some((e) => e.type === 'PowerButton' || e.type?.name === 'PowerButton'), 'no Start')
  assert.equal(els.find((e) => e.props?.['data-mount-fit'])?.props.children, 'mountTagNotAttached')
  assert.ok(els.some((e) => e.props?.children === 'mountTagStopped'), '"stopped" as a second quiet word')
  for (const [m, project] of [[lima, PG], [machine('docker', 'docker', 'stopped'), SQ], [machine('docker', 'docker'), PG]]) {
    const all = row(m, M.machineFit(m, project, []), project)
    assert.ok(!all.some((e) => e.type === 'Button' && e.props.variant === 'primary'), `${m.name}: no primary button in a row`)
    for (const p of all.filter((e) => e.type?.name === 'PowerButton')) assert.equal(p.props.quiet, true)
  }
})

test('Attach on a stopped machine starts it first (the card\'s own start call), then tests and attaches; a failed start shows inline and attaches nothing', async () => {
  const fleet = view()
  const calls = []
  const base = ctx(fleet, [])
  let refuse = false
  globalThis.__mount = { ctx: { ...base,
    act: async (action) => { calls.push(['act', action]); if (refuse) throw new Error('lima1 did not start: disk full') },
    api: { call: async (method, path, body) => { calls.push([method, path, body]); return path.endsWith('attach-test') ? { ok: true, latencyMs: 3, version: '16', error: null } : { results: [{ machine: 'lima1', ok: true }] } } },
    reload: () => calls.push(['reload']),
  } }
  const lima = machine('lima1', 'lima', 'stopped')
  const r = M.mount(M.MachineRow, { m: lima, fit: M.machineFit(lima, PG, []), view: fleet, store: 'notes-pg', project: PG, host: false, hostMachine: 'macos-host', hostName: 'This Mac', selected: false, onChoose: () => {}, children: null })
  M.elements(r.tree).find((e) => e.props?.['data-mount-attach'] === 'lima1').props.onClick()
  r.render()
  const button = M.elements(r.tree).find((e) => e.props?.['data-mount-attach'] === 'lima1')
  assert.equal(button.props.children, 'starting', 'the button says Starting… while it starts')
  await r.settle(); await r.settle()
  assert.deepEqual(calls.map((c) => c[0] === 'act' ? `act:${c[1].kind}:${c[1].name}` : `${c[0]} ${c[1] ?? ''}`), [
    'act:start:lima1', 'POST /api/stores/notes-pg/attach-test', 'POST /api/stores/notes-pg/attach', 'reload ',
  ])
  // a start LayerFS refuses: its reason under the row, no attach
  calls.length = 0; refuse = true
  const f = M.mount(M.MachineRow, { m: lima, fit: M.machineFit(lima, PG, []), view: fleet, store: 'notes-pg', project: PG, host: false, hostMachine: 'macos-host', hostName: 'This Mac', selected: false, onChoose: () => {}, children: null })
  M.elements(f.tree).find((e) => e.props?.['data-mount-attach'] === 'lima1').props.onClick()
  await f.settle(); await f.settle()
  assert.deepEqual(calls.map((c) => c[0]), ['act'], 'nothing attached after a failed start')
  const alert = M.elements(f.tree).find((e) => e.props?.role === 'alert')
  assert.match(M.text(alert), /disk full/)
  assert.equal(M.elements(f.tree).find((e) => e.props?.['data-mount-attach'] === 'lima1').props.children, 'mountAttach', 'Attach again')
})

test('the long tail folds: with no machine attached, This Mac and the running ones show, five stopped Lima machines fold behind one row that opens in place', async () => {
  const limas = ['lima1', 't3-box', 't3v-box', 'tutorial-box', 'unk-lima'].map((n) => machine(n, 'lima', 'stopped'))
  const d = await open(fleetPg([machine('macos-host', 'host'), machine('docker', 'docker'), ...limas]), [PG], { project: PG.key })
  const names = () => rowsOf(listOf(d.tree)).map((r) => r.props.m.name)
  assert.deepEqual(names(), ['macos-host', 'docker'])
  const more = M.elements(listOf(d.tree)).find((e) => e.props?.['data-mount-more'] !== undefined)
  assert.equal(more.props['data-mount-more'], 5)
  assert.equal(M.text(more), 'mountShowMore{"count":"5"}')
  assert.equal(M.locales.en.mountShowMore.replace('{count}', '5'), 'Show 5 more machines')
  assert.ok(M.locales.zh.mountShowMore.includes('{count}'))
  more.props.onClick()
  await d.settle()
  assert.deepEqual(names(), ['macos-host', 'docker', 'lima1', 't3-box', 't3v-box', 'tutorial-box', 'unk-lima'])
  assert.ok(!M.elements(listOf(d.tree)).some((e) => e.props?.['data-mount-more'] !== undefined), 'opened in place')
  // attached but stopped: one Start from usable, never folded
  const e = await open(fleetPg([machine('macos-host', 'host'), machine('docker', 'docker'), ...limas], ['lima1']), [PG], { project: PG.key })
  assert.deepEqual(rowsOf(listOf(e.tree)).map((r) => `${r.props.m.name}:${r.props.fit.kind}`), ['lima1:stopped', 'macos-host:attach', 'docker:attach'])
})
