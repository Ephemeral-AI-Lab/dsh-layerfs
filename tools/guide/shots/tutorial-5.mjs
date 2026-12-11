// Shots for docs/guide/tutorials/05-parallel.md: project tutorial/t5-site, its session `t5 greet`,
// the fork `t5 fork: command line`, and Branches t5-a and t5-b.
// Read only: nothing here sends a message, forks, restores, mounts, commits or deletes. Menus are
// closed unpicked, and dialogs (New project, New Sandbox, Mount a Workspace, Restore, Commit, Delete
// Sandbox) are cancelled.
// The run's Sandbox t5-sb is gone, so t5-06, t5-07, t5-08 and t5-11 are taken on a throwaway Sandbox
// T5_SANDBOX (default gj-t5, shown under the tutorial's name t5-sb) holding the run's Branches t5-a and
// t5-b, each state made by hand and the shots taken with --only:
//   `layerfs sandbox create gj-t5 --machine docker`; `layerfs workspace mount tutorial/t5-site t5-a
//   --sandbox gj-t5`, the same for t5-b; in each prompt on docker's Workspaces tab the tutorial's line
//   (t5-a: the printf of README.md; t5-b: the sed and the tests). Both Branches hold those changes
//   committed, so the lines change nothing: shoot t5-06.
//   One more line in each, at the prompts: t5-a `echo 'Run the tests with python3 -B -m unittest.' >>
//   README.md`, t5-b `sed -i 's/^"""Minimal greeting helper."""$/"""Minimal greeting helper: says Hi."""/'
//   greet.py`: shoot t5-07 and t5-08.
//   `layerfs workspace unmount gj-t5:t5-a --discard`, the same for t5-b: shoot t5-11, then
//   `layerfs sandbox remove gj-t5`. The Branches are kept.
//   DSH_LAYERFS_DEV_DIR=<dir with url.txt> node tools/guide/shoot.mjs tools/guide/shots/tutorial-5.mjs --out docs/guide/tutorials/img
const SESSION = process.env.T5_SESSION ?? 'session-ee46ee06-44a6-43ea-8d58-e2b203560a61'
const FORK = process.env.T5_FORK ?? 'session-b381426e-0ec2-49ac-95fb-19d30456c44c'
const SB = process.env.T5_SANDBOX ?? 'gj-t5'
const SB_AS = 't5-sb'
const item = (page, ws) => page.locator(`[data-ws-item="${SB}:${ws}"]`)
const pane = (page, ws) => page.locator(`[data-ws-pane="${SB}:${ws}"]`)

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

/** `t5 greet`'s Trajectory with turn `n`'s Turn checkpoint open in the inspector. */
async function checkpoint(page, h, n) {
  await h.session(SESSION)
  await sidebar(page, h)
  await h.tab('Trajectory')
  await page.getByRole('button', { name: new RegExp(`^CHECKPOINT Turn checkpoint dsh turn ${n}\\b`) }).first().click({ timeout: 20000 })
  await page.locator('[data-checkpoint-fork]').first().waitFor({ timeout: 15000 })
  await h.wait(1500)
  await page.mouse.move(2, 600)
}

/** docker's machine page, Workspaces tab. */
async function docker(page, h) {
  await h.jump('docker')
  await page.getByRole('tab', { name: /^Workspaces/ }).first().click()
  await h.wait(1500)
}

/** The throwaway Sandbox shown under the tutorial's name, in `root` (default the whole page). */
async function asT5sb(page, root) {
  await (root ?? page.locator('body')).evaluate((el, [from, to]) => {
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    for (let n = w.nextNode(); n; n = w.nextNode()) if (n.nodeValue.includes(from)) n.nodeValue = n.nodeValue.split(from).join(to)
  }, [SB, SB_AS])
}

/** docker › Workspaces in Split, t5-b and then t5-a chosen, each pane on view `view`. */
async function split(page, h, view) {
  await docker(page, h)
  await item(page, 't5-b').waitFor({ timeout: 30000 }).catch(() => { throw new Error(`no Workspace ${SB}:t5-b on docker (make it, see the note at the top)`) })
  const nav = page.getByRole('navigation', { name: 'Workspaces' })
  // from Single: one pane, then Split adds the second
  const single = nav.getByRole('button', { name: 'Single' })
  if ((await single.getAttribute('aria-pressed')) !== 'true') { await single.click(); await h.wait(800) }
  await item(page, 't5-b').click(); await h.wait(2000)
  await nav.getByRole('button', { name: 'Split' }).click(); await h.wait(800)
  await item(page, 't5-a').click(); await h.wait(2500)
  await page.locator('[data-split="2"]').waitFor()
  for (const ws of ['t5-b', 't5-a']) {
    await pane(page, ws).locator(`[data-ws-tab="${view}"]`).click(); await h.wait(1500)
    if (view === 'changes') { await pane(page, ws).locator('[data-ws-change]').first().click(); await h.wait(2000) }
  }
  await item(page, 't5-b').scrollIntoViewIfNeeded()
  await asT5sb(page)
  await page.mouse.move(2, 600)
  await h.wait(800)
}

export default [
  // New project: t5-site in Store tutorial on docker (cancelled; the "already has a project" line,
  // there because the run made t5-site, is hidden for the picture)
  { file: 't5-01-new-project', run: async (page, h) => {
    await h.session(SESSION)
    await sidebar(page, h)
    await page.getByRole('button', { name: 'New session or project' }).first().click()
    await page.getByRole('menuitem', { name: 'New project' }).click()
    const d = page.getByRole('dialog', { name: 'New project' })
    await d.getByRole('textbox', { name: 'Name', exact: true }).fill('t5-site')
    await d.getByRole('radio', { name: /^tutorial / }).click()
    await d.getByRole('radio', { name: /^docker / }).click()
    await h.wait(1500)
    await d.evaluate((el) => {
      for (const n of el.querySelectorAll('*')) {
        if (n.children.length === 0 && /\balready has a project\b/.test(n.textContent ?? '')) n.style.display = 'none'
      }
    })
    await page.mouse.move(2, 600)
  }, clip: (p) => p.getByRole('dialog', { name: 'New project' }), pad: 16 },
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
  // Trajectory: turn 2's Turn checkpoint in the inspector, with Fork from here and Restore to here (not pressed)
  { file: 't5-03b-checkpoint', run: async (page, h) => checkpoint(page, h, 2),
    callouts: [(p) => p.locator('[data-checkpoint-fork]'), (p) => p.locator('[data-checkpoint-restore]')] },
  // Restore to here's question (cancelled)
  { file: 't5-03c-restore', run: async (page, h) => {
    await checkpoint(page, h, 2)
    await page.locator('[data-checkpoint-restore]').first().click()
    await page.getByRole('dialog', { name: /^Restore files to turn 2/ }).waitFor({ timeout: 10000 })
    await h.wait(800)
  }, clip: (p) => p.getByRole('dialog', { name: /^Restore files to turn 2/ }), pad: 16 },
  // docker › Add › New Sandbox, named t5-sb (cancelled)
  { file: 't5-04-new-sandbox', run: async (page, h) => {
    await docker(page, h)
    await page.locator('header[aria-label="Home navigation"]').getByRole('button', { name: 'Add', exact: true }).click()
    await page.getByRole('menuitem', { name: 'New Sandbox' }).click()
    const d = page.getByRole('dialog', { name: 'New Sandbox' })
    await d.getByRole('textbox', { name: 'Name' }).fill('t5-sb')
    await d.getByRole('button', { name: 'Create' }).and(page.locator(':enabled')).waitFor({ timeout: 30000 })
    await h.wait(800)
  }, clip: (p) => p.getByRole('dialog', { name: 'New Sandbox' }), pad: 16 },
  // docker › Mount a Workspace: What to mount, forking t5-a from the Branch of t5 greet (cancelled)
  { file: 't5-05-mount-t5-a', run: async (page, h) => {
    await docker(page, h)
    await page.getByRole('tabpanel').getByRole('button', { name: 'Mount a Workspace' }).first().click()
    const d = page.getByRole('dialog', { name: 'Mount a Workspace' })
    await d.getByRole('radiogroup', { name: 'Sandbox' }).getByText('work', { exact: true }).click()
    await d.getByRole('button', { name: 'Project' }).click()
    await page.getByRole('menuitem', { name: 't5-site' }).first().click()
    await d.getByRole('button', { name: 'Branch' }).and(page.locator(':enabled')).click({ timeout: 20000 })
    // session Branches fold under "Session branches (n)"; they are named by their chat's title
    await page.getByRole('menuitem', { name: /^Session branches/ }).first().click()
    await h.wait(600)
    await page.getByRole('menuitem', { name: /t5 greet/ }).first().click()
    await d.getByRole('tab', { name: 'Fork a new Branch' }).click()
    await d.getByRole('textbox', { name: 'New Branch name' }).fill('t5-a')
    await h.wait(1500)
    // the dialog scrolls: bring What to mount into view whole
    await d.getByRole('region', { name: 'What to mount' }).evaluate((el) => el.scrollIntoView({ block: 'start' }))
    await page.mouse.move(2, 600)
    await h.wait(500)
  }, clip: (p) => p.getByRole('dialog', { name: 'Mount a Workspace' }).getByRole('region', { name: 'What to mount' }), pad: 16 },
  // Split: t5-b ran the tests, t5-a wrote its README (see the note at the top for the state)
  { file: 't5-06-split-terminals', run: async (page, h) => split(page, h, 'terminal') },
  // Split on Changes: one more line in each (t5-07, t5-08 state)
  { file: 't5-07-split-changes', run: async (page, h) => split(page, h, 'changes') },
  // t5-a's Commit with the tutorial's message (cancelled)
  { file: 't5-08-commit', run: async (page, h) => {
    await docker(page, h)
    const nav = page.getByRole('navigation', { name: 'Workspaces' })
    const single = nav.getByRole('button', { name: 'Single' })
    if ((await single.getAttribute('aria-pressed')) !== 'true') { await single.click(); await h.wait(800) }
    await item(page, 't5-a').click(); await h.wait(2500)
    await pane(page, 't5-a').locator('[data-ws-commit="changes"]').click()
    const d = page.getByRole('dialog').last()
    await d.getByText(/^Commit /).first().waitFor()
    await d.getByRole('textbox').first().fill('Add a README')
    await h.wait(800)
  }, clip: (p) => p.getByRole('dialog').last(), pad: 16 },
  // the empty Sandbox's ⋯ › Delete: nothing is lost (cancelled; t5-11 state)
  { file: 't5-11-delete-sandbox', run: async (page, h) => {
    await docker(page, h)
    const head = page.locator(`[data-place="${SB}"] [data-place-head]`)
    await head.waitFor({ timeout: 30000 })
    await head.scrollIntoViewIfNeeded()
    await head.hover()
    await head.getByRole('button', { name: /^More for / }).click(); await h.wait(600)
    await page.getByRole('menuitem', { name: 'Delete', exact: true }).click()
    const d = page.getByRole('dialog').last()
    await d.getByText(/^Delete Sandbox /).first().waitFor()
    // with its Workspaces unmounted (the tutorial's order) it says nothing will be lost
    await d.getByText(/nothing will be lost/).first().waitFor({ timeout: 15000 }).catch(() => {})
    await asT5sb(page, d)
    await h.wait(800)
  }, clip: (p) => p.getByRole('dialog').last(), pad: 16 },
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
