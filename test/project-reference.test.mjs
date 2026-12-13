// `@` LayerFS project references (docs/specs/sessions-bind-by-use.md §4): the
// shared mention form, the composer source (candidate list, filter, insert
// payload, codec, kept catalog) and the host's `agent/pre-step` projection
// (readable text, one context message after the citing message, nothing bound).
//   node --test test/project-reference.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { formatProjectMention, parseProjectMentions, PROJECT_REFERENCE_SOURCE } from '../src/shared/project-reference.ts'
import { createProjectSource, projectCandidates, projectInsert, CATALOG_KEEP_MS, MAX_CANDIDATES } from '../src/client/reference/project-source.ts'
import { locales } from '../src/client/reference/locale.ts'
import { expandProjectReferences, registerProjectReference, renderProjectContext, PROJECT_REFERENCE_KIND, BRANCH_READ_MS } from '../src/host/sessions/project-reference.ts'

const fill = (text, vars = {}) => text.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? `{${k}}`))
const tOf = (lang) => (key, vars) => fill(locales[lang][key] ?? key, vars)
const en = tOf('en')
const zh = tOf('zh')

const ROWS = [
  { key: 'lab/layerfs', name: 'layerfs', store: 'lab', kind: 'postgresql', machine: 'docker' },
  { key: 'lab/dsh-layerfs', name: 'dsh-layerfs', store: 'lab', kind: 'postgresql', machine: 'docker' },
  { key: 'notes/layer-cake', name: 'layer-cake', store: 'notes', kind: 'sqlite', machine: null },
  { key: 'old/gone', name: 'gone', store: 'old', kind: 'sqlite', machine: null, catalogState: 'removed' },
  { key: 'pg/far', name: 'far', store: 'pg', kind: 'postgresql', machine: 'vm1', catalogState: 'unavailable' },
]

test('the mention round-trips; other text and malformed keys stay as written', () => {
  const m = formatProjectMention('lab/layerfs')
  assert.equal(m, '@[lab/layerfs](layerfs-project:lab/layerfs)')
  const parsed = parseProjectMentions(`look at ${m} and ${m}, then @[x](layerfs-project:no-slash) and @src/a.ts`)
  assert.deepEqual(parsed.projects, ['lab/layerfs'])
  assert.equal(parsed.text, 'look at @lab/layerfs and @lab/layerfs, then @[x](layerfs-project:no-slash) and @src/a.ts')
  assert.throws(() => formatProjectMention('a b/c'))
  // DSH's session mention is another scheme: untouched
  assert.equal(parseProjectMentions('@[t](dsh-session:abc)').text, '@[t](dsh-session:abc)')
})

test('candidates: every listed project, filtered as typed, prefix first, removed left out', () => {
  const all = projectCandidates(ROWS, '', en)
  assert.deepEqual(all.map((c) => c.name), ['lab/dsh-layerfs', 'lab/layerfs', 'notes/layer-cake', 'pg/far'])
  assert.deepEqual(projectCandidates(ROWS, 'LAYER', en).map((c) => c.name), ['lab/layerfs', 'notes/layer-cake', 'lab/dsh-layerfs'])
  assert.deepEqual(projectCandidates(ROWS, 'lab/', en).map((c) => c.name), ['lab/dsh-layerfs', 'lab/layerfs'])
  assert.deepEqual(projectCandidates(ROWS, 'nothing', en), [])
  const row = projectCandidates(ROWS, 'lab/layerfs', en)[0]
  assert.deepEqual(row, { name: 'lab/layerfs', description: 'PostgreSQL · docker', section: 'LayerFS projects', value: 'lab/layerfs' })
  assert.equal(projectCandidates(ROWS, 'cake', en)[0].description, 'SQLite')
  assert.equal(projectCandidates(ROWS, 'far', en)[0].description, 'PostgreSQL · vm1 · unavailable')
  assert.equal(projectCandidates(ROWS, 'far', zh)[0].description, 'PostgreSQL · vm1 · 不可用')
  assert.equal(projectCandidates(ROWS, 'cake', zh)[0].section, 'LayerFS 项目')
  const many = Array.from({ length: 80 }, (_, i) => ({ key: `s/p${String(i).padStart(2, '0')}` }))
  assert.equal(projectCandidates(many, '', en).length, MAX_CANDIDATES)
  const icon = () => null
  assert.equal(projectCandidates(ROWS, 'cake', en, icon)[0].icon, icon)
})

test('en and zh have the same keys', () => {
  assert.deepEqual(Object.keys(locales.zh).sort(), Object.keys(locales.en).sort())
})

test('a pick inserts a chip; the codec sends the mention and copies readable text', async () => {
  const source = createProjectSource({ load: async () => ROWS, t: en })
  assert.equal(source.trigger, '@')
  assert.equal(source.name, PROJECT_REFERENCE_SOURCE)
  const candidate = projectCandidates(ROWS, 'lab/layerfs', en)[0]
  const outcome = source.onPick({ candidate, action: 'pick', via: 'menu' })
  assert.deepEqual(outcome, { insert: { source: 'layerfs-project', ref: 'lab/layerfs', label: 'lab/layerfs', clipboardText: '@lab/layerfs' } })
  assert.deepEqual(outcome.insert, projectInsert('lab/layerfs'))
  assert.equal(source.codec.clipboardText('lab/layerfs'), '@lab/layerfs')
  assert.equal(await source.codec.serialize('lab/layerfs', new AbortController().signal), '@[lab/layerfs](layerfs-project:lab/layerfs)')
  assert.equal(source.onPick({ candidate: { name: 'bad' } }), undefined)
})

test('the catalog is read once, kept, read again after a change or its age, and a failed reread keeps the last answer', async () => {
  let clock = 0
  let reads = 0
  let fail = false
  let rows = ROWS
  const source = createProjectSource({ load: async () => { reads++; if (fail) throw new Error('down'); return rows }, t: en, now: () => clock })
  const signal = new AbortController().signal
  source.warm({ sessionId: 's' })
  await source.candidates({}, { query: 'lab', signal })
  await source.candidates({}, { query: 'labx', signal })
  assert.equal(reads, 1)
  rows = [...ROWS, { key: 'lab/new', name: 'new', store: 'lab', kind: 'sqlite' }]
  source.invalidate()
  assert.deepEqual((await source.candidates({}, { query: 'new', signal })).map((c) => c.name), ['lab/new'])
  assert.equal(reads, 2)
  clock += CATALOG_KEEP_MS + 1
  fail = true
  assert.equal((await source.candidates({}, { query: 'new', signal })).length, 1)
  assert.equal(reads, 3)
  // a quoted `@"…` token is a file path
  assert.deepEqual(await source.candidates({}, { query: 'lab', quoted: true, signal }), [])
  // no answer yet and the read fails: the group drops (the pipeline removes a failed source silently)
  const cold = createProjectSource({ load: async () => { throw new Error('down') }, t: en })
  await assert.rejects(cold.candidates({}, { query: '', signal }))
})

// ------------------------------------------------------------------ host

const kit = {
  createUserMessage: ({ content, source }) => ({ id: 'ctx', role: 'user', content, source }),
  freezeMessage: (m) => Object.freeze({ ...m }),
}
const CATALOG = [
  { projectId: '1', key: 'lab/layerfs', name: 'layerfs', store: 'lab', kind: 'postgresql', machine: 'docker', created: 1, lastSeen: 1 },
  { projectId: '2', key: 'old/gone', name: 'gone', store: 'old', kind: 'sqlite', machine: null, created: 1, lastSeen: 1, catalogState: 'removed' },
]
const user = (text, id = 'u1') => ({ id, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] })
const deps = (over = {}) => {
  const calls = { catalog: 0, branches: [] }
  return {
    calls,
    deps: {
      catalog: async () => { calls.catalog++; return CATALOG },
      branches: async (key) => { calls.branches.push(key); return ['dsh.project.abc', 'feature-x', 'main', 'dsh.ab12'] },
      kit: async () => kit,
      ...over,
    },
  }
}

test('a mention becomes readable text followed by one context block; other messages pass unchanged', async () => {
  const { deps: d, calls } = deps()
  const plain = user('no reference here', 'u0')
  const steering = { id: 'x', source: { kind: 'working-directory' }, content: [{ type: 'text', text: '@[a/b](layerfs-project:a/b)' }] }
  const out = await expandProjectReferences([plain, user(`fix ${formatProjectMention('lab/layerfs')} please`), steering], d)
  assert.equal(out.length, 4)
  assert.equal(out[0], plain)
  assert.equal(out[1].content[0].text, 'fix @lab/layerfs please')
  assert.equal(out[1].id, 'u1')
  assert.equal(out[3], steering, 'only direct user messages are read')
  const ctx = out[2]
  assert.deepEqual(ctx.source, { kind: PROJECT_REFERENCE_KIND, form: 'notice', summary: 'LayerFS project lab/layerfs', projects: ['lab/layerfs'] })
  const text = ctx.content[0].text
  assert.match(text, /^## LayerFS project reference/)
  assert.match(text, /binds nothing/)
  assert.match(text, /- `lab\/layerfs`: Store `lab` \(PostgreSQL\), machine `docker`; Branches: `main`, `feature-x`, `dsh\.ab12`\./)
  assert.doesNotMatch(text, /dsh\.project\./)
  assert.match(text, /"\$DSH_LAYERFS_CLI"/)
  assert.match(text, /develop-in-layerfs/)
  assert.equal(calls.catalog, 1)
  assert.deepEqual(calls.branches, ['lab/layerfs'])
})

test('unknown and removed projects are described as such, several in one block, deduplicated', async () => {
  const { deps: d } = deps()
  const text = `${formatProjectMention('lab/layerfs')} vs ${formatProjectMention('old/gone')} vs ${formatProjectMention('no/such')} and ${formatProjectMention('lab/layerfs')}`
  const out = await expandProjectReferences([user(text)], d)
  assert.equal(out.length, 2)
  assert.equal(out[0].content[0].text, '@lab/layerfs vs @old/gone vs @no/such and @lab/layerfs')
  assert.deepEqual(out[1].source.projects, ['lab/layerfs', 'old/gone', 'no/such'])
  assert.match(out[1].content[0].text, /these LayerFS projects/)
  assert.match(out[1].content[0].text, /- `old\/gone`: not in this app's LayerFS catalog/)
  assert.match(out[1].content[0].text, /- `no\/such`: not in this app's LayerFS catalog/)
})

test('a slow or failing Branch read is left out instead of holding the turn', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { deps: d } = deps({ branches: () => new Promise(() => {}) })
  const pending = expandProjectReferences([user(formatProjectMention('lab/layerfs'))], d)
  await new Promise((resolve) => setImmediate(resolve))
  t.mock.timers.tick(BRANCH_READ_MS)
  const out = await pending
  assert.match(out[1].content[0].text, /- `lab\/layerfs`: Store `lab` \(PostgreSQL\), machine `docker`\.$/m)
  const { deps: failing } = deps({ branches: async () => { throw new Error('busy') } })
  assert.doesNotMatch((await expandProjectReferences([user(formatProjectMention('lab/layerfs'))], failing))[1].content[0].text, /Branches/)
})

test('the block names the skill pointer and binds nothing (render alone)', () => {
  const text = renderProjectContext([{ key: 'a/b', row: { store: 'a', kind: 'sqlite', machine: null }, branches: Array.from({ length: 12 }, (_, i) => `b${i}`) }])
  assert.match(text, /this LayerFS project/)
  assert.match(text, /\(\+4 more\)/)
  assert.match(text, /never a bare `layerfs`/)
})

test('the pre-step listener rewrites the entered batch, leaves a rejection alone, and sends the message as written when the catalog fails', async () => {
  const listeners = []
  const warnings = []
  const ctx = { on: (name, fn) => listeners.push({ name, fn }), logger: () => ({ warn: (...a) => warnings.push(a) }) }
  const { deps: d } = deps()
  registerProjectReference(ctx, d)
  assert.deepEqual(listeners.map((l) => l.name), ['agent/pre-step'])
  const fn = listeners[0].fn
  const signal = new AbortController().signal
  const entered = await fn({ signal }, async () => ({ kind: 'enter', messages: [user(formatProjectMention('lab/layerfs'))] }))
  assert.equal(entered.kind, 'enter')
  assert.equal(entered.messages.length, 2)
  assert.deepEqual(await fn({ signal }, async () => ({ kind: 'reject' })), { kind: 'reject' })
  const broken = { ...d, kit: async () => { throw new Error('no llm') } }
  const listeners2 = []
  registerProjectReference({ on: (n, f) => listeners2.push(f), logger: () => ({ warn: (...a) => warnings.push(a) }) }, broken)
  const raw = user(formatProjectMention('lab/layerfs'))
  const asWritten = await listeners2[0]({ signal }, async () => ({ kind: 'enter', messages: [raw] }))
  assert.deepEqual(asWritten.messages, [raw])
  assert.equal(warnings.length, 1)
})

test('sent text: `@<store>/<project>` of a listed project is a project node, not a file path', async () => {
  const { projectTextRule, projectKeys, PROJECT_TEXT_ID } = await import('../src/client/reference/project-source.ts')
  const keys = projectKeys(ROWS)
  assert.deepEqual([...keys].sort(), ['lab/dsh-layerfs', 'lab/layerfs', 'notes/layer-cake', 'pg/far'])
  const rule = projectTextRule(keys)
  assert.equal(rule.id, PROJECT_TEXT_ID)
  assert.ok(rule.order < 30, 'ahead of DSH\'s file rule at the same start')
  const text = 'look at @lab/layerfs, @lab/layerfsx and x@lab/layerfs then @notes/layer-cake.'
  assert.deepEqual(rule.match(text, 0), { id: 'layerfs-project', start: 8, end: 20, data: { project: 'lab/layerfs' } })
  // a longer token that is not a key, and an `@` inside a word, are not references
  assert.deepEqual(rule.match(text, 9), { id: 'layerfs-project', start: 59, end: 76, data: { project: 'notes/layer-cake' } })
  assert.equal(rule.match('@old/gone', 0), undefined, 'removed projects are not listed')
  assert.equal(projectTextRule(new Set()).match('@lab/layerfs', 0), undefined)
})

test('each catalog answer reaches onCatalog', async () => {
  const seen = []
  const source = createProjectSource({ load: async () => ROWS, t: en, onCatalog: (rows) => seen.push(rows.length) })
  await source.candidates({}, { query: '', signal: new AbortController().signal })
  assert.deepEqual(seen, [ROWS.length])
})
