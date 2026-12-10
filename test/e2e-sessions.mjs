#!/usr/bin/env node
// End-to-end: LayerFS project sessions in the real DSH web UI with the
// scripted fake model (dev/fake-llm). Needs a dev server started with
// DSH_LAYERFS_DEV_OVERLAY=dev/fake-llm.overlay.yml.
//   node test/e2e-sessions.mjs [--keep]
// Checks: a session placed in a project binds in its own workspace (branch,
// sandbox, mount, scratch), per-turn checkpoints, restore files to a checkpoint,
// branch session at a checkpoint (conversation fork + files fork, titled as DSH
// titles forks, with its inherited checkpoints), DSH's own Chat fork ("Branch
// into a new conversation") adopted as a project session with its own Branch and
// scratch, restore and its undo from "Saved before restore", the LayerFS
// session store and persistence row, plain folder sessions (Scratch workspace
// and DSH's default workspace run as stock DSH), the Workspaces header switch to
// LayerFS projects (project page, new session), the New Session project control,
// the conversation's Files/History/Workspaces tabs (no LayerFS side panel) and the
// Logs page (checkpoint receipts, the call detail with its stored output, Reset).
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { createStore, E2E_MACHINE, openDev, runTurn } from '../tools/e2e-lib.mjs'
import { dismiss } from '../tools/ui.mjs'
import { dshCaller } from '../src/shared/logs.ts'

const step = (m) => console.log(`\n== ${m}`)
const { browser, page, logs } = await openDev()
await page.waitForFunction(() => window.__dshLayerfs, null, { timeout: 30000 })
const op = (name, args = {}) => page.evaluate(async ([n, a]) => {
  try { return { ok: true, value: await window.__dshLayerfs.op(n, a) } } catch (e) { return { ok: false, code: e.code, message: e.message } }
}, [name, args])
const must = async (name, args) => { const r = await op(name, args); if (!r.ok) throw new Error(`${name}: ${r.code} ${r.message}`); return r.value }
/** Every retained receipt, one bounded page at a time: annotations answers metadata only. */
const receiptsOf = async (sessionId) => {
  const rows = []
  for (let from = 0; ;) {
    const page = await must('session.receipts', { sessionId, from, limit: 1000 })
    rows.push(...page.invocations)
    from = page.from + page.invocations.length
    if (!page.invocations.length || from >= page.total) return rows
  }
}
// A session in the currently selected workspace, placed in the project.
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

// A binding's `mount` is a host path only on `macos-host`; on docker the Workspace
// lives inside the Sandbox. Read the session Branch at its head through the
// host API there (`file stat` + `file read`, the same call the Files tab makes).
const savedFile = async (binding, path) => {
  const branch = binding.branch
  if (!branch) throw new Error(`no Branch on the binding for ${path}`)
  const r = await op('http', { method: 'GET', path: `/api/projects/${encodeURIComponent(binding.project ?? project)}/file?branch=${encodeURIComponent(branch)}&path=${encodeURIComponent(path)}` })
  if (!r.ok) throw new Error(`file ${path}: ${r.code} ${r.message}`)
  return r.value
}
const hasSavedFile = async (binding, path) => {
  const r = await savedFile(binding, path)
  return r.status >= 200 && r.status < 300
}
const savedText = async (binding, path) => {
  const r = await savedFile(binding, path)
  if (r.status < 200 || r.status >= 300) throw new Error(`file ${path}: ${r.status} ${JSON.stringify(r.body)}`)
  if (r.body?.binary) throw new Error(`file ${path} is binary`)
  return r.body?.text ?? ''
}

// Home's head card: the current UI keeps Doctor/Logs/Settings as buttons in
// the `Home navigation` header (the old `Health, Logs and Settings` nav it had
// when tools/ui.openPanel was written is gone).
const openLogs = async () => {
  await dismiss(page)
  const bar = page.locator('header[aria-label="Home navigation"]')
  if (!(await bar.isVisible().catch(() => false))) {
    await page.getByRole('navigation', { name: 'Global panels' }).getByRole('button', { name: 'LayerFS', exact: true }).first().click()
    await bar.waitFor({ timeout: 15000 })
  }
  // Since the Home redesign (f9bebaf) Logs sits in Home's hero, or the bar's "More" menu elsewhere; an older bar had a button.
  const button = page.getByRole('button', { name: /^Logs\b/ }).first()
  if (await button.isVisible().catch(() => false)) await button.click()
  else {
    await bar.getByRole('button', { name: /^More\b/ }).first().click()
    const item = page.getByRole('menuitem', { name: /^Logs\b/ }).first()
    await item.waitFor({ timeout: 15000 })
    await item.click()
  }
  await page.waitForTimeout(1500)
}

// dsh makes no Sandbox or Workspace for a session (docs/specs/project-sessions.md): the scripted agent
// changes the session Branch with `file` calls, each saved at once; a turn's checkpoint is the Branch head.
const L = '"$DSH_LAYERFS_CLI"', PB = '"$DSH_LAYERFS_PROJECT" "$DSH_LAYERFS_BRANCH"'
const writeCommand = (path, text) => `bash: printf '%s\\n' ${JSON.stringify(text)} | ${L} file write ${PB} ${path} -m "e2e: ${path}" >/dev/null`
const listingCommand = (path) => `bash: ${L} file list ${PB} / | ${L} file write ${PB} ${path} -m "e2e: ${path}" >/dev/null`

const tag = Date.now().toString(36)
// The Store (and so the project) runs on this machine; the host machine when unset.
const machine = E2E_MACHINE ?? 'macos-host'
const store = `e2e${tag}`, name = 'demo', project = `${store}/${name}`
let failed = false
let chatChild
try {
  step(`store + project ${project}`)
  const fixtureRoot = join(process.env.DSH_LAYERFS_DEV_DIR ?? fileURLToPath(new URL('../.dev', import.meta.url)), 'fixtures')
  mkdirSync(fixtureRoot, { recursive: true })
  const src = mkdtempSync(join(fixtureRoot, 'sessions-'))
  writeFileSync(join(src, 'README.md'), '# demo\n')
  mkdirSync(join(src, 'src')); writeFileSync(join(src, 'src', 'main.js'), 'console.log(1)\n')
  await createStore(http, store)
  const init = await http('POST', '/api/projects', { store, name, source: src })
  await until('project init', async () => (await http('GET', `/api/project-inits/${init.id}`)).step === 'done', 60000)

  step('a session in the selected workspace, placed in the project')
  const placed = await openProject(project)
  assert.ok(placed.sessionId && placed.workspaceId)
  await page.waitForTimeout(1500)
  // The project owns the session; selecting scratch must keep that same session.
  const owningWorkspace = (await must('sessions.scratchOptions')).workspaces.find((workspace) => workspace.workspaceId === placed.workspaceId)
  const scratch = join(fixtureRoot, `scratch-${tag}`)
  mkdirSync(scratch, { recursive: true })
  await page.getByRole('button', { name: /^Scratch folder:/ }).click()
  await page.getByRole('menuitem', { name: 'Enter a folder path' }).click()
  await page.getByRole('textbox', { name: 'Local folder path' }).fill(scratch)
  await page.getByRole('button', { name: 'Select folder', exact: true }).click()
  await until('scratch selected without changing ownership', async () => {
    const value = await must('session.place', { sessionId: placed.sessionId })
    return value.place?.project === project && value.place?.scratch === scratch
  })
  assert.equal(await page.getByRole('button', { name: 'Choose workspace', exact: true }).isVisible(), false, 'project mode uses its scratch selector')
  await must('sessions.choose', { sessionId: placed.sessionId, project: null })
  assert.equal((await must('session.place', { sessionId: placed.sessionId })).place.project, null)
  await must('sessions.choose', { sessionId: placed.sessionId, project })
  assert.equal((await must('session.place', { sessionId: placed.sessionId })).place.scratch, undefined, 'back in the project it has no folder yet: a new one at the first message')
  await must('sessions.scratch', { sessionId: placed.sessionId, cwd: scratch })
  const t1 = await runTurn(page, { message: `${writeCommand('/one.txt', 'one')}\nbash: echo note > scratch-note.txt`, newSession: false })
  assert.ok(t1.ok, `turn 1: ${t1.error}`)
  // The placed blank keeps its id when the first turn materializes it.
  const sid = placed.sessionId
  assert.equal(t1.sessionId, sid, 'the turn ran in the placed session')
  let state = await until('bound + 1 checkpoint', async () => {
    const s = await must('session.state', { sessionId: sid })
    return s.binding?.state === 'bound' && s.checkpoints.some((c) => c.kind === 'turn') ? s : null
  })
  const b = state.binding
  console.log({ branch: b.branch, sandbox: b.sandbox, mount: b.mount, scratch: b.scratch })
  assert.equal(b.project, project)
  assert.equal(b.sandbox, undefined, 'dsh made no Sandbox'); assert.equal(b.ws, undefined, 'dsh mounted no Workspace')
  assert.match(await savedText(b, '/one.txt'), /one/, 'one.txt on the session Branch')
  assert.ok(await hasSavedFile(b, '/README.md'), 'project files on the session Branch')
  assert.equal(await hasSavedFile(b, '/scratch-note.txt'), false, 'scratch writes stay outside the project Branch')
  assert.equal(b.scratch, scratch, 'chosen local folder retained at materialization')
  assert.ok(existsSync(b.scratch), 'scratch folder')
  assert.ok(existsSync(join(b.scratch, 'scratch-note.txt')), 'local shell writes selected scratch')
  const annotations = await must('session.annotations', { sessionId: sid })
  assert.equal('invocations' in annotations, false, 'annotations answers metadata, not the receipts')
  const receipts = await receiptsOf(sid)
  const writes = receipts.filter((item) => item.operation === 'file.write')
  assert.ok(writes.length > 0 && writes.every((item) => item.origin === 'tool' && item.toolCallId), 'the agent\'s file writes retain exact tool identities')
  assert.ok(!receipts.some((item) => item.origin === 'host' && ['workspace.commit', 'workspace.mount', 'sandbox.create'].includes(item.operation)), 'dsh mounted, created and committed nothing')
  const cp1 = state.checkpoints.find((c) => c.kind === 'turn')
  assert.ok(cp1.commit, 'turn 1 recorded the Branch head')

  step('turn 2')
  const t2 = await runTurn(page, { message: writeCommand('/two.txt', 'two'), newSession: false })
  assert.ok(t2.ok, `turn 2: ${t2.error}`)
  state = await until('2 checkpoints', async () => {
    const s = await must('session.state', { sessionId: sid })
    return s.checkpoints.filter((c) => c.kind === 'turn' && c.commit).length >= 2 ? s : null
  })
  assert.match(await savedText(state.binding, '/two.txt'), /two/, 'two.txt on the session Branch')

  step('unchanged turn records no commit')
  const t3 = await runTurn(page, { message: 'bash: ls', newSession: false })
  assert.ok(t3.ok)
  await sleep(1000)
  state = await must('session.state', { sessionId: sid })
  assert.equal(state.checkpoints.filter((c) => c.kind === 'turn' && c.commit).length, 2, 'ls made no checkpoint')

  step('restore files to turn 1')
  const restored = await must('checkpoints.restore', { sessionId: sid, commit: cp1.commit })
  assert.match(await savedText(restored.binding, '/one.txt'), /one/, 'one.txt after restore')
  assert.equal(await hasSavedFile(restored.binding, '/two.txt'), false, 'two.txt gone after restore')
  console.log({ restoredBranch: restored.binding.branch })

  step('branch the session at turn 1')
  await sleep(1500)
  state = await must('session.state', { sessionId: sid })
  const turn1 = state.checkpoints.find((c) => c.kind === 'turn' && c.turn === cp1.turn)
  assert.ok(turn1.endSeq !== undefined, 'turn 1 end seq recorded')
  const branched = await must('checkpoints.branch', { sessionId: sid, commit: turn1.commit, turn: turn1.turn })
  const child = branched.sessionId
  assert.ok(child && child !== sid)
  await page.waitForTimeout(2000)
  const t4 = await runTurn(page, { message: listingCommand('/listing.txt'), newSession: false })
  assert.ok(t4.ok, `child turn: ${t4.error}`)
  const cstate = await until('child bound', async () => {
    const s = await must('session.state', { sessionId: child })
    return s.binding?.state === 'bound' ? s : null
  })
  assert.equal(cstate.binding.from?.session, sid)
  assert.match(await savedText(cstate.binding, '/one.txt'), /one/, 'child has turn 1 files')
  assert.equal(await hasSavedFile(cstate.binding, '/two.txt'), false, 'child lacks turn 2 files')
  assert.match(await savedText(cstate.binding, '/listing.txt'), /one\.txt/)

  step('the row\'s Fork is titled like DSH\'s own forks, from the source\'s current title (issue 30)')
  {
    const rows = (await must('sessions.list', { project })).sessions
    const parentTitle = rows.find((r) => r.sessionId === sid)?.title
    const childTitle = rows.find((r) => r.sessionId === child)?.title
    console.log({ parentTitle, childTitle })
    if (parentTitle) assert.equal(childTitle, /\((\d+)\)$/.test(parentTitle) ? parentTitle.replace(/\((\d+)\)$/, (_, n) => `(${Number(n) + 1})`) : `${parentTitle} (1)`)
    const inherited = cstate.checkpoints.filter((c) => c.inherited === sid)
    assert.ok(inherited.some((c) => c.turn === cp1.turn), 'the fork carries the inherited turn 1 checkpoint (issue 31)')
  }

  step('DSH\'s Chat fork ("Branch into a new conversation") on turn 1 is a LayerFS session of its own (issue 1)')
  {
    await page.evaluate((id) => window.__dshLayerfs.openSession(id), sid)
    const branchButton = page.locator(`[data-turn-tail="${cp1.turn}"] button[aria-label="Branch into a new conversation"]`).first()
    await branchButton.waitFor({ state: 'attached', timeout: 20000 })
    await branchButton.locator('xpath=..').hover().catch(() => {})
    await branchButton.click({ force: true })
    chatChild = await until('the Chat fork opens', async () => {
      const id = await page.evaluate(() => window.__dshLayerfs.selectedSessionId())
      return id && id !== sid && id !== child ? id : null
    })
    // Placed in the project before its first message, and listed under it at once (issue 31).
    const placedFork = await until('the Chat fork is placed in the project', async () => {
      const value = await must('session.place', { sessionId: chatChild })
      return value.place?.project === project ? value : null
    })
    assert.equal(placedFork.place.project, project)
    const listedFork = await until('the Chat fork is listed under the project before its first message', async () => (await must('sessions.list', { project })).sessions.find((r) => r.sessionId === chatChild))
    console.log({ chatChild, title: listedFork.title })
    const before = await must('session.state', { sessionId: chatChild })
    assert.ok(before.checkpoints.some((c) => c.inherited === sid && c.turn === cp1.turn), 'inherited turn 1 checkpoint before the first message')
    const t5 = await runTurn(page, { message: listingCommand('/chat-fork.txt'), newSession: false })
    assert.ok(t5.ok, `Chat fork turn: ${t5.error}`)
    assert.equal(t5.sessionId, chatChild)
    const fstate = await until('Chat fork bound', async () => {
      const s = await must('session.state', { sessionId: chatChild })
      return s.binding?.state === 'bound' ? s : null
    })
    assert.equal(fstate.binding.from?.session, sid, 'forked from the source session')
    assert.notEqual(fstate.binding.branch, state.binding.branch, 'a Branch of its own')
    assert.notEqual(fstate.binding.scratch, state.binding.scratch, 'a scratch folder of its own, never its source\'s')
    assert.match(await savedText(fstate.binding, '/one.txt'), /one/, 'Chat fork has turn 1 files')
    assert.equal(await hasSavedFile(fstate.binding, '/two.txt'), false, 'Chat fork lacks turn 2 files')
    // The agent's managed CLI wrote through $DSH_LAYERFS_* onto the fork's own Branch.
    assert.match(await savedText(fstate.binding, '/chat-fork.txt'), /one\.txt/)
    assert.equal(await hasSavedFile(state.binding, '/chat-fork.txt'), false, 'nothing landed on the source Branch')
  }

  step('Restore to here, then undo it from "Saved before restore" (issue 2)')
  {
    const before = await must('session.state', { sessionId: child })
    const own = before.checkpoints.filter((c) => !c.inherited && c.commit && !c.error)
    const listing = own.find((c) => c.kind === 'turn')
    assert.ok(listing, 'the fork\'s own turn checkpoint')
    const inheritedTurn = before.checkpoints.find((c) => c.inherited && c.turn === cp1.turn)
    const back = await must('checkpoints.restore', { sessionId: child, commit: inheritedTurn.commit })
    assert.equal(await hasSavedFile(back.binding, '/listing.txt'), false, 'restored to the inherited turn 1: the fork\'s own file is gone')
    assert.match(await savedText(back.binding, '/one.txt'), /one/)
    const after = await must('session.state', { sessionId: child })
    const saved = after.checkpoints.find((c) => c.kind === 'manual' && /before restore/i.test(c.message))
    assert.ok(saved?.commit, 'a Saved before restore checkpoint')
    const undone = await must('checkpoints.restore', { sessionId: child, commit: saved.commit })
    assert.match(await savedText(undone.binding, '/listing.txt'), /one\.txt/, 'restoring Saved before restore brings the later files back')
  }

  step('LayerFS session store')
  await must('session.mirror', { sessionId: sid })
  const listed = await must('sessions.list', { project })
  console.log(listed.sessions.map((s) => ({ id: s.sessionId, stored: s.stored, cps: s.checkpoints, title: s.title })))
  const row = listed.sessions.find((s) => s.sessionId === sid)
  assert.ok(row?.stored, 'session stored in the project')
  const files = await http('GET', `/api/projects/${encodeURIComponent(project)}/fs?branch=${encodeURIComponent(`dsh.session.${sid.replace(/^session-/, '').replace(/[^A-Za-z0-9]/g, '').toLowerCase()}`)}&path=${encodeURIComponent('/.dsh/session')}`)
  console.log(JSON.stringify(files).slice(0, 300))

  step('Folder session (Scratch workspace): plain DSH, no binding')
  const scratchWs = await must('sessions.prepareScratch')
  assert.ok(scratchWs.workspaceId)
  await page.waitForTimeout(1500)
  // the page left the last project session before the turn is typed (it would land there)
  await until('the Scratch workspace is on screen', async () => !(await page.evaluate(() => window.__dshLayerfs.selectedSessionId())) || (await page.evaluate(() => window.__dshLayerfs.selectedSessionId())) !== chatChild, 15000).catch(() => {})
  // DSH reuses a blank of the Scratch workspace, and an earlier step's project
  // draft can still be that blank (it leaves the workspace only at its first
  // turn): put the blank on screen back in no project, as a person would.
  const blank = await page.evaluate(() => window.__dshLayerfs.selectedSessionId())
  if (blank && (await must('session.place', { sessionId: blank })).place?.project) await must('sessions.choose', { sessionId: blank, project: null })
  const ts = await runTurn(page, { message: 'bash: echo s > s.txt', newSession: false })
  assert.ok(ts.ok, `scratch turn: ${ts.error}`)
  const runtime = await must('runtime.status')
  assert.equal(runtime.sessionPersistence, 'stock', 'DSH\'s own session persistence runs (docs/specs/stock-session-logs.md)')
  const sstate = await must('session.state', { sessionId: ts.sessionId })
  assert.equal(sstate.binding, null, 'a Scratch-workspace session binds to nothing')
  assert.equal(sstate.checkpoints.length, 0, 'no checkpoints for a folder session')
  assert.ok(existsSync(join(scratchWs.anchor, 's.txt')), 's.txt in the workspace folder itself')

  step('Default workspace session: also a plain folder session')
  const defaultRow = await page.locator('button[aria-label^="New session in "]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label').replace(/^New session in /, '')))
  const defaultTitle = defaultRow.find((title) => /default/i.test(title))
  assert.ok(defaultTitle, `default workspace row in ${JSON.stringify(defaultRow)}`)
  const td = await runTurn(page, { workspace: defaultTitle, message: 'bash: echo d > d.txt' })
  assert.ok(td.ok, `default workspace turn: ${td.error}`)
  const dstate = await must('session.state', { sessionId: td.sessionId })
  assert.equal(dstate.binding, null)
  assert.equal(dstate.checkpoints.length, 0)
  // A folder session that already ran keeps running as stock DSH (not refused, not moved).
  const tl = await runTurn(page, { message: 'bash: echo l > l.txt', newSession: false })
  assert.ok(tl.ok, `second folder turn: ${tl.error}`)
  const lstate = await must('session.state', { sessionId: td.sessionId })
  assert.equal(lstate.binding, null)

  step('UI: the footer switch shows projects with sessions, a row folds its sessions, and the header menu opens the project picker')
  await dismiss(page)
  assert.equal(await page.locator('[data-layerfs-workspace-mount], [data-layerfs-work-areas], [data-layerfs-projects-section]').count(), 0, 'no injected sections')
  await page.evaluate(() => localStorage.removeItem('dsh-layerfs:workspaces-view'))
  const footerSwitch = page.getByRole('button', { name: 'Show LayerFS projects', exact: true })
  await footerSwitch.waitFor({ timeout: 15000 })
  await footerSwitch.click()
  const view = page.locator('[data-layerfs-workspaces-view]')
  await view.waitFor({ timeout: 15000 })
  assert.equal(await page.locator('[data-slot="sidebar.workspaces"] [data-row-key^="workspace:"]').count(), 0, 'the LayerFS view replaces the stock list')
  // Rows are named by the project alone; the Store and machine are in the tooltip (docs/specs/layerfs-workspaces.md §4).
  const rowTitle = `button[title^="${name} · ${store}"]`
  const projectRow = view.locator('[data-layerfs-project]').filter({ has: page.locator(rowTitle) }).first()
  const fold = projectRow.locator(rowTitle)
  await projectRow.waitFor({ timeout: 15000 })
  assert.equal(await projectRow.locator('[role=img][data-tone]').count(), 0, 'no status lights')
  await fold.click()
  assert.equal(await fold.getAttribute('aria-expanded'), 'true', 'a row click folds its sessions out')
  await projectRow.hover()
  await projectRow.getByRole('button', { name: new RegExp(`^Set up ${name}( · |$)`) }).click()
  // ⚙ opens the project dialog in configure mode (docs/specs/layerfs-workspaces.md §3).
  const setup = page.getByRole('dialog', { name, exact: true })
  await setup.getByText('Machine', { exact: true }).waitFor({ timeout: 15000 })
  await setup.locator(`[data-machine="${machine}"][aria-checked="true"]`).waitFor()
  await setup.getByRole('button', { name: 'Done', exact: true }).click()
  await setup.waitFor({ state: 'detached' })
  // The header's + → Other project… opens the picker; there is no Projects page.
  await view.locator('[data-layerfs-new-menu]').click()
  await page.getByRole('menuitem', { name: /^Other project/ }).click()
  const picker = page.getByRole('dialog', { name: 'Projects', exact: true })
  await picker.getByRole('button', { name: new RegExp(`^New session in ${name} · ${store}$`) }).waitFor({ timeout: 15000 })
  await picker.getByRole('button', { name: 'Close', exact: true }).click()
  await picker.waitFor({ state: 'detached' })
  await projectRow.hover()
  await projectRow.getByRole('button', { name: new RegExp(`^New session in ${name}( · |$)`) }).click()
  await page.waitForTimeout(1500)
  const tp = await runTurn(page, { message: writeCommand('/picked.txt', 'picked'), newSession: false })
  assert.ok(tp.ok, `picked project turn: ${tp.error}`)
  const pstate = await until('picked session bound', async () => {
    const s = await must('session.state', { sessionId: tp.sessionId })
    return s.binding?.state === 'bound' ? s : null
  })
  assert.equal(pstate.binding.project, project, 'the picked project')
  assert.match(await savedText(pstate.binding, '/picked.txt'), /picked/, 'picked.txt on the session Branch')
  assert.ok(await hasSavedFile(pstate.binding, '/README.md'), 'project files on the session Branch')
  await view.locator('[data-layerfs-view-switch]').click()
  await page.locator('[data-slot="sidebar.workspaces"] [data-row-key^="workspace:"]').first().waitFor({ timeout: 15000 })
  assert.equal(await view.count(), 0, 'switching back restores the stock browser')

  step('UI: the New Session project control shows no project, then switches and creates one')
  await page.locator(`[role=treeitem][data-row-key="session:${ts.sessionId}"]`).first().click()
  await page.getByRole('button', { name: 'New session', exact: true }).first().click()
  const heroChip = page.locator('[data-layerfs-hero] button[aria-label^="LayerFS project:"]').first()
  await heroChip.waitFor({ timeout: 15000 })
  await until('hero shows no project', async () => (await heroChip.innerText()).trim() === 'No project')
  await heroChip.click()
  // Rows show where the project runs; the Store is in the tooltip.
  await page.getByRole('menuitem').filter({ has: page.locator(`[title^="${name} · ${store}"]`) }).first().click()
  await until('hero switched to the project', async () => (await page.locator('[data-layerfs-hero] button[aria-label^="LayerFS project:"]').first().innerText()).trim() === name)
  await page.locator('[data-layerfs-hero] button[aria-label^="LayerFS project:"]').first().click()
  // New project… opens the project dialog in create mode (docs/specs/layerfs-workspaces.md §2-3).
  await page.getByRole('menuitem', { name: 'New project' }).click()
  const draft = page.getByRole('dialog', { name: 'New project', exact: true })
  // One page: Name and the Save to list (docs/specs/layerfs-workspaces.md §3); the chosen row opens in place.
  await draft.getByLabel('Name', { exact: true }).fill('blank')
  await draft.getByRole('radio', { name: new RegExp(`^\\s*${store.replace(/[.]/g, '\\.')}\\b`) }).click()
  // The fixture Store keeps its own machine (the host machine or DSH_E2E_MACHINE): no Move.
  await draft.getByRole('button', { name: 'Create and open' }).click()
  await draft.waitFor({ state: 'detached', timeout: 60000 })
  await until('hero on the new project', async () => (await page.locator('[data-layerfs-hero] button[aria-label^="LayerFS project:"]').first().innerText().catch(() => '')).trim() === 'blank', 60000)
  const tb = await runTurn(page, { message: writeCommand('/b.txt', 'b'), newSession: false })
  assert.ok(tb.ok, `new project turn: ${tb.error}`)
  const bstate = await until('new project session bound', async () => {
    const s = await must('session.state', { sessionId: tb.sessionId })
    return s.binding?.state === 'bound' ? s : null
  })
  assert.equal(bstate.binding.project, `${store}/blank`)

  step('UI: a project session has Files, History and Workspaces tabs; no LayerFS side panel')
  await must('sessions.open', { sessionId: sid, project })
  for (const name of ['Files', 'History', 'Workspaces']) await page.getByRole('tab', { name, exact: true }).first().waitFor({ timeout: 15000 })
  await page.getByRole('tab', { name: 'Workspaces', exact: true }).first().click()
  await page.locator('[data-mounts]').first().waitFor({ timeout: 15000 })
  assert.equal(await page.locator('[data-composer-seat] [contenteditable="true"]:visible').count(), 0, 'LayerFS tabs hide the composer')
  assert.equal(await page.getByRole('button', { name: new RegExp(`^Project ${project.replace('/', '\\/')}`) }).count(), 0, 'no LayerFS header button')
  assert.ok(!(await page.locator(`[role=treeitem][data-row-key="session:${sid}"]`).isVisible()), 'project conversation is excluded from normal workspace rows')
  await page.waitForTimeout(700)
  await page.screenshot({ path: '/tmp/e2e-sessions-sandbox.png' })
  await page.getByRole('tab', { name: 'Chat', exact: true }).first().click()

  step('dsh created no Sandbox and mounted nothing for the session')
  const made = (await must('logs.list', { by: dshCaller(sid), limit: 1000 })).lines.filter((line) => (line.argv[0] === 'sandbox' && line.argv[1] === 'create') || (line.argv[0] === 'workspace' && line.argv[1] === 'mount'))
  assert.deepEqual(made.map((line) => line.argv.join(' ')), [], 'no sandbox create or workspace mount in the session\'s calls')

  step('Logs: the agent\'s calls are labelled with its session and turn; Reset with confirm')
  const own = await must('logs.list', { by: dshCaller(sid), writes: true, limit: 1000 })
  console.log({ source: own.source, lines: own.lines.length })
  const commitLine = own.lines.find((line) => line.argv[0] === 'file' && line.argv[1] === 'write')
  assert.ok(commitLine, 'the agent\'s file write is in the call log, tagged with the session')
  assert.equal(commitLine.dsh?.sessionId, sid)
  assert.equal(commitLine.dsh?.match, 'tag')
  assert.ok(typeof commitLine.dsh?.turn === 'number', 'the line is labelled with its turn')
  await openLogs()
  await page.getByRole('heading', { name: 'Logs', level: 1 }).waitFor({ timeout: 15000 })
  const logRows = page.getByRole('table', { name: 'Calls' }).locator('tbody tr')
  const commitRow = logRows.filter({ hasText: 'layerfs file write' }).first()
  await commitRow.waitFor({ timeout: 15000 })
  await page.screenshot({ path: '/tmp/e2e-sessions-logs.png' })

  step('Logs: a row opens the call detail with its command and session')
  // Click the time cell: the command cell's popover may sit over the row below.
  await commitRow.locator('td').first().click()
  const detail = page.getByRole('dialog', { name: 'Call file write' })
  await detail.waitFor({ timeout: 10000 })
  assert.match(await detail.getByTestId('logs-detail-command').innerText(), /^layerfs file write /, 'the detail shows the full command')
  await detail.getByRole('button', { name: 'Open session', exact: true }).waitFor({ timeout: 10000 })
  await page.screenshot({ path: '/tmp/e2e-sessions-logs-detail.png' })
  await detail.getByRole('button', { name: 'Close', exact: true }).click()
  await detail.waitFor({ state: 'detached', timeout: 10000 })
  await page.getByRole('button', { name: 'Reset', exact: true }).click()
  const resetDialog = page.getByRole('dialog')
  await resetDialog.getByText('Reset the call log?').waitFor({ timeout: 10000 })
  await resetDialog.getByRole('button', { name: 'Reset', exact: true }).click()
  await page.getByText(/ calls removed\.$/).first().waitFor({ timeout: 15000 })
  const afterReset = await must('logs.list', { by: dshCaller(sid), limit: 1000 })
  assert.equal(afterReset.lines.length, 0, "Reset removed the session's calls")

  if (!process.argv.includes('--keep')) {
    step('cleanup')
    for (const id of [chatChild, child, sid, ts.sessionId, td.sessionId, tp.sessionId, tb.sessionId]) await must('sessions.forget', { sessionId: id })
    assert.ok(existsSync(join(scratch, 'scratch-note.txt')), 'forgetting a project session preserves user-selected scratch files')
    await http('DELETE', `/api/projects/${encodeURIComponent(`${store}/blank`)}`)
    await http('DELETE', `/api/projects/${encodeURIComponent(project)}`)
    await http('DELETE', `/api/stores/${encodeURIComponent(store)}?confirm=${encodeURIComponent(store)}`).catch((e) => console.log('store kept:', e.message))
  }

  console.log('\nE2E PASS')
} catch (error) {
  failed = true
  console.error('\nE2E FAIL:', error?.stack ?? error)
  await page.screenshot({ path: '/tmp/e2e-sessions-fail.png' }).catch(() => {})
} finally {
  if (logs.length) console.log('console:', logs.slice(0, 20).join('\n'))
  await browser.close()
  process.exit(failed ? 1 : 0)
}
