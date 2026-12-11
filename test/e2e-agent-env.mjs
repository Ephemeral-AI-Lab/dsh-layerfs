#!/usr/bin/env node
// End-to-end: what every session's agent gets for LayerFS now that the plugin ships no
// preset and no skill (docs/specs/sessions-bind-by-use.md §6, §10 items 9 and 10), in the
// real DSH web UI with the scripted fake model (dev/fake-llm). Needs a dev server started
// with DSH_LAYERFS_DEV_OVERLAY naming the fake model, and an SDK installed for the
// pinned CLI's commit (node scripts/install-sdk.mjs <sealed build>, or a copy in .layerfs-sdk/).
//   node test/e2e-agent-env.mjs [--keep]
// Checks: GET /api/status names the installed SDK; an unbound session's bash has
// $DSH_LAYERFS_CLI, $DSH_LAYERFS_SDK, $DSH_LAYERFS_CALLER (its own caller) and
// $DSH_LAYERFS_TAG, and none of the retired _PROJECT/_BRANCH/_MACHINE/_SANDBOX; its first
// `"$DSH_LAYERFS_CLI" project list` succeeds under workspace-write and binds nothing; the
// `layerfs:cli` system-prompt note is in its context; a script importing the SDK makes a
// call that is a `node` line in the call log tagged and labelled with the session, and
// binds the project; the session's skill catalog lists `develop-in-layerfs` (a stand-in
// installed in the user's skills, `<DSH_HOME>/skills`) and no `dsh-layerfs`; the New Session
// preset menu offers no LayerFS preset; the bundle and package ship neither.
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { zstdDecompressSync } from 'node:zlib'
import { createStore, openDev, runTurn } from '../tools/e2e-lib.mjs'
import { dshCaller } from '../src/shared/logs.ts'

const step = (m) => console.log(`\n== ${m}`)
const started = Date.now()
const keep = process.argv.includes('--keep')
const dev = process.env.DSH_LAYERFS_DEV_DIR ?? fileURLToPath(new URL('../.dev', import.meta.url))
const { browser, page, logs } = await openDev()
await page.waitForFunction(() => window.__dshLayerfs, null, { timeout: 30000 })
const op = (name, args = {}) => page.evaluate(async ([n, a]) => {
  try { return { ok: true, value: await window.__dshLayerfs.op(n, a) } } catch (e) { return { ok: false, code: e.code, message: e.message } }
}, [name, args])
const must = async (name, args) => { const r = await op(name, args); if (!r.ok) throw new Error(`${name}: ${r.code} ${r.message}`); return r.value }
const http = async (method, path, body) => {
  const r = await must('http', { method, path, ...(body === undefined ? {} : { body }) })
  if (r.status < 200 || r.status >= 300) throw new Error(`${method} ${path}: ${r.status} ${JSON.stringify(r.body)}`)
  return r.body
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (what, fn, ms = 30000) => {
  const end = Date.now() + ms
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error(`timed out: ${what}`); await sleep(500) }
}
/**
 * A session's log text: DSH's own session store (stock persistence) under the dev
 * dir's DSH_HOME, `sessions/<workspace>/<id>/session.v4.jsonl[.zstd]`, appended as
 * one zstd frame per write (Node's zstd reads only the first: each frame is read).
 */
function sessionLog(sessionId) {
  const root = join(dev, 'state', 'sessions')
  const out = []
  for (const folder of (() => { try { return readdirSync(root) } catch { return [] } })()) {
    for (const name of ['session.v4.jsonl.zstd', 'session.v4.jsonl']) {
      const path = join(root, folder, sessionId, name)
      if (!existsSync(path)) continue
      const bytes = readFileSync(path)
      if (!name.endsWith('.zstd')) { out.push(bytes.toString('utf8')); continue }
      const magic = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])
      for (let at = bytes.indexOf(magic); at >= 0;) {
        const next = bytes.indexOf(magic, at + 4)
        try { out.push(zstdDecompressSync(bytes.subarray(at, next < 0 ? undefined : next)).toString('utf8')) } catch { /* a magic inside a frame: read on with the next one */ }
        at = next
      }
    }
  }
  return out.join('')
}
/** Every tool result's text in a session's log. */
function toolOutputs(sessionId) {
  const out = []
  for (const line of sessionLog(sessionId).split('\n')) {
    let event; try { event = JSON.parse(line) } catch { continue }
    if (event?.type !== 'tool/result') continue
    for (const part of event.data?.message?.content ?? []) if (part?.type === 'text') out.push(part.text)
  }
  return out.join('\n')
}

const tag = Date.now().toString(36)
const store = `e2ea${tag}`, name = 'env', project = `${store}/${name}`
// A stand-in for LayerFS's own skill, installed the stock way into the user's skills
// (`<DSH_HOME>/skills`, the dev dir's `state/`), where DSH's skill catalog finds it. Not the
// workspace's `.agents/skills`: DSH looks for that at the workspace's project root, which for
// a dev dir inside a git checkout is the checkout.
const standIn = join(dev, 'state', 'skills', 'develop-in-layerfs')
let failed = false
let sid
try {
  step('runtime status names the installed SDK')
  const status = await http('GET', '/api/status')
  const runtime = status.runtime ?? status
  assert.ok(runtime.commit, 'the CLI is discovered')
  assert.equal(runtime.sdk?.commit, runtime.commit, `an SDK for ${runtime.commit} is installed (looked in ${runtime.sdkDir})`)

  step(`Store + project ${project}`)
  const fixtureRoot = join(dev, 'fixtures')
  mkdirSync(fixtureRoot, { recursive: true })
  const src = mkdtempSync(join(fixtureRoot, 'env-'))
  writeFileSync(join(src, 'README.md'), '# env\n')
  await createStore(http, store)
  const init = await http('POST', '/api/projects', { store, name, source: src })
  await until('project init', async () => (await http('GET', `/api/project-inits/${init.id}`)).step === 'done', 60000)
  mkdirSync(standIn, { recursive: true })
  writeFileSync(join(standIn, 'SKILL.md'), '---\nname: develop-in-layerfs\ndescription: e2e stand-in for LayerFS\'s own skill (test/e2e-agent-env.mjs).\n---\n\nStand-in.\n')

  step('the New Session preset menu offers no LayerFS preset')
  const newIn = page.locator('button[aria-label="New session in Default workspace"]').first()
  await newIn.waitFor({ state: 'attached', timeout: 15000 })
  await newIn.locator('xpath=ancestor::*[@role="treeitem"][1]').hover().catch(() => {})
  await newIn.click({ force: true })
  const seat = page.locator('button[title="Choose the agent preset for your new task"]').first()
  await seat.waitFor({ timeout: 15000 })
  await seat.click()
  const menu = page.getByRole('menu').first()
  await menu.waitFor({ timeout: 10000 })
  const presets = await menu.innerText()
  assert.match(presets, /Standard mode/, 'the stock presets are listed')
  assert.doesNotMatch(presets, /LayerFS/i, `no LayerFS preset in ${JSON.stringify(presets)}`)
  await page.keyboard.press('Escape')
  const bundle = readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
  assert.doesNotMatch(bundle, /preset-layerfs|layerfs-skills/, 'the bundle inserts no preset or skill row')
  assert.equal(existsSync(new URL('../skills/dsh-layerfs', import.meta.url)), false, 'no skill folder')
  assert.ok(!JSON.stringify(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).files ?? []).includes('skills'), 'the package ships no skills')

  step('an unbound session\'s bash has the LayerFS CLI, SDK, caller and tag; a first project list succeeds')
  const show = (v) => `"${v}=[\${${v}-unset}]"`
  const vars = ['DSH_LAYERFS_CLI', 'DSH_LAYERFS_SDK', 'DSH_LAYERFS_CALLER', 'DSH_LAYERFS_TAG', 'DSH_LAYERFS_PROJECT', 'DSH_LAYERFS_BRANCH', 'DSH_LAYERFS_MACHINE', 'DSH_LAYERFS_SANDBOX']
  const t1 = await runTurn(page, { message: `bash: echo ${vars.map(show).join(' ')}\nbash: "$DSH_LAYERFS_CLI" project list >/dev/null && echo PROJECT-LIST-OK`, newSession: false, timeoutMs: 90000 })
  assert.ok(t1.ok, t1.error)
  sid = t1.sessionId
  const text = toolOutputs(sid)
  const value = (v) => new RegExp(`${v}=\\[([^\\]]*)\\]`).exec(text)?.[1]
  assert.match(value('DSH_LAYERFS_CLI') ?? '', /\/bin\/layerfs$/, 'the managed CLI')
  assert.match(value('DSH_LAYERFS_SDK') ?? '', /^file:\/\/.+\/bin\/sdk\.mjs$/, 'the generated SDK module')
  assert.equal(value('DSH_LAYERFS_CALLER'), dshCaller(sid), 'the session\'s own caller')
  assert.ok(value('DSH_LAYERFS_TAG') && value('DSH_LAYERFS_TAG') !== 'unset', 'a tool call tag')
  for (const v of ['DSH_LAYERFS_PROJECT', 'DSH_LAYERFS_BRANCH', 'DSH_LAYERFS_MACHINE', 'DSH_LAYERFS_SANDBOX']) assert.equal(value(v), 'unset', `${v} is retired`)
  assert.match(text, /PROJECT-LIST-OK/, 'project list succeeds under workspace-write')
  await sleep(1000)
  assert.deepEqual((await must('session.projects', { sessionId: sid })).projects, [], 'a project list names no project: nothing bound')

  step('the session\'s context has the layerfs:cli note and develop-in-layerfs, not dsh-layerfs')
  const context = sessionLog(sid)
  assert.ok(context.includes('Run LayerFS as'), `the layerfs:cli note is in the context (${context ? 'not in the log' : 'no session log'})`)
  assert.ok(context.includes('`develop-in-layerfs`:'), 'the catalog lists the installed develop-in-layerfs')
  assert.ok(!context.includes('`dsh-layerfs`:'), 'no dsh-layerfs skill')

  step('a script importing $DSH_LAYERFS_SDK calls LayerFS: a node line tagged with the session, and the project binds')
  const script = `const { default: l } = await import(process.env.DSH_LAYERFS_SDK); await l.branch.fork(${JSON.stringify(project)}, 'sdk-task', 'main'); await l.file.write(${JSON.stringify(project)}, 'sdk-task', '/sdk.txt', 'sdk\\n', { message: 'sdk' }); const r = await l.branch.list(${JSON.stringify(project)}); console.log('SDKOK ' + r.items.length)`
  const t2 = await runTurn(page, { message: `bash: node --input-type=module -e ${JSON.stringify(script)}`, newSession: false, timeoutMs: 90000 })
  assert.ok(t2.ok, t2.error)
  assert.match(toolOutputs(sid), /SDKOK 2/, 'the SDK answered: main and sdk-task')
  const listed = await until('node line', async () => {
    const answer = await must('logs.list', { client: 'node', by: dshCaller(sid), limit: 50 })
    return (answer.lines ?? []).find((line) => line.argv?.[0] === 'file' && line.argv?.[1] === 'write' && line.dsh?.sessionId === sid && !!line.tag)
  })
  assert.equal(listed.outcome, 'ok')
  assert.equal(listed.caller, dshCaller(sid))
  const bound = await until('the project bound', async () => (await must('session.projects', { sessionId: sid })).projects.find((p) => p.project === project && !p.mentioned))
  assert.ok(bound.branches.includes('sdk-task'), `the SDK's task Branch is bound (${JSON.stringify(bound.branches)})`)
  const checkpoint = await until('a checkpoint of the SDK write', async () => (await must('session.state', { sessionId: sid })).checkpoints.find((c) => c.kind === 'turn'))
  assert.deepEqual(checkpoint.entries.map((e) => [e.project, e.branch]), [[project, 'sdk-task']])
  assert.deepEqual(logs.filter((line) => !/Failed to load resource/.test(line)), [], 'no page errors')
  console.log(`\nE2E PASS: e2e-agent-env (${Math.round((Date.now() - started) / 1000)} s)`)
} catch (error) {
  failed = true
  console.error('\nE2E FAIL:', error?.stack ?? error)
  if (logs.length) console.error(logs.join('\n'))
  await page.screenshot({ path: join(dev, 'e2e-agent-env-fail.png') }).catch(() => {})
} finally {
  if (!keep) {
    rmSync(standIn, { recursive: true, force: true })
    if (sid) await op('sessions.archive', { sessionId: sid })
    await http('DELETE', `/api/projects/${encodeURIComponent(project)}`).catch((error) => console.error(`cleanup: ${error.message}`))
    await http('DELETE', `/api/stores/${encodeURIComponent(store)}?confirm=${encodeURIComponent(store)}`).catch((error) => console.error(`cleanup: ${error.message}`))
  }
  await browser.close()
  process.exit(failed ? 1 : 0)
}
