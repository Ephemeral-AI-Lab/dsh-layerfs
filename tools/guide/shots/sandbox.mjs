// Shots for docs/guide/sandbox.md: the Sandbox page of guide-box (docker), its tabs,
// the Workspace grid and terminal pane (Workspace guide-ws, mounted for the guide),
// the New workspace form, the Commit… dialog and the Delete dialogs.
// Read-only: forms and dialogs are opened and closed (Escape / Cancel) without their action.

async function jump(page, h, query, option) {
  await h.center()
  await page.locator('header[aria-label="Home navigation"]').getByRole('button', { name: 'Jump to' }).first().click()
  await page.getByRole('combobox', { name: 'Jump to' }).fill(query)
  await h.wait(500)
  await page.getByRole('option', { name: option }).first().click()
  await h.wait(1500)
}
async function tab(page, h, name, ms = 2500) {
  await page.getByRole('tab', { name: new RegExp(`^${name}`) }).first().click()
  await h.wait(ms)
}
const box = (page, h) => jump(page, h, 'guide-box', /^guide-box/)
const panel = (page) => page.getByRole('tabpanel').first()
const dialog = (page) => page.getByRole('dialog').first()
/** The Workspaces tab (sidebar + terminal), on the guide's Workspace, with no form left open. */
async function workspaces(page, h) {
  await box(page, h); await tab(page, h, 'Workspaces', 3000)
  // a form left open by an earlier shot (the page keeps its state): back to the terminal
  const cancel = page.getByRole('button', { name: 'Mount' }).locator('xpath=ancestor::form[1]').getByRole('button', { name: 'Cancel' })
  if (await cancel.count()) { await cancel.first().click(); await h.wait(500) }
  await page.locator('[data-ws-item="guide-box:guide-ws"]').click(); await h.wait(800)
}
/** The Workspaces tab with the guide's read-only command shown, run once when the terminal has none yet. */
async function terminals(page, h) {
  await workspaces(page, h)
  const ran = page.getByText('head -n 6 README.md').first()
  if (!(await ran.isVisible().catch(() => false))) {
    await page.locator('input[data-term-input]').fill('head -n 6 README.md')
    await page.locator('input[data-term-input]').press('Enter')
  }
  await ran.waitFor()
  await page.getByText('A small library index').first().waitFor({ timeout: 20000 }).catch(() => {})
  await h.wait(1000)
}
/** Open the Sandbox menu on the Overview. */
async function menu(page, h) {
  await box(page, h); await tab(page, h, 'Overview', 2000)
  await page.getByRole('button', { name: 'Sandbox actions' }).first().click(); await h.wait(600)
}

export default [
  { file: 'sandbox-overview',
    run: async (page, h) => {
      await box(page, h); await tab(page, h, 'Overview', 5000)
      await page.locator('[data-sandbox-workspaces="guide-box"]').waitFor()
      await page.locator('[data-sandbox-disk-total]').waitFor()
    },
    callouts: [
      (p) => p.getByRole('tablist').first().locator('xpath=ancestor::*[.//*[@data-sandbox-controls]][1]'),
      (p) => p.locator('[data-sandbox-header="guide-box"]'),
      (p) => p.locator('[data-sandbox-workspaces="guide-box"]'),
      (p) => p.locator('[data-sandbox-disk="guide-box"]'),
      (p) => p.locator('[data-sandbox-tech]'),
    ] },
  { file: 'sandbox-menu',
    run: menu,
    clip: (p) => p.getByRole('menu'), pad: 60 },
  { file: 'sandbox-delete',
    run: async (page, h) => { await menu(page, h); await page.getByRole('menuitem', { name: 'Delete…', exact: true }).click(); await h.wait(800) },
    clip: (p) => dialog(p), pad: 24 },
  { file: 'sandbox-workspaces',
    run: async (page, h) => {
      await terminals(page, h)
    },
    callouts: [
      (p) => p.locator('[data-ws-count]'),
      (p) => p.locator('[data-new-workspace]').first(),
      (p) => p.locator('[data-ws-item="guide-box:guide-ws"]'),
      (p) => p.locator('[data-ws-overlays]').locator('xpath=..'),
      (p) => p.locator('[data-ws-strip] > div').first(),
      (p) => p.locator('[data-ws-strip] > div').last(),
      (p) => p.getByRole('log').last(),
    ] },
  { file: 'sandbox-new-workspace',
    run: async (page, h) => {
      await workspaces(page, h)
      await page.locator('[data-new-workspace]').first().click(); await h.wait(1500)
      await page.getByRole('button', { name: 'Mount' }).waitFor()
    },
    clip: (p) => p.getByRole('button', { name: 'Mount' }).locator('xpath=ancestor::form[1]'), pad: 16 },
  { file: 'sandbox-terminal-pane',
    run: async (page, h) => {
      await terminals(page, h)
    },
    clip: (p) => p.locator('input[data-term-input]').locator('xpath=ancestor::section[1]'), pad: 12 },
  { file: 'sandbox-commit',
    run: async (page, h) => {
      await workspaces(page, h)
      await page.locator('[data-ws-commit]').first().click(); await h.wait(800)
      await dialog(page).getByText('Commit guide-ws').waitFor()
    },
    clip: (p) => dialog(p), pad: 24 },
  { file: 'sandbox-files',
    run: async (page, h) => {
      await box(page, h); await tab(page, h, 'Files', 3000)
      await page.getByRole('tab', { name: 'Workspaces', exact: true }).last().click(); await h.wait(2500)
      await page.getByRole('treeitem', { name: /^Workspace guide-ws/ }).getByRole('button').first().click(); await h.wait(2500)
      await page.getByRole('treeitem', { name: /^README\.md/ }).getByRole('button').first().click(); await h.wait(2500)
      await h.see('A small library index')
    },
    callouts: [
      (p) => p.getByRole('tablist', { name: 'View' }),
      (p) => p.getByRole('textbox', { name: 'Path' }),
      (p) => p.getByRole('textbox', { name: 'Filter loaded entries' }),
      (p) => p.getByRole('treeitem', { name: /^Workspace guide-ws/ }).getByRole('button').first(),
      (p) => p.getByRole('treeitem', { name: /^README\.md/ }).getByRole('button').first(),
    ] },
  { file: 'sandbox-log',
    run: async (page, h) => { await box(page, h); await tab(page, h, 'Logs', 4000); await h.see(/Following/) },
  },
]
