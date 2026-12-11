// Shots for docs/guide/README.md: the whole window, once on Center's Home and once on a project conversation.
// Read only. The conversation is tutorial 1's team session (project tutorial/tiny-site) on 3080;
// README_SESSION picks another project session.
const SESSION = process.env.README_SESSION ?? 'session-10686abd-2403-466b-9fde-c0ee9059eb31'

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
    callouts: [tab('Trajectory'), tab('Files'), tab('History'), tab('Workspaces'), tab('Stats')],
  },
]
