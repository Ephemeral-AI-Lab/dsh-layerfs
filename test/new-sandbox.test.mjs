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

test('NewSandboxDialog prefills project, branch, fixed sqlite machine + free space, blue Continue notice, and mounts via --mount on submit', async () => {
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

  // Continue notice under Branch field, prefilled project & branch, fixed sqlite machine with free space and explanation, non-colliding name
  assert.match(fullText, /abc-2 中未提交的改动不会带入新 Sandbox。/)
  const selects = M.elements(tree).filter((el) => el.type === M.MenuSelect)
  assert.equal(selects.find((s) => s.props.label === '项目').props.value, 'notes/handbook')
  assert.equal(selects.find((s) => s.props.label === '分支').props.value, 'draft')
  assert.match(fullText, /剩余 49 GiB/)
  assert.match(fullText, /SQLite 项目的 Sandbox 运行在所属 Store 所在的机器上。/)

  const nameInput = M.elements(tree).find((el) => el.type === 'Input')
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
  assert.equal(calls.some(([m, p]) => m === 'POST' && p.includes('/workspaces')), false, 'must mount at create via --mount, never post-mount')
})

test('NewSandboxDialog clears branch and updates fixed machine when user changes project', async () => {
  const { ctx, created } = makeCtx('en')
  globalThis.__newSandbox = { ctx }
  const native = ctx.useMachines((s) => s.data.machines[0])
  const rootEl = M.mount(M.NewSandboxDialog, {
    machine: native,
    taken: ['abc-2'],
    project: 'notes/handbook',
    branch: 'draft',
    from: 'abc-2',
    onClose: () => {},
  })
  await rootEl.settle()

  const selects = M.elements(rootEl.tree).filter((el) => el.type === M.MenuSelect)
  const projectSelect = selects.find((s) => s.props.label === 'Project')
  assert.equal(projectSelect.props.value, 'notes/handbook')
  const branchSelectBefore = selects.find((s) => s.props.label === 'Branch')
  assert.equal(branchSelectBefore.props.value, 'draft')

  // Switch project -> branch clears, Continue notice disappears, machine switches to docker for crm/core
  projectSelect.props.onChange('crm/core')
  rootEl.render()
  await rootEl.settle()

  const selectsAfter = M.elements(rootEl.tree).filter((el) => el.type === M.MenuSelect)
  assert.equal(selectsAfter.find((s) => s.props.label === 'Project').props.value, 'crm/core')
  assert.equal(selectsAfter.find((s) => s.props.label === 'Branch').props.value, '')
  const afterText = M.text(expand(rootEl.tree))
  assert.doesNotMatch(afterText, /won’t carry over/)
  assert.match(afterText, /12 GiB free/)

  // Create without picking a branch -> omits mount
  const createBtn = M.elements(expand(rootEl.tree)).find((el) => el.type === 'Button' && M.text(el) === 'Create')
  await createBtn.props.onClick()
  await rootEl.settle()
  assert.deepEqual(created, [{ project: 'crm/core', input: { name: 'core-1', machine: 'docker' } }])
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

test('SandboxList places creating rows at the very top above Needs attention without spurious group headers', () => {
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

  const withAttention = M.arrangeRows([runningRow, stoppedRow, creatingRow], { query: '', filter: 'all', sort: 'recent' })
  assert.deepEqual(withAttention.shown.map((r) => r.row.sandbox.name), ['abc-3', 'abc-2', 'abc-1'])
  assert.deepEqual(withAttention.groups.map((g) => g.key), ['creating', 'attention', 'rest'])

  // Without attention rows, creating + rest renders no group header row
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
    'newMachineFixed', 'newContinue', 'newCreate', 'actContinue', 'actNewHere',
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

test('changing Continue branch hides source commit notice; reopening same project keeps cached branches', async () => {
  let reads = 0
  let release
  const pending = new Promise((r) => { release = r })
  const base = makeCtx('en')
  const proj = 'notes/cache-proj'
  base.ctx.projects = async () => [
    { name: 'cache-proj', key: proj, kind: 'sqlite', machine: 'native' },
    { name: 'core', key: 'crm/core', kind: 'sqlite', machine: 'docker' },
  ]
  base.ctx.api.call = async (_method, path) => {
    const pos = new URLSearchParams(path.split('?')[1] ?? '').get('pos') ?? '0'
    if (path.includes('cache-proj')) {
      reads++
      if (reads <= 22) {
        const n = Number(pos)
        const items = n === 20 ? [{ name: 'draft' }, { name: 'exp' }, { name: 'z-last' }] : Array.from({ length: 5 }, (_, i) => ({ name: `b-${n}-${i}` }))
        return { items: n === 0 ? [{ name: 'main' }, ...items] : items, next: n < 20 ? String(n + 1) : null }
      }
      return pending
    }
    return { items: [{ name: 'main' }, { name: 'other-only' }], next: null }
  }
  globalThis.__newSandbox = { ctx: base.ctx }
  const native = base.ctx.useMachines((s) => s.data.machines[0])

  const first = M.mount(M.NewSandboxDialog, {
    machine: native,
    taken: ['abc-2'],
    project: proj,
    branch: 'draft',
    from: 'abc-2',
    onClose: () => {},
  })
  for (let i = 0; i < 4; i++) await first.settle()
  const branchSel = M.elements(first.tree).find((el) => el.type === M.MenuSelect && el.props.label === 'Branch')
  assert.ok(branchSel.props.options.some((o) => o.value === 'z-last'), 'page 21 branch must be selectable')
  assert.equal(branchSel.props.options.some((o) => o.value === 'main'), false)

  // Switching branch removes "won't carry over" hint; switching back restores it
  branchSel.props.onChange('exp')
  first.render()
  await first.settle()
  assert.doesNotMatch(M.text(expand(first.tree)), /won’t carry over/)
  const branchSel2 = M.elements(first.tree).find((el) => el.type === M.MenuSelect && el.props.label === 'Branch')
  branchSel2.props.onChange('draft')
  first.render()
  await first.settle()
  assert.match(M.text(expand(first.tree)), /Uncommitted changes in abc-2 won’t carry over\./)

  // Reopen same project while refresh is pending: previous branches remain selectable
  const reopened = M.mount(M.NewSandboxDialog, {
    machine: native,
    taken: ['abc-2'],
    project: proj,
    onClose: () => {},
  })
  await reopened.settle()
  const reopenedBranches = M.elements(reopened.tree).find((el) => el.type === M.MenuSelect && el.props.label === 'Branch').props.options.map((o) => o.value)
  assert.ok(reopenedBranches.includes('z-last'))

  // Switch to another project: does not leak previous project's branches
  const projSel = M.elements(reopened.tree).find((el) => el.type === M.MenuSelect && el.props.label === 'Project')
  projSel.props.onChange('crm/core')
  reopened.render()
  const switchedBranches = M.elements(reopened.tree).find((el) => el.type === M.MenuSelect && el.props.label === 'Branch').props.options.map((o) => o.value)
  assert.equal(switchedBranches.includes('z-last'), false)
  // Branch load error takes priority over Continue hint under Branch field
  const errCtx = makeCtx('zh')
  errCtx.ctx.api.call = async () => { throw new Error('branches failed') }
  globalThis.__newSandbox = { ctx: errCtx.ctx }
  const errDlg = M.mount(M.NewSandboxDialog, {
    machine: native,
    taken: ['abc-2'],
    project: 'notes/handbook',
    branch: 'draft',
    from: 'abc-2',
    onClose: () => {},
  })
  await errDlg.settle()
  const errText = M.text(expand(errDlg.tree))
  assert.match(errText, /读不到分支列表/)
  assert.doesNotMatch(errText, /未提交的改动不会带入新 Sandbox/)

  release({ items: [{ name: 'z-last' }], next: null })
})
