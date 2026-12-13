// Delete Sandbox and Stop Machine confirmation dialogs.
//   node --test test/delete-sandbox.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { miniReact } from './mini-react.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-delete-sandbox-'))

const fakes = {
  name: 'delete-sandbox-fakes',
  setup(b) {
    const at = (file) => new RegExp(`(^|/)${file.replace('.', '\\.')}$`)
    b.onResolve({ filter: at('context.tsx') }, () => ({ path: 'context', namespace: 'fakes' }))
    b.onLoad({ filter: /.*/, namespace: 'fakes' }, () => ({
      loader: 'js',
      contents: [
        'export const useMachinesContext = () => { const c = globalThis.__deleteSandbox?.ctx; if (!c) throw new Error("no faked machines context"); return c }',
        'export const useMachinesMaybe = () => globalThis.__deleteSandbox?.ctx ?? null',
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
      "export { deleteSandboxPlan, DeleteSandboxDialog } from './src/client/machines/DeleteSandbox.tsx'",
      "export { SandboxMenu, useClose } from './src/client/machines/Sandboxes.tsx'",
      "export { SandboxHeader } from './src/client/machines/SandboxHeader.tsx'",
      "export { StopMachineDialog, MachineDialogs, PowerButton } from './src/client/machines/parts.tsx'",
      "export { ConfirmDialog } from './src/client/ui/ConfirmDialog.tsx'",
      "export { locales } from './src/client/machines/locale.ts'",
      "export { HostError } from './src/client/api.ts'",
    ].join('\n'),
    resolveDir: root,
    loader: 'tsx',
  },
  outfile: join(out, 'delete-sandbox.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  logLevel: 'error',
  jsx: 'automatic',
  loader: { '.module.css': 'local-css', '.css': 'css' },
  plugins: [miniReact, fakes],
})

const M = await import(pathToFileURL(join(out, 'delete-sandbox.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))

const fill = (s, vars = {}) => String(s).replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? `{${k}}`))
const translate = (lang) => (key, vars) => fill(M.locales[lang][key] ?? key, vars)

function makeCtx(lang, overrides = {}) {
  const t = translate(lang)
  const machinesState = overrides.machinesState ?? {
    status: 'ready',
    data: { available: true, machines: [], stores: [], postgresql: [], sandboxes: [], live: {}, features: { forceStop: true, machineSpace: true } },
    error: null,
  }
  return {
    t,
    tw: (w) => t(w.key, w.values),
    kind: (p) => p,
    stateWord: (l) => (l.label ? t(l.label) : l.raw || ''),
    api: { call: async () => ({}), op: async () => ({}), onEvent: () => () => {} },
    useMachines: (sel) => sel(machinesState),
    useStartups: (sel) => sel({}),
    useRuntime: (sel) => sel({ status: 'idle', data: null, error: null }),
    useConnected: (sel) => sel(true),
    useCreations: (sel) => sel({}),
    closeSandbox: async () => [],
    readSandbox: async () => ({}),
    sandboxSpace: async () => ({ machine: 'docker', observedAt: 1, sandboxes: [] }),
    sandboxActivity: async () => [],
    cancelInspect: () => {},
    recheck: async () => {},
    refusal: {
      category: () => 'LayerFS',
      inTheWay: 'In the way:',
      kind: (k) => k,
      phase: (p) => p,
      operation: (o) => o,
    },
    ...overrides,
  }
}

function expandConfirm(node) {
  if (!node || typeof node !== 'object') return node
  if (Array.isArray(node)) return node.map(expandConfirm)
  if (typeof node.type === 'function' && (node.type === M.ConfirmDialog || node.type === M.DeleteSandboxDialog || node.type === M.StopMachineDialog)) {
    return expandConfirm(node.type(node.props))
  }
  const children = node.props?.children
  const footer = node.props?.footer
  return {
    ...node,
    props: {
      ...node.props,
      ...(children !== undefined ? { children: expandConfirm(children) } : {}),
      ...(footer !== undefined ? { footer: expandConfirm(footer) } : {}),
    },
  }
}

test('Delete Sandbox and Stop Machine locale keys exist in EN and ZH with identical placeholders and no "worker"', () => {
  const keys = [
    'delTitle', 'delLose', 'delKeep', 'delLoseChanges', 'delLoseChangesOne',
    'delLoseChanges', 'delLoseChangesOne', 'delLoseChangesUnknown',
    'delLoseChangesBranchUnknown', 'delLoseRunning', 'delLoseNothing',
    'delKeepCommitted', 'delKeepCommittedMany', 'delKeepCommittedAny',
    'delKeepFree', 'delForce', 'delAction', 'typeName', 'delReadingChanges',
    'mStopTitle', 'mStopBody', 'mStopAction', 'actDelete',
  ]
  const placeholders = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
  for (const k of keys) {
    assert.equal(typeof M.locales.en[k], 'string', `en missing ${k}`)
    assert.equal(typeof M.locales.zh[k], 'string', `zh missing ${k}`)
    assert.ok(M.locales.en[k].trim().length > 0, `en empty ${k}`)
    assert.ok(M.locales.zh[k].trim().length > 0, `zh empty ${k}`)
    assert.deepEqual(placeholders(M.locales.en[k]), placeholders(M.locales.zh[k]), `placeholders mismatch for ${k}`)
    assert.doesNotMatch(M.locales.en[k], /worker/i, `en.${k} must not mention worker`)
    assert.doesNotMatch(M.locales.zh[k], /worker/i, `zh.${k} must not mention worker`)
  }
})

test('deleteSandboxPlan: uncommitted changes require typing name; clean workspaces do not; unreadable counts and stale space are handled honestly', () => {
  const sbRunning = { name: 'box-1', state: 'ready', live: true, workspaces: 1, branches: ['exp'] }
  const mReady = { name: 'docker', state: 'ready' }

  // 1. Uncommitted changes + running command: the count, never LayerFS's overlay size (the same 76 KB folder entry for every Workspace, #11)
  const dirty = M.deleteSandboxPlan({
    sandbox: sbRunning,
    machine: mReady,
    space: { bytes: 30 * 1024 * 1024, overlays: 160 * 1024 },
    info: {
      name: 'box-1',
      state: 'ready',
      project: 's1/p',
      machine: 'docker',
      image: null,
      workspaces: [{ ws: 'box-1:w1', branch: 'exp', path: '/w1', state: 'ready', overlayBytes: 160 * 1024 }],
    },
    activity: {
      name: 'box-1',
      state: 'ready',
      workspaces: [{ name: 'w1', ws: 'box-1:w1', branch: 'exp', running: [{ program: 'npm test', started: 1 }], changes: { files: 12 } }],
    },
  })
  assert.equal(dirty.requireName, true)
  assert.equal(dirty.hasRunning, true)
  assert.deepEqual(dirty.lose, [
    { words: { key: 'delLoseChanges', values: { branch: 'exp', n: '12' } } },
    { words: { key: 'delLoseRunning', values: { cmd: 'npm test' } } },
  ])
  assert.deepEqual(dirty.keep, [
    { key: 'delKeepCommitted', values: { branch: 'exp' } },
  ])
  assert.deepEqual(dirty.free, { key: 'delKeepFree', values: { size: '31.5 MB' } })

  // 2. Clean workspace (0 uncommitted files, no running commands): 1-click delete (no typed name)
  const clean = M.deleteSandboxPlan({
    sandbox: sbRunning,
    machine: mReady,
    space: { bytes: 10 * 1024 * 1024, overlays: 0 },
    activity: {
      name: 'box-1',
      state: 'ready',
      workspaces: [{ name: 'w1', ws: 'box-1:w1', branch: 'exp', running: [], changes: { files: 0 } }],
    },
  })
  assert.equal(clean.requireName, false)
  assert.equal(clean.hasRunning, false)
  assert.deepEqual(clean.lose, [{ words: { key: 'delLoseNothing' }, none: true }])

  // 3. Clean workspace WITH a running command: no typed name, hasRunning true, and no "nothing is lost" contradiction
  const cleanRunning = M.deleteSandboxPlan({
    sandbox: sbRunning,
    machine: mReady,
    space: { bytes: 10 * 1024 * 1024, overlays: 0 },
    activity: {
      name: 'box-1',
      state: 'ready',
      workspaces: [{ name: 'w1', ws: 'box-1:w1', branch: 'exp', running: [{ program: 'sleep 30', started: 1 }], changes: { files: 0 } }],
    },
  })
  assert.equal(cleanRunning.requireName, false)
  assert.equal(cleanRunning.hasRunning, true)
  assert.deepEqual(cleanRunning.lose, [
    { words: { key: 'delLoseRunning', values: { cmd: 'sleep 30' } } },
  ])

  // 4. Unreadable changes (stopped sandbox / stopped machine / activity null): requires typing name and shows unreadable message
  const stoppedUnread = M.deleteSandboxPlan({
    sandbox: { name: 'box-1', state: 'broken', reason: 'lost', live: false, workspaces: 1, branches: ['exp', 'draft'] },
    machine: mReady,
    space: { bytes: 25 * 1024 * 1024, overlays: null },
    activity: null,
  })
  assert.equal(stoppedUnread.requireName, true)
  assert.equal(stoppedUnread.hasRunning, false)
  assert.deepEqual(stoppedUnread.lose, [{ words: { key: 'delLoseChangesUnknown' } }])
  assert.deepEqual(stoppedUnread.keep, [
    { key: 'delKeepCommittedMany', values: { branch: 'exp, draft' } },
  ])
  assert.deepEqual(stoppedUnread.free, { key: 'delKeepFree', values: { size: '26.2 MB' } })

  // 5. Zero workspaces: 1-click delete, no bogus "on branch —"
  const emptyWs = M.deleteSandboxPlan({
    sandbox: { name: 'box-0', state: 'ready', live: true, workspaces: 0, branches: [] },
    machine: mReady,
    space: { bytes: null, overlays: null },
    activity: { name: 'box-0', state: 'ready', workspaces: [] },
  })
  assert.equal(emptyWs.requireName, false)
  assert.deepEqual(emptyWs.lose, [{ words: { key: 'delLoseNothing' }, none: true }])
  assert.deepEqual(emptyWs.keep, [{ key: 'delKeepCommittedAny' }])
  assert.equal(emptyWs.free, null)

  // 6. Dirty workspaces: the counts, NEVER the sandbox total overlays; singular 1 file uses *One key
  const noWsBytes = M.deleteSandboxPlan({
    sandbox: { name: 'box-2', state: 'ready', live: true, workspaces: 2, branches: ['a', 'b'] },
    machine: mReady,
    space: { bytes: 5 * 1024 * 1024, overlays: 8192 },
    activity: {
      name: 'box-2',
      state: 'ready',
      workspaces: [
        { name: 'w1', ws: 'box-2:w1', branch: 'a', running: [], changes: { files: 1 } },
        { name: 'w2', ws: 'box-2:w2', branch: 'b', running: [], changes: { files: 4 } },
      ],
    },
  })
  assert.equal(noWsBytes.requireName, true)
  assert.deepEqual(noWsBytes.lose, [
    { words: { key: 'delLoseChangesOne', values: { branch: 'a', n: '1' } } },
    { words: { key: 'delLoseChanges', values: { branch: 'b', n: '4' } } },
  ])

  // 7. Single dirty workspace also never says a size; stale space omits delKeepFree
  const singleNoBytesStale = M.deleteSandboxPlan({
    sandbox: sbRunning,
    machine: mReady,
    space: { bytes: 32 * 1024, overlays: 4096, stale: { at: 10, code: 'Busy', message: 'busy' } },
    activity: {
      name: 'box-1',
      state: 'ready',
      workspaces: [{ name: 'w1', ws: 'box-1:w1', branch: 'exp', running: [], changes: { files: 1 } }],
    },
  })
  assert.deepEqual(singleNoBytesStale.lose, [
    { words: { key: 'delLoseChangesOne', values: { branch: 'exp', n: '1' } } },
  ])
  assert.deepEqual(singleNoBytesStale.keep, [
    { key: 'delKeepCommitted', values: { branch: 'exp' } },
  ])
  assert.equal(singleNoBytesStale.free, null)
})

test('DeleteSandboxDialog says change counts without a size, keeps MountsActive refusal in dialog until user checks force, and avoids stale disk bytes', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const closedCalls = []
  const ctx = makeCtx('zh', {
    closeSandbox: async (name, force) => {
      closedCalls.push({ name, force })
      if (!force) throw new M.HostError('InUse', 'command running in workspace', 409, { running: [{ exec: 'e1' }] })
      return []
    },
  })

  // Case A: dirty + running -> typed name + force checkbox; unforced refusal stays in dialog; forced succeeds
  globalThis.__deleteSandbox = { ctx }
  let closed = 0
  let deleted = 0
  const dirtyTree = M.mount(M.DeleteSandboxDialog, {
    name: 'box-1',
    sandbox: { name: 'box-1', machine: 'docker', project: 's1/p', state: 'ready', live: true, workspaces: 1, branches: ['exp'] },
    space: { bytes: 30 * 1024 * 1024, overlays: 160 * 1024 },
    info: {
      name: 'box-1',
      state: 'ready',
      project: 's1/p',
      machine: 'docker',
      image: null,
      workspaces: [{ ws: 'box-1:w1', branch: 'exp', path: '/w1', state: 'ready', overlayBytes: 160 * 1024 }],
    },
    activity: {
      name: 'box-1',
      state: 'ready',
      workspaces: [{ name: 'w1', ws: 'box-1:w1', branch: 'exp', running: [{ program: 'npm test', started: 1 }], changes: { files: 12 } }],
    },
    onClose: () => { closed += 1 },
    onDeleted: () => { deleted += 1 },
  })
  const dirtyConfirm = M.elements(dirtyTree.tree).find((e) => e.type === M.ConfirmDialog)
  assert.ok(dirtyConfirm, 'renders ConfirmDialog')
  assert.equal(dirtyConfirm.props.name, 'box-1')
  assert.equal(dirtyConfirm.props.plain, undefined)
  assert.equal(dirtyConfirm.props.force?.label, M.locales.zh.delForce)
  const dirtyContent = M.text(dirtyConfirm.props.children)
  assert.match(dirtyContent, /Workspace exp 里未提交的改动：12 个文件/)
  assert.doesNotMatch(dirtyContent, /164 KB|KB）/, 'no overlay size (#11)')
  assert.match(dirtyContent, /将会丢失/)
  assert.match(dirtyContent, /正在执行的命令 npm test（会被中断）/)
  assert.match(dirtyContent, /已提交的内容，还在分支 exp 上/)
  assert.match(dirtyContent, /释放 31.5 MB 磁盘空间/)
  const freeEl = M.elements(dirtyConfirm.props.children).find((el) => el.props?.['data-del-free'] !== undefined)
  assert.ok(freeEl && freeEl.type === 'p', 'delKeepFree renders as standalone paragraph below Not affected list')

  await assert.rejects(() => dirtyConfirm.props.run(false), (e) => e?.code === 'InUse')
  assert.equal(deleted, 0)
  await dirtyConfirm.props.run(true)
  assert.equal(deleted, 1)
  assert.deepEqual(closedCalls, [{ name: 'box-1', force: false }, { name: 'box-1', force: true }])

  // Case B: clean mounted sandbox -> one click unmounts the clean Workspaces (force=true) and deletes
  const cleanCalls = []
  let cleanDeleted = 0
  globalThis.__deleteSandbox = {
    ctx: makeCtx('zh', {
      closeSandbox: async (name, force) => {
        cleanCalls.push({ name, force })
        if (!force) throw new M.HostError('InUse', 'still holds 1 Workspace(s)', 409, { code: 'MountsActive', workspaces: ['/w/1'] })
        return []
      },
    }),
  }
  const cleanTree = M.mount(M.DeleteSandboxDialog, {
    name: 'box-clean',
    sandbox: { name: 'box-clean', machine: 'docker', project: 's1/p', state: 'ready', live: true, workspaces: 1, branches: ['main'] },
    space: { bytes: 12 * 1024 * 1024, overlays: 0 },
    activity: {
      name: 'box-clean',
      state: 'ready',
      workspaces: [{ name: 'w1', ws: 'box-clean:w1', branch: 'main', running: [], changes: { files: 0 } }],
    },
    onClose: () => {},
    onDeleted: () => { cleanDeleted += 1 },
  })
  const cleanConfirm0 = M.elements(cleanTree.tree).find((e) => e.type === M.ConfirmDialog)
  assert.equal(cleanConfirm0.props.name, undefined)
  assert.equal(cleanConfirm0.props.force, undefined)
  assert.match(M.text(cleanConfirm0.props.children), /没有未提交的改动，不会丢失数据/)
  // nothing lost: the plain statement alone, no "Will be lost" heading over a red list (#37)
  assert.doesNotMatch(M.text(cleanConfirm0.props.children), /将会丢失/)
  assert.equal(M.elements(cleanConfirm0.props.children).some((el) => el.props?.['data-tone'] === 'danger'), false)
  assert.ok(M.elements(cleanConfirm0.props.children).some((el) => el.type === 'p' && el.props?.['data-del-nothing'] !== undefined))
  // every mounted Workspace is clean and nothing runs: the one Delete unmounts them (force), never an
  // InUse refusal and a second press with the checkbox (verification pass 2026-12-11)
  await cleanConfirm0.props.run(false)
  assert.equal(cleanDeleted, 1)
  assert.deepEqual(cleanCalls, [{ name: 'box-clean', force: true }])

  // Case C: opened without info prop -> reads the Sandbox via readSandbox
  const menuCalls = []
  globalThis.__deleteSandbox = {
    ctx: makeCtx('en', {
      machinesState: {
        status: 'ready',
        data: {
          available: true,
          machines: [{ name: 'docker', platform: 'docker', state: 'ready', stores: [], sandboxes: [] }],
          stores: [],
          postgresql: [],
          sandboxes: [{ name: 'box-menu', machine: 'docker', project: 's1/p', state: 'ready', live: true, workspaces: 2, branches: ['alpha', 'beta'] }],
          live: {},
          features: { forceStop: true, machineSpace: true },
        },
        error: null,
      },
      sandboxActivity: async () => [{
        name: 'box-menu',
        state: 'ready',
        workspaces: [
          { name: 'alpha', ws: 'box-menu:alpha', branch: 'alpha', running: [], changes: { files: 1 } },
          { name: 'beta', ws: 'box-menu:beta', branch: 'beta', running: [], changes: { files: 3 } },
        ],
      }],
      sandboxSpace: async () => ({ machine: 'docker', observedAt: 1, sandboxes: [{ name: 'box-menu', bytes: 20480, overlays: 9999 }] }),
      readSandbox: async (n) => {
        menuCalls.push(n)
        return {
          name: n,
          state: 'ready',
          project: 's1/p',
          machine: 'docker',
          image: null,
          workspaces: [
            { ws: 'box-menu:alpha', branch: 'alpha', path: '/a', state: 'ready', overlayBytes: 1024 },
            { ws: 'box-menu:beta', branch: 'beta', path: '/b', state: 'ready', overlayBytes: 2048 },
          ],
        }
      },
    }),
  }
  const menuTree = M.mount(M.DeleteSandboxDialog, { name: 'box-menu', onClose: () => {} })
  await new Promise(setImmediate)
  menuTree.render()
  const menuConfirm = M.elements(menuTree.tree).find((e) => e.type === M.ConfirmDialog)
  const menuText = M.text(menuConfirm.props.children)
  assert.deepEqual(menuCalls, ['box-menu'])
  assert.match(menuText, /Uncommitted changes in Workspace alpha: 1 file(?! \()/)
  assert.match(menuText, /Uncommitted changes in Workspace beta: 3 files(?! \()/)

  // Case D: unreadable (stopped) -> requires typed name and shows unreadable message
  globalThis.__deleteSandbox = { ctx }
  const unreadTree = M.mount(M.DeleteSandboxDialog, {
    name: 'box-lost',
    sandbox: { name: 'box-lost', machine: 'docker', project: 's1/p', state: 'broken', reason: 'lost', live: false, workspaces: 1, branches: ['exp'] },
    space: { bytes: 8 * 1024 * 1024, overlays: null },
    activity: null,
    onClose: () => {},
  })
  const unreadConfirm = M.elements(unreadTree.tree).find((e) => e.type === M.ConfirmDialog)
  assert.equal(unreadConfirm.props.name, 'box-lost')
  assert.match(M.text(unreadConfirm.props.children), /未提交的改动（读不到数量）/)
})

test('StopMachineDialog uses plain ConfirmDialog with mStopTitle/mStopBody/mStopAction and runs stop', async () => {
  for (const lang of ['en', 'zh']) {
    const calls = []
    globalThis.__deleteSandbox = { ctx: makeCtx(lang) }
    const tree = M.mount(M.StopMachineDialog, {
      m: { name: 'docker', platform: 'docker', state: 'ready', stores: [], sandboxes: [] },
      onClose: () => {},
      run: async (key, action, opts) => { calls.push({ key, action, opts }); return true },
    })
    const dlg = M.elements(tree.tree).find((e) => e.type === M.ConfirmDialog)
    assert.ok(dlg, `${lang}: uses ConfirmDialog`)
    assert.equal(dlg.props.plain, true)
    assert.equal(dlg.props.title, fill(M.locales[lang].mStopTitle, { machine: 'docker' }))
    assert.equal(dlg.props.body, M.locales[lang].mStopBody)
    assert.equal(dlg.props.action, M.locales[lang].mStopAction)
    await dlg.props.run(false)
    assert.deepEqual(calls, [{ key: 'stop', action: { kind: 'stop', name: 'docker', background: true }, opts: { rethrow: true } }])
  }
})

test('ForceStopDialog ignores immediate press within settle window and PowerButton keeps stable hooks when pending changes', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'] })
  const calls = []
  globalThis.__deleteSandbox = { ctx: makeCtx('en') }
  const m = { name: 'lima-1', platform: 'lima', state: 'ready', stores: [], sandboxes: [] }

  // Compact PowerButton must not throw "Hook count changed" when pending moves from null to 'stop'
  const power = M.mount(M.PowerButton, { m, pending: null, compact: true, run: async () => true })
  power.render({ m, pending: 'stop', compact: true, run: async () => true })

  // ForceStopDialog blocks immediate confirmation within 600ms and executes after settle
  const dialogs = M.mount(M.MachineDialogs, {
    m,
    dialog: 'force-stop',
    pending: null,
    onClose: () => {},
    run: async (...args) => { calls.push(args); return true },
  })
  const fsTree = M.mount(dialogs.tree.props.children.type, dialogs.tree.props.children.props)
  const dlg = M.elements(fsTree.tree).find((e) => e.type === M.ConfirmDialog)
  assert.ok(dlg)
  await dlg.props.run(false)
  assert.deepEqual(calls, [], 'immediate confirmation within 600ms is dropped')
  t.mock.timers.tick(650)
  await dlg.props.run(false)
  assert.deepEqual(calls, [['stop', { kind: 'stop', name: 'lima-1', force: true, background: true }, { rethrow: true }]])
})

test('SandboxHeader Delete opens DeleteSandboxDialog, keeps InUse refusal until forced, calls onDeleted, and offers Read Sandbox on Unknown', async () => {
  const expandMenu = (node) => {
    if (!node || typeof node !== 'object') return node
    if (Array.isArray(node)) return node.map(expandMenu)
    if (typeof node.type === 'function' && node.type.name === 'Stub') return expandMenu(node.type(node.props))
    const out = { ...node, props: { ...node.props } }
    if (typeof out.props.children === 'function') out.props.children = out.props.children(() => {})
    for (const [k, v] of Object.entries(out.props)) {
      if (v && typeof v === 'object' && ('type' in v || Array.isArray(v))) out.props[k] = expandMenu(v)
    }
    return out
  }

  // Case 1: InUse refusal -> force delete -> onDeleted
  const closeCalls = []
  let readCalls = 0
  let deleted = 0
  globalThis.__deleteSandbox = {
    ctx: makeCtx('en', {
      closeSandbox: async (name, force) => {
        closeCalls.push({ name, force })
        if (!force) throw new M.HostError('InUse', 'still holds 1 Workspace(s)', 409, { code: 'MountsActive', workspaces: ['/w/1'] })
        return []
      },
      readSandbox: async () => { readCalls += 1; return {} },
    }),
  }

  const useCloseHost = M.mount(({ name }) => M.useClose(name), { name: 'box-hdr' })
  const makeHeaderProps = () => ({
    name: 'box-hdr',
    machine: 'docker',
    machineTitle: 'docker (Docker)',
    parent: { name: 'docker', platform: 'docker', backend: 'docker', state: 'ready', cpus: 4, memory: 8e9, disk: 80e9, stores: [], sandboxes: [] },
    info: { name: 'box-hdr', state: 'ready', project: 's1/p', machine: 'docker', image: null, workspaces: [] },
    listed: { name: 'box-hdr', machine: 'docker', project: 's1/p', state: 'ready', live: true, workspaces: 0, branches: [] },
    uiState: 'running',
    closing: useCloseHost.tree,
    onOpenTerminals: () => {},
    onMachine: () => {},
    onDeleted: () => { deleted += 1 },
  })

  const hdr = M.mount(M.SandboxHeader, makeHeaderProps())
  const delItem = M.elements(expandMenu(hdr.tree)).find((e) => e.type === 'MenuItemButton' && M.text(e) === 'Delete')
  assert.ok(delItem, 'SandboxHeader menu shows Delete')
  delItem.props.onSelect()
  hdr.render(makeHeaderProps())

  const delDlgEl = M.elements(hdr.tree).find((e) => e.type === M.DeleteSandboxDialog)
  assert.ok(delDlgEl, 'SandboxHeader opens DeleteSandboxDialog instead of legacy ConfirmDialog')
  assert.equal(delDlgEl.props.closing, useCloseHost.tree)

  const dlg = M.mount(M.DeleteSandboxDialog, delDlgEl.props)
  const confirm0 = M.elements(dlg.tree).find((e) => e.type === M.ConfirmDialog)
  assert.equal(confirm0.props.title, 'Delete Sandbox box-hdr?')
  assert.equal(confirm0.props.force, undefined)
  await assert.rejects(() => confirm0.props.run(false), (e) => e?.code === 'InUse')
  assert.equal(deleted, 0)
  dlg.render(delDlgEl.props)
  const confirm1 = M.elements(dlg.tree).find((e) => e.type === M.ConfirmDialog)
  assert.equal(confirm1.props.force?.label, M.locales.en.delForce)
  await confirm1.props.run(true)
  assert.equal(deleted, 1)
  assert.deepEqual(closeCalls, [{ name: 'box-hdr', force: false }, { name: 'box-hdr', force: true }])

  // Case 2: Unknown outcome -> dialog returns cleanly to close and menu switches to Read Sandbox
  globalThis.__deleteSandbox = {
    ctx: makeCtx('en', {
      closeSandbox: async () => { throw new M.HostError('Unknown', 'delete timed out', 504) },
      readSandbox: async () => { readCalls += 1; return {} },
    }),
  }
  const uncClose = M.mount(({ name }) => M.useClose(name), { name: 'box-unc' })
  const makeUncProps = () => ({ ...makeHeaderProps(), name: 'box-unc', closing: uncClose.tree })
  const hdrUnc = M.mount(M.SandboxHeader, makeUncProps())
  const delUnc = M.elements(expandMenu(hdrUnc.tree)).find((e) => e.type === 'MenuItemButton' && M.text(e) === 'Delete')
  delUnc.props.onSelect()
  hdrUnc.render(makeUncProps())
  const dlgUncEl = M.elements(hdrUnc.tree).find((e) => e.type === M.DeleteSandboxDialog)
  const dlgUnc = M.mount(M.DeleteSandboxDialog, dlgUncEl.props)
  const confirmUnc = M.elements(dlgUnc.tree).find((e) => e.type === M.ConfirmDialog)
  await confirmUnc.props.run(false) // must not reject on Unknown
  uncClose.render({ name: 'box-unc' })
  assert.equal(uncClose.tree.uncertain, true)
  hdrUnc.render(makeUncProps())
  const readItem = M.elements(expandMenu(hdrUnc.tree)).find((e) => e.type === 'MenuItemButton' && M.text(e) === M.locales.en.readSandbox)
  assert.ok(readItem, 'menu offers Read Sandbox after Unknown outcome')
  await readItem.props.onSelect()
  assert.equal(readCalls, 1)
})
