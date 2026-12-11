#!/usr/bin/env node
// End-to-end on a private dev home (sessions bind by use, docs/specs/sessions-bind-by-use.md
// §2.3, §10 item 8): a session's local history of a project survives the project's removal
// and the reuse of its name, and navigation and status reads never create execution
// resources. Needs a dev server started with DSH_LAYERFS_DEV_OVERLAY naming the fake model.
//   node test/e2e-project-bindings.mjs
// Checks: after a session binds a project (a task Branch written, one checkpoint), opening
// the session again, its project tabs and every status read (`session.state`,
// `session.projects`, `sessions.list`) make no Sandbox, no Workspace and no Branch, and the
// host calls no `sandbox create`, `workspace mount` or `branch fork` for it (nor a
// `dsh.project.*` identity Branch); with the project and its Store removed the session still
// lists the project as removed (`gone`, greyed in the picker), keeps its row's Branch and its
// checkpoint, opens with its transcript, and a restore is refused without changing anything;
// a new project of the same name is another project (known by its creation time): the
// session shows its row removed (`renamed`), the project's session list does not name it,
// and the checkpoint is still there.
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { createStore, openDev, runTurn } from '../tools/e2e-lib.mjs'
import { dshCaller } from '../src/shared/logs.ts'

const started = Date.now()
const { browser, page, logs } = await openDev()
page.setDefaultTimeout(20_000)
const dev = process.env.DSH_LAYERFS_DEV_DIR ?? fileURLToPath(new URL('../.dev', import.meta.url))
const store = `e2eabind${Date.now().toString(36)}`, project = `${store}/app`, encoded = encodeURIComponent(project)
const op = (name, args = {}) => page.evaluate(([name, args]) => window.__dshLayerfs.op(name, args), [name, args])
const http = async (method, path, body) => {
  const reply = await op('http', { method, path, body })
  if (reply.status < 200 || reply.status >= 300) throw Object.assign(new Error(`${method} ${path}: ${JSON.stringify(reply)}`), { code: reply.body?.code })
  return reply.body
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const until = async (what, fn, ms = 30000) => {
  const end = Date.now() + ms
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error(`timed out: ${what}`); await sleep(400) }
}
async function init() {
  await createStore(http, store)
  const job = await http('POST', '/api/projects', { store, name: 'app' })
  await until('project init', async () => {
    const current = await http('GET', `/api/project-inits/${job.id}`)
    if (current.error) throw new Error(JSON.stringify(current.error))
    return current.ended
  })
}
async function remove() {
  await http('DELETE', `/api/projects/${encoded}`)
  // The SDK can refuse removal while a concurrent status read holds a short
  // lease. Retry only that confirmed, side-effect-free refusal.
  for (let i = 0; i < 30; i++) {
    try { await http('DELETE', `/api/stores/${store}?confirm=${store}`); return }
    catch (error) { if (error.code !== 'InUse') throw error; await sleep(150) }
  }
  throw new Error('Store read leases did not settle')
}
const refusal = async (name, args) => page.evaluate(async ([name, args]) => {
  try { await window.__dshLayerfs.op(name, args); return null } catch (error) { return { code: error.code, message: error.message } }
}, [name, args])
/** What would be an execution resource of the project: the Sandboxes holding its Workspaces, and its Branches. */
const resources = async () => ({
  sandboxes: (await http('GET', `/api/projects/${encoded}/sandboxes`)).length,
  branches: (await op('projects.branches', { project })).items.map((b) => b.branch).sort(),
})
const tab = (name) => page.getByRole('tab', { name, exact: true }).first()
let id
try {
  await page.waitForFunction(() => window.__dshLayerfs)
  await init()

  // A session binds the project the way an agent does: a task Branch, a file on it.
  const L = '"$DSH_LAYERFS_CLI"'
  const turn = await runTurn(page, { message: `bash: ${L} branch fork ${project} task main >/dev/null && echo kept | ${L} file write ${project} task /kept.txt -m kept >/dev/null` })
  assert.ok(turn.ok, turn.error)
  id = turn.sessionId
  const checkpoint = await until('a checkpoint', async () => (await op('session.state', { sessionId: id })).checkpoints.find((c) => c.kind === 'turn' && c.commit))
  assert.deepEqual(checkpoint.entries.map((e) => [e.project, e.branch]), [[project, 'task']])
  const before = await resources()
  assert.deepEqual(before, { sandboxes: 0, branches: ['main', 'task'] }, 'no dsh.project.* identity Branch either')

  // Navigation and status reads: open the session again, show each project tab, read its state.
  await op('sessions.open', { sessionId: id })
  for (const name of ['Files', 'History', 'Workspaces', 'Stats']) {
    await tab(name).waitFor({ timeout: 15000 })
    await tab(name).click()
    await page.waitForTimeout(1200)
  }
  await op('session.state', { sessionId: id })
  await op('session.projects', { sessionId: id })
  await op('sessions.list', { project })
  await page.waitForTimeout(1000)
  assert.deepEqual(await resources(), before, 'no Sandbox, Workspace or Branch from reads')
  const host = (await op('logs.list', { by: dshCaller(id), limit: 1000 })).lines.filter((line) => line.tag?.startsWith('host.'))
  const made = host.filter((line) => ['sandbox create', 'workspace mount', 'branch fork'].includes(line.argv.slice(0, 2).join(' ')))
  assert.deepEqual(made.map((line) => line.argv.join(' ')), [], 'the host made nothing for the session')
  await tab('Chat').click()

  const bound = (await op('session.projects', { sessionId: id })).projects.find((p) => p.project === project)
  assert.equal(bound.state, 'bound'); assert.equal(bound.branch, 'task'); assert.ok(bound.created, 'the row carries the project\'s creation time')
  assert.deepEqual((await op('sessions.list', { project })).sessions.map((r) => r.sessionId), [id], 'the project lists the session')

  // The project and its Store go: the session's local history stays.
  await remove()
  const gone = await until('the project listed as removed', async () => (await op('session.projects', { sessionId: id })).projects.find((p) => p.project === project && p.state === 'removed'), 45000)
  assert.equal(gone.reason, 'gone')
  assert.equal(gone.branch, 'task', 'its Branch is still listed')
  assert.ok((await op('session.state', { sessionId: id })).checkpoints.some((c) => c.commit === checkpoint.commit), 'the checkpoint is kept')
  const restore = await refusal('checkpoints.restore', { sessionId: id, commit: checkpoint.commit })
  assert.ok(restore?.code, 'a restore of a removed project is refused')
  console.log({ removed: gone.reason, unreachable: gone.unreachable, restore: restore.code })
  assert.equal((await op('session.projects', { sessionId: id })).projects.find((p) => p.project === project).branch, gone.branch, 'the refused restore bound no Branch')
  await op('sessions.open', { sessionId: id })
  await page.getByText('done: 1 commands', { exact: false }).first().waitFor()
  await tab('Files').waitFor({ timeout: 15000 })
  await tab('Files').click()
  const picker = page.locator(`[data-project-picker="${project}"]`).first()
  await picker.waitFor({ timeout: 15000 })
  await until('the picker shows it removed', async () => (await picker.getAttribute('data-project-state')) === 'removed' && ((await picker.getAttribute('title')) ?? '').includes('Removed: the project no longer exists'), 15000)
  await tab('Chat').click()

  // A new project takes the name: another project. The session keeps its row, removed, and is not the new project's.
  await init()
  const reused = await until('the name names another project', async () => (await op('session.projects', { sessionId: id })).projects.find((p) => p.project === project && p.state === 'removed' && p.reason === 'renamed'), 45000)
  assert.equal(reused.branch, gone.branch, 'the row is unchanged')
  assert.equal(reused.created, bound.created, 'it names the old project\'s creation time')
  assert.deepEqual((await op('session.projects', { sessionId: id })).projects.filter((p) => p.project === project).length, 1, 'no row for the new project until a call uses it')
  assert.deepEqual((await op('sessions.list', { project })).sessions.map((r) => r.sessionId), [], 'the new project does not list the old session')
  assert.deepEqual(await refusal('checkpoints.restore', { sessionId: id, commit: checkpoint.commit }).then((r) => r?.code), 'ProjectIdentityChanged', 'nor restores onto it')
  assert.ok((await op('session.state', { sessionId: id })).checkpoints.some((c) => c.commit === checkpoint.commit), 'the checkpoint is kept')
  assert.deepEqual((await op('projects.branches', { project })).items.map((b) => b.branch), ['main'], 'the new project has none of the old Branches, and no dsh.project.* Branch')
  assert.deepEqual(logs.filter((line) => !/Failed to load resource/.test(line)), [])
  console.log(`PASS: e2e-project-bindings: reads create no Sandbox, Workspace or Branch; the session keeps its row and checkpoint through removal (removed: gone, restore refused) and name reuse (removed: renamed, not listed on the new project) (${Math.round((Date.now() - started) / 1000)} s)`)
} catch (error) {
  mkdirSync(join(dev, 'binding-artifacts'), { recursive: true })
  await page.screenshot({ path: join(dev, 'binding-artifacts', 'failure.png') })
  console.error(logs.join('\n'))
  throw error
} finally {
  if (id) await op('sessions.archive', { sessionId: id }).catch(() => {})
  await http('DELETE', `/api/projects/${encoded}`).catch(() => {})
  await http('DELETE', `/api/stores/${store}?confirm=${store}`).catch(() => {})
  await browser.close()
}
