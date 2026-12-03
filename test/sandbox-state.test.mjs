// Unit tests for sandboxState synthesis, SandboxState marker,
// TabWarnings helpers/components, and state/warning locale entries.
//   node --test test/sandbox-state.test.mjs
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
const out = mkdtempSync(join(root, 'lib', '.test-sandbox-state-'))

const stubPrimitives = {
  name: 'stub-primitives',
  setup(b) {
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
      "export { sandboxState } from './src/client/machines/model.ts'",
      "export { locales } from './src/client/machines/locale.ts'",
      "export { SandboxState } from './src/client/machines/SandboxState.tsx'",
      "export { TabBar, tabName } from './src/client/ui/TabBar.tsx'",
      "export { TabWarnings, tabWithWarnings, tabWarningHint, sandboxTabWarnings, machineTabWarnings, tipSandboxesLabel, tipMachinesLabel, formatWarningNames } from './src/client/machines/TabWarnings.tsx'",
    ].join('\n'),
    resolveDir: root,
    loader: 'tsx',
  },
  outfile: join(out, 'sandbox-state.mjs'),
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

const M = await import(pathToFileURL(join(out, 'sandbox-state.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))

const makeT = (dict) => (key, params) => {
  let s = dict[key]
  if (params) for (const [k, v] of Object.entries(params)) s = s.split(`{${k}}`).join(String(v))
  return s
}
const enT = makeT(M.locales.en)
const zhT = makeT(M.locales.zh)
const op = (name, phase = name) => ({ id: 'op-1', name, phase, started: 1, uncertain: false })

test('sandboxState synthesizes every input combination into the five UI states (or raw unknown state)', () => {
  // ready + live -> running
  assert.equal(M.sandboxState({ state: 'ready', live: true }, 'ready'), 'running')
  assert.equal(M.sandboxState({ state: 'ready' }, 'ready'), 'running')
  assert.equal(M.sandboxState({ state: 'ready', live: null, liveReason: 'deadline' }, 'ready'), 'running')
  assert.equal(M.sandboxState({ state: 'running' }, 'ready'), 'running')
  assert.equal(M.sandboxState({ state: 'busy', op: op('workspace.mount') }, 'ready'), 'running')
  assert.equal(M.sandboxState({ state: 'ready', daemon: { pid: 123, startedAt: 1000 } }, 'ready'), 'running')

  // broken / lost (and other broken reasons) -> stopped
  assert.equal(M.sandboxState({ state: 'broken', reason: 'lost' }, 'ready'), 'stopped')
  assert.equal(M.sandboxState({ state: 'broken', reason: 'missing' }, 'ready'), 'stopped')
  assert.equal(M.sandboxState({ state: 'broken', reason: 'not_answering' }, 'ready'), 'stopped')
  assert.equal(M.sandboxState({ state: 'broken', reason: 'unresolved' }, 'ready'), 'stopped')
  assert.equal(M.sandboxState({ state: 'broken', reason: 'unsupported' }, 'ready'), 'stopped')

  // ready + live=false (or SandboxInfo daemon.startedAt=null) -> stopped
  assert.equal(M.sandboxState({ state: 'ready', live: false }, 'ready'), 'stopped')
  assert.equal(M.sandboxState({ state: 'ready', live: false }), 'stopped')
  assert.equal(M.sandboxState({ state: 'ready', daemon: { pid: 123, startedAt: null } }, 'ready'), 'stopped')
  assert.equal(M.sandboxState({ state: 'stopped' }, 'ready'), 'stopped')

  // machine stopped / not ready / liveReason machine_stopped / blocked -> machineDown
  assert.equal(M.sandboxState({ state: 'ready', live: true }, 'stopped'), 'machineDown')
  assert.equal(M.sandboxState({ state: 'ready', live: true }, { state: 'stopped' }), 'machineDown')
  assert.equal(M.sandboxState({ state: 'ready', live: null }, 'broken'), 'machineDown')
  assert.equal(M.sandboxState({ state: 'ready', live: null, liveReason: 'machine_stopped' }), 'machineDown')
  assert.equal(M.sandboxState({ state: 'blocked', blockedBy: { machine: 'lima-build', reason: 'stopped' } }), 'machineDown')
  assert.equal(M.sandboxState({ state: 'stopped' }, 'stopped'), 'machineDown')
  assert.equal(M.sandboxState({ state: 'broken', reason: 'lost' }, 'stopped'), 'machineDown')
  assert.equal(M.sandboxState({ state: 'broken', reason: 'lost', live: null, liveReason: 'machine_stopped' }), 'machineDown')

  // create op -> creating
  assert.equal(M.sandboxState({ state: 'busy', op: op('sandbox.create', 'unpack') }, 'ready'), 'creating')
  assert.equal(M.sandboxState({ state: 'busy', op: op('create') }), 'creating')

  // close / remove op -> deleting (wins over live: false while daemon winds down)
  assert.equal(M.sandboxState({ state: 'busy', op: op('sandbox.close'), live: false }, 'ready'), 'deleting')
  assert.equal(M.sandboxState({ state: 'busy', op: op('close') }), 'deleting')
  assert.equal(M.sandboxState({ state: 'busy', op: op('sandbox.remove'), live: false }, 'ready'), 'deleting')
  assert.equal(M.sandboxState({ state: 'busy', op: op('remove'), live: false }, 'ready'), 'deleting')

  // LayerFS 'unknown' state vs unrecognized future state string
  assert.equal(M.sandboxState({ state: 'unknown' }, 'ready'), 'unknown')
  assert.equal(M.sandboxState({ state: 'unknown', live: true }, 'ready'), 'running')
  assert.equal(M.sandboxState({ state: 'unknown', live: false }, 'ready'), 'stopped')
  assert.equal(M.sandboxState({ state: 'future_paused' }, 'ready'), 'future_paused')
})

test('SandboxState renders a progress indicator only for ongoing operations and handles raw unknown states', () => {
  const cases = [
    ['running', 'success', 'done', '运行中', 'Running'],
    ['stopped', 'danger', 'error', '意外停止', 'Stopped unexpectedly'],
    ['machineDown', 'neutral', 'idle', '机器已停止', 'Machine stopped'],
    ['creating', 'info', 'ongoing', '正在创建', 'Creating'],
    ['deleting', 'info', 'ongoing', '正在删除', 'Deleting'],
    ['unknown', 'neutral', 'idle', '未知', 'Unknown'],
    ['future_paused', 'neutral', 'idle', 'future_paused', 'future_paused'],
  ]
  for (const [st, tone, dot, zhWord, enWord] of cases) {
    const zhHtml = renderToStaticMarkup(createElement(M.SandboxState, { state: st, t: zhT }))
    assert.match(zhHtml, new RegExp(`data-tone="${tone}"`))
    if (dot === 'ongoing') {
      assert.match(zhHtml, /data-state-dot="ongoing"/)
    } else {
      assert.doesNotMatch(zhHtml, /data-state-dot=|class="[^"]*chipDot/)
    }
    assert.ok(zhHtml.includes(`>${zhWord}</span>`), zhHtml)

    const enHtml = renderToStaticMarkup(createElement(M.SandboxState, { state: st, t: enT }))
    assert.ok(enHtml.includes(`>${enWord}</span>`), enHtml)
  }

  const compactHtml = renderToStaticMarkup(createElement(M.SandboxState, { state: 'running', compact: true, t: enT }))
  assert.match(compactHtml, /sbStateCompact/)
})

test('sandboxTabWarnings, machineTabWarnings, hint wording, and >3 names truncation', () => {
  const machines = [
    { name: 'native', title: 'LayerFS Home', state: 'ready', free: 50e9, total: 100e9 },
    { name: 'docker', title: 'docker', state: 'ready', free: 3.2 * 2 ** 30, total: 60 * 2 ** 30 },
    { name: 'lima-build', title: 'lima-build', state: 'stopped', free: 31e9, total: 40e9 },
  ]
  const sandboxes = [
    { name: 'box-1', machine: 'native', state: 'ready', live: true },
    { name: 'abc-2', machine: 'native', state: 'broken', reason: 'lost' },
    { name: 'ci-old', machine: 'lima-build', state: 'ready', live: null, liveReason: 'machine_stopped' },
  ]

  const sbZh = M.sandboxTabWarnings(sandboxes, machines, zhT)
  assert.deepEqual(sbZh.map((x) => [x.kind, x.dot, x.n]), [['stopped', 'error', 1], ['machineDown', 'idle', 1]])
  assert.equal(sbZh[0].line, '1 个意外停止：abc-2')
  assert.equal(sbZh[1].line, '1 个所在机器已停止：ci-old（lima-build）')

  const sbEn = M.sandboxTabWarnings(sandboxes, machines, enT)
  assert.equal(sbEn[0].line, '1 stopped unexpectedly: abc-2')
  assert.equal(sbEn[1].line, '1 on a stopped machine: ci-old (lima-build)')

  // Machine page Sandbox tab excludes machineDown (including broken/lost on stopped machine)
  const sbMachineOnly = M.sandboxTabWarnings(sandboxes, machines, zhT, { includeMachineDown: false })
  assert.deepEqual(sbMachineOnly.map((x) => x.kind), ['stopped'])
  assert.deepEqual(
    M.sandboxTabWarnings([{ name: 'old-lost', machine: 'lima-build', state: 'broken', reason: 'lost' }], machines, zhT, { includeMachineDown: false }),
    [],
  )

  // hint wording for Sandboxes vs Machines (no quantifier clash in zh, singular/plural in en)
  assert.equal(
    M.tabWarningHint(3, sbZh, zhT, 'sandboxes'),
    '共 3 个；1 个意外停止：abc-2；1 个所在机器已停止：ci-old（lima-build）',
  )
  assert.equal(
    M.tabWarningHint(3, sbEn, enT, 'sandboxes'),
    '3 in all; 1 stopped unexpectedly: abc-2; 1 on a stopped machine: ci-old (lima-build)',
  )

  const mZh = M.machineTabWarnings(machines, zhT)
  const mEn = M.machineTabWarnings(machines, enT)
  assert.deepEqual(mZh.map((x) => [x.kind, x.dot, x.n]), [['machineStopped', 'idle', 1], ['lowSpace', 'warning', 1]])
  assert.equal(mZh[0].line, '1 台已停止：lima-build')
  assert.equal(mZh[1].line, '1 台空间快满了：docker（剩余 3.2 GiB）')
  assert.equal(mEn[1].line, '1 almost full: docker (3.2 GiB free)')
  assert.equal(
    M.tabWarningHint(3, mZh, zhT, 'machines'),
    '共 3 台；1 台已停止：lima-build；1 台空间快满了：docker（剩余 3.2 GiB）',
  )

  // >3 names truncation: "a、b、c 等" in zh, "a, b, c, …" in en
  const manyStopped = ['s1', 's2', 's3', 's4', 's5'].map((name) => ({ name, machine: 'native', state: 'broken', reason: 'lost' }))
  const manyZh = M.sandboxTabWarnings(manyStopped, machines, zhT)
  const manyEn = M.sandboxTabWarnings(manyStopped, machines, enT)
  assert.equal(manyZh[0].line, '5 个意外停止：s1、s2、s3 等')
  assert.equal(manyEn[0].line, '5 stopped unexpectedly: s1, s2, s3 and others')

  // Clean tabs have no hint and numeric count
  const cleanTab = M.tabWithWarnings({ key: 'sandboxes', label: 'Sandbox', total: 2, warnings: [], t: zhT })
  assert.equal(cleanTab.count, 2)
  assert.equal(cleanTab.hint, undefined)

  // Singular/plural totals for tooltip header
  assert.equal(M.tipSandboxesLabel(1, enT), '1 Sandbox')
  assert.equal(M.tipSandboxesLabel(2, enT), '2 Sandboxes')
  assert.equal(M.tipMachinesLabel(1, enT), '1 machine')
  assert.equal(M.tipMachinesLabel(3, enT), '3 machines')
  assert.equal(M.tipSandboxesLabel(1, zhT), '1 个 Sandbox')
  assert.equal(M.tipMachinesLabel(1, zhT), '1 台机器')
})

test('tabWithWarnings integrates with TabBar and TabWarnings without altering TabBar', () => {
  const machines = [{ name: 'native', title: 'LayerFS Home', state: 'ready', free: 50e9, total: 100e9 }]
  const sandboxes = [
    { name: 'box-1', machine: 'native', state: 'ready', live: true },
    { name: 'abc-2', machine: 'native', state: 'broken', reason: 'lost' },
  ]
  const warnings = M.sandboxTabWarnings(sandboxes, machines, zhT)
  const item = M.tabWithWarnings({ key: 'sandboxes', label: 'Sandbox', total: 2, warnings, t: zhT, unit: 'sandboxes' })
  assert.equal(item.hint, '共 2 个；1 个意外停止：abc-2')
  assert.equal(M.tabName(item), 'Sandbox, 共 2 个；1 个意外停止：abc-2')

  const html = renderToStaticMarkup(
    createElement(
      M.TabWarnings,
      { warnings: { sandboxes: warnings }, totals: { sandboxes: M.tipSandboxesLabel(2, zhT) }, t: zhT },
      createElement(M.TabBar, { label: 'LayerFS', active: 'sandboxes', onSelect: () => {}, tabs: [item] }),
    ),
  )
  assert.match(html, /data-tab-tip-host/)
  assert.match(html, /data-key="sandboxes"/)
  assert.doesNotMatch(html, /data-kind="stopped"/)
  assert.doesNotMatch(html, /<b>1<\/b>/)
  assert.match(html, /共 2 个；1 个意外停止：abc-2/)
})

test('Sandbox state and tab warning locale keys match between en and zh with identical placeholders and approved wording', () => {
  const stateKeys = [
    'stRunning', 'stStopped', 'stMachineDown', 'stCreating', 'stDeleting',
    'tipSandboxesOne', 'tipSandboxes', 'tipMachinesOne', 'tipMachines',
    'tipNeeds', 'tipTotalA11y', 'tipMachinesTotalA11y',
    'tipSbStopped', 'tipSbMachineDown', 'tipSbMachineItem',
    'tipMStopped', 'tipMLow', 'tipMLowOne', 'tipMore',
    'tipJoinNames', 'tipJoinLines',
  ]
  const placeholders = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
  for (const k of stateKeys) {
    assert.equal(typeof M.locales.en[k], 'string', `en missing ${k}`)
    assert.equal(typeof M.locales.zh[k], 'string', `zh missing ${k}`)
    assert.deepEqual(placeholders(M.locales.en[k]), placeholders(M.locales.zh[k]), `placeholder mismatch for ${k}`)
    for (const lang of ['en', 'zh']) {
      assert.doesNotMatch(M.locales[lang][k], /\b(?:worker|daemon|native|unavailable)\b/i, `${lang}.${k} contains forbidden word`)
    }
  }
})
