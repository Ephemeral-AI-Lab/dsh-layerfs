// Copyright / regression tests for RD12: Machine page Stores tab SQLite entry table.
// Covers: EN/ZH copy (storesEntry, actOpenStore) in machines/locale.ts without
// forbidden words, MachineStores SQLite entry list (note + name + project count
// + size + Open in Stores; no SqliteCard push/pull/backups/project-bar controls),
// clicking Open in Stores / Store name routes to that Store, empty state and
// PostgreSQL AttachedHere + add buttons remain unchanged.
//   node --test test/machine-stores-entry-rd12.test.mjs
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
const out = mkdtempSync(join(root, 'lib', '.test-rd12-'))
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
  name: 'rd12-stubs',
  setup(b) {
    b.onResolve({ filter: /^@deepseek-ai\/.*$/ }, (a) => ({ path: `${a.path}|${a.importer}`, namespace: 'rd12-dsh' }))
    b.onLoad({ filter: /.*/, namespace: 'rd12-dsh' }, (a) => {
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
      return { contents: lines.join('\n'), loader: 'js' }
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
  outfile: join(out, 'rd12.mjs'),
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

const M = await import(pathToFileURL(join(out, 'rd12.mjs')).href)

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
      name: 'alpha-store', kind: 'sqlite', machine: 'native', state: 'ready',
      projects: ['api-core', 'web-app'], projectsCount: 2, created: 1000,
      size: { bytes: 270336 }, links: [], job: null,
    },
    {
      name: 'notes-db', kind: 'sqlite', machine: 'native', state: 'ready',
      projects: ['handbook'], projectsCount: 1, created: 2000,
      size: null, links: [], job: null,
    },
    {
      name: 'pg-team', kind: 'postgresql', machine: null, state: 'ready',
      projects: ['svc'], projectsCount: 1, created: 3000, size: null, links: [], job: null,
      postgresql: { url: 'postgresql://db.lan:5432/team', target: 'db.lan:5432/team', server: 'db.lan:5432', database: 'team', user: 'app', passwordSaved: true, passwordChangedAt: null, synchronousCommit: null, host: { at: 1, ok: true, latencyMs: 2, version: '17.6', error: null } },
      attached: [{ machine: 'native', reached: 'ok', reach: { at: 1, ok: true, latencyMs: 2, version: '17.6', error: null } }],
    },
  ],
  machines: [
    { name: 'native', platform: 'native', state: 'ready', supports: ['sqlite', 'postgresql_sandbox'] },
    { name: 'docker', platform: 'docker', state: 'ready', supports: ['sqlite', 'postgresql_sandbox'] },
  ],
  buckets: [],
  jobs: [],
  at: 10_000,
}

test('RD12 locale copy matches spec verbatim in EN and ZH without forbidden words', () => {
  assert.equal(M.machineLocales.en.storesEntry, "A Store's contents and actions live on the Stores page; this lists which are on this machine.")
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

test('RD12 SQLite panel renders entry note and StoreRows-style rows without SQLite cards in EN and ZH', () => {
  for (const lang of ['en', 'zh']) {
    localStorage.removeItem('layerfs.machineStoreKind')
    const st = makeT(M.storageLocales[lang], M.storageLocales.en)
    const html = renderToStaticMarkup(
      createElement(M.MachinesProvider, { props: makeMachinesProps(lang, () => {}) },
        createElement(M.MachineStores, {
          machine: 'native', view: baseView, t: st,
          now: 10_000, actionsFor: noopActions,
          onPushHere: () => {}, onAttachStore: () => {}, onOpenStore: () => {},
        }))
    )
    const text = stripTags(html)
    assert.ok(text.includes(M.machineLocales[lang].storesEntry), `${lang} includes storesEntry`)
    assert.ok(html.includes('data-sqlite-here="native"'), `${lang} renders sqlite-here table`)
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
    assert.doesNotMatch(text, new RegExp(st('pushTo').replace('…', '')), `${lang} does not render Push to… card foot`)
    assert.doesNotMatch(text, new RegExp(st('msNoBackup')), `${lang} does not render Backups badge`)
    assert.doesNotMatch(text, /api-core|web-app|handbook/, `${lang} does not list project rows inside SQLite card`)
  }
})

test('RD12 empty SQLite machine keeps author empty state and PostgreSQL tab keeps AttachedHere', () => {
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
  localStorage.setItem('layerfs.machineStoreKind', JSON.stringify({ native: 'postgresql' }))
  const pgHtml = renderToStaticMarkup(
    createElement(M.MachinesProvider, { props: makeMachinesProps('en', () => {}) },
      createElement(M.MachineStores, {
        machine: 'native', view: baseView, t: st,
        now: 10_000, actionsFor: noopActions,
        onPushHere: () => {}, onAttachStore: () => {}, onOpenStore: () => {},
      }))
  )
  const pgText = stripTags(pgHtml)
  assert.ok(pgHtml.includes('data-attached-here="native"'))
  assert.ok(pgText.includes('pg-team'))
  assert.ok(pgText.includes(st('rowDetachShort')))
  assert.ok(pgText.includes(st('rowAttachStore')))
  localStorage.removeItem('layerfs.machineStoreKind')
})

test('RD12 clicking Store name or Open in Stores invokes onOpenStore with the store name', () => {
  const src = readFileSync(join(root, 'src/client/storage/MachineStores.tsx'), 'utf8')
  const sqliteHere = src.slice(src.indexOf('function SqliteHere'), src.indexOf('function AttachedHere'))
  assert.equal((sqliteHere.match(/onClick=\{\(\) => onOpenStore\(s\.name\)\}/g) ?? []).length, 2, 'both Store name and Open in Stores call onOpenStore(s.name)')
  const pageSrc = readFileSync(join(root, 'src/client/storage/StoragePage.tsx'), 'utf8')
  assert.match(pageSrc, /onOpenStore=\{\(name\) => open\(`store:\$\{name\}`\)\}/, 'StoragePage routes onOpenStore to store:<name>')
})

test('RD12 stopped machine keeps SQLite rows and marks cached size visibly in EN and ZH', () => {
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

test('RD12 SQLite table header exposes keyboard-focusable sort buttons with aria-sort', () => {
  for (const lang of ['en', 'zh']) {
    localStorage.removeItem('layerfs.machineStoreKind')
    const st = makeT(M.storageLocales[lang], M.storageLocales.en)
    const html = renderToStaticMarkup(
      createElement(M.MachinesProvider, { props: makeMachinesProps(lang, () => {}) },
        createElement(M.MachineStores, {
          machine: 'native', view: baseView, t: st,
          now: 10_000, actionsFor: noopActions,
          onPushHere: () => {}, onAttachStore: () => {}, onOpenStore: () => {},
        }))
    )
    const tableHead = html.slice(html.indexOf('data-sqlite-here="native"'), html.indexOf('<ul'))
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

test('RD12 sortSqliteEntries & nextSqliteSort cover name/projects/size asc/desc and keep unread size last', () => {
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
