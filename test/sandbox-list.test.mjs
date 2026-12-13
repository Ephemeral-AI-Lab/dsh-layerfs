// Unit tests for shared SandboxList component (sorting, grouping,
// filtering, search including branches, per-state row actions, empty/loading/error,
// hideMachine, non-native unreadable branches, and SandboxesTab integration).
//   node --test test/sandbox-list.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { miniReact } from './mini-react.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-sandbox-list-'))

const contextStub = {
  name: 'context-stub',
  setup(b) {
    const at = (file) => new RegExp(`(^|/)${file.replace('.', '\\.')}$`)
    b.onResolve({ filter: at('context.tsx') }, () => ({ path: 'context', namespace: 'ctx-stub' }))
    b.onLoad({ filter: /.*/, namespace: 'ctx-stub' }, () => ({
      loader: 'js',
      contents: [
        'export const useMachinesContext = () => { const c = globalThis.__sandboxList?.ctx; if (!c) throw new Error("no faked machines context"); return c }',
        'export const useMachinesMaybe = () => globalThis.__sandboxList?.ctx ?? null',
        'export const MachinesProvider = ({ children }) => children',
        'export const tabOfView = (view) => (view.kind === "board" ? "machines" : `${view.kind}:${view.name}`)',
      ].join('\n'),
    }))
  },
}

await build({
  absWorkingDir: root,
  stdin: {
    contents: [
      "export { mount, elements, text } from 'react'",
      "export { SandboxList, resolveRow, arrangeRows, resolveRowBranches } from './src/client/machines/SandboxList.tsx'",
      "export { DeleteSandboxDialog } from './src/client/machines/DeleteSandbox.tsx'",
      "export { SandboxesTab } from './src/client/machines/SandboxCards.tsx'",
      "export { MenuSelect, MoreMenu, ConfirmDialog } from './src/client/ui/index.tsx'",
      "export { MachineEmpty, MachineSkeleton, MachineError } from './src/client/machines/states.tsx'",
      "export { SandboxState } from './src/client/machines/SandboxState.tsx'",
      "export { locales } from './src/client/machines/locale.ts'",
      "export { HostError } from './src/client/api.ts'",
    ].join('\n'),
    resolveDir: root,
    loader: 'tsx',
  },
  outfile: join(out, 'sandbox-list.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  logLevel: 'error',
  jsx: 'automatic',
  loader: { '.module.css': 'local-css', '.css': 'css' },
  plugins: [miniReact, contextStub],
})

const M = await import(pathToFileURL(join(out, 'sandbox-list.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))

const fill = (text, vars = {}) => String(text).replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? `{${k}}`))
const makeT = (lang) => (key, vars) => fill(M.locales[lang][key] ?? key, vars)
const enT = makeT('en')
const zhT = makeT('zh')

function makeRow(name, opts = {}) {
  const machineName = opts.machine ?? 'native'
  const machineState = opts.machineState ?? 'ready'
  return {
    sandbox: {
      name,
      machine: machineName,
      project: opts.project ?? 'store/app',
      state: opts.state ?? 'ready',
      reason: opts.reason,
      op: opts.op ?? null,
      live: opts.live,
      liveReason: opts.liveReason,
      workspaces: opts.workspaces ?? 1,
      branches: opts.branches !== undefined ? opts.branches : ['main'],
    },
    machine: { name: machineName, platform: opts.platform ?? machineName, state: machineState },
    machineTitle: opts.machineTitle ?? (machineName === 'native' ? 'LayerFS Home' : machineName),
    spaceView: opts.bytes !== undefined
      ? { machine: machineName, observedAt: 1000, sandboxes: [{ name, bytes: opts.bytes, overlays: opts.overlays ?? 0 }] }
      : undefined,
    activity: opts.activity,
    lastActiveAt: opts.lastActiveAt,
    createdAt: opts.createdAt,
    endedAt: opts.endedAt,
  }
}

function resolveAll(rows) {
  return rows.map((r) => M.resolveRow(r, {}, {}))
}

function expand(node) {
  if (!node || typeof node !== 'object') return node
  if (Array.isArray(node)) return node.map(expand)
  if (typeof node.type === 'function' && (
    node.type.name === 'Stub'
    || node.type.name === 'RowActions'
    || node.type.name === 'ListSkeleton'
    || node.type === M.SandboxState
    || node.type === M.MachineEmpty
    || node.type === M.MachineSkeleton
    || node.type === M.MachineError
  )) {
    return expand(node.type(node.props))
  }
  const children = node.props?.children
  if (children === undefined) return node
  return { ...node, props: { ...node.props, children: expand(children) } }
}

test('most recent activity orders every state, with undated records last', () => {
  const rows = resolveAll([
    makeRow('old-error', { state: 'broken', lastActiveAt: 3 }),
    makeRow('new', { createdAt: 5 }),
    makeRow('active', { activity: { name: 'active', state: 'ready', workspaces: [{ name: 'w', changes: { files: 0 }, running: [{ program: 'npm', started: 10 }] }] } }),
    makeRow('z-last'), makeRow('a-unknown'),
  ])
  assert.deepEqual(M.arrangeRows(rows, '').map(r => r.row.sandbox.name), ['active', 'new', 'old-error', 'a-unknown', 'z-last'])
})

test('filtering and search: matches name, project, machine, and branch names (including activity-derived branches)', () => {
  const rows = resolveAll([
    makeRow('web-1', { project: 'store/frontend', machine: 'native', machineTitle: 'LayerFS Home', branches: ['feat/login'] }),
    makeRow('db-1', {
      project: 'store/api',
      machine: 'docker',
      machineTitle: 'docker',
      branches: null,
      activity: { name: 'db-1', state: 'ready', workspaces: [{ name: 'w1', branch: 'migrate-v3', running: [], changes: { files: 0 } }] },
    }),
    makeRow('old-1', { project: 'store/legacy', machine: 'lima-build', machineState: 'stopped', branches: null }),
  ])

  // Branch match on native
  assert.deepEqual(
    M.arrangeRows(rows, 'FEAT/LOGIN').map((r) => r.row.sandbox.name),
    ['web-1'],
  )
  // Branch match on docker via activity
  assert.deepEqual(
    M.arrangeRows(rows, 'migrate-v3').map((r) => r.row.sandbox.name),
    ['db-1'],
  )
  // Machine title match
  assert.deepEqual(
    M.arrangeRows(rows, 'layerfs home').map((r) => r.row.sandbox.name),
    ['web-1'],
  )

})

test('SandboxList component: no status or sort selectors, Clear filters resets all filters, and hideMachine omits Machine column', () => {
  let clearedExternal = 0
  const runningOnly = [makeRow('box-1', { branches: ['exp'] })]
  globalThis.__sandboxList = { ctx: null }
  const rootEl = M.mount(M.SandboxList, {
    rows: runningOnly,
    hideMachine: true,
    hasExternalFilter: true,
    onClearExternalFilter: () => { clearedExternal += 1 },
    onOpen: () => {},
    onDelete: () => {},
    t: zhT,
    disableReads: true,
  })

  // every Sandbox runs and none needs you: nothing to pick, so no All / Running switch
  const initialTree = expand(rootEl.tree)
  assert.equal(M.elements(initialTree).find((el) => el.type === 'SegmentedControl'), undefined, 'no switch when All and Running agree')
  // a stopped one makes them differ: the switch returns, still without "Needs attention" while none needs it
  const mixedEl = M.mount(M.SandboxList, { rows: [...runningOnly, makeRow('box-2', { live: false, state: 'stopped' })], onOpen: () => {}, onDelete: () => {}, t: zhT, disableReads: true })
  assert.ok(!M.elements(expand(mixedEl.tree)).some(el => ['SegmentedControl', 'MenuSelect'].includes(el.type)))

  // Machine column hidden when hideMachine=true
  const ths = M.elements(initialTree).filter((el) => el.type === 'th')
  assert.equal(ths.some((th) => M.text(th) === zhT('colMachine')), false)

  // Search for non-existent query shows "No matching Sandboxes" + "Clear filters"
  const input = M.elements(initialTree).find((el) => el.type === 'Input')
  assert.ok(input)
  input.props.onChange({ target: { value: 'nonexistent-branch' } })
  rootEl.render()
  const tree = expand(rootEl.tree)
  assert.match(M.text(tree), new RegExp(zhT('sbListNoMatch')))
  const clearBtn = M.elements(tree).find((el) => el.type === 'Button' && M.text(el) === zhT('clearFilters'))
  assert.ok(clearBtn, 'expected Clear filters button')
  clearBtn.props.onClick()
  rootEl.render()
  assert.equal(clearedExternal, 1)
  assert.ok(M.elements(rootEl.tree).find((el) => el.type === 'tr' && el.props['data-sandbox-row'] === 'box-1'))
})

test('row actions vary by state and non-native stopped rows show branchesUnreadable instead of empty', () => {
  const opened = []
  const openedMachines = []
  const deleted = []
  const rows = [
    makeRow('run-box', { state: 'ready', live: true, branches: ['main'], activity: { name: 'run-box', state: 'ready', workspaces: [{ name: 'w1', branch: 'main', running: [{ program: 'pytest', started: 940_000 }], changes: { files: 1 } }] } }),
    makeRow('stop-box', { state: 'broken', reason: 'lost', machine: 'docker', branches: null, endedAt: 700_000 }),
    makeRow('down-box', { state: 'ready', machine: 'lima-1', machineState: 'stopped', branches: null }),
    makeRow('mk-box', { state: 'busy', op: { id: 'o1', name: 'sandbox.create', phase: 'unpack', started: 1, uncertain: false }, branches: null }),
    makeRow('del-box', { state: 'busy', op: { id: 'o2', name: 'sandbox.remove', phase: 'remove', started: 1, uncertain: false }, branches: null }),
  ]

  globalThis.__sandboxList = { ctx: null }
  const rootEl = M.mount(M.SandboxList, {
    rows,
    hideMachine: false,
    onOpen: (name, tab) => opened.push([name, tab]),
    onOpenMachine: (m) => openedMachines.push(m),
    onDelete: (name) => deleted.push(name),
    t: enT,
    now: 1_000_000,
    disableReads: true,
  })
  const tree = expand(rootEl.tree)
  const rowEl = (name) => M.elements(tree).find((el) => el.type === 'tr' && el.props['data-sandbox-row'] === name)
  const buttonsOf = (tr) => M.elements(tr).filter((el) => el.type === 'Button').map((b) => [M.text(b), b.props.onClick])

  // Running: Terminal + Files + MoreMenu
  const runBtns = buttonsOf(rowEl('run-box')).filter(([label]) => label === 'Terminal' || label === 'Files')
  assert.deepEqual(runBtns.map(([l]) => l), ['Terminal', 'Files'])
  runBtns[0][1]()
  runBtns[1][1]()
  assert.deepEqual(opened, [['run-box', 'workspace'], ['run-box', 'files']])
  // Singular "1 file" and doingBusy with program + elapsed
  assert.match(M.text(rowEl('run-box')), /1 file/)
  assert.match(M.text(rowEl('run-box')), /Running pytest · 1 min/)

  // Stopped: View details + MoreMenu (no unconfirmed delete button)
  const stopTr = rowEl('stop-box')
  const stopBtns = buttonsOf(stopTr).filter(([label]) => label === 'View details')
  assert.equal(stopBtns.length, 1)
  assert.doesNotMatch(M.text(stopTr), /\bClose\b/)
  assert.match(M.text(stopTr), /Branches unreadable/)
  assert.match(M.text(stopTr), /Stopped unexpectedly 5 min ago/)
  stopBtns[0][1]()
  assert.deepEqual(opened.at(-1), ['stop-box', 'overview'])

  // Triggering Delete from MoreMenu calls onDelete (never deletes directly)
  const stopMore = M.elements(stopTr).find((el) => el.type === M.MoreMenu)
  assert.ok(stopMore, 'stopped row should have MoreMenu')
  const stopMenuItems = M.elements(expand(stopMore.props.children(() => {}))).filter((el) => el.type === 'MenuItemButton')
  const delItem = stopMenuItems.find((item) => M.text(item) === 'Delete')
  assert.ok(delItem, 'MoreMenu should contain Delete')
  delItem.props.onSelect()
  assert.deepEqual(deleted, ['stop-box'])

  // machineDown: Machine details + MoreMenu, and branchesUnreadable
  const downTr = rowEl('down-box')
  const downBtn = buttonsOf(downTr).find(([label]) => label === 'Machine details')
  assert.ok(downBtn)
  assert.match(M.text(downTr), /Branches unreadable/)
  downBtn[1]()
  assert.deepEqual(openedMachines, ['lima-1'])

  // Creating & Deleting: no action buttons or MoreMenu
  for (const name of ['mk-box', 'del-box']) {
    const tr = rowEl(name)
    assert.equal(M.elements(tr).filter((el) => el.type === M.MoreMenu).length, 0)
    assert.equal(buttonsOf(tr).length, 0)
  }
})

test('SandboxList loading skeleton, error state, and empty state reuse shared state components', () => {
  globalThis.__sandboxList = { ctx: null }
  const loadRoot = M.mount(M.SandboxList, { rows: [], loading: true, onOpen: () => {}, onDelete: () => {}, t: enT, disableReads: true })
  const loadTree = expand(loadRoot.tree)
  const status = M.elements(loadTree).find((el) => el.props.role === 'status')
  assert.ok(status)
  assert.equal(status.props['aria-label'], enT('sbListLoading'))

  let retried = 0
  const errRoot = M.mount(M.SandboxList, {
    rows: [],
    error: new M.HostError('Busy', 'home lock held', 409),
    onRetry: () => { retried += 1 },
    onOpen: () => {},
    onDelete: () => {},
    t: enT,
    disableReads: true,
  })
  const errTree = expand(errRoot.tree)
  const alert = M.elements(errTree).find((el) => el.props.role === 'alert')
  assert.ok(alert)
  assert.match(M.text(alert), /Couldn’t read the Sandboxes/)
  const retryBtn = M.elements(alert).find((el) => el.type === 'Button')
  retryBtn.props.onClick()
  assert.equal(retried, 1)

  const emptyRoot = M.mount(M.SandboxList, { rows: [], onOpen: () => {}, onDelete: () => {}, t: zhT, disableReads: true })
  const emptyTree = expand(emptyRoot.tree)
  assert.match(M.text(emptyTree), /还没有 Sandbox/)
})

test('SandboxesTab (SandboxCards.tsx) confirms every delete via ConfirmDialog and has no unconfirmed delete', async () => {
  let closeCalls = []
  globalThis.__sandboxList = {
    ctx: {
      t: zhT,
      tw: (w) => zhT(w.key, w.values),
      go: () => {},
      refusal: { category: () => '', inTheWay: '', kind: (k) => k, phase: (p) => p, operation: (o) => o },
      closeSandbox: async (name, force) => { closeCalls.push([name, force]); return [] },
      readSandbox: async () => ({}),
      useCreations: (sel) => sel({}),
      useMachines: (sel) => sel({ data: { available: true, features: { machineSpace: false } } }),
      sandboxSpace: async () => ({ machine: 'native', observedAt: 1, sandboxes: [] }),
      sandboxActivity: async () => [],
      cancelInspect: () => {},
      api: { onEvent: () => () => {} },
    },
  }
  const machine = { name: 'native', platform: 'native', state: 'ready', sandboxes: ['abc-2'], stores: [], cpus: null, memory: null, disk: null }
  const view = {
    available: true,
    machines: [machine],
    platforms: [],
    stores: [],
    postgresql: [],
    sandboxes: [{ name: 'abc-2', machine: 'native', project: 'store/app', state: 'broken', reason: 'lost', workspaces: 1, branches: ['draft'] }],
    live: {},
  }
  const tabEl = M.mount(M.SandboxesTab, { m: machine, view, canCreate: true, onCreate: () => {} })
  const listEl = M.elements(tabEl.tree).find((el) => el.type === M.SandboxList)
  assert.ok(listEl, 'SandboxesTab must render SandboxList')
  assert.equal(listEl.props.hideMachine, true)

  // Calling onDelete opens DeleteSandboxDialog instead of deleting directly
  listEl.props.onDelete('abc-2')
  tabEl.render()
  assert.equal(closeCalls.length, 0, 'delete must not execute before confirmation')
  const dlg = M.elements(tabEl.tree).find((el) => el.type === M.DeleteSandboxDialog)
  assert.ok(dlg, 'DeleteSandboxDialog must open on delete')
  assert.equal(dlg.props.name, 'abc-2')
  assert.equal(dlg.props.sandbox?.name, 'abc-2')
  assert.equal(closeCalls.length, 0)
})

test('SandboxList locale keys match between en and zh with identical placeholders and no forbidden words', () => {
  const listKeys = [
    'sbListSearch', 'sbListFilterLabel', 'sbListFilterAll', 'sbListFilterRunning', 'sbListFilterAttention',
    'sbListSortLabel', 'sbListSortRecent', 'sbListSortName',
    'sbListGroupAttention', 'sbListGroupRest',
    'sbListColSandbox', 'sbListColDoing', 'sbListColChanges', 'sbListColProjects',
    'sbProjectsNone', 'sbProjectsMore', 'sbHostMode', 'sbHostModeTitle', 'sbNotIsolated', 'sbNotIsolatedTitle', 'sbHostModeOnMac', 'sbHostModeOnPc', 'sbHostModeOnComputer', 'sbProjectsUnlisted', 'sbProjectsUnlistedTitle', 'sbProjectsUnlistedNoStores',
    'doingBusy', 'doingBusyNoTime', 'doingIdle', 'doingStopped', 'doingMachineDown', 'doingCreating',
    'changesOne', 'changesN', 'changesNone', 'changesLeftOne', 'changesLeft', 'changesSize', 'changesLeftSize',
    'onBranch', 'branchesUnreadable',
    'actTerminal', 'actFiles', 'actDetails', 'actOpenMachine', 'actCopyName', 'actDelete',
    'sbListMore', 'sbListEmptyTitle', 'sbListEmptyBody', 'sbListNoMatch',
    'sbListLoading', 'sbListLoadError', 'sbListLoadErrorBody',
  ]
  const placeholders = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
  for (const k of listKeys) {
    assert.equal(typeof M.locales.en[k], 'string', `en missing ${k}`)
    assert.equal(typeof M.locales.zh[k], 'string', `zh missing ${k}`)
    assert.deepEqual(placeholders(M.locales.en[k]), placeholders(M.locales.zh[k]), `placeholder mismatch for ${k}`)
    for (const lang of ['en', 'zh']) {
      assert.doesNotMatch(M.locales[lang][k], /\b(?:worker|daemon|native|unavailable)\b/i, `${lang}.${k} contains forbidden word`)
    }
  }
})

test('Projects column: the mounted projects (most Workspaces first, +n, all on hover), None mounted, Not listed with its Stores', () => {
  const rows = [
    { ...makeRow('box', { workspaces: 3 }), sandbox: { ...makeRow('box').sandbox, workspaces: 3, mounts: [
      { ws: 'box:a', name: 'a', branch: 'a', project: 'wsdemo/shop' },
      { ws: 'box:b', name: 'b', branch: 'b', project: 'wsdemo/shop' },
      { ws: 'box:c', name: 'c', branch: 'c', project: 'lab/layerfs' },
    ] } },
    { ...makeRow('empty'), sandbox: { ...makeRow('empty').sandbox, project: null, workspaces: 0, mounts: [], branches: [] } },
    { ...makeRow('work'), sandbox: { ...makeRow('work').sandbox, project: null, stores: ['lab', 'build'], workspaces: null, mounts: null, branches: null } },
  ]
  const tree = M.mount(M.SandboxList, { rows, onOpen: () => {}, onDelete: () => {}, t: enT, disableReads: true })
  const ths = M.elements(tree.tree).filter((el) => el.type === 'th' && el.props.scope === 'col').map((el) => M.text(el))
  assert.deepEqual(ths.slice(0, 4), [enT('sbListColSandbox'), enT('colMachine'), enT('sbListColProjects'), enT('sbListColDoing')])
  const cell = (name) => M.elements(tree.tree).find((el) => el.type === 'tr' && el.props['data-sandbox-row'] === name)
  const projectsOf = (name) => M.elements(cell(name)).find((el) => el.type === 'td' && el.props['data-col'] === 'projects')
  assert.equal(M.text(projectsOf('box')), 'wsdemo/shop+1')
  assert.equal(projectsOf('box').props.title, 'wsdemo/shop · 2 Workspaces\nlab/layerfs · 1 Workspace')
  assert.equal(M.text(projectsOf('empty')), enT('sbProjectsNone'))
  assert.equal(M.text(projectsOf('work')), enT('sbProjectsUnlisted'))
  assert.match(projectsOf('work').props.title, /build, lab/)
  // its projects are searchable
  assert.deepEqual(M.arrangeRows(resolveAll(rows), 'lab/layerfs').map((r) => r.row.sandbox.name), ['box'])
})

test('host mode: the built-in host row has the Host mode tag, a computer icon and says where its Workspaces are; a Sandbox has none', () => {
  const rows = [
    { ...makeRow('host', { machine: 'macos-host', platform: 'host', branches: [] }), machineOs: 'mac' },
    makeRow('box', { machine: 'macos-host', platform: 'host' }),
  ]
  const tree = M.mount(M.SandboxList, { rows, onOpen: () => {}, onDelete: () => {}, t: enT, disableReads: true })
  const tr = (name) => M.elements(tree.tree).find((el) => el.type === 'tr' && el.props['data-sandbox-row'] === name)
  const tagged = (name) => M.elements(tr(name)).filter((el) => el.type?.name === 'HostModeTag').length
  const glyph = (name) => M.elements(tr(name)).find((el) => el.type?.name === 'SandboxKindGlyph')?.props.host
  assert.deepEqual([tagged('host'), glyph('host'), tagged('box'), glyph('box')], [1, true, 0, false])
  assert.match(M.text(tr('host')), new RegExp(enT('sbHostModeOnMac')))
  assert.doesNotMatch(M.text(tr('box')), new RegExp(enT('sbHostModeOnMac')))
  assert.equal(M.elements(tr('host')).filter((el) => el.props?.['data-host-where'] !== undefined).length, 1)
})

test('not isolated: a process Sandbox (its machine\'s backend) and the host mode environment say so; a Linux one does not', () => {
  const mac = { name: 'macos-host', platform: 'host', backend: 'process', state: 'ready' }
  const rows = [
    { ...makeRow('host', { machine: 'macos-host', branches: [] }), machine: mac, machineOs: 'mac' },
    { ...makeRow('box', { machine: 'macos-host' }), machine: mac },
    { ...makeRow('work', { machine: 'docker' }), machine: { name: 'docker', platform: 'docker', backend: 'namespaces', state: 'ready' } },
    // on a Linux host machine only its host mode environment is a process Sandbox
    { ...makeRow('host', { machine: 'linux-host' }), sandbox: { ...makeRow('host').sandbox, name: 'host' }, machine: { name: 'linux-host', platform: 'host', backend: 'namespaces', state: 'ready' } },
  ]
  const marked = (row) => {
    const tree = M.mount(M.SandboxList, { rows: [row], onOpen: () => {}, onDelete: () => {}, t: enT, disableReads: true })
    const marks = M.elements(tree.tree).filter((el) => el.props?.['data-not-isolated'] !== undefined)
    if (marks.length) assert.equal(marks[0].props.title, enT('sbNotIsolatedTitle'))
    return marks.length
  }
  assert.deepEqual(rows.map(marked), [1, 1, 0, 1])
})

test('externalFilter suppresses group headings and stale space marks the Uncommitted cell (no Space column)', () => {
  const staleView = {
    machine: 'docker',
    observedAt: 1000,
    stale: { at: 1000, code: 'Busy', message: 'lock held' },
    sandboxes: [{ name: 'alpha', bytes: 64 * 1024, overlays: 4 * 1024 }],
  }
  const rAlpha = M.resolveRow({
    ...makeRow('alpha', { machine: 'docker', platform: 'docker' }),
    spaceView: staleView,
  }, {}, {})
  const rStopped = M.resolveRow(makeRow('stopped-1', { state: 'broken', reason: 'lost', live: false }), {}, {})
  const tree = M.mount(M.SandboxList, {
    rows: [rAlpha.row, rStopped.row],
    hasExternalFilter: true,
    onOpen: () => {},
    onDelete: () => {},
    t: enT,
    disableReads: true,
  })
  const groupHeaders = M.elements(tree.tree).filter((el) => el.type === 'th' && el.props.scope === 'rowgroup')
  assert.equal(groupHeaders.length, 0)
  const tds = M.elements(tree.tree).filter((el) => el.type === 'td')
  const staleMarks = tds.filter((td) => /as of .*Busy/.test(M.text(td)))
  assert.equal(staleMarks.length, 1)
  assert.equal(tds.filter((td) => td.props['data-col'] === 'space').length, 0)
  assert.ok(staleMarks.every((td) => /last read was refused \(Busy\): lock held/.test(String(td.props.title ?? ''))))
})

test('a row and its name open the Sandbox page (no side panel); every column stays', () => {
  const rows = [
    makeRow('alpha', { machine: 'native', bytes: 30 * 1024 * 1024, activity: { name: 'alpha', state: 'ready', workspaces: [] } }),
    makeRow('beta', { machine: 'docker', bytes: 12 * 1024 * 1024, activity: { name: 'beta', state: 'ready', workspaces: [] } }),
  ]
  const opened = []
  globalThis.__sandboxList = { ctx: null }
  const rootEl = M.mount(M.SandboxList, {
    rows,
    hideMachine: false,
    onOpen: (name, tab) => opened.push([name, tab]),
    onOpenMachine: () => {},
    onDelete: () => {},
    t: enT,
    now: 1_000_000,
    disableReads: true,
  })
  const cols = () => M.elements(rootEl.tree).filter((el) => el.type === 'th' && el.props.scope === 'col').map((el) => M.text(el))
  const before = cols()
  assert.ok(before.includes(enT('sbListColDoing')) && before.includes(enT('sbListColChanges')))
  const row = (name) => M.elements(rootEl.tree).find((el) => el.type === 'tr' && el.props['data-sandbox-row'] === name)
  row('alpha').props.onClick()
  const nameBtn = M.elements(row('beta')).find((el) => el.type === 'button' && el.props.className)
  let stopped = false
  nameBtn.props.onClick({ stopPropagation() { stopped = true } })
  assert.ok(stopped, 'the name opens once, not again through its row')
  rootEl.render()
  assert.deepEqual(opened, [['alpha', 'overview'], ['beta', 'overview']])
  assert.deepEqual(cols(), before, 'nothing opens beside the list, so no column folds away')
  assert.equal(row('alpha').props['aria-selected'], undefined)
  assert.ok(!existsSync(join(root, 'src/client/machines/SandboxPeek.tsx')))
  assert.ok(!existsSync(join(root, 'src/client/ui/Peek.tsx')))
})
