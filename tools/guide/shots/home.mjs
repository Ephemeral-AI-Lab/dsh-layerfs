// Shots for docs/guide/home.md: Center's Home page (its tabs, the LayerFS × DSH head card) and the nav bar
// every Center page shares. Taken on 3080's own home, read only: nothing here creates, starts or removes
// anything (menus and Peeks are opened, never an item in them).
// One page serves every shot in a run, so each shot sets the tab it needs instead of assuming it.
// The examples: project tutorial/tiny-site (sessions, a Workspace), Store hostmode-demo (SQLite, kept by the
// owner), Store lab (PostgreSQL), machine docker, project hostmode-demo/notes for the nav bar.

const bar = (p) => p.locator('header[aria-label="Home navigation"]')
const hero = (p) => p.locator('header[class*=HomeHero_hero]')
const tools = (p) => hero(p).getByRole('group')
const tabs = (p) => p.locator('[class*=HomeHero_tabList][role=tablist]')
const tabActions = (p) => p.locator('[class*=HomeHero_actions]')
const homeTab = (p, name) => tabs(p).getByRole('tab', { name: new RegExp(`^${name}\\b`) })
// GUIDE_PROJECT: the project of the Projects-row shots (home-add-menu, home-projects-row, home-project-menu);
// the guide's fixture uses guide-notes/handbook, whose Sessions list holds the fixture session.
const PROJECT = process.env.GUIDE_PROJECT ?? 'tutorial/tiny-site'
const [STORE, NAME] = PROJECT.split('/')
const projectRow = (p) => p.locator(`[data-project="${PROJECT}"] [role=row]`).first()
const projectPeek = (p) => p.locator(`[data-project-peek="${PROJECT}"]`)

/** Home, on one of its tabs (Projects, Stores or Machines), with no Peek open. */
async function homeOn(page, h, name) {
  await h.home()
  await homeTab(page, name).click()
  await h.wait(1500)
  const close = page.locator('[data-project-peek], [data-store-peek], [data-machine-peek]').getByRole('button', { name: 'Close', exact: true })
  if (await close.count()) { await close.first().click(); await h.wait(500) }
}

/** Press a row so its Peek (ui/Peek.tsx) opens, unless it is open already. */
async function peek(row, panel) {
  await row.scrollIntoViewIfNeeded()
  if (!(await panel.count())) await row.click({ position: { x: 420, y: 16 } })
  await panel.waitFor({ timeout: 15000 })
}

/** The project page the nav bar shots stand on: Home › Stores › hostmode-demo › notes. */
async function projectPage(page, h) {
  await h.home()
  await h.jump('hostmode-demo', 'notes')
  await bar(page).getByRole('navigation', { name: 'Location' }).getByText('notes', { exact: true }).waitFor({ timeout: 20000 })
  await h.wait(1000)
}

/** Show database addresses (an IP and port) as `db-server`: a LAN address is this computer's network, not the guide's. */
async function maskAddresses(page) {
  await page.evaluate(() => {
    const ip = /\b\d{1,3}(?:\.\d{1,3}){3}(?::\d*)?(?:\S*)?/g
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if (ip.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace(ip, 'db-server')
  })
}

/** Phone size: Center with DSH's sidebar folded away. */
async function phoneHome(page, h) {
  await h.center()
  const drawer = page.locator('[data-shortcut-modal="sidebar"][aria-modal="true"]:visible')
  if (await drawer.count()) {
    const collapse = drawer.getByRole('button', { name: /Collapse sidebar|Close sidebar/ })
    if (await collapse.count()) await collapse.first().click()
    else await page.keyboard.press('Escape')
    await h.wait(600)
  }
}

export default [
  {
    file: 'home-overview',
    run: async (page, h) => { await homeOn(page, h, 'Projects'); await projectRow(page).waitFor({ timeout: 20000 }); await h.wait(2000) },
    callouts: [
      (p) => bar(p),
      (p) => bar(p).getByRole('searchbox', { name: 'Search projects and Stores' }),
      (p) => tabs(p),
      (p) => tabActions(p).getByRole('button', { name: 'New project' }),
      (p) => hero(p),
      (p) => p.getByRole('tabpanel', { name: 'Projects' }).getByRole('table').getByRole('row').nth(1),
    ],
  },
  {
    file: 'home-overview-head',
    run: async (page, h) => { await homeOn(page, h, 'Projects'); await h.wait(1000) },
    clip: (p) => hero(p),
    pad: 16,
    callouts: [
      (p) => hero(p).locator('h1'),
      (p) => hero(p).locator('[class*=HomeHero_status]'),
      (p) => tools(p).getByRole('button', { name: 'Logs', exact: true }),
      (p) => tools(p).getByRole('button', { name: 'Settings', exact: true }),
      (p) => tools(p).getByRole('button', { name: 'Refresh', exact: true }),
    ],
  },
  {
    // the head card's tools: 1 Logs, 2 Settings, 3 Refresh (other pages link to this image)
    file: 'home-navigation',
    run: async (page, h) => { await homeOn(page, h, 'Projects'); await h.wait(600) },
    clip: (p) => tools(p),
    pad: 24,
    callouts: ['Logs', 'Settings', 'Refresh'].map((name) => (p) => tools(p).getByRole('button', { name, exact: true })),
  },
  {
    file: 'home-nav-bar',
    run: projectPage,
    clip: (p) => bar(p),
    pad: 18,
    callouts: [
      (p) => bar(p).getByRole('button', { name: 'Back' }),
      (p) => bar(p).getByRole('button', { name: 'Forward' }),
      (p) => bar(p).getByRole('navigation', { name: 'Location' }),
      (p) => bar(p).getByRole('button', { name: 'Switch from hostmode-demo' }),
      (p) => bar(p).getByRole('button', { name: 'Jump to' }),
      (p) => bar(p).getByRole('button', { name: 'Add' }),
      (p) => bar(p).getByRole('button', { name: 'More' }),
    ],
  },
  {
    file: 'home-more-menu',
    run: async (page, h) => { await projectPage(page, h); await bar(page).getByRole('button', { name: 'More' }).click(); await page.getByRole('menu').first().waitFor(); await h.wait(500) },
    clip: (p) => p.getByRole('menu').first(),
    pad: 120,
    callouts: [(p) => p.getByRole('menu').first()],
  },
  {
    // a Store crumb's switcher lists every Store with where it lives; PostgreSQL addresses show as `db-server`
    file: 'home-crumb-switcher',
    run: async (page, h) => {
      await projectPage(page, h)
      await bar(page).getByRole('button', { name: 'Switch from hostmode-demo' }).click()
      await page.getByRole('menu').first().waitFor(); await h.wait(600)
      await maskAddresses(page)
    },
    callouts: [
      (p) => bar(p).getByRole('button', { name: 'Switch from hostmode-demo' }),
      (p) => p.getByRole('menu').first(),
    ],
  },
  {
    file: 'home-jump',
    run: async (page, h) => {
      await homeOn(page, h, 'Projects')
      await bar(page).getByRole('button', { name: 'Jump to' }).click()
      await page.getByRole('listbox', { name: 'Jump to' }).waitFor(); await h.wait(800)
    },
    callouts: [
      (p) => p.getByRole('combobox', { name: 'Jump to' }),
      (p) => p.getByRole('listbox', { name: 'Jump to' }),
    ],
  },
  {
    file: 'home-jump-search',
    run: async (page, h) => {
      await homeOn(page, h, 'Projects')
      await bar(page).getByRole('button', { name: 'Jump to' }).click()
      await page.getByRole('combobox', { name: 'Jump to' }).fill('static site')
      await page.getByRole('option', { name: /static site/i }).first().waitFor()
      await h.wait(600)
    },
    clip: (p) => p.getByRole('dialog', { name: 'Jump to' }),
  },
  {
    file: 'home-add-menu',
    run: async (page, h) => { await homeOn(page, h, 'Projects'); await bar(page).getByRole('button', { name: 'Add' }).click(); await page.getByRole('menu').first().waitFor(); await h.wait(600) },
    callouts: [(p) => p.getByRole('menu').first()],
  },
  {
    file: 'home-projects-row',
    run: async (page, h) => {
      await homeOn(page, h, 'Projects')
      await peek(projectRow(page), projectPeek(page))
      await projectPeek(page).getByRole('region', { name: 'Sessions' }).getByRole('button').first().waitFor({ timeout: 15000 }).catch(() => {})
      await h.wait(2500)
    },
    callouts: [
      (p) => projectRow(p),
      (p) => projectRow(p).getByRole('button', { name: NAME, exact: true }),
      (p) => projectRow(p).getByRole('button', { name: STORE, exact: true }),
      (p) => projectRow(p).getByRole('cell').nth(2),
      (p) => projectPeek(p).getByRole('region', { name: 'Sessions' }),
      (p) => projectPeek(p).getByRole('region', { name: 'Workspaces' }),
    ],
  },
  {
    file: 'home-project-menu',
    run: async (page, h) => {
      await homeOn(page, h, 'Projects')
      await projectRow(page).scrollIntoViewIfNeeded()
      await projectRow(page).getByRole('button', { name: `${NAME} actions` }).click()
      await page.getByRole('menu').first().waitFor(); await h.wait(600)
    },
    callouts: [(p) => p.getByRole('menu').first()],
  },
  {
    file: 'home-stores',
    run: async (page, h) => { await homeOn(page, h, 'Stores'); await page.locator('[data-store="hostmode-demo"]').waitFor({ timeout: 20000 }); await h.wait(1500) },
    callouts: [
      (p) => tabActions(p).getByRole('button', { name: 'New Store' }),
      (p) => tabActions(p).getByRole('button', { name: 'Connect a database' }),
      (p) => p.locator('li[data-kind=postgresql]').first(),
      (p) => p.locator('li[data-kind=sqlite]').first(),
    ],
  },
  {
    // the SQLite Store's Peek (the file name is older than the one list of both kinds)
    file: 'home-stores-pg',
    run: async (page, h) => {
      await homeOn(page, h, 'Stores')
      const row = page.locator('[data-store="hostmode-demo"] [role=row]').first()
      await peek(row, page.locator('[data-store-peek="hostmode-demo"]'))
      await h.wait(2000)
    },
    callouts: [
      (p) => p.locator('[data-store="hostmode-demo"] [role=row]').first().getByRole('button', { name: 'hostmode-demo', exact: true }),
      (p) => p.locator('[data-store-peek="hostmode-demo"]'),
      (p) => p.locator('[data-store-peek="hostmode-demo"] [data-peek-actions]'),
    ],
  },
  {
    file: 'home-machines',
    run: async (page, h) => {
      await homeOn(page, h, 'Machines'); await h.see('Docker · Linux namespaces'); await h.wait(1500)
      // a row's power and ⋯ show while the pointer is on it
      await page.locator('[data-machine="docker"] [role=row]').first().hover({ position: { x: 700, y: 20 } }); await h.wait(600)
    },
    callouts: [
      (p) => tabActions(p).getByRole('button', { name: 'New machine' }),
      (p) => tabActions(p).getByRole('button', { name: 'Diagnose this host' }),
      (p) => p.locator('[data-machine="docker"] [role=row]').first(),
      (p) => p.locator('[data-machine="docker"] [role=row]').first().getByRole('button', { name: 'docker', exact: true }),
      (p) => p.locator('[data-machine="docker"] [role=row]').first().getByRole('button', { name: 'More for docker' }),
    ],
  },
  {
    file: 'home-machine-peek',
    run: async (page, h) => {
      await homeOn(page, h, 'Machines'); await h.see('Docker · Linux namespaces')
      await peek(page.locator('[data-machine="docker"] [role=row]').first(), page.locator('[data-machine-peek="docker"]')); await h.wait(2500)
    },
    callouts: [
      (p) => p.locator('[data-machine="docker"] [role=row]').first(),
      (p) => p.locator('[data-machine-peek="docker"]'),
      (p) => p.locator('[data-machine-peek="docker"]').getByRole('button', { name: 'Add Store' }),
    ],
  },
  {
    // 390x844: the one-row nav bar, the scrolling tab strip and project cards
    file: 'home-phone', size: '390x844',
    run: async (page, h) => {
      await phoneHome(page, h)
      await h.home()
      await homeTab(page, 'Projects').click()
      await projectRow(page).waitFor({ timeout: 20000 }).catch(() => {})
      await h.wait(2000)
    },
  },
  {
    // 390x844: the address pill and Jump to with Path above / Beside this page
    file: 'home-phone-jump', size: '390x844',
    run: async (page, h) => {
      await phoneHome(page, h)
      await h.jump('hostmode-demo', 'notes')
      await bar(page).locator('button[class*=addrField]').click()
      await page.getByRole('combobox', { name: 'Jump to' }).waitFor({ timeout: 10000 })
      await h.wait(600)
    },
  },
]
