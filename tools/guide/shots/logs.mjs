// Shots for docs/guide/logs.md: Center's Logs page. Read only: Reset… is opened and closed, never confirmed.
// GUIDE_LOGS_SESSION / GUIDE_LOGS_PROJECT: a finished DSH project session whose calls the detail shots open
// (default: the tutorial conversation on tutorial/tiny-site, "Build static site generator with subagents").
const SESSION = process.env.GUIDE_LOGS_SESSION ?? 'session-10686abd-2403-466b-9fde-c0ee9059eb31'
const PROJECT = process.env.GUIDE_LOGS_PROJECT ?? 'tiny-site'
/** The turn-4 commit of the session's w-main Workspace (a write with a saved version and kept output). */
const COMMIT_ROW = (p) => p.locator('tbody tr').filter({ hasText: 'workspace commit' }).filter({ hasText: 'ssg-tiny:w-main' }).first()
const dialog = (p) => p.getByRole('dialog')

/** Center's Logs page: Home's Logs button (on a phone, the nav bar's More menu). */
async function logs(page, h) {
  await h.home()
  // a phone's sidebar drawer stays open over Center after opening it: put it away
  if (page.viewportSize().width <= 480) {
    const collapse = page.getByRole('button', { name: 'Collapse sidebar' })
    if (await collapse.first().isVisible().catch(() => false)) { await collapse.first().click(); await h.wait(500) }
  }
  const hero = page.getByRole('group', { name: 'Logs, Settings and Refresh' }).getByRole('button', { name: 'Logs', exact: true })
  if (await hero.isVisible().catch(() => false)) await hero.click()
  else {
    await page.locator('header[aria-label="Home navigation"]').getByRole('button', { name: 'More', exact: true }).click()
    await page.getByRole('menuitem', { name: /^Logs/ }).click()
  }
  // the newest page can hold only DSH's background reads: the page then says so in place of the
  // table, with Load older calls. Load older pages until the table has rows to show.
  const table = page.getByRole('table', { name: 'Calls' })
  const empty = page.getByText(/^(The latest calls are all background reads|None among the latest calls)$/)
  await table.or(empty).first().waitFor({ timeout: 20000 })
  for (let i = 0; i < 8 && !(await table.isVisible().catch(() => false)); i++) {
    await page.getByRole('button', { name: 'Load older calls' }).first().click()
    await table.or(empty).first().waitFor({ timeout: 20000 })
    await h.wait(2000)
  }
  await table.waitFor({ timeout: 20000 })
  await h.wait(1500)
}

/**
 * The Logs page for one session, the way the sidebar opens it: the LayerFS projects view,
 * the session row's ⋯ menu, Show LayerFS calls. Then Writes only: what the session changed.
 */
async function sessionWrites(page, h) {
  // the sidebar folds to its icon rail while Center is open: start from the session's conversation
  await h.session(SESSION)
  await h.dismiss()
  // the sidebar stays folded after Center folded it (a phone keeps it off-canvas): open it
  const opener = page.getByRole('button', { name: 'Open sidebar', exact: true })
  if (await opener.first().isVisible().catch(() => false)) { await opener.first().click(); await h.wait(600) }
  const toggle = page.getByRole('button', { name: 'Show LayerFS projects' })
  if (await toggle.count()) { await toggle.first().click(); await h.wait(1200) }
  const folder = page.getByRole('button', { name: `Toggle conversations in ${PROJECT}` })
  if ((await folder.getAttribute('aria-expanded')) !== 'true') await folder.click()
  await h.wait(1000)
  await page.locator(`[data-open-session="${SESSION}"]`).hover()
  await h.wait(300)
  await page.locator(`[data-session-menu-button="${SESSION}"]`).click()
  await page.getByRole('menuitem', { name: 'Show LayerFS calls' }).click()
  await page.getByRole('button', { name: 'Show all calls' }).waitFor({ timeout: 20000 })
  await h.wait(1500)
  const writes = page.getByRole('checkbox', { name: 'Writes only' })
  if (!(await writes.isChecked())) await writes.click()
  await COMMIT_ROW(page).waitFor({ timeout: 45000 })
  await h.wait(1000)
}

/** The detail of the session's w-main commit. */
async function detail(page, h) {
  await sessionWrites(page, h)
  await COMMIT_ROW(page).locator('td').nth(2).click()
  await dialog(page).getByRole('region', { name: 'Output' }).getByText('Exit code').waitFor({ timeout: 15000 })
  await h.wait(1000)
}

export default [
  {
    // the page as it opens: every caller, reads included, DSH's background reads hidden
    file: 'logs-overview',
    run: async (page, h) => {
      await logs(page, h)
      // DSH's own background reads can fill the newest page: load older pages until the table has rows to show
      for (let i = 0; i < 6 && (await page.locator('tbody tr').count()) < 14; i++) {
        const older = page.getByRole('button', { name: 'Load older calls' })
        if (!(await older.count())) break
        await older.click()
        await h.wait(2500)
      }
      await page.getByRole('button', { name: 'Reset', exact: true }).scrollIntoViewIfNeeded()
      await page.mouse.move(2, 600)
      await h.wait(400)
    },
    callouts: [
      (p) => p.getByRole('button', { name: 'Refresh', exact: true }).last(),
      (p) => p.getByRole('button', { name: 'Reset', exact: true }),
      (p) => p.getByRole('textbox', { name: 'Project (store/project)' }),
      (p) => p.getByRole('group', { name: 'Filters' }).getByRole('button', { name: 'Client' }),
      (p) => p.getByRole('tablist', { name: 'Outcome' }),
      (p) => p.getByRole('checkbox', { name: 'Writes only' }).locator('xpath=..'),
      (p) => p.getByRole('group', { name: 'Filters' }).getByRole('button', { name: /^\d+ (hidden|background)$/ }),
      (p) => p.getByRole('group', { name: 'Operation' }),
      (p) => p.getByRole('navigation', { name: 'Callers' }),
      (p) => p.locator('tbody tr').first().locator('td').nth(2),
      (p) => p.locator('tbody tr').first().locator('td').nth(6),
    ],
  },
  {
    // one DSH session (the sidebar's Show LayerFS calls), writes only: what the session changed
    file: 'logs-session',
    run: async (page, h) => {
      await sessionWrites(page, h)
      await page.mouse.move(2, 600)
      await h.wait(400)
    },
    callouts: [
      (p) => p.getByRole('button', { name: 'Show all calls' }).locator('xpath=..'),
      (p) => p.getByRole('checkbox', { name: 'Writes only' }).locator('xpath=..'),
      (p) => p.locator('tbody tr').filter({ hasText: /published|committed|merged|unchanged/ }).first().locator('td').nth(5),
      (p) => p.locator('tbody tr').filter({ hasText: /Dirty|NotFound/ }).first().locator('td').nth(3),
    ],
  },
  {
    file: 'logs-detail',
    run: detail,
    callouts: [
      (p) => dialog(p).getByRole('button', { name: 'Previous call' }),
      (p) => dialog(p).getByRole('button', { name: 'Copy command' }),
      (p) => dialog(p).getByRole('region', { name: 'Details' }),
      (p) => dialog(p).getByRole('button', { name: 'Open session' }),
      (p) => dialog(p).getByRole('button', { name: /^Calls (with this tag|of this checkpoint)$/ }),
      (p) => dialog(p).getByRole('button', { name: 'Calls of this session' }),
      (p) => dialog(p).getByRole('region', { name: 'Output' }),
    ],
  },
  {
    file: 'logs-output',
    run: async (page, h) => {
      await detail(page, h)
      await dialog(page).getByRole('region', { name: 'Output' }).scrollIntoViewIfNeeded()
      await h.wait(600)
    },
    clip: (p) => dialog(p).getByRole('region', { name: 'Output' }),
  },
  {
    // the confirm only: Escape closes it after the shot; Reset is never pressed
    file: 'logs-reset',
    run: async (page, h) => {
      await logs(page, h)
      await page.getByRole('button', { name: 'Reset', exact: true }).click()
      await page.getByRole('dialog', { name: 'Reset the call log?' }).waitFor({ timeout: 10000 })
      await h.wait(600)
    },
    clip: (p) => p.getByRole('dialog', { name: 'Reset the call log?' }),
  },
  {
    // 390x844: the call detail is a full-height sheet; the newest write is enough
    file: 'logs-phone', size: '390x844',
    run: async (page, h) => {
      await logs(page, h)
      await page.getByRole('checkbox', { name: 'Writes only' }).click()
      await page.locator('tbody tr').first().waitFor({ timeout: 45000 })
      await h.wait(1000)
      await page.locator('tbody tr').first().locator('td').nth(2).click()
      await dialog(page).getByRole('region', { name: 'Details' }).waitFor({ timeout: 10000 })
      await h.wait(1200)
    },
  },
]
