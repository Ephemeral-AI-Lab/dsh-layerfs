// Shots for docs/guide/tutorials/04-code-in-and-out.md, taken by doing the tutorial for real.
// Unlike the other shot modules this one CHANGES things, in order, and only things named t4-*:
// it imports the folder T4_SRC as project t4-app (Store t4-store on docker), makes Sandbox t4-sb,
// forks Branch t4-change, runs commands, commits twice, exports twice into T4_EXPORT, unmounts,
// deletes the Sandbox and the project, and compacts t4-store. Run it whole, top to bottom
// (no --only): each shot's run first does the step the shot before it only showed, because the
// runner presses Escape after every shot.
//   DSH_LAYERFS_DEV_DIR=<dir with url.txt> node tools/guide/shoot.mjs tools/guide/shots/tutorial-4.mjs --out docs/guide/tutorials/img
// Before a retake: no project t4-app, no Sandbox t4-sb, and T4_SRC holds the sample folder.
// With Store t4-store still there (empty after the last run's Compact), set T4_STORE_EXISTS=1:
// the import then picks it under Existing instead of New SQLite Store, so retake
// t4-01-import-dialog only from a home without t4-store.
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const SRC = process.env.T4_SRC ?? join(tmpdir(), 't4-src')
const EXPORT_TO = process.env.T4_EXPORT ?? join(tmpdir(), 't4-export')
const STORE = 't4-store', PROJECT = 't4-app', SANDBOX = 't4-sb', BRANCH = 't4-change'
const REUSE = process.env.T4_STORE_EXISTS === '1'

const bar = (page) => page.locator('header[aria-label="Home navigation"]')
const dialog = (page) => page.getByRole('dialog').last()
const SIZE = '1440x1000'

/** Jump to: type `query`, open the option whose accessible name matches `option`. */
async function jump(page, h, query, option) {
  await h.center()
  await bar(page).getByRole('button', { name: 'Jump to' }).first().click()
  await page.getByRole('combobox', { name: 'Jump to' }).fill(query)
  await h.wait(800)
  await page.getByRole('option', { name: option }).first().click()
  await h.wait(2000)
}

// ---------- 1. import ----------
/** Add › Import a folder, filled in: the folder, t4-app, a new SQLite Store t4-store, docker. */
async function importForm(page, h) {
  await h.center()
  await bar(page).getByRole('button', { name: 'Add', exact: true }).first().click()
  await page.getByRole('menuitem', { name: /Import a folder/ }).click()
  const d = dialog(page)
  await d.getByText('Import a folder').first().waitFor()
  await h.wait(1500)
  // the folder is typed: Browse opens the Mac's own folder chooser, which a headless browser cannot drive
  await d.getByRole('textbox', { name: 'Folder' }).fill(SRC)
  await d.getByRole('textbox', { name: 'Name' }).fill(PROJECT)
  if (REUSE) {
    await d.getByRole('button', { name: /^All \d+/ }).first().click()
    await h.wait(800)
    await d.getByText(STORE, { exact: true }).first().click()
  } else {
    await d.getByRole('radio', { name: /New SQLite Store/ }).click()
    await h.wait(600)
    await d.getByPlaceholder(PROJECT).fill(STORE)
  }
  await h.wait(600)
  // choosing New SQLite Store moves the Machine choice to the Default (macos-host): choose docker again
  await d.getByRole('radio', { name: /^docker/ }).click()
  await h.wait(1000)
}
async function runImport(page, h) {
  await importForm(page, h)
  await dialog(page).getByRole('button', { name: /^Import and open$|^Transfer and import$/ }).click()
  // it ends in the new session's draft, with t4-app chosen
  await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 120000 })
  await h.wait(2000)
}

// ---------- 2-3. the docker machine's Workspaces tab ----------
async function dockerWorkspaces(page, h) {
  await jump(page, h, 'docker', /^docker Docker/)
  await page.getByRole('tab', { name: /^Workspaces/ }).first().click()
  await h.wait(2500)
}
/** The list's + (Add) menu › New Sandbox…, named t4-sb. */
async function sandboxForm(page, h) {
  await dockerWorkspaces(page, h)
  const head = page.locator('[data-layout="split"]').locator('xpath=ancestor::*[.//button[@aria-label="Add"]][1]')
  await head.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('menuitem', { name: 'New Sandbox…' }).click()
  const d = dialog(page)
  await d.getByText(/^Loading images/).first().waitFor({ state: 'detached', timeout: 30000 }).catch(() => {})
  await d.getByRole('textbox', { name: 'Name' }).fill(SANDBOX)
  await h.wait(800)
}
/** Mount a Workspace in t4-sb: t4-app, Fork a new Branch t4-change. */
async function mountForm(page, h) {
  await dockerWorkspaces(page, h)
  const mount = page.locator(`[data-place-mount="${SANDBOX}"]`)
  await mount.scrollIntoViewIfNeeded()
  await mount.click()
  const d = dialog(page)
  await d.getByRole('button', { name: 'Project' }).waitFor({ timeout: 30000 })
  await d.getByRole('button', { name: 'Project' }).click()
  await h.wait(800)
  await page.getByText(PROJECT, { exact: true }).last().click()
  await h.wait(1500)
  await d.getByRole('tab', { name: 'Fork a new Branch' }).click()
  await d.getByRole('textbox', { name: 'New Branch name' }).fill(BRANCH)
  await h.wait(800)
}
/** The Workspace t4-change in the list, on one of its tabs. */
async function workspace(page, h, tab) {
  await dockerWorkspaces(page, h)
  const item = page.locator(`[data-ws-item="${SANDBOX}:${BRANCH}"]`)
  await item.scrollIntoViewIfNeeded()
  await item.click()
  await h.wait(1200)
  if (tab) { await page.getByRole('tab', { name: new RegExp(`^${tab}`) }).filter({ visible: true }).first().click(); await h.wait(1500) }
}
/** One line in the Workspace's Terminal; waits for `until` in its output. */
async function term(page, h, line, until) {
  const input = page.locator('textarea[data-term-input]').filter({ visible: true }).first()
  await input.fill(line)
  await input.press('Enter')
  await page.getByText(until).last().waitFor({ timeout: 60000 })
  await h.wait(1500)
}
/** Commit… with a message; waits until Changes is empty again. */
async function commit(page, h, message, press = true) {
  await page.locator('[data-ws-commit]').filter({ visible: true }).first().click()
  const d = dialog(page)
  await d.getByRole('textbox', { name: 'Commit message' }).fill(message)
  await h.wait(500)
  if (!press) return
  await d.getByRole('button', { name: 'Commit', exact: true }).click()
  await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 60000 })
  await h.wait(2000)
}
const EDIT1 = "sed -i 's/Hello, {name}!/Hello, {name}! Welcome./' greet/__init__.py && sed -i 's/Hello, Ada!\"/Hello, Ada! Welcome.\"/; s/Hello, world!\"/Hello, world! Welcome.\"/' tests/test_greet.py && python3 -B -m unittest discover -s tests"
const EDIT2 = "printf '\\nIt now adds a welcome.\\n' >> README.md && python3 -B -m greet Ada"

// ---------- 4. Stats ----------
async function project(page, h, tab) {
  await jump(page, h, PROJECT, new RegExp(`^${PROJECT}`))
  if (tab) {
    await page.getByRole('tab', { name: tab, exact: true }).first().click()
    if (tab === 'Stats') await page.getByText(/updated/).first().waitFor({ timeout: 60000 })
    await h.wait(2500)
  }
}

// ---------- 5. Export ----------
/** Home › Projects › t4-app ⋯ › Export, with the latest t4-change chosen and the folder typed. */
async function exportForm(page, h, { files = false } = {}) {
  await h.home()
  await page.getByRole('tab', { name: /^Projects/ }).first().click()
  await h.wait(2000)
  await page.getByRole('button', { name: `${PROJECT} actions` }).first().click()
  await page.getByRole('menuitem', { name: 'Export' }).click()
  const d = dialog(page)
  await page.locator('[data-export-choose]').click()
  await h.wait(3000)
  // the t4-change tag on the map selects its latest Commit
  await d.getByText(BRANCH, { exact: true }).first().click()
  await h.wait(1200)
  await page.locator('[data-export-view-files]').click()
  await h.wait(2500)
  await d.getByRole('treeitem', { name: /^README\.md/ }).getByRole('button').first().click().catch(() => d.getByRole('treeitem', { name: /^README\.md/ }).click())
  await h.wait(2000)
  if (files) return
  await page.locator('[data-export-use]').click()
  await h.wait(1000)
  await d.getByRole('textbox', { name: 'Folder' }).fill(EXPORT_TO)
  await h.wait(1200)
}

// ---------- 6. clean up ----------
async function storePage(page, h) {
  await jump(page, h, STORE, new RegExp(`^${STORE}`))
  await page.getByRole('heading', { name: STORE, level: 1, exact: true }).waitFor({ timeout: 20000 })
  await h.wait(2500)
}
async function sandboxMenu(page, h) {
  await dockerWorkspaces(page, h)
  const mount = page.locator(`[data-place-mount="${SANDBOX}"]`)
  await mount.scrollIntoViewIfNeeded()
  await mount.locator('xpath=ancestor::*[.//button[@aria-haspopup="menu"]][1]').locator('button[aria-haspopup="menu"]').first().click()
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  await dialog(page).getByText(`Delete Sandbox ${SANDBOX}?`).waitFor({ timeout: 20000 })
  await h.wait(1500)
}
async function projectDelete(page, h) {
  await project(page, h)
  await page.getByRole('button', { name: `${PROJECT} actions` }).first().click()
  await page.getByRole('menuitem', { name: 'Delete project' }).click()
  await dialog(page).getByRole('textbox').first().fill(PROJECT)
  await h.wait(800)
}
async function compactForm(page, h) {
  await storePage(page, h)
  await page.getByRole('button', { name: `${STORE} actions` }).first().click()
  await page.getByRole('menuitem', { name: /^Compact/ }).first().click()
  await dialog(page).getByText(`Compact ${STORE}?`).waitFor()
  await h.wait(800)
}
/** The Store page without the empty space under it: head (Size, History), the job line, tabs, projects. */
const storeHead = (page) => page.locator('[data-store-page]').first()

export default [
  { file: 't4-01-import-dialog', size: '1440x1100', run: importForm, clip: dialog, pad: 24 },
  { file: 't4-02-new-sandbox', size: SIZE, run: async (page, h) => { await runImport(page, h); await sandboxForm(page, h) }, clip: dialog, pad: 24 },
  { file: 't4-03-mount-fork', size: SIZE,
    run: async (page, h) => {
      await sandboxForm(page, h)
      await dialog(page).getByRole('button', { name: 'Create', exact: true }).click()
      await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 120000 })
      await h.wait(2000)
      await mountForm(page, h)
    },
    clip: dialog, pad: 24 },
  { file: 't4-04-terminal-tests', size: SIZE,
    run: async (page, h) => {
      await mountForm(page, h)
      await dialog(page).getByRole('button', { name: 'Fork and mount' }).click()
      await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 120000 })
      await workspace(page, h)
      await term(page, h, 'ls -A && git log --oneline', 'First version of greet')
      await term(page, h, 'python3 -B -m unittest discover -s tests', /^OK$/)
    } },
  { file: 't4-05-changes', size: SIZE,
    run: async (page, h) => {
      await workspace(page, h, 'Terminal')
      await term(page, h, EDIT1, /Ran 2 tests/)
      await page.getByRole('tab', { name: /^Changes/ }).filter({ visible: true }).first().click()
      await page.getByText('test_greet.py').filter({ visible: true }).first().waitFor()
      await h.wait(2500)
    } },
  { file: 't4-06-commit', size: SIZE,
    run: async (page, h) => { await workspace(page, h, 'Changes'); await commit(page, h, 'Add a welcome to the greeting', false) },
    clip: dialog, pad: 24 },
  { file: 't4-07-stats', size: '1440x1100',
    run: async (page, h) => {
      await workspace(page, h, 'Changes')
      await commit(page, h, 'Add a welcome to the greeting')
      await page.getByRole('tab', { name: 'Terminal' }).filter({ visible: true }).first().click()
      await term(page, h, EDIT2, 'Hello, Ada! Welcome.')
      await page.getByRole('tab', { name: /^Changes/ }).filter({ visible: true }).first().click()
      await h.wait(2000)
      await commit(page, h, 'Say so in the README')
      await project(page, h, 'Stats')
    } },
  { file: 't4-08-store-usage', size: SIZE,
    run: async (page, h) => {
      await project(page, h, 'Stats')
      await page.getByText('View Store usage').first().click()
      await page.getByRole('heading', { name: STORE, level: 1, exact: true }).waitFor({ timeout: 20000 })
      await h.wait(2500)
    },
    clip: storeHead, pad: 16 },
  { file: 't4-09-export-files', size: SIZE, run: async (page, h) => exportForm(page, h, { files: true }), clip: dialog, pad: 16 },
  { file: 't4-10-export-dialog', size: SIZE, run: async (page, h) => exportForm(page, h), clip: dialog, pad: 24 },
  { file: 't4-11-export-done', size: SIZE,
    run: async (page, h) => {
      await exportForm(page, h)
      await page.locator('[data-export-start]').click()
      await dialog(page).getByText(/^Exported ·/).waitFor({ timeout: 120000 })
      await h.wait(800)
    },
    clip: dialog, pad: 24 },
  // a second export, sent to the background the moment Run in background shows
  { file: 't4-12-export-row', size: SIZE,
    run: async (page, h) => {
      await exportForm(page, h)
      await page.evaluate(() => {
        const obs = new MutationObserver(() => {
          const b = [...document.querySelectorAll('[role=dialog] button')].find((x) => x.textContent.trim() === 'Run in background')
          if (b) { b.click(); obs.disconnect() }
        })
        obs.observe(document.body, { subtree: true, childList: true, characterData: true })
      })
      await page.locator('[data-export-start]').click()
      await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 120000 })
      await page.locator('[data-export-cell="done"]').first().waitFor({ timeout: 120000 })
      await h.wait(1500)
    },
    clip: (page) => page.getByRole('row').filter({ hasText: PROJECT }).first(), pad: 40 },
  { file: 't4-13-delete-sandbox', size: SIZE,
    run: async (page, h) => {
      // the Workspace's ✕ (Close t4-change) unmounts it at once
      await workspace(page, h)
      await page.getByRole('button', { name: `Close ${BRANCH}` }).click()
      await page.locator(`[data-ws-item="${SANDBOX}:${BRANCH}"]`).waitFor({ state: 'detached', timeout: 60000 })
      await sandboxMenu(page, h)
    },
    clip: dialog, pad: 24 },
  { file: 't4-14-delete-project', size: SIZE,
    run: async (page, h) => {
      await sandboxMenu(page, h)
      await dialog(page).getByRole('button', { name: 'Delete', exact: true }).click()
      await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 120000 })
      await h.wait(1500)
      await projectDelete(page, h)
    },
    clip: dialog, pad: 24 },
  { file: 't4-15-store-before', size: SIZE,
    run: async (page, h) => {
      await projectDelete(page, h)
      await dialog(page).getByRole('button', { name: 'Delete', exact: true }).click()
      await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 120000 })
      await storePage(page, h)
    },
    clip: storeHead, pad: 16 },
  { file: 't4-16-compact', size: SIZE, run: compactForm, clip: dialog, pad: 24 },
  { file: 't4-17-compacted', size: SIZE,
    run: async (page, h) => {
      await compactForm(page, h)
      await dialog(page).getByRole('button', { name: 'Compact', exact: true }).click()
      await page.getByText(/^Compacted/).first().waitFor({ timeout: 300000 })
      await h.wait(2500)
    },
    clip: storeHead, pad: 16 },
]
