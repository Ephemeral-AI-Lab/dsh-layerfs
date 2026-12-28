// DeepSeek Harness attribution in LayerFS views: the shared display adapter
// keeps Host/Agent/background and direct/reconciled/imported/manual/unknown
// distinct, and the client renders the unified brand copy without re-inferring
// sessions or leaking command arguments.
//   node --test test/harness-brand.test.mjs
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
const out = mkdtempSync(join(root, 'lib', '.test-harness-brand-'))

// DSH's packages are stubbed: StateChip and the brand component are real, their
// primitive controls render as simple spans/buttons. This keeps the SSR text
// assertions independent of the installed DSH build.
const stubDsh = {
  name: 'harness-brand-stubs',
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
      return {
        contents: [
          `import { createElement } from 'react'`,
          `const fallback = ({ children }) => createElement('span', null, children)`,
          `export default fallback`,
          ...[...names].map((n) => `export const ${n} = fallback`),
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
      "export * from './src/shared/harness-brand.ts'",
      "export { BrandLine, AttributionChip, HarnessCallContext, HarnessCommitContext, HarnessSessionLabel, HarnessBrandLoading, HarnessBrandEmpty, HarnessOfflineNote } from './src/client/ui/HarnessBrand.tsx'",
      "export { harnessBrandEn, harnessBrandZh } from './src/client/ui/harness-brand-locale.ts'",
      "export { locales as logLocales } from './src/client/logs/locale.ts'",
      "export { filesEn, filesZh } from './src/client/files/locale.ts'",
      "export { locales as viewLocales } from './src/client/views/locale.ts'",
      "export { locales as storageLocales } from './src/client/storage/locale.ts'",
      "export { locales as machineLocales } from './src/client/machines/locale.ts'",
    ].join('\n'),
    resolveDir: root,
    loader: 'tsx',
  },
  outfile: join(out, 'brand.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  logLevel: 'error',
  jsx: 'automatic',
  loader: { '.module.css': 'local-css', '.css': 'css' },
  external: ['react', 'react-dom', 'react/jsx-runtime'],
  plugins: [stubDsh],
})
const M = await import(pathToFileURL(join(out, 'brand.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))

const fill = (text, vars = {}) => String(text).replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? `{${k}}`))
const makeT = (dict) => (key, vars) => fill(dict[key] ?? key, vars)
const t = makeT(M.harnessBrandEn)
const tZh = makeT(M.harnessBrandZh)
const htmlOf = (Component, props) => renderToStaticMarkup(createElement(Component, props))
const plain = (html) => html.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#x27;/g, "'").replace(/&quot;/g, '"')

const COMMIT = 'a'.repeat(66)
const line = (extra = {}) => ({ v: 1, at: 1, ms: 1, client: 'cli', argv: ['workspace', 'commit', 'ws', '--message', '<redacted>'], outcome: 'ok', ...extra })
const directLabel = {
  sessionId: 'session-abc12345', title: 'Fix layout', origin: 'tool', turn: 2,
  toolCallId: 'call-abc12345', match: 'tag',
  checkpoint: { kind: 'turn', turn: 2, changed: 1, saved: true },
}

test('a direct Agent call is direct and its turn checkpoint Commit belongs to this session', () => {
  const input = line({
    caller: 'dsh_session-abc12345', tag: 'call-abc12345:r1', writes: true,
    dsh: directLabel, commit: COMMIT, kind: 'Committed',
  })
  const before = JSON.stringify(input.argv)
  const brand = M.harnessBrandOfLine(input)
  assert.equal(JSON.stringify(input.argv), before, 'branding never edits the command args')
  assert.equal(brand.fromHarness, true)
  assert.equal(brand.poweredBy, 'DeepSeek Harness')
  assert.equal(brand.callOrigin, 'agent')
  assert.equal(brand.attribution, 'direct')
  assert.equal(brand.sessionId, 'session-abc12345')
  assert.equal(brand.sessionTitle, 'Fix layout')
  assert.equal(brand.turn, 2)
  assert.equal(brand.toolCallId, 'call-abc12345')
  assert.deepEqual(brand.commit, { id: COMMIT, createdBySession: true, attribution: 'direct' })
})

test('Host saves, Agent tool calls and background polling stay visibly distinct', () => {
  const host = M.harnessBrandOfLine(line({
    caller: 'dsh_session-abc12345', tag: 'host.checkpoint:r1', writes: true, commit: COMMIT, kind: 'Committed',
    dsh: { ...directLabel, origin: 'host', toolCallId: undefined },
  }))
  assert.equal(host.callOrigin, 'host')
  assert.notEqual(host.callOrigin, 'agent')
  assert.equal(host.commit.createdBySession, true)

  const background = M.harnessBrandOfLine(line({
    caller: 'dsh_session-abc12345', tag: 'host.view:r2',
    dsh: { ...directLabel, origin: 'host', toolCallId: undefined },
  }))
  assert.equal(background.callOrigin, 'background')
  assert.notEqual(background.callOrigin, 'agent')

  const adminPoll = M.harnessBrandOfLine(line({ caller: 'dsh-admin', tag: undefined }))
  assert.equal(adminPoll.fromHarness, true)
  assert.equal(adminPoll.callOrigin, 'background')
  assert.equal(adminPoll.attribution, 'unknown', 'a background read has no session relationship')
})

test('reconciled, imported, manual and unknown never collapse into direct', () => {
  const reconciled = M.harnessBrandOfLine(line({
    caller: 'dsh_session-abc12345', tag: 'call:r1', writes: true, commit: COMMIT, kind: 'Committed',
    dsh: { ...directLabel, match: 'commit', checkpoint: undefined },
  }))
  assert.equal(reconciled.attribution, 'reconciled')
  assert.equal(reconciled.commit.createdBySession, false)

  const imported = M.harnessBrandOfLine(line({
    caller: 'dsh_session-abc12345', tag: 'call:r1', writes: true, commit: COMMIT, kind: 'Committed', source: 'receipt',
    dsh: directLabel,
  }))
  assert.equal(imported.attribution, 'imported')
  assert.equal(imported.imported, true)
  assert.equal(imported.commit.createdBySession, false)

  const manual = M.harnessBrandOfLine(line({
    caller: 'dsh_session-abc12345', tag: 'host.checkpoint:r1', writes: true, commit: COMMIT, kind: 'Committed',
    dsh: { ...directLabel, origin: 'host', toolCallId: undefined, checkpoint: { kind: 'manual', turn: 2, changed: 1, saved: true } },
  }))
  assert.equal(manual.attribution, 'manual')
  assert.equal(manual.commit.attribution, 'manual')

  const unknown = M.harnessBrandOfLine(line({ caller: 'claude_code_other', tag: 'call:r1' }))
  assert.equal(unknown.fromHarness, false)
  assert.equal(unknown.callOrigin, 'other')
  assert.equal(unknown.attribution, 'unknown')
  assert.notEqual(unknown.attribution, 'direct')

  const unlabeledDsh = M.harnessBrandOfLine(line({ caller: 'dsh_session-abc12345', tag: 'call:r1' }))
  assert.equal(unlabeledDsh.fromHarness, true)
  assert.equal(unlabeledDsh.attribution, 'unknown')
  assert.equal(unlabeledDsh.sessionId, undefined, 'the UI does not parse a raw caller into a session')
})

test('Commit attribution uses structured author evidence and honors explicit weaker fields', () => {
  const direct = M.harnessBrandOfCommit({ id: COMMIT, caller: 'dsh_session-abc12345' }, () => 'Fix layout')
  assert.equal(direct.callOrigin, 'agent')
  assert.equal(direct.attribution, 'direct')
  assert.equal(direct.sessionId, 'session-abc12345')
  assert.equal(direct.sessionTitle, 'Fix layout')
  assert.equal(direct.commit.createdBySession, true)

  const admin = M.harnessBrandOfCommit({ id: COMMIT, caller: 'dsh-admin' })
  assert.equal(admin.fromHarness, true)
  assert.equal(admin.callOrigin, 'host')
  assert.equal(admin.attribution, 'manual')
  assert.equal(admin.commit.createdBySession, false)

  const reconciled = M.harnessBrandOfCommit({ id: COMMIT, caller: 'dsh_session-abc12345', harnessAttribution: 'reconciled' })
  assert.equal(reconciled.attribution, 'reconciled')
  assert.equal(reconciled.commit.createdBySession, false)

  const imported = M.harnessBrandOfCommit({ id: COMMIT, caller: 'dsh_session-abc12345', harnessImported: true })
  assert.equal(imported.attribution, 'imported')
  assert.equal(imported.imported, true)

  const unknown = M.harnessBrandOfCommit({ id: COMMIT, caller: 'someone_else' })
  assert.equal(unknown.fromHarness, false)
  assert.equal(unknown.attribution, 'unknown')
  assert.equal(unknown.commit.createdBySession, false)
})

test('Trajectory ops and checkpoints keep Host, manual, inherited and imported evidence distinct', () => {
  const tool = M.harnessBrandOfTraceOp({
    id: 'r1', origin: 'tool', operation: 'workspace.commit', outcome: 'success', versions: [{ kind: 'Commit', id: COMMIT, effect: 'created', branch: 'b' }],
  }, { sessionId: 'session-abc12345', turn: 3, toolCallId: 'call-1' })
  assert.equal(tool.callOrigin, 'agent')
  assert.equal(tool.attribution, 'direct')
  assert.equal(tool.turn, 3)
  assert.equal(tool.toolCallId, 'call-1')
  assert.equal(tool.commit.createdBySession, true)

  const host = M.harnessBrandOfTraceOp({
    id: 'h1', origin: 'host', operation: 'workspace.commit', outcome: 'success', versions: [],
  }, { sessionId: 'session-abc12345' })
  assert.equal(host.callOrigin, 'host')
  assert.equal(host.commit, undefined)

  const manual = M.harnessBrandOfTraceOp({
    id: 'h2', origin: 'host', operation: 'workspace.commit', outcome: 'success', versions: [],
  }, { sessionId: 'session-abc12345', checkpointKind: 'manual' })
  assert.equal(manual.attribution, 'manual')

  const imported = M.harnessBrandOfTraceOp({
    id: 'r2', origin: 'tool', operation: 'file.write', outcome: 'success', versions: [],
  }, { sessionId: 'session-abc12345', imported: true })
  assert.equal(imported.attribution, 'imported')
  assert.equal(imported.imported, true)

  const checkpoint = M.harnessBrandOfCheckpoint({
    kind: 'turn', commit: COMMIT, branch: 'b', changed: 2, message: 'turn', at: 1,
  }, { sessionId: 'session-abc12345', turn: 1 })
  assert.equal(checkpoint.callOrigin, 'host')
  assert.equal(checkpoint.attribution, 'direct')
  assert.equal(checkpoint.commit.createdBySession, true)

  const manualCheckpoint = M.harnessBrandOfCheckpoint({
    kind: 'manual', commit: COMMIT, branch: 'b', changed: 2, message: 'manual', at: 1,
  }, { sessionId: 'session-abc12345', turn: 1 })
  assert.equal(manualCheckpoint.attribution, 'manual')

  const inherited = M.harnessBrandOfCheckpoint({
    kind: 'turn', commit: COMMIT, branch: 'b', changed: 2, message: 'fork', at: 1, inherited: 'source-session',
  }, { sessionId: 'session-abc12345', turn: 1 })
  assert.equal(inherited.attribution, 'reconciled')
  assert.equal(inherited.commit.createdBySession, false)

  const referenced = M.harnessBrandOfCheckpoint({
    kind: 'restore', commit: COMMIT, branch: 'b', changed: 0, message: 'restore', at: 1,
  }, { sessionId: 'session-abc12345', turn: 1 })
  assert.equal(referenced.commit.createdBySession, false)
})

test('session rows are direct locally and imported when stored', () => {
  const local = M.harnessBrandOfSession({ sessionId: 'session-abc12345', title: 'Fix layout', local: true })
  assert.equal(local.callOrigin, 'agent')
  assert.equal(local.attribution, 'direct')
  assert.equal(local.sessionTitle, 'Fix layout')

  const stored = M.harnessBrandOfSession({ sessionId: 'session-abc12345', local: false })
  assert.equal(stored.attribution, 'imported')
  assert.equal(stored.imported, true)

  const unknown = M.harnessBrandOfSession({})
  assert.equal(unknown.fromHarness, false)
  assert.equal(unknown.attribution, 'unknown')
})

test('the brand copy is unified in English and Chinese across LayerFS dictionaries', () => {
  assert.equal(M.harnessBrandEn.brandPoweredBy, 'LayerFS powered by DeepSeek Harness')
  assert.equal(M.harnessBrandEn.brandCalledBy, 'Called by DeepSeek Harness')
  assert.equal(M.harnessBrandEn.brandSession, 'Harness session')
  assert.equal(M.harnessBrandEn.brandToolCall, 'Harness tool call')
  assert.equal(M.harnessBrandEn.brandCommitCreated, 'Commit created by this Harness session')
  assert.equal(M.harnessBrandEn.brandCallFrom, 'LayerFS call from DeepSeek Harness')
  assert.equal(M.harnessBrandZh.brandPoweredBy, 'LayerFS 由 DeepSeek Harness 提供支持')
  assert.equal(M.harnessBrandZh.brandCommitCreated, '由此 Harness 会话创建的 Commit')
  for (const [name, locales] of [
    ['logs', M.logLocales], ['files', { en: M.filesEn, zh: M.filesZh }], ['views', M.viewLocales],
    ['storage', M.storageLocales], ['machines', M.machineLocales],
  ]) {
    for (const key of ['brandPoweredBy', 'brandCalledBy', 'brandSession', 'brandToolCall', 'brandCommitCreated', 'brandCallFrom']) {
      assert.ok(locales.en[key], `${name}.en.${key}`)
      assert.ok(locales.zh[key], `${name}.zh.${key}`)
    }
  }
})

test('the component renders exact brand copy, distinct attribution and no command arguments', () => {
  const brand = M.harnessBrandOfLine(line({
    caller: 'dsh_session-abc12345', tag: 'call-abc12345:r1', writes: true,
    dsh: directLabel, commit: COMMIT, kind: 'Committed',
  }))
  const html = htmlOf(M.HarnessCallContext, { brand, t })
  const text = plain(html)
  for (const expected of [
    'Called by DeepSeek Harness', 'Harness tool call', 'Harness session', 'Fix layout', 'Turn 2',
    'call-abc', 'Commit created by this Harness session', 'direct',
  ]) assert.ok(text.includes(expected), `missing ${expected} in ${text}`)
  assert.ok(!text.includes('<redacted>'), 'the command arguments are not rendered by the brand component')
  const root = /<span[^>]*data-harness-context[^>]*>/.exec(html)?.[0] ?? ''
  assert.match(root, /aria-label="LayerFS call from DeepSeek Harness"/)
  assert.match(root, /data-call-origin="agent"/)
  assert.match(root, /data-attribution="direct"/)

  const host = htmlOf(M.HarnessCallContext, {
    brand: M.harnessBrandOfLine(line({
      caller: 'dsh_session-abc12345', tag: 'host.checkpoint:r1', writes: true,
      dsh: { ...directLabel, origin: 'host', toolCallId: undefined },
    })), t,
  })
  const hostText = plain(host)
  assert.match(hostText, /Called by DeepSeek Harness/)
  assert.match(hostText, /Host call/)
  assert.doesNotMatch(hostText, /Harness tool call/)

  const background = htmlOf(M.HarnessCallContext, {
    brand: M.harnessBrandOfLine(line({ caller: 'dsh-admin' })), t,
  })
  assert.match(plain(background), /Background polling/)
  assert.doesNotMatch(plain(background), /Agent tool call|Harness tool call/)

  const reconciled = htmlOf(M.HarnessCallContext, {
    brand: M.harnessBrandOfCommit({ id: COMMIT, caller: 'dsh_session-abc12345', harnessAttribution: 'reconciled' }), t,
  })
  const reconciledText = plain(reconciled)
  assert.match(reconciledText, /reconciled/)
  assert.doesNotMatch(reconciledText, /\bdirect\b/)
  assert.match(reconciled, /data-harness-context=""[^>]*data-attribution="reconciled"/)
  assert.match(reconciled, /data-attribution="reconciled"[^>]*title="The Host matched this only by Commit\. It is weaker than a direct receipt link\."/)

  const unknown = htmlOf(M.HarnessCallContext, {
    brand: M.harnessBrandOfCommit({ id: COMMIT, caller: 'someone_else' }), t,
  })
  const unknownText = plain(unknown)
  assert.match(unknownText, /unknown/)
  assert.doesNotMatch(unknownText, /\bdirect\b/)
  assert.match(unknown, /data-harness-context=""[^>]*data-attribution="unknown"/)

  const zh = plain(htmlOf(M.BrandLine, { t: tZh }))
  assert.equal(zh, 'LayerFS 由 DeepSeek Harness 提供支持')
})

test('session labels, loading/empty and offline states are explicit', () => {
  const session = plain(htmlOf(M.HarnessSessionLabel, {
    brand: M.harnessBrandOfSession({ sessionId: 'session-abc12345', title: 'Fix layout', local: true }), t,
  }))
  assert.match(session, /Harness session/)
  assert.match(session, /Fix layout/)
  assert.match(session, /direct/)

  const stored = plain(htmlOf(M.HarnessSessionLabel, {
    brand: M.harnessBrandOfSession({ sessionId: 'session-abc12345', local: false }), t,
  }))
  assert.match(stored, /imported/)
  assert.doesNotMatch(stored, /\bdirect\b/)

  assert.match(plain(htmlOf(M.HarnessBrandLoading, { t })), /Loading Harness attribution/)
  assert.match(plain(htmlOf(M.HarnessBrandEmpty, { t })), /No Harness attribution recorded/)
  const offline = plain(htmlOf(M.HarnessOfflineNote, {
    api: { connected: () => false, onEvent: () => () => {} }, t,
  }))
  assert.match(offline, /Offline/)
  const online = htmlOf(M.HarnessOfflineNote, {
    api: { connected: () => true, onEvent: () => () => {} }, t,
  })
  assert.equal(online, '')
})

test('the pages use the shared brand adapters and never pass brand copy into commands', () => {
  const logs = src('src/client/logs/LogsPage.tsx')
  assert.match(logs, /harnessBrandOfLine/)
  assert.match(logs, /<HarnessCallContext brand=\{brand\} t=\{t\} compact/)
  assert.match(logs, /<BrandLine t=\{t\}/)
  assert.match(logs, /<HarnessOfflineNote api=\{api\} t=\{t\} \/>/)
  assert.match(src('src/client/logs/CallDetail.tsx'), /<HarnessCallContext brand=\{brand\} t=\{t\} \/>/)
  assert.match(src('src/client/views/TrajectoryView.tsx'), /harnessBrandOfTraceOp/)
  assert.match(src('src/client/views/TrajectoryInspector.tsx'), /harnessBrandOfCheckpoint/)
  assert.match(src('src/client/views/TrajectoryInspector.tsx'), /HarnessCallContext/)
  assert.match(src('src/client/files/ProjectHistory.tsx'), /harnessBrandOfCommit/)
  assert.match(src('src/client/files/ProjectHistory.tsx'), /<HarnessCommitContext brand=\{commitBrand\}/)
  assert.match(src('src/client/storage/ProjectSessions.tsx'), /harnessBrandOfSession/)
  assert.match(src('src/client/storage/ProjectSessions.tsx'), /<HarnessSessionLabel brand=\{brand\}/)
  assert.match(src('src/client/views/AgentCommandBlock.tsx'), /harnessBrandOfAgentCommand/)

  const brandComponent = src('src/client/ui/HarnessBrand.tsx')
  assert.doesNotMatch(brandComponent, /parseDshCaller|shortCaller|\.caller\b/, 'the UI component does not infer a caller/session')
  assert.doesNotMatch(brandComponent, /argv|prompt|password|secret|token|absolute path/i, 'the brand component carries no sensitive command data')
  assert.doesNotMatch(brandComponent, /api\.(?:call|op)\(/, 'branding never sends a Host call')
})

test('brand styles stay on semantic tokens and wrap on narrow widths', () => {
  const css = src('src/client/ui/harness-brand.module.css')
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b|rgba?\(/i, 'no literal colours in the brand component')
  assert.doesNotMatch(css, /space-[xy]-/)
  assert.match(css, /\.context\s*\{[^}]*flex-wrap:\s*wrap/)
  assert.match(css, /@media \(max-width: 640px\)/)
  assert.match(css, /\.sessionName\s*\{[^}]*max-width:/)
})
