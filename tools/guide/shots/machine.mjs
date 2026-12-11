// Shots for docs/guide/machine.md: a machine's page (docker: its head, ⋯ menu and dialogs, the
// Images tab and its dialogs), the host machine's Overview, the Machines board on Home with a
// machine's Peek, and the Add machine dialog. The Workspaces tab is sandbox.md's (sandbox.mjs).
// Read-only: every dialog is opened and closed (Escape) without its action; nothing is removed.
// machine-page shows docker's Workspaces tab with the guide's own Workspace chosen by name, never the
// first one listed (other agents' Sandboxes live on docker too): GUIDE_SANDBOX (default gj-sb) and
// GUIDE_WORKSPACE (default gj-edit), the fixture tools/guide/shots/sandbox.mjs describes.
const WS = `${process.env.GUIDE_SANDBOX ?? 'gj-sb'}:${process.env.GUIDE_WORKSPACE ?? 'gj-edit'}`

/** Jump to: type `query`, open the option whose accessible name matches `option`. */
async function jump(page, h, query, option) {
  await h.center()
  await page.locator('header[aria-label="Home navigation"]').getByRole('button', { name: 'Jump to' }).first().click()
  await page.getByRole('combobox', { name: 'Jump to' }).fill(query)
  await h.wait(600)
  await page.getByRole('option', { name: option }).first().click()
  await h.wait(1500)
}
/** A tab whose name starts with `name` (a count may follow it). */
async function tab(page, h, name, ms = 2500) {
  await page.getByRole('tab', { name: new RegExp(`^${name}`) }).first().click()
  await h.wait(ms)
}
/** docker's page, on its Workspaces tab (the head and tab bar are the same on every tab). */
async function docker(page, h, on = 'Workspaces', ms = 3000) {
  await jump(page, h, 'docker', /^docker Docker/)
  await page.locator('[data-machine-head="docker"]').waitFor()
  await tab(page, h, on, ms)
}
const dialog = (page) => page.getByRole('dialog').last()
/** docker's ⋯ menu, open. */
async function menu(page, h) {
  await docker(page, h)
  await page.getByRole('button', { name: 'Machine actions' }).click(); await h.wait(600)
}
/** Home's Machines tab, with docker's Peek open or (`peek` false) closed. */
async function board(page, h, peek) {
  await h.home()
  await page.getByRole('tab', { name: /^Machines/ }).first().click()
  await h.wait(2500)
  const open = page.locator('[data-machine-peek="docker"]')
  if (peek && !(await open.count())) {
    await page.locator('[data-machine="docker"] [role=row]').first().click({ position: { x: 600, y: 20 } })
    await h.wait(1200)
  }
  if (!peek && await open.count()) { await open.getByRole('button', { name: 'Close' }).first().click(); await h.wait(800) }
  if (peek) await open.waitFor()
}

export default [
  { file: 'machine-page',
    run: async (page, h) => {
      await docker(page, h, 'Workspaces', 4000)
      await page.locator('[data-machine-facts]').waitFor()
      const item = page.locator(`[data-ws-item="${WS}"]`)
      await item.waitFor({ timeout: 30000 }).catch(() => { throw new Error(`no Workspace ${WS} on docker (make the fixture, see tools/guide/shots/sandbox.mjs)`) })
      await item.click(); await h.wait(2500)
    },
    callouts: [
      (p) => p.getByRole('heading', { name: 'docker', level: 1 }),
      (p) => p.locator('[data-machine-head="docker"]').getByText('Docker · Linux namespaces'),
      (p) => p.locator('[data-machine-facts]'),
      (p) => p.getByRole('button', { name: 'Stop (docker)' }),
      (p) => p.getByRole('button', { name: 'Machine actions' }),
      (p) => p.getByRole('tablist', { name: 'Sections of docker' }),
    ] },
  { file: 'machine-menu',
    run: menu,
    clip: (p) => p.getByRole('menu'), pad: 60 },
  { file: 'machine-stop',
    run: async (page, h) => {
      await docker(page, h)
      await page.getByRole('button', { name: 'Stop (docker)' }).click(); await h.wait(800)
      await dialog(page).getByText('Stop docker?').waitFor()
    },
    clip: (p) => dialog(p), pad: 24 },
  { file: 'machine-force-stop',
    run: async (page, h) => {
      await menu(page, h)
      await page.getByRole('menuitem', { name: 'Force stop' }).click(); await h.wait(800)
      await dialog(page).getByText('Force stop docker?').waitFor()
    },
    clip: (p) => dialog(p), pad: 24 },
  { file: 'machine-settings',
    run: async (page, h) => {
      await menu(page, h)
      await page.getByRole('menuitem', { name: 'Update settings' }).click(); await h.wait(1500)
      await dialog(page).getByText('Update docker settings').first().waitFor()
    },
    clip: (p) => dialog(p), pad: 24 },
  { file: 'machine-log',
    run: async (page, h) => {
      await menu(page, h)
      await page.getByRole('menuitem', { name: 'View machine log' }).click(); await h.wait(1500)
      await dialog(page).getByText('Machine log of docker').first().waitFor()
      await h.see(/Following/)
      await h.wait(1000)
    },
    clip: (p) => dialog(p), pad: 24 },
  { file: 'machine-space', size: '1440x1500',
    run: async (page, h) => {
      await docker(page, h)
      await page.locator('[data-machine-facts]').getByRole('button').click(); await h.wait(1500)
      await page.locator('[data-space-breakdown]').waitFor({ timeout: 20000 })
      await h.wait(800)
    },
    clip: (p) => dialog(p), pad: 24 },
  { file: 'machine-images',
    run: async (page, h) => {
      await docker(page, h, 'Images', 5000)
      // the row's ⋯ shows on hover
      await page.getByRole('list', { name: 'Images stored on docker' }).getByRole('listitem').nth(1).hover(); await h.wait(500)
    },
    callouts: [
      (p) => p.locator('[data-images-disk] strong').locator('xpath=..'),
      (p) => p.locator('[data-remove-unused]'),
      (p) => p.getByRole('button', { name: 'Add from Docker' }),
      (p) => p.getByRole('list', { name: 'Images stored on docker' }).getByRole('listitem').nth(1),
      (p) => p.getByRole('button', { name: /^Actions for / }).nth(1),
    ] },
  { file: 'machine-image-menu',
    run: async (page, h) => {
      await docker(page, h, 'Images', 4000)
      await page.getByRole('list', { name: 'Images stored on docker' }).getByRole('listitem').first().hover()
      await page.getByRole('button', { name: /^Actions for / }).first().click(); await h.wait(600)
    },
    clip: (p) => p.getByRole('menu'), pad: 60 },
  { file: 'machine-add-image',
    run: async (page, h) => {
      await docker(page, h, 'Images', 4000)
      await page.getByRole('button', { name: 'Add from Docker' }).click(); await h.wait(2500)
      await dialog(page).getByText('Add an image to docker').first().waitFor()
    },
    clip: (p) => dialog(p), pad: 24 },
  { file: 'machine-free-space',
    run: async (page, h) => {
      await docker(page, h, 'Images', 4000)
      await page.locator('[data-remove-unused]').click(); await h.wait(1500)
      await dialog(page).getByText('Free space on docker').first().waitFor()
    },
    clip: (p) => dialog(p), pad: 24 },
  { file: 'machine-host',
    run: async (page, h) => {
      await jump(page, h, 'macos-host', /macos-host/)
      await tab(page, h, 'Overview', 4000)
      await page.getByRole('heading', { name: 'Running here' }).waitFor()
    },
    callouts: [
      (p) => p.getByRole('tablist', { name: 'Sections of macos-host' }),
      (p) => p.getByRole('heading', { name: 'This Mac', level: 1 }).locator('xpath=ancestor::*[.//*[@data-host-name]][1]'),
      (p) => p.getByRole('heading', { name: 'Usage' }).locator('xpath=ancestor::*[.//*[@role="meter"]][1]'),
      (p) => p.getByRole('heading', { name: 'Running here' }).locator('xpath=ancestor::*[.//*[@aria-label="Machines it runs"]][1]'),
    ] },
  { file: 'machine-board',
    run: async (page, h) => {
      await board(page, h, false)
      // the row's power button and ⋯ show on hover
      await page.locator('[data-machine="docker"] [role=row]').first().hover({ position: { x: 600, y: 20 } }); await h.wait(500)
    },
    callouts: [
      (p) => p.getByRole('button', { name: 'New machine' }),
      (p) => p.getByRole('button', { name: 'Diagnose this host' }),
      (p) => p.locator('[data-machine="docker"]').getByRole('button', { name: 'docker', exact: true }),
      (p) => p.locator('[data-machine="docker"] [role="row"] [role="cell"]').nth(1),
      (p) => p.locator('[data-machine="docker"] [role="row"] [role="cell"]').nth(2),
      (p) => p.locator('[data-machine="docker"] [role="row"] [role="cell"]').nth(3),
      (p) => p.locator('[data-machine="docker"] [role="row"] [role="cell"]').nth(4),
      (p) => p.getByRole('button', { name: 'Stop (docker)' }),
      (p) => p.getByRole('button', { name: 'More for docker' }),
    ] },
  { file: 'machine-peek', size: '1440x1200',
    run: (page, h) => board(page, h, true),
    clip: (p) => p.locator('[data-machine-peek="docker"]'), pad: 0 },
  { file: 'machine-add',
    run: async (page, h) => {
      await h.home()
      await page.getByRole('tab', { name: /^Machines/ }).first().click(); await h.wait(2000)
      await page.getByRole('button', { name: 'New machine' }).first().click(); await h.wait(1500)
      await dialog(page).getByText('Add a machine').first().waitFor()
      // the unavailable group shows only when some kind cannot run here
      const unavailable = dialog(page).getByRole('button', { name: /Not available on this computer/ })
      if (await unavailable.count()) { await unavailable.click(); await h.wait(1200) }
    },
    clip: (p) => dialog(p), pad: 24 },
]
