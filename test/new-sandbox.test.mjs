// Unit tests for NewSandboxDialog prefill (Continue in a new Sandbox &
// machine-scoped New Sandbox), clearing branch on project change, non-colliding
// name suggestions, host --mount forwarding, and top-of-list creating row order.
//   node --test test/new-sandbox.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { miniReact } from './mini-react.mjs'
import { loadRoutes, testHost } from './routes-helper.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-new-sandbox-'))

const contextStub = {
  name: 'context-stub',
  setup(b) {
    const at = (file) => new RegExp(`(^|/)${file.replace('.', '\\.')}$`)
    b.onResolve({ filter: at('context.tsx') }, () => ({ path: 'context', namespace: 'ctx-stub' }))
    b.onLoad({ filter: /.*/, namespace: 'ctx-stub' }, () => ({
      loader: 'js',
      contents: [
        'export const useMachinesContext = () => { const c = globalThis.__newSandbox?.ctx; if (!c) throw new Error("no faked machines context"); return c }',
        'export const useMachinesMaybe = () => globalThis.__newSandbox?.ctx ?? null',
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
      "export { NewSandboxDialog, suggestSandboxName } from './src/client/machines/Sandboxes.tsx'",
      "export { SandboxHeader } from './src/client/machines/SandboxHeader.tsx'",
      "export { SandboxStopped } from './src/client/machines/SandboxStopped.tsx'",
      "export { SandboxList, resolveRow, arrangeRows } from './src/client/machines/SandboxList.tsx'",
      "export { MenuSelect, Notice, Field, PageHead } from './src/client/ui/index.tsx'",
      "export { locales } from './src/client/machines/locale.ts'",
    ].join('\n'),
    resolveDir: root,
    loader: 'tsx',
  },
  outfile: join(out, 'new-sandbox.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  logLevel: 'error',
  jsx: 'automatic',
  loader: { '.module.css': 'local-css', '.css': 'css' },
  plugins: [miniReact, contextStub],
})

const M = await import(pathToFileURL(join(out, 'new-sandbox.mjs')).href)
const R = await loadRoutes()
test.after(() => rmSync(out, { recursive: true, force: true }))

const fill = (s, vars = {}) => String(s).replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? `{${k}}`))
const makeT = (lang) => (key, vars) => fill(M.locales[lang][key] ?? key, vars)

function makeCtx(lang = 'en', opts = {}) {
  const t = makeT(lang)
  const machines = opts.machines ?? [
    { name: 'native', platform: 'native', backend: 'native', state: 'ready', cpus: 4, memory: 8e9, disk: 100e9, stores: ['notes'], sandboxes: ['abc-2'], supports: ['sqlite'] },
    { name: 'docker', platform: 'docker', backend: 'docker', state: 'ready', cpus: 4, memory: 8e9, disk: 80e9, stores: ['crm'], sandboxes: [], supports: ['sqlite', 'postgresql_sandbox'] },
  ]
  const live = opts.live ?? {
    native: { name: 'native', freeDisk: 49 * 2 ** 30, toolVersion: '2.0.0', worker: null },
    docker: { name: 'docker', freeDisk: 12 * 2 ** 30, toolVersion: '2.0.0', worker: null },
  }
  const fleetState = {
    status: 'ready',
    data: {
      available: true,
      computer: { os: 'linux' },
      features: { imageStage: 0, createProgress: false },
      machines,
      live,
      sandboxes: [],
      stores: [],
      postgresql: [],
      platforms: [],
      status: {},
    },
    error: null,
    observedAt: 1000,
  }
  const calls = []
  const created = []
  const branchMap = opts.branches ?? {
    'notes/handbook': ['draft', 'exp'],
    'crm/core': ['feat-login'],
  }
  const projectList = opts.projects ?? [
    { name: 'handbook', key: 'notes/handbook', kind: 'sqlite', machine: 'native' },
    { name: 'core', key: 'crm/core', kind: 'sqlite', machine: 'docker' },
  ]
  const snapshot = { loaded: false, now: 0, tick: 15_000, machines: {}, sandboxes: {} }
  return {
    calls,
    created,
    ctx: {
      t,
      tw: (w) => t(w.key, w.values),
      api: {
        connected: () => true,
        onEvent: () => () => {},
        call: async (method, path, body) => {
          calls.push([method, path, body])
          const m = /^\/api\/projects\/([^/]+)\/branches/.exec(path)
          if (m) {
            const key = decodeURIComponent(m[1])
            const items = ['main', ...(branchMap[key] ?? [])].map((name) => ({ name }))
            return { items, next: null }
          }
          return {}
        },
        op: async () => ({}),
        openPanel: () => {},
      },
      doctorT: (k) => k,
      refusal: {
        category: (c) => c,
        inTheWay: 'In the way:',
        kind: (k) => k,
        phase: (p) => p,
        operation: (o) => o,
      },
      kind: (p) => p,
      stateWord: (l) => l.raw ?? l.label ?? '',
      useMachines: (sel) => sel(fleetState),
      useStartups: (sel) => sel({}),
      useRuntime: (sel) => sel({ status: 'ready', data: null, error: null, observedAt: null }),
      useConnected: () => true,
      useCreations: (sel) => sel(opts.creations ?? {}),
      metrics: { getSnapshot: () => snapshot, subscribe: () => () => {}, watch: () => () => {} },
      sandboxImages: async (machine) => ({
        machine,
        platform: machine,
        state: 'ready',
        stage: 0,
        mode: machine === 'native' ? 'host' : 'images',
        architecture: 'amd64',
        free: null,
        default: null,
        observedAt: 1000,
        stale: false,
        ready: [],
        docker: null,
      }),
      projects: async () => projectList,
      createSandbox: async (project, input) => {
        created.push({ project, input })
        return { id: 'c-1', input: { project, ...input }, phase: 'queued', startedAt: 1, updatedAt: 1 }
      },
      readSandbox: async (name) => ({ name, state: 'ready', workspaces: [] }),
      sandboxSpace: async (machine) => ({ machine, sandboxes: [], observedAt: 1000, stale: false }),
      openStorageTab: () => {},
    },
  }
}

function expand(node) {
  if (!node || typeof node !== 'object') return node
  if (Array.isArray(node)) return node.map(expand)
  if (typeof node.type === 'function' && (
    node.type.name === 'Stub'
    || node.type === M.Notice
    || node.type === M.Field
    || node.type === M.PageHead
  )) {
    return expand(node.type(node.props))
  }
  const nextProps = { ...node.props }
  if (nextProps.children !== undefined) nextProps.children = expand(nextProps.children)
  if (nextProps.footer !== undefined) nextProps.footer = expand(nextProps.footer)
  return { ...node, props: nextProps }
}

test('suggestSandboxName avoids taken names for Continue and project suggestions', () => {
  assert.equal(M.suggestSandboxName({ from: 'abc-2', taken: ['abc-2'] }), 'abc-3')
  assert.equal(M.suggestSandboxName({ from: 'abc-2', taken: ['abc-2', 'abc-3'] }), 'abc-4')
  assert.equal(M.suggestSandboxName({ from: 'box', taken: ['box', 'box-2'] }), 'box-3')
  assert.equal(M.suggestSandboxName({ project: 'notes/handbook', projectName: 'handbook', taken: ['handbook-1'] }), 'handbook-2')
  assert.equal(M.suggestSandboxName({ project: 's/My App!', taken: [] }), 'my-app-1')
})

test('Continue in a new Sandbox: no Project or Branch field, the project\'s fixed sqlite machine + free space, a mount notice, and create + mount on submit', async () => {
  const { ctx, created, calls } = makeCtx('zh')
  globalThis.__newSandbox = { ctx }
  let closed = 0
  const native = ctx.useMachines((s) => s.data.machines[0])
  const rootEl = M.mount(M.NewSandboxDialog, {
    machine: native,
    taken: ['abc-1', 'abc-2'],
    project: 'notes/handbook',
    branch: 'draft',
    from: 'abc-2',
    onClose: () => { closed++ },
  })
  await rootEl.settle()
  const tree = expand(rootEl.tree)
  const fullText = M.text(tree)

  // records layout 4: a Sandbox is bound to no project; Continue says what it mounts once it starts
  assert.match(fullText, /启动后会挂载 notes\/handbook 的 draft。/)
  assert.match(fullText, /abc-2 中未提交的改动不会带入新 Sandbox。/)
  const selects = M.elements(tree).filter((el) => el.type === M.MenuSelect)
  assert.equal(selects.some((s) => s.props.label === '项目' || s.props.label === '分支'), false, 'no Project or Branch field')
  assert.match(fullText, /剩余 52.6 GB/)

  const nameInput = M.elements(tree).find((el) => el.type === 'Input' && el.props.maxLength === 63)
  assert.equal(nameInput.props.value, 'abc-3')

  const createBtn = M.elements(tree).find((el) => el.type === 'Button' && M.text(el) === '新建')
  assert.ok(createBtn && !createBtn.props.disabled, 'Create button must be enabled with prefilled fields')
  await createBtn.props.onClick()
  await rootEl.settle()

  assert.equal(closed, 1)
  assert.deepEqual(created, [{
    project: 'notes/handbook',
    input: { name: 'abc-3', machine: 'native', mount: 'draft' },
  }])
  assert.equal(calls.some(([m, p]) => m === 'POST' && p.includes('/workspaces')), false, 'the host mounts after its create; the dialog posts one create')
})

test('New Sandbox names no project: machine, image, name and an optional Workspaces per Store', async () => {
  const { ctx, created } = makeCtx('en')
  globalThis.__newSandbox = { ctx }
  const rootEl = M.mount(M.NewSandboxDialog, { taken: ['sandbox-1'], onClose: () => {} })
  await rootEl.settle()
  let tree = expand(rootEl.tree)
  const selects = M.elements(tree).filter((el) => el.type === M.MenuSelect)
  assert.equal(selects.some((s) => s.props.label === 'Project' || s.props.label === 'Branch'), false, 'no Project or Branch field')
  const machineSelect = selects.find((s) => s.props.label === 'Machine')
  assert.deepEqual(machineSelect.props.options.map((o) => o.value), ['native', 'docker'], 'any machine that runs Sandboxes')
  const nameInput = M.elements(tree).find((el) => el.type === 'Input' && el.props.maxLength === 63)
  assert.equal(nameInput.props.value, 'sandbox-2', 'a free name with no project to name it after')

  // K: 1 to 256; anything else holds Create back
  const k = () => M.elements(expand(rootEl.tree)).find((el) => el.type === 'Input' && el.props['data-new-workspaces'] !== undefined)
  k().props.onChange({ target: { value: '300' } })
  rootEl.render(); await rootEl.settle()
  tree = expand(rootEl.tree)
  assert.match(M.text(tree), /Enter a whole number from 1 to 256\./)
  assert.ok(M.elements(tree).find((el) => el.type === 'Button' && M.text(el) === 'Create').props.disabled)
  k().props.onChange({ target: { value: '4' } })
  machineSelect.props.onChange('docker')
  rootEl.render(); await rootEl.settle()
  tree = expand(rootEl.tree)
  const createBtn = M.elements(tree).find((el) => el.type === 'Button' && M.text(el) === 'Create')
  assert.ok(!createBtn.props.disabled)
  await createBtn.props.onClick()
  await rootEl.settle()
  assert.deepEqual(created, [{ project: null, input: { name: 'sandbox-2', machine: 'docker', workspaces: 4 } }])
})

test('host createSandbox passes mount to sandbox.create and refuses mounting main', async () => {
  const seen = []
  const lfs = {
    project: { get: async (key) => ({ project: key, store: 's1', machine: 'native', engine: 'sqlite' }) },
    store: { get: async (name) => ({ store: name, engine: 'sqlite', machine: 'native', state: 'ready' }) },
    sandbox: {
      create: async (project, name, options) => {
        seen.push({ project, name, options })
        return { ok: true }
      },
    },
  }
  const rootDir = mkdtempSync(join(tmpdir(), 'dsh-new-sandbox-host-'))
  const t = testHost({
    lfs,
    root: rootDir,
    home: join(rootDir, 'home'),
    discovery: async () => ({ identity: { version: '2.0.0-test', features: [] }, calls: [{ family: 'sandbox', call: 'create', args: [], options: [{ name: 'mount', kind: 'name' }] }] }),
  })
  const groups = R.createGroups(t.host, async () => ({}))
  try {
    const ok = await R.handle(groups, { method: 'POST', path: '/api/projects/s1%2Fp/sandboxes', body: { name: 'b1', mount: 'draft', background: true } })
    assert.equal(ok.status, 202)
    assert.equal(ok.body.creation.input.mount, 'draft')
    await new Promise((r) => setTimeout(r, 20))
    assert.equal(seen.length, 1)
    assert.equal(seen[0].options.mount, 'draft')

    const bad = await R.handle(groups, { method: 'POST', path: '/api/projects/s1%2Fp/sandboxes', body: { name: 'b2', mount: 'main', background: true } })
    assert.equal(bad.status, 400)
    assert.equal(bad.body.code, 'InvalidInput')
  } finally {
    rmSync(rootDir, { recursive: true, force: true })
  }
})

test('SandboxList puts a creating row (the newest activity) at the very top, with no group headers', () => {
  const mk = (name, extra = {}) => M.resolveRow({
    sandbox: { name, machine: 'native', project: 'notes/handbook', state: 'ready', workspaces: 1, branches: ['draft'], ...extra.sandbox },
    machine: { name: 'native', platform: 'native', state: 'ready' },
    machineTitle: 'LayerFS Home',
    createdAt: extra.createdAt ?? 100,
    synthetic: extra.synthetic,
  }, {}, {})
  const creatingRow = mk('abc-3', {
    sandbox: { state: 'busy', op: { id: 'c-1', name: 'sandbox.create', phase: 'queued', started: 500, uncertain: false }, branches: ['draft'] },
    createdAt: 500,
    synthetic: true,
  })
  const stoppedRow = mk('abc-2', { sandbox: { state: 'broken', reason: 'lost' }, createdAt: 200 })
  const runningRow = mk('abc-1', { createdAt: 100 })

  // c239ccf: arrangeRows(rows, query) answers one list by latest activity (no filter, sort or groups)
  const shown = M.arrangeRows([runningRow, stoppedRow, creatingRow], '')
  assert.deepEqual(shown.map((r) => r.row.sandbox.name), ['abc-3', 'abc-2', 'abc-1'])
  assert.deepEqual(M.arrangeRows([runningRow, stoppedRow, creatingRow], '  ABC-2 ').map((r) => r.row.sandbox.name), ['abc-2'])

  // The table renders no group header row
  const rootEl = M.mount(M.SandboxList, {
    rows: [
      { sandbox: { name: 'abc-1', machine: 'native', project: 'notes/handbook', state: 'ready', workspaces: 1, branches: ['draft'] }, machine: { name: 'native', platform: 'native', state: 'ready' } },
      { sandbox: { name: 'abc-3', machine: 'native', project: 'notes/handbook', state: 'busy', op: { id: 'c-1', name: 'sandbox.create', phase: 'queued', started: 500, uncertain: false }, workspaces: null, branches: ['draft'] }, machine: { name: 'native', platform: 'native', state: 'ready' }, synthetic: true },
    ],
    onOpen: () => {},
    onDelete: () => {},
    t: makeT('zh'),
    disableReads: true,
  })
  const tbodyRows = M.elements(rootEl.tree).filter((el) => el.type === 'tr' && el.props['data-sandbox-row'])
  assert.deepEqual(tbodyRows.map((tr) => tr.props['data-sandbox-row']), ['abc-3', 'abc-1'])
  assert.equal(M.elements(rootEl.tree).some((el) => el.type === 'th' && el.props.scope === 'rowgroup'), false)
  assert.match(M.text(tbodyRows[0]), /正在准备镜像/)
})

test('SandboxHeader Continue button opens NewSandboxDialog with project, side branch, and from prefilled', () => {
  const { ctx } = makeCtx('en')
  globalThis.__newSandbox = { ctx }
  const rootEl = M.mount(M.SandboxHeader, {
    name: 'abc-2',
    machine: 'native',
    machineTitle: 'LayerFS Home',
    parent: { name: 'native', platform: 'native', backend: 'native', state: 'ready', cpus: 4, memory: 8e9, disk: 100e9, stores: [], sandboxes: [] },
    info: {
      name: 'abc-2',
      machine: 'native',
      project: 'notes/handbook',
      state: 'broken',
      workspaces: [
        { ws: 'abc-2:m', name: 'm', branch: 'main' },
        { ws: 'abc-2:d', name: 'd', branch: 'draft' },
      ],
    },
    listed: { name: 'abc-2', machine: 'native', project: 'notes/handbook', state: 'broken', reason: 'lost', branches: ['main', 'draft'] },
    uiState: 'stopped',
    closing: { busy: false, error: null, unknown: null, close: async () => true, forceAllowed: false, uncertain: false },
    onOpenTerminals: () => {},
    onMachine: () => {},
    onDeleted: () => {},
  })
  const btn = M.elements(expand(rootEl.tree)).find((el) => el.type === 'Button' && M.text(el) === 'Continue in a new Sandbox')
  assert.ok(btn)
  btn.props.onClick()
  rootEl.render()
  const dialog = M.elements(expand(rootEl.tree)).find((el) => el.type === M.NewSandboxDialog)
  assert.ok(dialog, 'NewSandboxDialog should open')
  assert.equal(dialog.props.project, 'notes/handbook')
  assert.equal(dialog.props.branch, 'draft')
  assert.equal(dialog.props.from, 'abc-2')
})

test('SandboxStopped Continue button opens NewSandboxDialog with project, side branch, and from prefilled', () => {
  const { ctx } = makeCtx('en')
  globalThis.__newSandbox = { ctx }
  const rootEl = M.mount(M.SandboxStopped, {
    name: 'ccbox',
    machine: 'native',
    machineTitle: 'LayerFS Home',
    sandbox: {
      name: 'ccbox',
      machine: 'native',
      project: 'notes/handbook',
      state: 'broken',
      reason: 'lost',
      workspaces: 1,
      branches: ['draft'],
      image: 'sha256:ec2e689d6e25',
    },
    info: {
      name: 'ccbox',
      machine: 'native',
      platform: 'linux',
      backend: 'native',
      state: 'broken',
      route: 'fuse',
      created: 0,
      workspaces: [],
    },
    branches: ['draft'],
    hasLog: true,
    onViewFiles: () => {},
  })
  const btn = M.elements(expand(rootEl.tree)).find((el) => el.type === 'Button' && M.text(el) === 'Continue in a new Sandbox')
  assert.ok(btn, 'Continue button should render in stopped panel')
  btn.props.onClick()
  rootEl.render()
  const dialog = M.elements(expand(rootEl.tree)).find((el) => el.type === M.NewSandboxDialog)
  assert.ok(dialog, 'NewSandboxDialog should open from SandboxStopped')
  assert.equal(dialog.props.project, 'notes/handbook')
  assert.equal(dialog.props.branch, 'draft')
  assert.equal(dialog.props.from, 'ccbox')
  assert.equal(dialog.props.image, 'sha256:ec2e689d6e25')
})

test('NewSandboxDialog locale keys match EN/ZH placeholders and contain no forbidden words', () => {
  const keys = [
    'newTitle', 'newName', 'newProject', 'newBranch', 'newBranchNone', 'branchesLoading',
    'branchesNone', 'branchesFailed', 'newSbMachine', 'chooseMachine', 'mFree',
    'newContinue', 'newCreate', 'actContinue', 'actNewHere',
    'doingCreating', 'stCreating',
  ]
  const vars = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
  for (const k of keys) {
    assert.ok(M.locales.en[k], `missing en.${k}`)
    assert.ok(M.locales.zh[k], `missing zh.${k}`)
    assert.deepEqual(vars(M.locales.en[k]), vars(M.locales.zh[k]), `placeholder mismatch for ${k}`)
    for (const bad of [/\bworker\b/i, /\bdaemon\b/i, /\bnative\b/i, /\bUnavailable\b/]) {
      assert.doesNotMatch(M.locales.en[k], bad, `forbidden word in en.${k}`)
      assert.doesNotMatch(M.locales.zh[k], bad, `forbidden word in zh.${k}`)
    }
  }
})

test('suggestSandboxName terminates cleanly on long numeric suffixes within 63 chars', () => {
  const name25 = `review-${'9'.repeat(25)}`
  const out25 = M.suggestSandboxName({ from: name25, taken: [name25] })
  assert.notEqual(out25, name25)
  assert.match(out25, /^[a-z0-9](?:[a-z0-9_.-]{0,61}[a-z0-9])?$/)

  const name61 = `a-${'9'.repeat(61)}`
  const out61 = M.suggestSandboxName({ from: name61, taken: [name61] })
  assert.notEqual(out61, name61)
  assert.match(out61, /^[a-z0-9](?:[a-z0-9_.-]{0,61}[a-z0-9])?$/)
})

test('host createSandbox (records layout 4): an environment with no project, then the Branch mounted from the project into it', async () => {
  const seen = []
  const lfs = {
    project: { get: async (key) => ({ project: key, store: 's1', machine: 'native', engine: 'sqlite' }) },
    store: { get: async (name) => ({ store: name, engine: 'sqlite', machine: 'native', state: 'ready' }) },
    // a background create's job hooks (functions, its wait signal) go with the call: only the CLI's own options are compared
    sandbox: { create: async (name, o) => { seen.push(['create', name, Object.fromEntries(Object.entries(o).filter(([, v]) => typeof v !== 'function' && !(v instanceof AbortSignal)))]); return { ok: true } } },
    workspace: { mount: async (...args) => { seen.push(['mount', ...args]); return { workspace: `${args[2].sandbox}:draft`, path: '/w' } } },
  }
  const rootDir = mkdtempSync(join(tmpdir(), 'dsh-new-sandbox-host4-'))
  const calls = [
    { family: 'sandbox', call: 'create', args: [{ name: 'name', kind: 'name' }], options: [{ name: 'machine', kind: 'name' }, { name: 'image', kind: 'image' }, { name: 'workspaces', kind: 'int' }] },
    { family: 'workspace', call: 'mount', args: [{ name: 'project', kind: 'project' }, { name: 'branch', kind: 'name' }], options: [{ name: 'sandbox', kind: 'name' }, { name: 'name', kind: 'name' }] },
  ]
  const t = testHost({ lfs, root: rootDir, home: join(rootDir, 'home'), discovery: async () => ({ identity: { version: '2.0.0-test', features: [] }, calls }) })
  const groups = R.createGroups(t.host, async () => ({}))
  try {
    // Continue: the project's machine (a SQLite Store's), then the mount names the project
    const ok = await R.handle(groups, { method: 'POST', path: '/api/projects/s1%2Fp/sandboxes', body: { name: 'b1', mount: 'draft', background: true } })
    assert.equal(ok.status, 202)
    assert.deepEqual(ok.body.creation.input, { project: 's1/p', name: 'b1', machine: 'native', mount: 'draft' })
    await new Promise((r) => setTimeout(r, 20))
    // the long form: a refusal keeps its `detail` (a worker of another build is told apart, #92)
    assert.deepEqual(seen, [['create', 'b1', { machine: 'native', detail: true }], ['mount', 's1/p', 'draft', { sandbox: 'b1' }]])

    // a plain New Sandbox: no project, K passed on, the host machine left to LayerFS's default
    seen.length = 0
    const plain = await R.handle(groups, { method: 'POST', path: '/api/sandboxes', body: { name: 'b2', workspaces: 4 } })
    assert.equal(plain.status, 200, JSON.stringify(plain.body))
    assert.deepEqual(seen, [['create', 'b2', { workspaces: 4, detail: true }]])
    const badK = await R.handle(groups, { method: 'POST', path: '/api/sandboxes', body: { name: 'b3', workspaces: 0 } })
    assert.equal(badK.status, 400)
    const noProject = await R.handle(groups, { method: 'POST', path: '/api/sandboxes', body: { name: 'b4', mount: 'draft' } })
    assert.equal(noProject.status, 400, 'a mount names its project')

    // New workspace names the project at mount time
    seen.length = 0
    const mounted = await R.handle(groups, { method: 'POST', path: '/api/sandboxes/b2/workspaces', body: { project: 's1/p', branch: 'draft', name: 'w' } })
    assert.equal(mounted.status, 200, JSON.stringify(mounted.body))
    assert.deepEqual(seen, [['mount', 's1/p', 'draft', { sandbox: 'b2', name: 'w' }]])
    const unnamed = await R.handle(groups, { method: 'POST', path: '/api/sandboxes/b2/workspaces', body: { branch: 'draft' } })
    assert.equal(unnamed.status, 400)
    // no `--host` in this CLI: the host environment is refused, nothing runs
    seen.length = 0
    const noHost = await R.handle(groups, { method: 'POST', path: '/api/sandboxes/host/workspaces', body: { project: 's1/p', branch: 'draft' } })
    assert.equal(noHost.status, 501)
    assert.deepEqual(seen, [])
  } finally {
    rmSync(rootDir, { recursive: true, force: true })
  }
})

test('host mount (host mode, LayerFS b09f95fb51): the `host` environment mounts with --host [--path], never --sandbox host; it is never removed', async () => {
  const seen = []
  const lfs = {
    branch: { fork: async (...args) => { seen.push(['fork', ...args]); return {} } },
    workspace: { mount: async (...args) => { seen.push(['mount', ...args]); return { workspace: `host:${args[2].name ?? args[1]}`, path: '/h' } } },
    sandbox: { remove: async (...args) => { seen.push(['remove', ...args]); return {} } },
  }
  const rootDir = mkdtempSync(join(tmpdir(), 'dsh-host-mount-'))
  const calls = [
    { family: 'sandbox', call: 'create', args: [{ name: 'name', kind: 'name' }], options: [{ name: 'machine', kind: 'name' }, { name: 'workspaces', kind: 'int' }] },
    { family: 'workspace', call: 'mount', args: [{ name: 'project', kind: 'project' }, { name: 'branch', kind: 'name' }], options: [{ name: 'sandbox', kind: 'name' }, { name: 'host', kind: 'flag' }, { name: 'path', kind: 'path' }, { name: 'name', kind: 'name' }] },
  ]
  const t = testHost({ lfs, root: rootDir, home: join(rootDir, 'home'), discovery: async () => ({ identity: { version: '2.0.0-test', features: [] }, calls }) })
  const groups = R.createGroups(t.host, async () => ({}))
  try {
    const a = await R.handle(groups, { method: 'POST', path: '/api/sandboxes/host/workspaces', body: { project: 's1/p', branch: 'draft', fork: true } })
    assert.equal(a.status, 200, JSON.stringify(a.body))
    assert.equal(a.body.workspace, 'host:draft')
    const b = await R.handle(groups, { method: 'POST', path: '/api/sandboxes/host/workspaces', body: { project: 's1/q', branch: 'b2', name: 'w', path: '/Users/me/w' } })
    assert.equal(b.status, 200, JSON.stringify(b.body))
    assert.deepEqual(seen, [['fork', 's1/p', 'draft', 'main', {}], ['mount', 's1/p', 'draft', { host: true }], ['mount', 's1/q', 'b2', { host: true, path: '/Users/me/w', name: 'w' }]])
    // fork from any Branch, at its head or at a Commit
    seen.length = 0
    const c = await R.handle(groups, { method: 'POST', path: '/api/sandboxes/host/workspaces', body: { project: 's1/p', branch: 'b3', fork: true, from: 'review', at: 'b71e0d4' } })
    assert.equal(c.status, 200, JSON.stringify(c.body))
    assert.deepEqual(seen[0], ['fork', 's1/p', 'b3', 'review', { at: 'b71e0d4' }])
    seen.length = 0
    assert.equal((await R.handle(groups, { method: 'POST', path: '/api/sandboxes/host/workspaces', body: { project: 's1/p', branch: 'b4', fork: true, at: 'not a commit!' } })).status, 400, 'at is a Commit id')
    assert.equal((await R.handle(groups, { method: 'POST', path: '/api/sandboxes/host/workspaces', body: { project: 's1/p', branch: 'b4', from: 'review' } })).status, 400, 'from needs fork')
    seen.length = 0
    assert.equal((await R.handle(groups, { method: 'POST', path: '/api/sandboxes/host/workspaces', body: { project: 's1/p', branch: 'x', path: 'rel/dir' } })).status, 400, 'an absolute path')
    assert.equal((await R.handle(groups, { method: 'POST', path: '/api/sandboxes/host/workspaces', body: { branch: 'x' } })).status, 400, 'names its project')
    assert.equal((await R.handle(groups, { method: 'POST', path: '/api/sandbox-removes', body: { name: 'host' } })).status, 400, 'the host environment is never removed')
    assert.deepEqual(seen, [])
  } finally {
    rmSync(rootDir, { recursive: true, force: true })
  }
})

test('mount with a fork (records layout 4): a full Store daemon is refused before the fork; a refused mount removes the Branch it forked', async () => {
  const seen = []
  let daemons = [{ store: 's1', workspaces: 16, mounted: 16, started: true, ended: false }, { store: 's2', workspaces: 16, mounted: 4, started: true, ended: false }]
  let mountError = null
  const lfs = {
    branch: { fork: async (...args) => { seen.push(['fork', ...args]); return {} }, remove: async (...args) => { seen.push(['remove', ...args]); return {} } },
    sandbox: { get: async (name, opts) => { seen.push(['get', name, opts.timeout_ms > 0]); return { name, state: 'ready', daemons } } },
    workspace: { mount: async (...args) => { seen.push(['mount', ...args]); if (mountError) throw mountError; return { workspace: `${args[2].sandbox ?? 'host'}:${args[2].name ?? args[1]}` } } },
  }
  const rootDir = mkdtempSync(join(tmpdir(), 'dsh-mount-room-'))
  const calls = [
    { family: 'sandbox', call: 'create', args: [{ name: 'name', kind: 'name' }], options: [{ name: 'machine', kind: 'name' }, { name: 'workspaces', kind: 'int' }] },
    { family: 'workspace', call: 'mount', args: [{ name: 'project', kind: 'project' }, { name: 'branch', kind: 'name' }], options: [{ name: 'sandbox', kind: 'name' }, { name: 'host', kind: 'flag' }, { name: 'path', kind: 'path' }, { name: 'name', kind: 'name' }] },
  ]
  const t = testHost({ lfs, root: rootDir, home: join(rootDir, 'home'), discovery: async () => ({ identity: { version: '2.0.0-test', features: [] }, calls }) })
  const groups = R.createGroups(t.host, async () => ({}))
  const post = (box, body) => R.handle(groups, { method: 'POST', path: `/api/sandboxes/${box}/workspaces`, body })
  try {
    const full = await post('box', { project: 's1/p', branch: 'new1', fork: true, name: 'w' })
    assert.equal(full.status, 507, JSON.stringify(full.body))
    assert.equal(full.body.code, 'Capacity')
    assert.match(full.body.message, /daemon of Store s1 already holds 16 Workspaces/)
    assert.deepEqual(seen, [['get', 'box', true]], 'read fresh, and nothing forked')
    seen.length = 0
    const room = await post('box', { project: 's2/q', branch: 'new2', fork: true, name: 'w' })
    assert.equal(room.status, 200, JSON.stringify(room.body))
    assert.deepEqual(seen.map((s) => s[0]), ['get', 'fork', 'mount'])
    // a Store with no daemon yet: the mount answers (a new daemon starts)
    seen.length = 0
    assert.equal((await post('box', { project: 's3/r', branch: 'new3', fork: true })).status, 200)
    assert.deepEqual(seen.map((s) => s[0]), ['get', 'fork', 'mount'])
    // LayerFS refuses the mount after all (a race): the forked Branch goes again
    seen.length = 0
    daemons = []
    mountError = Object.assign(new Error('Sandbox box\'s daemon of Store s1 already holds 16 Workspaces.'), { code: 'Capacity', transport: 'refusal' })
    const raced = await post('box', { project: 's1/p', branch: 'new4', fork: true })
    assert.notEqual(raced.status, 200)
    assert.deepEqual(seen.map((s) => s[0]), ['get', 'fork', 'mount', 'remove'])
    assert.deepEqual(seen[3], ['remove', 's1/p', 'new4'])
    // not a refusal (the call's outcome is unknown): the Branch stays, it may be mounted
    seen.length = 0
    mountError = Object.assign(new Error('timed out'), { code: 'Timeout', transport: 'transport-unknown' })
    await post('box', { project: 's1/p', branch: 'new5', fork: true })
    assert.deepEqual(seen.map((s) => s[0]), ['get', 'fork', 'mount'])
    // no fork: no room check, nothing removed
    seen.length = 0
    mountError = Object.assign(new Error('no'), { code: 'Capacity', transport: 'refusal' })
    await post('box', { project: 's1/p', branch: 'old' })
    assert.deepEqual(seen.map((s) => s[0]), ['mount'])
    // the host environment checks its daemons too
    seen.length = 0
    mountError = null
    daemons = [{ store: 's1', workspaces: 2, mounted: 2, started: true, ended: false }]
    assert.equal((await post('host', { project: 's1/p', branch: 'h1', fork: true })).status, 507)
    assert.deepEqual(seen, [['get', 'host', true]])
    // an ended host daemon (it stopped idle) starts again with room
    seen.length = 0
    daemons = [{ store: 's1', workspaces: 2, mounted: 2, started: true, ended: true }]
    assert.equal((await post('host', { project: 's1/p', branch: 'h2', fork: true })).status, 200)
  } finally {
    rmSync(rootDir, { recursive: true, force: true })
  }
})

test('New Sandbox starts on the machine the page shows (prefer) and says where the create went', async () => {
  const { ctx, created } = makeCtx('en')
  globalThis.__newSandbox = { ctx }
  const made = []
  const rootEl = M.mount(M.NewSandboxDialog, { taken: [], prefer: 'docker', onCreated: (input) => made.push(input), onClose: () => {} })
  await rootEl.settle()
  const tree = expand(rootEl.tree)
  const machineSelect = M.elements(tree).filter((el) => el.type === M.MenuSelect).find((s) => s.props.label === 'Machine')
  assert.equal(machineSelect.props.value, 'docker', 'not the host machine')
  assert.doesNotMatch(M.text(tree), /use its own system/)
  await M.elements(tree).find((el) => el.type === 'Button' && M.text(el) === 'Create').props.onClick()
  await rootEl.settle()
  assert.equal(created[0].input.machine, 'docker')
  assert.deepEqual(made.map((i) => i.machine), ['docker'], 'onCreated after the create starts')
})

test('switching machine drops the last machine\'s image answer: no host-machine hint while docker\'s is read', async () => {
  const { ctx } = makeCtx('en')
  const native = await ctx.sandboxImages('native')
  ctx.sandboxImages = (machine) => (machine === 'native' ? Promise.resolve(native) : new Promise(() => {}))
  globalThis.__newSandbox = { ctx }
  const rootEl = M.mount(M.NewSandboxDialog, { taken: [], prefer: 'native', onClose: () => {} })
  await rootEl.settle()
  // the host machine runs no images: nothing waits on them (design spec 2026-12-11: no line saying so)
  // the field labels read in order: Machine, Image (only where images run), Name
  const imageField = () => M.text(expand(rootEl.tree)).includes(`${M.locales.en.image}${M.locales.en.newName}`)
  assert.equal(imageField(), false, 'the host machine has no Image field')
  M.elements(expand(rootEl.tree)).filter((el) => el.type === M.MenuSelect).find((s) => s.props.label === 'Machine').props.onChange('docker')
  rootEl.render(); await rootEl.settle()
  assert.equal(imageField(), true, 'docker is not described by native\'s answer: its Image field shows')
})
