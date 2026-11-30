// Unit tests for SandboxDetail persistent header across states/tabs,
// tab labels without "Daemon", running SandboxOverview (Workspaces + Space +
// Technical details), StoragePage sandbox breadcrumb, and EN/ZH locale parity.
//   node --test test/sandbox-detail-ui.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-sandbox-detail-ui-'))

const stubPrimitives = {
  name: 'stub-primitives',
  setup(b) {
    b.onResolve({ filter: /^\.\/MachineStats\.tsx$/ }, (a) => (a.importer.endsWith('SandboxOverview.tsx') ? { path: 'stub-metrics', namespace: 'stub-ms' } : null))
    b.onLoad({ filter: /.*/, namespace: 'stub-ms' }, () => ({
      contents: `export const useMetrics = () => ({ offered: true, snapshot: globalThis.__sandboxSnapshot })`,
      loader: 'js',
    }))
    b.onResolve({ filter: /^\.\/SpaceViews\.tsx$/ }, (a) => (a.importer.endsWith('SandboxOverview.tsx') ? { path: 'stub-space', namespace: 'stub-sp' } : null))
    b.onLoad({ filter: /.*/, namespace: 'stub-sp' }, () => ({
      contents: `export const useMachineSpace = () => ({ offered: true, askable: true, read: { data: globalThis.__machineSpace, loading: false, error: null }, refresh: () => {} })`,
      loader: 'js',
    }))
    b.onResolve({ filter: /^@deepseek-ai\/.*$/ }, (a) => ({ path: `${a.path}|${a.importer}`, namespace: 'stub' }))
    b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => {
      const [spec, importer] = a.path.split('|')
      const text = readFileSync(importer, 'utf8')
      const names = new Set()
      const quoted = spec.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
      for (const m of text.matchAll(new RegExp(`import\\s+(type\\s+)?([^'";]*?)\\s+from\\s+['"]${quoted}['"]`, 'g'))) {
        if (m[1]) continue
        const braces = /\{([^}]*)\}/.exec(m[2])
        for (const part of braces ? braces[1].split(',') : []) {
          const w = part.trim()
          if (!w || w.startsWith('type ')) continue
          names.add(w.split(/\s+as\s+/)[0].trim())
        }
      }
      const rich = {
        Button: `({ children, onClick, disabled, variant, 'aria-label': al, title }) => createElement('button', { type: 'button', 'data-variant': variant, disabled: !!disabled, 'aria-label': al, title }, children)`,
        Menu: `({ anchor, children }) => createElement('div', { 'data-menu': '1' }, anchor, typeof children === 'function' ? children(() => {}) : children)`,
        MenuItemButton: `({ children, danger, disabled }) => createElement('div', { role: 'menuitem', 'data-danger': danger ? '1' : undefined, 'aria-disabled': disabled ? 'true' : undefined }, children)`,
        Modal: `({ children, title }) => createElement('div', { role: 'dialog', 'aria-label': title }, children)`,
        Tooltip: `({ children }) => createElement('span', null, children)`,
        StateDot: `({ state, size, className }) => createElement('span', { 'data-state-dot': state, 'data-size': size, className })`,
      }
      const lines = [
        `import { createElement } from 'react'`,
        `const fallback = ({ children }) => createElement('span', null, children)`,
        `export default fallback`,
        ...[...names].map((n) => `export const ${n} = ${rich[n] ?? 'fallback'}`),
      ]
      return { contents: lines.join('\n'), loader: 'js' }
    })
  },
}

await build({
  absWorkingDir: root,
  stdin: {
    contents: [
      "export { locales } from './src/client/machines/locale.ts'",
      "export { SandboxHeader } from './src/client/machines/SandboxHeader.tsx'",
      "export { SandboxOverview } from './src/client/machines/SandboxOverview.tsx'",
      "export { SandboxDetail } from './src/client/machines/SandboxDetail.tsx'",
      "export { MachinesProvider } from './src/client/machines/context.tsx'",
      "export { cachedAnswer } from './src/client/ui/use-query.ts'",
    ].join('\n'),
    resolveDir: root,
    loader: 'tsx',
  },
  outfile: join(out, 'sandbox-detail.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  external: ['react', 'react-dom', 'react/jsx-runtime'],
  jsx: 'automatic',
  loader: { '.module.css': 'local-css', '.css': 'css' },
  logLevel: 'error',
  plugins: [stubPrimitives],
})

const M = await import(pathToFileURL(join(out, 'sandbox-detail.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))

function makeCtx(lang = 'en', opts = {}) {
  const machinesData = {
    status: 'ready',
    data: {
      available: true,
      features: {
        imageStage: 1,
        inspect: { sandboxLog: true, files: true, machineStats: true, space: true },
      },
      machines: [
        { name: 'native', platform: 'native', backend: 'native', state: opts.machineState ?? 'ready', arch: 'x86_64' },
      ],
      sandboxes: [
        {
          name: 'dev-box',
          machine: 'native',
          project: 'alpha',
          state: opts.sandboxState ?? 'ready',
          live: opts.live ?? true,
          workspaces: 2,
          op: opts.op ?? null,
        },
      ],
    },
    error: null,
  }
  const snapshot = {
    loaded: true,
    now: 1_700_000_060_000,
    tick: 15_000,
    machines: {
      native: {
        points: [[1_700_000_060_000, 0, null]],
        latest: {
          at: 1_700_000_060_000,
          stats: {
            resources: { cpus: 8, memoryUsed: 1024 ** 3, memoryTotal: 16 * 1024 ** 3 },
            sandboxes: {
              items: [
                {
                  name: 'dev-box',
                  state: 'ready',
                  usage: { cpuUsec: 300_000, memoryCurrent: 256 * 1024 * 1024, memoryPeak: 512 * 1024 * 1024, pids: 4 },
                },
              ],
            },
          },
        },
      },
    },
    sandboxes: {
      'dev-box': {
        machine: 'native',
        cpus: 8,
        closedAt: null,
        points: [
          {
            seq: 1,
            t: 1_700_000_050_000,
            values: { observedAt: 1_700_000_050_000, state: 'ready', usage: { cpuUsec: 0, memoryCurrent: 256 * 1024 * 1024, memoryPeak: 256 * 1024 * 1024, pids: 4 } },
          },
          {
            seq: 2,
            t: 1_700_000_060_000,
            values: { observedAt: 1_700_000_060_000, state: 'ready', usage: { cpuUsec: 4_000_000, memoryCurrent: 256 * 1024 * 1024, memoryPeak: 512 * 1024 * 1024, pids: 4 } },
          },
        ],
      },
    },
  }
  globalThis.__sandboxSnapshot = snapshot
  globalThis.__machineSpace = {
    space: {
      sandboxes: [
        {
          name: 'dev-box',
          bytes: 512 * 1024 * 1024,
          overlays: 128 * 1024 * 1024,
          writes: 200 * 1024 * 1024,
          home: 56 * 1024 * 1024,
          runtime: 100 * 1024 * 1024,
          log: 28 * 1024 * 1024,
        },
      ],
    },
  }
  const t = (key, params) => {
    let s = M.locales[lang][key]
    if (params) for (const [k, v] of Object.entries(params)) s = s.split(`{${k}}`).join(String(v))
    return s
  }
  return {
    t,
    tw: (w) => (w?.key ? t(w.key, w.params) : String(w ?? '')),
    stateWord: (x) => x.raw ?? t(x.key),
    refusal: {
      copy: 'Copy',
      copied: 'Copied',
      details: 'Details',
      raw: '{text}',
      hint: {},
    },
    kind: () => 'Native',
    api: {
      call: async () => ({}),
      op: async () => ({}),
      onEvent: () => () => {},
    },
    doctorT: (k) => k,
    useMachines: (sel) => sel(machinesData),
    useStartups: (sel) => sel({}),
    useRuntime: (sel) => sel({}),
    useConnected: () => true,
    useCreations: (sel) => sel({}),
    metrics: { watch: () => undefined, subscribe: () => () => {}, getSnapshot: () => snapshot },
    act: async () => {},
    recheck: async () => {},
    closeSandbox: async () => ({}),
    createSandbox: async () => {},
    projects: async () => [],
    openStorageTab: () => {},
    sandboxActivity: async () => [],
    cancelInspect: () => {},
  }
}

function baseInfo(overrides = {}) {
  return {
    name: 'dev-box',
    id: 'sb-1234567890',
    machine: 'native',
    platform: 'native',
    backend: 'native',
    project: 'alpha',
    route: 'overlayfs',
    created: 1_700_000_000,
    state: 'ready',
    workspaceCapacity: 4,
    daemon: { pid: 4321, startedAt: 1_700_000_010_000 },
    daemonCapacity: { admission: { pool_vacant: 3, pool_running: 1, reserved_vacant: 1, reserved_running: 0 } },
    workspaces: [
      { ws: 'dev-box:ws-1', name: 'ws-1', branch: 'main', path: '/tmp/ws/1', overlayBytes: 12 * 1024 * 1024, dirty: { inodes: 1, entries: 0 }, running: [{ execId: 'e1', started: Date.now() - 30_000, tag: null, program: 'npm test' }] },
      { ws: 'dev-box:ws-2', name: 'ws-2', branch: 'feat/demo', path: '/tmp/ws/2', overlayBytes: 0, dirty: { inodes: 0, entries: 0 }, running: [] },
    ],
    ...overrides,
  }
}

function render(node, lang = 'en', opts = {}) {
  return renderToStaticMarkup(createElement(M.MachinesProvider, { props: makeCtx(lang, opts) }, node))
}

test('Sandbox detail locale keys match EN/ZH placeholders and remove Daemon from UI text', () => {
  const detailKeys = [
    'tabDaemonLog', 'openDaemonLog', 'daemonLogOf', 'filesLogInSandbox', 'roleLog',
    'onBranch', 'metaCreated', 'secWorkspaces', 'secSpace', 'secTech',
    'spaceChanges', 'spaceOwn', 'spaceRuntime',
    'actOpenTerminal', 'actMount', 'actDiagnose', 'actCopyName', 'actDelete', 'actContinue', 'actStartMachine',
    'sbActionsMenu', 'sbWorkspaceMount', 'sbWorkspaceTerminal', 'sbWorkspaceFiles',
    'changesOne', 'changesN', 'changesNone', 'doingBusy', 'sbMountDisabledStopped', 'sbMountDisabledFull',
    'sbWsColName', 'sbWsUncommitted', 'sbTechPid', 'sbTechStarted', 'sbTechSlots', 'sbTechSlotsValue',
    'sbControlProcessEnded', 'sbProcessNotObserved', 'sbNoWorkspacesBody', 'sbSpaceUnknown',
  ]
  const vars = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
  for (const k of detailKeys) {
    assert.ok(M.locales.en[k], `missing en key ${k}`)
    assert.ok(M.locales.zh[k], `missing zh key ${k}`)
    assert.deepEqual(vars(M.locales.en[k]), vars(M.locales.zh[k]), `placeholders mismatch for ${k}`)
    assert.doesNotMatch(M.locales.en[k], /\bdaemon\b/i, `en.${k} must not contain Daemon`)
    assert.doesNotMatch(M.locales.zh[k], /\bdaemon\b/i, `zh.${k} must not contain Daemon`)
  }
  assert.equal(M.locales.en.tabDaemonLog, 'Logs')
  assert.equal(M.locales.zh.tabDaemonLog, '日志')
})

test('SandboxHeader renders state-appropriate actions, danger icon on stopped, and restricted menu when creating/deleting', () => {
  const baseProps = {
    name: 'dev-box',
    machine: 'native',
    machineTitle: 'LayerFS Home (Native)',
    parent: { name: 'native', platform: 'native', backend: 'native', state: 'ready', arch: 'x86_64' },
    info: baseInfo(),
    listed: { name: 'dev-box', machine: 'native', project: 'alpha', state: 'ready', live: true, workspaces: 2 },
    closing: { busy: false, error: null, unknown: null, close: async () => true, forceAllowed: false, uncertain: false },
    onOpenTerminals: () => {},
    onMachine: () => {},
    onDeleted: () => {},
  }

  const runningHtml = render(createElement(M.SandboxHeader, { ...baseProps, uiState: 'running' }))
  assert.match(runningHtml, /<h1[^>]*>dev-box<\/h1>/)
  // one line: the machine, how it runs, what it holds, how long it has been up
  assert.match(runningHtml, /LayerFS Home \(Native\)/)
  assert.match(runningHtml, />2 Workspaces</)
  assert.match(runningHtml, />up [^<]+</)
  assert.doesNotMatch(runningHtml, /branches main/)
  assert.match(runningHtml, /Open terminal/)
  assert.match(runningHtml, /Diagnose/)
  assert.match(runningHtml, /Copy name/)
  assert.match(runningHtml, /Delete…/)
  assert.doesNotMatch(runningHtml, /data-tone="danger"/)

  const stoppedHtml = render(createElement(M.SandboxHeader, { ...baseProps, uiState: 'stopped' }), 'zh')
  assert.match(stoppedHtml, /data-tone="danger"/)
  assert.match(stoppedHtml, /在新 Sandbox 中继续/)
  assert.match(stoppedHtml, /诊断/)
  assert.match(stoppedHtml, /复制名称/)
  assert.match(stoppedHtml, /删除…/)

  const downHtml = render(createElement(M.SandboxHeader, {
    ...baseProps,
    machine: 'lima1',
    machineTitle: 'lima1 (Lima)',
    parent: { name: 'lima1', platform: 'lima', backend: 'lima', state: 'stopped', cpus: 4, memory: 4096, disk: 20480, stores: [], sandboxes: [] },
    uiState: 'machineDown',
  }), 'zh')
  assert.match(downHtml, /启动机器/)

  for (const state of ['creating', 'deleting']) {
    const html = render(createElement(M.SandboxHeader, { ...baseProps, uiState: state }))
    assert.doesNotMatch(html, /Open terminal|Continue in a new Sandbox|Start machine/)
    assert.doesNotMatch(html, /Diagnose|Delete…/)
    assert.match(html, /Copy name/)
  }
})

test('SandboxDetail opens on the TabBar (controls at its end), the head opens Overview, and uses Overview/Workspaces/Files/Logs tabs', () => {
  const html = render(createElement(M.SandboxDetail, { machine: 'native', name: 'dev-box', go: () => {} }))
  const headerPos = html.indexOf('data-sandbox-header="dev-box"')
  const tabsPos = html.indexOf('role="tablist"')
  const controlsPos = html.indexOf('data-sandbox-controls="dev-box"')
  assert.ok(tabsPos >= 0 && headerPos > tabsPos, 'the head sits under the TabBar, in the Overview tab')
  assert.ok(controlsPos > tabsPos && controlsPos < headerPos, 'state and actions sit at the TabBar\'s end')
  assert.match(html, />Overview</)
  assert.match(html, />Workspaces</)
  assert.match(html, />Files</)
  assert.match(html, />Logs</)
  assert.doesNotMatch(html, />Daemon log</)
})

test('SandboxOverview (running) is the Machine page shape: Usage, Store daemons with the control process, and Details', () => {
  const html = render(createElement(M.SandboxOverview, {
    name: 'dev-box',
    machine: 'native',
    uiState: 'running',
    info: baseInfo({
      workspaces: [
        { ws: 'dev-box:ws-1', name: 'ws-1', project: 'shop/alpha', branch: 'main', path: '/tmp/ws/1', overlayBytes: 12 * 1024 * 1024, dirty: { inodes: 1, entries: 0 }, running: [{ execId: 'e1', started: Date.now() - 30_000, tag: null, program: 'npm test' }] },
        { ws: 'dev-box:ws-2', name: 'ws-2', project: 'shop/beta', branch: 'feat/demo', path: '/tmp/ws/2', overlayBytes: 0, dirty: { inodes: 0, entries: 0 }, running: [] },
      ],
      daemons: [
        { store: 'shop', workspaces: 2, started: true, mounted: 2, ended: false, message: null },
        { store: 'old', workspaces: 3, started: true, mounted: 3, ended: true, message: 'stopped after its last Workspace left' },
      ],
      daemonCapacity: { admission: { pool_vacant: 3, pool_running: 1, reserved_vacant: 1, reserved_running: 0 }, retained: { count: 0 } },
    }),
    loading: false,
    fallback: null,
    onWorkspaces: () => {},
    onOpenFiles: () => {},
    onChanged: () => {},
    onOpenLog: () => {},
    hasFiles: true,
  }))
  // Usage: Workspaces of its capacity, uncommitted files, space with its parts and the live figures
  assert.match(html, /data-ov-usage="dev-box"/)
  // records layout 4: the limit is per Store daemon (shop holds its 2): the count stands alone, the meter is the fullest daemon's,
  // and Mount stays on (daemon slots are free for another Store)
  assert.match(html, /Workspaces · 2 · up to 4 per Store/)
  assert.match(html, /aria-valuenow="100"/)
  assert.doesNotMatch(html, /<button type="button" data-variant="outline" disabled="">Mount a Workspace/)
  assert.match(html, /1 running a command/)
  assert.match(html, /npm test/)
  assert.match(html, /in ws-1/)
  assert.match(html, /data-sandbox-disk="dev-box"/)
  assert.match(html, /512 MiB/)
  for (const part of ['changes', 'files', 'runtime']) assert.match(html, new RegExp(`data-part="${part}"`))
  assert.match(html, /Changes &amp; write layer/)
  assert.match(html, /data-sandbox-perf/)
  assert.match(html, /Memory 256 MiB/)
  assert.match(html, /CPU 0\.4 \/ 8/)
  // Store daemons: one row per Store, an ended one counts nothing, then the control process and its slots
  assert.match(html, /data-store-daemons="dev-box"/)
  assert.match(html, /data-daemon="shop" data-daemon-state="running"/)
  assert.match(html, /data-daemon="old" data-daemon-state="ended"/)
  assert.match(html, /2 mounted/)
  assert.doesNotMatch(html, /3 mounted/)
  assert.match(html, /ws-1, ws-2/)
  assert.match(html, /stopped after its last Workspace left/)
  assert.match(html, /Control process/)
  assert.match(html, /pid 4321/)
  assert.match(html, /1 of 5 in use/)
  assert.match(html, /no refused calls/)
  assert.match(html, /Open log/)
  // Details: always open, no folded Technical details
  assert.match(html, /data-sandbox-tech/)
  assert.doesNotMatch(html, /<details/)
  assert.doesNotMatch(html, /Technical details/)
  assert.match(html, /Mount a Workspace…/)
  assert.match(html, /overlayfs/)
  assert.match(html, /sb-1234567890/)
  assert.match(html, /shop\/alpha · main/)
  assert.match(html, /shop\/beta · feat\/demo/)
})

test('StoragePage crumbsOf maps sandbox:<machine>/<name> directly under non-navigable Sandboxes crumb when no Sandboxes section exists', () => {
  const src = readFileSync(join(root, 'src/client/storage/StoragePage.tsx'), 'utf8')
  const match = src.match(/if \(id\.startsWith\('sandbox:'\)\) \{[\s\S]*?\n\s{4}\}/)
  assert.ok(match, 'crumbsOf sandbox branch exists')
  assert.doesNotMatch(match[0], /machineCrumb\(/, 'sandbox breadcrumb must not include machine crumb')
  assert.doesNotMatch(match[0], /setSection\(['"]machines['"]\)/, 'sandbox breadcrumb must not route to machines')
  assert.match(match[0], /jumpSandboxes/, 'sandbox breadcrumb must use Sandboxes section label')
  const navSrc = readFileSync(join(root, 'src/client/storage/Nav.tsx'), 'utf8')
  assert.match(navSrc, /c\.go \? <button[^>]*>\{body\}<\/button> : <span[^>]*>\{body\}<\/span>/)
})

test('SandboxHeader keeps listed branches when detail is null, and SandboxOverview uses shared error/skeleton states without empty lie', () => {
  const headerHtml = render(createElement(M.SandboxHeader, {
    name: 'dev-box',
    machine: 'lima1',
    machineTitle: 'lima1 (Lima)',
    parent: { name: 'lima1', platform: 'lima', backend: 'lima', state: 'ready', cpus: 4, memory: 4096, disk: 20480, stores: [], sandboxes: [] },
    info: null,
    listed: { name: 'dev-box', machine: 'lima1', project: 'alpha', state: 'ready', live: true, workspaces: 2, branches: ['draft', 'build'] },
    uiState: 'running',
    closing: { busy: false, error: null, unknown: null, close: async () => true, forceAllowed: false, uncertain: false },
    onOpenTerminals: () => {},
    onMachine: () => {},
    onDeleted: () => {},
  }), 'zh')
  assert.match(headerHtml, /2 个工作区/)

  const errHtml = render(createElement(M.SandboxOverview, {
    name: 'dev-box',
    machine: 'native',
    uiState: 'running',
    info: null,
    listedWorkspaces: 2,
    loading: false,
    error: { code: 'Busy', message: 'review refusal' },
    onRetry: () => {},
    fallback: null,
    onWorkspaces: () => {},
    onOpenFiles: () => {},
    onChanged: () => {},
    hasFiles: true,
  }))
  assert.match(errHtml, /2 mounted/)
  assert.match(errHtml, /role="alert"/)
  assert.match(errHtml, /Busy: review refusal/)
  assert.match(errHtml, /Try again/)
  assert.doesNotMatch(errHtml, /No Workspaces mounted yet/)

  const skHtml = render(createElement(M.SandboxOverview, {
    name: 'dev-box',
    machine: 'native',
    uiState: 'running',
    info: null,
    listedWorkspaces: 2,
    loading: true,
    error: null,
    fallback: null,
    onWorkspaces: () => {},
    onOpenFiles: () => {},
    onChanged: () => {},
    hasFiles: true,
  }))
  assert.match(skHtml, /role="status"/)
  assert.doesNotMatch(skHtml, /No Workspaces mounted yet/)
})
