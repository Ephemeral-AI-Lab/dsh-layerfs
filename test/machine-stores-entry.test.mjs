// Regression tests for Machine page Stores tab SQLite entry table.
// Covers: EN/ZH copy (storesEntry, actOpenStore) in machines/locale.ts without
// forbidden words, MachineStores SQLite entry list (note + name + project count
// + size + Open in Stores; no SqliteCard push/pull/backups/project-bar controls),
// clicking Open in Stores / Store name routes to that Store, empty state and
// PostgreSQL AttachedHere + add buttons remain unchanged.
//   node --test test/machine-stores-entry.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-machine-stores-entry-'))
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
  name: 'machine-stores-entry-stubs',
  setup(b) {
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
        Tooltip: `({ children, label }) => createElement('span', { 'data-tooltip': typeof label === 'string' ? label : undefined }, children)`,
        StateDot: `({ state, size, className }) => createElement('span', { 'data-state-dot': state, 'data-size': size, className })`,
      }
      const lines = [
        `import { createElement } from 'react'`,
        `const fallback = ({ children }) => createElement('span', null, children)`,
        `export default fallback`,
        ...[...names].map((n) => `export const ${n} = ${rich[n] ?? 'fallback'}`),
      ]
      return { contents: lines.join('\n'), loader: 'js', resolveDir: root }
    })
  },
}

await build({
  absWorkingDir: root,
  stdin: {
    contents: [
      "export { MachineStores, nextSqliteSort, sortSqliteEntries } from './src/client/storage/MachineStores.tsx'",
      "export { locales as storageLocales } from './src/client/storage/locale.ts'",
      "export { locales as machineLocales } from './src/client/machines/locale.ts'",
      "export { MachinesProvider } from './src/client/machines/context.tsx'",
    ].join('\n'),
    resolveDir: root,
    loader: 'tsx',
  },
  outfile: join(out, 'machine-stores-entry.mjs'),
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

const M = await import(pathToFileURL(join(out, 'machine-stores-entry.mjs')).href)

function makeT(dict, fallback) {
  return (key, values) => {
    const raw = dict[key] ?? fallback[key] ?? key
    if (!values) return raw
    return raw.replace(/\{(\w+)\}/g, (_, k) => (values[k] == null ? `{${k}}` : String(values[k])))
  }
}

function makeMachinesProps(lang, openTab) {
  const t = makeT(M.machineLocales[lang], M.machineLocales.en)
  return {
    t,
    api: { call: async () => ({}), openSession: () => {} },
    doctorT: (k) => k,
    useMachines: (sel) => sel({ data: { available: false, reason: 'none' }, loading: false, error: null }),
    useStartups: (sel) => sel({}),
    useRuntime: (sel) => sel({ data: { ready: true }, loading: false, error: null }),
    useConnected: (sel) => sel(true),
    useCreations: (sel) => sel({}),
    openTab,
  }
}

const noopActions = () => ({
  push: () => {}, pull: () => {}, move: () => {}, backup: () => {}, backupTo: () => {},
  compact: () => {}, restore: () => {}, remove: () => {}, disconnect: () => {}, start: () => {},
  addProject: () => {}, retry: () => {}, dismiss: () => {}, openMachine: () => {},
  startMachine: () => {}, backups: () => {}, editConnection: () => {}, check: async () => null,
  attach: () => {}, detach: () => {},
})

const stripTags = (html) => html
  .replace(/<[^>]+>/g, ' ')
  .replace(/&#x27;|&apos;/g, "'")
  .replace(/&quot;/g, '"')
  .replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ')
  .trim()

const baseView = {
  stores: [
    {
      name: 'alpha-store', kind: 'sqlite', machine: 'linux-host', state: 'ready',
      projects: ['api-core', 'web-app'], projectsCount: 2, created: 1000,
      size: { bytes: 270336 }, links: [], job: null,
    },
    {
      name: 'notes-db', kind: 'sqlite', machine: 'linux-host', state: 'ready',
      projects: ['handbook'], projectsCount: 1, created: 2000,
      size: null, links: [], job: null,
    },
    {
      name: 'pg-team', kind: 'postgresql', machine: null, state: 'ready',
      projects: ['svc'], projectsCount: 1, created: 3000, size: null, links: [], job: null,
      postgresql: { url: 'postgresql://db.lan:5432/team', target: 'db.lan:5432/team', server: 'db.lan:5432', database: 'team', user: 'app', passwordSaved: true, passwordChangedAt: null, synchronousCommit: null, host: { at: 1, ok: true, latencyMs: 2, version: '17.6', error: null } },
      attached: [{ machine: 'linux-host', reached: 'ok', reach: { at: 1, ok: true, latencyMs: 2, version: '17.6', error: null } }],
    },
  ],
  machines: [
    { name: 'linux-host', platform: 'host', state: 'ready', supports: ['sqlite', 'postgresql_sandbox'] },
    { name: 'docker', platform: 'docker', state: 'ready', supports: ['sqlite', 'postgresql_sandbox'] },
  ],
  buckets: [],
  jobs: [],
  at: 10_000,
}

test('Machine Stores entry locale copy matches in EN and ZH without forbidden words', () => {
  assert.equal(M.machineLocales.en.storesEntry, 'A Store’s contents and actions live on the Stores page; this lists the Stores on this machine.')
  assert.equal(M.machineLocales.zh.storesEntry, 'Store 的内容和操作都在 Store 页。这里只列出这台机器上有哪些。')
  assert.equal(M.machineLocales.en.actOpenStore, 'Open in Stores')
  assert.equal(M.machineLocales.zh.actOpenStore, '在 Store 页打开')
  for (const k of ['storesEntry', 'actOpenStore']) {
    for (const lang of ['en', 'zh']) {
      for (const bad of [/\bworker\b/i, /\bdaemon\b/i, /\bnative\b/i, /\bunavailable\b/i, /LayerFS Home/]) {
        assert.doesNotMatch(M.machineLocales[lang][k], bad, `${lang}.${k} must not contain ${bad}`)
      }
    }
  }
})

test('MachineStores SQLite panel renders StoreRows-style rows without the entry note without SQLite cards in EN and ZH', () => {
  for (const lang of ['en', 'zh']) {
    localStorage.removeItem('layerfs.machineStoreKind')
    const st = makeT(M.storageLocales[lang], M.storageLocales.en)
    const html = renderToStaticMarkup(
      createElement(M.MachinesProvider, { props: makeMachinesProps(lang, () => {}) },
        createElement(M.MachineStores, {
          machine: 'linux-host', view: baseView, t: st,
          now: 10_000, actionsFor: noopActions,
          onPushHere: () => {}, onAttachStore: () => {}, onOpenStore: () => {},
        }))
    )
    const text = stripTags(html)
    assert.ok(!text.includes(M.machineLocales[lang].storesEntry), `${lang} omits the entry note`)
    assert.ok(html.includes('data-sqlite-here="linux-host"'), `${lang} renders sqlite-here table`)
    for (const col of ['colName', 'colProjects', 'colSize']) {
      assert.ok(text.includes(st(col)), `${lang} includes table header ${col}`)
    }
    assert.ok(text.includes('alpha-store') && text.includes('notes-db'), `${lang} lists SQLite store names`)
    assert.ok(text.includes(st('msProjectCount', { n: 2 })) && text.includes(st('msProjectOne')), `${lang} shows project counts with unit`)
    assert.ok(text.includes('270 KB') || text.includes('264 KiB'), `${lang} shows formatted size`)
    assert.ok(text.includes(st('msSizeUnknown')), `${lang} shows localized unknown size when size is null`)
    assert.equal((html.match(new RegExp(M.machineLocales[lang].actOpenStore, 'g')) ?? []).length, 2, `${lang} shows Open in Stores per row`)
    // Top switcher and add button remain intact
    assert.ok(text.includes(st('msAddSqliteHome')), `${lang} keeps top SQLite add button`)
    assert.ok(text.includes('SQLite') && text.includes('PostgreSQL'), `${lang} keeps kind switcher`)
    // Old SqliteCard actions and per-project bars are gone
    assert.doesNotMatch(text, new RegExp(st('pushTo').replace('…', '')), `${lang} does not render Push to card foot`)
    assert.doesNotMatch(text, new RegExp(st('msNoBackup')), `${lang} does not render Backups badge`)
    assert.doesNotMatch(text, /api-core|web-app|handbook/, `${lang} does not list project rows inside SQLite card`)
  }
})

test('MachineStores empty SQLite machine keeps default empty state and PostgreSQL tab keeps AttachedHere', () => {
  localStorage.removeItem('layerfs.machineStoreKind')
  const st = makeT(M.storageLocales.en, M.storageLocales.en)
  const emptyHtml = renderToStaticMarkup(
    createElement(M.MachinesProvider, { props: makeMachinesProps('en', () => {}) },
      createElement(M.MachineStores, {
        machine: 'docker', view: baseView, t: st,
        now: 10_000, actionsFor: noopActions,
        onPushHere: () => {}, onAttachStore: () => {}, onOpenStore: () => {},
      }))
  )
  const emptyText = stripTags(emptyHtml)
  assert.ok(emptyText.includes(st('msSqliteEmpty', { machine: 'docker' })))
  assert.ok(emptyText.includes(st('msPushHere')))
  assert.ok(!emptyHtml.includes('data-sqlite-here="docker"'))

  // PostgreSQL tab selected via stored kind keeps AttachedHere + Detach + Attach Store
  localStorage.setItem('layerfs.machineStoreKind', JSON.stringify({ 'linux-host': 'postgresql' }))
  const pgHtml = renderToStaticMarkup(
    createElement(M.MachinesProvider, { props: makeMachinesProps('en', () => {}) },
      createElement(M.MachineStores, {
        machine: 'linux-host', view: baseView, t: st,
        now: 10_000, actionsFor: noopActions,
        onPushHere: () => {}, onAttachStore: () => {}, onOpenStore: () => {},
      }))
  )
  const pgText = stripTags(pgHtml)
  assert.ok(pgHtml.includes('data-attached-here="linux-host"'))
  assert.ok(pgText.includes('pg-team'))
  assert.ok(pgText.includes(st('rowDetachShort')))
  assert.ok(pgText.includes(st('rowAttachStore')))
  localStorage.removeItem('layerfs.machineStoreKind')
})

test('MachineStores clicking Store name or Open in Stores invokes onOpenStore with the store name', () => {
  const src = readFileSync(join(root, 'src/client/storage/MachineStores.tsx'), 'utf8')
  const sqliteHere = src.slice(src.indexOf('function SqliteHere'), src.indexOf('function AttachedHere'))
  assert.equal((sqliteHere.match(/onClick=\{\(\) => onOpenStore\(s\.name\)\}/g) ?? []).length, 2, 'both Store name and Open in Stores call onOpenStore(s.name)')
  const pageSrc = readFileSync(join(root, 'src/client/storage/StoragePage.tsx'), 'utf8')
  assert.match(pageSrc, /onOpenStore=\{\(name\) => open\(`store:\$\{name\}`\)\}/, 'StoragePage routes onOpenStore to store:<name>')
})

test('MachineStores stopped machine keeps SQLite rows and marks cached size visibly in EN and ZH', () => {
  const stoppedView = {
    stores: [
      {
        name: 'remote', kind: 'sqlite', machine: 'docker', state: 'blocked',
        blockedBy: { machine: 'docker', reason: 'stopped' },
        projects: [], projectsCount: 0, created: 1000,
        size: { bytes: 65536, stale: true, seen: 5000 }, links: [], job: null,
      },
      {
        name: 'remote-unread', kind: 'sqlite', machine: 'docker', state: 'blocked',
        blockedBy: { machine: 'docker', reason: 'stopped' },
        projects: [], projectsCount: 0, created: 2000,
        size: null, links: [], job: null,
      },
    ],
    machines: [
      { name: 'docker', platform: 'docker', state: 'stopped', supports: ['sqlite', 'postgresql_sandbox'] },
    ],
    buckets: [],
    jobs: [],
    at: 10_000,
  }
  for (const lang of ['en', 'zh']) {
    localStorage.removeItem('layerfs.machineStoreKind')
    const st = makeT(M.storageLocales[lang], M.storageLocales.en)
    const html = renderToStaticMarkup(
      createElement(M.MachinesProvider, { props: makeMachinesProps(lang, () => {}) },
        createElement(M.MachineStores, {
          machine: 'docker', view: stoppedView, t: st,
          now: 10_000, actionsFor: noopActions,
          onPushHere: () => {}, onAttachStore: () => {}, onOpenStore: () => {},
        }))
    )
    const text = stripTags(html)
    const expectedSeen = st('rowLastRead', { when: st('files_justNow') })
    assert.ok(text.includes(expectedSeen), `${lang} shows visible stale size annotation: ${text}`)
    assert.ok(!html.includes('data-tone="stale"'), `${lang} omits unused data-tone="stale" attribute`)
    assert.ok(text.includes(st('msSizeUnknown')), `${lang} keeps msSizeUnknown when unread`)
    assert.ok(!text.includes(st('msSqliteEmpty', { machine: 'docker' })), `${lang} does not fall back to empty state`)
  }
})

test('MachineStores SQLite table header exposes keyboard-focusable sort buttons with aria-sort', () => {
  for (const lang of ['en', 'zh']) {
    localStorage.removeItem('layerfs.machineStoreKind')
    const st = makeT(M.storageLocales[lang], M.storageLocales.en)
    const html = renderToStaticMarkup(
      createElement(M.MachinesProvider, { props: makeMachinesProps(lang, () => {}) },
        createElement(M.MachineStores, {
          machine: 'linux-host', view: baseView, t: st,
          now: 10_000, actionsFor: noopActions,
          onPushHere: () => {}, onAttachStore: () => {}, onOpenStore: () => {},
        }))
    )
    const tableHead = html.slice(html.indexOf('data-sqlite-here="linux-host"'), html.indexOf('<ul'))
    assert.ok(!tableHead.includes('aria-hidden="true"'), `${lang} sortable header is not aria-hidden`)
    assert.ok(tableHead.includes('aria-sort="ascending"'), `${lang} defaults colName to aria-sort="ascending"`)
    assert.equal((tableHead.match(/aria-sort="none"/g) ?? []).length, 2, `${lang} marks inactive columns aria-sort="none"`)
    const btns = [...tableHead.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)]
    assert.equal(btns.length, 3, `${lang} renders 3 native header sort buttons`)
    for (const [, attrs] of btns) {
      assert.ok(attrs.includes('type="button"'), `${lang} header button is type="button"`)
      assert.ok(!attrs.includes('disabled'), `${lang} header button is enabled`)
      assert.ok(!attrs.includes('tabindex="-1"'), `${lang} header button stays in Tab order`)
    }
    assert.deepEqual(btns.map((m) => stripTags(m[2])), [st('colName'), st('colProjects'), st('colSize')])
  }
})

test('sortSqliteEntries & nextSqliteSort cover name/projects/size asc/desc and keep unread size last', () => {
  const rows = [
    { s: { name: 'dz-10' }, projectsN: 1, sizeBytes: 400 },
    { s: { name: 'dz-web' }, projectsN: 0, sizeBytes: null },
    { s: { name: 'Beta' }, projectsN: 5, sizeBytes: 100 },
    { s: { name: 'dz-2' }, projectsN: 3, sizeBytes: 250 },
    { s: { name: 'alpha' }, projectsN: 3, sizeBytes: 900 },
    { s: { name: '中文库' }, projectsN: 2, sizeBytes: null },
  ]
  const names = (k, d) => M.sortSqliteEntries(rows, k, d).map((r) => r.s.name)

  // Name: case-insensitive, natural numeric (dz-2 before dz-10), bidirectional
  assert.deepEqual(names('name', 'asc'), ['alpha', 'Beta', 'dz-2', 'dz-10', 'dz-web', '中文库'])
  assert.deepEqual(names('name', 'desc'), ['中文库', 'dz-web', 'dz-10', 'dz-2', 'Beta', 'alpha'])

  // Projects: numeric order asc/desc with name asc tie-break
  assert.deepEqual(names('projects', 'desc'), ['Beta', 'alpha', 'dz-2', '中文库', 'dz-10', 'dz-web'])
  assert.deepEqual(names('projects', 'asc'), ['dz-web', 'dz-10', '中文库', 'alpha', 'dz-2', 'Beta'])

  // Size: cached/known sizes participate asc/desc, unread (sizeBytes == null) always last
  assert.deepEqual(names('size', 'desc'), ['alpha', 'dz-10', 'dz-2', 'Beta', 'dz-web', '中文库'])
  assert.deepEqual(names('size', 'asc'), ['Beta', 'dz-2', 'dz-10', 'alpha', 'dz-web', '中文库'])

  // Toggle transitions
  let sort = { key: 'name', dir: 'asc' }
  sort = M.nextSqliteSort(sort, 'name')
  assert.deepEqual(sort, { key: 'name', dir: 'desc' })
  sort = M.nextSqliteSort(sort, 'size')
  assert.deepEqual(sort, { key: 'size', dir: 'desc' })
  sort = M.nextSqliteSort(sort, 'size')
  assert.deepEqual(sort, { key: 'size', dir: 'asc' })
  sort = M.nextSqliteSort(sort, 'projects')
  assert.deepEqual(sort, { key: 'projects', dir: 'desc' })
  sort = M.nextSqliteSort(sort, 'projects')
  assert.deepEqual(sort, { key: 'projects', dir: 'asc' })
})

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].filter(Boolean)
  for (const p of candidates) if (existsSync(p)) return p
  const pupDir = join(process.env.HOME ?? '', '.cache/puppeteer/chrome')
  if (existsSync(pupDir)) {
    for (const ver of readdirSync(pupDir).sort().reverse()) {
      const bin = join(pupDir, ver, 'chrome-linux64', 'chrome')
      if (existsSync(bin)) return bin
    }
  }
  return undefined
}

test('MachineStores SQLite table narrow boundary matches CSS container 600/601/599, ignores hidden clicks, and exposes table ARIA roles', async () => {
  const fixtureEntry = `
import React from 'react'
import { createRoot } from 'react-dom/client'
import { MachineStores } from './src/client/storage/MachineStores.tsx'
import { MachinesProvider } from './src/client/machines/context.tsx'
import { locales as storageLocales } from './src/client/storage/locale.ts'
import { locales as machineLocales } from './src/client/machines/locale.ts'

const makeT = (dict, fallback) => (key, values) => {
  const raw = dict[key] ?? fallback[key] ?? key
  if (!values) return raw
  return raw.replace(/\\{(\\w+)\\}/g, (_, k) => (values[k] == null ? '{' + k + '}' : String(values[k])))
}
const lang = 'zh'
const st = makeT(storageLocales[lang], storageLocales.en)
const mt = makeT(machineLocales[lang], machineLocales.en)
const noopActions = () => new Proxy({}, { get: () => () => {} })
const view = {
  stores: [
    { name: 'alpha-store', kind: 'sqlite', machine: 'linux-host', state: 'ready', projects: ['a'], projectsCount: 1, created: 1000, size: { bytes: 1024 }, links: [], job: null },
    { name: 'beta-store', kind: 'sqlite', machine: 'linux-host', state: 'ready', projects: ['b', 'c'], projectsCount: 2, created: 2000, size: { bytes: 4096 }, links: [], job: null },
    { name: 'gamma-store', kind: 'sqlite', machine: 'linux-host', state: 'ready', projects: [], projectsCount: 0, created: 3000, size: { bytes: 2048 }, links: [], job: null },
    { name: 'unread-store', kind: 'sqlite', machine: 'linux-host', state: 'ready', projects: ['d'], projectsCount: 1, created: 4000, size: null, links: [], job: null },
  ],
  machines: [{ name: 'linux-host', platform: 'host', state: 'ready', supports: ['sqlite', 'postgresql_sandbox'] }],
  buckets: [], jobs: [], at: 10000,
}
const mProps = {
  t: mt, api: { call: async () => ({}), openSession: () => {} }, doctorT: (k) => k,
  useMachines: (s) => s({ data: { available: false, reason: 'none' }, loading: false, error: null }),
  useStartups: (s) => s({}), useRuntime: (s) => s({ data: { ready: true }, loading: false, error: null }),
  useConnected: (s) => s(true), useCreations: (s) => s({}), openTab: () => {},
}
createRoot(document.getElementById('host')).render(
  <MachinesProvider props={mProps}>
    <MachineStores machine="linux-host" view={view} t={st} now={10000} actionsFor={noopActions}
      onPushHere={() => {}} onAttachStore={() => {}} onOpenStore={() => {}} />
  </MachinesProvider>
)
`
  const built = await build({
    absWorkingDir: root,
    stdin: { contents: fixtureEntry, resolveDir: root, loader: 'tsx' },
    bundle: true,
    write: false,
    outfile: join(out, 'boundary-fixture.js'),
    platform: 'browser',
    format: 'iife',
    jsx: 'automatic',
    loader: { '.module.css': 'local-css', '.css': 'css', '.svg': 'text' },
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'error',
    plugins: [stubPrimitives],
  })
  const js = built.outputFiles.find((f) => f.path.endsWith('.js')).text
  const css = built.outputFiles.find((f) => f.path.endsWith('.css')).text
  const executablePath = findChrome()
  const browser = await chromium.launch({ ...(executablePath ? { executablePath } : {}), headless: true })
  try {
    const defaultOrder = ['alpha-store', 'beta-store', 'gamma-store', 'unread-store']
    const sizeDescOrder = ['beta-store', 'gamma-store', 'alpha-store', 'unread-store']

    async function mountAt(containerWidth) {
      const page = await browser.newPage({ viewport: { width: Math.max(containerWidth + 40, 700), height: 800 } })
      await page.route('http://machine-stores-boundary.test/', (r) => r.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><body style="margin:0"><div id="host" style="width:${containerWidth}px"></div></body>`,
      }))
      await page.goto('http://machine-stores-boundary.test/')
      await page.addStyleTag({ content: `${css}\n:root { --dsw-alias-border-l2: rgba(0, 0, 0, 0.1); }` })
      await page.addScriptTag({ content: js })
      await page.locator('[data-sqlite-here="linux-host"]').waitFor()
      await page.waitForTimeout(80)
      return page
    }

    const readOrder = (page) => page.$$eval('[data-sqlite-here] li[data-store]', (els) => els.map((e) => e.dataset.store))
    const readHead = (page) => page.evaluate(() => {
      const stack = document.querySelector('[data-machine-stores]')
      const table = document.querySelector('[data-sqlite-here]')
      const headRow = table.querySelector(':scope > div[role="row"]')
      const headers = [...table.querySelectorAll('[role="columnheader"]')]
      return {
        stackWidth: stack.getBoundingClientRect().width,
        tableClientWidth: table.clientWidth,
        colsDisplay: getComputedStyle(headRow).display,
        tableRole: table.getAttribute('role'),
        headersInTable: headers.map((h) => !!h.closest('[role="table"]')),
        ariaSort: Object.fromEntries(headers.map((h) => [h.querySelector('button')?.dataset.sortCol, h.getAttribute('aria-sort')])),
        rowCount: table.querySelectorAll('ul[role="rowgroup"] > li[role="none"] > [role="row"]').length,
        cellCounts: [...table.querySelectorAll('ul[role="rowgroup"] [role="row"]')].map((r) => r.querySelectorAll(':scope > [role="cell"]').length),
      }
    })

    // 600px and 601px: header is visible and clicking Size sorts immediately to size descending
    for (const width of [600, 601]) {
      const page = await mountAt(width)
      try {
        const before = await readHead(page)
        assert.equal(before.stackWidth, width, `stack width ${width}`)
        assert.equal(before.colsDisplay, 'grid', `header visible at ${width}px`)
        assert.deepEqual(await readOrder(page), defaultOrder, `default order before click at ${width}px`)

        await page.locator('[data-sort-col="size"]').click()
        const after = await readHead(page)
        assert.deepEqual(await readOrder(page), sizeDescOrder, `clicking Size at ${width}px sorts descending`)
        assert.equal(after.ariaSort.size, 'descending', `Size aria-sort becomes descending at ${width}px`)
        assert.equal(after.ariaSort.name, 'none', `Name aria-sort clears at ${width}px`)

        assert.equal(after.tableRole, 'table', `table role present at ${width}px`)
        assert.deepEqual(after.headersInTable, [true, true, true], `all columnheaders inside role="table" at ${width}px`)
        assert.equal(after.rowCount, 4, `data rows have role="row" at ${width}px`)
        assert.deepEqual(after.cellCounts, [4, 4, 4, 4], `each data row has 4 cells at ${width}px`)
      } finally {
        await page.close()
      }
    }

    // 599px: header is hidden, order stays default, and hidden clicks do not get recorded for later widening
    const page = await mountAt(599)
    try {
      const narrowState = await readHead(page)
      assert.equal(narrowState.stackWidth, 599)
      assert.equal(narrowState.colsDisplay, 'none', 'header hidden at 599px')
      assert.deepEqual(await readOrder(page), defaultOrder, 'default order at 599px')
      // Verify two-layer narrow layout stays intact (name/action on line 1, projects/size on line 2)
      const narrowLayout = await page.evaluate(() => {
        const row = document.querySelector('[data-sqlite-here] [role="rowgroup"] [role="row"]')
        if (!row) return null
        const [name, proj, size, action] = [...row.children].map((el) => el.getBoundingClientRect())
        return { nameTop: name.top, actionTop: action.top, projTop: proj.top, sizeTop: size.top, projLeft: proj.left, sizeLeft: size.left }
      })
      assert.ok(narrowLayout, 'narrow row exists with role="row"')
      assert.ok(Math.abs(narrowLayout.nameTop - narrowLayout.actionTop) < 8, 'narrow row keeps name and action on first line')
      assert.ok(narrowLayout.projTop > narrowLayout.nameTop, 'narrow row places projects on second line')
      assert.ok(Math.abs(narrowLayout.projTop - narrowLayout.sizeTop) < 8, 'narrow row keeps projects and size on second line')
      assert.ok(narrowLayout.sizeLeft > narrowLayout.projLeft, 'narrow row keeps size right of projects')

      // Attempt a click on the hidden Size button directly in DOM, then widen past 600px
      await page.evaluate(() => {
        const btn = document.querySelector('[data-sort-col="size"]')
        btn?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
        btn?.click()
      })
      await page.waitForTimeout(50)
      assert.deepEqual(await readOrder(page), defaultOrder, 'still default order at 599px after hidden click')

      await page.evaluate(() => { document.getElementById('host').style.width = '800px' })
      await page.waitForTimeout(100)
      const wideAfter = await readHead(page)
      assert.equal(wideAfter.colsDisplay, 'grid', 'header visible after widening to 800px')
      assert.deepEqual(await readOrder(page), defaultOrder, 'hidden click at 599px must not take effect after widening')
      assert.equal(wideAfter.ariaSort.name, 'ascending', 'name remains ascending after widening')
      assert.equal(wideAfter.ariaSort.size, 'none', 'size remains unsorted after widening')
    } finally {
      await page.close()
    }
  } finally {
    await browser.close()
  }
})
