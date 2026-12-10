// Shots for docs/guide/tutorials/03-machines-and-stores.md: the machine t3-box (Lima), the PostgreSQL
// Store t3-pg on two machines, and the SQLite Store t3-sqlite moved between machines.
// Nothing here creates, connects, attaches, mounts or moves: every dialog is filled, shot and
// closed (the runner presses Escape). The tutorial run did those steps for real; a retake needs
// the same state, and --only picks the shots that match what exists now: 01, 05, 07 any time;
// 02, 03, 15 with t3-box running and empty; 04, 08, 09, 14 with t3-pg attached to t3-box and
// docker and t3-a/t3-b mounted; 06 before the attach; 10 after t3-box is detached; 11 before the move;
// 12, 13 after it, with t3-c mounted in t3-sb-c. T3_PG_URL and T3_NOTES_DIR set the typed values.
//   DSH_LAYERFS_DEV_DIR=<dir with url.txt> node tools/guide/shoot.mjs tools/guide/shots/tutorial-3.mjs --out docs/guide/tutorials/img
import { homedir } from 'node:os'
import { join } from 'node:path'

const bar = (page) => page.locator('header[aria-label="Home navigation"]')
const dialog = (page) => page.getByRole('dialog').last()
const menu = (page) => page.getByRole('menu').last()

/** The nav bar's Add menu, then one of its rows. */
async function add(page, h, item) {
  await h.center()
  await bar(page).getByRole('button', { name: 'Add', exact: true }).first().click()
  await menu(page).waitFor()
  await menu(page).getByRole('menuitem', { name: item }).first().click()
  await dialog(page).waitFor({ timeout: 15000 })
  await h.wait(1500)
}
/** A tab whose name starts with `name` (a count may follow it). */
async function tab(page, h, name, ms = 2500) {
  await page.getByRole('tab', { name: new RegExp(`^${name}`) }).first().click()
  await h.wait(ms)
}
/** A machine's page (Jump to also lists the projects of a Store on it: pick the machine's own row). */
async function machine(page, h, name) {
  await h.center()
  await bar(page).getByRole('button', { name: 'Jump to' }).first().click()
  await page.getByRole('combobox', { name: 'Jump to' }).fill(name)
  await h.wait(500)
  await page.getByRole('option', { name: new RegExp(`^${name} Lima`) }).first().click()
  await page.getByRole('heading', { name, level: 1, exact: true }).waitFor({ timeout: 20000 })
  await h.wait(1500)
}
/** A Store's page: Jump to lists a Store's projects above it, so pick the row whose kind shows (`SQLite ·`, `PostgreSQL ·`). */
async function store(page, h, name, kind) {
  await h.jump(name, new RegExp(`${kind} ·`))
  await page.getByRole('heading', { name, level: 1, exact: true }).waitFor({ timeout: 20000 })
  await h.wait(2000)
}

export default [
  // Add › New machine › Lima, filled in; closed without Create
  { file: 't3-01-add-machine',
    run: async (page, h) => {
      await add(page, h, 'New machine')
      await dialog(page).getByRole('button', { name: 'Create' }).nth(1).click()
      await h.wait(1200)
      const inputs = dialog(page).locator('input')
      await inputs.nth(0).fill(process.env.T3_MACHINE_NAME ?? 't3-box')
      await inputs.nth(2).fill('2G')
      await h.wait(800)
      await page.mouse.move(2, 600)
    },
    clip: dialog, pad: 24 },
  { file: 't3-02-machine-page',
    run: async (page, h) => { await machine(page, h, 't3-box'); await tab(page, h, 'Workspaces') } },
  { file: 't3-03-machine-images',
    run: async (page, h) => { await machine(page, h, 't3-box'); await tab(page, h, 'Images', 5000) } },
  { file: 't3-04-machine-stores',
    run: async (page, h) => { await machine(page, h, 't3-box'); await tab(page, h, 'Stores', 1500); await tab(page, h, 'PostgreSQL', 3000) } },
  // Add › Connect a database, filled in except the password (never typed here); closed without Connect
  { file: 't3-05-connect-database',
    run: async (page, h) => {
      await add(page, h, 'Connect a database')
      const d = dialog(page)
      await d.getByRole('textbox', { name: 'Name' }).fill('t3-pg')
      await d.getByRole('textbox', { name: 'Address' }).fill(process.env.T3_PG_URL ?? 'postgresql://192.168.2.129:55440/t3_pg?sslmode=disable')
      await d.getByRole('textbox', { name: 'User' }).fill('postgres')
      await h.wait(800)
      await page.mouse.move(2, 600)
    },
    clip: dialog, pad: 24 },
  // t3-pg's Machines tab › Attach machine, t3-box and docker ticked; closed without Attach (shot before the run attached them)
  { file: 't3-06-attach-machines',
    run: async (page, h) => {
      await store(page, h, 't3-pg', 'PostgreSQL'); await tab(page, h, 'Machines', 2000)
      await page.getByRole('button', { name: /Attach machine/ }).first().click()
      await dialog(page).getByText('Attach machines').waitFor()
      for (const m of ['docker', 't3-box']) await dialog(page).getByRole('checkbox', { name: new RegExp(m) }).first().check()
      await h.wait(1000)
      await page.mouse.move(2, 600)
    },
    clip: dialog, pad: 24 },
  // t3-pg › Add project: notes from a small folder; closed without Create (shot before the run created it)
  { file: 't3-07-add-project',
    run: async (page, h) => {
      await store(page, h, 't3-pg', 'PostgreSQL')
      await page.getByRole('button', { name: 'Add project' }).first().click()
      const d = dialog(page)
      await d.getByRole('textbox', { name: 'Project name' }).fill('notes')
      await d.getByRole('textbox', { name: 'Source folder (optional)' }).fill(process.env.T3_NOTES_DIR ?? join(homedir(), 'notes'))
      await h.wait(1200)
      await page.mouse.move(2, 600)
    },
    clip: dialog, pad: 24 },
  // notes' Workspaces tab: t3-a in t3-sb-a on t3-box, t3-b in t3-sb-b on docker
  { file: 't3-08-two-sandboxes',
    run: async (page, h) => {
      await h.jump('notes', 't3-pg'); await tab(page, h, 'Workspaces', 3000)
      await page.getByRole('tabpanel').first().getByText('t3-a', { exact: true }).first().click()
      await h.wait(2000)
      await page.mouse.move(2, 600)
    } },
  // t3-pg's Machines tab with a Sandbox on each machine: Detach (the ✕) is greyed out
  { file: 't3-09-store-machines',
    run: async (page, h) => { await store(page, h, 't3-pg', 'PostgreSQL'); await tab(page, h, 'Machines', 3000); await page.mouse.move(2, 600) },
    callouts: [
      (p) => p.getByRole('button', { name: 'Detach t3-box' }),
    ] },
  // after t3-sb-a was deleted and t3-box detached: only docker is left
  { file: 't3-10-detached',
    run: async (page, h) => { await store(page, h, 't3-pg', 'PostgreSQL'); await tab(page, h, 'Machines', 3000); await page.mouse.move(2, 600) } },
  // Move to… with t3-box picked; closed without Move
  { file: 't3-11-move-dialog',
    run: async (page, h) => {
      await store(page, h, 't3-sqlite', 'SQLite')
      await page.getByRole('button', { name: /^Move to/ }).first().click()
      await dialog(page).getByRole('radio', { name: /^t3-box/ }).click()
      await h.wait(1500)
      await page.mouse.move(2, 600)
    },
    clip: dialog, pad: 24 },
  // after the move: t3-sqlite on t3-box
  { file: 't3-12-moved-store',
    run: async (page, h) => { await store(page, h, 't3-sqlite', 'SQLite'); await tab(page, h, 'Machine', 2500); await page.mouse.move(2, 600) } },
  // todo's Workspaces tab: t3-c in t3-sb-c on t3-box, its edit committed
  { file: 't3-13-moved-workspace',
    run: async (page, h) => {
      await h.jump('todo', 't3-sqlite'); await tab(page, h, 'Workspaces', 3000)
      await page.mouse.move(2, 600)
    } },
  // t3-pg › Machines › t3-sb-b's ⋯ › Remove Sandbox…; closed without Delete
  { file: 't3-14-delete-sandbox',
    run: async (page, h) => {
      await store(page, h, 't3-pg', 'PostgreSQL'); await tab(page, h, 'Machines', 2500)
      await page.getByRole('button', { name: 'Actions for t3-sb-b' }).click()
      await menu(page).getByRole('menuitem', { name: /Remove Sandbox/ }).click()
      await dialog(page).getByText(/Delete Sandbox/).waitFor()
      await h.wait(1200)
    },
    clip: dialog, pad: 24 },
  // t3-box's Stop; closed without stopping
  { file: 't3-15-stop-machine',
    run: async (page, h) => {
      await machine(page, h, 't3-box')
      await page.getByRole('button', { name: 'Stop (t3-box)' }).click()
      await dialog(page).getByText('Stop t3-box?').waitFor()
      await h.wait(1000)
    },
    clip: dialog, pad: 24 },
]
