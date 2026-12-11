// Shots for docs/guide/conversation.md: the guide fixture's session, bound by use to two projects
// (tools/guide/fixture-session.mjs guide-notes/handbook demo-starter/bookshelf, renamed "Handbook notes").
// Read only: nothing here sends a message, forks, restores, renames or deletes. The Restore confirm is
// opened for its shot and closed with Escape; Fork is never pressed.
// GUIDE_SESSION: the fixture session's id. GUIDE_WORKSPACE: the Workspace it mounted (host:gn-notes).
// GUIDE_CHECKPOINT: the message of the checkpoint shot (the turn that wrote both projects).
const SESSION = process.env.GUIDE_SESSION ?? 'session-b695b5a6-f2f8-4db8-af63-3aa9085133d9'
const WS = process.env.GUIDE_WORKSPACE ?? 'host:gn-notes'
const CHECKPOINT = process.env.GUIDE_CHECKPOINT ?? 'dsh turn 7'
const TINY = SESSION

const tab = (name) => (p) => p.getByRole('tab', { name, exact: true }).first()
const inspector = (p) => p.getByRole('complementary', { name: 'Record details' })
/** A tool row whose tool call made LayerFS calls. */
const toolRows = (p) => p.locator('[data-row^="r:"]').filter({ has: p.locator('[class*=opCount]') })
/** The checkpoint row of the turn that wrote both projects. */
const checkpoint = (p) => p.locator('[data-row^="c:"]').filter({ hasText: CHECKPOINT }).first()
const picker = (p) => p.locator('[data-project-picker]').first()

/** Open a conversation on one of its tabs. */
async function open(page, h, id, name, ready) {
  await h.session(id)
  await page.getByRole('tab', { name, exact: true }).first().waitFor({ timeout: 20000 })
  await h.tab(name)
  if (ready) await ready()
  await h.wait(1500)
}

/** The session's Trajectory with every turn folded but the last (it wrote both projects). */
async function trajectory(page, h) {
  await open(page, h, SESSION, 'Trajectory', () => h.see('Turn checkpoint'))
  const all = page.getByRole('toolbar', { name: 'Trajectory toolbar' }).getByRole('button', { name: /(Collapse|Expand) turns/ })
  if (/Collapse/.test((await all.getAttribute('aria-label')) ?? await all.innerText())) await all.click()
  await h.wait(400)
  const turns = page.getByRole('button', { name: /^Turn \d+\b/ })
  const last = turns.last()
  if ((await last.getAttribute('aria-expanded')) !== 'true') await last.click()
  await h.wait(800)
}
const lastTurn = (p) => p.getByRole('button', { name: /^Turn \d+\b/ }).last()

export default [
  {
    file: 'conversation-overview',
    run: trajectory,
    callouts: [
      picker,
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
      lastTurn,
      (p) => toolRows(p).first().locator('[class*=opCount]'),
      (p) => p.locator('[class*=opRow]').filter({ hasText: 'file write' }).first().locator('[data-project-tag]'),
      (p) => p.locator('[class*=opRow]').filter({ hasText: 'file write' }).first(),
      (p) => p.locator('[class*=opRow]').filter({ hasText: 'file write' }).first().locator('button[class*=version]'),
    ],
  },
  {
    file: 'conversation-trajectory-inspector',
    run: async (page, h) => {
      // the last three turns open (the default): the refusal is in the turn before the last
      await open(page, h, SESSION, 'Trajectory', () => h.see('Turn checkpoint'))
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
      (p) => inspector(p).locator('[data-checkpoint-fork]').first(),
      (p) => inspector(p).locator('[data-checkpoint-restore]').first(),
    ],
  },
  {
    // the confirm only: Escape closes it after the shot; Restore files is never pressed
    file: 'conversation-restore',
    run: async (page, h) => {
      await trajectory(page, h)
      await checkpoint(page).scrollIntoViewIfNeeded()
      await checkpoint(page).locator('[class*=rowMain]').first().click()
      await inspector(page).locator('[data-checkpoint-restore]').first().click()
      await page.getByRole('dialog', { name: /^Restore / }).waitFor({ timeout: 10000 })
      await h.wait(600)
    },
    clip: (p) => p.getByRole('dialog', { name: /^Restore / }),
  },
  {
    file: 'conversation-files',
    run: async (page, h) => open(page, h, TINY, 'Files', () => page.getByRole('button', { name: 'Branch', exact: true }).first().waitFor({ timeout: 20000 })),
    callouts: [
      (p) => p.getByRole('button', { name: 'Branch', exact: true }).first(),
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
      const item = page.locator(`[data-ws-item="${WS}"]`)
      await item.waitFor({ timeout: 30000 }).catch(() => { throw new Error(`the session mounts no Workspace ${WS} (run the fixture, see the note at the top)`) })
      await item.click()
      // the transcript's earlier calls load after the list: let them land
      await page.getByText('Loading earlier calls').waitFor({ state: 'hidden', timeout: 30000 }).catch(() => {})
    }),
  },
  {
    file: 'conversation-stats',
    run: async (page, h) => open(page, h, TINY, 'Stats', () => h.see('Saves')),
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
