// Shots for docs/guide/store.md: the Store page (one page: head, figures, cards), its ⋯ menu, its modals and
// a machine's Stores tab (the Home › Stores rows are home.mjs's home-stores). Stores used, on the shared home (read only):
//   ux-fix  SQLite on docker (a Workspace open)   hh  SQLite on macos-host   compact-demo-pg  PostgreSQL
// Nothing here confirms anything: every modal is opened, shot, then closed (the runner presses Escape).
//   DSH_LAYERFS_DEV_DIR=<dev dir> node tools/guide/shoot.mjs tools/guide/shots/store.mjs [--only <file>]

const DOCKER = 'ux-fix'
const HOST = 'hh'
const PG = 'compact-demo-pg'
/** A SQLite Store linked to the minio bucket that changed since its copy (its row offers Back up). */
const LINKED = 'hh'

const bar = (page) => page.locator('header[aria-label="Home navigation"]')
const dialog = (page) => page.getByRole('dialog').last()
const menu = (page) => page.getByRole('menu').last()
const heading = (page, name) => page.getByRole('heading', { name, level: 1, exact: true })
const head = (page) => page.locator('[data-store-head]').first()
const where = (page) => page.locator('[data-store-where]').first()
const usage = (page) => page.locator('[data-store-usage-card]').first()
const projects = (page) => page.locator('[data-store-projects-card]').first()
const backups = (page) => page.locator('[data-store-backups]').first()

/** The Store page of `name` (its Jump to row reads "<kind> · …"). */
async function store(page, h, name) {
  await h.jump(name, name === PG ? 'PostgreSQL' : 'SQLite')
  await heading(page, name).waitFor({ timeout: 20000 })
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
    file: 'store-overview', size: '1440x900',
    run: async (page, h) => { await store(page, h, DOCKER); await projects(page).locator('[data-store-project]').first().waitFor({ timeout: 15000 }) },
    callouts: [
      (page) => bar(page),
      (page) => heading(page, DOCKER).locator('..'),
      (page) => head(page).locator('[data-store-status]'),
      (page) => page.locator(`[data-store-facts="${DOCKER}"]`),
      (page) => page.getByRole('button', { name: 'Add project' }),
      (page) => page.getByRole('button', { name: `${DOCKER} actions` }),
      where,
      usage,
      backups,
      projects,
    ],
  },
  {
    file: 'store-where', size: '1440x720',
    run: async (page, h) => { await store(page, h, DOCKER); await where(page).locator('[data-store-machine]').first().waitFor({ timeout: 15000 }) },
    clip: where, pad: 16,
  },
  {
    file: 'store-usage', size: '1440x720',
    run: async (page, h) => { await store(page, h, DOCKER); await usage(page).locator('ul').first().waitFor({ timeout: 15000 }) },
    clip: usage, pad: 16,
  },
  {
    file: 'store-projects', size: '1440x900',
    run: async (page, h) => { await store(page, h, DOCKER); await h.wait(1500) },
    clip: projects, pad: 16,
    callouts: [(page) => projects(page).locator('[data-store-project] [role=cell]').first()],
  },
  {
    file: 'store-backups', size: '1440x900',
    run: async (page, h) => { await store(page, h, LINKED); await backups(page).locator('[data-copy]').first().waitFor({ timeout: 15000 }); await h.wait(4000) },
    clip: backups, pad: 16,
    callouts: [
      (page) => backups(page).locator('[data-store-backup-to]'),
      (page) => backups(page).locator('[data-copy]').first(),
      (page) => backups(page).locator('[data-copy]').first().locator('[data-backup-act]'),
    ],
  },
  {
    file: 'store-pg', size: '1440x900',
    run: async (page, h) => { await store(page, h, PG); await where(page).locator('[data-store-machine]').first().waitFor({ timeout: 15000 }); await h.wait(1500) },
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
  // ---------- the machine Stores tab ----------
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
