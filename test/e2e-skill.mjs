#!/usr/bin/env node
// End-to-end: the dsh-layerfs skill and the Node SDK in a project session, in the real
// DSH web UI with the scripted fake model (dev/fake-llm). Needs a dev server started
// with DSH_LAYERFS_DEV_OVERLAY naming the fake model, and an SDK installed for the
// pinned CLI's commit (node scripts/install-sdk.mjs <sealed build>).
//   node test/e2e-skill.mjs [--keep]
// Checks: GET /api/status names the installed SDK; a project session's bash has
// $DSH_LAYERFS_SDK and a script imports it and calls LayerFS; that call is in the call
// log as a `node` line tagged with the session; the session's skill catalog lists
// `dsh-layerfs`; the conversation's Sandbox for commands ($DSH_LAYERFS_SANDBOX) is
// created once, reused by the next turn and removed with the conversation; and the
// skill loads with its reference pages beside it.
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { zstdDecompressSync } from 'node:zlib'
import { openDev, runTurn } from '../tools/e2e-lib.mjs'

const step = (m) => console.log(`\n== ${m}`)
const keep = process.argv.includes('--keep')
const dev = process.env.DSH_LAYERFS_DEV_DIR ?? fileURLToPath(new URL('../.dev', import.meta.url))
const { browser, page, logs } = await openDev()
await page.waitForFunction(() => window.__dshLayerfs, null, { timeout: 30000 })
const op = (name, args = {}) => page.evaluate(async ([n, a]) => {
  try { return { ok: true, value: await window.__dshLayerfs.op(n, a) } } catch (e) { return { ok: false, code: e.code, message: e.message } }
}, [name, args])
const must = async (name, args) => { const r = await op(name, args); if (!r.ok) throw new Error(`${name}: ${r.code} ${r.message}`); return r.value }
const openProject = (key) => page.evaluate(async (k) => window.__dshLayerfs.openProjectSession(k), key)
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
const store = `e2e${tag}`, name = 'skill', project = `${store}/${name}`
let failed = false
try {
  step('runtime status names the installed SDK')
  const status = await http('GET', '/api/status')
  const runtime = status.runtime ?? status
  assert.ok(runtime.commit, 'the CLI is discovered')
  assert.equal(runtime.sdk?.commit, runtime.commit, `an SDK for ${runtime.commit} is installed (looked in ${runtime.sdkDir})`)

  step(`store + project ${project}`)
  const fixtureRoot = join(dev, 'fixtures')
  mkdirSync(fixtureRoot, { recursive: true })
  const src = mkdtempSync(join(fixtureRoot, 'skill-'))
  writeFileSync(join(src, 'README.md'), '# skill\n')
  await http('POST', '/api/stores', { name: store })
  const init = await http('POST', '/api/projects', { store, name, source: src })
  await until('project init', async () => (await http('GET', `/api/project-inits/${init.id}`)).step === 'done', 60000)

  step('a project session with a scratch folder')
  const placed = await openProject(project)
  assert.ok(placed.sessionId)
  await page.waitForTimeout(1500)
  const scratch = join(fixtureRoot, `scratch-${tag}`)
  mkdirSync(scratch, { recursive: true })
  await page.getByRole('button', { name: /^Scratch folder:/ }).click()
  await page.getByRole('menuitem', { name: 'Enter a folder path' }).click()
  await page.getByRole('textbox', { name: 'Local folder path' }).fill(scratch)
  await page.getByRole('button', { name: 'Select folder', exact: true }).click()
  await until('scratch selected', async () => (await must('session.place', { sessionId: placed.sessionId })).place?.scratch === scratch)

  step('bash has $DSH_LAYERFS_SDK and a script calls LayerFS through it')
  const script = `const { default: l } = await import(process.env.DSH_LAYERFS_SDK); const r = await l.branch.list(process.env.DSH_LAYERFS_PROJECT); console.log('SDKOK ' + r.items.length + ' ' + Object.keys(l).filter((k) => typeof l[k] === 'object' && k !== 'table').join(','))`
  await runTurn(page, { message: `bash: echo "SDKVAR=[$DSH_LAYERFS_SDK]"\nbash: node --input-type=module -e ${JSON.stringify(script)}`, newSession: false, timeoutMs: 90000 })
  const text = toolOutputs(placed.sessionId)
  assert.match(text, /SDKVAR=\[file:\/\/[^\]]+bin\/sdk\.mjs\]/, 'the variable names the generated module')
  assert.match(text, /SDKOK \d+ project,branch,commit,file,sandbox,workspace/, 'the SDK answered with the six families')

  step('the SDK call is a node line in the call log, tagged and labelled with the session')
  const listed = await until('node line', async () => {
    const page1 = await must('logs.list', { client: 'node', limit: 50 })
    return (page1.lines ?? []).find((line) => line.argv?.[0] === 'branch' && line.argv?.[1] === 'list' && line.dsh?.sessionId === placed.sessionId && !!line.tag)
  })
  assert.equal(listed.outcome, 'ok')

  step('the session catalog lists the dsh-layerfs skill')
  // DSH's own session store keeps the log (stock persistence, docs/specs/stock-session-logs.md)
  const context = sessionLog(placed.sessionId)
  assert.ok(context.includes('`dsh-layerfs`:'), `the session's skill catalog lists dsh-layerfs (${context ? 'not in the log' : 'no session log'})`)

  step('the runtime context states the LayerFS project setting')
  assert.ok(context.includes('## LayerFS project session'), 'the project block is in the runtime context')
  assert.ok(context.includes(`| Project | \\"${project}\\" |`) || context.includes(`| Project | "${project}" |`), 'the Project row names the project')
  assert.ok(/Session Branch[^|]*\| \\?"dsh\./.test(context), 'the Branch row names the dsh. session Branch')
  assert.ok(context.includes('Load the `dsh-layerfs` skill'), 'it points to the skill')

  step('file calls plus one Workspace per bash call in the conversation\'s Sandbox: saved at once, checkpoint counts them')
  const before = (await must('session.state', { sessionId: placed.sessionId })).checkpoints.filter((c) => c.kind === 'turn').length
  const L = '"$DSH_LAYERFS_CLI"', P = '"$DSH_LAYERFS_PROJECT"', B = '"$DSH_LAYERFS_BRANCH"', SB = '"$DSH_LAYERFS_SANDBOX"'
  // As the skill says: get the Sandbox, create it the first time, mount, exec, commit, unmount in one call.
  const ensure = `${L} sandbox get ${SB} >/dev/null 2>&1 || ${L} sandbox create ${SB} --machine "$DSH_LAYERFS_MACHINE" >/dev/null || exit 1`
  const run = (name, command, marker) => `bash: ${ensure}; ${L} workspace mount ${P} ${B} --sandbox ${SB} --name ${name} >/dev/null && ${L} workspace exec "$DSH_LAYERFS_SANDBOX:${name}" '${command}' --stream && ${L} workspace commit "$DSH_LAYERFS_SANDBOX:${name}" -m "${name}" >/dev/null && ${L} workspace unmount "$DSH_LAYERFS_SANDBOX:${name}" >/dev/null && echo ${marker} "SB=$DSH_LAYERFS_SANDBOX"`
  await runTurn(page, { message: [
    // As the skill says: a write refused by a busy Store is retried, after checking an Unknown landed nowhere.
    `bash: for i in 1 2 3 4 5; do ${L} file read ${P} ${B} /policy.txt >/dev/null 2>&1 && break; printf 'policy-ok\\n' | ${L} file write ${P} ${B} /policy.txt -m "file write" && break; sleep $((2 + RANDOM % 4)); done`,
    run('e2e-run', 'mkdir -p .cache && echo c > .cache/x && cat policy.txt', 'RUN-DONE'),
  ].join('\n'), newSession: false, timeoutMs: 120000 })
  const outputs = toolOutputs(placed.sessionId)
  assert.match(outputs, /policy-ok\s+RUN-DONE/, 'a Workspace mounted after the file write sees it, and commits and unmounts')
  const sandbox = /RUN-DONE SB=(run-[a-z0-9]+)/.exec(outputs)?.[1]
  assert.ok(sandbox, 'the conversation\'s Sandbox is named run-<id>')
  const after = await until('a checkpoint for the turn', async () => {
    const turns = (await must('session.state', { sessionId: placed.sessionId })).checkpoints.filter((c) => c.kind === 'turn')
    return turns.length > before ? turns.at(-1) : null
  }, 60000)
  assert.ok(after.commit, `the checkpoint has a commit (${JSON.stringify(after.error ?? null)})`)
  assert.ok(after.changed >= 2, `the checkpoint counts the moved files (changed=${after.changed})`)
  const kept = await http('GET', `/api/sandboxes/${encodeURIComponent(sandbox)}`)
  assert.deepEqual((kept.workspaces ?? []).map((w) => w.ws ?? w.workspace ?? w.name), [], 'the Sandbox stays after the turn, nothing left mounted')

  step('the next turn reuses the conversation\'s Sandbox')
  await runTurn(page, { message: run('e2e-again', 'cat .cache/x', 'AGAIN-DONE'), newSession: false, timeoutMs: 120000 })
  assert.match(toolOutputs(placed.sessionId), new RegExp(`c\\s+AGAIN-DONE SB=${sandbox}`), 'the same Sandbox, and the committed cache is there')
  const creates = (await must('logs.list', { limit: 1000 })).lines.filter((line) => line.argv?.[0] === 'sandbox' && line.argv?.[1] === 'create' && line.argv?.includes(sandbox))
  assert.equal(creates.length, 1, 'created once for the conversation')

  step('the skill loads by name with its reference pages beside it')
  await runTurn(page, { message: 'bash: echo skill-check', newSession: false })
  const skill = readFileSync(new URL('../skills/dsh-layerfs/SKILL.md', import.meta.url), 'utf8')
  assert.match(skill, /^---\nname: dsh-layerfs\n/)
  for (const page of ['methods/file', 'methods/workspace', 'methods/branch', 'methods/commit', 'methods/project', 'methods/sandbox', 'rules/parallel', 'rules/conflicts', 'rules/lww', 'rules/cargo']) {
    assert.ok(statSync(new URL(`../skills/dsh-layerfs/references/${page}.md`, import.meta.url)).size > 0, page)
  }
  step('deleting the conversation removes its Sandbox')
  await must('sessions.delete', { sessionId: placed.sessionId })
  await until('the Sandbox is gone', async () => (await must('http', { method: 'GET', path: `/api/sandboxes/${encodeURIComponent(sandbox)}` })).status === 404, 30000)
  console.log('\nOK')
} catch (error) {
  failed = true
  console.error(error)
  console.error(logs.join('\n'))
} finally {
  if (!keep) {
    try { await http('DELETE', `/api/projects/${encodeURIComponent(project)}`) } catch (error) { console.error(`cleanup: ${error.message}`) }
    try { await http('DELETE', `/api/stores/${encodeURIComponent(store)}?confirm=${encodeURIComponent(store)}`) } catch (error) { console.error(`cleanup: ${error.message}`) }
  }
  await browser.close()
  process.exit(failed ? 1 : 0)
}
