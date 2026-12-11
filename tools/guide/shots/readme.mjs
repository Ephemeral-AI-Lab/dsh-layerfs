// Shots for docs/guide/README.md: the whole window, once on Center's Home and once on a project conversation.
// Read only. The conversation is the guide fixture's session "Handbook notes", bound by use to
// guide-notes/handbook and demo-starter/bookshelf (tools/guide/fixture-session.mjs); README_SESSION picks another.
const SESSION = process.env.README_SESSION ?? 'session-b695b5a6-f2f8-4db8-af63-3aa9085133d9'

const bar = (p) => p.locator('header[aria-label="Home navigation"]')
const tab = (name) => (p) => p.getByRole('tab', { name, exact: true }).first()

export default [
  {
    file: 'readme-center',
    run: async (page, h) => {
      await h.home()
      await page.locator('[class*=HomeHero_tabList]').getByRole('tab', { name: /^Projects\b/ }).click()
      await page.getByRole('tabpanel', { name: 'Projects' }).getByRole('table').waitFor({ timeout: 20000 })
      await h.wait(2500)
    },
    callouts: [
      (p) => p.getByRole('navigation', { name: 'Global panels' }).getByRole('button', { name: 'LayerFS', exact: true }),
      (p) => bar(p),
      (p) => p.locator('[class*=HomeHero_tabList]'),
      (p) => p.locator('header[class*=HomeHero_hero]'),
      (p) => p.getByRole('tabpanel', { name: 'Projects' }).getByRole('table'),
    ],
  },
  {
    file: 'readme-conversation',
    run: async (page, h) => {
      await h.session(SESSION)
      await tab('Trajectory')(page).waitFor({ timeout: 20000 })
      await h.tab('Trajectory')
      await h.wait(2500)
    },
    callouts: [(p) => p.locator('[data-project-picker]').first(), tab('Trajectory'), tab('Files'), tab('History'), tab('Workspaces'), tab('Stats')],
  },
]
