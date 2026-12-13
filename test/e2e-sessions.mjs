#!/usr/bin/env node
// End-to-end: sessions that bind LayerFS projects by use (docs/specs/sessions-bind-by-use.md
// §10) in the real DSH web UI with the scripted fake model (dev/fake-llm). Needs a dev
// server started with DSH_LAYERFS_DEV_OVERLAY naming the fake model.
//   node test/e2e-sessions.mjs [--keep]
// Checks: a new session with no LayerFS call is stock DSH (no project tabs, no picker,
// no LayerFS sidebar view, no New Session project control, its row in DSH's list); a
// refused call on a mistyped project binds nothing; `"$DSH_LAYERFS_CLI"` calls that fork
// a task Branch and write a file bind the project (`session.projects`, the project tabs,
// the picker, Files on that Branch); `session.projects` lists the newest call first and
// the picker starts on it (switching it moves Files and History together);
// a turn that wrote two Branches records one checkpoint with two entries; restoring one
// entry forks `<branch>.r1` and leaves the original; a subagent's call binds its root;
// DSH's Chat fork starts bound to its source's projects with the inherited checkpoint
// and writes its own Branch; Branch at a checkpoint forks the conversation (titled as
// DSH titles forks) onto `<branch>.r<n>`; the project's Storage side panel lists the
// sessions that used it, newest call first; plain folder sessions stay stock DSH; DSH's
// own session persistence runs. Cleans up unless `--keep` (which leaves the Store,
// projects and sessions as a seed, e.g. for e2e-crawl).
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createStore, openDev, runTurn } from '../tools/e2e-lib.mjs'
import { dismiss, openPanel } from '../tools/ui.mjs'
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
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error(`timed out: ${what}`); await sleep(400) }
}
const openSession = async (id) => {
  await page.evaluate((s) => window.__dshLayerfs.openSession(s), id)
  await until(`session ${id} on screen`, async () => (await page.evaluate(() => window.__dshLayerfs.selectedSessionId())) === id, 15000)
  await page.waitForTimeout(500)
}
/** `session.projects` rows, newest call first, the ones still there (not removed). */
const boundOf = async (id) => (await must('session.projects', { sessionId: id })).projects.filter((p) => p.state !== 'removed')
const turns = async (id) => (await must('session.state', { sessionId: id })).checkpoints.filter((c) => c.kind === 'turn')
/** A file on a project's Branch through the host API (the read the Files tab makes). */
const fileOn = async (project, branch, path) => {
  const r = await must('http', { method: 'GET', path: `/api/projects/${encodeURIComponent(project)}/file?branch=${encodeURIComponent(branch)}&path=${encodeURIComponent(path)}` })
  return r.status >= 200 && r.status < 300 ? (r.body?.text ?? '') : null
}
const branchesOf = async (project) => (await must('projects.branches', { project })).items
const tab = (name) => page.getByRole('tab', { name, exact: true })
const tabCount = async (name) => tab(name).count()
const chat = async () => { await tab('Chat').first().click(); await page.locator('[data-composer-input=true]').first().waitFor({ timeout: 15000 }) }
const ok = (t, what) => assert.ok(t.ok, `${what}: ${t.error}`)

const L = '"$DSH_LAYERFS_CLI"'
const fork = (project, branch, from = 'main') => `${L} branch fork ${project} ${branch} ${from} >/dev/null`
const write = (project, branch, path, text) => `printf '%s\\n' ${JSON.stringify(text)} | ${L} file write ${project} ${branch} ${path} -m "e2e: ${path}" >/dev/null`

const tag = Date.now().toString(36)
const store = `e2ea${tag}`
const A = `${store}/app`, B = `${store}/lib`, S = `${store}/sub`
const sessions = []
let failed = false
try {
  step(`Store ${store}, projects app, lib, sub`)
  const fixtureRoot = join(dev, 'fixtures')
  mkdirSync(fixtureRoot, { recursive: true })
  await createStore(http, store)
  for (const name of ['app', 'lib', 'sub']) {
    const src = mkdtempSync(join(fixtureRoot, `sessions-${name}-`))
    writeFileSync(join(src, 'README.md'), `# ${name}\n`)
    mkdirSync(join(src, 'src')); writeFileSync(join(src, 'src', 'main.js'), 'console.log(1)\n')
    const init = await http('POST', '/api/projects', { store, name, source: src })
    await until(`project ${name} init`, async () => (await http('GET', `/api/project-inits/${init.id}`)).step === 'done', 60000)
  }

  step('a new session with no LayerFS call is stock DSH')
  // A blank New Session screen: no project control on it (the hero row is DSH's own).
  await page.locator('button[aria-label^="New session in "]').first().waitFor({ state: 'attached', timeout: 15000 })
  assert.equal(await page.locator('[data-layerfs-hero], button[aria-label^="LayerFS project:"]').count(), 0, 'no New Session project control')
  assert.equal(await page.locator('[data-layerfs-workspaces-view], [data-layerfs-view-switch]').count(), 0, 'no LayerFS sidebar view')
  assert.equal(await page.getByRole('button', { name: 'Show LayerFS projects', exact: true }).count(), 0, 'no switch to a LayerFS sidebar view')
  const t0 = await runTurn(page, { message: 'bash: echo plain > plain.txt' })
  ok(t0, 'plain turn')
  const sid = t0.sessionId
  sessions.push(sid)
  await page.waitForTimeout(1500)
  assert.deepEqual((await must('session.projects', { sessionId: sid })).projects, [], 'bound to nothing')
  assert.equal((await turns(sid)).length, 0, 'no checkpoint')
  for (const name of ['Files', 'History', 'Workspaces']) assert.equal(await tabCount(name), 0, `no ${name} tab`)
  const stockStats = await tabCount('Stats')
  assert.equal(await page.locator('[data-project-picker]').count(), 0, 'no picker')
  assert.equal(await page.locator('[data-layerfs-hero], button[aria-label^="LayerFS project:"]').count(), 0, 'no project control')
  await page.locator(`[role=treeitem][data-row-key="session:${sid}"]`).first().waitFor({ timeout: 15000 })

  step('a refused call on a mistyped project binds nothing')
  const typo = `${store}/apq`
  ok(await runTurn(page, { message: `bash: ${fork(typo, 'task-x')}`, newSession: false }), 'refused turn')
  await until('the refused call is in the call log', async () => (await must('logs.list', { by: dshCaller(sid), limit: 200 })).lines.some((line) => line.argv?.includes(typo)))
  await page.waitForTimeout(1000)
  assert.deepEqual((await must('session.projects', { sessionId: sid })).projects, [], 'the mistyped project is not bound')
  assert.equal(await tabCount('Files'), 0, 'still no project tabs')

  step('a task Branch forked and written through $DSH_LAYERFS_CLI binds the project')
  ok(await runTurn(page, { message: `bash: ${fork(A, 'task-a')} && ${write(A, 'task-a', '/alpha.txt', 'alpha')}`, newSession: false }), 'bind turn')
  const [first] = await until('app bound', async () => { const rows = await boundOf(sid); return rows.length ? rows : null })
  assert.equal(first.project, A)
  assert.equal(first.branch, 'task-a', `task-a in ${JSON.stringify(first)}`)
  assert.ok(first.created && first.last, 'the row carries the project\'s creation time and the latest call')
  assert.match(await fileOn(A, 'task-a', '/alpha.txt'), /alpha/)
  assert.equal(await fileOn(A, 'main', '/alpha.txt'), null, 'main untouched')
  const cp1 = await until('turn checkpoint', async () => (await turns(sid)).at(-1))
  assert.deepEqual(cp1.entries.map((e) => [e.project, e.branch]), [[A, 'task-a']], 'one entry for the one Branch written')
  assert.ok(cp1.entries[0].head && cp1.entries[0].receipt, 'the entry has its head and receipt')
  // The project tabs appear within one event, the picker names the project, Files opens on the task Branch.
  await tab('Files').first().waitFor({ timeout: 10000 })
  for (const name of ['History', 'Workspaces']) await tab(name).first().waitFor({ timeout: 5000 })
  assert.equal(await tabCount('Stats'), stockStats + 1, 'a Stats tab of the plugin')
  await tab('Files').first().click()
  await page.locator(`[data-project-picker="${A}"]`).first().waitFor({ timeout: 15000 })
  await page.locator('[data-tree-key="/alpha.txt"]').first().waitFor({ timeout: 20000 })
  assert.match(await page.getByRole('button', { name: 'Branch', exact: true }).first().innerText(), /task-a/, 'Files is on task-a')
  await chat()

  step('a second project: newest call first; a turn writing two Branches records two entries')
  ok(await runTurn(page, { message: [
    `bash: ${fork(B, 'task-b')} && ${write(B, 'task-b', '/beta.txt', 'beta')}`,
    `bash: ${write(A, 'task-a', '/alpha2.txt', 'alpha two')}`,
  ].join('\n'), newSession: false }), 'two-project turn')
  const two = await until('lib bound', async () => { const rows = await boundOf(sid); return rows.length >= 2 ? rows : null })
  assert.deepEqual(two.map((p) => p.project), [A, B], 'newest call first (the turn wrote A last)')
  assert.equal(two[1].branch, 'task-b')
  const cp2 = await until('two-entry checkpoint', async () => { const c = (await turns(sid)).at(-1); return c.turn !== cp1.turn ? c : null })
  assert.deepEqual(cp2.entries.map((e) => `${e.project} ${e.branch}`).sort(), [`${A} task-a`, `${B} task-b`], 'one checkpoint, two entries')
  await tab('Files').first().click()
  const picker = page.locator('[data-project-picker]').first()
  await page.locator('[data-tree-key="/alpha2.txt"]').first().waitFor({ timeout: 20000 })
  assert.equal(await picker.getAttribute('data-project-picker'), A, 'the default is the newest call\'s project')
  await until(`the picker shows its position among two (${await picker.innerText()})`, async () => /1\/2/.test(await picker.innerText()), 10000)
  await picker.click()
  await page.getByRole('menuitem').filter({ hasText: B }).first().click()
  await page.locator(`[data-project-picker="${B}"]`).first().waitFor({ timeout: 10000 })
  await page.locator('[data-tree-key="/beta.txt"]').first().waitFor({ timeout: 20000 })
  await tab('History').first().click()
  await page.locator(`[data-project-picker="${B}"]`).first().waitFor({ timeout: 10000 })
  await tab('Files').first().click()
  await page.locator('[data-project-picker]').first().click()
  await page.getByRole('menuitem').filter({ hasText: A }).first().click()
  await page.locator(`[data-project-picker="${A}"]`).first().waitFor({ timeout: 10000 })
  await chat()

  step('restoring one entry forks <branch>.r1 and leaves the original')
  const entryB = cp2.entries.find((e) => e.project === B)
  const headB = (await branchesOf(B)).find((b) => b.branch === 'task-b')?.commit
  const restored = await must('checkpoints.restore', { sessionId: sid, commit: entryB.head })
  assert.deepEqual(restored.restored.map((r) => [r.project, r.from, r.branch]), [[B, 'task-b', 'task-b.r1']], 'only the chosen entry')
  const libBranches = await branchesOf(B)
  assert.ok(libBranches.some((b) => b.branch === 'task-b.r1'), 'task-b.r1 exists')
  assert.equal(libBranches.find((b) => b.branch === 'task-b')?.commit, headB, 'task-b did not move')
  assert.ok(!(await branchesOf(A)).some((b) => b.branch.startsWith('task-a.r')), 'the other entry was not restored')
  assert.match(await fileOn(B, 'task-b.r1', '/beta.txt'), /beta/)
  assert.equal((await boundOf(sid)).find((p) => p.project === B).branch, 'task-b.r1', 'the restore Branch is the row\'s')

  step('the Trajectory gets every entry of a two-Branch turn (Fork and Restore per entry)')
  const traj = await must('session.trajectory', { sessionId: sid })
  const tcp = [...(traj.checkpoints ?? []), ...(traj.turns ?? []).flatMap((t) => t.checkpoints ?? [])].find((c) => c.entries?.length)
  assert.deepEqual((tcp?.entries ?? []).map((e) => `${e.project} ${e.branch}`).sort(), [`${A} task-a`, `${B} task-b`], 'the trajectory checkpoint carries both entries')

  step('a Workspace commit is a turn write: its checkpoint has the mounted Branch')
  const ws = `e2ews${Date.now().toString(36)}`
  ok(await runTurn(page, { message: `bash: ${L} workspace mount ${A} task-a --host --name ${ws} >/dev/null && ${L} workspace exec host:${ws} 'echo ws > ws.txt' >/dev/null && ${L} workspace commit host:${ws} -m ws >/dev/null && ${L} workspace unmount host:${ws} >/dev/null && echo committed`, newSession: false, timeoutMs: 90000 }), 'workspace turn')
  const cpWs = await until('the Workspace turn\'s checkpoint', async () => { const c = (await turns(sid)).at(-1); return c.turn !== cp2.turn ? c : null }, 45000)
  assert.deepEqual((cpWs.entries ?? []).map((e) => `${e.project} ${e.branch}`), [`${A} task-a`], 'the commit made a checkpoint entry on the mounted Branch')
  assert.match(await fileOn(A, 'task-a', '/ws.txt'), /ws/)

  step('a subagent\'s call binds its root session')
  ok(await runTurn(page, { message: `subagent: helper | bash: ${fork(S, 'task-s')} && echo sub | ${L} file write ${S} task-s /sub.txt -m sub >/dev/null\\n`, newSession: false, timeoutMs: 90000 }), 'subagent turn')
  const three = await until('sub bound to the root', async () => { const rows = await boundOf(sid); return rows.length >= 3 ? rows : null }, 45000)
  assert.equal(three[0].project, S, 'the newest call first')
  assert.deepEqual(three.map((p) => p.project).sort(), [A, B, S].sort())
  const subLine = (await must('logs.list', { by: `${dshCaller(sid)}_`, limit: 500 })).lines.find((line) => line.argv?.[0] === 'file' && line.argv?.includes(S))
  assert.ok(subLine?.caller?.startsWith(`${dshCaller(sid)}_agent_`), `the write was the subagent's (${subLine?.caller})`)
  const cp3 = await until('the subagent\'s Branch in the root\'s checkpoint', async () => { const c = (await turns(sid)).at(-1); return c.turn !== cpWs.turn ? c : null })
  assert.deepEqual(cp3.entries.map((e) => [e.project, e.branch]), [[S, 'task-s']])

  step('DSH\'s Chat fork starts bound to its source\'s projects, with the inherited checkpoint, and writes its own Branch')
  let chatFork
  {
    await openSession(sid)
    const branchButton = page.locator(`[data-turn-tail="${cp1.turn}"] button[aria-label="Branch into a new conversation"]`).first()
    await branchButton.waitFor({ state: 'attached', timeout: 20000 })
    await branchButton.locator('xpath=..').hover().catch(() => {})
    await branchButton.click({ force: true })
    chatFork = await until('the Chat fork opens', async () => {
      const id = await page.evaluate(() => window.__dshLayerfs.selectedSessionId())
      return id && id !== sid ? id : null
    })
    sessions.push(chatFork)
    const adopted = await until('the Chat fork is bound', async () => { const rows = await boundOf(chatFork); return rows.length ? rows : null })
    assert.ok(adopted.some((p) => p.project === A), 'its source\'s projects')
    const inherited = (await must('session.state', { sessionId: chatFork })).checkpoints
    assert.ok(inherited.some((c) => c.inherited === sid && c.turn === cp1.turn), 'the inherited checkpoint of that turn')
    ok(await runTurn(page, { message: `bash: ${fork(A, 'fork-a', 'task-a')} && ${write(A, 'fork-a', '/fork.txt', 'fork')}`, newSession: false }), 'Chat fork turn')
    await until('fork-a bound to the fork', async () => (await boundOf(chatFork)).find((p) => p.project === A)?.branch === 'fork-a')
    assert.notEqual((await boundOf(sid)).find((p) => p.project === A).branch, 'fork-a', 'not to its source')
    assert.equal(await fileOn(A, 'task-a', '/fork.txt'), null, 'nothing landed on the source\'s Branch')
  }

  step('Branch at a checkpoint: a conversation fork titled as DSH titles forks, its files on <branch>.r<n>')
  {
    const branched = await must('checkpoints.branch', { sessionId: sid, commit: cp1.entries[0].head, turn: cp1.turn })
    const child = branched.sessionId
    assert.ok(child && child !== sid)
    sessions.push(child)
    const rows = await until('the child bound', async () => { const r = await boundOf(child); return r.length ? r : null })
    const childBranch = [rows.find((p) => p.project === A)?.branch].find((b) => b && /^task-a\.r\d+$/.test(b))
    assert.ok(childBranch, `a task-a.r<n> Branch in ${JSON.stringify(rows)}`)
    assert.match(await fileOn(A, childBranch, '/alpha.txt'), /alpha/, 'turn 1\'s file')
    assert.equal(await fileOn(A, childBranch, '/alpha2.txt'), null, 'not the later turn\'s')
    const listed = (await must('sessions.list', { project: A })).sessions
    const parentTitle = listed.find((r) => r.sessionId === sid)?.title
    const childTitle = listed.find((r) => r.sessionId === child)?.title
    console.log({ parentTitle, childTitle })
    if (parentTitle) assert.equal(childTitle, /\((\d+)\)$/.test(parentTitle) ? parentTitle.replace(/\((\d+)\)$/, (_, n) => `(${Number(n) + 1})`) : `${parentTitle} (1)`)
  }

  step('plain folder sessions stay stock DSH')
  const defaultTitle = (await page.locator('button[aria-label^="New session in "]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label').replace(/^New session in /, '')))).find((title) => /default/i.test(title))
  const td = await runTurn(page, { ...(defaultTitle ? { workspace: defaultTitle } : {}), message: 'bash: echo d > d.txt' })
  ok(td, 'folder turn')
  sessions.push(td.sessionId)
  ok(await runTurn(page, { message: 'bash: echo l > l.txt', newSession: false }), 'second folder turn')
  await page.waitForTimeout(1000)
  assert.deepEqual((await must('session.projects', { sessionId: td.sessionId })).projects, [])
  assert.equal((await turns(td.sessionId)).length, 0)
  assert.equal(await tabCount('Files'), 0, 'no project tabs')
  assert.equal(await page.locator('[data-project-picker]').count(), 0, 'no picker')
  const workspaceDir = join(dev, 'documents', 'deepseek-harness', 'default-workspace')
  if (defaultTitle && existsSync(workspaceDir)) assert.ok(existsSync(join(workspaceDir, 'd.txt')), 'd.txt in the workspace folder itself')
  assert.equal((await must('runtime.status')).sessionPersistence, 'stock', 'DSH\'s own session persistence runs')

  step('the project\'s Storage side panel lists the sessions that used it, newest call first')
  const reader = await runTurn(page, { message: `bash: ${L} file read ${A} main /README.md` })
  ok(reader, 'reader turn')
  sessions.push(reader.sessionId)
  await until('a read binds', async () => (await boundOf(reader.sessionId)).some((p) => p.project === A))
  const order = async () => (await must('sessions.list', { project: A })).sessions.map((r) => r.sessionId)
  const listedNow = await order()
  assert.equal(listedNow[0], reader.sessionId, `the newest caller first: ${JSON.stringify(listedNow)}`)
  assert.ok(listedNow.includes(sid) && listedNow.includes(chatFork), 'every session that used it')
  assert.ok(!listedNow.includes(td.sessionId), 'not a folder session')
  await openPanel(page, 'LayerFS')
  const home = page.locator('[data-storage-page]:visible').first()
  const crumb = page.locator('header[aria-label="Home navigation"]').getByRole('navigation', { name: 'Location' }).getByRole('button', { name: 'Home', exact: true })
  if (await crumb.count()) await crumb.first().click()
  await home.getByRole('tab', { name: /^Projects\b/ }).first().click()
  const row = home.locator(`[data-project="${A}"] [role=row]`).first()
  await row.waitFor({ timeout: 20000 })
  await row.click()
  // the row opens the project page; its Sessions tab lists them
  const sessionsTab = async () => {
    const views = page.getByRole('tablist', { name: 'Project views' })
    await views.waitFor({ timeout: 20000 })
    await views.getByRole('tab', { name: 'Sessions', exact: true }).click()
  }
  await sessionsTab()
  const listRows = page.locator(`[data-project-sessions="${A}"] [data-session]`)
  const listIds = async () => listRows.evaluateAll((els) => els.map((e) => e.getAttribute('data-session')))
  await until('the Sessions tab lists the newest caller first', async () => (await listIds())[0] === reader.sessionId, 20000)
  assert.ok((await listIds()).includes(sid), 'the binding session is listed')
  // A later call by the first session moves it to the top.
  await openSession(sid)
  ok(await runTurn(page, { message: `bash: ${L} file read ${A} task-a /alpha.txt`, newSession: false }), 'second read')
  await until('the newest caller moves first', async () => (await order())[0] === sid, 20000)
  await openPanel(page, 'LayerFS')
  // A call that moves no binding sends no session event: the tab shows the new order on its next read (opened again).
  if (await crumb.count()) await crumb.first().click()
  await home.getByRole('tab', { name: /^Projects\b/ }).first().click()
  await row.waitFor({ timeout: 20000 })
  await row.click()
  await sessionsTab()
  await until('the Sessions tab follows', async () => (await listIds())[0] === sid, 30000)
  await page.screenshot({ path: join(dev, 'e2e-sessions-tab.png') })

  assert.deepEqual(logs.filter((line) => !/Failed to load resource/.test(line)), [], 'no page errors')
  console.log(`\nE2E PASS: e2e-sessions (${Math.round((Date.now() - started) / 1000)} s)`)
} catch (error) {
  failed = true
  console.error('\nE2E FAIL:', error?.stack ?? error)
  await page.screenshot({ path: join(dev, 'e2e-sessions-fail.png') }).catch(() => {})
} finally {
  if (!keep) {
    step('cleanup')
    for (const id of sessions) await op('sessions.archive', { sessionId: id })
    for (const name of ['app', 'lib', 'sub']) await http('DELETE', `/api/projects/${encodeURIComponent(`${store}/${name}`)}`).catch((e) => console.log('project kept:', e.message))
    await http('DELETE', `/api/stores/${encodeURIComponent(store)}?confirm=${encodeURIComponent(store)}`).catch((e) => console.log('store kept:', e.message))
  }
  if (logs.length) console.log('console:', logs.slice(0, 20).join('\n'))
  await browser.close()
  process.exit(failed ? 1 : 0)
}
