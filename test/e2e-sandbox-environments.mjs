#!/usr/bin/env node
// End-to-end: records layout 4 (LayerFS b09f95fb51) — a Sandbox bound to no
// project, through the host API of a dev server (docs/specs/sandbox-list-reads.md
// "Records layout 4"). Needs a dev server pinned to a layout-4 CLI.
//   node test/e2e-sandbox-environments.mjs [--keep]
// Checks: New Sandbox with no project (and K), Workspaces mounted from two
// projects of one Store and from another Store (one daemon per Store), each
// Workspace's project, a command run in one, a commit, the machines view's
// Stores and projects, the New Sandbox dialog with no Project field, delete.
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createStore, E2E_MACHINE, openDev } from '../tools/e2e-lib.mjs'
import { openPanel } from '../tools/ui.mjs'

const step = (m) => console.log(`\n== ${m}`)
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
const until = async (what, fn, ms = 60000) => {
  const end = Date.now() + ms
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error(`timed out: ${what}`); await sleep(500) }
}
const enc = encodeURIComponent

const tag = Date.now().toString(36)
const machine = E2E_MACHINE ?? null
const storeA = `e2e${tag}a`, storeB = `e2e${tag}b`
const projects = [`${storeA}/one`, `${storeA}/two`, `${storeB}/three`]
const box = `e2e${tag}-box`
let failed = false
try {
  step(`Stores ${storeA}, ${storeB} and projects ${projects.join(', ')}`)
  const fixtureRoot = join(process.env.DSH_LAYERFS_DEV_DIR ?? fileURLToPath(new URL('../.dev', import.meta.url)), 'fixtures')
  mkdirSync(fixtureRoot, { recursive: true })
  await createStore(http, storeA)
  await createStore(http, storeB)
  for (const key of projects) {
    const src = mkdtempSync(join(fixtureRoot, 'env-'))
    writeFileSync(join(src, 'README.md'), `# ${key}\n`)
    const [store, name] = key.split('/')
    const init = await http('POST', '/api/projects', { store, name, source: src })
    await until(`init ${key}`, async () => (await http('GET', `/api/project-inits/${init.id}`)).step === 'done')
  }

  step('features: the pinned CLI has records layout 4')
  const view = await http('GET', '/api/machines')
  assert.equal(view.features?.sandboxEnvironments, true, 'pin a LayerFS whose Sandboxes take Workspaces from any project')

  step(`New Sandbox ${box}: no project, K = 4`)
  await http('POST', '/api/sandboxes', { name: box, workspaces: 4, ...(machine ? { machine } : {}) })
  let info = await http('GET', `/api/sandboxes/${enc(box)}`)
  assert.deepEqual([info.stores, info.projects, info.workspaces.length, info.project], [[], [], 0, null], 'a new Sandbox holds nothing yet')
  assert.equal(info.legacy, undefined)
  assert.equal(info.workspaceCapacity, 4)

  step('mount Workspaces from two projects of one Store and from another Store')
  const mounted = []
  for (const [i, key] of projects.entries()) {
    const made = await http('POST', `/api/sandboxes/${enc(box)}/workspaces`, { project: key, branch: `env-${tag}-${i}`, fork: true, name: `w${i}` })
    assert.equal(made.workspace, `${box}:w${i}`)
    mounted.push(made.workspace)
  }
  info = await http('GET', `/api/sandboxes/${enc(box)}`)
  assert.deepEqual(info.stores, [storeA, storeB], 'one daemon per Store')
  assert.deepEqual(info.daemons.map((d) => d.store).sort(), [storeA, storeB])
  assert.ok(info.daemons.every((d) => d.started && d.workspaces === 4), JSON.stringify(info.daemons))
  assert.deepEqual(info.projects, [...projects].sort())
  assert.deepEqual(Object.fromEntries(info.workspaces.map((w) => [w.ws, w.project])), Object.fromEntries(mounted.map((ws, i) => [ws, projects[i]])))

  step('the machines view and a project\'s Sandboxes name its Stores and projects')
  const row = (await http('GET', '/api/machines')).sandboxes.find((b) => b.name === box)
  assert.deepEqual([row.stores, row.projects, row.project, row.legacy], [[storeA, storeB], [...projects].sort(), null, undefined])
  const ofTwo = await http('GET', `/api/projects/${enc(projects[1])}/sandboxes`)
  assert.ok(ofTwo.some((b) => b.name === box), 'listed under a project of its Store')

  step('run a command in the other Store\'s Workspace, then commit it')
  const ws = mounted[2]
  const started = await http('POST', `/api/workspaces/${enc(ws)}/commands`, { command: 'echo layout4 > made.txt && cat README.md' })
  const done = await until('command ends', async () => {
    const list = await http('GET', `/api/workspaces/${enc(ws)}/commands`)
    const items = Array.isArray(list) ? list : list.items ?? list.commands ?? []
    const c = items.find((x) => x.id === (started.id ?? started.command?.id)) ?? (items.length === 1 ? items[0] : null)
    return c && c.state !== 'running' ? c : null
  })
  assert.equal(done.exitCode, 0, JSON.stringify(done))
  assert.match(done.stdout, new RegExp(`# ${projects[2].replace('/', '\\/')}`), 'the Workspace is the project\'s tree')
  const commit = await http('POST', `/api/workspaces/${enc(ws)}/commit`, { message: 'layout 4 e2e' })
  assert.ok(typeof commit.commit === 'string' && commit.commit.length > 10, JSON.stringify(commit))
  const saved = await http('GET', `/api/projects/${enc(projects[2])}/file?branch=${enc(`env-${tag}-2`)}&path=${enc('/made.txt')}`)
  assert.match(JSON.stringify(saved), /layout4/, 'the commit landed on the project\'s Branch')

  step('UI: New Sandbox has no Project field; the Sandbox page names its projects')
  await openPanel(page, 'LayerFS')
  await page.locator('header[aria-label="Home navigation"]').first().waitFor({ timeout: 15000 })
  await page.getByRole('tab', { name: /^Sandboxes/ }).first().click()
  await page.waitForTimeout(1500)
  await page.getByRole('button', { name: /^New Sandbox/ }).first().click()
  const dialog = page.getByRole('dialog').first()
  await dialog.getByText('Workspaces per Store').first().waitFor({ timeout: 15000 })
  assert.equal(await dialog.getByText('Project', { exact: true }).count(), 0, 'no Project field')
  assert.equal(await dialog.getByText('Branch', { exact: true }).count(), 0, 'no Branch field')
  await dialog.getByText('Machine', { exact: true }).first().waitFor({ timeout: 5000 })
  await page.screenshot({ path: '/tmp/e2e-sandbox-environments-dialog.png' })
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.locator('header[aria-label="Home navigation"]').getByRole('button', { name: 'Jump to' }).first().click()
  await page.getByRole('combobox', { name: 'Jump to' }).fill(box)
  await page.waitForTimeout(500)
  await page.getByRole('option', { name: new RegExp(`^${box}`) }).first().click()
  const place = page.locator('[data-sandbox-place]').first()
  await place.waitFor({ timeout: 20000 })
  assert.equal(await place.innerText(), [...projects].sort().join(', '), 'the head names what it holds')
  await page.screenshot({ path: '/tmp/e2e-sandbox-environments-page.png' })

  if (!process.argv.includes('--keep')) {
    step('delete the Sandbox (forced: its Workspaces go with it), then the projects and Stores')
    // a remove job: admitted at once, then its end in the job list
    const { removal } = await http('POST', '/api/sandbox-removes', { name: box, force: true })
    await until('remove ended', async () => (await http('GET', '/api/sandbox-removes')).removals.some((r) => r.id === removal.id && r.ended))
    const ended = (await http('GET', '/api/sandbox-removes')).removals.find((r) => r.id === removal.id)
    assert.equal(ended.outcome, 'succeeded', JSON.stringify(ended))
    await until('Sandbox gone', async () => !(await http('GET', '/api/machines')).sandboxes.some((b) => b.name === box))
    for (const key of projects) await http('DELETE', `/api/projects/${enc(key)}`)
    for (const s of [storeA, storeB]) await http('DELETE', `/api/stores/${enc(s)}?confirm=${enc(s)}`).catch((e) => console.log('store kept:', e.message))
  }

  console.log('\nE2E PASS')
} catch (error) {
  failed = true
  console.error('\nE2E FAIL:', error?.stack ?? error)
  await page.screenshot({ path: '/tmp/e2e-sandbox-environments-fail.png' }).catch(() => {})
} finally {
  if (logs.length) console.log('console:', logs.slice(0, 20).join('\n'))
  await browser.close()
  process.exit(failed ? 1 : 0)
}
