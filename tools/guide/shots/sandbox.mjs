// Shots for docs/guide/sandbox.md: Sandboxes and their Workspaces on a machine's Workspaces tab
// (docker): the Sandbox list and a Workspace's pane (Terminal, Changes, Files), the Sandbox and
// Workspace ⋯ menus, Split, the Mount a Workspace and New Sandbox dialogs and the Delete Sandbox
// dialog. No command is run, nothing is mounted, committed, unmounted or deleted; every dialog is
// closed (Escape) without its action.
// Every shot works on the guide's own fixture, chosen by name (other agents' and users' Sandboxes
// on docker are listed too, but never picked):
//   GUIDE_SANDBOX (default gj-sb): a Sandbox on docker holding
//   GUIDE_WORKSPACE (default gj-edit): a Workspace of tutorial/tiny-site on its own Branch (forked from
//     main) with one uncommitted line in README.md: the pane, Changes, Files, Commit, Unmount;
//   GUIDE_WORKSPACE_2 (default gj-chat): a second Workspace, for Split (the tutorial session's Branch).
// To retake: `layerfs sandbox create gj-sb --machine docker`, `layerfs branch fork tutorial/tiny-site
// gj-edit`, `layerfs workspace mount tutorial/tiny-site gj-edit --sandbox gj-sb`, `layerfs workspace
// mount tutorial/tiny-site dsh.10686abd2403466b9fdec0ee9059eb31 --sandbox gj-sb --name gj-chat`; then in
// each Workspace's prompt on docker's Workspaces tab (commands typed there show in the transcript;
// a CLI `workspace exec` shows as "command not kept"): gj-chat `ls && python3 -V`, gj-edit
// `echo "Edited in the guide fixture." >> README.md && tail -n 2 README.md` and
// `PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s tests 2>&1 | tail -n 3`. Shoot (project.mjs,
// conversation.mjs and machine.mjs use the same fixture), then `layerfs workspace unmount gj-sb:gj-edit
// --discard`, the same for gj-sb:gj-chat, and `layerfs sandbox remove gj-sb`. Branches are kept.
const SB = process.env.GUIDE_SANDBOX ?? 'gj-sb'
const WS = `${SB}:${process.env.GUIDE_WORKSPACE ?? 'gj-edit'}`
const WS2 = `${SB}:${process.env.GUIDE_WORKSPACE_2 ?? 'gj-chat'}`

async function jump(page, h, query, option) {
  await h.center()
  await page.locator('header[aria-label="Home navigation"]').getByRole('button', { name: 'Jump to' }).first().click()
  await page.getByRole('combobox', { name: 'Jump to' }).fill(query)
  await h.wait(600)
  await page.getByRole('option', { name: option }).first().click()
  await h.wait(1500)
}
const dialog = (page) => page.getByRole('dialog').last()
const list = (page) => page.getByRole('navigation', { name: 'Workspaces' })
/** The fixture Sandbox's heading and section. */
const place = (page) => page.locator(`[data-place="${SB}"]`)
const item = (page, ws = WS) => page.locator(`[data-ws-item="${ws}"]`)
const strip = (page, ws = WS) => page.locator(`[data-ws-strip="${ws}"]`)
const pane = (page, ws = WS) => page.locator(`[data-ws-pane="${ws}"]`)

/** docker's Workspaces tab in Single layout, Workspace `ws` chosen (`changed`: it must have uncommitted changes), its Terminal shown. */
async function workspaces(page, h, ws = WS, changed = false) {
  await jump(page, h, 'docker', /^docker Docker/)
  await page.getByRole('tab', { name: /^Workspaces/ }).first().click()
  await item(page, ws).waitFor({ timeout: 30000 }).catch(() => { throw new Error(`no Workspace ${ws} on docker (make the fixture, see the note at the top)`) })
  await h.wait(1500)
  const single = list(page).getByRole('button', { name: 'Single' })
  if (await single.count() && (await single.getAttribute('aria-pressed')) !== 'true') { await single.click(); await h.wait(800) }
  await item(page, ws).click(); await h.wait(2500)
  if (changed && !(await pane(page, ws).locator('[data-ws-commit="changes"]').isVisible().catch(() => false))) {
    throw new Error(`${ws} has no uncommitted changes (edit a file in it, see the note at the top)`)
  }
  // the pane keeps the view an earlier shot left (Changes, Files): back to its Terminal
  await pane(page, ws).locator('[data-ws-tab="terminal"]').first().click(); await h.wait(800)
  await pane(page, ws).getByRole('textbox', { name: /^Command for / }).waitFor({ timeout: 20000 })
}
/** The fixture Sandbox heading's ⋯, open. */
async function sandboxMenu(page, h) {
  await workspaces(page, h)
  const head = place(page).locator('[data-place-head]')
  await head.hover()
  await head.getByRole('button', { name: /^More for / }).click(); await h.wait(600)
}
/** Mount a Workspace, opened from the list's +. */
async function mount(page, h) {
  await workspaces(page, h)
  await list(page).locator('[data-mount-open]').first().click(); await h.wait(1500)
  await dialog(page).getByRole('radiogroup', { name: 'Where it runs' }).waitFor({ timeout: 20000 })
}

export default [
  { file: 'sandbox-workspaces',
    run: async (page, h) => { await workspaces(page, h); await h.wait(1000) },
    callouts: [
      (p) => list(p).getByRole('group', { name: 'Layout' }),
      (p) => list(p).locator('[data-mount-open]').first(),
      (p) => place(p).locator('[data-place-head]'),
      (p) => item(p),
      (p) => strip(p).locator('[data-ws-meta]'),
      (p) => pane(p).getByRole('tablist', { name: /terminal, changes and files$/ }),
      (p) => pane(p).locator('[data-ws-view]'),
      (p) => pane(p).getByRole('textbox', { name: /^Command for / }),
    ] },
  { file: 'sandbox-terminal-pane',
    // components.md's terminal pane: one Workspace's pane, on its Terminal
    run: async (page, h) => { await workspaces(page, h); await h.wait(1000) },
    clip: (p) => pane(p), pad: 12 },
  { file: 'sandbox-menu',
    run: sandboxMenu,
    clip: (p) => p.getByRole('menu'), pad: 60 },
  { file: 'sandbox-delete',
    run: async (page, h) => {
      await sandboxMenu(page, h)
      await page.getByRole('menuitem', { name: 'Delete', exact: true }).click(); await h.wait(2500)
      await dialog(page).getByText(/^Delete Sandbox /).first().waitFor()
    },
    clip: (p) => dialog(p), pad: 24 },
  { file: 'sandbox-ws-menu',
    run: async (page, h) => {
      await workspaces(page, h)
      await strip(page).getByRole('button', { name: /^More for / }).click(); await h.wait(600)
    },
    clip: (p) => p.getByRole('menu'), pad: 60 },
  { file: 'sandbox-changes',
    run: async (page, h) => {
      await workspaces(page, h, WS, true)
      await pane(page).locator('[data-ws-tab="changes"]').click(); await h.wait(3000)
      // the first changed file's diff
      await pane(page).locator('[data-ws-change]').first().click(); await h.wait(2500)
    },
    clip: (p) => pane(p), pad: 12 },
  { file: 'sandbox-files',
    run: async (page, h) => {
      await workspaces(page, h, WS, true)
      await pane(page).locator('[data-ws-tab="files"]').click(); await h.wait(1000)
      await pane(page).locator('[data-ws-files-list]').waitFor({ timeout: 20000 })
      // open one file: a changed one (it offers Now / Diff), else a README, else the first file
      const files = pane(page).locator('[data-ws-files-list] [data-ws-file="file"]')
      const changed = files.and(page.locator('[data-ws-change]'))
      const readme = files.filter({ hasText: 'README' })
      await ((await changed.count()) ? changed.first() : (await readme.count()) ? readme.first() : files.first()).click(); await h.wait(2500)
    },
    clip: (p) => pane(p), pad: 12 },
  { file: 'sandbox-commit',
    run: async (page, h) => {
      await workspaces(page, h, WS, true)
      await pane(page).locator('[data-ws-commit="changes"]').click(); await h.wait(1000)
      await dialog(page).getByText(/^Commit /).first().waitFor()
    },
    clip: (p) => dialog(p), pad: 24 },
  { file: 'sandbox-unmount',
    run: async (page, h) => {
      await workspaces(page, h, WS, true)
      // a Workspace with changes: Unmount… asks first (it never unmounts unasked here)
      await strip(page).getByRole('button', { name: /^More for / }).click(); await h.wait(600)
      await page.getByRole('menuitem', { name: 'Unmount…' }).click(); await h.wait(1000)
      await dialog(page).getByText(/^Unmount .*\?$/).first().waitFor({ timeout: 5000 })
      // a caller named by its session id (Mounted by claude_code_<id>…): the id shows as <session>
      await dialog(page).evaluate((el) => {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
        for (let n = walker.nextNode(); n; n = walker.nextNode()) n.nodeValue = n.nodeValue.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<session>')
      })
    },
    clip: (p) => dialog(p), pad: 24 },
  { file: 'sandbox-split',
    run: async (page, h) => {
      await workspaces(page, h)
      await list(page).getByRole('button', { name: 'Split' }).click(); await h.wait(800)
      await item(page, WS2).click(); await h.wait(3000)
      await page.locator('[data-split="2"]').waitFor()
    } },
  { file: 'sandbox-mount',
    run: async (page, h) => {
      await mount(page, h)
      await dialog(page).getByRole('radiogroup', { name: 'Where it runs' }).getByText(SB, { exact: true }).click(); await h.wait(3000)
      await dialog(page).getByRole('button', { name: /^Mount in / }).waitFor()
      await h.wait(1500)
    },
    clip: (p) => dialog(p), pad: 24 },
  { file: 'sandbox-new',
    run: async (page, h) => {
      await mount(page, h)
      await dialog(page).getByRole('button', { name: /^New Sandbox/ }).first().click(); await h.wait(1500)
      await dialog(page).getByText('New Sandbox', { exact: true }).first().waitFor()
      // the image answer takes a moment
      await dialog(page).locator('[data-new-why="images"]').waitFor({ state: 'detached', timeout: 30000 }).catch(() => {})
      await h.wait(800)
    },
    clip: (p) => dialog(p), pad: 24 },
]
