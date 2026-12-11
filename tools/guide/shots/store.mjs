// Shots for docs/guide/store.md: the Store page (its head and four tabs), its ⋯ menu, its modals, the
// Home › Stores row and a machine's Stores tab. Stores used, on the shared home (read only):
//   ux-fix  SQLite on docker (a Workspace open)   hh  SQLite on macos-host   compact-demo-pg  PostgreSQL
// Nothing here confirms anything: every modal is opened, shot, then closed (the runner presses Escape).
//   DSH_LAYERFS_DEV_DIR=<dev dir> node tools/guide/shoot.mjs tools/guide/shots/store.mjs [--only <file>]

const DOCKER = 'ux-fix'
const HOST = 'hh'
const PG = 'compact-demo-pg'

const bar = (page) => page.locator('header[aria-label="Home navigation"]')
const dialog = (page) => page.getByRole('dialog').last()
const menu = (page) => page.getByRole('menu').last()
const heading = (page, name) => page.getByRole('heading', { name, level: 1, exact: true })
const head = (page) => page.locator('[data-store-head]').first()
const panel = (page) => page.locator('[data-store-page] [role=tabpanel]').first()

/** The Store page of `name` (its Jump to row reads "<kind> · …"), on `tab` (Projects, Usage, Machine(s), Activity). */
async function store(page, h, name, tab) {
  await h.jump(name, name === PG ? 'PostgreSQL' : 'SQLite')
  await heading(page, name).waitFor({ timeout: 20000 })
  if (tab) await page.getByRole('tablist', { name: 'Store views' }).getByRole('tab', { name: new RegExp(`^${tab}`) }).first().click()
  await h.wait(2500)
}

/** The Store's ⋯ menu, open. */
async function storeMenu(page, name) {
  await page.getByRole('button', { name: `${name} actions` }).first().click()
  await menu(page).waitFor()
  await page.waitForTimeout(1000)
}

/** A row of the open menu, then its dialog. */
async function pick(page, item) {
  await menu(page).getByRole('menuitem', { name: item }).first().click()
  await dialog(page).waitFor({ timeout: 15000 })
  await page.waitForTimeout(1200)
}

/** The nav bar's Add menu, then one of its rows. */
async function add(page, h, item) {
  await h.center()
  await bar(page).getByRole('button', { name: 'Add', exact: true }).first().click()
  await menu(page).waitFor()
  await pick(page, item)
}

const card = (page, name) => page.locator(`li[data-store="${name}"]`).first()

/** Home › Stores with `name`'s row in view. */
async function homeStores(page, h, name) {
  await h.home()
  await page.getByRole('tab', { name: /^Stores/ }).first().click()
  await h.wait(2500)
  await card(page, name).scrollIntoViewIfNeeded()
  await h.wait(500)
}

/** docker's machine page, Stores tab, on `kind` (SQLite or PostgreSQL). */
async function machineStores(page, h, kind = 'SQLite') {
  await h.jump('docker', 'Docker')
  await page.getByRole('heading', { name: 'docker', level: 1, exact: true }).waitFor({ timeout: 20000 })
  await page.getByRole('tab', { name: /^Stores/ }).first().click()
  await h.wait(1500)
  // the board remembers its kind per machine
  await page.getByRole('tablist', { name: 'Kind of Store' }).getByRole('tab', { name: new RegExp(`^${kind}`) }).first().click()
  await h.wait(1500)
}

export default [
  // ---------- the page ----------
  {
    file: 'store-overview', size: '1440x720',
    run: async (page, h) => { await store(page, h, DOCKER, 'Projects') },
    callouts: [
      (page) => bar(page),
      (page) => heading(page, DOCKER).locator('..'),
      (page) => head(page).locator('[data-store-status]'),
      (page) => page.locator(`[data-store-facts="${DOCKER}"]`),
      (page) => page.getByRole('button', { name: 'Add project' }),
      (page) => page.getByRole('button', { name: `${DOCKER} actions` }),
      (page) => page.getByRole('tablist', { name: 'Store views' }),
      (page) => panel(page),
    ],
  },
  {
    file: 'store-details',
    // the head alone: name, state, place, the facts line and the two actions
    run: async (page, h) => { await store(page, h, DOCKER, 'Projects') },
    clip: head, pad: 16,
  },
  {
    file: 'store-projects', size: '1440x560',
    run: async (page, h) => { await store(page, h, DOCKER, 'Projects'); await h.wait(1500) },
    clip: panel,
    callouts: [
      (page) => panel(page).locator('[data-store-project] [role=cell]').first(),
      (page) => panel(page).locator('[data-store-open-in]').first(),
    ],
  },
  {
    file: 'store-usage', size: '1440x620',
    run: async (page, h) => { await store(page, h, DOCKER, 'Usage'); await page.locator(`[data-store-usage="${DOCKER}"]`).waitFor({ timeout: 15000 }) },
    clip: panel,
  },
  {
    file: 'store-machine-tab', size: '1440x560',
    run: async (page, h) => { await store(page, h, DOCKER, 'Machine'); await page.locator(`[data-store-machine="docker"]`).waitFor({ timeout: 15000 }); await h.wait(1500) },
    clip: panel,
    callouts: [
      (page) => panel(page).locator('[data-store-machine="docker"] > div').first(),
      (page) => panel(page).locator('[data-store-new-sandbox]').first(),
      (page) => panel(page).locator('[data-store-used-by]').first(),
    ],
  },
  {
    // tutorial: a Store with calls in this DSH's call log (ux-fix has none there)
    file: 'store-activity', size: '1440x760',
    run: async (page, h) => { await store(page, h, 'tutorial', 'Activity'); await page.locator('[data-store-activity="tutorial"]').waitFor({ timeout: 15000 }) },
    callouts: [(page) => page.locator('[data-store-all-logs]')],
  },
  {
    file: 'store-pg', size: '1440x620',
    run: async (page, h) => { await store(page, h, PG, 'Machines'); await page.locator('[data-store-machine]').first().waitFor({ timeout: 15000 }); await h.wait(1500) },
    callouts: [
      (page) => head(page).locator('[data-store-status]'),
      (page) => page.getByRole('button', { name: 'Check connection' }),
      (page) => page.locator('[data-store-attach]'),
      (page) => panel(page).locator('[data-store-detach], [data-detach-blocked]').first(),
    ],
  },
  // ---------- the ⋯ menu ----------
  {
    file: 'store-menu-machine',
    run: async (page, h) => { await store(page, h, DOCKER); await storeMenu(page, DOCKER) },
    clip: (page) => menu(page), pad: 16,
  },
  {
    file: 'store-menu-home',
    run: async (page, h) => { await store(page, h, HOST); await storeMenu(page, HOST) },
    clip: (page) => menu(page), pad: 16,
  },
  {
    file: 'store-menu-pg',
    run: async (page, h) => { await store(page, h, PG); await storeMenu(page, PG) },
    clip: (page) => menu(page), pad: 16,
  },
  // ---------- modals ----------
  {
    // Push to… is the Home › Stores row's menu (the Store page offers the same move as Move to…)
    file: 'store-push',
    run: async (page, h) => {
      await homeStores(page, h, HOST)
      // an open Peek covers the rows' ⋯: close it first
      const peek = page.locator('[data-store-peek]')
      if (await peek.count()) { await peek.first().getByRole('button', { name: 'Close' }).first().click(); await h.wait(600) }
      await card(page, HOST).getByRole('button', { name: `${HOST} actions` }).click()
      await menu(page).waitFor(); await h.wait(500)
      await pick(page, 'Push to')
    },
    clip: dialog,
  },
  {
    file: 'store-move',
    run: async (page, h) => { await store(page, h, DOCKER); await storeMenu(page, DOCKER); await pick(page, 'Move to'); await h.wait(1500) },
    clip: dialog,
  },
  {
    file: 'store-pull',
    run: async (page, h) => { await store(page, h, DOCKER); await storeMenu(page, DOCKER); await pick(page, 'Pull to this computer') },
    clip: dialog,
  },
  {
    file: 'store-compact',
    run: async (page, h) => { await store(page, h, HOST); await storeMenu(page, HOST); await pick(page, 'Compact') },
    clip: dialog,
  },
  {
    file: 'store-remove',
    run: async (page, h) => { await store(page, h, HOST); await storeMenu(page, HOST); await pick(page, 'Remove') },
    clip: dialog,
  },
  {
    file: 'store-add-project',
    run: async (page, h) => {
      await store(page, h, HOST)
      await page.getByRole('button', { name: 'Add project' }).click()
      await dialog(page).waitFor()
      await h.wait(800)
    },
    clip: dialog,
  },
  {
    file: 'store-new',
    run: async (page, h) => { await add(page, h, 'New Store') },
    clip: dialog,
  },
  {
    file: 'store-connect-new',
    run: async (page, h) => { await add(page, h, 'Connect a database') },
    clip: dialog,
  },
  // ---------- the Home › Stores row and the machine Stores tab ----------
  {
    // a row's head opens its Peek in the page's right dock (the row's ⋯, with Open and Push to, is in store-push)
    file: 'store-card',
    run: async (page, h) => {
      await homeStores(page, h, HOST)
      const peek = page.locator(`[data-store-peek="${HOST}"]`)
      if (!(await peek.count())) await card(page, HOST).locator('[role=row]').first().click({ position: { x: 360, y: 16 } })
      await peek.waitFor({ timeout: 10000 })
      await h.wait(1500)
    },
    callouts: [
      (page) => card(page, HOST).locator('[role=row]').first(),
      (page) => page.locator(`[data-store-peek="${HOST}"]`),
      (page) => page.locator(`[data-store-peek="${HOST}"]`).getByRole('button', { name: 'Add', exact: true }),
      (page) => page.locator(`[data-store-peek="${HOST}"]`).getByRole('button', { name: 'Add project' }),
      (page) => page.locator(`[data-store-peek="${HOST}"]`).getByRole('button', { name: 'Compact' }),
      (page) => page.locator(`[data-store-peek="${HOST}"]`).getByRole('button', { name: /^Open/ }).last(),
    ],
  },
  {
    file: 'store-machine-board',
    run: async (page, h) => { await machineStores(page, h) },
    callouts: [
      (page) => page.getByRole('tablist', { name: 'Kind of Store' }),
      (page) => page.getByRole('button', { name: 'Move a Store here' }),
      (page) => page.locator('[data-sqlite-here="docker"]'),
    ],
  },
  {
    file: 'store-machine-board-pg',
    run: async (page, h) => { await machineStores(page, h, 'PostgreSQL') },
    clip: (page) => page.locator('[data-machine-stores="docker"]').first(), pad: 16,
  },
  {
    file: 'store-to-machine',
    run: async (page, h) => {
      await machineStores(page, h)
      await page.getByRole('button', { name: 'Move a Store here' }).click()
      await dialog(page).waitFor()
      await h.wait(800)
    },
    clip: dialog,
  },
]
