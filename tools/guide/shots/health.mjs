// Shots for docs/guide/health.md: where a doctor starts (Diagnose this host on Home › Machines) and
// Center's doctor bar with a doctor's answer. It runs one read-only doctor, the Store doctor of
// hostmode-demo (`store doctor --detail --full --progress -- hostmode-demo`, through its Check integrity);
// no fix is run.
const STORE = 'hostmode-demo'

const bar = (p) => p.locator('[data-doctor-outcome]').first()
const tabs = (p) => p.locator('[class*=HomeHero_tabList][role=tablist]')
const hero = (p) => p.locator('header[class*=HomeHero_hero]')

/** Close a doctor bar left from an earlier run, so the shot shows only its own. */
async function closeBar(page, h) {
  if (await bar(page).count()) { await bar(page).getByRole('button', { name: 'Close', exact: true }).click(); await h.wait(400) }
}

export default [
  {
    file: 'health-overview',
    run: async (page, h) => {
      await h.home()
      await closeBar(page, h)
      await tabs(page).getByRole('tab', { name: /^Machines\b/ }).click()
      await page.getByRole('tabpanel', { name: 'Machines' }).getByRole('table').waitFor({ timeout: 20000 })
      await h.wait(1500)
    },
    callouts: [
      (p) => p.getByRole('button', { name: 'Diagnose this host' }),
      (p) => hero(p).getByRole('group').getByRole('button', { name: 'Refresh', exact: true }),
    ],
  },
  {
    file: 'health-store',
    run: async (page, h) => {
      await h.jump(STORE, STORE)
      await page.locator(`[data-store-controls="${STORE}"]`).waitFor({ timeout: 20000 })
      await closeBar(page, h)
      await page.locator('[data-store-check]').click()
      await page.locator('[data-doctor-outcome="done"], [data-doctor-outcome="failed"]').first().waitFor({ timeout: 80000 })
      await h.wait(1000)
    },
    callouts: [
      (p) => bar(p),
      (p) => p.locator('[data-store-check]'),
    ],
  },
]
