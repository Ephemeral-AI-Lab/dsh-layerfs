// Shots for docs/guide/tutorials: the tutorial run's project session (tutorial/tiny-site),
// its subagents, the reader's Workspace `my-edit` (Sandbox `review`) on its Workspaces tab, and Logs.
// Read only: nothing here sends a message, runs a command, mounts, commits or saves.
//   DSH_LAYERFS_DEV_DIR=<dir with url.txt> node tools/guide/shoot.mjs tools/guide/shots/tutorials.mjs --out docs/guide/tutorials/img
const SESSION = process.env.TUTORIAL_SESSION ?? 'session-10686abd-2403-466b-9fde-c0ee9059eb31'
const SANDBOX = process.env.TUTORIAL_SANDBOX ?? 'review'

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

/** Center's Logs page with the tutorial session's calls only. */
async function logs(page, h) {
  await h.home()
  // Home's banner holds Logs (inner pages fold it into the nav bar's More)
  const direct = page.getByRole('group', { name: 'Doctor, Logs and Settings' }).getByRole('button', { name: 'Logs', exact: true })
  if (await direct.isVisible().catch(() => false)) await direct.click()
  else {
    await page.locator('header[aria-label="Home navigation"]').getByRole('button', { name: 'More', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Logs' }).click()
  }
  await page.getByRole('table', { name: 'Calls' }).waitFor({ timeout: 20000 })
  await page.getByRole('navigation', { name: 'Callers' }).getByText(`dsh_${SESSION}`, { exact: false }).first().click()
  await h.wait(2500)
  await page.mouse.move(2, 600)
}

export default [
  { file: 't2-subagents', run: async (page, h) => open(page, h, 'Chat', async () => {
    await page.getByRole('button', { name: /subagents$/ }).first().click()
    await page.getByRole('tree', { name: 'Subagent sessions' }).waitFor({ timeout: 10000 })
  }) },
  { file: 't2-trajectory', run: async (page, h) => open(page, h, 'Trajectory') },
  { file: 't2-files', run: async (page, h) => open(page, h, 'Files') },
  { file: 't2-history', run: async (page, h) => open(page, h, 'History') },
  // the chat's Workspaces tab: + opens Mount a Workspace (Where it runs: the reader's Sandbox), forking my-edit; closed unsent
  { file: 't2-mount-workspace', run: async (page, h) => open(page, h, 'Workspaces', async () => {
    await page.locator('[data-mounts] [data-mount-open]').first().click()
    const dialog = page.getByRole('dialog', { name: 'Mount a Workspace' })
    await dialog.getByRole('tab', { name: 'Fork a new Branch' }).waitFor({ timeout: 30000 })
    await dialog.getByRole('tab', { name: 'Fork a new Branch' }).click()
    await dialog.getByRole('textbox', { name: 'New Branch name' }).fill('my-edit')
    await h.wait(800)
  }), clip: (p) => p.getByRole('dialog', { name: 'Mount a Workspace' }), pad: 24 },
  // the chat's Workspaces tab on the reader's Workspace: the Sandbox page's pane, its terminal
  { file: 't2-chat-terminal', run: async (page, h) => open(page, h, 'Workspaces', () => page.locator('[data-mounts] [data-ws-strip]').first().waitFor({ timeout: 30000 })) },
  { file: 't2-logs', run: logs },
  { file: 't2-publish', run: async (page, h) => open(page, h, 'Chat') },
  { file: 't2-stats', run: async (page, h) => open(page, h, 'Stats') },
]
