// Shots for docs/guide/conversation.md: finished tutorial conversations and their LayerFS tabs.
// Read only: nothing here sends a message, forks, restores, renames or deletes. The Restore and
// Delete confirms are opened for their shot and closed with Escape; Fork is never pressed.
// GUIDE_SESSION: the small project session (default: "t5 greet" on tutorial/t5-site, 3 turns).
// GUIDE_PROJECT_SESSION: the session whose project tabs are shot (default: the subagent tutorial
// on tutorial/tiny-site, "Build static site generator with subagents").
// The Workspaces shot (conversation-sandbox) chooses the guide's own Workspace by name, never the first
// one listed (other agents' Sandboxes mount tiny-site too): GUIDE_SANDBOX (default gj-sb) and
// GUIDE_WORKSPACE_2 (default gj-chat, on the tutorial session's Branch), the fixture
// tools/guide/shots/sandbox.mjs describes (make it before, remove it after).
const SB = process.env.GUIDE_SANDBOX ?? 'gj-sb'
const CHAT_WS = `${SB}:${process.env.GUIDE_WORKSPACE_2 ?? 'gj-chat'}`
const SESSION = process.env.GUIDE_SESSION ?? 'session-ee46ee06-44a6-43ea-8d58-e2b203560a61'
const TITLE = process.env.GUIDE_SESSION_TITLE ?? 't5 greet'
const PROJECT = process.env.GUIDE_SESSION_PROJECT ?? 't5-site'
const TINY = process.env.GUIDE_PROJECT_SESSION ?? 'session-10686abd-2403-466b-9fde-c0ee9059eb31'

const tab = (name) => (p) => p.getByRole('tab', { name, exact: true }).first()
const inspector = (p) => p.getByRole('complementary', { name: 'Record details' })
/** A tool row whose tool call made LayerFS calls. */
const toolRows = (p) => p.locator('[data-row^="r:"]').filter({ has: p.locator('[class*=opCount]') })
/** The checkpoint row of turn 2. */
const checkpoint = (p) => p.locator('[data-row^="c:"]').filter({ hasText: 'dsh turn 2' }).first()

/** Open a conversation on one of its tabs. */
async function open(page, h, id, name, ready) {
  await h.session(id)
  await page.getByRole('tab', { name, exact: true }).first().waitFor({ timeout: 20000 })
  await h.tab(name)
  if (ready) await ready()
  await h.wait(1500)
}

/** The small session's Trajectory with turn 1 folded (its skill row shows a local path). */
async function trajectory(page, h) {
  await open(page, h, SESSION, 'Trajectory', () => h.see('Turn checkpoint'))
  const first = page.getByRole('button', { name: /^Turn 1\b/ })
  if ((await first.getAttribute('aria-expanded')) === 'true') await first.click()
  await h.wait(600)
}

/** The sidebar in its LayerFS projects view, the small session's project open. */
async function sidebar(page, h) {
  await h.session(SESSION)
  // the sidebar stays folded after Center folded it: open it
  const opener = page.getByRole('button', { name: 'Open sidebar', exact: true })
  if (await opener.first().isVisible().catch(() => false)) { await opener.first().click(); await h.wait(600) }
  const toggle = page.getByRole('button', { name: 'Show LayerFS projects' })
  if (await toggle.count()) await toggle.first().click()
  await h.wait(1200)
  const folder = page.getByRole('button', { name: `Toggle conversations in ${PROJECT}` })
  if ((await folder.getAttribute('aria-expanded')) !== 'true') await folder.click()
  await h.wait(1000)
}
const sessionRow = (p) => p.locator('[data-open-session]').filter({ hasText: TITLE }).first()
const sidebarColumn = (p) => p.locator('[class*=sidebarCol]').first()

export default [
  {
    file: 'conversation-overview',
    run: trajectory,
    callouts: [
      (p) => p.locator('[data-slot="conversation.session.header.actions"]').getByText('LayerFS', { exact: true }),
      tab('Trajectory'), tab('Files'), tab('History'), tab('Workspaces'), tab('Stats'),
    ],
  },
  {
    file: 'conversation-trajectory',
    run: trajectory,
    callouts: [
      (p) => p.getByRole('toolbar', { name: 'Trajectory toolbar' }).getByRole('button', { name: /(Collapse|Expand) turns/ }),
      (p) => p.getByRole('toolbar', { name: 'Trajectory toolbar' }).getByRole('button', { name: /LayerFS calls$/ }),
      (p) => p.getByRole('checkbox', { name: 'Only LayerFS writes' }),
      (p) => p.locator('[class*=timelineToggle] [class*=counts]').first(),
      (p) => p.getByRole('searchbox', { name: 'Search trajectory' }),
      (p) => p.locator('[class*=timelineBlock]').first(),
      (p) => p.getByRole('button', { name: /^Turn 2\b/ }),
      (p) => toolRows(p).first().locator('[class*=opCount]'),
      (p) => p.locator('[class*=opRow]').filter({ hasText: 'file write' }).first(),
      (p) => p.locator('[class*=opRow]').filter({ hasText: 'file write' }).first().locator('button[class*=version]'),
      (p) => p.locator('[class*=opRow]').filter({ hasText: 'Refused: NotFound' }).first().getByText('Refused: NotFound'),
    ],
  },
  {
    file: 'conversation-trajectory-inspector',
    run: async (page, h) => {
      await trajectory(page, h)
      // the tool call whose LayerFS calls include a refusal: its call lines are rows `r:<seq>:<receipt>`
      const line = await page.locator('[data-row^="r:"]').filter({ hasText: 'Refused: NotFound' }).first().getAttribute('data-row')
      const seq = line.split(':')[1]
      await page.locator(`[data-row="r:${seq}"] [class*=rowMain]`).first().click()
      await h.wait(800)
      await inspector(page).getByRole('tab', { name: 'LayerFS', exact: true }).click()
      await h.wait(800)
    },
    callouts: [
      (p) => inspector(p).locator('header'),
      (p) => inspector(p).getByRole('tablist'),
      (p) => inspector(p).getByRole('tabpanel'),
      (p) => inspector(p).getByRole('button', { name: 'Open in Logs' }).first(),
    ],
  },
  {
    file: 'conversation-checkpoint',
    run: async (page, h) => {
      await trajectory(page, h)
      await checkpoint(page).scrollIntoViewIfNeeded()
      await checkpoint(page).locator('[class*=rowMain]').first().click()
      await inspector(page).locator('[data-checkpoint-actions]').waitFor({ timeout: 10000 })
      await h.wait(800)
    },
    callouts: [
      (p) => checkpoint(p).locator('button[class*=version]').first(),
      (p) => inspector(p).locator('button[class*=version]').first(),
      (p) => inspector(p).locator('button').filter({ hasText: /^Open in History$/ }),
      (p) => inspector(p).locator('[data-checkpoint-fork]'),
      (p) => inspector(p).locator('[data-checkpoint-restore]'),
    ],
  },
  {
    // the confirm only: Escape closes it after the shot; Restore files is never pressed
    file: 'conversation-restore',
    run: async (page, h) => {
      await trajectory(page, h)
      await checkpoint(page).scrollIntoViewIfNeeded()
      await checkpoint(page).locator('[class*=rowMain]').first().click()
      await inspector(page).locator('[data-checkpoint-restore]').click()
      await page.getByRole('dialog', { name: /^Restore files to/ }).waitFor({ timeout: 10000 })
      await h.wait(600)
    },
    clip: (p) => p.getByRole('dialog', { name: /^Restore files to/ }),
  },
  {
    file: 'conversation-files',
    run: async (page, h) => open(page, h, TINY, 'Files', () => h.see('This session’s branch')),
    callouts: [
      (p) => p.getByText('This session’s branch').first(),
      (p) => p.getByText(/^(Workspace saved|\d+ unsaved in the workspace)$/).first(),
      (p) => p.getByRole('complementary', { name: 'Files' }).getByRole('button', { name: 'Branch' }),
    ],
  },
  {
    file: 'conversation-history',
    run: async (page, h) => open(page, h, TINY, 'History', () => page.getByRole('button', { name: /^Open the .* branch$/ }).first().waitFor({ timeout: 30000 })),
  },
  {
    file: 'conversation-sandbox',
    run: async (page, h) => open(page, h, TINY, 'Workspaces', async () => {
      await page.locator('[data-mounts]').first().waitFor({ timeout: 30000 })
      const item = page.locator(`[data-ws-item="${CHAT_WS}"]`)
      await item.waitFor({ timeout: 30000 }).catch(() => { throw new Error(`no Workspace ${CHAT_WS} mounts tiny-site (make the fixture, see the note at the top)`) })
      await item.click()
      // the transcript's earlier calls load after the list: let them land
      await page.getByText('Loading earlier calls').waitFor({ state: 'hidden', timeout: 30000 }).catch(() => {})
    }),
    callouts: [
      (p) => p.getByRole('navigation', { name: 'Workspaces' }).getByText('Workspaces', { exact: true }),
      (p) => p.locator(`[data-place="${SB}"] [data-place-head]`),
      (p) => p.locator(`[data-ws-item="${CHAT_WS}"]`),
      // the chosen Workspace is the Sandbox page's pane (TerminalPane): its strip, then its terminal
      (p) => p.locator(`[data-mounts] [data-ws-strip="${CHAT_WS}"]`),
      (p) => p.locator(`[data-mounts] [data-ws-pane="${CHAT_WS}"] [role=log]`),
      (p) => p.getByRole('button', { name: 'Mount a Workspace' }).first(),
    ],
  },
  {
    file: 'conversation-stats',
    run: async (page, h) => open(page, h, TINY, 'Stats', () => h.see('Saves')),
  },
  {
    file: 'conversation-marker',
    run: sidebar,
    callouts: [
      (p) => p.getByRole('button', { name: 'Show DSH workspaces' }).first(),
      (p) => p.getByRole('button', { name: `Toggle conversations in ${PROJECT}` }),
      (p) => sessionRow(p),
    ],
    clip: sidebarColumn,
    pad: 0,
  },
  {
    // the row's ⋯ menu (also a right-click on the row); Escape closes it after the shot
    file: 'conversation-session-menu',
    run: async (page, h) => {
      await sidebar(page, h)
      await sessionRow(page).hover()
      await h.wait(400)
      await page.getByRole('button', { name: `More actions for ${TITLE}` }).click()
      await page.getByRole('menu').waitFor({ timeout: 10000 })
      await h.wait(500)
    },
    callouts: [
      (p) => p.getByRole('menuitem', { name: 'Rename…' }),
      (p) => p.getByRole('menuitem', { name: 'Fork', exact: true }),
      (p) => p.getByRole('menuitem', { name: 'Show LayerFS calls' }),
      (p) => p.getByRole('menuitem', { name: 'Delete…' }),
    ],
    clip: sidebarColumn,
    pad: 0,
  },
  {
    // the confirm only: Escape closes it after the shot; Delete conversation is never pressed
    file: 'conversation-session-delete',
    run: async (page, h) => {
      await sidebar(page, h)
      await sessionRow(page).hover()
      await h.wait(400)
      await page.getByRole('button', { name: `More actions for ${TITLE}` }).click()
      await page.getByRole('menuitem', { name: 'Delete…' }).click()
      await page.getByRole('dialog', { name: `Delete ${TITLE}?` }).waitFor({ timeout: 10000 })
      await h.wait(600)
    },
    clip: (p) => p.getByRole('dialog', { name: `Delete ${TITLE}?` }),
  },
  {
    // 390x844: Filters replaces the toolbar and the timeline starts folded to its header
    file: 'conversation-phone', size: '390x844',
    run: async (page, h) => {
      await h.session(SESSION)
      await page.getByRole('tab', { name: 'Trajectory', exact: true }).first().waitFor({ timeout: 20000 })
      await page.getByRole('tab', { name: 'Trajectory', exact: true }).first().click()
      await h.wait(2500)
      const first = page.getByRole('button', { name: /^Turn 1\b/ })
      if ((await first.getAttribute('aria-expanded')) === 'true') await first.click()
      await h.wait(800)
    },
  },
]
