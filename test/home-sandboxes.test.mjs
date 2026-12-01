// Unit tests for Home Sandboxes tab, MachineStrip filter composition,
// fleet-derived tab counts and grouped tab warnings, empty/loading/error states,
// HomeOverview tab integration, StoragePage sandbox breadcrumb, and EN/ZH copy.
//   node --test test/home-sandboxes.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { miniReact } from './mini-react.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-home-sandboxes-'))

const stubPlugin = {
  name: 'home-sandboxes-stubs',
  setup(b) {
    const at = (file) => new RegExp(`(^|/)${file.replace('.', '\\.')}$`)
    b.onResolve({ filter: at('context.tsx') }, () => ({ path: 'context', namespace: 'ctx-stub' }))
    b.onLoad({ filter: /.*/, namespace: 'ctx-stub' }, () => ({
      loader: 'js',
      contents: [
        'export const useMachinesContext = () => { const c = globalThis.__homeSandboxes?.ctx; if (!c) throw new Error("no faked machines context"); return c }',
        'export const useMachinesMaybe = () => globalThis.__homeSandboxes?.ctx ?? null',
        'export const MachinesProvider = ({ children }) => children',
        'export const tabOfView = (view) => (view.kind === "board" ? "machines" : `${view.kind}:${view.name}`)',
      ].join('\n'),
    }))
    b.onResolve({ filter: /^\.\.?\/setup\/store\.ts$/ }, () => ({ path: 'setup-store', namespace: 'setup-stub' }))
    b.onLoad({ filter: /.*/, namespace: 'setup-stub' }, () => ({
      loader: 'js',
      contents: 'export const setupDialog = { open: () => {}, deferred: () => false }; export const useSetupStatus = () => ({ data: null, loading: false, error: null });',
    }))
    b.onResolve({ filter: /^\.\.?\/doctor\/Doctor\.tsx$/ }, () => ({ path: 'doctor', namespace: 'doctor-stub' }))
    b.onLoad({ filter: /.*/, namespace: 'doctor-stub' }, () => ({
      loader: 'js',
      contents: 'export const useStartDoctor = () => async () => {}; export const DoctorAction = () => null;',
    }))
  },
}

await build({
  absWorkingDir: root,
  stdin: {
    contents: [
      "export { mount, elements, text } from 'react'",
      "export { HomeSandboxes, homeTabsSummary, machineDiskSummary } from './src/client/machines/HomeSandboxes.tsx'",
      "export { MachineStrip } from './src/client/machines/MachineStrip.tsx'",
      "export { SandboxList } from './src/client/machines/SandboxList.tsx'",
      "export { DeleteSandboxDialog } from './src/client/machines/DeleteSandbox.tsx'",
      "export { TabWarnings, tabWithWarnings, tabWarningHint, tipSandboxesLabel, tipMachinesLabel } from './src/client/machines/TabWarnings.tsx'",
      "export { HomeOverview } from './src/client/storage/HomeOverview.tsx'",
      "export { HomeHero } from './src/client/storage/HomeHero.tsx'",
      "export { isOverviewTab } from './src/client/storage/tabs.ts'",
      "export { locales as machineLocales } from './src/client/machines/locale.ts'",
      "export { locales as storageLocales } from './src/client/storage/locale.ts'",
      "export { HostError } from './src/client/api.ts'",
    ].join('\n'),
    resolveDir: root,
    loader: 'tsx',
  },
  outfile: join(out, 'home-sandboxes.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  logLevel: 'error',
  jsx: 'automatic',
  loader: { '.module.css': 'local-css', '.css': 'css' },
  plugins: [miniReact, stubPlugin],
})

const M = await import(pathToFileURL(join(out, 'home-sandboxes.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))

const fill = (s, vars = {}) => String(s).replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? `{${k}}`))
const makeMT = (lang) => (key, vars) => fill(M.machineLocales[lang][key] ?? key, vars)
const makeST = (lang) => (key, vars) => fill(M.storageLocales[lang][key] ?? key, vars)
const enMT = makeMT('en')
const zhMT = makeMT('zh')

const GIB = 2 ** 30

function makeFleet(overrides = {}) {
  return {
    available: true,
    computer: { os: 'linux', name: 'Ubuntu', arch: 'x86_64' },
    machines: [
      { name: 'linux-host', platform: 'host', backend: 'process', state: 'ready', cpus: 8, memory: 16 * GIB, disk: null, stores: [], sandboxes: [], supports: ['sqlite'] },
      { name: 'docker', platform: 'docker', backend: 'docker', state: 'ready', cpus: 4, memory: 8 * GIB, disk: 60 * GIB, stores: [], sandboxes: [], supports: ['sqlite', 'postgresql_sandbox'] },
      { name: 'lima-build', platform: 'lima', backend: 'namespaces', state: 'stopped', cpus: 4, memory: 8 * GIB, disk: 40 * GIB, stores: [], sandboxes: [], supports: ['sqlite'] },
    ],
    platforms: [],
    stores: [],
    postgresql: [],
    sandboxes: [
      { name: 'box-1', machine: 'linux-host', project: 's/app', state: 'ready', live: true, workspaces: 1, branches: ['exp'] },
      { name: 'abc-2', machine: 'linux-host', project: 's/app', state: 'broken', reason: 'lost', workspaces: 1, branches: ['draft'] },
      { name: 'api-dev', machine: 'docker', project: 's/api', state: 'ready', live: true, workspaces: 1, branches: ['feat-login'] },
      { name: 'ci-old', machine: 'lima-build', project: 's/web', state: 'ready', live: null, liveReason: 'machine_stopped', workspaces: 1, branches: ['release'] },
    ],
    live: {
      'linux-host': { name: 'linux-host', freeDisk: 49 * GIB, toolVersion: '2.0', worker: null },
      docker: { name: 'docker', freeDisk: 3.2 * GIB, toolVersion: '2.0', worker: null },
      'lima-build': { name: 'lima-build', freeDisk: 31 * GIB, toolVersion: '2.0', worker: null },
    },
    ...overrides,
  }
}

function makeCtx(lang = 'en', opts = {}) {
  const mt = makeMT(lang)
  const fleet = opts.fleet !== undefined ? opts.fleet : makeFleet()
  const machinesRead = opts.machinesRead ?? { status: fleet ? 'ready' : 'loading', data: fleet, error: null, observedAt: fleet ? 1000 : null }
  const snapshot = opts.snapshot ?? { loaded: true, offered: true, epoch: 1, now: 1000, tick: 15_000, error: null, machines: {}, sandboxes: {} }
  const opened = []
  return {
    opened,
    ctx: {
      t: mt,
      tw: (w) => mt(w.key, w.values),
      doctorT: (k) => k,
      stateWord: (l) => l.raw ?? mt(l.label ?? 'stateUnknown'),
      kind: (p) => p,
      refusal: { category: () => '', inTheWay: '', kind: (k) => k, phase: (p) => p, operation: (o) => o },
      api: { call: async () => ({}), op: async () => ({}), onEvent: () => () => {} },
      useMachines: (sel) => sel(machinesRead),
      useStartups: (sel) => sel({}),
      useRuntime: (sel) => sel({ status: 'ready', data: null, error: null, observedAt: null }),
      useConnected: () => true,
      useCreations: (sel) => sel(opts.creations ?? {}),
      metrics: { watch: () => () => {}, subscribe: () => () => {}, getSnapshot: () => snapshot },
      act: async () => {},
      reload: opts.reload ?? (() => {}),
      recheck: async () => {},
      go: (v) => opened.push(v),
      openStorageTab: () => {},
      closeSandbox: opts.closeSandbox ?? (async () => []),
      readSandbox: async () => ({}),
      sandboxSpace: async () => ({ machine: 'linux-host', observedAt: 1000, sandboxes: [] }),
      sandboxActivity: async () => [],
      cancelInspect: () => {},
    },
  }
}

function expand(node) {
  if (!node || typeof node !== 'object') return node
  if (Array.isArray(node)) return node.map(expand)
  if (typeof node.type === 'function' && (
    node.type.name === 'Stub'
    || node.type === M.MachineStrip
    || node.type.name === 'MachineEmpty'
    || node.type.name === 'MachineSkeleton'
    || node.type.name === 'MachineError'
    || node.type.name === 'ListSkeleton'
    || node.type.name === 'TabWarningCount'
  )) {
    return expand(node.type(node.props))
  }
  const children = node.props?.children
  if (children === undefined) return node
  return { ...node, props: { ...node.props, children: expand(children) } }
}

test('homeTabsSummary computes fleet counts, warnings, and disk lowSpace from fleet live data', () => {
  const fleet = makeFleet()
  const creations = {
    c1: { id: 'c1', input: { name: 'new-box', machine: 'docker', project: 's/core' }, phase: 'unpack', startedAt: 900 },
  }

  const zh = M.homeTabsSummary(fleet, creations, zhMT)
  assert.equal(zh.sandboxTotal, 5)
  assert.deepEqual(zh.machineItems.map((m) => [m.name, m.sandboxCount, m.lowSpace, m.stale]), [
    ['linux-host', 2, false, false],
    ['docker', 2, true, false],
    ['lima-build', 1, false, false],
  ])
  assert.deepEqual(zh.sandboxWarnings.map((w) => [w.kind, w.n, w.line]), [
    ['stopped', 1, '1 个意外停止：abc-2'],
    ['machineDown', 1, '1 个所在机器已停止：ci-old（lima-build）'],
  ])
  assert.deepEqual(zh.machineWarnings.map((w) => [w.kind, w.n, w.line]), [
    ['machineStopped', 1, '1 台已停止：lima-build'],
    ['lowSpace', 1, '1 台空间快满了：docker（剩余 3.2 GiB）'],
  ])

  const en = M.homeTabsSummary(fleet, creations, enMT)
  assert.equal(
    M.tabWarningHint(en.sandboxTotal, en.sandboxWarnings, enMT, 'sandboxes'),
    '5 in all; 1 stopped unexpectedly: abc-2; 1 on a stopped machine: ci-old (lima-build)',
  )
  assert.equal(
    M.tabWarningHint(en.machineItems.length, en.machineWarnings, enMT, 'machines'),
    '3 in all; 1 stopped: lima-build; 1 almost full: docker (3.2 GiB free)',
  )

  // Stopped and busy machines keep live freeDisk and disk total for MachineStrip/meter,
  // while lowSpace warning stays restricted to ready machines.
  assert.deepEqual(
    zh.machineItems.map((m) => [m.name, m.free, m.total, m.lowSpace]),
    [
      ['linux-host', 49 * GIB, null, false],
      ['docker', 3.2 * GIB, 60 * GIB, true],
      ['lima-build', 31 * GIB, 40 * GIB, false],
    ],
  )
  const busyFleet = makeFleet({
    machines: [
      { name: 'busy-vm', platform: 'docker', backend: 'docker', state: 'busy', cpus: 4, memory: 8 * GIB, disk: 100 * GIB, stores: [], sandboxes: [], supports: ['sqlite'] },
      { name: 'sleepy-vm', platform: 'lima', backend: 'vz', state: 'stopped', cpus: 4, memory: 8 * GIB, disk: 100 * GIB, stores: [], sandboxes: [], supports: ['sqlite'] },
    ],
    sandboxes: [],
    live: {
      'busy-vm': { name: 'busy-vm', freeDisk: 5 * GIB, toolVersion: '2.0', worker: null },
      'sleepy-vm': { name: 'sleepy-vm', freeDisk: 1 * GIB, toolVersion: '2.0', worker: null },
    },
  })
  const busyEn = M.homeTabsSummary(busyFleet, {}, enMT)
  assert.deepEqual(
    busyEn.machineItems.map((m) => [m.name, m.free, m.total, m.lowSpace]),
    [
      ['busy-vm', 5 * GIB, 100 * GIB, false],
      ['sleepy-vm', 1 * GIB, 100 * GIB, false],
    ],
  )
  assert.deepEqual(busyEn.machineWarnings.map((w) => w.kind), ['machineStopped'])

  // Stale / probe-failed machine carries stale=true while keeping its sandboxes
  const staleFleet = makeFleet({
    live: {
      ...fleet.live,
      'linux-host': { name: 'linux-host', freeDisk: null, toolVersion: '2.0', worker: null, error: { code: 'Busy', message: 'busy' } },
    },
  })
  const staleZh = M.homeTabsSummary(staleFleet, {}, zhMT)
  assert.equal(staleZh.machineItems[0].stale, true)
  assert.equal(staleZh.machineItems[0].sandboxCount, 2)

  // Loading / null fleet returns '—' and no warnings
  const empty = M.homeTabsSummary(null, {}, enMT)
  assert.equal(empty.sandboxTotal, '—')
  assert.deepEqual(empty.sandboxWarnings, [])
  assert.deepEqual(empty.machineWarnings, [])
})

test('MachineStrip toggles aria-pressed and displays Sandbox counts, free space, and status flags', () => {
  const selectedCalls = []
  const items = [
    { name: 'linux-host', title: 'LayerFS Home', platform: 'host', os: 'linux', state: 'ready', sandboxCount: 1, free: 49 * GIB, total: 100 * GIB, lowSpace: false },
    { name: 'docker', title: 'docker', platform: 'docker', state: 'ready', sandboxCount: 2, free: 3.2 * GIB, total: 60 * GIB, lowSpace: true },
    { name: 'lima-build', title: 'lima-build', platform: 'lima', state: 'stopped', sandboxCount: 0, free: 31 * GIB, total: 40 * GIB, lowSpace: false },
    { name: 'stale-box', title: 'stale-box', platform: 'docker', state: 'ready', sandboxCount: 1, free: null, total: 40 * GIB, lowSpace: false, stale: true },
  ]
  const tree = M.mount(M.MachineStrip, {
    machines: items,
    totalSandboxes: 4,
    selected: 'docker',
    onSelect: (m) => selectedCalls.push(m),
    t: enMT,
  })
  const btns = M.elements(tree.tree).filter((el) => el.type === 'button')
  assert.equal(btns.length, 5)
  assert.equal(btns[0].props['aria-pressed'], false)
  assert.equal(btns[1].props['aria-pressed'], false)
  assert.equal(btns[2].props['aria-pressed'], true)
  assert.match(M.text(btns[1]), /1 Sandbox · 49 GiB free/)
  assert.match(M.text(btns[2]), /Almost full/)
  assert.match(M.text(btns[3]), /Stopped/)
  assert.match(M.text(btns[3]), /0 Sandboxes · 31 GiB free/)
  assert.match(M.text(btns[4]), /Not answering/)
  assert.equal(btns[4].props['data-stale'], true)
  assert.match(String(btns[4].props.title), /stale-box is not answering; its Sandboxes show the last read\./)

  // Clicking selected chip toggles off (null); clicking another selects it; clicking All selects null
  btns[2].props.onClick()
  btns[1].props.onClick()
  btns[0].props.onClick()
  assert.deepEqual(selectedCalls, [null, 'linux-host', null])
})

test('HomeSandboxes composes MachineStrip filter with SandboxList SegmentedControl and opens DeleteSandboxDialog', () => {
  const { ctx, opened } = makeCtx('en')
  globalThis.__homeSandboxes = { ctx }
  const rootEl = M.mount(M.HomeSandboxes, { onNewSandbox: () => {}, onOpenMachines: () => {} })

  // Initially HomeSandboxes passes all 4 rows to SandboxList with hasExternalFilter=false
  let listEl = M.elements(rootEl.tree).find((el) => el.type === M.SandboxList)
  assert.ok(listEl, 'expected SandboxList')
  assert.deepEqual(listEl.props.rows.map((r) => r.sandbox.name), ['abc-2', 'box-1', 'api-dev', 'ci-old'])
  assert.equal(listEl.props.hasExternalFilter, false)

  // Selecting 'linux-host' in MachineStrip filters rows to host and sets hasExternalFilter=true
  let stripTree = expand(listEl.props.beforeToolbar)
  const hostChip = M.elements(stripTree).find((el) => el.type === 'button' && el.props['data-machine-chip'] === 'linux-host')
  hostChip.props.onClick()
  rootEl.render()
  listEl = M.elements(rootEl.tree).find((el) => el.type === M.SandboxList)
  assert.deepEqual(listEl.props.rows.map((r) => r.sandbox.name), ['abc-2', 'box-1'])
  assert.equal(listEl.props.hasExternalFilter, true)

  // Mount SandboxList on those native-filtered rows: SegmentedControl stacks with MachineStrip filter
  const sbListEl = M.mount(M.SandboxList, {
    rows: listEl.props.rows,
    beforeToolbar: listEl.props.beforeToolbar,
    hasExternalFilter: listEl.props.hasExternalFilter,
    onClearExternalFilter: listEl.props.onClearExternalFilter,
    onOpen: listEl.props.onOpen,
    onOpenMachine: listEl.props.onOpenMachine,
    onDelete: listEl.props.onDelete,
    t: enMT,
    disableReads: true,
  })
  let sbTree = expand(sbListEl.tree)
  let rows = M.elements(sbTree).filter((el) => el.type === 'tr' && el.props['data-sandbox-row'])
  assert.deepEqual(rows.map((r) => r.props['data-sandbox-row']), ['abc-2', 'box-1'])
  const seg = M.elements(sbTree).find((el) => el.type === 'SegmentedControl')
  assert.deepEqual(seg.props.options.map((o) => o.label), ['All 2', 'Running 1', 'Needs attention 1'])
  seg.props.onChange('running')
  sbListEl.render()
  sbTree = expand(sbListEl.tree)
  rows = M.elements(sbTree).filter((el) => el.type === 'tr' && el.props['data-sandbox-row'])
  assert.deepEqual(rows.map((r) => r.props['data-sandbox-row']), ['box-1'])

  // Clear filters resets both SandboxList state filter and MachineStrip external filter
  const searchInput = M.elements(sbTree).find((el) => el.type === 'Input')
  searchInput.props.onChange({ target: { value: 'no-match' } })
  sbListEl.render()
  sbTree = expand(sbListEl.tree)
  assert.match(M.text(sbTree), /No matching Sandboxes/)
  M.elements(sbTree).find((el) => el.type === 'Button' && M.text(el) === 'Clear filters').props.onClick()
  rootEl.render()
  listEl = M.elements(rootEl.tree).find((el) => el.type === M.SandboxList)
  assert.equal(listEl.props.hasExternalFilter, false)
  assert.equal(listEl.props.rows.length, 4)

  // Clicking a machine chip with 0 Sandboxes keeps SandboxList mounted AND keeps its toolbar
  // (search, SegmentedControl, sort) so active filters like Running can be clicked off directly
  // two machines hold Sandboxes, so the strip is there to pick from
  const singleFleet = makeFleet({
    sandboxes: [
      { name: 'box-1', machine: 'linux-host', project: 's/app', state: 'ready', live: true, workspaces: 1, branches: ['main'] },
      { name: 'ci-old', machine: 'lima-build', project: 's/web', state: 'ready', live: null, liveReason: 'machine_stopped', workspaces: 1, branches: ['release'] },
    ],
  })
  globalThis.__homeSandboxes = makeCtx('en', { fleet: singleFleet })
  const zeroEl = M.mount(M.HomeSandboxes, {})
  let zeroList = M.elements(zeroEl.tree).find((el) => el.type === M.SandboxList)
  const zeroHost = M.mount(() => M.SandboxList({
    rows: zeroList.props.rows,
    beforeToolbar: zeroList.props.beforeToolbar,
    hasExternalFilter: zeroList.props.hasExternalFilter,
    onClearExternalFilter: zeroList.props.onClearExternalFilter,
    onOpen: zeroList.props.onOpen,
    onDelete: zeroList.props.onDelete,
    t: enMT,
    disableReads: true,
  }), {})
  M.elements(expand(zeroHost.tree)).find((el) => el.type === 'SegmentedControl').props.onChange('running')
  zeroHost.render()
  assert.equal(M.elements(expand(zeroHost.tree)).find((el) => el.type === 'SegmentedControl').props.value, 'running')

  const dockerChip = M.elements(expand(zeroList.props.beforeToolbar)).find((el) => el.type === 'button' && el.props['data-machine-chip'] === 'docker')
  dockerChip.props.onClick()
  zeroEl.render()
  zeroList = M.elements(zeroEl.tree).find((el) => el.type === M.SandboxList)
  assert.ok(zeroList, 'SandboxList must remain mounted when filtering to a 0-Sandbox machine')
  assert.deepEqual(zeroList.props.rows, [])
  assert.equal(zeroList.props.hasExternalFilter, true)
  zeroHost.render()
  let zeroSbTree = expand(zeroHost.tree)
  assert.ok(M.elements(zeroSbTree).find((el) => el.props['data-machine-strip']))
  assert.ok(M.elements(zeroSbTree).find((el) => el.type === 'Input'), 'search input stays visible at 0 rows')
  assert.ok(M.elements(zeroSbTree).find((el) => el.type?.name === 'MenuSelect'), 'sort menu stays visible at 0 rows')
  let zeroSeg = M.elements(zeroSbTree).find((el) => el.type === 'SegmentedControl')
  assert.ok(zeroSeg, 'segment control stays visible at 0 rows')
  assert.equal(zeroSeg.props.value, 'running', 'Running filter stays active at 0 rows')
  assert.deepEqual(zeroSeg.props.options.map((o) => o.label), ['All 0', 'Running 0'])
  assert.match(M.text(zeroSbTree), /No matching Sandboxes/)
  zeroSeg.props.onChange('all')
  zeroHost.render()
  zeroSbTree = expand(zeroHost.tree)
  zeroSeg = M.elements(zeroSbTree).find((el) => el.type === 'SegmentedControl')
  assert.equal(zeroSeg.props.value, 'all', 'Running filter can be clicked off directly at 0 rows')
  zeroList.props.onClearExternalFilter()
  zeroEl.render()
  assert.equal(M.elements(zeroEl.tree).find((el) => el.type === M.SandboxList).props.rows.length, 2)

  // Row navigation & DeleteSandboxDialog
  globalThis.__homeSandboxes = { ctx }
  listEl.props.onOpen('box-1', 'workspace')
  listEl.props.onOpenMachine('docker')
  assert.deepEqual(opened, [
    { kind: 'sandbox', machine: 'linux-host', name: 'box-1', tab: 'terminals' },
    { kind: 'machine', name: 'docker', tab: 'overview' },
  ])
  listEl.props.onDelete('abc-2')
  rootEl.render()
  const delDlg = M.elements(rootEl.tree).find((el) => el.type === M.DeleteSandboxDialog)
  assert.ok(delDlg, 'expected DeleteSandboxDialog instead of unconfirmed close')
  assert.equal(delDlg.props.name, 'abc-2')
})

test('HomeSandboxes renders loading, error, no-machine, and empty-sandbox states', () => {
  // Loading -> SandboxList with loading=true
  globalThis.__homeSandboxes = makeCtx('en', { fleet: null, machinesRead: { status: 'loading', data: null, error: null, observedAt: null } })
  const loadList = M.elements(M.mount(M.HomeSandboxes, {}).tree).find((el) => el.type === M.SandboxList)
  assert.equal(loadList?.props.loading, true)

  // Error with retry -> SandboxList with error + onRetry
  let retries = 0
  globalThis.__homeSandboxes = makeCtx('en', {
    fleet: null,
    machinesRead: { status: 'error', data: null, error: new M.HostError('Busy', 'lock held', 409), observedAt: null },
    reload: () => { retries += 1 },
  })
  const errList = M.elements(M.mount(M.HomeSandboxes, {}).tree).find((el) => el.type === M.SandboxList)
  assert.ok(errList?.props.error)
  errList.props.onRetry()
  assert.equal(retries, 1)

  // No machine can run a Sandbox -> empty with button to Machines tab
  let wentMachines = 0
  globalThis.__homeSandboxes = makeCtx('zh', { fleet: makeFleet({ machines: [], sandboxes: [] }) })
  const noMachTree = expand(M.mount(M.HomeSandboxes, { onOpenMachines: () => { wentMachines += 1 } }).tree)
  assert.match(M.text(noMachTree), /还没有能跑 Sandbox 的机器/)
  assert.match(M.text(noMachTree), /先在「机器」页签添加一台/)
  M.elements(noMachTree).find((el) => el.type === 'Button').props.onClick()
  assert.equal(wentMachines, 1)

  // Machines exist, 0 Sandboxes -> SandboxList with empty rows and New Sandbox CTA
  globalThis.__homeSandboxes = makeCtx('zh', { fleet: makeFleet({ sandboxes: [] }) })
  const emptyList = M.elements(M.mount(M.HomeSandboxes, { onNewSandbox: () => {} }).tree).find((el) => el.type === M.SandboxList)
  assert.deepEqual(emptyList?.props.rows, [])
  assert.match(M.text(emptyList?.props.emptyAction), /新建 Sandbox/)
})

test('HomeOverview wires Sandboxes tab, Machines/Sandboxes warnings, tabActions, and StoragePage breadcrumb', () => {
  assert.equal(M.isOverviewTab('sandboxes'), true)
  const { ctx } = makeCtx('zh')
  globalThis.__homeSandboxes = { ctx }
  const view = { stores: [], machines: [], buckets: [], jobs: [], at: 0 }
  const baseProps = {
    view,
    error: null,
    t: makeST('zh'),
    setup: (k) => k,
    now: 1000,
    doctor: { data: null, loading: false, error: null },
    jobs: [],
    dismissed: new Set(),
    onOpen: () => {},
    onRefresh: () => {},
    onCheckAgain: () => {},
    onNewStore: () => {},
    onConnect: () => {},
    onBackups: () => {},
    onNewMachine: () => {},
    onNewSandbox: () => {},
    onAddStore: () => {},
    onRemoveProject: () => {},
    onRetry: () => {},
    onDismiss: () => {},
    onBackup: () => {},
    actionsFor: () => ({}),
    loginActions: () => ({}),
    onAddBucket: () => {},
    onListBucket: () => {},
    onReconnect: () => {},
    onRestore: () => {},
    refreshKey: 0,
    tab: 'sandboxes',
    onTab: () => {},
    onListAll: () => {},
    listingAll: false,
  }

  let metricsWatched = 0
  ctx.metrics = { watch: () => { metricsWatched += 1; return () => {} }, subscribe: () => () => {}, getSnapshot: () => ({}) }
  const rootEl = M.mount(M.HomeOverview, baseProps)
  assert.equal(metricsWatched, 0, 'HomeOverview must not watch /api/metrics on Home')
  const tipHostEl = M.elements(rootEl.tree).find((el) => el.type === M.TabWarnings)
  assert.ok(tipHostEl, 'expected TabWarnings wrapper')
  assert.equal(tipHostEl.props.warnings.machines.length, 2)
  assert.equal(tipHostEl.props.warnings.sandboxes.length, 2)
  assert.equal(tipHostEl.props.totals.machines, '3 台机器')
  assert.equal(tipHostEl.props.totals.sandboxes, '4 个 Sandbox')

  const heroEl = M.elements(rootEl.tree).find((el) => el.type === M.HomeHero)
  assert.ok(heroEl, 'expected HomeHero')
  const heroTree = expand(M.mount(M.HomeHero, heroEl.props).tree)
  const tabEls = M.elements(heroTree).filter((el) => el.type === 'button' && el.props.role === 'tab')
  assert.deepEqual(tabEls.map((el) => el.props.id), ['ov-tab-projects', 'ov-tab-stores', 'ov-tab-buckets', 'ov-tab-machines', 'ov-tab-sandboxes'])

  // Non-empty Sandboxes tab shows New Sandbox in tabActions
  const actionBtns = M.elements(heroTree).filter((el) => el.type === 'Button' && M.text(el) === '新建 Sandbox')
  assert.equal(actionBtns.length, 1)

  // Empty Sandboxes tab omits New Sandbox from tab bar
  globalThis.__homeSandboxes = makeCtx('zh', { fleet: makeFleet({ sandboxes: [] }) })
  const emptyHero = M.elements(M.mount(M.HomeOverview, baseProps).tree).find((el) => el.type === M.HomeHero)
  assert.equal(emptyHero.props.tabActions, null)

  // StoragePage breadcrumb routes sandbox:<machine>/<name> back to sectionCrumb('sandboxes', ...)
  const storageSrc = readFileSync(join(root, 'src/client/storage/StoragePage.tsx'), 'utf8')
  const sbCrumbBranch = storageSrc.match(/if \(id\.startsWith\('sandbox:'\)\) \{[\s\S]*?\n\s{4}\}/)
  assert.ok(sbCrumbBranch)
  assert.match(sbCrumbBranch[0], /sectionCrumb\('sandboxes',\s*t\('jumpSandboxes'\)\)/)
})

test('Home Sandboxes and MachineStrip locale keys match between en and zh with identical placeholders and approved wording', () => {
  const homeSandboxKeys = [
    'allMachines', 'mFree', 'mSandboxesOne', 'mSandboxes',
    'mStopped', 'mLow', 'mNoAnswer', 'mPartial', 'noMachineTitle', 'noMachineBody',
  ]
  const placeholders = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
  for (const k of homeSandboxKeys) {
    assert.equal(typeof M.machineLocales.en[k], 'string', `en missing ${k}`)
    assert.equal(typeof M.machineLocales.zh[k], 'string', `zh missing ${k}`)
    assert.deepEqual(placeholders(M.machineLocales.en[k]), placeholders(M.machineLocales.zh[k]), `placeholder mismatch for ${k}`)
    for (const lang of ['en', 'zh']) {
      assert.doesNotMatch(M.machineLocales[lang][k], /\b(?:worker|daemon|native|unavailable)\b/i, `${lang}.${k} contains forbidden word`)
    }
  }
})
