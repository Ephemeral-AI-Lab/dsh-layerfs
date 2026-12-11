// Shots for docs/guide/tutorials 01 and 02: the tutorial run's project session (tutorial/tiny-site),
// its subagents, its Branches (try-toc, the reader's my-edit), the New project and Mount a Workspace
// dialogs as a reader fills them in, and Logs.
// Read only: nothing here sends a message, starts a session, runs a command, mounts, commits or saves;
// every dialog is closed with Cancel. Two shots need more:
// - t1-03-new-session places DSH's blank New Session draft in tiny-site (`sessions.choose`; nothing is
//   sent); the next shot in this list (t1-04) puts the draft back on No project, so take them together.
// - t1-04-workspaces-live: the run's Sandbox is gone, so its two subagent Workspaces are re-created in a
//   throwaway Sandbox T1_SANDBOX (default gj-ssg-tiny, shown under the run's name ssg-tiny):
//   `layerfs sandbox create gj-ssg-tiny --machine docker`, then for w-cli and w-render
//   `layerfs workspace mount tutorial/tiny-site dsh.10686abd2403466b9fdec0ee9059eb31 --sandbox gj-ssg-tiny --name <w>`;
//   in w-render's prompt (the session's Workspaces tab or docker's) run `ls -a && command -v python3 && python3 -V`.
//   Shoot, then unmount both with `--discard` and `layerfs sandbox remove gj-ssg-tiny`.
//   DSH_LAYERFS_DEV_DIR=<dir with url.txt> node tools/guide/shoot.mjs tools/guide/shots/tutorials.mjs --out docs/guide/tutorials/img
const SESSION = process.env.TUTORIAL_SESSION ?? 'session-10686abd-2403-466b-9fde-c0ee9059eb31'
const SHORT = SESSION.replace(/^session-/, '').slice(0, 8)
const T1_SB = process.env.T1_SANDBOX ?? 'gj-ssg-tiny'
const T1_AS = 'ssg-tiny'
const chip = (p) => p.getByRole('button', { name: /^LayerFS project:/ })
let draftPlaced = false

/** DSH's New Session draft (the sidebar in its DSH view, where New Session is). */
async function draft(page, h) {
  await h.dismiss()
  const dsh = page.getByRole('button', { name: 'Show DSH workspaces' })
  if (await dsh.first().isVisible().catch(() => false)) { await dsh.first().click(); await h.wait(1200) }
  await page.getByRole('button', { name: 'New Session' }).first().click()
  await chip(page).waitFor({ timeout: 15000 })
  await h.wait(1000)
}
/** Put the draft in `project` (a name), or back on No project (null). */
async function placeDraft(page, h, project) {
  await draft(page, h)
  await chip(page).click()
  const menu = page.getByRole('menu').last()
  await menu.waitFor()
  if (project) await menu.getByRole('menuitem').filter({ has: page.getByText(project, { exact: true }) }).first().click()
  else await menu.getByRole('menuitem', { name: 'No project' }).click()
  await page.getByRole('button', { name: `LayerFS project: ${project ?? 'No project'}` }).waitFor({ timeout: 20000 })
  await h.wait(1500)
}
/** Undo t1-03: the shared blank draft goes back to No project. */
async function unplaceDraft(page, h) {
  if (!draftPlaced) return
  await placeDraft(page, h, null)
  draftPlaced = false
}

/** Open the tutorial conversation on one of its tabs. */
async function open(page, h, tab, ready) {
  await h.session(SESSION)
  await page.getByRole('tab', { name: tab, exact: true }).first().waitFor({ timeout: 20000 })
  await h.tab(tab)
  if (ready) await ready()
  await h.wait(1500)
  // no stray hover tip from the last click
  await page.mouse.move(2, 600)
}

/** The DSH sidebar in its LayerFS view (Projects). */
async function projects(page, h) {
  await h.dismiss()
  const lfs = page.getByRole('button', { name: 'Show LayerFS projects' })
  if (await lfs.isVisible().catch(() => false)) { await lfs.click(); await h.wait(1500) }
  await page.getByRole('region', { name: 'LayerFS Projects' }).waitFor({ timeout: 15000 })
}

/**
 * The sidebar's + › New project, filled in as the tutorial says. The tutorial's names exist now
 * (the run made them), so the dialog's "already exists" lines are hidden for the picture; nothing is created.
 */
async function newProject(page, h, { name, store, newStore, machine }) {
  await h.session(SESSION)
  await projects(page, h)
  await page.getByRole('button', { name: 'New session or project' }).first().click()
  await page.getByRole('menuitem', { name: 'New project' }).click()
  const d = page.getByRole('dialog', { name: 'New project' })
  await d.getByRole('textbox', { name: 'Name', exact: true }).fill(name)
  if (newStore) {
    await d.getByRole('radio', { name: 'New SQLite Store' }).click()
    await d.getByRole('textbox', { name: 'Store name' }).fill(newStore)
  } else await d.getByRole('radio', { name: new RegExp(`^${store} `) }).click()
  await d.getByRole('radio', { name: new RegExp(`^${machine} `) }).click()
  await h.wait(1500)
  await d.evaluate((el) => {
    for (const n of el.querySelectorAll('*')) {
      if (n.children.length === 0 && /\b(exists|already has a project)\b/.test(n.textContent ?? '')) n.style.visibility = 'hidden'
    }
  })
  await page.mouse.move(2, 600)
}

/** The chat's Workspaces tab › Mount a Workspace (the dialog stays open; the runner's Escape closes it). */
async function mountDialog(page, h) {
  await h.dismiss()
  await open(page, h, 'Workspaces')
  await page.getByRole('button', { name: 'Mount a Workspace' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Mount a Workspace' })
  await dialog.getByRole('radiogroup', { name: 'Sandbox' }).waitFor({ timeout: 30000 })
  return dialog
}

/** Center's Logs page with the tutorial session's calls only (its calls are a day old: load older ones). */
async function logs(page, h) {
  await h.home()
  await page.getByRole('group', { name: 'Logs, Settings and Refresh' }).getByRole('button', { name: 'Logs', exact: true }).click()
  await page.getByRole('table', { name: 'Calls' }).waitFor({ timeout: 20000 })
  await page.getByRole('navigation', { name: 'Callers' }).getByRole('button', { name: new RegExp(`^${SHORT}`) }).first().click()
  await h.wait(2000)
  for (let i = 0; i < 20; i++) {
    if (await page.getByRole('table', { name: 'Calls' }).getByRole('row').count() > 12) break
    const more = page.getByRole('button', { name: 'Load older calls' })
    if (!(await more.isVisible().catch(() => false))) break
    await more.click()
    await h.wait(2500)
  }
  await h.wait(1500)
  await page.mouse.move(2, 600)
}

export default [
  // Tutorial 1
  // the sidebar's Projects + menu, New project under the mouse (closed unpicked)
  { file: 't1-01-new-menu', size: '1100x700', run: async (page, h) => {
    await h.session(SESSION)
    await projects(page, h)
    await page.getByRole('button', { name: 'New session or project' }).first().click()
    await page.getByRole('menuitem', { name: 'New project' }).hover()
    await h.wait(600)
  } },
  // New project: tiny-site, a new SQLite Store tutorial, the docker machine (cancelled)
  { file: 't1-02-new-project', run: async (page, h) => newProject(page, h, { name: 'tiny-site', newStore: 'tutorial', machine: 'docker' }),
    clip: (p) => p.getByRole('dialog', { name: 'New project' }), pad: 16 },
  // New Session placed in tiny-site: the LayerFS preset, the Scratch folder (never sent; undone by the next shot)
  { file: 't1-03-new-session', run: async (page, h) => {
    draftPlaced = true
    await placeDraft(page, h, 'tiny-site')
    await page.mouse.move(2, 600)
  } },
  // the session's Workspaces tab with w-render chosen (re-created, see the note at the top)
  { file: 't1-04-workspaces-live', run: async (page, h) => {
    await unplaceDraft(page, h)
    await open(page, h, 'Workspaces', async () => {
      const item = page.locator(`[data-ws-item="${T1_SB}:w-render"]`)
      await item.waitFor({ timeout: 30000 }).catch(() => { throw new Error(`no Workspace ${T1_SB}:w-render (make it, see the note at the top)`) })
      await item.click()
      await page.getByText('Loading earlier calls').waitFor({ state: 'hidden', timeout: 30000 }).catch(() => {})
    })
    // the Sandbox under the run's name
    await page.locator('[data-mounts]').first().evaluate((el, [from, to]) => {
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      for (let n = w.nextNode(); n; n = w.nextNode()) if (n.nodeValue.includes(from)) n.nodeValue = n.nodeValue.split(from).join(to)
    }, [T1_SB, T1_AS])
  } },

  // Tutorial 2
  { file: 't2-subagents', run: async (page, h) => { await unplaceDraft(page, h); await open(page, h, 'Chat', async () => {
    await page.getByRole('button', { name: /subagents$/ }).first().click()
    await page.getByText('w-parser: parser module and tests').first().waitFor({ timeout: 10000 })
  }) } },
  { file: 't2-trajectory', run: async (page, h) => open(page, h, 'Trajectory') },
  { file: 't2-files', run: async (page, h) => open(page, h, 'Files') },
  // a file's History with other Branches: site/index.html as try-toc changed it
  { file: 't2-file-history-pane', run: async (page, h) => open(page, h, 'Files', async () => {
    await page.getByRole('treeitem', { name: /^site/ }).first().click({ timeout: 20000 })
    await page.getByRole('treeitem', { name: /index\.html/ }).first().click({ timeout: 20000 })
    await h.wait(1500)
    await page.getByRole('tab', { name: 'History', exact: true }).last().click()
    await h.wait(2500)
    const other = page.getByRole('checkbox', { name: 'Include other branches' })
    if (!(await other.isChecked().catch(() => true))) { await other.check(); await h.wait(3000) }
  }) },
  { file: 't2-history', run: async (page, h) => open(page, h, 'History') },
  // Mount a Workspace › New Sandbox…: the reader's Sandbox `review` (cancelled)
  { file: 't2-new-sandbox', run: async (page, h) => {
    const mount = await mountDialog(page, h)
    await mount.getByRole('button', { name: 'New Sandbox…' }).click()
    const d = page.getByRole('dialog', { name: 'New Sandbox' })
    await d.getByRole('textbox', { name: 'Name' }).fill('review')
    await d.getByRole('button', { name: 'Create' }).and(page.locator(':enabled')).waitFor({ timeout: 30000 })
    await h.wait(800)
  }, clip: (p) => p.getByRole('dialog', { name: 'New Sandbox' }), pad: 16 },
  // Mount a Workspace with a Sandbox chosen: What to mount, forking my-edit from the session Branch (cancelled)
  { file: 't2-mount-workspace', run: async (page, h) => {
    const d = await mountDialog(page, h)
    await d.getByRole('radiogroup', { name: 'Sandbox' }).getByText('work', { exact: true }).click()
    await d.getByRole('textbox', { name: 'New Branch name' }).waitFor({ timeout: 30000 })
    await d.getByRole('tab', { name: 'Fork a new Branch' }).click()
    await d.getByRole('textbox', { name: 'New Branch name' }).fill('my-edit')
    await h.wait(1200)
    // the dialog scrolls: bring What to mount into view whole
    await d.getByRole('region', { name: 'What to mount' }).evaluate((el) => el.scrollIntoView({ block: 'start' }))
    await page.mouse.move(2, 600)
    await h.wait(500)
  }, clip: (p) => p.getByRole('dialog', { name: 'Mount a Workspace' }).getByRole('region', { name: 'What to mount' }), pad: 16 },
  // the reader's Commit on my-edit, open in History
  { file: 't2-my-edit', run: async (page, h) => open(page, h, 'History', async () => {
    await page.getByRole('button', { name: 'Open the my-edit branch' }).first().click({ timeout: 20000 })
    await h.wait(2500)
  }) },
  { file: 't2-logs', run: logs },
  // the agent's answer after the publish, with the Layer on main
  { file: 't2-publish', run: async (page, h) => open(page, h, 'Chat', async () => {
    await page.getByText(/^Published Layer on/).first().scrollIntoViewIfNeeded({ timeout: 20000 })
    await page.mouse.move(800, 400)
    await page.mouse.wheel(0, -120)
  }) },
  { file: 't2-stats', run: async (page, h) => open(page, h, 'Stats') },
]
