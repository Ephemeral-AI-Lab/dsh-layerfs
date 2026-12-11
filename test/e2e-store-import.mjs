#!/usr/bin/env node
// End-to-end: what the LayerFS session store does across two DSH servers that
// share one LayerFS home, on the bind-by-use model
// (docs/specs/sessions-bind-by-use.md). DSH "A" (A_DIR) runs the sessions; DSH
// "B" (B_DIR: its own DSH_HOME and plugin state, A's LayerFS folder through
// DSH_LAYERFS_FOLDER) looks for them.
//
// What holds today, and is checked:
// - A session bound by use (its own `"$DSH_LAYERFS_CLI"` calls named the
//   project) has its receipts in A: tool provenance, caller, tag, redacted
//   argv, the version it created, no machine-local path.
// - The store does NOT archive it: `session.mirror` is a no-op (the store's
//   `mirror()` reads only the legacy binding state, `sessions/store.ts`), no
//   `dsh.session.<id>` Branch appears in the project and its sidecar has no
//   `archive`. So B neither lists it in the project nor opens it, by id alone or
//   with the project hint.
// - The two servers read one call log (LayerFS's own: they share the home), so
//   B's Logs show A's tagged lines for that session.
// - A folder session (no LayerFS call) binds nothing and is never stored, so B
//   cannot open it.
//
// Skipped, with reasons (printed as SKIP lines):
// - Archive, list, import, show and continue a session in B, and open one by id
//   alone through the persistence row: the store archives only LEGACY project
//   sessions, sessions bound by use are not archived (a known gap; whether and
//   how to archive them is the owner's decision), and a legacy project session
//   can no longer be made (`sessions.choose` / `session.place` are removed).
//
//   A_DIR=<dev dir A> B_DIR=<dev dir B> node test/e2e-store-import.mjs
// B is a second dev server sharing A's LayerFS folder:
//   DSH_LAYERFS_DEV_DIR=$B_DIR DSH_LAYERFS_FOLDER=$A_DIR/layerfs node scripts/dev.mjs --port <other>
// Isolated: fresh Store/project names per run, cleanup in `finally` (failed runs too).
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { CHROME, createStore, runTurn } from '../tools/e2e-lib.mjs'
import { dismiss } from '../tools/ui.mjs'

const dirA = process.env.A_DIR, dirB = process.env.B_DIR
assert.ok(dirA && dirB, 'A_DIR and B_DIR')
const urlOf = (dir) => readFileSync(join(dir, 'url.txt'), 'utf8').trim()
const step = (m) => console.log(`\n== ${m}`)
const skip = (what, why) => console.log(`SKIP: ${what}: ${why}`)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const browser = await chromium.launch({ executablePath: CHROME, headless: true })

async function open(dir) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 820 } })
  await page.addInitScript(() => { localStorage.setItem('dsh-layerfs:debug', '1') })
  await page.goto(urlOf(dir), { waitUntil: 'networkidle' })
  await page.waitForFunction(() => window.__dshLayerfs, null, { timeout: 30000 })
  await page.waitForTimeout(800)
  await dismiss(page)
  const attempt = (name, args = {}) => page.evaluate(async ([n, a]) => {
    try { return { ok: true, value: await window.__dshLayerfs.op(n, a) } } catch (e) { return { ok: false, code: e.code, message: e.message } }
  }, [name, args])
  const op = async (name, args = {}) => {
    const r = await attempt(name, args)
    if (!r.ok) throw new Error(`${name}: ${r.code} ${r.message}`)
    return r.value
  }
  const http = async (method, path, body) => {
    const r = await op('http', { method, path, ...(body === undefined ? {} : { body }) })
    if (r.status < 200 || r.status >= 300) throw new Error(`${method} ${path}: ${r.status} ${JSON.stringify(r.body)}`)
    return r.body
  }
  return { page, op, attempt, http }
}

/** Every retained receipt of a client's session, one bounded `session.receipts` page at a time. */
const receiptsOf = async (client, sessionId) => {
  const rows = []
  for (let from = 0; ;) {
    const page = await client.op('session.receipts', { sessionId, from, limit: 1000 })
    rows.push(...page.invocations)
    from = page.from + page.invocations.length
    if (!page.invocations.length || from >= page.total) return rows
  }
}
/** The Store Branch the session store would archive a session on (`storeBranchOf`, sessions/store.ts). */
const archiveBranch = (sessionId) => `dsh.session.${sessionId.replace(/^session-/, '').replace(/[^A-Za-z0-9]/g, '').toLowerCase()}`

let failed = false
const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const store = `e2ebimp${tag}`, project = `${store}/app`, task = `e2eb-imp-${tag}`
let A = null, B = null, created = false
try {
  A = await open(dirA)
  step(`A: project ${project}`)
  const src = mkdtempSync(join(dirA, 'imp-'))
  writeFileSync(join(src, 'README.md'), '# app\n')
  await createStore(A.http, store)
  created = true
  const init = await A.http('POST', '/api/projects', { store, name: 'app', source: src })
  for (let i = 0; i < 120 && (await A.http('GET', `/api/project-inits/${init.id}`)).step !== 'done'; i++) await sleep(500)

  step('A: a session binds the project by use (its own CLI calls fork a task Branch and write it)')
  const write = `"$DSH_LAYERFS_CLI" branch fork ${project} ${task} main && printf 'from-a\\n' | "$DSH_LAYERFS_CLI" file write ${project} ${task} /a.txt -m "from a"`
  const t1 = await runTurn(A.page, { message: `bash: ${write}` })
  assert.ok(t1.ok, t1.error)
  const sid = t1.sessionId
  assert.ok(sid, 'the turn ran in a session')
  const bound = await (async () => {
    for (let i = 0; i < 40; i++) {
      const answer = await A.op('session.projects', { sessionId: sid })
      const row = answer.projects.find((p) => p.project === project && p.state !== 'removed')
      if (row?.branch === task) return row
      await sleep(500)
    }
    throw new Error('timed out: the session binds the project')
  })()
  assert.equal(bound.state, 'bound', 'the row is bound to the live project')

  step('A: its receipts carry tool provenance, caller, tag and the version created')
  const invocations = await receiptsOf(A, sid)
  const writeReceipt = invocations.find((row) => row.operation === 'file.write' && row.origin === 'tool')
  assert.ok(writeReceipt?.toolCallId, 'the managed CLI call has exact tool provenance')
  assert.ok(Number.isFinite(writeReceipt.at) && Number.isFinite(writeReceipt.ms), 'the receipt carries its time')
  assert.equal(writeReceipt.tag, `${writeReceipt.toolCallId}:${writeReceipt.id}`, 'the receipt carries its log tag')
  assert.equal(writeReceipt.caller, `dsh_${sid}`, 'the receipt carries the root session\'s caller')
  assert.deepEqual(writeReceipt.argv?.slice(0, 2), ['file', 'write'], 'the receipt carries its redacted argv')
  assert.ok(writeReceipt.versions.some((v) => v.effect === 'created'), 'the write created a version')
  assert.ok(!JSON.stringify(invocations).includes(src), 'no machine-local path in a receipt')

  step('A: the session store does not archive a session bound by use (known gap)')
  await sleep(2500) // past the store's debounced mirror after turn/end (1.2 s)
  await A.op('session.mirror', { sessionId: sid })
  const branches = (await A.op('projects.branches', { project })).items.map((b) => b.branch ?? b.name)
  assert.ok(branches.includes(task), `the task Branch is in the project (${branches.join(', ')})`)
  assert.ok(!branches.includes(archiveBranch(sid)), `no archive Branch ${archiveBranch(sid)}`)
  assert.ok(!branches.some((name) => name.startsWith('dsh.session.')), `no session archive at all in the project (${branches.join(', ')})`)
  const annotations = await A.op('session.annotations', { sessionId: sid })
  assert.equal(annotations.archive, undefined, 'the sidecar records no archive')
  const listedA = (await A.op('sessions.list', { project })).sessions.find((s) => s.sessionId === sid)
  assert.ok(listedA, 'A lists the session under the project (bound by use)')
  assert.equal(listedA.stored, false, 'A lists it as not stored')
  console.log({ sessionId: sid, branches, rowInA: { local: listedA.local, stored: listedA.stored, branch: listedA.branch } })

  step('B: does not list the session in the project, and cannot open it')
  B = await open(dirB)
  // A cold listing answers what it knows and finishes the Store walk behind the call: read a few times.
  for (let i = 0; i < 6; i++) {
    const rows = (await B.op('sessions.list', { project })).sessions
    assert.ok(!rows.some((s) => s.sessionId === sid), `B lists ${sid} (read ${i + 1})`)
    await sleep(1000)
  }
  const byId = await B.attempt('sessions.open', { sessionId: sid })
  assert.equal(byId.ok, false, 'B cannot open it by id alone')
  assert.equal(byId.code, 'NotFound', `by id: ${byId.code} ${byId.message}`)
  const hinted = await B.attempt('sessions.open', { sessionId: sid, project })
  assert.equal(hinted.ok, false, 'B cannot import it from the project either')
  console.log({ openById: `${byId.code}: ${byId.message}`, openWithProject: `${hinted.code}: ${hinted.message}` })
  // What B's own read model says for A's session (B has its own plugin state; informational, not asserted).
  const bProjects = await B.attempt('session.projects', { sessionId: sid })
  console.log({ bSessionProjects: bProjects.ok ? bProjects.value.projects.map((p) => ({ project: p.project, branch: p.branch, state: p.state })) : `${bProjects.code}: ${bProjects.message}` })

  step('B: the shared call log has the session\'s tagged lines')
  const receiptLog = await B.op('logs.list', { by: `dsh_${sid}`, limit: 1000 })
  const line = receiptLog.lines.find((l) => l.tag === writeReceipt.tag)
  assert.ok(line, `B's Logs show the write's line (${receiptLog.lines.length} lines)`)
  assert.equal(line.at, writeReceipt.at)
  assert.deepEqual(line.argv, writeReceipt.argv)
  console.log({ lines: receiptLog.lines.length, labelled: line.dsh ?? null })

  step('A: a folder session (no LayerFS call) binds nothing and is never stored; B cannot open it')
  const tf = await runTurn(A.page, { message: 'bash: echo sx > sx.txt' })
  assert.ok(tf.ok, tf.error)
  const fid = tf.sessionId
  assert.ok(fid && fid !== sid, 'the folder turn ran in a fresh session')
  assert.deepEqual((await A.op('session.projects', { sessionId: fid })).projects, [], 'a folder session binds no project')
  assert.equal((await A.op('session.state', { sessionId: fid })).binding, null, 'a folder session has no binding')
  await sleep(2500)
  await A.op('session.mirror', { sessionId: fid })
  const missing = await B.attempt('sessions.open', { sessionId: fid })
  assert.equal(missing.ok, false, 'B cannot open a session that was never stored in a project')

  skip('B lists, imports, shows and continues a session stored by A', 'the session store archives only legacy project sessions; sessions bound by use are not archived (known gap, the owner\'s decision), and a legacy project session can no longer be made (sessions.choose / session.place removed)')
  skip('B opens a stored session by id alone through the persistence row', 'same: nothing bound by use is stored, and no legacy session can be produced')

  console.log('\nE2E PASS')
} catch (error) {
  failed = true
  console.error('\nE2E FAIL:', error?.stack ?? error)
} finally {
  // this run's own project and Store only, whether it passed or not. The conversations stay in A's
  // private DSH: `sessions.delete` deletes only legacy project conversations (it refuses one bound by use).
  step('cleanup')
  if (A && created) {
    await A.http('DELETE', `/api/projects/${encodeURIComponent(project)}`).catch((e) => console.log('project kept:', e.message))
    await A.http('DELETE', `/api/stores/${encodeURIComponent(store)}?confirm=${encodeURIComponent(store)}`).catch((e) => console.log('store kept:', e.message))
  }
  await browser.close()
  process.exit(failed ? 1 : 0)
}
