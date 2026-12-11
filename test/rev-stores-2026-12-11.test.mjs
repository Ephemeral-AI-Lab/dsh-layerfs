// The stores area's review of the 2026-12-11 fix branches and design-spec pass:
// what the review found broken in Home, the Store page and their dialogs.
//   node --test test/rev-stores-2026-12-11.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
const src = (p) => readFileSync(join(root, p), 'utf8')
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-rev-stores-'))
await build({
  absWorkingDir: root,
  stdin: {
    contents: [
      "export { lastSessionOf, countedSessions } from './src/client/storage/project-list.ts'",
      "export { locales as storageLocales } from './src/client/storage/locale.ts'",
    ].join('\n'),
    resolveDir: root, loader: 'ts',
  },
  outfile: join(out, 'm.mjs'), bundle: true, format: 'esm', platform: 'neutral', target: 'es2022', logLevel: 'warning', packages: 'external',
})
const M = await import(pathToFileURL(join(out, 'm.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))

test('a draft session neither dates a project nor moves it up: the row, its first paint and its Peek agree', () => {
  const sessions = [
    { sessionId: 'old', state: 'bound', updatedAt: 1_000 },
    // opened from New session or Import and open, nothing sent: not counted (tutorial issue 21)
    { sessionId: 'draft', state: 'pending', updatedAt: 9_000 },
  ]
  assert.equal(M.lastSessionOf(sessions), 1_000)
  assert.equal(M.lastSessionOf([{ sessionId: 'draft', state: 'pending', updatedAt: 9_000 }]), null, 'a project with only a draft has no last session')
  assert.equal(M.lastSessionOf(null), null)
  assert.equal(M.lastSessionOf([]), null)
  // the Peek's list and count, and the first paint's count, use the same filter as the row
  const table = src('src/client/storage/ProjectTable.tsx')
  // (running first since 2026-12-11: the Sessions tab and the Peek share the order, project-sessions.ts)
  assert.match(table, /const sessions = useMemo\(\(\) => sessionsRunningFirst\(countedSessions\(read\.sessions\), isRunning\), \[read\.sessions, isRunning\]\)/)
  assert.doesNotMatch(table, /const local = r\.sessions\n/, 'EarlyCard counts drafts no more')
})

test('the Push dialog\'s title reads whole with the size after it (it said "Push st-a to · 1.0 MB")', () => {
  for (const lang of ['en', 'zh']) {
    const L = M.storageLocales[lang]
    for (const key of ['pushTitle', 'moveTitle']) {
      const title = `${L[key].replace('{store}', 'st-a')} · 1.0 MB`
      assert.doesNotMatch(title, / to · |到 · /, `${lang}.${key}: ${title}`)
    }
  }
})

test('a phone keeps a Store\'s project names and machine names readable (one letter a line at 390 px)', () => {
  const css = src('src/client/storage/Storage.module.css')
  const phone = css.slice(css.indexOf('@media (max-width: 640px) {\n  .spHead { display: none; }'))
  assert.ok(phone.length > 0, 'the Store projects table has a phone layout')
  assert.match(phone, /\.spRow, \.spTable\[data-open='none'\] \.spRow \{ grid-template-columns: minmax\(0, 1fr\) auto 28px;/)
  assert.match(phone, /\.spRow > \.spOpen, \.spRow > \.spLast \{ grid-column: 1 \/ -1;/)
  // the machine row wraps its "can't detach" reason under the machine instead of squeezing the name
  assert.match(css, /@media \(max-width: 640px\) \{\n  \.smMachine \{ flex-wrap: wrap;[^}]*\}\n  \.smMachine > \.stRowMain \{ flex: 1 1 160px; \}\n  \.smBlocked \{ flex-basis: 100%;/)
  assert.match(src('src/client/storage/StoreMachines.tsx'), /className=\{`\$\{css\.ssSub\} \$\{css\.smBlocked\}`\} data-detach-blocked/)
  const rows = src('src/client/storage/StoreSummary.tsx')
  assert.match(rows, /<span role="cell" className=\{css\.spOpen\}>/)
  assert.match(rows, /<span role="cell" className=\{`\$\{css\.ssSub\} \$\{css\.spLast\}`\}>\{last\}<\/span>/)
})

test('dialog heads take no purpose, icon or tone any more: the props are gone, not silently ignored', () => {
  const frame = src('src/client/ui/DialogFrame.tsx')
  assert.doesNotMatch(frame, /purpose\?:|icon\?:|tone\?:|DialogTone/)
  assert.doesNotMatch(src('src/client/ui/ConfirmDialog.tsx'), /icon\?:/)
  assert.doesNotMatch(src('src/client/ui/dialog.module.css'), /^\.icon \{/m)
  // a long project name in the project dialog's one-line title is whole in its tip
  assert.match(src('src/client/projects/setup/ProjectDialog.tsx'), /<h2 className=\{css\.title\} title=\{title\}>\{title\}<\/h2>/)
})
