// Screenshots for docs/guide/project.md: Center's Project page
// (LayerFS › Home › Stores › <store> › <project>): Files, History, Workspaces and Stats.
//   DSH_LAYERFS_DEV_DIR=$PWD/.dev-guide node tools/guide/shoot.mjs tools/guide/shots/project.mjs [--only <file>]
// Fixture: tutorial/tiny-site (the tutorials' project: Branches try-toc, my-edit and a session's).
// The Workspaces shots choose the guide's own Workspace by name, never the first one listed (other
// agents' Sandboxes mount tiny-site too): GUIDE_SANDBOX (default gj-sb) and GUIDE_WORKSPACE (default
// gj-edit), the fixture tools/guide/shots/sandbox.mjs describes (make it before, remove it after).
// Read-only: menus and dialogs are opened, shot and closed with Escape; nothing is pressed that writes.

const PROJECT = 'tiny-site'
// project-overview and project-sessions: GUIDE_PROJECT (default tiny-site) and its README's first words
// GUIDE_PROJECT_TEXT; the guide's fixture uses handbook ("Handbook"), whose Sessions tab holds the
// fixture session "Handbook notes" (tools/guide/fixture-session.mjs).
const SESSIONS_PROJECT = process.env.GUIDE_PROJECT ?? PROJECT
const SESSIONS_TEXT = process.env.GUIDE_PROJECT_TEXT ?? 'Tiny SSG'
const SB = process.env.GUIDE_SANDBOX ?? 'gj-sb'
const WS = `${SB}:${process.env.GUIDE_WORKSPACE ?? 'gj-edit'}`
const BRANCH = 'try-toc'
const FILE = '/templates/page.html'
const bar = (page) => page.locator('header[aria-label="Home navigation"]')
const body = (page) => page.locator('[data-storage-page^="project:"]')
const projectTabs = (page) => page.getByRole('tablist', { name: 'Project views' })
const panel = (page, name) => body(page).getByRole('tabpanel', { name, exact: true })
const fileView = (page) => page.getByRole('tablist', { name: 'File view' })
const graph = (page) => page.locator('[aria-label^="History tree"]')
const dock = (page) => page.getByRole('group', { name: 'History', exact: true })
const inspector = (page) => page.getByRole('complementary', { name: 'Commit details' })
const tag = (page, name) => page.getByRole('button', { name: `Open the ${name} branch`, exact: true })
const treeRow = (page, path) => page.locator(`[data-tree-key="${path}"]`)

/** The project page on one of its tabs. */
async function openTab(page, h, name, project = PROJECT) {
  await h.jump(project)
  await projectTabs(page).getByRole('tab', { name, exact: true }).click()
  await h.wait(800)
}

/** The project page on its Files tab. */
async function files(page, h) {
  await openTab(page, h, 'Files')
  await page.getByRole('tree', { name: 'Files' }).waitFor({ timeout: 30000 })
  await h.wait(800)
}

/** Open a file by its path: its folders first, then the file as a tab. */
async function openFile(page, path) {
  const parts = path.split('/').filter(Boolean)
  for (let i = 1; i < parts.length; i++) {
    const dir = `/${parts.slice(0, i).join('/')}`
    const row = treeRow(page, dir)
    await row.waitFor({ timeout: 20000 })
    if ((await row.locator('xpath=ancestor::li[1]').getAttribute('aria-expanded')) !== 'true') await row.click()
  }
  await treeRow(page, path).click({ timeout: 20000 })
  await page.getByRole('tablist', { name: 'Open files' }).getByRole('tab', { name: new RegExp(`^${parts.at(-1).replace('.', '\\.')}`) }).waitFor()
  await page.waitForTimeout(800)
}

/** The project page on its History tab, with the whole history drawn and nothing selected. */
async function history(page, h) {
  await openTab(page, h, 'History')
  await tag(page, BRANCH).waitFor({ timeout: 30000 })
  // the view keeps its zoom and selection per project: start every shot on the whole run, nothing selected
  await page.getByRole('group', { name: 'Zoom history' }).getByRole('button', { name: 'Whole run' }).click()
  const close = page.getByRole('button', { name: 'Close commit details' })
  if (await close.count()) await close.click()
  await h.wait(1500)
}

/** Select a Branch's newest checkpoint through its name tag: the commit details open. */
async function selectBranch(page, name) {
  await tag(page, name).click()
  await inspector(page).waitFor({ timeout: 10000 })
  await inspector(page).getByRole('heading', { name: 'Changed paths' }).waitFor({ timeout: 20000 })
  await page.waitForTimeout(600)
}

/** The fixture Workspace's pane on the Workspaces tab. */
const wsPane = (page) => page.locator(`[data-ws-pane="${WS}"]`)
/** The Workspaces tab with the fixture Workspace chosen and its terminal drawn. */
async function workspaces(page, h) {
  await openTab(page, h, 'Workspaces')
  const item = page.locator(`[data-ws-item="${WS}"]`)
  await item.waitFor({ timeout: 30000 }).catch(() => { throw new Error(`no Workspace ${WS} mounts ${PROJECT} (make the fixture, see the note at the top)`) })
  await item.click()
  await wsPane(page).getByRole('region', { name: /^Command for / }).waitFor({ timeout: 30000 })
  await h.wait(1500)
}

export default [
  {
    file: 'project-overview',
    run: async (page, h) => {
      await openTab(page, h, 'Files', SESSIONS_PROJECT)
      await page.getByRole('tree', { name: 'Files' }).waitFor({ timeout: 30000 })
      await page.getByText(SESSIONS_TEXT).first().waitFor({ timeout: 20000 })
      await page.locator('[data-project-meta]').getByText(/commit/).waitFor({ timeout: 20000 })
    },
    callouts: [
      bar,
      projectTabs,
      (page) => page.locator('[data-project-meta]'),
      (page) => page.locator('[data-new-session]').first(),
      (page) => page.getByRole('button', { name: 'Refresh project' }),
      (page) => page.getByRole('button', { name: `${SESSIONS_PROJECT} actions` }),
      (page) => panel(page, 'Files'),
    ],
  },
  {
    // the Sessions tab; New session is never pressed
    file: 'project-sessions',
    run: async (page, h) => {
      await openTab(page, h, 'Sessions', SESSIONS_PROJECT)
      await page.locator('[data-project-sessions] tbody tr').first().waitFor({ timeout: 30000 })
      await h.wait(1200)
      await page.mouse.move(2, 600)
    },
    callouts: [
      (page) => page.locator('[data-new-session]').first(),
      (page) => page.locator('section[aria-label="Sessions"] [class*=sectionHead]').first(),
      (page) => page.locator('[data-project-sessions] tbody'),
    ],
  },
  {
    file: 'project-menu',
    run: async (page, h) => {
      await files(page, h)
      await page.getByRole('button', { name: `${PROJECT} actions` }).click()
      await page.getByRole('menuitem', { name: 'Delete project' }).waitFor()
    },
    clip: (page) => page.getByRole('menu'),
    pad: 40,
  },
  {
    // the confirm dialog only: closed with Escape, Delete is never pressed
    file: 'project-delete-confirm',
    run: async (page, h) => {
      await files(page, h)
      await page.getByRole('button', { name: `${PROJECT} actions` }).click()
      await page.getByRole('menuitem', { name: 'Delete project' }).click()
      await page.getByRole('dialog').waitFor()
      await h.wait(500)
    },
    clip: (page) => page.getByRole('dialog'),
    pad: 24,
  },
  {
    file: 'project-files',
    run: async (page, h) => {
      await files(page, h)
      await openFile(page, FILE)
      await fileView(page).getByRole('tab', { name: 'Code' }).click()
      await page.getByRole('button', { name: 'Wrap lines' }).waitFor({ timeout: 20000 })
      await h.wait(800)
    },
    callouts: [
      (page) => page.getByRole('button', { name: 'Branch', exact: true }),
      (page) => page.getByText(/^Saved [0-9a-f]+/),
      (page) => page.getByRole('textbox', { name: 'Find in opened folders' }),
      (page) => page.getByRole('tree', { name: 'Files' }),
      (page) => page.getByRole('tablist', { name: 'Open files' }),
      fileView,
      (page) => page.getByRole('tabpanel', { name: 'Code', exact: true }),
    ],
  },
  {
    file: 'project-branch-picker',
    run: async (page, h) => {
      await files(page, h)
      await page.getByRole('button', { name: 'Branch', exact: true }).click()
      await page.getByRole('menu').waitFor()
      await h.wait(500)
    },
    clip: (page) => page.getByRole('menu'),
    pad: 24,
  },
  {
    file: 'project-blame',
    run: async (page, h) => {
      await files(page, h)
      await openFile(page, FILE)
      await fileView(page).getByRole('tab', { name: 'Blame' }).click()
      await page.getByRole('table', { name: 'Blame' }).waitFor({ timeout: 30000 })
      await h.wait(1200)
    },
    clip: (page) => panel(page, 'Files'),
  },
  {
    file: 'project-file-history',
    run: async (page, h) => {
      await files(page, h)
      await openFile(page, FILE)
      await fileView(page).getByRole('tab', { name: 'History' }).click()
      const list = page.getByRole('list', { name: 'History' })
      await list.getByRole('listitem').nth(1).waitFor({ timeout: 30000 })
      // the version that brought the contents nav in: a real change, not the publish's metadata
      await list.getByRole('button').nth(1).click()
      await page.getByRole('button', { name: /^Compare with:/ }).waitFor({ timeout: 20000 })
      await h.wait(1500)
    },
    clip: (page) => panel(page, 'Files'),
    callouts: [
      (page) => page.getByRole('list', { name: 'History' }),
      (page) => page.getByText('Include other branches', { exact: true }),
      (page) => page.getByRole('button', { name: /^Compare with:/ }),
    ],
  },
  {
    file: 'project-history',
    run: async (page, h) => { await history(page, h) },
    callouts: [
      graph,
      (page) => tag(page, BRANCH),
      (page) => page.getByRole('group', { name: 'Zoom history' }),
      (page) => dock(page).getByRole('button', { name: 'Compare' }),
      (page) => dock(page).getByRole('button', { name: /Branches, main included/ }),
      (page) => dock(page).getByRole('button', { name: 'Refresh' }),
      (page) => page.locator('[aria-label="History legend"]'),
    ],
  },
  {
    // a fresh page (its own size, so no history is kept in it yet): the first read, before the tree grows in
    file: 'project-history-loading',
    size: '1440x899',
    run: async (page, h) => {
      await h.jump(PROJECT)
      await projectTabs(page).getByRole('tab', { name: 'History', exact: true }).click()
      await page.getByText(/Reading history|Loading checkpoints/).first().waitFor({ timeout: 10000 })
    },
    clip: (page) => panel(page, 'History'),
  },
  {
    file: 'project-history-zoomed',
    run: async (page, h) => {
      await history(page, h)
      const zoom = page.getByRole('group', { name: 'Zoom history' })
      for (let i = 0; i < 2; i++) { await zoom.getByRole('button', { name: 'Zoom in' }).click(); await h.wait(300) }
      await h.wait(800)
    },
    clip: (page) => panel(page, 'History'),
  },
  {
    file: 'project-commit',
    run: async (page, h) => { await history(page, h); await selectBranch(page, BRANCH) },
    callouts: [
      inspector,
      (page) => inspector(page).getByRole('list'),
      (page) => inspector(page).getByRole('button', { name: 'View diff' }),
      (page) => inspector(page).getByRole('button', { name: 'Compare with' }),
      (page) => inspector(page).getByRole('button', { name: /^Export / }),
    ],
  },
  {
    file: 'project-diff',
    run: async (page, h) => {
      await history(page, h)
      await selectBranch(page, BRANCH)
      await inspector(page).getByRole('button', { name: 'View diff' }).click()
      await page.getByRole('dialog').getByText('Changed paths').waitFor()
      await page.getByRole('dialog').getByRole('button', { name: 'Open at this commit' }).first().waitFor({ timeout: 20000 })
      await h.wait(1000)
    },
    callouts: [
      (page) => page.getByRole('dialog').getByRole('list'),
      (page) => page.getByRole('dialog').getByRole('button', { name: 'Open at this commit' }),
    ],
  },
  {
    // Compare with…: the bar that waits for the second side, picked in the graph
    file: 'project-compare-pick',
    run: async (page, h) => {
      await history(page, h)
      await selectBranch(page, BRANCH)
      await inspector(page).getByRole('button', { name: 'Compare with' }).click()
      await h.see(/Select another version or a Branch in the graph to compare with/)
      await h.wait(400)
    },
    callouts: [(page) => page.getByRole('status').filter({ hasText: 'Select another version or a Branch' })],
  },
  {
    file: 'project-compare',
    run: async (page, h) => {
      // the graph is still waiting for the second side (the shot above): pick main's newest Layer.
      // A point in the graph or a Branch name tag completes the pick.
      if (!(await page.getByText(/Select another version or a Branch in the graph/).count())) {
        await history(page, h)
        await selectBranch(page, BRANCH)
        await inspector(page).getByRole('button', { name: 'Compare with' }).click()
      }
      await page.locator('[data-history-node][data-kind=layer]').last().click()
      await page.getByRole('dialog', { name: 'Compare versions' }).waitFor()
      await page.getByRole('dialog').getByText(/files? changed|Both sides have the same files/).first().waitFor({ timeout: 20000 })
      await h.wait(1500)
    },
    callouts: [
      (page) => page.getByRole('dialog').getByRole('button', { name: 'Branch', exact: true }).nth(0),
      (page) => page.getByRole('dialog').getByRole('button', { name: 'Branch', exact: true }).nth(1),
      (page) => page.getByRole('dialog').getByRole('button', { name: 'Swap' }),
    ],
  },
  {
    file: 'project-branch-finder',
    run: async (page, h) => {
      await history(page, h)
      await dock(page).getByRole('button', { name: /Branches, main included/ }).click()
      await page.getByRole('dialog', { name: 'Find a branch' }).waitFor()
      await h.wait(500)
    },
    clip: (page) => page.getByRole('dialog', { name: 'Find a branch' }),
    pad: 24,
  },
  {
    file: 'project-workspaces',
    // the Sandbox row's ⋯ shows on hover
    run: async (page, h) => { await workspaces(page, h); await page.locator(`[data-place="${SB}"] [data-place-head]`).hover(); await h.wait(1200) },
    callouts: [
      (page) => panel(page, 'Workspaces').getByRole('navigation', { name: 'Workspaces' }),
      (page) => page.getByRole('button', { name: 'Mount a Workspace' }),
      (page) => page.getByRole('button', { name: `More for ${SB}` }),
      (page) => wsPane(page).getByRole('region', { name: /^Command for / }),
      (page) => wsPane(page).getByRole('region', { name: /^Command for / }).getByRole('button', { name: /^More for / }),
      (page) => wsPane(page).getByRole('tablist', { name: /terminal, changes and files$/ }),
      (page) => wsPane(page).getByRole('textbox', { name: /^Command for / }),
    ],
  },
  {
    file: 'project-workspace-menu',
    run: async (page, h) => {
      await workspaces(page, h)
      await wsPane(page).getByRole('region', { name: /^Command for / }).getByRole('button', { name: /^More for / }).click()
      await page.getByRole('menuitem', { name: 'Unmount…' }).waitFor()
      await h.wait(400)
    },
    clip: (page) => page.getByRole('menu'),
    pad: 40,
  },
  {
    // the dialog only: closed with Escape, Mount is never pressed
    file: 'project-mount',
    run: async (page, h) => {
      await workspaces(page, h)
      await page.getByRole('button', { name: 'Mount a Workspace' }).click()
      await page.getByRole('dialog', { name: 'Mount a Workspace' }).getByRole('radiogroup', { name: 'Sandbox' }).waitFor({ timeout: 20000 })
      await h.wait(800)
    },
    clip: (page) => page.getByRole('dialog', { name: 'Mount a Workspace' }),
    pad: 24,
  },
  {
    file: 'project-stats',
    run: async (page, h) => {
      await openTab(page, h, 'Stats')
      await h.see('Saved snapshots', 30000)
      await page.getByText(/Counted from each save’s own counters/).waitFor({ timeout: 30000 })
      await h.wait(2500)
    },
    size: '1440x1000',
  },
  {
    // 390x844: the tab strip scrolls and the actions take the next line
    file: 'project-phone', size: '390x844',
    run: async (page, h) => {
      await h.center()
      const collapse = page.getByRole('button', { name: 'Collapse sidebar' })
      if (await collapse.count()) await collapse.first().click()
      await h.wait(500)
      await bar(page).getByRole('button', { name: /Jump to/ }).first().click()
      await page.getByRole('combobox', { name: 'Jump to' }).fill(PROJECT)
      await h.wait(500)
      await page.getByRole('option').filter({ hasText: PROJECT }).first().click()
      await h.wait(2500)
      await projectTabs(page).getByRole('tab', { name: 'Files', exact: true }).click()
      await page.getByRole('tablist', { name: 'Open files' }).waitFor({ timeout: 20000 })
      await h.wait(1500)
    },
  },
]
