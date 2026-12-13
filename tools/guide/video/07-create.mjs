#!/usr/bin/env node
// Feature video, part 2: Create and view. Each step makes one thing through the UI, then shows where it
// appears: the SQLite Store demo-shop on docker (its page, its row on Stores), the project
// demo-shop/recipes from a folder on this Mac (main, size, one Commit, History), the Sandbox demo-box on
// docker (progress in the nav chip, the machine's row), Branch spicy forked from main and mounted in
// demo-box (the Workspaces rail, Terminal, Files, a Commit), and History drawing main and spicy.
// Before it films it removes ONLY its own leftovers from an earlier run, through the CLI of the demo
// home (never anything else): Workspaces in Sandboxes demo-box and demo-box-2 (--discard), those two
// Sandboxes, and the Store demo-shop with its project. It leaves demo-shop, demo-shop/recipes (Branches
// main and spicy) and demo-box (Workspace demo-box:spicy mounted) behind; the next run removes them.
// The sample folder is tools/guide/video/samples/recipes (or SAMPLE_DIR). LAYERFS_CALLER is required.
//   DSH_LAYERFS_DEV_DIR=<dir with url.txt> [DEMO_LAYERFS_ROOT=<demo home>] [LAYERFS_CLI=<layerfs>] [LAYERFS_CALLER=<caller>]
//     node tools/guide/video/07-create.mjs --out <mp4> [--shots-dir <dir>]
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { devUrl, dismiss } from '../../ui.mjs'

const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const args = process.argv.slice(2)
const flag = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback }
const repo = fileURLToPath(new URL('../../../', import.meta.url))
const out = resolve(flag('--out', join(tmpdir(), 'part2.mp4')))
const SHOTS_DIR = resolve(flag('--shots-dir', out.replace(/\.mp4$/, '') + '-shots'))
const SCRATCH = process.env.GUIDE_SCRATCH ?? tmpdir()
const DEV = process.env.DSH_LAYERFS_DEV_DIR?.replace(/\/$/, '')
if (!DEV) throw new Error('set DSH_LAYERFS_DEV_DIR')
const DEMO_ROOT = resolve(process.env.DEMO_LAYERFS_ROOT ?? join(dirname(DEV), 'dev-shared/layerfs/home'))
const LFS = process.env.LAYERFS_CLI ?? 'layerfs'
const CALLER = process.env.LAYERFS_CALLER
if (!CALLER) throw new Error('set LAYERFS_CALLER (who makes the LayerFS calls, for example user_<login>)')
const SAMPLE_DIR = resolve(process.env.SAMPLE_DIR ?? fileURLToPath(new URL('samples/recipes', import.meta.url)))

const N = { store: 'demo-shop', project: 'recipes', box: 'demo-box', box2: 'demo-box-2', branch: 'spicy', machine: 'docker' }
// what the film shows for this computer's home folder (the real path is typed underneath)
const SHOWN_HOME = '/Users/you'
const shown = (p) => p.split(homedir()).join(SHOWN_HOME)

// ---- the leftovers of an earlier run: removed through the demo home's CLI, only these names ----
function lfs(...a) {
  const r = spawnSync(LFS, [...a, '--caller', CALLER, '--json'], { env: { ...process.env, LAYERFS_ROOT: DEMO_ROOT }, encoding: 'utf8', timeout: 180000 })
  let json = null
  try { json = JSON.parse(r.stdout) } catch { /* not JSON */ }
  return { status: r.status, json, text: `${r.stdout}${r.stderr}`.trim() }
}
function must(what, r) { if (r.status !== 0) throw new Error(`${what}: ${r.text.split('\n')[0]}`) }
function cleanup() {
  if (!existsSync(DEMO_ROOT)) throw new Error(`no demo home at ${DEMO_ROOT}`)
  if (DEMO_ROOT === join(homedir(), '.layerfs/home')) throw new Error('DEMO_LAYERFS_ROOT is the default home: refusing to remove anything there')
  if (!existsSync(SAMPLE_DIR)) throw new Error(`no sample folder at ${SAMPLE_DIR}`)
  for (const box of [N.box, N.box2]) {
    if (lfs('sandbox', 'get', box).status !== 0) continue
    const list = lfs('workspace', 'list', '--sandbox', box)
    must(`workspace list ${box}`, list)
    for (const w of list.json?.items ?? []) must(`workspace unmount ${w.workspace}`, lfs('workspace', 'unmount', w.workspace, '--discard'))
    must(`sandbox remove ${box}`, lfs('sandbox', 'remove', box))
    console.log(`cleanup: removed Sandbox ${box}`)
  }
  if (lfs('store', 'get', N.store).status === 0) {
    must(`store remove ${N.store}`, lfs('store', 'remove', N.store))
    console.log(`cleanup: removed Store ${N.store} with its projects`)
  }
}

// ---- the recording kit (as in 03-machines-and-stores.mjs; device scale 2, error collection, a screenshot per caption) ----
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
/** In the page: a visible pointer, a caption bar, and private paths shown as examples. */
function pageKit({ pairs, home, shownHome }) {
  const swap = (s) => { if (!s) return s; for (const [from, to] of pairs) if (s.includes(from)) s = s.split(from).join(to); return s }
  const setValue = (el, v) => Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, v)
  // a typed /Users/you/… is the real home underneath (set past React's value tracker, so it sees the change)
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
  for (const p of new Set([DEV, DEV.replace(/^\/private(?=\/)/, ''), `/private${DEV}`])) pairs.push([p, '~/.dev-guide'])
  pairs.push([homedir(), SHOWN_HOME])
  return pairs.sort((a, b) => b[0].length - a[0].length)
}
/** What went wrong in the page: page errors (fail the run), console errors and warnings, failed requests and refused LayerFS calls. */
function watch(page) {
  const seen = { pageErrors: [], console: [], requests: [] }
  const clean = (s) => String(s).replace(/token=[^&\s"]*/g, 'token=…').replace(/https?:\/\/(127\.0\.0\.1|localhost):\d+/g, '').split(homedir()).join(SHOWN_HOME)
  page.on('pageerror', (e) => seen.pageErrors.push(clean(e.message)))
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') seen.console.push(`${m.type()}: ${clean(m.text()).slice(0, 300)}`) })
  page.on('response', async (r) => {
    const url = clean(r.url())
    if (r.status() >= 400) { seen.requests.push(`${r.status()} ${r.request().method()} ${url}`); return }
    if (!url.includes('/api/layerfs/call')) return
    // the plugin's calls answer 200 around the LayerFS call's own status
    const body = await r.text().catch(() => '')
    const m = body.match(/"value":\{"status":(\d+)/)
    if (m && Number(m[1]) >= 400) seen.requests.push(`${m[1]} (in /api/layerfs/call) ${clean(body).slice(0, 240)}`)
  })
  return seen
}
const shim = ffmpegShim()
const { chromium } = await import('playwright-core')
async function studio() {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true })
  const dir = mkdtempSync(join(tmpdir(), 'guide-video-'))
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, locale: 'en-US',
    recordVideo: { dir, size: { width: 1440, height: 900 } } })
  await context.addInitScript(() => { try { localStorage.setItem('dsh-layerfs:debug', '1') } catch {} })
  await context.addInitScript(pageKit, { pairs: pathPairs(), home: homedir(), shownHome: SHOWN_HOME })
  const page = await context.newPage()
  const seen = watch(page)
  const t0 = Date.now()
  const cuts = []
  const marks = []
  let cutFrom = null
  let shotN = 0
  const filmTime = () => { const now = (Date.now() - t0) / 1000; return now - cuts.reduce((a, [x, y]) => a + (y - x), 0) }
  mkdirSync(SHOTS_DIR, { recursive: true })
  const s = {
    page, seen, marks,
    wait: (ms = 1500) => page.waitForTimeout(ms),
    /** Leave out of the film what happens until `resume` (loading, waiting, screenshots). */
    pause() { cutFrom = (Date.now() - t0) / 1000 },
    resume() { if (cutFrom !== null) cuts.push([cutFrom + 0.3, (Date.now() - t0) / 1000 - 0.2]); cutFrom = null },
    async caption(text) {
      if (text) marks.push({ at: filmTime(), text })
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
    /** A full-page screenshot for review (NN-what.png), cut out of the film. */
    async shot(what) {
      s.pause()
      shotN += 1
      await page.screenshot({ path: join(SHOTS_DIR, `${String(shotN).padStart(2, '0')}-${what}.png`), fullPage: true })
      s.resume()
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
    async finish() {
      const video = page.video()
      await context.close()
      const webm = join(dir, 'film.webm')
      await video.saveAs(webm)
      await browser.close()
      const keep = cuts.filter(([a, b]) => b - a > 0.2)
      writeFileSync(join(SCRATCH, 'cuts-07.json'), JSON.stringify(keep))
      const filter = keep.length
        ? `select='not(${keep.map(([a, b]) => `between(t,${a.toFixed(2)},${b.toFixed(2)})`).join('+')})',setpts=N/FRAME_RATE/TB`
        : 'null'
      mkdirSync(dirname(out), { recursive: true })
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', webm, '-vf', filter, '-c:v', 'libx264', '-preset', 'slow', '-crf', '30',
        '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', out])
      rmSync(dir, { recursive: true, force: true })
      if (shim) rmSync(shim, { recursive: true, force: true })
      console.log(`wrote ${shown(out)}`)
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

cleanup()
const s = await studio()
const { page } = s
const bar = page.locator('header[aria-label="Home navigation"]')
const dialog = () => page.getByRole('dialog').last()
const gone = () => page.getByRole('dialog').waitFor({ state: 'detached', timeout: 120000 }).catch(() => {})
const panel = () => page.getByRole('tabpanel').last()
const tab = (name, ms = 2000) => s.click(page.getByRole('tab', { name: new RegExp(`^${name}`) }), ms)

async function center() {
  if (!(await bar.isVisible().catch(() => false))) {
    await s.click(page.getByRole('navigation', { name: 'Global panels' }).getByRole('button', { name: 'LayerFS', exact: true }), 2000)
  }
}
async function add(item) {
  await s.click(bar.getByRole('button', { name: 'Add', exact: true }), 700)
  await s.click(page.getByRole('menu').last().getByRole('menuitem', { name: item }), 1500)
}
/** Jump to: type the name, open the option whose accessible name matches. */
async function jump(query, option) {
  await s.click(bar.getByRole('button', { name: 'Jump to' }), 500)
  await page.getByRole('combobox', { name: 'Jump to' }).pressSequentially(query, { delay: 40 })
  await s.wait(900)
  await s.click(page.getByRole('option', { name: option }), 2500)
}
/** One line in a Workspace's Terminal; waits for `until` in its output. */
async function run(workspace, line, until) {
  const input = page.getByRole('textbox', { name: `Command for ${workspace}` })
  await s.type(input, line, 25)
  await input.press('Enter')
  await page.getByRole('log').last().getByText(until).last().waitFor({ timeout: 60000 })
  await s.wait(2200)
}

try {
  s.pause()
  await center()
  const home = bar.getByRole('navigation', { name: 'Location' }).getByRole('button', { name: 'Home', exact: true })
  if (await home.count()) await s.click(home, 1500)
  await tab('Stores', 1500)
  s.resume()

  // ---- 1. New Store ----
  await s.caption('Create and view: make each thing in the UI, then see where it shows up')
  await s.wait(2500)
  await s.caption(`1. New Store: SQLite, named ${N.store}, on the ${N.machine} machine`)
  await s.click(page.getByRole('button', { name: 'New Store', exact: true }), 1200)
  let d = dialog()
  await s.point(d.getByRole('radio', { name: /^SQLite/ }))
  await s.type(d.getByRole('textbox', { name: 'Name' }), N.store)
  await s.click(d.getByRole('radio', { name: new RegExp(`^${N.machine}`) }), 1000)
  await s.shot('new-store-dialog')
  await s.click(d.getByRole('button', { name: 'Create Store' }), 300)
  await gone()
  await page.getByRole('heading', { name: N.store }).first().waitFor({ timeout: 60000 }).catch(() => {})
  await s.wait(1500)
  await s.caption(`Its page: SQLite on ${N.machine}, no projects yet`)
  await s.point(page.getByText(`SQLite on`).first())
  await s.wait(1500)
  await s.point(page.getByText('No projects yet').first())
  await s.wait(1500)
  await s.shot('store-page-empty')
  await s.caption('On Stores: its row, with the SQLite mark and its machine')
  await s.click(bar.getByRole('navigation', { name: 'Location' }).getByRole('button', { name: 'Stores', exact: true }), 2000)
  await s.point(page.getByText(N.store, { exact: true }).last())
  await s.wait(2500)
  await s.shot('stores-row')

  // ---- 2. Add a project ----
  await s.caption('2. Add a project from a folder on this Mac')
  await s.click(page.getByText(N.store, { exact: true }).last(), 2000)
  await s.click(page.getByRole('button', { name: 'Add project' }), 1200)
  d = dialog()
  await s.type(d.getByRole('textbox', { name: 'Project name' }), N.project)
  await s.type(d.getByRole('textbox', { name: 'Source folder (optional)' }), shown(SAMPLE_DIR), 25)
  await s.shot('add-project-dialog')
  await s.click(d.getByRole('button', { name: 'Create project' }), 300)
  await gone()
  await page.getByText(`Added ${N.project}`).first().waitFor({ timeout: 60000 })
  await s.wait(1500)
  await s.caption(`Added: ${N.store} now lists ${N.project}`)
  await s.point(page.getByText(N.project, { exact: true }).last())
  await s.wait(2000)
  await s.click(page.getByRole('button', { name: 'Open', exact: true }).first(), 2500)
  await s.caption('The project: Branch main, its size and one Commit')
  await s.point(page.getByText('main', { exact: true }).first())
  await s.wait(1200)
  await s.point(page.getByText(/\b1 commit\b/).last())
  await s.wait(2000)
  await s.shot('project-files')
  await s.caption('History: one Commit on main')
  await tab('History', 3000)
  await s.shot('history-one')

  // ---- 3. New Sandbox ----
  await s.caption(`3. New Sandbox ${N.box} on ${N.machine}`)
  await add('New Sandbox')
  d = dialog()
  await s.point(d.getByText(N.machine, { exact: true }).first())
  await s.type(d.getByRole('textbox', { name: 'Name' }), N.box)
  await s.shot('new-sandbox-dialog')
  await s.caption('Its progress shows on the button and in the chip at the top')
  await s.click(d.getByRole('button', { name: 'Create', exact: true }), 0)
  await gone()
  await page.waitForFunction((n) => !document.querySelector('header')?.textContent?.includes(`Creating Sandbox ${n}`), N.box, { timeout: 120000 }).catch(() => {})
  await s.wait(1500)
  await s.caption(`${N.machine} now holds one more Sandbox`)
  await s.point(page.getByText(/^\d+ Sandboxes$/).first())
  await s.wait(2500)
  await s.shot('machines-holds')

  // ---- 4. Fork a Branch and mount it ----
  await s.caption(`4. Fork a Branch: ${N.project} › Workspaces › Mount a Workspace`)
  await jump(N.project, new RegExp(`^${N.project}`))
  await tab('Workspaces', 2000)
  await s.click(panel().getByRole('button', { name: 'Mount a Workspace' }), 2500)
  d = dialog()
  await s.caption(`Fork new: Branch ${N.branch} from main, in Sandbox ${N.box}`)
  await s.point(d.getByText('Fork new', { exact: true }))
  await s.wait(1000)
  await s.type(d.getByRole('textbox', { name: 'New Branch name' }), N.branch)
  await s.click(d.getByRole('radio', { name: new RegExp(`^${N.box}`) }), 1200)
  await s.shot('mount-dialog')
  await s.click(d.getByRole('button', { name: /^Fork and mount/ }), 300)
  await gone()
  await page.getByRole('textbox', { name: `Command for ${N.branch}` }).waitFor({ timeout: 60000 })
  await s.wait(1500)
  await s.caption(`The Workspaces rail: Sandbox ${N.box}, then its Workspace ${N.branch}`)
  const rail = page.getByRole('navigation', { name: 'Workspaces' })
  await s.point(rail.getByText(N.box, { exact: true }))
  await s.wait(1200)
  await s.point(rail.getByText(N.branch, { exact: true }))
  await s.wait(1800)
  await s.shot('workspaces-rail')
  await s.caption('Its Terminal runs in the Sandbox')
  await run(N.branch, 'node list.js', 'Tomato soup')
  await s.caption(`Change a recipe on ${N.branch}`)
  await run(N.branch, 'echo "Spicy: add 2 chopped chilies." >> chili.txt && tail -2 chili.txt', 'Spicy: add')
  await s.shot('terminal')
  await s.caption('Files: the tree, and what changed')
  await s.click(page.getByRole('tab', { name: /^Files/ }).last(), 1500)
  await s.click(page.getByText('chili.txt', { exact: true }).last(), 2500)
  await s.shot('files-diff')
  await s.caption(`Commit it to ${N.branch}`)
  await s.click(page.getByRole('button', { name: 'Commit', exact: true }), 1200)
  await s.type(dialog().getByRole('textbox', { name: 'Commit message' }), 'Make the chili spicy')
  await s.click(dialog().getByRole('button', { name: 'Commit', exact: true }), 300)
  await gone()
  await s.wait(2000)

  // ---- 5. History with two Branches ----
  await s.caption(`5. History: main and ${N.branch}, two Branches`)
  await tab('History', 2500)
  await s.point(panel().getByRole('button', { name: /Branches, main included/ }))
  await s.wait(1500)
  await s.click(panel().getByRole('button', { name: `Open the ${N.branch} branch` }), 3000)
  await s.shot('history-two')
  await s.caption('')
  await s.wait(800)
} catch (error) {
  console.log(`ERROR ${String(error?.message ?? error).split('\n')[0].replace(/https?:\/\/\S*/g, '<url>')}`)
  await page.screenshot({ path: join(SHOTS_DIR, 'ERROR.png') }).catch(() => {})
  process.exitCode = 1
} finally {
  await s.finish()
  console.log('captions (film time, before speedup):')
  for (const m of s.marks) console.log(`  ${m.at.toFixed(1).padStart(6)}s  ${m.text}`)
  const { pageErrors, console: logs, requests } = s.seen
  console.log(`page errors: ${pageErrors.length}`); for (const e of pageErrors) console.log(`  ${e}`)
  console.log(`console errors/warnings: ${logs.length}`); for (const e of logs) console.log(`  ${e}`)
  console.log(`failed requests / refused calls: ${requests.length}`); for (const e of requests) console.log(`  ${e}`)
  if (pageErrors.length) process.exitCode = 1
}
