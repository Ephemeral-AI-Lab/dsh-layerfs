// Shots for docs/guide/tutorials/04-code-in-and-out.md: the folder GREET_SRC imported as project greet
// (new SQLite Store greet-store on docker), Sandbox greet-sb, Branch change, two Commits, Stats,
// Export, and the clean-up.
// Most shots fill a dialog and close it (the runner presses Escape) or only look. Two change things:
// t4-11-export-done and t4-12-export-row each export greet once more into GREET_EXPORT (an export
// never overwrites: each makes a new folder). The film's recorder (tools/guide/video/04-code-in-and-out.mjs
// --shots) does the tutorial for real and takes each shot when the state it needs exists:
//   before anything: 01 · greet imported: 02 · greet-sb made: 03 · tests run: 04 · first edit: 05, 06 ·
//   both Commits: 07, 08, 09, 10 · first export: 11, 12 · change unmounted: 13 · greet-sb deleted: 14 ·
//   greet deleted: 15, 16 · compacted: 17.
// This computer's home folder shows as /Users/you.
//   DSH_LAYERFS_DEV_DIR=<dir with url.txt> node tools/guide/shoot.mjs tools/guide/shots/tutorial-4.mjs --only <shots> --out docs/guide/tutorials/img
import { homedir } from 'node:os'
import { join } from 'node:path'

const SRC = process.env.GREET_SRC ?? join(homedir(), 'greet-src')
const EXPORT_TO = process.env.GREET_EXPORT ?? join(homedir(), 'Desktop/greet-export')
const STORE = 'greet-store', PROJECT = 'greet', SANDBOX = 'greet-sb', BRANCH = 'change'
const SIZE = '1440x1000'

const bar = (page) => page.locator('header[aria-label="Home navigation"]')
const dialog = (page) => page.getByRole('dialog').last()
const menu = (page) => page.getByRole('menu').last()

/** This computer's home folder as /Users/you in text and fields (the runner would show it as ~). */
async function asYou(page) {
  await page.evaluate((home) => {
    const swap = (s) => (s && s.includes(home) ? s.split(home).join('/Users/you') : s)
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let n = w.nextNode(); n; n = w.nextNode()) { const v = swap(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v }
    for (const el of document.querySelectorAll('input, textarea')) { const v = swap(el.value); if (v !== el.value) el.value = v }
  }, homedir())
}
/** Jump to `query`, the option whose accessible name matches `option`. */
async function jump(page, h, query, option) {
  await h.center()
  await bar(page).getByRole('button', { name: 'Jump to' }).first().click()
  await page.getByRole('combobox', { name: 'Jump to' }).fill(query)
  await h.wait(800)
  await page.getByRole('option', { name: option }).first().click()
  await h.wait(2000)
}
async function project(page, h, tab) {
  await jump(page, h, PROJECT, new RegExp(`^${PROJECT} ${STORE}`))
  await page.getByRole('heading', { name: PROJECT, level: 1, exact: true }).waitFor({ timeout: 20000 })
  if (tab) {
    await page.getByRole('tab', { name: new RegExp(`^${tab}`) }).first().click()
    if (tab === 'Stats') await page.getByText(/updated/).first().waitFor({ timeout: 60000 })
    await h.wait(2500)
  }
}
async function storePage(page, h, tab) {
  await jump(page, h, STORE, new RegExp(`^${STORE} SQLite`))
  await page.getByRole('heading', { name: STORE, level: 1, exact: true }).waitFor({ timeout: 20000 })
  if (tab) await page.getByRole('tab', { name: new RegExp(`^${tab}`) }).first().click()
  await h.wait(2500)
}
/** The Workspace `change` on the project's Workspaces tab. */
async function workspace(page, h, tab) {
  await project(page, h, 'Workspaces')
  await page.getByRole('tab', { name: new RegExp(`^${BRANCH} `) }).first().click()
  await h.wait(1200)
  if (tab) { await page.getByRole('tab', { name: new RegExp(`^${tab}`) }).filter({ visible: true }).first().click(); await h.wait(2000) }
}
/** Project › Workspaces › Mount a Workspace (from the empty tab or the list's +). */
async function mountDialog(page, h) {
  await project(page, h, 'Workspaces')
  await page.getByRole('button', { name: 'Mount a Workspace' }).first().click()
  await dialog(page).getByRole('region', { name: 'Sandbox' }).waitFor({ timeout: 20000 })
  await h.wait(1500)
}
/** Home › Projects › greet ⋯ › Export, the latest of `change` chosen; with `files`, its files instead of the folder. */
async function exportForm(page, h, { files = false } = {}) {
  await h.home()
  await page.getByRole('tab', { name: /^Projects/ }).first().click()
  await h.wait(2000)
  await page.getByRole('button', { name: `${PROJECT} actions` }).first().click()
  await menu(page).getByRole('menuitem', { name: 'Export' }).click()
  const d = dialog(page)
  await d.getByRole('button', { name: 'Choose version' }).click()
  await h.wait(3000)
  await d.getByRole('button', { name: `Open the ${BRANCH} branch` }).click()
  await h.wait(1500)
  if (files) {
    await d.getByRole('banner').getByRole('button', { name: 'View files' }).click()
    await d.getByRole('treeitem', { name: 'README.md' }).waitFor({ timeout: 20000 })
    await h.wait(2500)
    return
  }
  await d.getByRole('button', { name: 'Use this version' }).click()
  await h.wait(1000)
  await d.getByRole('textbox', { name: 'Folder' }).fill(EXPORT_TO)
  await h.wait(1200)
}

export default [
  // Add › Import a folder: the folder, greet, New SQLite Store greet-store, docker; closed without Import
  { file: 't4-01-import-dialog', size: '1440x1100',
    run: async (page, h) => {
      await h.center()
      await bar(page).getByRole('button', { name: 'Add', exact: true }).first().click()
      await menu(page).getByRole('menuitem', { name: 'Import a folder' }).click()
      const d = dialog(page)
      await d.getByRole('heading', { name: 'Import a folder' }).waitFor()
      await h.wait(1500)
      await d.getByRole('textbox', { name: 'Folder' }).fill(SRC)
      await d.getByRole('textbox', { name: 'Name', exact: true }).fill(PROJECT)
      await d.getByRole('radio', { name: 'New SQLite Store' }).click()
      await h.wait(600)
      await d.getByRole('textbox', { name: 'Store name' }).fill(STORE)
      await d.getByRole('radio', { name: /^docker/ }).click()
      await h.wait(1200)
      await asYou(page)
      await page.mouse.move(2, 600)
    },
    clip: dialog, pad: 24 },
  // The New Sandbox dialog for docker, named greet-sb, once its images are listed; closed without Create.
  // The tutorial opens it from Mount a Workspace › New Sandbox…; the shot opens the same dialog from
  // greet-store › Machine › New Sandbox, so it can be taken again after greet is deleted.
  { file: 't4-02-new-sandbox', size: SIZE,
    run: async (page, h) => {
      await storePage(page, h, 'Machine')
      await page.getByRole('button', { name: 'New Sandbox' }).first().click()
      const d = page.getByRole('dialog', { name: 'New Sandbox' })
      await d.getByRole('textbox', { name: 'Name' }).waitFor({ timeout: 20000 })
      await d.getByText('Loading images…').waitFor({ state: 'detached', timeout: 60000 }).catch(() => {})
      await h.wait(1500)
      await d.getByRole('textbox', { name: 'Name' }).fill(SANDBOX)
      await h.wait(800)
    },
    clip: dialog, pad: 24 },
  // Mount a Workspace in greet-sb: fork change from main; closed without Fork and mount
  { file: 't4-03-mount-fork', size: SIZE,
    run: async (page, h) => {
      await mountDialog(page, h)
      const d = dialog(page)
      await d.getByRole('radio', { name: new RegExp(`^${SANDBOX} `) }).click()
      await d.getByRole('textbox', { name: 'New Branch name' }).waitFor()
      await h.wait(1200)
      await d.getByRole('textbox', { name: 'New Branch name' }).fill(BRANCH)
      await h.wait(800)
      await page.mouse.move(2, 600)
    },
    clip: dialog, pad: 24 },
  // the Workspace's Terminal: the files, git log, and the tests passing
  { file: 't4-04-terminal-tests', size: SIZE, run: async (page, h) => { await workspace(page, h, 'Terminal'); await page.mouse.move(2, 600) } },
  // Changes after the first edit: the two files and a diff
  { file: 't4-05-changes', size: SIZE, run: async (page, h) => { await workspace(page, h, 'Changes'); await page.mouse.move(2, 600) } },
  // Commit change, with its message; closed without Commit
  { file: 't4-06-commit', size: SIZE,
    run: async (page, h) => {
      await workspace(page, h, 'Changes')
      await page.getByRole('tabpanel').first().getByRole('button', { name: 'Commit', exact: true }).click()
      await dialog(page).getByRole('textbox', { name: 'Commit message' }).fill('Add a welcome to the greeting')
      await h.wait(800)
    },
    clip: dialog, pad: 24 },
  { file: 't4-07-stats', size: '1440x1100', run: async (page, h) => { await project(page, h, 'Stats'); await page.mouse.move(2, 600) } },
  // Stats › View Store usage: the Store page's Usage tab
  { file: 't4-08-store-usage', size: SIZE,
    run: async (page, h) => {
      await project(page, h, 'Stats')
      await page.getByRole('button', { name: 'View Store usage' }).click()
      await page.getByRole('heading', { name: STORE, level: 1, exact: true }).waitFor({ timeout: 20000 })
      await h.wait(2500)
      await page.mouse.move(2, 600)
    },
    clip: (page) => page.locator('[data-store-page]').first(), pad: 16 },
  { file: 't4-09-export-files', size: SIZE, run: async (page, h) => exportForm(page, h, { files: true }), clip: dialog, pad: 16 },
  { file: 't4-10-export-dialog', size: SIZE, run: async (page, h) => { await exportForm(page, h); await asYou(page) }, clip: dialog, pad: 24 },
  // exports change once more and shows the dialog's end
  { file: 't4-11-export-done', size: SIZE,
    run: async (page, h) => {
      await exportForm(page, h)
      await dialog(page).getByRole('button', { name: 'Export', exact: true }).click()
      await dialog(page).getByText(/^Exported ·/).waitFor({ timeout: 120000 })
      await h.wait(800)
      await asYou(page)
    },
    clip: dialog, pad: 24 },
  // exports once more, sent to the background the moment Run in background shows: the row's check mark
  { file: 't4-12-export-row', size: SIZE,
    run: async (page, h) => {
      await exportForm(page, h)
      await page.evaluate(() => {
        const obs = new MutationObserver(() => {
          const b = [...document.querySelectorAll('[role=dialog] button')].find((x) => x.textContent.trim() === 'Run in background')
          if (b) { b.click(); obs.disconnect() }
        })
        obs.observe(document.body, { subtree: true, childList: true, characterData: true })
      })
      await dialog(page).getByRole('button', { name: 'Export', exact: true }).click()
      await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 120000 })
      await page.getByRole('row').filter({ hasText: PROJECT }).first().getByRole('button', { name: /^Exported to/ }).waitFor({ timeout: 120000 })
      await h.wait(1500)
      await page.mouse.move(2, 600)
    },
    clip: (page) => page.getByRole('row').filter({ has: page.getByRole('button', { name: PROJECT, exact: true }) }).first(), pad: 40 },
  // greet-store › Machine › greet-sb's ⋯ › Delete Sandbox…; closed without Delete
  { file: 't4-13-delete-sandbox', size: SIZE,
    run: async (page, h) => {
      await storePage(page, h, 'Machine')
      await page.getByRole('button', { name: `Actions for ${SANDBOX}` }).click()
      await menu(page).getByRole('menuitem', { name: 'Delete Sandbox…' }).click()
      await dialog(page).getByRole('heading', { name: `Delete Sandbox ${SANDBOX}?` }).waitFor({ timeout: 20000 })
      await h.wait(1500)
    },
    clip: dialog, pad: 24 },
  // greet ⋯ › Delete project, the name typed; closed without Delete
  { file: 't4-14-delete-project', size: SIZE,
    run: async (page, h) => {
      await project(page, h)
      await page.getByRole('button', { name: `${PROJECT} actions` }).first().click()
      await menu(page).getByRole('menuitem', { name: 'Delete project' }).click()
      await dialog(page).getByRole('textbox').first().fill(PROJECT)
      await h.wait(800)
    },
    clip: dialog, pad: 24 },
  // greet-store with no projects, its Usage tab: the bytes are still there
  { file: 't4-15-store-before', size: SIZE, run: async (page, h) => { await storePage(page, h, 'Usage'); await page.mouse.move(2, 600) },
    clip: (page) => page.locator('[data-store-page]').first(), pad: 16 },
  { file: 't4-16-compact', size: SIZE,
    run: async (page, h) => {
      await storePage(page, h)
      await page.getByRole('button', { name: `${STORE} actions` }).first().click()
      await menu(page).getByRole('menuitem', { name: /^Compact/ }).first().click()
      await dialog(page).getByRole('heading', { name: `Compact ${STORE}?` }).waitFor()
      await h.wait(800)
    },
    clip: dialog, pad: 24 },
  // after the Compact: the Usage tab again
  { file: 't4-17-compacted', size: SIZE, run: async (page, h) => { await storePage(page, h, 'Usage'); await page.mouse.move(2, 600) },
    clip: (page) => page.locator('[data-store-page]').first(), pad: 16 },
]
