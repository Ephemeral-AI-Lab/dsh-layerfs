// Shots for docs/guide/tutorials/05-parallel.md: project tutorial/t5-site, its session `t5 greet`,
// the fork `t5 fork: command line`, and Branches t5-a and t5-b.
// Read only: nothing here sends a message, forks, mounts, commits or deletes (menus are closed unpicked).
// The other t5 images were taken once during the recorded run (2026-12-11), because what they
// show is gone or would be made again: t5-01-new-project, t5-04-new-sandbox, t5-05-mount-t5-a,
// t5-06-split-terminals, t5-07-split-changes, t5-08-commit and t5-11-delete-sandbox.
//   DSH_LAYERFS_DEV_DIR=<dir with url.txt> node tools/guide/shoot.mjs tools/guide/shots/tutorial-5.mjs --out docs/guide/tutorials/img
const SESSION = process.env.T5_SESSION ?? 'session-ee46ee06-44a6-43ea-8d58-e2b203560a61'
const FORK = process.env.T5_FORK ?? 'session-b381426e-0ec2-49ac-95fb-19d30456c44c'

/** The DSH sidebar in LayerFS view, with t5-site's conversations unfolded. */
async function sidebar(page, h) {
  await h.dismiss()
  const lfs = page.getByRole('button', { name: 'Show LayerFS projects' })
  if (await lfs.isVisible().catch(() => false)) { await lfs.click(); await h.wait(1500) }
  const list = page.getByRole('region', { name: 'LayerFS Projects' })
  const row = list.getByText('t5 greet', { exact: true })
  if (!(await row.first().isVisible().catch(() => false))) {
    await list.getByRole('button', { name: 'Toggle conversations in t5-site' }).first().click()
    await row.first().waitFor({ timeout: 15000 })
  }
  return row.first()
}

/** The project page's History tab with Branch `name` selected (its newest Commit in the inspector). */
async function history(page, h, name) {
  await h.jump('t5-site')
  await h.tab('History')
  await page.getByRole('button', { name: `Open the ${name} branch` }).first().click({ timeout: 20000 })
  await h.wait(2500)
  await page.mouse.move(2, 600)
}

export default [
  // the sidebar: the session row's ⋯ menu, with Fork (closed unpicked)
  { file: 't5-02-row-fork', size: '1100x700', run: async (page, h) => {
    await h.session(SESSION)
    const row = await sidebar(page, h)
    await row.hover()
    await h.wait(400)
    await page.getByRole('button', { name: 'More actions for t5 greet' }).first().click()
    await page.getByRole('menuitem', { name: 'Fork' }).waitFor({ timeout: 10000 })
    await page.getByRole('menuitem', { name: 'Fork' }).hover()
    await h.wait(600)
  } },
  // the fork's Files tab: greet.py as the fork's turn left it (Session b381426)
  { file: 't5-03-fork-files', run: async (page, h) => {
    await h.session(FORK)
    await sidebar(page, h)
    await h.tab('Files')
    await page.getByRole('treeitem', { name: /greet\.py/ }).first().click({ timeout: 20000 }).catch(async () => {
      await page.getByText('greet.py', { exact: true }).first().click()
    })
    await h.wait(2500)
    await page.mouse.move(2, 600)
  } },
  // the project's History: every Branch, with t5-b's Commit open
  { file: 't5-09-history', run: async (page, h) => history(page, h, 't5-b') },
  // a changed file of that Commit, opened in Files on its History view
  { file: 't5-10-file-history', run: async (page, h) => {
    await history(page, h, 't5-b')
    await page.getByText('/greet.py', { exact: true }).first().click()
    await h.wait(2500)
    await page.getByRole('tab', { name: 'History', exact: true }).last().click()
    await h.wait(3000)
    await page.mouse.move(2, 600)
  } },
]
