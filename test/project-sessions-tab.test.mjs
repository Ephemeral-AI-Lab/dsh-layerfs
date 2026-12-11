// The project page's Sessions tab and New session (docs/specs/sessions-bind-by-use.md §5):
// the shared order (running first, then the latest call on the project), the state words,
// the New session draft, the tab and the buttons on the page, the Sessions tab and the Peek,
// and DSH's public seam the button uses (UiWorkspace.startSession with a prompt).
//   node --test test/project-sessions-tab.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
const src = (path) => readFileSync(join(root, path), 'utf8')
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-project-sessions-'))
test.after(() => rmSync(out, { recursive: true, force: true }))

for (const name of ['localStorage', 'sessionStorage']) {
  if (globalThis[name]) continue
  const store = new Map()
  globalThis[name] = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => { store.set(k, String(v)) }, removeItem: (k) => { store.delete(k) } }
}

// DSH's packages are stubbed: a Button is a <button> with its title and data attributes.
const stubDsh = {
  name: 'project-sessions-stubs',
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
        Button: `({ children, disabled, variant, title, ...rest }) => createElement('button', { type: 'button', 'data-variant': variant, disabled: !!disabled, title, 'data-new-session': rest['data-new-session'] }, children)`,
      }
      return {
        contents: [
          `import { createElement } from 'react'`,
          `const fallback = ({ children }) => createElement('span', null, children)`,
          `export default fallback`,
          ...[...names].map((n) => `export const ${n} = ${rich[n] ?? 'fallback'}`),
        ].join('\n'),
        loader: 'js',
      }
    })
  },
}

await build({
  absWorkingDir: root,
  stdin: {
    contents: [
      "export { locales } from './src/client/storage/locale.ts'",
      "export { newSessionPrompt, runningCount, sessionLook, sessionsRunningFirst } from './src/client/storage/project-sessions.ts'",
      "export { ProjectSessions } from './src/client/storage/ProjectSessions.tsx'",
      "export { keepPrefetched } from './src/client/ui/use-query.ts'",
    ].join('\n'),
    resolveDir: root,
    loader: 'tsx',
  },
  outfile: join(out, 'm.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  external: ['react', 'react-dom', 'react/jsx-runtime'],
  jsx: 'automatic',
  loader: { '.module.css': 'local-css', '.css': 'css' },
  logLevel: 'error',
  plugins: [stubDsh],
})
const M = await import(pathToFileURL(join(out, 'm.mjs')).href)

const makeT = (lang = 'en') => (key, values) => {
  const raw = M.locales[lang][key] ?? key
  return values ? raw.replace(/\{(\w+)\}/g, (_, k) => (values[k] == null ? `{${k}}` : String(values[k]))) : raw
}

const row = (sessionId, updatedAt, extra = {}) => ({ sessionId, title: sessionId, local: true, updatedAt, state: 'bound', executionState: 'active', ...extra })

test('the shared order: running sessions first, then by the latest call on the project, newest first', () => {
  const rows = [row('a', 300), row('b', 100), row('c', 500), row('d', 200), row('e', 400, { local: false })]
  const running = (id) => id === 'b' || id === 'd' || id === 'e'
  // b and d run (newest call first among them); a stored row is never running; the rest by latest call
  assert.deepEqual(M.sessionsRunningFirst(rows, running).map((x) => x.sessionId), ['d', 'b', 'c', 'e', 'a'])
  // nothing runs: plain latest call first
  assert.deepEqual(M.sessionsRunningFirst(rows, () => false).map((x) => x.sessionId), ['c', 'e', 'a', 'd', 'b'])
  // equal rows keep the order they came in
  assert.deepEqual(M.sessionsRunningFirst([row('x', 1), row('y', 1), row('z', 1)], () => false).map((x) => x.sessionId), ['x', 'y', 'z'])
  assert.equal(M.sessionsRunningFirst(rows, running).length, rows.length)
  assert.equal(M.runningCount(rows, running), 2, 'the stored row is not counted')
})

test('a session\'s state: Active only while DSH runs it (a bound row\'s executionState is not enough), Interrupted, In Store, else Idle', () => {
  const t = makeT('en')
  const runs = (id) => id === 'on'
  assert.deepEqual(M.sessionLook(row('on', 1), runs), { kind: 'running', words: 'ptActive', tone: 'success' })
  assert.equal(M.sessionLook(row('off', 1), runs).kind, 'idle', 'a bound session that is not running is idle')
  assert.equal(t(M.sessionLook(row('off', 1), runs).words), 'Idle')
  assert.deepEqual(M.sessionLook(row('off', 1, { executionState: 'interrupted' }), runs), { kind: 'interrupted', words: 'ptInterrupted', tone: 'warning' })
  assert.equal(M.sessionLook(row('on', 1, { local: false }), runs).kind, 'stored')
})

test('the New session draft names the project and is in both dictionaries', () => {
  assert.equal(M.newSessionPrompt('st/app', makeT('en')), 'Work on LayerFS project st/app: ')
  const zh = M.newSessionPrompt('st/app', makeT('zh'))
  assert.match(zh, /st\/app/)
  assert.notEqual(zh, M.newSessionPrompt('st/app', makeT('en')))
  for (const key of ['newSessionDraft', 'sessionsNew', 'sessionsNewTitle', 'sessionsNone', 'sessionsNoneBody', 'tabSessions', 'colLastCall', 'colLastCallTitle', 'colBranchTitle']) {
    assert.ok(M.locales.en[key], `en ${key}`)
    assert.ok(M.locales.zh[key], `zh ${key}`)
  }
  assert.equal(M.locales.en.sessionsNone, 'No session has used this project yet')
})

/** A fake api: `sessions.list` answers come from the prefetch hints; DSH's catalog says which run. */
function fakeApi(running = []) {
  const ops = []
  return {
    ops,
    op: async (name, args) => { ops.push([name, args]); return { sessions: [] } },
    call: async () => ({}),
    onEvent: () => () => {},
    runningSessionIds: () => running,
    onSessions: () => () => {},
    newSession: async () => {},
  }
}

test('the Sessions tab lists the sessions running first, with state, Branch and latest call; each row opens', () => {
  const now = Date.now()
  M.keepPrefetched('sessions-local:st/app::true', { sessions: [
    row('session-old', now - 3_600_000, { title: 'Old idle', branch: 'task/old' }),
    row('session-new', now - 60_000, { title: 'New idle', branch: 'task/new' }),
    row('session-run', now - 7_200_000, { title: 'Running one', branch: 'task/run' }),
  ] })
  const html = renderToStaticMarkup(createElement(M.ProjectSessions, { api: fakeApi(['session-run']), t: makeT('en'), project: 'st/app', tick: 0, store: { name: 'st', kind: 'sqlite', state: 'ready' } }))
  const order = [...html.matchAll(/data-session="([^"]+)"/g)].map((m) => m[1])
  assert.deepEqual(order, ['session-run', 'session-new', 'session-old'])
  assert.match(html, /data-session="session-run" data-session-state="running"/)
  assert.match(html, /data-session="session-new" data-session-state="idle"/)
  for (const branch of ['task/run', 'task/new', 'task/old']) assert.ok(html.includes(`>${branch}</code>`), branch)
  assert.match(html, />Latest call</)
  assert.match(html, /role="link"/)
  assert.match(html, /data-new-session="st\/app"/, 'New session in the tab header')
})

test('the Sessions tab\'s empty state says no session has used the project and offers New session', () => {
  M.keepPrefetched('sessions-local:st/empty::true', { sessions: [row('draft', 1, { state: 'pending' })] })
  const html = renderToStaticMarkup(createElement(M.ProjectSessions, { api: fakeApi(), t: makeT('en'), project: 'st/empty', tick: 0 }))
  assert.match(html, /No session has used this project yet/)
  assert.match(html, /data-new-session="st\/empty"/)
  assert.doesNotMatch(html, /data-session="draft"/, 'a draft is not one of its sessions')
})

test('a broken Store lists its sessions but neither opens nor starts one', () => {
  M.keepPrefetched('sessions-local:st/down::true', { sessions: [row('s1', 1)] })
  const html = renderToStaticMarkup(createElement(M.ProjectSessions, { api: fakeApi(), t: makeT('en'), project: 'st/down', tick: 0, store: { name: 'st', kind: 'postgresql', state: 'broken' } }))
  assert.match(html, /data-session="s1"/)
  assert.doesNotMatch(html, /role="link"/)
  assert.match(html, /<button type="button" data-variant="outline" disabled=""[^>]*data-new-session="st\/down"/)
})

test('the project page has a Sessions tab after Workspaces and a New session action; the tab reuses the Peek\'s read', () => {
  const page = src('src/client/storage/ProjectPage.tsx')
  assert.match(page, /type Tab = 'files' \| 'history' \| 'workspaces' \| 'sessions' \| 'stats'/)
  const tabs = page.slice(page.indexOf('const tabs:'), page.indexOf('\n  ]', page.indexOf('const tabs:')))
  assert.deepEqual([...tabs.matchAll(/value: '(\w+)'/g)].map((m) => m[1]), ['files', 'history', 'workspaces', 'sessions', 'stats'])
  assert.match(page, /\{ value: 'sessions', label: t\('tabSessions'\) \}/)
  assert.match(page, /tab === 'sessions' \? \(\s*<ProjectSessions key=\{project\}/)
  // the header action sits beside Refresh and the actions menu
  const actions = page.slice(page.indexOf('actions={('), page.indexOf('<MoreMenu'))
  assert.match(actions, /<NewSessionButton api=\{api\} t=\{t\} project=\{project\} store=\{store\} \/>/)
  const tab = src('src/client/storage/ProjectSessions.tsx')
  assert.match(tab, /useProjectSessions\(api, project, true\)/, 'the Peek\'s hook (cache, coalesced layerfs-session rereads)')
  assert.match(tab, /sessionsRunningFirst\(countedSessions\(read\.sessions\), isRunning\)/)
  assert.match(tab, /api\.op\('sessions\.open', \{ sessionId, project \}\)/)
  assert.match(tab, /<Section title=\{t\('sessions'\)\} count=\{String\(sessions\.length\)\} actions=\{sessions\.length \? create : undefined\}>/)
})

test('the Peek orders its sessions the same way and has New session beside Export', () => {
  const table = src('src/client/storage/ProjectTable.tsx')
  assert.match(table, /sessionsRunningFirst\(countedSessions\(read\.sessions\), isRunning\)/)
  assert.match(table, /const look = sessionLook\(x, isRunning\)/)
  const actions = table.slice(table.indexOf('actions={(', table.indexOf('function ProjectPeek')), table.indexOf('open={{ label: t(\'ovOpen\')'))
  assert.ok(actions.indexOf("t('sessionsNew')") > -1 && actions.indexOf("t('sessionsNew')") < actions.indexOf("t('export_menu')"), 'New session sits before Export')
  assert.match(actions, /fresh\.start\(newSessionPrompt\(key, t\)\)/)
  assert.match(actions, /disabled=\{down \|\| fresh\.busy\}/)
  // the row's "N agents" chip counts the same running sessions
  assert.match(table, /const active = local \? runningCount\(local, isRunning\) : 0/)
})

test('New session uses DSH\'s public UiWorkspace.startSession with the draft; the current workspace, else Scratch', () => {
  const api = src('src/client/api.ts')
  assert.match(api, /newSession\(prompt: string\): Promise<void>/)
  assert.match(api, /let target = currentWorkspaceId\(\)/)
  assert.match(api, /op<\{ workspaceId\?: string \}>\('sessions\.prepareScratch', \{ navigate: false \}\)/)
  assert.match(api, /nav\.startSession\(target, \{ prompt, whenDraftExists: key === lastStarted \? 'keep' : 'append' \}\)/, 'appends to a draft, but the same project again on the same workspace keeps it (no second copy)')
  const index = src('src/client/index.tsx')
  assert.match(index, /ui\.startSession\(workspaceId, options\)/)
  assert.match(index, /s\?\.running === true/)
  // no DSH internals: the seam is the service's own method
  assert.doesNotMatch(index, /from '@deepseek-ai\/[^'"]+\/(src|lib|dist)\//)
})
