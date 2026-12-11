// Shots for docs/guide/entry-points.md: every place LayerFS shows outside Center (sidebar row, Workspaces
// switch, the LayerFS view of the sidebar, New Session project control, project dialog, Set up LayerFS).
// Read only on the shared home: menus and dialogs are opened and closed (the runner presses Escape), and
// no project is chosen for a draft. The project used is t5-site (Store tutorial on docker), which has
// sessions on this DSH.
//   DSH_LAYERFS_DEV_DIR=<dev dir> node tools/guide/shoot.mjs tools/guide/shots/entry-points.mjs [--only <file>]
const PROJECT = 't5-site'
const panels = (p) => p.getByRole('navigation', { name: 'Global panels' })
const sw = (p) => p.locator('[data-layerfs-view-switch]').first()
const lfsView = (p) => p.locator('[data-layerfs-workspaces-view]').first()
const chip = (p) => p.getByRole('button', { name: /^LayerFS project:/ })
const dialog = (p) => p.getByRole('dialog').last()
const menu = (p) => p.getByRole('menu').last()
const toggle = (p) => lfsView(p).getByRole('button', { name: `Toggle conversations in ${PROJECT}` })

/** The sidebar's Workspaces list in LayerFS view (true) or DSH view (false). */
async function view(page, h, layerfs) {
  await h.dismiss()
  if (!(await sw(page).isVisible().catch(() => false))) {
    const projects = page.getByRole('button', { name: 'LayerFS Projects', exact: true })
    if (await projects.isVisible().catch(() => false)) await projects.click()
    await sw(page).waitFor({ timeout: 15000 })
  }
  const isLfs = (await sw(page).getAttribute('aria-label')) === 'Show DSH workspaces'
  if (isLfs !== layerfs) { await sw(page).click(); await h.wait(2500) }
}

/** The New Session page (DSH's blank draft) with the project control on its row. */
async function draft(page, h) {
  await view(page, h, false)
  if (!(await chip(page).isVisible().catch(() => false))) { await page.getByRole('button', { name: 'New Session' }).first().click(); await h.wait(2000) }
  await chip(page).waitFor({ timeout: 15000 })
}

/** LayerFS view with t5-site's conversations open and its row hovered (its actions show on hover). */
async function projectRow(page, h) {
  await view(page, h, true)
  await toggle(page).waitFor({ timeout: 20000 })
  if ((await toggle(page).getAttribute('aria-expanded')) !== 'true') await toggle(page).click()
  await h.wait(2500)
  await toggle(page).hover(); await h.wait(600)
}

/** The LayerFS view's + menu, then one of its items. */
async function newMenu(page, h, item) {
  await view(page, h, true)
  await page.getByRole('button', { name: 'New session or project' }).click(); await h.wait(500)
  if (item) { await page.getByRole('menuitem', { name: item }).click(); await h.wait(2500) }
}

/** The project dialog in New project mode, its form drawn. */
async function newProject(page, h) {
  await newMenu(page, h, 'New project')
  await dialog(page).getByRole('tablist', { name: 'Kind of Store' }).waitFor({ timeout: 20000 })
  await h.wait(1000)
}

/** Replace the home folder (/Users/<name>) with ~ in the page's text, so no account name shows. */
async function maskHome(page) {
  await page.evaluate(() => {
    const home = /(?:\/Users|\/home)\/[^/\s]+/g
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let n = walk.nextNode(); n; n = walk.nextNode()) if (home.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace(home, '~')
    for (const attr of ['title', 'placeholder']) {
      for (const el of document.querySelectorAll(`[${attr}]`)) { const v = el.getAttribute(attr); if (/(?:\/Users|\/home)\//.test(v)) el.setAttribute(attr, v.replace(home, '~')) }
    }
    for (const el of document.querySelectorAll('input')) if (/(?:\/Users|\/home)\//.test(el.value)) el.value = el.value.replace(home, '~')
  })
}

/** Home's Settings (in the hero's Logs, Settings and Refresh group) opens Set up LayerFS. */
async function setup(page, h) {
  await h.home()
  await page.getByRole('group', { name: 'Logs, Settings and Refresh' }).getByRole('button', { name: 'Settings' }).click()
  await dialog(page).getByText('Machine types').first().waitFor({ timeout: 20000 })
  await h.wait(2500)
}

export default [
  {
    file: 'entry-sidebar',
    run: draft,
    callouts: [
      (p) => panels(p).getByRole('button', { name: 'LayerFS', exact: true }),
      (p) => sw(p),
      (p) => chip(p),
    ],
  },
  {
    file: 'entry-hero-menu',
    run: async (page, h) => { await draft(page, h); await chip(page).click(); await menu(page).waitFor(); await h.wait(1500) },
    callouts: [(p) => menu(p)],
  },
  {
    file: 'entry-layerfs-view',
    run: projectRow,
    callouts: [
      (p) => sw(p),
      (p) => lfsView(p).getByRole('button', { name: 'Search sessions' }),
      (p) => lfsView(p).getByRole('button', { name: 'Projects in sidebar' }),
      (p) => p.locator('[data-layerfs-new-menu]'),
      (p) => toggle(p),
      (p) => lfsView(p).locator('[data-open-session]').first(),
    ],
  },
  {
    file: 'entry-project-more',
    run: async (page, h) => {
      await projectRow(page, h)
      await lfsView(page).getByRole('button', { name: `More for ${PROJECT}` }).click()
      await menu(page).waitFor(); await h.wait(800)
    },
    clip: (p) => lfsView(p), pad: 8,
  },
  {
    // a session row's menu: its ⋯ on hover, or a right-click on the row
    file: 'entry-session-menu',
    run: async (page, h) => {
      await projectRow(page, h)
      await lfsView(page).locator('[data-open-session]').first().click({ button: 'right' })
      await menu(page).waitFor(); await h.wait(800)
    },
    clip: (p) => lfsView(p), pad: 8,
  },
  {
    file: 'entry-new-menu',
    run: async (page, h) => { await newMenu(page, h); await menu(page).waitFor(); await h.wait(500) },
    callouts: [(p) => menu(p)],
  },
  {
    file: 'entry-sidebar-manage',
    run: async (page, h) => {
      await view(page, h, true)
      await lfsView(page).getByRole('button', { name: 'Projects in sidebar' }).click()
      await dialog(page).waitFor(); await h.wait(2500)
    },
    clip: dialog,
  },
  {
    // an existing conversation of the project, opened from its row (no new session is made)
    file: 'entry-project-session',
    run: async (page, h) => {
      await projectRow(page, h)
      await lfsView(page).locator('[data-open-session]').last().click()
      await page.getByRole('tab', { name: /^Files/ }).first().waitFor({ timeout: 20000 })
      await h.wait(2500)
    },
    callouts: [
      (p) => lfsView(p).locator('[data-open-session][data-selected]').first(),
      (p) => p.getByRole('tab', { name: /^Files/ }).first().locator('xpath=ancestor::*[@role="tablist"][1]'),
    ],
  },
  {
    file: 'entry-project-pick',
    run: async (page, h) => {
      await newMenu(page, h, /Other project/)
      await dialog(page).getByText(PROJECT, { exact: true }).first().waitFor({ timeout: 15000 })
      await dialog(page).getByText(PROJECT, { exact: true }).first().hover(); await h.wait(500) // the gear shows on hover
    },
    callouts: [
      (p) => dialog(p).getByPlaceholder('Search projects or Stores'),
      (p) => dialog(p).getByRole('button', { name: `Set up ${PROJECT}` }).first(),
      (p) => dialog(p).getByRole('button', { name: 'Import a folder' }),
      (p) => dialog(p).getByRole('button', { name: 'New project' }),
    ],
  },
  {
    file: 'entry-project-configure',
    run: async (page, h) => {
      await projectRow(page, h)
      await lfsView(page).getByRole('button', { name: `Set up ${PROJECT}` }).click()
      await dialog(page).getByRole('button', { name: 'Done' }).waitFor({ timeout: 20000 })
      await h.wait(2500)
    },
    clip: dialog,
    callouts: [
      (p) => dialog(p).getByRole('button', { name: 'Open', exact: true }),
      (p) => dialog(p).locator('[data-machine]').first(),
      (p) => dialog(p).getByRole('button', { name: 'More' }),
      (p) => dialog(p).getByRole('button', { name: 'Done' }),
    ],
  },
  {
    file: 'entry-project-new',
    run: newProject,
    clip: dialog,
    callouts: [
      (p) => dialog(p).getByPlaceholder('Project name'),
      (p) => dialog(p).getByRole('button', { name: 'From folder' }),
      (p) => dialog(p).getByRole('tablist', { name: 'Kind of Store' }),
      (p) => dialog(p).getByRole('button', { name: 'Create', exact: true }),
      (p) => dialog(p).getByRole('button', { name: 'Create and open' }),
    ],
  },
  {
    file: 'entry-project-store',
    run: newProject,
    clip: (p) => dialog(p).locator('section').first(), pad: 12,
  },
  {
    file: 'entry-project-machine',
    run: async (page, h) => {
      await newProject(page, h)
      await dialog(page).locator('section').nth(1).scrollIntoViewIfNeeded(); await h.wait(800)
    },
    clip: (p) => dialog(p).locator('section').nth(1), pad: 12,
  },
  {
    file: 'entry-project-pg',
    run: async (page, h) => {
      await newProject(page, h)
      await dialog(page).getByRole('tablist', { name: 'Kind of Store' }).getByRole('tab', { name: /^PostgreSQL/ }).click(); await h.wait(800)
      await dialog(page).getByRole('radio', { name: /Connect PostgreSQL/ }).first().click(); await h.wait(1000)
      await dialog(page).getByText('Database URL', { exact: true }).scrollIntoViewIfNeeded(); await h.wait(1000)
    },
    clip: dialog,
  },
  {
    file: 'entry-project-import',
    run: async (page, h) => {
      await newMenu(page, h, 'Import a folder')
      await dialog(page).getByRole('button', { name: 'Import and open' }).waitFor({ timeout: 20000 }); await h.wait(1000)
    },
    clip: dialog,
    callouts: [
      (p) => dialog(p).getByRole('button', { name: 'Browse' }),
      (p) => dialog(p).getByRole('button', { name: 'Start empty' }),
      (p) => dialog(p).getByRole('button', { name: 'Import', exact: true }),
      (p) => dialog(p).getByRole('button', { name: 'Import and open' }),
    ],
  },
  {
    file: 'entry-center-rail',
    run: async (page, h) => { await h.home(); await h.wait(1500) },
    callouts: [
      (p) => panels(p).getByRole('button', { name: 'LayerFS', exact: true }),
      (p) => p.getByRole('button', { name: 'LayerFS Projects' }),
    ],
  },
  {
    file: 'entry-setup',
    run: async (page, h) => { await setup(page, h); await maskHome(page) },
    clip: dialog,
    callouts: [
      (p) => dialog(p).getByRole('button', { name: 'Change folder' }),
      (p) => dialog(p).getByRole('button', { name: 'Change version' }),
      (p) => dialog(p).getByRole('button', { name: 'Check again' }),
      (p) => dialog(p).getByRole('button', { name: 'Done' }),
    ],
  },
  {
    file: 'entry-setup-runtime',
    run: async (page, h) => {
      await setup(page, h)
      await dialog(page).getByRole('button', { name: 'Change version' }).click(); await h.wait(2500)
      await maskHome(page)
    },
    clip: dialog,
  },
  {
    // 390x844: the shell gives the dialog its full height; the form scrolls, the head and footer stay
    file: 'entry-project-phone', size: '390x844',
    run: async (page, h) => {
      await h.center()
      const open = page.getByRole('button', { name: 'Open sidebar' })
      if (!(await sw(page).isVisible().catch(() => false)) && await open.isVisible().catch(() => false)) { await open.click(); await h.wait(600) }
      if (!(await sw(page).isVisible().catch(() => false))) await page.getByRole('button', { name: 'LayerFS Projects', exact: true }).click()
      if ((await sw(page).getAttribute('aria-label')) !== 'Show DSH workspaces') { await sw(page).click(); await h.wait(2000) }
      await page.getByRole('button', { name: 'New session or project' }).click()
      await page.getByRole('menuitem', { name: 'New project' }).click()
      await dialog(page).getByRole('tablist', { name: 'Kind of Store' }).waitFor({ timeout: 15000 })
      await h.wait(1500)
    },
  },
]
