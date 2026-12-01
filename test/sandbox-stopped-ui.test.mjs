// Unit tests for stopped Sandbox (SandboxStopped summary panel, banners,
// Workspaces/Files/Log states) and machine-stopped Sandbox (machineDown
// WorkspacesCard synthesis + banner + Workspaces empty state) in EN and ZH.
//   node --test test/sandbox-stopped-ui.test.mjs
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
const out = mkdtempSync(join(root, 'lib', '.test-sandbox-stopped-ui-'))

const stubPlugin = {
  name: 'stub-sandbox-stopped',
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
    b.onLoad({ filter: /src\/client\/machines\/Sandboxes\.tsx$/, namespace: 'file' }, (a) => {
      const text = readFileSync(a.path, 'utf8').replace(
        /export function useMachineSandboxSpace[\s\S]*?\n\}\n/,
        `export function useMachineSandboxSpace() { return { data: globalThis.__sandboxSpace, loading: false, error: null, reload: () => {} } }\n`,
      )
      return { contents: text, loader: 'tsx', resolveDir: join(root, 'src/client/machines') }
    })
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
      "export { SandboxStopped } from './src/client/machines/SandboxStopped.tsx'",
      "export { SandboxOverview } from './src/client/machines/SandboxOverview.tsx'",
      "export { SandboxDetail } from './src/client/machines/SandboxDetail.tsx'",
      "export { SandboxTerminals } from './src/client/machines/SandboxTerminals.tsx'",
      "export { InspectFiles } from './src/client/machines/InspectFiles.tsx'",
      "export { LogPane } from './src/client/machines/LogPane.tsx'",
      "export { deleteSandboxPlan } from './src/client/machines/DeleteSandbox.tsx'",
      "export { sandboxSpaceCell } from './src/client/machines/model.ts'",
      "export { MachinesProvider } from './src/client/machines/context.tsx'",
      "export { writeDetailTab } from './src/client/storage/tabs.ts'",
    ].join('\n'),
    resolveDir: root,
    loader: 'tsx',
  },
  outfile: join(out, 'sandbox-stopped.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  external: ['react', 'react-dom', 'react/jsx-runtime'],
  jsx: 'automatic',
  loader: { '.module.css': 'local-css', '.css': 'css' },
  logLevel: 'error',
  plugins: [stubPlugin],
})

const M = await import(pathToFileURL(join(out, 'sandbox-stopped.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))

function stripDetails(html) {
  return html.replace(/<details\b[\s\S]*?<\/details>/g, '')
}

function makeCtx(lang = 'en', opts = {}) {
  const machineState = opts.machineState ?? 'ready'
  const sandboxState = opts.sandboxState ?? 'ready'
  const live = opts.live ?? false
  const branches = opts.branches ?? ['main']
  const machinesData = {
    status: 'ready',
    data: {
      available: true,
      features: {
        imageStage: 1,
        machineSpace: true,
        inspect: { sandboxLog: true, files: true, machineStats: true, space: true },
      },
      machines: [
        { name: 'lima1', platform: 'lima', backend: 'lima', state: machineState, arch: 'aarch64' },
      ],
      sandboxes: [
        {
          name: 'agent-box',
          machine: 'lima1',
          project: 'alpha',
          state: sandboxState,
          live,
          workspaces: opts.listedWorkspaces ?? 2,
          branches,
          op: opts.op ?? null,
          blockedBy: machineState === 'stopped' ? { machine: 'lima1', reason: 'stopped' } : undefined,
        },
      ],
    },
    error: null,
  }
  const now = Date.now()
  const closedAt = opts.closedAt !== undefined ? opts.closedAt : now - 2 * 3600_000
  const snapshot = {
    loaded: true,
    now,
    tick: 15_000,
    machines: {
      lima1: {
        state: machineState,
        points: [],
        latest: null,
      },
    },
    sandboxes: {
      'agent-box': {
        machine: 'lima1',
        cpus: 4,
        closedAt,
        points: [],
      },
    },
  }
  globalThis.__sandboxSnapshot = snapshot
  const defaultSpace = {
    space: {
      sandboxes: [
        {
          name: 'agent-box',
          bytes: 1_200_000_000,
          overlays: 184 * 1024 * 1024,
          writes: 800 * 1024 * 1024,
          home: 100 * 1024 * 1024,
          runtime: 100 * 1024 * 1024,
          log: 16 * 1024 * 1024,
        },
      ],
    },
    stale: opts.stale ?? false,
  }
  globalThis.__machineSpace = opts.space !== undefined ? opts.space : defaultSpace
  globalThis.__sandboxSpace = opts.sandboxSpace !== undefined ? opts.sandboxSpace : {
    machine: 'lima1',
    sandboxes: defaultSpace.space.sandboxes,
    observedAt: now,
    stale: opts.stale ?? false,
  }
  const t = (key, params) => {
    let s = M.locales[lang][key]
    if (!s) throw new Error(`Missing locale key ${lang}.${key}`)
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
    kind: () => 'Lima',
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
    sandboxSpace: async () => globalThis.__sandboxSpace,
    cancelInspect: () => {},
  }
}

function render(node, lang = 'en', opts = {}) {
  return renderToStaticMarkup(createElement(M.MachinesProvider, { props: makeCtx(lang, opts) }, node))
}

test('stopped Sandbox locale keys match EN/ZH placeholders and avoid forbidden jargon', () => {
  const stoppedKeys = [
    'spTitle', 'spWhat', 'spWhatNoTime', 'spSafe', 'spCommitted', 'spCommittedMany', 'spCommittedNone',
    'spUncommitted', 'spUncommittedOne', 'spUncommittedSize', 'spUncommittedNoSize', 'spUncommittedNoSizeOne',
    'spNext', 'spStep1', 'spStep2', 'spStep2Many', 'spStep2NoBranch', 'spStep3', 'spStep3NoSize', 'spNoRestart',
    'actViewLeft', 'actWhy', 'stoppedLine', 'machineDownLine',
    'sbovDownTitle', 'sbovDownBody', 'sbovViewMachine',
    'termStoppedEmpty', 'termMachineDownEmpty', 'filesLeftNote', 'filesStoppedNoWorkspaces',
    'logStoppedEnd',
  ]
  const vars = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
  for (const k of stoppedKeys) {
    assert.ok(M.locales.en[k], `missing en.${k}`)
    assert.ok(M.locales.zh[k], `missing zh.${k}`)
    assert.deepEqual(vars(M.locales.en[k]), vars(M.locales.zh[k]), `placeholders mismatch on ${k}`)
    assert.doesNotMatch(M.locales.en[k], /\b(daemon|worker|unavailable)\b/i, `en.${k} contains forbidden jargon`)
    assert.doesNotMatch(M.locales.zh[k], /\b(daemon|worker|unavailable)\b/i, `zh.${k} contains forbidden jargon`)
  }
  assert.equal(M.locales.en.changesNone, 'Clean')
  assert.equal(M.locales.zh.changesNone, '无改动')
  assert.ok(M.locales.en.delForce && M.locales.zh.delForce)
})

test('SandboxStopped renders summary panel via sandboxSpaceCell, omits unavailable/stale values without —, and avoids feeding empty info to DeleteSandboxPlan', () => {
  const sandboxSpace = {
    machine: 'lima1',
    sandboxes: [{ name: 'agent-box', bytes: 1_200_000_000, overlays: 184 * 1024 * 1024, writes: 900_000_000, home: 100_000_000, runtime: 16_000_000, log: 0 }],
    observedAt: Date.now(),
    stale: false,
  }
  const zhHtml = render(createElement(M.SandboxStopped, {
    name: 'agent-box',
    machine: 'lima1',
    machineTitle: 'lima1 (Lima)',
    info: { name: 'agent-box', machine: 'lima1', platform: 'lima', backend: 'lima', state: 'ready', route: 'fuse', created: 0, workspaces: [], daemon: { pid: null, startedAt: null } },
    endedAt: Date.now() - 2 * 3600_000,
    branches: ['feat/api'],
    hasLog: true,
    onViewFiles: () => {},
    onOpenLog: () => {},
  }), 'zh', { sandboxSpace })

  assert.match(zhHtml, /agent-box 意外停止/)
  assert.match(zhHtml, /lima1 \(Lima\).*2 小时前意外结束了/)
  assert.match(zhHtml, /数据还在吗/)
  assert.match(zhHtml, /已提交的内容都在：在分支 feat\/api 上，和这个 Sandbox 无关/)
  assert.match(zhHtml, /184 MiB/)
  assert.match(zhHtml, /查看留下的文件/)
  assert.match(zhHtml, /在新 Sandbox 中继续/)
  assert.match(zhHtml, /删除…/)
  assert.match(zhHtml, /为什么停了：看日志/)
  assert.doesNotMatch(zhHtml, /—/)
  assert.doesNotMatch(zhHtml, /Daemon|Unavailable|worker/i)

  const staleSandboxSpace = {
    machine: 'lima1',
    sandboxes: [{ name: 'agent-box', bytes: 500_000_000, overlays: 3_000_000, writes: 497_000_000, home: 0, runtime: 0, log: 0 }],
    observedAt: Date.now(),
    stale: { at: 1000, code: 'Unavailable', message: 'machine stopped' },
  }
  const noDataHtml = render(createElement(M.SandboxStopped, {
    name: 'agent-box',
    machine: 'lima1',
    machineTitle: 'lima1 (Lima)',
    info: null,
    endedAt: null,
    branches: null,
    hasLog: false,
    onViewFiles: () => {},
  }), 'en', { sandboxSpace: staleSandboxSpace })
  assert.match(noDataHtml, /Its process on lima1 \(Lima\) ended unexpectedly;/)
  assert.match(noDataHtml, /Committed project history is safe;/)
  assert.match(noDataHtml, /Create a new Sandbox and mount a branch as its Workspace/)
  assert.match(noDataHtml, /When you are done, delete agent-box\./)
  assert.doesNotMatch(noDataHtml, /to free/)
  assert.doesNotMatch(noDataHtml, /Uncommitted changes/)
  assert.doesNotMatch(noDataHtml, /Why it stopped/)
  assert.doesNotMatch(noDataHtml, /—/)

  // Verify delete plan when stopped Sandbox has unreadable workspaces (no empty info passed) + positive overlay
  const plan = M.deleteSandboxPlan({
    sandbox: { name: 'agent-box', state: 'ready', live: false, workspaces: 1, branches: ['feat/api'] },
    machine: { name: 'lima1', state: 'ready' },
    space: M.sandboxSpaceCell(sandboxSpace, 'agent-box', 'ready'),
    info: null,
  })
  assert.equal(plan.requireName, true)
  assert.ok(!plan.lose.some((item) => item.none))
  assert.equal(plan.lose[0]?.words.key, 'delLoseChangesUnknown')
})

test('SandboxOverview renders SandboxStopped for stopped, removing StoppedDaemonCard and UsageLine, and renders synthesized branches for machineDown', () => {
  const stoppedHtml = render(createElement(M.SandboxOverview, {
    name: 'agent-box',
    machine: 'lima1',
    machineTitle: 'lima1 (Lima)',
    uiState: 'stopped',
    info: { name: 'agent-box', machine: 'lima1', platform: 'lima', backend: 'lima', state: 'ready', route: 'fuse', created: 0, workspaces: [], daemon: { pid: null, startedAt: null } },
    listed: { name: 'agent-box', machine: 'lima1', project: 'alpha', state: 'ready', live: false, workspaces: 2, branches: ['main', 'feat/x'] },
    loading: false,
    onWorkspaces: () => {},
    onOpenFiles: () => {},
    onChanged: () => {},
    onOpenLog: () => {},
    hasFiles: true,
    hasLog: true,
  }), 'en')
  assert.match(stoppedHtml, /data-sandbox-stopped="agent-box"/)
  assert.match(stoppedHtml, /branches main, feat\/x/)
  assert.match(stoppedHtml, /data-sandbox-disk="agent-box"/)
  assert.match(stoppedHtml, /data-sandbox-tech/)
  assert.doesNotMatch(stoppedHtml, /data-sandbox-daemon/)
  assert.doesNotMatch(stoppedHtml, /data-store-daemons/, 'a stopped Sandbox runs no Store daemon: no card')
  assert.doesNotMatch(stoppedHtml, /data-sandbox-usage/)
  assert.doesNotMatch(stoppedHtml, /Daemon not running/)

  const downHtml = render(createElement(M.SandboxOverview, {
    name: 'agent-box',
    machine: 'lima1',
    machineTitle: 'lima1 (Lima)',
    uiState: 'machineDown',
    info: { name: 'agent-box', machine: 'lima1', platform: 'lima', backend: 'lima', state: 'ready', route: 'fuse', created: 0, workspaces: [], blockedBy: { machine: 'lima1', reason: 'stopped' } },
    listed: { name: 'agent-box', machine: 'lima1', project: 'alpha', state: 'ready', live: null, workspaces: 2, branches: ['main', 'feat/y'], blockedBy: { machine: 'lima1', reason: 'stopped' } },
    loading: false,
    onWorkspaces: () => {},
    onOpenFiles: () => {},
    onMachine: () => {},
    onChanged: () => {},
    hasFiles: true,
  }), 'zh', { machineState: 'stopped', space: null })
  assert.match(downHtml, /data-sandbox-down="agent-box"/)
  assert.match(downHtml, /lima1 已停止/)
  assert.match(downHtml, /Workspace、未提交的改动和占用空间都要从机器读取，需等机器启动后才能显示。/)
  assert.match(downHtml, /data-workspace-row="main"/)
  assert.match(downHtml, /data-workspace-row="feat\/y"/)
  assert.match(downHtml, /查看机器详情/)
  assert.doesNotMatch(downHtml, /data-sandbox-disk=/)
  assert.doesNotMatch(downHtml, /启动机器/)
  assert.doesNotMatch(downHtml, /挂载 Workspace/)
  assert.doesNotMatch(downHtml, />终端</)
  assert.doesNotMatch(downHtml, />文件</)
  assert.doesNotMatch(stripDetails(downHtml), /Unavailable|worker/i)
})

test('SandboxDetail suppresses banners on Overview, renders single-line banner on non-overview tabs, and SandboxTerminals handles stopped/machineDown', () => {
  try {
    // default tab is overview
    M.writeDetailTab('sandbox', 'agent-box', 'overview')
    const ovStopped = render(createElement(M.SandboxDetail, { machine: 'lima1', name: 'agent-box', go: () => {} }), 'en', { sandboxState: 'ready', live: false })
    assert.doesNotMatch(ovStopped, /data-sandbox-banner/)
    assert.doesNotMatch(ovStopped, /Workspaces cannot be reached/)
    assert.doesNotMatch(stripDetails(ovStopped), /Unavailable/i)
    assert.equal((ovStopped.match(/Continue in a new Sandbox/g) ?? []).length, 1, 'Overview hides duplicate Continue button in SandboxHeader')

    // switch to terminals tab
    M.writeDetailTab('sandbox', 'agent-box', 'terminals')
    const termStopped = render(createElement(M.SandboxDetail, { machine: 'lima1', name: 'agent-box', go: () => {} }), 'zh', { sandboxState: 'ready', live: false })
    assert.match(termStopped, /data-sandbox-banner="stopped"/)
    assert.match(termStopped, /agent-box 意外停止。已提交的内容都在；未提交的改动只能查看。/)
    assert.match(termStopped, /查看详情/)
    assert.match(termStopped, /在新 Sandbox 中继续/)
    assert.match(termStopped, /data-terminals-state="stopped"/)
    assert.match(termStopped, /Sandbox 已停止，无法打开 Workspace 终端。留下的文件可在「文件」页签查看。/)
    assert.doesNotMatch(termStopped, /\/ 16/)

    const termDown = render(createElement(M.SandboxDetail, { machine: 'lima1', name: 'agent-box', go: () => {} }), 'zh', { machineState: 'stopped', sandboxState: 'ready', live: null })
    assert.match(termDown, /data-sandbox-banner="machineDown"/)
    assert.match(termDown, /lima1 已停止，agent-box 要等机器启动后才能用。/)
    assert.match(termDown, /启动机器/)
    assert.match(termDown, /data-terminals-state="machineDown"/)
    assert.match(termDown, /lima1 已停止，启动机器后才能打开终端。/)
    assert.doesNotMatch(stripDetails(termDown), /Unavailable|worker/i)

    // switch to files tab
    M.writeDetailTab('sandbox', 'agent-box', 'files')
    const filesStopped = render(createElement(M.SandboxDetail, { machine: 'lima1', name: 'agent-box', go: () => {} }), 'zh', { sandboxState: 'ready', live: false })
    assert.match(filesStopped, /data-sandbox-banner="stopped"/)
    assert.match(filesStopped, /data-files-readonly="agent-box"/)

    // switch to log tab
    M.writeDetailTab('sandbox', 'agent-box', 'log')
    const logDown = render(createElement(M.SandboxDetail, { machine: 'lima1', name: 'agent-box', go: () => {} }), 'zh', { machineState: 'stopped', sandboxState: 'ready', live: null })
    assert.match(logDown, /data-sandbox-banner="machineDown"/)
  } finally {
    M.writeDetailTab('sandbox', 'agent-box', 'overview')
  }
})

test('InspectFiles sandboxStopped renders read-only note without nonexistent entry.uncommitted and hides Unavailable outside details', () => {
  const src = readFileSync(join(root, 'src/client/machines/InspectFiles.tsx'), 'utf8')
  assert.doesNotMatch(src, /entry\.uncommitted/)
  const html = render(createElement(M.InspectFiles, {
    kind: 'sandbox',
    name: 'agent-box',
    label: 'agent-box files',
    workspaces: [],
    sandboxStopped: true,
  }), 'zh')
  assert.match(html, /data-files-readonly="agent-box"/)
  assert.match(html, /只读：这些是 agent-box 停止时留在磁盘上的文件。/)
  assert.doesNotMatch(stripDetails(html), /Unavailable/i)
})

test('LogPane renders paused/final/foldStale props and leaves machine log stale banner unchanged', () => {
  const sbHtml = render(createElement(M.LogPane, {
    kind: 'sandbox',
    name: 'agent-box',
    label: 'agent-box log',
    final: true,
    paused: true,
    foldStale: true,
  }), 'en')
  assert.match(sbHtml, /data-log-scroll/)
  assert.doesNotMatch(stripDetails(sbHtml), /Unavailable/i)

  const mHtml = render(createElement(M.LogPane, {
    kind: 'machine',
    name: 'lima1',
    label: 'Machine log',
  }), 'en')
  assert.match(mHtml, /data-log-scroll/)
  const logSrc = readFileSync(join(root, 'src/client/machines/LogPane.tsx'), 'utf8')
  assert.match(logSrc, /foldStale \?/)
})
