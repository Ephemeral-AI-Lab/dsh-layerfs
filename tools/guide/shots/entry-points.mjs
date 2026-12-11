// Shots for docs/guide/entry-points.md: every place LayerFS shows outside Center (the sidebar row, a bound
// session's project picker and tabs, the project dialog, Set up LayerFS).
// Read only: menus and dialogs are opened and closed (the runner presses Escape); nothing is created.
// GUIDE_SESSION: the guide fixture's session "Handbook notes" (tools/guide/fixture-session.mjs), bound by
// use to guide-notes/handbook and demo-starter/bookshelf.
//   DSH_LAYERFS_DEV_DIR=<dev dir> node tools/guide/shoot.mjs tools/guide/shots/entry-points.mjs [--only <file>]
const SESSION = process.env.GUIDE_SESSION ?? 'session-b695b5a6-f2f8-4db8-af63-3aa9085133d9'
const panels = (p) => p.getByRole('navigation', { name: 'Global panels' })
const picker = (p) => p.locator('[data-project-picker]').first()
const dialog = (p) => p.getByRole('dialog').last()
const menu = (p) => p.getByRole('menu').last()
const sessionRow = (p) => p.locator(`[role=treeitem][data-row-key="session:${SESSION}"]`).first()

/** The fixture session on its Trajectory tab, the sidebar open. */
async function session(page, h) {
  await h.session(SESSION)
  const opener = page.getByRole('button', { name: 'Open sidebar', exact: true })
  if (await opener.first().isVisible().catch(() => false)) { await opener.first().click(); await h.wait(600) }
  await picker(page).waitFor({ timeout: 20000 })
  await h.tab('Trajectory')
  await h.wait(2000)
  await page.mouse.move(2, 600)
}

/** Center's Add menu, then one of its items. */
async function addMenu(page, h, item) {
  await h.home()
  await page.getByRole('button', { name: 'Add', exact: true }).first().click(); await h.wait(500)
  if (item) { await page.getByRole('menuitem', { name: item, exact: true }).click(); await h.wait(2500) }
}

/** The project dialog in New project mode, its form drawn. */
async function newProject(page, h) {
  await addMenu(page, h, 'New project')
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
    run: session,
    callouts: [
      (p) => panels(p).getByRole('button', { name: 'LayerFS', exact: true }),
      sessionRow,
      picker,
      (p) => p.getByRole('tab', { name: 'Trajectory', exact: true }).first().locator('xpath=ancestor::*[@role="tablist"][1]'),
    ],
  },
  {
    file: 'entry-picker',
    run: async (page, h) => { await session(page, h); await picker(page).click(); await menu(page).waitFor(); await h.wait(800) },
    callouts: [
      picker,
      (p) => menu(p).getByRole('menuitem').first(),
      (p) => menu(p).getByRole('menuitem', { name: 'Open project page' }),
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
      await addMenu(page, h, 'Import a folder')
      await dialog(page).getByRole('button', { name: 'Import', exact: true }).waitFor({ timeout: 20000 }); await h.wait(1000)
    },
    clip: dialog,
    callouts: [
      (p) => dialog(p).getByRole('button', { name: 'Browse' }),
      (p) => dialog(p).getByRole('button', { name: 'Start empty' }),
      (p) => dialog(p).getByRole('button', { name: 'Import', exact: true }),
    ],
  },
  {
    file: 'entry-center-rail',
    run: async (page, h) => { await h.home(); await h.wait(1500) },
    callouts: [
      (p) => panels(p).getByRole('button', { name: 'LayerFS', exact: true }),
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
      // the sidebar opens as a drawer over Center on a phone: close it first
      await h.center()
      const drawer = page.locator('[data-shortcut-modal="sidebar"][aria-modal="true"]:visible')
      if (await drawer.count()) {
        const collapse = drawer.getByRole('button', { name: /Collapse sidebar|Close sidebar/ })
        if (await collapse.count()) await collapse.first().click()
        else await page.keyboard.press('Escape')
        await h.wait(600)
      }
      await newProject(page, h)
    },
  },
]
