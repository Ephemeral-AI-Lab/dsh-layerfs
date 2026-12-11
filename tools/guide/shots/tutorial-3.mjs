// Shots for docs/guide/tutorials/03-machines-and-stores.md: the Lima machine tutorial-box, the PostgreSQL
// Store notes-pg on two machines, and the SQLite Store tasks-sqlite moved from docker to tutorial-box.
// Nothing here creates, connects, attaches, mounts, moves or deletes: each dialog is filled, shot and
// closed (the runner presses Escape). The film's recorder (tools/guide/video/03-machines-and-stores.mjs
// --shots) does the tutorial for real and takes each shot when the state it needs exists:
//   before anything: 01, 04 · machine made: 02, 03 · Store connected, nothing attached: 05, 06 ·
//   both Workspaces mounted: 07, 08, 09 · journal-a deleted: 10 · tutorial-box detached: 11 ·
//   tasks-sqlite with its project, not moved: 12 · after the move and the Commit: 13, 14, 15 ·
//   on-docker unmounted: 16 · Sandboxes deleted, machine running: 17.
// PG_URL and NOTES_DIR set the typed values. This computer's home folder shows as /Users/you.
//   DSH_LAYERFS_DEV_DIR=<dir with url.txt> node tools/guide/shoot.mjs tools/guide/shots/tutorial-3.mjs --only <shots> --out docs/guide/tutorials/img
import { homedir } from 'node:os'
import { join } from 'node:path'

const N = { box: 'tutorial-box', pg: 'notes-pg', sqlite: 'tasks-sqlite', notes: 'journal', todo: 'tasks',
  sbA: 'journal-a', sbB: 'journal-b', sbC: 'tasks-a', a: 'on-box', b: 'on-docker', c: 'after-move' }
const PG_URL = process.env.PG_URL ?? 'postgresql://192.168.2.129:55440/notes_pg?sslmode=disable'
const NOTES_DIR = process.env.NOTES_DIR ?? join(homedir(), 'notes')

const bar = (page) => page.locator('header[aria-label="Home navigation"]')
const dialog = (page) => page.getByRole('dialog').last()
const menu = (page) => page.getByRole('menu').last()
const panel = (page) => page.getByRole('tabpanel').last()

/** This computer's home folder as /Users/you in text and fields (the runner would show it as ~). */
async function asYou(page) {
  await page.evaluate((home) => {
    const swap = (s) => (s && s.includes(home) ? s.split(home).join('/Users/you') : s)
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let n = w.nextNode(); n; n = w.nextNode()) { const v = swap(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v }
    for (const el of document.querySelectorAll('input, textarea')) { const v = swap(el.value); if (v !== el.value) el.value = v }
  }, homedir())
}
/** The nav bar's Add menu, then one of its rows. */
async function add(page, h, item) {
  await h.center()
  await bar(page).getByRole('button', { name: 'Add', exact: true }).first().click()
  await menu(page).getByRole('menuitem', { name: item }).first().click()
  await dialog(page).waitFor({ timeout: 15000 })
  await h.wait(1500)
}
/** A tab whose name starts with `name` (a count may follow it). */
async function tab(page, h, name, ms = 2500) {
  await page.getByRole('tab', { name: new RegExp(`^${name}`) }).first().click()
  await h.wait(ms)
}
/** Jump to `query`, the option whose accessible name matches `option`; waits for the page's heading when given. */
async function jump(page, h, query, option, heading) {
  await h.center()
  await bar(page).getByRole('button', { name: 'Jump to' }).first().click()
  await page.getByRole('combobox', { name: 'Jump to' }).fill(query)
  await h.wait(700)
  await page.getByRole('option', { name: option }).first().click()
  if (heading) await page.getByRole('heading', { name: heading, level: 1, exact: true }).waitFor({ timeout: 20000 })
  await h.wait(2000)
}
const machine = (page, h) => jump(page, h, N.box, new RegExp(`^${N.box} `), N.box)
const store = (page, h, name, kind) => jump(page, h, name, new RegExp(`^${name} ${kind}`), name)
const project = (page, h, name) => jump(page, h, name, new RegExp(`^${name} `))

export default [
  // Add › New machine › Lima, filled in; closed without Create
  { file: 't3-01-add-machine',
    run: async (page, h) => {
      await add(page, h, 'New machine')
      await dialog(page).getByRole('button', { name: 'Create Lima machine' }).click()
      await h.wait(1200)
      const form = dialog(page).getByRole('form')
      await form.getByRole('textbox', { name: 'Name' }).fill(N.box)
      await form.getByRole('textbox', { name: 'Memory' }).fill('2G')
      await h.wait(800)
      await page.mouse.move(2, 600)
    },
    clip: dialog, pad: 24 },
  // tutorial-box's page right after it was made: Running, no Sandboxes
  { file: 't3-02-machine-page',
    run: async (page, h) => { await machine(page, h); await tab(page, h, 'Workspaces'); await page.mouse.move(2, 600) } },
  { file: 't3-03-machine-images',
    run: async (page, h) => { await machine(page, h); await tab(page, h, 'Images', 4000); await page.mouse.move(2, 600) } },
  // Add › Connect a database, filled in except the password (never typed here); closed without Connect
  { file: 't3-04-connect-database',
    run: async (page, h) => {
      await add(page, h, 'Connect a database')
      const d = dialog(page)
      await d.getByRole('textbox', { name: 'Name' }).fill(N.pg)
      await d.getByRole('textbox', { name: 'Address' }).fill(PG_URL)
      await d.getByRole('textbox', { name: 'User' }).fill('postgres')
      await h.wait(800)
      await page.mouse.move(2, 600)
    },
    clip: dialog, pad: 24 },
  // notes-pg › Machines › Attach machine, docker and tutorial-box ticked; closed without Attach
  { file: 't3-05-attach-machines',
    run: async (page, h) => {
      await store(page, h, N.pg, 'PostgreSQL'); await tab(page, h, 'Machines', 2000)
      await page.getByRole('button', { name: 'Attach machine' }).first().click()
      const d = dialog(page)
      await d.getByRole('heading', { name: `Attach machine · ${N.pg}` }).waitFor()
      for (const m of ['docker', N.box]) await d.getByRole('checkbox', { name: m, exact: true }).check()
      await h.wait(1000)
      await page.mouse.move(2, 600)
    },
    clip: dialog, pad: 24 },
  // notes-pg › Add project: journal from the sample folder; closed without Create
  { file: 't3-06-add-project',
    run: async (page, h) => {
      await store(page, h, N.pg, 'PostgreSQL')
      await page.getByRole('button', { name: 'Add project' }).first().click()
      const d = dialog(page)
      await d.getByRole('textbox', { name: 'Project name' }).fill(N.notes)
      await d.getByRole('textbox', { name: 'Source folder (optional)' }).fill(NOTES_DIR)
      await h.wait(1200)
      await asYou(page)
      await page.mouse.move(2, 600)
    },
    clip: dialog, pad: 24 },
  // journal's Workspaces tab: on-box in journal-a on tutorial-box, on-docker in journal-b on docker
  { file: 't3-07-two-sandboxes',
    run: async (page, h) => {
      await project(page, h, N.notes); await tab(page, h, 'Workspaces', 3000)
      await page.getByRole('tab', { name: new RegExp(`^${N.a} `) }).first().click()
      await h.wait(2000)
      await page.mouse.move(2, 600)
    } },
  // tutorial-box › Stores › PostgreSQL: notes-pg
  { file: 't3-08-machine-stores',
    run: async (page, h) => { await machine(page, h); await tab(page, h, 'Stores', 1500); await tab(page, h, 'PostgreSQL', 3000); await page.mouse.move(2, 600) } },
  // notes-pg › Machines with a Sandbox on each machine: each row says why it can't be detached
  { file: 't3-09-store-machines',
    run: async (page, h) => { await store(page, h, N.pg, 'PostgreSQL'); await tab(page, h, 'Machines', 3000); await page.mouse.move(2, 600) },
    callouts: [
      (p) => p.getByText(new RegExp(`is on ${N.box}: delete it`)),
    ] },
  // after journal-a was deleted: Detach tutorial-box asks first; closed without Detach
  { file: 't3-10-detach-confirm',
    run: async (page, h) => {
      await store(page, h, N.pg, 'PostgreSQL'); await tab(page, h, 'Machines', 2500)
      await page.getByRole('button', { name: `Detach ${N.box}` }).click()
      await dialog(page).getByRole('heading', { name: `Detach ${N.box} from ${N.pg}?` }).waitFor()
      await h.wait(1000)
    },
    clip: dialog, pad: 24 },
  // after the detach: only docker is left
  { file: 't3-11-detached',
    run: async (page, h) => { await store(page, h, N.pg, 'PostgreSQL'); await tab(page, h, 'Machines', 3000); await page.mouse.move(2, 600) } },
  // tasks-sqlite › ⋯ › Move to…, tutorial-box chosen; closed without Move
  { file: 't3-12-move-dialog',
    run: async (page, h) => {
      await store(page, h, N.sqlite, 'SQLite')
      await page.getByRole('button', { name: `${N.sqlite} actions` }).click()
      await menu(page).getByRole('menuitem', { name: 'Move to…' }).click()
      await dialog(page).getByRole('radio', { name: new RegExp(`^${N.box} `) }).click()
      await h.wait(1500)
      await page.mouse.move(2, 600)
    },
    clip: dialog, pad: 24 },
  // tasks's Workspaces tab: after-move in tasks-a on tutorial-box, the edit committed
  { file: 't3-13-moved-workspace',
    run: async (page, h) => { await project(page, h, N.todo); await tab(page, h, 'Workspaces', 3000); await page.mouse.move(2, 600) } },
  // after the move: tasks-sqlite on tutorial-box, its Machine tab
  { file: 't3-14-moved-store',
    run: async (page, h) => { await store(page, h, N.sqlite, 'SQLite'); await tab(page, h, 'Machine', 2500); await page.mouse.move(2, 600) } },
  // journal › Workspaces › on-docker's ⋯: Unmount…; closed unpicked
  { file: 't3-15-unmount-menu',
    run: async (page, h) => {
      await project(page, h, N.notes); await tab(page, h, 'Workspaces', 3000)
      await page.getByRole('tab', { name: new RegExp(`^${N.b} `) }).first().click()
      await h.wait(1500)
      await page.getByRole('button', { name: `More for ${N.b}` }).click()
      await menu(page).getByRole('menuitem', { name: 'Unmount…' }).waitFor()
      await h.wait(800)
    },
    clip: (page) => page.getByRole('tabpanel').first(), pad: 8 },
  // notes-pg › Machines › journal-b's ⋯ › Delete Sandbox…; closed without Delete
  { file: 't3-16-delete-sandbox',
    run: async (page, h) => {
      await store(page, h, N.pg, 'PostgreSQL'); await tab(page, h, 'Machines', 2500)
      await page.getByRole('button', { name: `Actions for ${N.sbB}` }).click()
      await menu(page).getByRole('menuitem', { name: 'Delete Sandbox…' }).click()
      await dialog(page).getByRole('heading', { name: `Delete Sandbox ${N.sbB}?` }).waitFor()
      await h.wait(1500)
    },
    clip: dialog, pad: 24 },
  // tutorial-box's Stop; closed without stopping
  { file: 't3-17-stop-machine',
    run: async (page, h) => {
      await machine(page, h)
      await page.getByRole('button', { name: `Stop (${N.box})` }).click()
      await dialog(page).getByRole('heading', { name: `Stop ${N.box}?` }).waitFor()
      await h.wait(1000)
    },
    clip: dialog, pad: 24 },
]
