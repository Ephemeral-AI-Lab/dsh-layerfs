// Regression tests for the Machine page (overview space breakdown, tabs, and tab warnings).
// Covers: machineSpaceParts, isLowSpace (8%), machineTabs order, EN/ZH locale parity,
// MachineOverview (technical details only: Usage or the fact row, Details, nothing folded),
// MachineDetail (header second line, stopped/low-space
// banners, TabWarnings with includeMachineDown:false, Remove machine…, Start/Stop…),
// LayerFS Home naming for native, and LogPane hiding raw "Unavailable".
//   node --test test/machine-page.test.mjs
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
const out = mkdtempSync(join(root, 'lib', '.test-machine-page-'))
test.after(() => rmSync(out, { recursive: true, force: true }))

if (!globalThis.localStorage) {
  const store = new Map()
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)) },
    removeItem: (k) => { store.delete(k) },
  }
}

const stubPrimitives = {
  name: 'machine-page-stubs',
  setup(b) {
    // Allow controlling live metrics & disk space in SSR tests while still testing real SpaceViews math.
    b.onResolve({ filter: /^\.\/MachineStats\.tsx$/ }, (a) => (
      a.importer === 'stub-metrics' ? null : { path: 'stub-metrics', namespace: 'stub-ms' }
    ))
    b.onLoad({ filter: /.*/, namespace: 'stub-ms' }, () => ({
      contents: `
        export { ObservedCpuMemory, ObservedDisk, storeSizes, workerLine } from './src/client/machines/MachineStats.tsx'
        export const useMetrics = () => ({ offered: true, snapshot: globalThis.__machineSnapshot ?? { machines: {}, sandboxes: {} } })
        export const useMachineStats = () => ({ offered: true, read: globalThis.__machineStatsRead })
      `,
      loader: 'js',
      resolveDir: root,
    }))
    b.onResolve({ filter: /^\.\/SpaceViews\.tsx$/ }, (a) => (
      a.importer === 'stub-space' ? null : { path: 'stub-space', namespace: 'stub-sp' }
    ))
    b.onLoad({ filter: /.*/, namespace: 'stub-sp' }, () => ({
      contents: `
        export { SpaceBar, SpaceCell, DiskNotice, machineSpaceParts, isLowSpace, useDiskLevel, DiskWarning } from './src/client/machines/SpaceViews.tsx'
        export const useSpaceOffered = () => true
        export const useMachineSpace = () => ({
          offered: true,
          askable: true,
          read: { data: globalThis.__machineSpace ? { space: globalThis.__machineSpace, stale: globalThis.__machineSpace.stale ?? false } : null, loading: false, error: null },
          refresh: () => {},
        })
      `,
      loader: 'js',
      resolveDir: root,
    }))
    b.onResolve({ filter: /^@deepseek-ai\/.*$/ }, (a) => ({ path: `${a.path}|${a.importer}`, namespace: 'stub-dsh' }))
    b.onLoad({ filter: /.*/, namespace: 'stub-dsh' }, (a) => {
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
        Tooltip: `({ children, content }) => createElement('span', { 'data-tooltip': typeof content === 'string' ? content : undefined }, children)`,
        StateDot: `({ state, size, className }) => createElement('span', { 'data-state-dot': state, 'data-size': size, className })`,
        ConfirmDialog: `({ open, title }) => open ? createElement('div', { role: 'alertdialog', 'aria-label': title }) : null`,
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
      "export { machineTabs } from './src/client/machines/machine-tabs.ts'",
      "export { machineSpaceParts, isLowSpace } from './src/client/machines/SpaceViews.tsx'",
      "export { MachineOverview } from './src/client/machines/Overview.tsx'",
      "export { MachineDetail } from './src/client/machines/MachineDetail.tsx'",
      "export { ImagesTab } from './src/client/machines/MachineImages.tsx'",
      "export { LogPane } from './src/client/machines/LogPane.tsx'",
      "export { MachinesProvider } from './src/client/machines/context.tsx'",
      "export { sandboxTabWarnings } from './src/client/machines/TabWarnings.tsx'",
    ].join('\n'),
    resolveDir: root,
    loader: 'tsx',
  },
  outfile: join(out, 'machine-page.mjs'),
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

const M = await import(pathToFileURL(join(out, 'machine-page.mjs')).href)

function makeT(lang = 'en') {
  const dict = M.locales[lang]
  return (key, values) => {
    const raw = dict[key] ?? M.locales.en[key] ?? key
    if (!values) return raw
    return raw.replace(/\{(\w+)\}/g, (_, k) => (values[k] == null ? `{${k}}` : String(values[k])))
  }
}

function makeProviderProps({ lang = 'en', view, startups = {}, runtime = { ready: true } } = {}) {
  const t = makeT(lang)
  const fullView = { available: true, computer: { os: 'macos', name: null, arch: 'arm64' }, live: {}, notices: [], platforms: [], os: 'darwin', ...view }
  const machinesRead = { status: 'ready', data: fullView, error: null, updatedAt: Date.now() }
  const runtimeRead = { status: 'ready', data: runtime, error: null, updatedAt: Date.now() }
  const select = (val) => (fn) => (typeof fn === 'function' ? fn(val) : val)
  return {
    lang,
    t,
    doctorT: (k) => k,
    logsT: (k) => k,
    api: { call: async () => ({ status: 200, body: {} }), op: async () => ({}), onEvent: () => () => {} },
    useMachines: select(machinesRead),
    useStartups: select(startups),
    useRuntime: select(runtimeRead),
    useConnected: () => true,
    useCreations: select({}),
    metrics: {
      watch: () => () => {},
      subscribe: () => () => {},
      getSnapshot: () => globalThis.__machineSnapshot ?? { machines: {}, sandboxes: {} },
    },
    act: async () => ({ ok: true }),
    start: async () => ({ ok: true }),
    stop: async () => ({ ok: true }),
    restart: async () => ({ ok: true }),
    create: async () => ({ ok: true }),
    remove: async () => ({ ok: true }),
    refresh: () => {},
    reload: () => {},
    clearError: () => {},
    dismissNotice: () => {},
    inspect: async () => {},
    openDoctor: () => {},
    doctorRun: async () => {},
    doctorOpen: () => {},
    files: { list: async () => ({ entries: [] }), read: async () => ({}) },
    openTab: () => {},
  }
}

function makeMachine(overrides = {}) {
  return {
    name: 'lima-dev',
    platform: 'lima',
    backend: 'lima',
    state: 'ready',
    default: true,
    sandboxes: [],
    stores: [],
    supports: ['log', 'files', 'start', 'stop'],
    sandboxCount: 2,
    runningSandboxCount: 1,
    unexpectedStoppedCount: 0,
    storeCount: 3,
    cpus: 4,
    memory: 8 * 1024 ** 3,
    disk: 64 * 1024 ** 3,
    ...overrides,
  }
}

function makeSpace({ total = 64 * 1024 ** 3, free = 32 * 1024 ** 3, sandboxes = 6 * 1024 ** 3, stores = 4 * 1024 ** 3, images = 8 * 1024 ** 3, outside = 10 * 1024 ** 3, logs = 1 * 1024 ** 3, otherRuns = 1 * 1024 ** 3, other = 2 * 1024 ** 3, complete = true, stale = null } = {}) {
  return {
    machine: 'lima-dev',
    disk: { total, used: total - free, free },
    outside,
    parts: { sandboxes, stores, images, otherRuns, logs, other },
    items: [],
    complete,
    stale,
  }
}

function makeSandboxesForLima({ running = 1, broken = 0 } = {}) {
  const list = []
  for (let i = 0; i < running; i++) {
    list.push({ name: `sb-run-${i}`, machine: 'lima-dev', state: 'running', workspaceCount: 1 })
  }
  for (let i = 0; i < broken; i++) {
    list.push({
      name: `sb-broken-${i}`,
      machine: 'lima-dev',
      state: 'stopped',
      unexpectedStop: true,
      workspaceCount: 1,
    })
  }
  return list
}

const stripTags = (html) => html
  .replace(/<[^>]+>/g, ' ')
  .replace(/&#x27;|&apos;/g, "'")
  .replace(/&quot;/g, '"')
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ')
  .trim()

test('machineSpaceParts builds 5 segments cleanly and handles incomplete walk + null total', () => {
  assert.equal(M.machineSpaceParts({ disk: { total: null, used: null, free: null }, outside: null, parts: {}, items: [], stale: null }), null)
  const full = M.machineSpaceParts(makeSpace())
  assert.deepEqual(full.parts.map((p) => p.key), ['sandboxes', 'stores', 'images', 'other', 'free'])
  assert.equal(full.parts.find((p) => p.key === 'other').bytes, (10 + 1 + 1 + 2) * 1024 ** 3)

  const noOutside = M.machineSpaceParts({
    machine: 'docker',
    disk: { total: 100, used: 70, free: 30 },
    outside: null,
    parts: { sandboxes: 20, stores: null, images: 15, otherRuns: null, logs: null, other: null },
    items: [],
    complete: false,
    stale: null,
  })
  assert.equal(noOutside.parts.find((p) => p.key === 'stores').bytes, null)
  assert.equal(noOutside.parts.find((p) => p.key === 'other').bytes, null)
})

test('isLowSpace uses strict 8% free threshold and guards null inputs', () => {
  assert.equal(M.isLowSpace(null, 100), false)
  assert.equal(M.isLowSpace(5, null), false)
  assert.equal(M.isLowSpace(5, 0), false)
  assert.equal(M.isLowSpace(7.9, 100), true)
  assert.equal(M.isLowSpace(8, 100), false)
  assert.equal(M.isLowSpace(32, 100), false)
})

test('machineTabs puts Overview · Sandboxes · Images · Files · Log · Stores', () => {
  assert.deepEqual(M.machineTabs({ images: true, files: true, log: true }), ['overview', 'sandboxes', 'images', 'files', 'log', 'stores'])
  assert.deepEqual(M.machineTabs({ images: false, files: true, log: true }), ['overview', 'sandboxes', 'files', 'log', 'stores'])
  assert.deepEqual(M.machineTabs({ images: false, files: false, log: false }), ['overview', 'sandboxes', 'stores'])
})

test('Machine page locale keys match between en and zh with identical placeholders and clean copy', () => {
  const machinePageKeys = [
    'mFree', 'mFreeOf', 'mSandboxes', 'mSandboxesOne', 'mRunning', 'mStopped',
    'mDown', 'mDownOne', 'mDownEmpty', 'mLowNote',
    'mTabOverview', 'mTabSandboxes', 'mTabImages', 'mTabFiles', 'mTabLog', 'mTabStores',
    'actStart', 'actStop', 'mRemove', 'mActionsMenu',
  ]
  const placeholders = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
  for (const k of machinePageKeys) {
    assert.ok(M.locales.en[k], `missing en.${k}`)
    assert.ok(M.locales.zh[k], `missing zh.${k}`)
    assert.deepEqual(placeholders(M.locales.zh[k]), placeholders(M.locales.en[k]), `placeholder mismatch for ${k}`)
    for (const bad of [/\bworker\b/i, /\bdaemon\b/i, /\bnative\b/i, /\bunavailable\b/i]) {
      assert.doesNotMatch(M.locales.en[k], bad, `en.${k} leaks forbidden word ${bad}`)
      assert.doesNotMatch(M.locales.zh[k], bad, `zh.${k} leaks forbidden word ${bad}`)
    }
  }
  assert.equal(M.locales.en.mTabLog, 'Log')
  assert.equal(M.locales.zh.mTabLog, '日志')
})

test('MachineOverview shows technical details only: Usage (or the fact row) and Details, nothing folded', () => {
  globalThis.__machineSpace = makeSpace()
  globalThis.__machineSnapshot = { machines: {}, sandboxes: {} }
  const m = makeMachine()
  const view = {
    available: true,
    live: {},
    notices: [],
    platforms: [],
    os: 'darwin',
    layerfs: '2.0.0',
    features: { imageStage: 1, inspect: { machineFiles: true, machineLog: true, machineStats: true } },
    machines: [m],
    sandboxes: makeSandboxesForLima({ running: 1, broken: 1 }),
    stores: [{ name: 's1', machine: 'lima-dev', kind: 'sqlite' }, { name: 's2', machine: 'lima-dev', kind: 'postgres' }, { name: 's3', machine: 'other', kind: 'sqlite' }],
  }
  const overview = (lang, fallback) => renderToStaticMarkup(
    createElement(M.MachinesProvider, { props: makeProviderProps({ lang, view }) },
      createElement(M.MachineOverview, {
        m, view, live: undefined, troubled: false, notices: null, fallback, actions: null, pending: null, onDisk: () => {}, onRemove: () => {},
      }))
  )
  for (const lang of ['en', 'zh']) {
    // no machine.stats read yet: the fact row stands in for Usage
    const html = overview(lang, createElement('div', { 'data-fallback-probe': '1' }))
    const txt = stripTags(html)
    assert.ok(html.includes('data-fallback-probe="1"'))
    assert.match(html, /data-machine-details="lima-dev"/)
    assert.ok(txt.includes(M.locales[lang].details))
    // what lives on the machine is the other tabs' business: no space card, count tiles or fold
    assert.doesNotMatch(html, /<details/)
    assert.doesNotMatch(html, /data-machine-space|data-machine-on|data-machine-tech|mTile|mSpaceSeg/)
    assert.ok(!txt.includes(lang === 'en' ? 'On this machine' : '机器上的内容'))
    assert.ok(!txt.includes(lang === 'en' ? 'Technical details' : '技术细节'))
    assert.ok(!txt.includes(lang === 'en' ? 'On it' : '上面有'))
  }

  // with the sampler's read: the Usage card (memory and data disk), no fact row
  globalThis.__machineSpace = null
  const gib = 1024 ** 3
  const sampleAt = Date.now()
  globalThis.__machineSnapshot = {
    loaded: true,
    machines: {
      'lima-dev': {
        points: [{ t: sampleAt }],
        latest: {
          stats: {
            platform: 'lima',
            observedAt: sampleAt,
            worker: null,
            dataDisk: { fs: 'ext4' },
            stores: [],
            sandboxes: {},
            complete: true,
            resources: { diskTotal: 100 * gib, diskFree: 25 * gib, cpus: 4, memoryTotal: 8 * gib, memoryUsed: 2 * gib, scope: 'vm' },
          },
          at: sampleAt,
          readAt: sampleAt,
          stale: false,
        },
      },
    },
    sandboxes: {},
  }
  const usageHtml = overview('en', createElement('div', { 'data-fallback-probe': '1' }))
  assert.match(usageHtml, /data-ov-usage="lima-dev"/)
  assert.ok(!usageHtml.includes('data-fallback-probe'))
  assert.match(usageHtml, /data-ov-tile="memory"/)
  assert.match(usageHtml, /data-ov-tile="disk"/)
  // a stats-only disk read (no space walk) draws one used/free meter: 75% used
  assert.match(usageHtml, /data-ov-disk-meter="true"><span style="width:75%"/)
  // a Sandbox that stopped unexpectedly keeps the head from saying Healthy
  assert.doesNotMatch(usageHtml, /data-overview-status="healthy"/)
})

test('host Overview: a Host Workspaces column, Running here (Workspaces and machines) and a shorter Details card', () => {
  globalThis.__machineSpace = null
  const gib = 1024 ** 3
  const host = makeMachine({ name: 'macos-host', platform: 'host', backend: 'process', cpus: null, memory: null, disk: null, supports: [] })
  const docker = makeMachine({ name: 'docker', platform: 'docker', backend: 'docker', memory: null })
  const lima = makeMachine({ name: 'lima1', platform: 'lima', backend: 'lima', memory: 4 * gib })
  const call = (p) => ({ ready: true, missing: [], version: null, options: [], description: p, socket: undefined, route: null, backend: p, sqlite: null, postgresql: { store_calls: '', sandbox: false, reason: null } })
  const view = {
    available: true,
    live: {},
    notices: [],
    os: 'darwin',
    layerfs: '2.0.0',
    features: { hostMode: true, inspect: { machineStats: true } },
    platforms: [
      { ...call('host'), platform: 'host', how: 'built_in', backend: 'process', route: 'nfs', sqlite: 'host_process', postgresql: { store_calls: 'host_process', sandbox: false, reason: null } },
      { ...call('docker'), platform: 'docker', how: 'built_in' },
      { ...call('lima'), platform: 'lima', how: 'created' },
      { ...call('apple-container'), platform: 'apple-container', how: 'created' },
      { ...call('microsandbox'), platform: 'microsandbox', how: 'created', ready: false, missing: ['msb'] },
    ],
    machines: [host, docker, lima],
    sandboxes: [],
    stores: [],
  }
  const sampleAt = Date.now()
  globalThis.__machineSnapshot = {
    loaded: true,
    machines: {
      'macos-host': {
        points: [{ t: sampleAt }],
        latest: {
          stats: {
            platform: 'host', observedAt: sampleAt, worker: null, dataDisk: { fs: 'apfs' }, stores: [], sandboxes: {}, complete: true,
            resources: { diskTotal: 900 * gib, diskFree: 300 * gib, memoryTotal: 36 * gib, memoryUsed: 30 * gib, cpuBusyUsec: null, reason: 'cpu_unsupported', scope: 'host' },
          },
          at: sampleAt, readAt: sampleAt, stale: false,
        },
      },
    },
    sandboxes: {},
  }
  for (const lang of ['en', 'zh']) {
    const L = M.locales[lang]
    const html = renderToStaticMarkup(
      createElement(M.MachinesProvider, { props: makeProviderProps({ lang, view }) },
        createElement(M.MachineOverview, {
          m: host, view, live: undefined, troubled: false, notices: null, fallback: null, actions: null, pending: null, onDisk: null, onRemove: () => {}, onNewMachine: () => {},
        }))
    )
    const txt = stripTags(html)
    // Usage: the host's Workspaces first, where macOS has no processor column; nothing mounted yet
    assert.match(html, /data-cols="3"/)
    assert.ok(html.indexOf('data-ov-tile="host-workspaces"') < html.indexOf('data-ov-tile="memory"'))
    assert.doesNotMatch(html, /data-ov-tile="cpu"/)
    assert.match(html, /data-host-mounted="0"/)
    assert.ok(txt.includes(L.hoNoneMountedYet))
    // Running here: Mount a Workspace… and New machine; no host Workspace yet, so no link to the host Sandbox
    assert.match(html, /data-running-here="macos-host"/)
    assert.ok(txt.includes(L.hoMountWorkspace) && txt.includes(L.newMachine))
    assert.doesNotMatch(html, /data-open-host-sandbox/)
    assert.ok(txt.includes(L.hoNoWorkspaces))
    // the machines it runs (never the host), then the platforms that create machines and have none
    assert.match(html, /data-host-machine="docker"/)
    assert.match(html, /data-host-machine="lima1"/)
    assert.doesNotMatch(html, /data-host-machine="macos-host"/)
    assert.ok(txt.includes('4 GiB'))
    assert.match(html, /data-host-platform="apple-container" data-ready=""/)
    assert.doesNotMatch(html, /data-host-platform="lima"/)
    assert.ok(txt.includes(L.hoCanRunNone))
    assert.ok(txt.includes(L.canRunNeeds.replace('{list}', 'msb')))
    // Details: This computer, Host Workspaces (idle and writeback on one line), Store calls (one line when they match); no Machines it can run
    assert.match(html, /data-machine-details="macos-host"/)
    assert.ok(txt.includes(L.ovGroupThisComputer) && txt.includes(L.ovGroupStoreCalls))
    assert.ok(txt.includes(L.hwIdleAndWriteback.replace('{idle}', L.hwIdleValue).replace('{writeback}', L.hwWritebackNoShort)))
    assert.ok(txt.includes(L.storeCallsIn))
    // no separate SQLite and PostgreSQL lines (the merged label holds the PostgreSQL words once)
    assert.ok(!txt.includes(L.sqliteCallsIn))
    assert.equal(txt.split(L.pgCallsIn).length - 1, 1)
    assert.ok(!txt.includes(`${L.hwWriteback} ${L.hwWritebackNo}`))
    assert.ok(!txt.includes(lang === 'en' ? 'Machines it can run' : '可运行的机器'))
  }
  globalThis.__machineSnapshot = undefined
})

test('MachineDetail running vs stopped vs low-space banners, header actions, and TabWarnings', () => {
  globalThis.__machineSnapshot = undefined
  // 1. Running machine with low space (<8%) and 1 broken sandbox -> Stop…, Diagnose, Remove machine…, yellow low-space banner, red Sandboxes tab dot
  globalThis.__machineSpace = makeSpace({ total: 100 * 1024 ** 3, free: 5 * 1024 ** 3 }) // 5% < 8%
  const runningView = {
    features: { imageStage: 1, inspect: { machineFiles: true, machineLog: true, machineStats: true } },
    machines: [makeMachine({ state: 'ready', unexpectedStoppedCount: 1 })],
    sandboxes: makeSandboxesForLima({ running: 1, broken: 1 }),
    stores: [{ name: 's1', machine: 'lima-dev', kind: 'sqlite' }],
  }
  const runHtml = renderToStaticMarkup(
    createElement(M.MachinesProvider, { props: makeProviderProps({ lang: 'en', view: runningView }) },
      createElement(M.MachineDetail, { name: 'lima-dev', go: () => {} }))
  )
  const runText = stripTags(runHtml)
  // Running header shows state dot, second line, Stop…, More menu (Diagnose + Remove machine…)
  assert.doesNotMatch(runHtml, /StatusDot_dot|ui_chipDot/)
  assert.ok(runText.includes('Running'))
  assert.ok(runText.includes('free of'))
  assert.ok(runText.includes('2 Sandboxes'))
  assert.ok(runText.includes('Stop'))
  assert.ok(runText.includes('Remove machine'))
  assert.ok(runText.includes('Diagnose') || runText.includes('Run diagnostics'))
  // Low space warning banner + Images button
  assert.match(runHtml, /data-tone="warning"/)
  assert.ok(runText.includes('has only 5.4 GB free'))
  // Tabs in order: Overview · Sandboxes · Images · Files · Log · Stores
  const tabKeys = [...runHtml.matchAll(/data-key="([^"]+)"/g)].map((m) => m[1])
  assert.deepEqual(tabKeys, ['overview', 'sandboxes', 'images', 'files', 'log', 'stores'])
  assert.ok(!runText.includes('Worker log'))
  // The tab exposes the stopped count in its accessible name and hover details.
  assert.match(runHtml, /aria-label="[^"]*1 stopped unexpectedly[^"]*"/)

  // 2. Stopped machine -> Start primary, stopped banner with "Start machine", NO Sandboxes red dot even if sandboxes are stopped
  globalThis.__machineSpace = makeSpace({ total: 100 * 1024 ** 3, free: 40 * 1024 ** 3 }) // healthy free space
  const stoppedView = {
    features: { imageStage: 1, inspect: { machineFiles: true, machineLog: true, machineStats: true } },
    machines: [makeMachine({ state: 'stopped', runningSandboxCount: 0, sandboxCount: 2, unexpectedStoppedCount: 0 })],
    sandboxes: makeSandboxesForLima({ running: 0, broken: 2 }),
    stores: [],
  }
  const stopHtml = renderToStaticMarkup(
    createElement(M.MachinesProvider, { props: makeProviderProps({ lang: 'zh', view: stoppedView }) },
      createElement(M.MachineDetail, { name: 'lima-dev', go: () => {} }))
  )
  const stopText = stripTags(stopHtml)
  assert.ok(stopText.includes('lima-dev 已停止。上面的 2 个 Sandbox 暂时用不了，它们的文件都还在磁盘上。'))
  assert.ok(stopText.includes('启动机器'))
  assert.ok(stopText.includes('移除机器'))
  assert.ok(!stopText.includes('Worker 日志'))
  // includeMachineDown: false -> no red dot warning on Sandboxes tab when machine is stopped
  assert.doesNotMatch(stopHtml, /machines_tabWarnMark/)
})

// native is a machine, not the LayerFS home
test('MachineDetail renders native machine cleanly and replaces raw Unavailable in LogPane', () => {
  globalThis.__machineSpace = makeSpace()
  const nativeView = {
    features: { imageStage: 1, inspect: { machineFiles: true, machineLog: true, machineStats: true } },
    machines: [makeMachine({ name: 'native', platform: 'native', backend: 'native', state: 'ready', cpus: null, memory: null, disk: null })],
    sandboxes: [],
    stores: [],
  }
  for (const lang of ['en', 'zh']) {
    const html = renderToStaticMarkup(
      createElement(M.MachinesProvider, { props: makeProviderProps({ lang, view: nativeView }) },
        createElement(M.MachineDetail, { name: 'native', go: () => {} }),
        createElement(M.LogPane, { kind: 'machine', name: 'native', label: 'native' }))
    )
    const headMatch = /<header[^>]*>[\s\S]*?<\/header>/.exec(html)
    assert.ok(headMatch, `${lang} header rendered`)
    const headText = stripTags(headMatch[0])
    assert.ok(headText.includes('native'), `${lang} header should show native`)
    const text = stripTags(html)
    assert.doesNotMatch(text, /\bUnavailable\b/, `${lang} must not leak raw Unavailable`)
  }
})
