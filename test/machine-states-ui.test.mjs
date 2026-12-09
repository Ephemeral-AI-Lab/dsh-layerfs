// Shared empty, skeleton loading, and error states for the Machines area.
//   node --test test/machine-states-ui.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { miniReact } from './mini-react.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-machine-states-'))

const fakes = {
  name: 'machine-states-fakes',
  setup(b) {
    const at = (file) => new RegExp(`(^|/)${file.replace('.', '\\.')}$`)
    b.onResolve({ filter: at('context.tsx') }, () => ({ path: 'context', namespace: 'fakes' }))
    b.onResolve({ filter: at('detail-tabs.ts') }, () => ({ path: 'tabs', namespace: 'fakes' }))
    b.onResolve({ filter: at('PaneBar.tsx') }, () => ({ path: 'panebar', namespace: 'fakes' }))
    b.onLoad({ filter: /.*/, namespace: 'fakes' }, (a) => ({
      loader: 'js',
      contents: {
        context: [
          'export const useMachinesContext = () => { const c = globalThis.__machineStates?.ctx; if (!c) throw new Error("no faked machines context"); return c }',
          'export const useMachinesMaybe = () => globalThis.__machineStates?.ctx ?? null',
          'export const MachinesProvider = ({ children }) => children',
          'export const tabOfView = (view) => (view.kind === "board" ? "machines" : `${view.kind}:${view.name}`)',
        ].join('\n'),
        tabs: [
          'export const useDetailTab = (_kind, _name, _keys, fallback) => [globalThis.__machineStates?.tab ?? fallback, (next) => { if (globalThis.__machineStates) globalThis.__machineStates.tab = next }]',
          'export const readDetailTab = () => null',
          'export const writeDetailTab = () => {}',
          'export const watchDetailTab = () => () => {}',
        ].join('\n'),
        panebar: 'export const usePageReading = () => {}',
      }[a.path],
    }))
  },
}

await build({
  absWorkingDir: root,
  stdin: {
    contents: [
      "export { mount, elements, text } from 'react'",
      "export { errorMessageKey, MachineEmpty, SkeletonBlock, MachineSkeleton, MachineError } from './src/client/machines/states.tsx'",
      "export { MachineDetail } from './src/client/machines/MachineDetail.tsx'",
      "export { ImagesTab } from './src/client/machines/MachineImages.tsx'",
      "export { locales } from './src/client/machines/locale.ts'",
      "export { HostError } from './src/client/api.ts'",
    ].join('\n'),
    resolveDir: root,
    loader: 'tsx',
  },
  outfile: join(out, 'machine-states.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  logLevel: 'error',
  jsx: 'automatic',
  loader: { '.module.css': 'local-css', '.css': 'css' },
  plugins: [miniReact, fakes],
})

const M = await import(pathToFileURL(join(out, 'machine-states.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))

const fill = (text, vars = {}) => String(text).replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? `{${k}}`))
const translate = (lang) => (key, vars) => fill(M.locales[lang][key] ?? key, vars)

function makeCtx(lang, overrides = {}) {
  const machinesState = overrides.machinesState ?? { status: 'ready', data: { available: true, generatedAt: 1, machines: [] }, error: null }
  return {
    lang,
    t: translate(lang),
    tw: (w) => (typeof w === 'string' ? w : translate(lang)(w.key, w.vars)),
    api: {
      call: async () => ({ status: 200, body: {} }),
      op: async () => ({}),
      onEvent: () => () => {},
    },
    view: { kind: 'machine', name: 'docker' },
    navigate: () => {},
    go: () => {},
    back: () => {},
    canBack: false,
    notify: () => {},
    openSettings: () => {},
    useMachines: (sel) => sel(machinesState),
    useSandboxes: (sel) => sel({ status: 'ready', data: { available: true, sandboxes: [] }, error: null }),
    useStartups: (sel) => sel({}),
    useMachineOps: (sel) => sel({}),
    sandboxImages: () => Promise.resolve({ machine: 'docker', stage: 1, mode: 'machine', ready: [] }),
    reload: () => {},
    confirm: async () => true,
    ...overrides,
  }
}

/** Expand stateless state primitives inside a miniReact tree for assertions. */
function expandStates(node) {
  if (!node || typeof node !== 'object') return node
  if (Array.isArray(node)) return node.map(expandStates)
  if (typeof node.type === 'function' && (
    node.type === M.MachineEmpty ||
    node.type === M.MachineSkeleton ||
    node.type === M.SkeletonBlock ||
    node.type === M.MachineError
  )) {
    return expandStates(node.type(node.props))
  }
  const children = node.props?.children
  if (children === undefined) return node
  return { ...node, props: { ...node.props, children: expandStates(children) } }
}

test('shared empty/loading/error state locale keys match EN and ZH', () => {
  const stateKeys = [
    'stateLoading',
    'stateLoadError',
    'stateLoadErrorBody',
    'stateErrorBusy',
    'stateErrorUnavailable',
    'stateErrorCliUnavailable',
    'stateErrorTimeout',
    'stateErrorNotFound',
    'stateErrorUnsupported',
    'stateErrorCancelled',
    'stateErrorPermission',
    'stateRawDetails',
    'stateRetry',
    'clearFilters',
    'imagesErrorTitle',
    'imagesEmptyTitle',
    'imagesEmptyBody',
  ]
  for (const k of stateKeys) {
    assert.equal(typeof M.locales.en[k], 'string', `en missing ${k}`)
    assert.equal(typeof M.locales.zh[k], 'string', `zh missing ${k}`)
    assert.ok(M.locales.en[k].trim().length > 0, `en empty ${k}`)
    assert.ok(M.locales.zh[k].trim().length > 0, `zh empty ${k}`)
  }

  // generic loading, error, and busy state copy in EN and ZH
  assert.equal(M.locales.en.stateLoading, 'Loading')
  assert.equal(M.locales.zh.stateLoading, '正在读取')
  assert.equal(M.locales.en.stateLoadError, 'Couldn’t load this view')
  assert.equal(M.locales.zh.stateLoadError, '暂时无法读取内容')
  assert.equal(M.locales.en.stateLoadErrorBody, 'Try again in a moment; details are below.')
  assert.equal(M.locales.zh.stateLoadErrorBody, '请稍后重试；原始错误可在下方查看。')
  assert.equal(M.locales.en.stateErrorBusy, 'LayerFS is busy with another operation. Try again in a moment.')
  assert.equal(M.locales.zh.stateErrorBusy, 'LayerFS 正在做另一项操作，稍后再试。')
  assert.doesNotMatch(M.locales.en.stateErrorBusy, /15 seconds/i)
})

test('C1 & DECISIONS 21:12: machine/files/log/images UI copy exposes no "worker" in EN or ZH', () => {
  const noWorkerKeys = [
    'filesStartToRead',
    'roleWorkerLog',
    'tabWorkerLog',
    'workerLogOf',
    'logMachineStopped',
    'openWorkerLog',
    'imagesWorkerOutdated',
    'restartWorker',
    'restartingWorker',
    'engineStartHint',
    'worker',
  ]
  for (const lang of ['en', 'zh']) {
    for (const k of noWorkerKeys) {
      assert.doesNotMatch(M.locales[lang][k], /worker/i, `${lang}.${k} must not expose "worker"`)
    }
  }
  assert.equal(M.locales.en.tabWorkerLog, 'Machine log')
  assert.equal(M.locales.zh.tabWorkerLog, '机器日志')
  assert.equal(M.locales.en.filesStartToRead, 'Start the machine to browse files.')
  assert.equal(M.locales.zh.filesStartToRead, '启动机器后即可浏览文件。')
  // one root, one build: a worker of another build is replaced by a start with this build (never "update"/"upgrade")
  assert.equal(M.locales.en.restartWorker, 'Start with this build')
  assert.equal(M.locales.zh.restartWorker, '用此构建启动')
  assert.equal(M.locales.en.restartingWorker, 'Starting with this build')
  assert.equal(M.locales.zh.restartingWorker, '正在用此构建启动')
  for (const lang of ['en', 'zh']) assert.match(M.locales[lang].restartWorkerTitle, /Sandbox/, `${lang}: the other-build start says it closes the Sandboxes`)
  assert.equal(M.locales.en.worker, 'LayerFS version')
  assert.equal(M.locales.zh.worker, 'LayerFS 版本')
})

test('errorMessageKey maps refusal codes and transports cleanly with generic fallback', () => {
  assert.equal(M.errorMessageKey('Busy'), 'stateErrorBusy')
  assert.equal(M.errorMessageKey('Locked'), 'stateErrorBusy')
  assert.equal(M.errorMessageKey('Unavailable'), 'stateErrorUnavailable')
  assert.equal(M.errorMessageKey('CliUnavailable'), 'stateErrorCliUnavailable')
  assert.equal(M.errorMessageKey('Timeout'), 'stateErrorTimeout')
  assert.equal(M.errorMessageKey('NotFound'), 'stateErrorNotFound')
  assert.equal(M.errorMessageKey('NoSuchMachine'), 'stateErrorNotFound')
  assert.equal(M.errorMessageKey('Unsupported'), 'stateErrorUnsupported')
  assert.equal(M.errorMessageKey('Cancelled'), 'stateErrorCancelled')
  assert.equal(M.errorMessageKey('PermissionDenied'), 'stateErrorPermission')
  assert.equal(M.errorMessageKey('UnknownCode', 'unavailable'), 'stateErrorUnavailable')
  assert.equal(M.errorMessageKey('UnknownCode', 'usage-incompatible'), 'stateErrorUnsupported')
  assert.equal(M.errorMessageKey('TotallyUnknown'), 'stateLoadErrorBody')
})

test('MachineSkeleton uses localized aria-label (never hardcoded "loading")', () => {
  for (const lang of ['en', 'zh']) {
    globalThis.__machineStates = { ctx: makeCtx(lang) }
    const rootEl = M.mount(M.MachineSkeleton, {
      children: M.SkeletonBlock({ width: '60%', height: 14 }),
    })
    const status = M.elements(rootEl.tree).find((el) => el.props.role === 'status')
    assert.ok(status, `${lang}: expected role=status`)
    assert.equal(status.props['aria-label'], M.locales[lang].stateLoading)
    assert.notEqual(status.props['aria-label'], 'loading')
    const block = M.elements(rootEl.tree).find((el) => el.props['aria-hidden'] === 'true')
    assert.ok(block, `${lang}: expected aria-hidden SkeletonBlock`)
  }
})

test('MachineEmpty renders icon, title, body, and triggers optional action', () => {
  let clicked = 0
  globalThis.__machineStates = { ctx: makeCtx('zh') }
  const rootEl = M.mount(M.MachineEmpty, {
    icon: 'ICON',
    title: '没有镜像',
    body: '尚未下载任何系统镜像。',
    action: { type: 'button', props: { onClick: () => { clicked += 1 }, children: '清除筛选' } },
  })
  const txt = M.text(rootEl.tree)
  assert.match(txt, /没有镜像/)
  assert.match(txt, /尚未下载任何系统镜像/)
  const btn = M.elements(rootEl.tree).find((el) => el.type === 'button')
  assert.ok(btn, 'expected action button')
  btn.props.onClick()
  assert.equal(clicked, 1)
})

test('MachineError renders human copy, folds raw error in <details>, and triggers Retry without auto-backoff', () => {
  for (const lang of ['en', 'zh']) {
    let retries = 0
    globalThis.__machineStates = { ctx: makeCtx(lang) }
    const err = new M.HostError('Unavailable', 'machine docker is not running; start it first', 503)
    const rootEl = M.mount(M.MachineError, { error: err, onRetry: () => { retries += 1 } })
    const alert = M.elements(rootEl.tree).find((el) => el.props.role === 'alert')
    assert.ok(alert, `${lang}: expected role=alert`)
    const details = M.elements(rootEl.tree).find((el) => el.type === 'details')
    assert.ok(details, `${lang}: expected folded <details>`)
    assert.notEqual(details.props.open, true, `${lang}: <details> must start collapsed`)
    const summary = M.elements(details).find((el) => el.type === 'summary')
    assert.equal(M.text(summary), M.locales[lang].stateRawDetails)
    const code = M.elements(details).find((el) => el.type === 'code')
    assert.match(M.text(code), /Unavailable: machine docker is not running/)

    const retryBtn = M.elements(rootEl.tree).find((el) => typeof el.props.onClick === 'function')
    assert.ok(retryBtn, `${lang}: expected Retry button`)
    assert.equal(M.text(retryBtn), M.locales[lang].stateRetry)
    retryBtn.props.onClick()
    assert.equal(retries, 1)
  }
})

test('MachineDetail shows skeleton on initial load, MachineError on read failure, and MachineEmpty when missing', () => {
  // 1. Loading state (!view)
  globalThis.__machineStates = {
    ctx: makeCtx('en', {
      machinesState: { status: 'loading', data: null, error: null },
    }),
  }
  const loadingRoot = M.mount(M.MachineDetail, { name: 'docker', go: () => {} })
  const loadingTree = expandStates(loadingRoot.tree)
  const statusEl = M.elements(loadingTree).find((el) => el.props.role === 'status')
  assert.ok(statusEl, 'MachineDetail loading should render MachineSkeleton')
  assert.equal(statusEl.props['aria-label'], M.locales.en.readingMachines)

  // 2. Error state (read.status === 'error' && !view)
  let reloaded = 0
  globalThis.__machineStates = {
    ctx: makeCtx('zh', {
      machinesState: { status: 'error', data: null, error: new M.HostError('CliUnavailable', 'missing lfs', 503) },
      reload: () => { reloaded += 1 },
    }),
  }
  const errRoot = M.mount(M.MachineDetail, { name: 'docker', go: () => {} })
  const errTree = expandStates(errRoot.tree)
  const alertEl = M.elements(errTree).find((el) => el.props.role === 'alert')
  assert.ok(alertEl, 'MachineDetail error should render MachineError')
  assert.match(M.text(alertEl), new RegExp(M.locales.zh.readMachinesFailed))
  const retryEl = M.elements(alertEl).find((el) => typeof el.props.onClick === 'function')
  assert.ok(retryEl, 'MachineDetail error should include Retry button')
  retryEl.props.onClick()
  assert.equal(reloaded, 1)

  // 3. Missing machine state (!m with loaded overview)
  let wentBoard = null
  globalThis.__machineStates = {
    ctx: makeCtx('zh', {
      machinesState: { status: 'ready', data: { available: true, generatedAt: 1, machines: [] }, error: null },
    }),
  }
  const emptyRoot = M.mount(M.MachineDetail, { name: 'ghost', go: (v) => { wentBoard = v } })
  const emptyTree = expandStates(emptyRoot.tree)
  assert.match(M.text(emptyTree), /ghost/)
  assert.match(M.text(emptyTree), new RegExp(M.locales.zh.backToMachines))
  const backBtn = M.elements(emptyTree).find((el) => typeof el.props.onClick === 'function')
  backBtn.props.onClick()
  assert.deepEqual(wentBoard, { kind: 'board' })
})

test('ImagesTab loads images state and surfaces stale refusal on empty answer', async () => {
  const prevWin = globalThis.window
  const prevDoc = globalThis.document
  globalThis.window = { addEventListener: () => {}, removeEventListener: () => {} }
  globalThis.document = { visibilityState: 'visible', addEventListener: () => {}, removeEventListener: () => {} }
  try {
    let pendingResolve
    globalThis.__machineStates = {
      ctx: makeCtx('en', {
        sandboxImages: () => new Promise((r) => { pendingResolve = r }),
      }),
    }
    const rootEl = M.mount(M.ImagesTab, {
      m: { name: 'docker', kind: 'docker', state: 'stopped', capabilities: { imageStage: 1, inspect: { files: false, log: true } } },
    })
    const initialSection = M.elements(rootEl.tree).find((el) => typeof el.type === 'function' && el.type.name === 'ImagesSection')
    assert.ok(initialSection, 'ImagesTab should render ImagesSection')
    assert.equal(initialSection.props.images.loading, true, 'ImagesSection receives loading=true while reading')

    pendingResolve({
      machine: 'docker',
      stage: 1,
      mode: 'machine',
      ready: [],
      stale: { code: 'Unavailable', message: 'machine docker is not running; start it first' },
    })
    await rootEl.settle()
    const settledSection = M.elements(rootEl.tree).find((el) => typeof el.type === 'function' && el.type.name === 'ImagesSection')
    assert.equal(settledSection.props.images.loading, false)
    assert.equal(settledSection.props.images.data.stale.code, 'Unavailable')
  } finally {
    globalThis.window = prevWin
    globalThis.document = prevDoc
  }
})

test('machines.module.css defines 1.4s skeleton breathing animation and prefers-reduced-motion stop', () => {
  const cssText = readFileSync(join(root, 'src/client/machines/machines.module.css'), 'utf8')
  const idx = cssText.indexOf('/* ---------- shared empty / loading skeleton / error states ---------- */')
  assert.ok(idx !== -1, 'shared state CSS section should exist')
  const statesCss = cssText.slice(idx)
  assert.match(statesCss, /1\.4s\s+ease-in-out\s+infinite/)
  assert.match(statesCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)/)
  assert.match(statesCss, /animation:\s*none/)
  assert.doesNotMatch(statesCss, /#[0-9a-fA-F]{3,8}/, 'shared state CSS must use --dsw-alias-* semantic tokens, no hex colors')
})
