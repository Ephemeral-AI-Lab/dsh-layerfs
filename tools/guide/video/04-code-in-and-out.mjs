#!/usr/bin/env node
// Walk-through video for docs/guide/tutorials/04-code-in-and-out.md, filmed while doing the tutorial
// for real. It CREATES the SQLite Store greet-store (imported from GREET_SRC, default ~/greet-src, moved
// to docker), the project greet, the Sandbox greet-sb and the Branch change; commits twice; exports into
// GREET_EXPORT (default ~/Desktop/greet-export, which must exist); then unmounts, deletes the Sandbox and
// the project, and compacts greet-store. The empty Store stays. Before a run: no greet-store, no
// greet-sb, and GREET_SRC holds the sample program with one Git commit.
// With --shots it also takes the tutorial's screenshots (tools/guide/shots/tutorial-4.mjs through
// tools/guide/shoot.mjs) at the moments they need; those stretches are cut out of the film. When a
// shot fails it waits for the file <scratch>/go (create it to go on) and says PAUSED.
//   DSH_LAYERFS_DEV_DIR=<dir with url.txt> node tools/guide/video/04-code-in-and-out.mjs [--shots] [--out <mp4>]
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { devUrl, dismiss } from '../../ui.mjs'

const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const args = process.argv.slice(2)
const flag = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback }
const repo = fileURLToPath(new URL('../../../', import.meta.url))
const out = resolve(flag('--out', join(repo, 'docs/guide/tutorials/video/04-code-in-and-out.mp4')))
const SHOTS = args.includes('--shots')
const SCRATCH = process.env.GUIDE_SCRATCH ?? tmpdir()

const STORE = 'greet-store', PROJECT = 'greet', SANDBOX = 'greet-sb', BRANCH = 'change'
const SRC = process.env.GREET_SRC ?? join(homedir(), 'greet-src')
const EXPORT_TO = process.env.GREET_EXPORT ?? join(homedir(), 'Desktop/greet-export')
// what the film shows for this computer's home folder (the real path is typed underneath)
const SHOWN_HOME = '/Users/you'
const shown = (p) => p.split(homedir()).join(SHOWN_HOME)

// ---- the recording kit (as in the other tutorials' recorders; here home shows as /Users/you, and a typed /Users/you path reaches the page as the real one) ----
function ffmpegShim() {
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(homedir(), 'Library/Caches/ms-playwright')
  const browsers = JSON.parse(readFileSync(join(repo, 'node_modules/playwright-core/browsers.json'), 'utf8'))
  const want = `ffmpeg-${browsers.browsers.find((b) => b.name === 'ffmpeg').revision}`
  if (existsSync(join(cache, want))) return null
  const ffmpeg = execFileSync('/bin/sh', ['-c', 'command -v ffmpeg'], { encoding: 'utf8' }).trim()
  const dir = mkdtempSync(join(tmpdir(), 'guide-pw-'))
  mkdirSync(join(dir, want))
  symlinkSync(ffmpeg, join(dir, want, 'ffmpeg-mac'))
  process.env.PLAYWRIGHT_BROWSERS_PATH = dir
  return dir
}
const shim = ffmpegShim()
const { chromium } = await import('playwright-core')
/** In the page: a visible pointer, a caption bar, a terminal card, and private paths shown as examples. */
function pageKit({ pairs, home, shownHome }) {
  const swap = (s) => { if (!s) return s; for (const [from, to] of pairs) if (s.includes(from)) s = s.split(from).join(to); return s }
  const setValue = (el, v) => Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, v)
  // a typed /Users/you/… is the real home underneath (set past React's value tracker, so it sees the change)
  // (on blur the browser's change event makes React read the field again: real there too)
  for (const type of ['input', 'change']) addEventListener(type, (e) => {
    const el = e.target
    if ((el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && el.value.includes(shownHome)) setValue(el, el.value.split(shownHome).join(home))
  }, true)
  const text = (n) => { const v = swap(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v }
  const walk = (root) => {
    if (root.nodeType === 3) return text(root)
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let n = w.nextNode(); n; n = w.nextNode()) text(n)
  }
  const frame = () => {
    for (const el of document.querySelectorAll('input, textarea')) { const v = swap(el.value); if (v !== el.value) setValue(el, v) }
    requestAnimationFrame(frame)
  }
  const boot = () => {
    if (document.getElementById('guide-cursor')) return
    walk(document.body)
    new MutationObserver((list) => { for (const m of list) { if (m.type === 'characterData') text(m.target); else m.addedNodes.forEach(walk) } })
      .observe(document.body, { subtree: true, childList: true, characterData: true })
    requestAnimationFrame(frame)
    const c = document.createElement('div')
    c.id = 'guide-cursor'
    Object.assign(c.style, { position: 'fixed', left: '-40px', top: '-40px', width: '18px', height: '18px', marginLeft: '-9px', marginTop: '-9px', borderRadius: '9px',
      background: 'rgba(229,72,77,0.35)', border: '2px solid #e5484d', pointerEvents: 'none', zIndex: '2147483647', transition: 'transform 120ms' })
    document.body.append(c)
    addEventListener('mousemove', (e) => { c.style.left = `${e.clientX}px`; c.style.top = `${e.clientY}px` }, true)
    addEventListener('mousedown', () => { c.style.transform = 'scale(0.7)' }, true)
    addEventListener('mouseup', () => { c.style.transform = '' }, true)
  }
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', boot); else boot()
}
function pathPairs() {
  const pairs = []
  const dev = process.env.DSH_LAYERFS_DEV_DIR?.replace(/\/$/, '')
  if (dev) for (const p of new Set([dev, dev.replace(/^\/private(?=\/)/, ''), `/private${dev}`])) pairs.push([p, '~/.dev-guide'])
  pairs.push([homedir(), SHOWN_HOME])
  return pairs.sort((a, b) => b[0].length - a[0].length)
}
async function studio() {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true })
  const dir = mkdtempSync(join(tmpdir(), 'guide-video-'))
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: 'en-US',
    recordVideo: { dir, size: { width: 1440, height: 900 } } })
  await context.addInitScript(() => { try { localStorage.setItem('dsh-layerfs:debug', '1') } catch {} })
  await context.addInitScript(pageKit, { pairs: pathPairs(), home: homedir(), shownHome: SHOWN_HOME })
  const page = await context.newPage()
  const t0 = Date.now()
  const cuts = []
  let cutFrom = null
  const s = {
    page,
    wait: (ms = 1500) => page.waitForTimeout(ms),
    /** Leave out of the film what happens until `resume` (loading, waiting, screenshots). */
    pause() { cutFrom = (Date.now() - t0) / 1000 },
    resume() { if (cutFrom !== null) cuts.push([cutFrom + 0.3, (Date.now() - t0) / 1000 - 0.2]); cutFrom = null },
    async caption(text) {
      await page.evaluate((t) => {
        let bar = document.getElementById('guide-caption')
        if (!bar) {
          bar = document.createElement('div')
          bar.id = 'guide-caption'
          Object.assign(bar.style, { position: 'fixed', left: '50%', bottom: '18px', transform: 'translateX(-50%)', maxWidth: '1100px', padding: '10px 18px',
            borderRadius: '10px', background: 'rgba(20,20,24,0.86)', color: '#fff', font: '500 17px/1.4 -apple-system, system-ui, sans-serif',
            textAlign: 'center', pointerEvents: 'none', zIndex: '2147483646', boxShadow: '0 4px 16px rgba(0,0,0,0.25)' })
          document.body.append(bar)
        }
        bar.textContent = t
        bar.style.display = t ? '' : 'none'
      }, text)
    },
    /** A terminal card over the page: the command and its answer (lines). */
    async terminal(lines) {
      await page.evaluate((ls) => {
        let card = document.getElementById('guide-terminal')
        if (!card) {
          card = document.createElement('pre')
          card.id = 'guide-terminal'
          Object.assign(card.style, { position: 'fixed', left: '50%', top: '38%', transform: 'translate(-50%, -50%)', width: '900px', margin: '0', padding: '18px 22px',
            borderRadius: '10px', background: '#16161a', color: '#e8e8ea', font: '14px/1.6 ui-monospace, Menlo, monospace', whiteSpace: 'pre-wrap',
            pointerEvents: 'none', zIndex: '2147483645', boxShadow: '0 10px 40px rgba(0,0,0,0.35)' })
          document.body.append(card)
        }
        card.textContent = ls.join('\n')
        card.style.display = ls.length ? '' : 'none'
      }, lines)
    },
    async point(locator) {
      const loc = locator.first()
      await loc.waitFor({ timeout: 30000 })
      await loc.scrollIntoViewIfNeeded().catch(() => {})
      const box = await loc.boundingBox()
      if (box) await page.mouse.move(box.x + Math.min(box.width / 2, 60), box.y + box.height / 2, { steps: 25 })
      await page.waitForTimeout(350)
    },
    async click(locator, after = 1500) {
      await s.point(locator)
      await locator.first().click()
      await page.waitForTimeout(after)
    },
    async type(locator, text, delay = 40) {
      await s.point(locator)
      await locator.first().click()
      await locator.first().press('ControlOrMeta+a')
      await locator.first().pressSequentially(text, { delay })
      await page.waitForTimeout(800)
    },
    /** Screenshots for the page (tools/guide/shoot.mjs), left out of the film; waits for <scratch>/go if one fails. */
    async shots(module, files) {
      if (!SHOTS) return
      s.pause()
      // asynchronously: a blocked event loop stalls the screencast (a take lost its video that way)
      const r = await new Promise((done) => {
        const child = spawn(process.execPath, [join(repo, 'tools/guide/shoot.mjs'), join(repo, module), '--only', files.join(','), '--out', join(repo, 'docs/guide/tutorials/img')],
          { cwd: repo, env: process.env })
        let stdout = ''
        child.stdout.on('data', (b) => { stdout += b })
        child.stderr.resume()
        child.on('close', (status) => done({ status, stdout }))
      })
      const lines = `${r.stdout}`.split('\n').filter((l) => /: (ok|FAIL)/.test(l)).map((l) => l.replace(/https?:\/\/\S*/g, '<url>'))
      console.log(lines.join('\n'))
      if (r.status !== 0) {
        const go = join(SCRATCH, 'go')
        console.log(`PAUSED after ${files.join(',')}: create ${go} to go on`)
        while (!existsSync(go)) await page.waitForTimeout(1000)
        rmSync(go)
      }
      s.resume()
    },
    async finish() {
      const video = page.video()
      await context.close()
      const webm = join(dir, 'film.webm')
      await video.saveAs(webm)
      await browser.close()
      const keep = cuts.filter(([a, b]) => b - a > 0.2)
      writeFileSync(join(SCRATCH, 'cuts-04.json'), JSON.stringify(keep))
      const filter = keep.length
        ? `select='not(${keep.map(([a, b]) => `between(t,${a.toFixed(2)},${b.toFixed(2)})`).join('+')})',setpts=N/FRAME_RATE/TB`
        : 'null'
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', webm, '-vf', filter, '-c:v', 'libx264', '-preset', 'slow', '-crf', '30',
        '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', out])
      rmSync(dir, { recursive: true, force: true })
      if (shim) rmSync(shim, { recursive: true, force: true })
      console.log(`wrote ${out}`)
    },
  }
  s.pause()
  await page.goto(devUrl(), { waitUntil: 'networkidle' })
  await page.locator('[data-composer-input=true], [role=treeitem]').first().waitFor({ timeout: 30000 }).catch(() => {})
  await page.waitForTimeout(1500)
  await dismiss(page)
  s.resume()
  return s
}
// ---- end of the kit ----

const MOD = 'tools/guide/shots/tutorial-4.mjs'
const s = await studio()
const { page } = s
const bar = page.locator('header[aria-label="Home navigation"]')
const dialog = () => page.getByRole('dialog').last()
const gone = () => page.getByRole('dialog').waitFor({ state: 'detached', timeout: 120000 }).catch(() => {})
const menuItem = (name) => page.getByRole('menu').last().getByRole('menuitem', { name })
const pane = () => page.getByRole('tabpanel').first()

async function jump(query, option) {
  await s.click(bar.getByRole('button', { name: 'Jump to' }), 500)
  await page.getByRole('combobox', { name: 'Jump to' }).pressSequentially(query, { delay: 40 })
  await s.wait(900)
  await s.click(page.getByRole('option', { name: option }), 2500)
}
const tab = (name, ms = 2000) => s.click(page.getByRole('tab', { name: new RegExp(`^${name}`) }).filter({ visible: true }), ms)
async function run(line, until, delay = 25) {
  const input = page.getByRole('textbox', { name: `Command for ${BRANCH}` })
  await s.type(input, line, delay)
  await input.press('Enter')
  await page.getByText(until).last().waitFor({ timeout: 60000 })
  await s.wait(2500)
}
async function commit(message) {
  await s.click(pane().getByRole('button', { name: 'Commit', exact: true }), 1200)
  await s.type(dialog().getByRole('textbox', { name: 'Commit message' }), message)
}
async function commitPress() {
  await s.click(dialog().getByRole('button', { name: 'Commit', exact: true }), 300)
  await gone()
  await s.wait(3000)
}
/** Home › Projects › greet ⋯ › Export. */
async function exportOpen() {
  await s.click(bar.getByRole('navigation', { name: 'Location' }).getByRole('button', { name: 'Home', exact: true }), 2000)
  await tab('Projects', 1500)
  await s.click(page.getByRole('button', { name: `${PROJECT} actions` }), 800)
  await s.click(menuItem('Export'), 2000)
}

try {
  await s.shots(MOD, ['t4-01-import-dialog'])
  if (!(await bar.isVisible().catch(() => false))) {
    await s.click(page.getByRole('navigation', { name: 'Global panels' }).getByRole('button', { name: 'LayerFS', exact: true }), 2000)
  }
  const home = bar.getByRole('navigation', { name: 'Location' }).getByRole('button', { name: 'Home', exact: true })
  if (await home.count()) await s.click(home, 1500)
  await s.caption('Tutorial 4: your code in and out')
  await s.wait(2500)

  // ---- 1. Import ----
  await s.caption('1. Import the folder: Add › Import a folder')
  await s.click(bar.getByRole('button', { name: 'Add', exact: true }), 700)
  await s.click(menuItem('Import a folder'), 2000)
  let d = dialog()
  await s.caption('Folder: its full path. Everything in it is copied, .git too; the folder is not changed')
  await s.type(d.getByRole('textbox', { name: 'Folder' }), shown(SRC))
  await s.wait(2500)
  await s.caption(`Name ${PROJECT} · New SQLite Store ${STORE} · Machine docker`)
  await s.type(d.getByRole('textbox', { name: 'Name', exact: true }), PROJECT)
  await s.click(d.getByRole('radio', { name: 'New SQLite Store' }), 800)
  await s.type(d.getByRole('textbox', { name: 'Store name' }), STORE)
  await s.click(d.getByRole('radio', { name: /^docker/ }), 1500)
  await s.caption('Import: it runs each step, then opens the project')
  await s.click(d.getByRole('button', { name: 'Import', exact: true }), 300)
  await page.getByRole('heading', { name: PROJECT, level: 1, exact: true }).waitFor({ timeout: 120000 })
  await s.wait(3000)
  await s.shots(MOD, ['t4-02-new-sandbox'])

  // ---- 2. A Workspace ----
  await s.caption('2. Work on it: Workspaces › Mount a Workspace')
  await tab('Workspaces', 2000)
  await s.click(pane().getByRole('button', { name: 'Mount a Workspace' }), 2500)
  await s.caption(`New Sandbox… on docker, named ${SANDBOX}`)
  await s.click(dialog().getByRole('button', { name: 'New Sandbox…' }), 2500)
  await s.type(page.getByRole('dialog', { name: 'New Sandbox' }).getByRole('textbox', { name: 'Name' }), SANDBOX)
  await s.click(page.getByRole('dialog', { name: 'New Sandbox' }).getByRole('button', { name: 'Create', exact: true }), 300)
  await page.getByRole('dialog', { name: 'New Sandbox' }).waitFor({ state: 'detached', timeout: 120000 })
  await s.wait(2000)
  await s.shots(MOD, ['t4-03-mount-fork'])
  await s.caption(`main is never mounted directly: fork a new Branch, ${BRANCH}`)
  d = dialog()
  await s.type(d.getByRole('textbox', { name: 'New Branch name' }), BRANCH)
  await s.click(d.getByRole('button', { name: 'Fork and mount' }), 300)
  await gone()
  await s.wait(2500)
  await s.caption('Run the tests in its Terminal')
  await run('ls -A && git log --oneline', 'First version of greet')
  await run('python3 -B -m unittest discover -s tests', /^OK$/)
  await s.shots(MOD, ['t4-04-terminal-tests'])
  await s.caption('Edit: add a welcome, and run the tests again')
  await run("sed -i 's/Hello, {name}!/Hello, {name}! Welcome./' greet/__init__.py && sed -i 's/Hello, Ada!\"/Hello, Ada! Welcome.\"/; s/Hello, world!\"/Hello, world! Welcome.\"/' tests/test_greet.py && python3 -B -m unittest discover -s tests", /Ran 2 tests/, 12)
  await s.caption('Changes: the files changed since the last Commit, and the diff')
  await tab('Changes', 3500)
  await s.shots(MOD, ['t4-05-changes', 't4-06-commit'])
  await s.caption('Commit, with a message')
  await commit('Add a welcome to the greeting')
  await commitPress()
  await s.caption('A second edit, committed the same way')
  await tab('Terminal', 1200)
  await run("printf '\\nIt now adds a welcome.\\n' >> README.md && python3 -B -m greet Ada", 'Hello, Ada! Welcome.')
  await commit('Say so in the README')
  await commitPress()

  // ---- 3. Stats ----
  await s.caption('3. Where the space goes: the project\'s Stats tab')
  await s.click(page.getByRole('tab', { name: 'Stats', exact: true }), 1000)
  await page.getByText(/updated/).first().waitFor({ timeout: 60000 }).catch(() => {})
  await s.wait(3500)
  await s.point(page.getByText('Saved snapshots'))
  await s.wait(1200)
  await s.point(page.getByText('New unique'))
  await s.wait(1200)
  await s.point(page.getByText('Packed', { exact: true }))
  await s.wait(2000)
  await s.caption('View Store usage: the Store page\'s Usage tab')
  await s.click(page.getByRole('button', { name: 'View Store usage' }), 4000)
  await s.shots(MOD, ['t4-07-stats', 't4-08-store-usage', 't4-09-export-files', 't4-10-export-dialog'])

  // ---- 4. Export ----
  await s.caption('4. Copy it out: Home › Projects › ⋯ › Export')
  await exportOpen()
  await s.caption(`Choose version: the ${BRANCH} tag picks its latest Commit`)
  await s.click(dialog().getByRole('button', { name: 'Choose version' }), 3000)
  await s.click(dialog().getByRole('button', { name: `Open the ${BRANCH} branch` }), 2000)
  await s.caption('View files: the files of that version')
  await s.click(dialog().getByRole('banner').getByRole('button', { name: 'View files' }), 3500)
  await s.click(dialog().getByRole('treeitem', { name: 'README.md' }).getByRole('button'), 2500)
  await s.click(dialog().getByRole('button', { name: 'Use this version' }), 1500)
  await s.caption('Folder: an existing folder; the export makes a new folder inside it')
  await s.type(dialog().getByRole('textbox', { name: 'Folder' }), shown(EXPORT_TO))
  await s.wait(1500)
  await s.click(dialog().getByRole('button', { name: 'Export', exact: true }), 300)
  await dialog().getByText(/^Exported ·/).waitFor({ timeout: 120000 })
  await s.wait(3500)
  await s.click(dialog().getByRole('button', { name: 'OK' }), 1500)
  await s.shots(MOD, ['t4-11-export-done', 't4-12-export-row'])
  await s.caption('The finished export: a check mark beside the project\'s size')
  await s.point(page.getByRole('row').filter({ has: page.getByRole('button', { name: PROJECT, exact: true }) }).getByRole('button', { name: /^Exported to/ }))
  await s.wait(3000)

  // ---- Clean up ----
  await s.caption(`Clean up: unmount ${BRANCH} (its ⋯ › Unmount…)`)
  await jump(PROJECT, new RegExp(`^${PROJECT} ${STORE}`))
  await tab('Workspaces', 2000)
  await s.click(page.getByRole('button', { name: `More for ${BRANCH}` }), 1000)
  await s.click(menuItem('Unmount…'), 300)
  if (await page.getByRole('dialog').count()) await s.click(dialog().getByRole('button', { name: 'Discard and unmount' }), 300)
  await gone()
  await s.wait(2500)
  await s.shots(MOD, ['t4-13-delete-sandbox'])
  await s.caption(`Delete the Sandbox: ${STORE} › Machine › ⋯ › Delete Sandbox…`)
  await jump(STORE, new RegExp(`^${STORE} SQLite`))
  await tab('Machine', 2000)
  await s.click(page.getByRole('button', { name: `Actions for ${SANDBOX}` }), 700)
  await s.click(menuItem('Delete Sandbox…'), 3500)
  await s.click(dialog().getByRole('button', { name: 'Delete', exact: true }), 300)
  await gone()
  await s.wait(2500)
  await s.shots(MOD, ['t4-14-delete-project'])
  await s.caption(`Delete the project: ${PROJECT} › ⋯ › Delete project, type its name`)
  await tab('Projects', 1500)
  await s.click(page.getByRole('tabpanel').last().getByRole('button', { name: PROJECT, exact: true }), 2500)
  await s.click(page.getByRole('button', { name: `${PROJECT} actions` }), 800)
  await s.click(menuItem('Delete project'), 1500)
  await s.type(dialog().getByRole('textbox').first(), PROJECT)
  await s.click(dialog().getByRole('button', { name: 'Delete', exact: true }), 300)
  await gone()
  await s.wait(2500)
  await s.caption('Deleting does not shrink the Store: its Usage tab')
  await jump(STORE, new RegExp(`^${STORE} SQLite`))
  await tab('Usage', 3500)
  await s.shots(MOD, ['t4-15-store-before', 't4-16-compact'])
  await s.caption('⋯ › Compact gets the space back')
  await s.click(page.getByRole('button', { name: `${STORE} actions` }), 800)
  await s.click(menuItem(/^Compact/), 2500)
  await s.click(dialog().getByRole('button', { name: 'Compact', exact: true }), 300)
  await page.getByText(/^Compacted/).first().waitFor({ timeout: 300000 })
  await s.wait(4000)
  await s.shots(MOD, ['t4-17-compacted'])
  await s.caption('')
  await s.wait(800)
} catch (error) {
  console.log(`ERROR ${String(error?.message ?? error).split('\n')[0].replace(/https?:\/\/\S*/g, '<url>')}`)
  await page.screenshot({ path: join(SCRATCH, 'rec-04-error.png') }).catch(() => {})
  process.exitCode = 1
} finally {
  await s.finish()
}
