#!/usr/bin/env node
// End-to-end: the LayerFS trajectory (docs/specs/layerfs-trajectory.md) on the
// bind-by-use model (docs/specs/sessions-bind-by-use.md) with the scripted fake
// model. Needs a dev server started with a fake-llm overlay.
//   DSH_LAYERFS_DEV_DIR=<dir> node test/e2e-trajectory.mjs [--keep]
// Checks: an ordinary session whose own `"$DSH_LAYERFS_CLI"` call forks a task
// Branch and writes it binds the project (`session.projects`), and
// `session.trajectory` joins that tool call to its LayerFS calls (fork, write)
// and the version the write created (with its Branch), and a plain call to
// none; `session.trajectory.record` reads the call in full; a subagent's call
// has its own trajectory with its log. The bound session's Trajectory tab is
// this plugin's (the "Only LayerFS writes" filter), shows the committing call
// with its `+` chip and its project tag, opens a call in the inspector, filters
// to LayerFS writes, and the chip opens the History tab on that commit; Chat's
// Inspect on a call opens it on that call. Each mode shows one Trajectory tab: a
// session with no LayerFS call (DSH mode) keeps DSH's stock Trajectory (its
// "Duration" toolbar) and no project tabs, and returning to the bound session
// brings ours back. At 1440/1180/834/390 the tab's frame fills the pane, the
// timeline folds by default (desktop open with more than one turn, folded for
// one turn and on a phone), and the inspector moves from an inline pane to a
// drawer. Conversations are left in the dev server's DSH (`sessions.delete`
// deletes only legacy project conversations); the Store and project are removed.
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createStore, openDev, runTurn } from '../tools/e2e-lib.mjs'
import { dismiss } from '../tools/ui.mjs'

const step = (m) => console.log(`\n== ${m}`)
const shots = process.env.E2E_SHOTS ?? '/tmp'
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
const tools = (turn) => turn.records.filter((r) => r.kind === 'tool')

/** The timeline fold the view reads at its first decision; a width case clears it before mounting. */
const TIMELINE_KEY = 'dsh-layerfs:trajectory-timeline'
const timelineToggle = () => page.locator('[class*="timelineToggle"]').first()
const widthOf = async (locator) => (await locator.boundingBox())?.width ?? 0
const near = (actual, expected, tolerance, message) => assert.ok(
  Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance,
  `${message}: ${actual} (expected ${expected} ± ${tolerance})`,
)
/** Open a conversation view by name: its tab when shown, or its row in the More menu on a phone. */
const openView = async (name) => {
  const tab = page.getByRole('tab', { name, exact: true }).first()
  if (await tab.isVisible().catch(() => false)) { await tab.click(); return }
  const more = page.getByRole('button', { name: 'More conversation views' }).first()
  await more.waitFor({ timeout: 10000 })
  await more.click()
  await page.getByRole('menuitem', { name, exact: true }).first().click()
}
/** A fresh page at this viewport, with no stored fold, so the next mount decides from turns alone. */
const reloadAt = async (width, height) => {
  await page.setViewportSize({ width, height })
  await page.evaluate((key) => localStorage.removeItem(key), TIMELINE_KEY)
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForFunction(() => window.__dshLayerfs, null, { timeout: 30000 })
  await dismiss(page)
  await page.waitForTimeout(400)
  if (width <= 834) await page.waitForSelector('[data-sidebar-collapsed]', { timeout: 10000 })
  // 834 is still a desktop shell: it auto-collapses the sidebar to its 56px rail. Wait for that width, not just the flag.
  if (width === 834) await page.waitForFunction(() => [...document.querySelectorAll('[class*="sidebarCol"]')]
    .some((el) => Math.round(el.getBoundingClientRect().width) === 56), null, { timeout: 10000 })
}
const openSessionUI = async (sessionId) => {
  await must('sessions.open', { sessionId })
  await page.getByRole('tab', { name: 'Chat', exact: true }).first().waitFor({ timeout: 15000 })
  await page.waitForTimeout(1200)
}
const openTrajectoryView = async () => {
  await openView('Trajectory')
  await timelineToggle().waitFor({ timeout: 15000 })
  await page.waitForTimeout(800)
}
const openFilesView = async () => {
  await openView('Files')
  await page.waitForTimeout(1200)
}

const tag = Date.now().toString(36)
const store = `e2ebtj${tag}`, name = 'demo', project = `${store}/${name}`, task = `e2eb-task-${tag}`
let failed = false, sid
try {
  step(`store + project ${project}`)
  const fixtureRoot = join(process.env.DSH_LAYERFS_DEV_DIR ?? fileURLToPath(new URL('../.dev', import.meta.url)), 'fixtures')
  mkdirSync(fixtureRoot, { recursive: true })
  const src = mkdtempSync(join(fixtureRoot, 'trajectory-'))
  writeFileSync(join(src, 'README.md'), '# demo\n')
  await createStore(http, store)
  const init = await http('POST', '/api/projects', { store, name, source: src })
  await until('project init', async () => (await http('GET', `/api/project-inits/${init.id}`)).step === 'done', 60000)

  step('one turn in an ordinary session: a call that forks a task Branch and commits a write to it through LayerFS, and a plain call')
  // The agent forks its own task Branch (develop-in-layerfs) and names the project in each call:
  // one tool call, two LayerFS calls, one new version (the write's Commit).
  const writeAndCommit = `"$DSH_LAYERFS_CLI" branch fork ${project} ${task} main && printf 'traced\\n' | "$DSH_LAYERFS_CLI" file write ${project} ${task} /traced.txt -m "trajectory e2e"`
  const turn = await runTurn(page, { message: `bash: ${writeAndCommit}\nbash: echo plain` })
  assert.ok(turn.ok, `turn: ${turn.error}`)
  sid = turn.sessionId
  assert.ok(sid, 'the turn ran in a session')
  const bound = await until('bound by use', async () => {
    const answer = await must('session.projects', { sessionId: sid })
    return answer.projects.find((p) => p.project === project && p.state !== 'removed' && p.branch === task) ?? null
  })
  const branch = task
  assert.equal(bound.branch, task, 'the Branch the session wrote')

  step('session.trajectory joins the call to its LayerFS calls and the version it created')
  const answer = await until('receipts collected', async () => {
    const a = await must('session.trajectory', { sessionId: sid })
    return a.turns.some((x) => tools(x).some((c) => c.ops.some((o) => o.operation === 'file.write'))) ? a : null
  })
  assert.equal(answer.logLoaded, true)
  assert.equal(answer.branch, branch)
  const t1 = answer.turns.find((x) => x.turn === 1)
  assert.ok(t1, 'turn 1')
  assert.ok(t1.records.some((r) => r.kind === 'user' && /echo plain/.test(r.text)), 'the user message is a record')
  assert.ok(t1.records.some((r) => r.kind === 'assistant'), 'the model step is a record')
  const committing = tools(t1).find((c) => c.ops.some((o) => o.operation === 'file.write'))
  const plain = tools(t1).find((c) => c !== committing)
  assert.equal(committing.name, 'bash')
  assert.match(committing.summary, /file write/)
  assert.ok(committing.endedAt >= committing.at, 'the call has its result time')
  assert.deepEqual(committing.ops.map((o) => o.operation), ['branch.fork', 'file.write'], 'two LayerFS calls in one tool call')
  assert.equal(answer.project, project, 'the trajectory names the bound project')
  const commitOp = committing.ops.find((o) => o.operation === 'file.write')
  assert.equal(commitOp.versions.length, 1)
  const version = commitOp.versions[0]
  assert.equal(version.effect, 'created')
  assert.equal(version.branch, branch, 'opens on the session branch')
  assert.ok(plain && plain.ops.length === 0 && plain.summary === 'echo plain', 'a call without LayerFS calls')
  assert.ok(answer.counts.versionsCreated >= 1 && answer.counts.callsWithVersions >= 1, `counts ${JSON.stringify(answer.counts)}`)
  const detail = await must('session.trajectory.record', { sessionId: sid, seq: committing.seq })
  assert.equal(detail.kind, 'tool')
  assert.match(detail.args, /file write/)
  assert.equal(typeof detail.result, 'string')
  console.log({ branch, version: version.id.slice(0, 10) })

  step('a finished subagent\'s trajectory has its conversation log (read from disk once DSH unloads it)')
  const childCall = `"$DSH_LAYERFS_CLI" file write ${project} ${task} /child.txt --message "child write" <<< child`
  const parentTurn = await runTurn(page, { message: `subagent: traj-child | bash: ${childCall}\\n`, newSession: false })
  assert.ok(parentTurn.ok, `parent turn: ${parentTurn.error}`)
  const child = await until('the child\'s tagged call', async () => {
    const lines = (await must('logs.list', { project, limit: 200 })).lines ?? []
    const line = lines.find((l) => l.argv?.[0] === 'file' && l.argv?.[1] === 'write' && l.dsh?.sessionId && l.dsh.sessionId !== sid)
    return line?.dsh.sessionId
  })
  const childAnswer = await until('the child\'s trajectory with its log', async () => {
    const a = await must('session.trajectory', { sessionId: child })
    return a.logLoaded && a.turns.some((x) => tools(x).some((c) => c.ops.some((o) => o.operation === 'file.write'))) ? a : null
  }, 60000)
  assert.ok(childAnswer.turns.some((x) => x.records.some((r) => r.kind === 'user')), 'the child\'s prompt is a record')
  const childRecord = tools(childAnswer.turns.find((x) => tools(x).length))[0]
  const childDetail = await must('session.trajectory.record', { sessionId: child, seq: childRecord.seq })
  assert.ok(childDetail, 'the child\'s call reads in full')

  // A subagent's calls bind to its root: the root still lists the one project, the child adds no other.
  assert.deepEqual((await must('session.projects', { sessionId: sid })).projects.filter((p) => p.state !== 'removed').map((p) => p.project), [project], 'the root lists the project once')

  step('UI: the bound session\'s Trajectory tab is the LayerFS trajectory')
  await must('sessions.open', { sessionId: sid })
  const tab = page.getByRole('tab', { name: 'Trajectory', exact: true }).first()
  await tab.waitFor({ timeout: 15000 })
  await page.evaluate((key) => localStorage.removeItem(key), TIMELINE_KEY)
  await tab.click()
  const onlyWrites = page.getByRole('checkbox', { name: 'Only LayerFS writes' }).first()
  await onlyWrites.waitFor({ timeout: 15000 })
  assert.equal(await page.getByRole('tab', { name: 'LayerFS', exact: true }).count(), 0, 'the old LayerFS tab is gone')
  assert.equal(await page.getByRole('tab', { name: 'Trajectory', exact: true }).count(), 1, 'one Trajectory tab in LayerFS mode')
  await page.getByText('echo plain', { exact: true }).first().waitFor({ timeout: 15000 })
  // `shortId` keeps the 0x12/0x32 tag and 14 characters (`layerfs commit get` accepts the prefix).
  const chip = page.locator(`button[aria-label^="New version ${version.id.slice(0, 14)}"]`).first()
  await chip.waitFor({ timeout: 5000 })
  // Each LayerFS call carries its project's tag (a button: it makes the project active and opens Files).
  assert.ok(await page.locator(`button[data-project-tag="${project}"]`).count() >= 1, 'the calls carry a project tag')
  // The fold is decided once per session: two turns start open with no stored choice.
  // Assert the toggle itself (the group only renders while open), and click only if a
  // fold slipped through, never merely waiting for the group.
  await timelineToggle().waitFor({ timeout: 5000 })
  const expandedByDefault = await timelineToggle().getAttribute('aria-expanded')
  assert.equal(expandedByDefault, 'true', 'two turns start open on a desktop with no stored fold')
  if (expandedByDefault !== 'true') await timelineToggle().click()
  await page.getByRole('group', { name: 'Trajectory timeline' }).first().waitFor({ timeout: 5000 })
  await page.waitForTimeout(400)
  await page.screenshot({ path: join(shots, 'e2e-trajectory-tab.png') })

  step('UI: a tool row opens the inspector; its LayerFS tab offers Open in History')
  // The row's main button (the user message mentions the command too: pick the TOOL row).
  await page.locator('button[aria-pressed]').filter({ hasText: 'TOOL' }).filter({ hasText: 'file write' }).first().click()
  const inspector = page.getByRole('complementary', { name: 'Record details' })
  await inspector.waitFor({ timeout: 5000 })
  await inspector.getByText(committing.callId, { exact: true }).waitFor({ timeout: 5000 })
  await inspector.getByRole('tab', { name: 'Payload', exact: true }).click()
  await inspector.getByText(/file write/).first().waitFor({ timeout: 10000 })
  await inspector.getByRole('tab', { name: 'LayerFS', exact: true }).click()
  await inspector.getByRole('button', { name: 'Open in History', exact: true }).first().waitFor({ timeout: 5000 })
  await page.screenshot({ path: join(shots, 'e2e-trajectory-inspector.png') })
  await inspector.getByRole('button', { name: 'Close details' }).click()
  await inspector.waitFor({ state: 'detached', timeout: 5000 })

  step('UI: Only LayerFS writes hides the plain call and keeps the committing one')
  await onlyWrites.check()
  await until('plain call hidden', async () => (await page.getByText('echo plain', { exact: true }).count()) === 0, 5000)
  await chip.waitFor({ timeout: 5000 })
  await onlyWrites.uncheck()
  await page.getByText('echo plain', { exact: true }).first().waitFor({ timeout: 5000 })

  step('UI: the version chip opens History on that commit')
  await chip.click()
  await page.getByRole('tab', { name: 'History', exact: true, selected: true }).first().waitFor({ timeout: 10000 })
  // The commit detail's id control carries the full id (`CopyId`); its <code> shows `shortId`.
  await page.locator(`[data-copy-id="${version.id}"]`).first().waitFor({ timeout: 20000 })
  await page.waitForTimeout(600)
  await page.screenshot({ path: join(shots, 'e2e-trajectory-history.png') })
  await page.getByRole('tab', { name: 'Chat', exact: true }).first().click()

  step('UI: Chat\'s Inspect on a tool call opens the LayerFS trajectory on that call')
  await page.getByRole('tab', { name: 'Chat', exact: true }).first().click()
  await page.getByText(/^Completed in/).first().click()
  await page.getByText('Ran commands').first().click()
  await page.getByText('echo plain').last().click()
  await page.getByRole('button', { name: 'Inspect' }).first().click()
  await page.getByRole('tab', { name: 'Trajectory', exact: true, selected: true }).first().waitFor({ timeout: 10000 })
  await page.getByRole('checkbox', { name: 'Only LayerFS writes' }).first().waitFor({ timeout: 10000 })
  await page.getByRole('tab', { name: 'Payload', exact: true }).first().waitFor({ timeout: 10000 })
  await page.getByRole('tab', { name: 'Chat', exact: true }).first().click()

  step('UI: a session with no LayerFS call (DSH mode) keeps DSH\'s stock Trajectory and has no project tabs')
  await dismiss(page)
  const folder = await runTurn(page, { message: 'bash: echo folder' })
  assert.ok(folder.ok, `folder turn: ${folder.error}`)
  assert.notEqual(folder.sessionId, sid, 'a new session')
  assert.deepEqual((await must('session.projects', { sessionId: folder.sessionId })).projects, [], 'it binds no project')
  assert.equal((await must('session.state', { sessionId: folder.sessionId })).binding, null, 'it has no binding')
  const stockTab = page.getByRole('tab', { name: 'Trajectory', exact: true })
  await stockTab.first().waitFor({ timeout: 15000 })
  await until('the project tabs leave', async () => (await page.getByRole('tab', { name: 'Files', exact: true }).count()) === 0, 10000)
  await page.waitForTimeout(1000)
  assert.equal(await stockTab.count(), 1, 'one Trajectory tab in DSH mode')
  for (const name of ['Files', 'History', 'Workspaces', 'Stats']) assert.equal(await page.getByRole('tab', { name, exact: true }).count(), 0, `no ${name} tab in DSH mode`)
  await stockTab.first().click()
  await page.getByText('Duration', { exact: true }).first().waitFor({ timeout: 15000 })
  assert.equal(await page.getByRole('checkbox', { name: 'Only LayerFS writes' }).count(), 0, 'not the LayerFS trajectory')
  await page.screenshot({ path: join(shots, 'e2e-trajectory-stock.png') })
  await page.getByRole('tab', { name: 'Chat', exact: true }).first().click()

  step('UI: back in the bound session (LayerFS mode) there is again one Trajectory tab, ours')
  await must('sessions.open', { sessionId: sid })
  await page.getByRole('tab', { name: 'Files', exact: true }).first().waitFor({ timeout: 15000 })
  await page.waitForTimeout(1500)
  const again = page.getByRole('tab', { name: 'Trajectory', exact: true })
  assert.equal(await again.count(), 1, 'one Trajectory tab after switching modes')
  await again.first().click()
  await page.getByRole('checkbox', { name: 'Only LayerFS writes' }).first().waitFor({ timeout: 15000 })
  await page.getByRole('tab', { name: 'Chat', exact: true }).first().click()

  step('UI: attachments still work in LayerFS mode (DSH\'s ui-attachment declares the stock Trajectory)')
  const imgs = await page.locator('img').count()
  const png = join(fixtureRoot, 'attach.png')
  writeFileSync(png, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'))
  await page.locator('input[type=file]').first().setInputFiles(png)
  await until('attachment chip', async () => (await page.locator('img').count()) > imgs, 10000)

  step('UI: the tab frame fills the pane and the timeline folds at four widths')
  const widthCases = [
    { width: 1440, height: 900, viewArea: 1153, inline: true },
    { width: 1180, height: 820, viewArea: 893, inline: true },
    { width: 834, height: 1194, viewArea: 771, inline: false },
    { width: 390, height: 844, viewArea: 383, inline: null },
  ]
  for (const c of widthCases) {
    await reloadAt(c.width, c.height)
    await openSessionUI(sid)
    await openTrajectoryView()
    const expanded = await timelineToggle().getAttribute('aria-expanded')
    const viewWidth = await widthOf(page.locator('[class*="viewArea"]').first())
    const frameWidth = await widthOf(page.locator('[class~="views_frame"]').first())
    const bodyWidth = await widthOf(page.locator('[class~="trajectory_body"]').first())
    near(viewWidth, c.viewArea, 2, `${c.width}: viewArea width`)
    near(frameWidth, viewWidth, 2, `${c.width}: the frame fills the viewArea`)
    if (c.width === 390) {
      // A phone folds even a two-turn session, and the fold must not push the page sideways.
      assert.equal(expanded, 'false', '390: the timeline starts folded on a phone')
      assert.equal(await page.getByRole('group', { name: 'Trajectory timeline' }).first().isVisible(), false, '390: the lanes are folded')
      const overflow = await page.evaluate(() => ({
        document: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        body: document.body.scrollWidth - document.body.clientWidth,
      }))
      assert.equal(overflow.document, 0, `390: no horizontal page scroll (${JSON.stringify(overflow)})`)
      assert.ok(overflow.body <= 0, `390: the body does not scroll sideways (${JSON.stringify(overflow)})`)
      // Files: the tree is a drawer when the Files container (359px here) is 600px or
      // less, and it covers that frame, not the viewport (upstream eacb356).
      await openFilesView()
      const side390 = page.locator('aside[aria-label="Files"]').first()
      const files390 = await page.locator('[class~="Files_frame"]').first().boundingBox()
      assert.equal(await side390.evaluate((el) => getComputedStyle(el).position), 'absolute', '390: Files .side is a drawer')
      assert.equal(await side390.isVisible(), false, '390: the Files tree starts closed')
      await page.locator('button[aria-label="Files"]').first().click()
      await page.waitForTimeout(400)
      const drawer = await side390.boundingBox()
      assert.ok(drawer && files390, '390: the Files drawer opens')
      // The Files frame has no border of its own since the design spec (ccdcaa15): the drawer covers it edge to edge.
      near(drawer.width, files390.width, 1, '390: the Files drawer covers the frame width')
      near(drawer.x, files390.x, 1, '390: the Files drawer starts at the frame edge')
      near(drawer.x + drawer.width, files390.x + files390.width, 1, '390: the Files drawer ends at the frame edge')
      console.log(`${c.width}px:`, { viewArea: viewWidth, frame: frameWidth, folded: true, filesSide: 'drawer', overflow })
      continue
    }
    assert.equal(expanded, 'true', `${c.width}: two turns start open on a desktop`)
    // `.frame.frame` pads by clamp(12px, 2vw, 24px) each side; derive it from this viewport,
    // so a different browser scrollbar (which moves the viewArea) does not change the check.
    const inset = Math.min(24, Math.max(12, 0.02 * c.width))
    near(bodyWidth, viewWidth - 2 * inset, 1, `${c.width}: the trajectory body fills the frame`)
    // The inspector is inline while the body is wider than its 820px drawer breakpoint.
    await page.locator('button[aria-pressed]').filter({ hasText: 'TOOL' }).filter({ hasText: 'file write' }).first().click()
    const inspector = page.getByRole('complementary', { name: 'Record details' })
    await inspector.waitFor({ timeout: 5000 })
    const inspectorPosition = await inspector.evaluate((el) => getComputedStyle(el).position)
    assert.equal(inspectorPosition, c.inline ? 'static' : 'absolute', `${c.width}: inspector is ${c.inline ? 'inline' : 'a drawer'}`)
    await inspector.getByRole('button', { name: 'Close details' }).click()
    await inspector.waitFor({ state: 'detached', timeout: 5000 })
    // Files: a 240px side list beside the file pane; at 834 the Files container is
    // 731px, so the upstream eacb356 container rule (<=600) keeps the tree at 200px
    // beside the file rather than the old viewport-rule drawer.
    await openFilesView()
    const side = page.locator('aside[aria-label="Files"]').first()
    const filesBox = await page.locator('[class~="Files_frame"]').first().boundingBox()
    if (c.width === 834) {
      assert.equal(await side.evaluate((el) => getComputedStyle(el).position), 'static', '834: Files .side is in the flow (container 731 > 600)')
      const sideBox = await side.boundingBox()
      assert.ok(sideBox, '834: Files shows its side list')
      near(sideBox.width, 200, 1, '834: Files .side is 200px beside the file')
      assert.ok(filesBox, '834: Files frame measured')
      assert.ok(Math.abs(sideBox.x - filesBox.x) <= 1, '834: the side list starts at the frame')
      assert.ok(sideBox.x + sideBox.width < filesBox.x + filesBox.width, '834: the side list sits beside the main pane')
    } else {
      const sideBox = await side.boundingBox()
      assert.ok(sideBox, `${c.width}: Files shows its side list`)
      near(sideBox.width, 240, 0.5, `${c.width}: Files .side is 240px`)
      assert.ok(filesBox, `${c.width}: Files frame measured`)
      assert.ok(Math.abs(sideBox.x - filesBox.x) <= 1, `${c.width}: the side list starts at the frame's left`)
      assert.ok(sideBox.x + sideBox.width < filesBox.x + filesBox.width, `${c.width}: the side list sits beside the main pane`)
    }
    console.log(`${c.width}px:`, {
      viewArea: viewWidth, frame: frameWidth, trajectory: bodyWidth,
      inspector: c.inline ? 'inline' : 'drawer', filesSide: c.width === 834 ? 200 : 240,
    })
  }

  step('UI: a one-turn session starts with the timeline folded on a desktop')
  await reloadAt(1440, 900)
  // One LayerFS read binds the project too (read and write both bind), so the session has our Trajectory.
  const oneTurn = await runTurn(page, { message: `bash: "$DSH_LAYERFS_CLI" branch list ${project}` })
  assert.ok(oneTurn.ok, `one-turn session: ${oneTurn.error}`)
  await until('the one-turn session binds', async () => (await must('session.projects', { sessionId: oneTurn.sessionId })).projects.some((p) => p.project === project && !p.mentioned))
  await openTrajectoryView()
  const oneExpanded = await timelineToggle().getAttribute('aria-expanded')
  assert.equal(oneExpanded, 'false', 'one turn starts folded on a desktop')
  assert.equal(await page.getByRole('group', { name: 'Trajectory timeline' }).first().isVisible(), false, 'the lanes are folded for one turn')
  await timelineToggle().click()
  await page.getByRole('group', { name: 'Trajectory timeline' }).first().waitFor({ timeout: 5000 })
  console.log('one turn:', { expanded: oneExpanded, openedByClick: true })

  if (!process.argv.includes('--keep')) {
    step('cleanup')
    await http('DELETE', `/api/projects/${encodeURIComponent(project)}`)
    await http('DELETE', `/api/stores/${encodeURIComponent(store)}?confirm=${encodeURIComponent(store)}`).catch((e) => console.log('store kept:', e.message))
  }
  console.log('\nE2E PASS')
} catch (error) {
  failed = true
  console.error('\nE2E FAIL:', error?.stack ?? error)
  await page.screenshot({ path: join(shots, 'e2e-trajectory-fail.png') }).catch(() => {})
} finally {
  if (logs.length) console.log('console:', logs.slice(0, 20).join('\n'))
  await browser.close()
  process.exit(failed ? 1 : 0)
}
