#!/usr/bin/env node
// Demo video Part 1, a tour of Center: Home, Machines (docker, this computer), Stores (demo-starter,
// guide-notes), the project bookshelf (its Branches and History) and the Workspaces rail. VIEW ONLY:
// nothing is created, changed or removed; nothing is mounted. Other items in the home (more Stores,
// Sandboxes) may show in the lists; the script does not depend on them.
// Needs the demo fixture: Store demo-starter (SQLite on docker) with project bookshelf (Branches main,
// add-ratings, fix-empty-title), Sandbox guide-box on docker, Store guide-notes on this computer.
// At each caption it saves a full-page screenshot (left out of the film) to <out without .mp4>-shots/,
// and it prints page errors, console errors and warnings, and failed requests at the end (a page error
// fails the run).
//   DSH_LAYERFS_DEV_DIR=<dir with url.txt> node tools/guide/video/06-tour.mjs [--out <mp4>]
//   TH=0.06 GAP=0.6 python3 tools/guide/video/speedup.py <mp4> <fast mp4> 2.2 2.0   (about 41 s, each caption about 2 s)
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { devUrl, dismiss } from '../../ui.mjs'

const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const args = process.argv.slice(2)
const flag = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback }
const repo = fileURLToPath(new URL('../../../', import.meta.url))
const out = resolve(flag('--out', join(tmpdir(), 'part1.mp4')))
const SHOTS_DIR = out.replace(/\.mp4$/, '') + '-shots'
const SHOWN_HOME = '/Users/you'
const N = { docker: 'docker', host: 'macos-host', store: 'demo-starter', notes: 'guide-notes', project: 'bookshelf', box: 'guide-box',
  branches: ['main', 'add-ratings', 'fix-empty-title'] }

// ---- the recording kit (as in 03-machines-and-stores.mjs; here also screenshots at each caption and the page's errors) ----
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
/** In the page: a visible pointer, and private paths shown as examples. */
function pageKit({ pairs }) {
  const swap = (s) => { if (!s) return s; for (const [from, to] of pairs) if (s.includes(from)) s = s.split(from).join(to); return s }
  const text = (n) => { const v = swap(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v }
  const walk = (root) => {
    if (root.nodeType === 3) return text(root)
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let n = w.nextNode(); n; n = w.nextNode()) text(n)
  }
  const boot = () => {
    if (document.getElementById('guide-cursor')) return
    walk(document.body)
    new MutationObserver((list) => { for (const m of list) { if (m.type === 'characterData') text(m.target); else m.addedNodes.forEach(walk) } })
      .observe(document.body, { subtree: true, childList: true, characterData: true })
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
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, locale: 'en-US',
    recordVideo: { dir, size: { width: 1440, height: 900 } } })
  await context.addInitScript(() => { try { localStorage.setItem('dsh-layerfs:debug', '1') } catch {} })
  await context.addInitScript(pageKit, { pairs: pathPairs() })
  const page = await context.newPage()
  const problems = []
  let pageErrors = 0
  const clean = (s) => String(s).replace(/https?:\/\/\S*/g, '<url>').split(homedir()).join(SHOWN_HOME)
  page.on('pageerror', (e) => { pageErrors++; problems.push(`pageerror ${clean(e.message)}`) })
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(`console.${m.type()} ${clean(m.text()).slice(0, 400)}`) })
  page.on('requestfailed', (r) => { if (!/ERR_ABORTED/.test(r.failure()?.errorText ?? '')) problems.push(`request failed ${r.method()} ${clean(new URL(r.url()).pathname)} ${r.failure()?.errorText ?? ''}`) })
  page.on('response', (r) => { if (r.status() >= 400) problems.push(`HTTP ${r.status()} ${r.request().method()} ${clean(new URL(r.url()).pathname)}`) })
  mkdirSync(SHOTS_DIR, { recursive: true })
  const t0 = Date.now()
  const cuts = []
  let cutFrom = null
  let shotNo = 0
  const s = {
    page,
    wait: (ms = 1500) => page.waitForTimeout(ms),
    /** Leave out of the film what happens until `resume` (loading, waiting, screenshots). */
    pause() { cutFrom = (Date.now() - t0) / 1000 },
    resume() { if (cutFrom !== null) cuts.push([cutFrom + 0.3, (Date.now() - t0) / 1000 - 0.2]); cutFrom = null },
    /** A full-page screenshot for checking the page, cut out of the film. */
    async shot(what) {
      s.pause()
      shotNo++
      await page.screenshot({ path: join(SHOTS_DIR, `${String(shotNo).padStart(2, '0')}-${what}.png`), fullPage: true }).catch((e) => problems.push(`screenshot ${what}: ${clean(e.message)}`))
      s.resume()
    },
    /** The caption bar's text, then (after the page settles) a screenshot named `what`. */
    async caption(text, what) {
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
      if (what) { await page.waitForTimeout(600); await s.shot(what) }
    },
    async point(locator, ms = 350) {
      const loc = locator.first()
      await loc.waitFor({ timeout: 30000 })
      await loc.scrollIntoViewIfNeeded().catch(() => {})
      const box = await loc.boundingBox()
      if (box) await page.mouse.move(box.x + Math.min(box.width / 2, 60), box.y + box.height / 2, { steps: 25 })
      await page.waitForTimeout(ms)
    },
    async click(locator, after = 1500) {
      await s.point(locator)
      await locator.first().click()
      await page.waitForTimeout(after)
    },
    async finish() {
      const video = page.video()
      await context.close()
      const webm = join(dir, 'film.webm')
      await video.saveAs(webm)
      await browser.close()
      const keep = cuts.filter(([a, b]) => b - a > 0.2)
      const filter = keep.length
        ? `select='not(${keep.map(([a, b]) => `between(t,${a.toFixed(2)},${b.toFixed(2)})`).join('+')})',setpts=N/FRAME_RATE/TB`
        : 'null'
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', webm, '-vf', filter, '-c:v', 'libx264', '-preset', 'slow', '-crf', '30',
        '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', out])
      rmSync(dir, { recursive: true, force: true })
      if (shim) rmSync(shim, { recursive: true, force: true })
      console.log(`wrote ${clean(out)} and ${shotNo} screenshots in ${clean(SHOTS_DIR)}`)
      console.log(problems.length ? `page problems (${problems.length}):\n  ${[...new Set(problems)].join('\n  ')}` : 'page problems: none')
      if (pageErrors) process.exitCode = 1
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

const s = await studio()
const { page } = s
const bar = page.locator('header[aria-label="Home navigation"]')
const crumb = (name) => bar.getByRole('navigation', { name: 'Location' }).getByRole('button', { name, exact: true })
const homeTab = (name) => page.getByRole('tablist', { name: 'Projects, Stores and Machines' }).getByRole('tab', { name: new RegExp(`^${name}`) })
const panel = () => page.getByRole('tabpanel').last()
const heading = (name) => page.getByRole('heading', { name, level: 1, exact: true })

try {
  // ---- 1. Home ----
  s.pause()
  const center = page.getByRole('navigation', { name: 'Global panels' }).getByRole('button', { name: 'LayerFS', exact: true })
  await center.waitFor({ timeout: 30000 })
  s.resume()
  await s.caption('LayerFS in DeepSeek Harness: what it keeps for you, at a glance')
  await s.click(center, 2000)
  s.pause()
  // Center opens where it was left: start from Home's Projects
  if (await crumb('Home').count()) await crumb('Home').first().click()
  await homeTab('Projects').first().click()
  await page.getByRole('table', { name: 'Projects' }).waitFor({ timeout: 30000 })
  await page.waitForTimeout(1200)
  s.resume()
  await s.caption('LayerFS in DeepSeek Harness: what it keeps for you, at a glance', 'home')
  await s.point(page.getByRole('rowgroup', { name: N.project }), 1800)
  await s.caption('Each project, the Store that holds it, its history and size', 'home-projects')
  await s.wait(1800)

  // ---- 2. Machines ----
  await s.click(homeTab('Machines'), 1800)
  const dockerRow = panel().getByRole('rowgroup', { name: N.docker })
  const hostRow = panel().getByRole('rowgroup', { name: N.host })
  await s.caption('Machines: where Stores live and Sandboxes run', 'machines')
  await s.point(dockerRow.getByRole('button', { name: N.docker, exact: true }), 1500)
  await s.caption('docker runs Sandboxes in Linux namespaces; macos-host is this computer', 'machines-marks')
  await s.point(hostRow.getByRole('button', { name: N.host, exact: true }), 1800)
  await s.caption('Each shows its state, memory and disk', 'machines-stats')
  await s.point(dockerRow.getByRole('cell').nth(1), 900)
  await s.point(dockerRow.getByRole('meter', { name: 'Memory use' }), 900)
  await s.point(dockerRow.getByRole('img').first(), 1200)
  await s.click(dockerRow.getByRole('button', { name: N.docker, exact: true }), 300)
  s.pause()
  await heading(N.docker).waitFor({ timeout: 30000 })
  await page.locator('[data-machine-facts]').first().waitFor({ timeout: 30000 })
  await page.waitForTimeout(1200)
  s.resume()
  await s.caption('docker: its cores, memory and disk at the top', 'docker')
  await s.point(page.locator('[data-machine-facts]'), 2200)
  await s.caption('Its Workspaces, the Stores kept on it, its images', 'docker-tabs')
  await s.point(page.getByRole('tablist', { name: `Sections of ${N.docker}` }), 2000)

  // ---- 3. Stores ----
  await s.click(crumb('Home'), 1200)
  await s.click(homeTab('Stores'), 1800)
  const storeRow = (name) => panel().getByRole('row', { name: new RegExp(` ${name} `) })
  await s.caption('Stores hold your projects and all their history', 'stores')
  await s.point(storeRow(N.store), 1500)
  await s.caption('demo-starter is SQLite on docker; guide-notes is on this computer', 'stores-where')
  await s.point(storeRow(N.store).getByRole('button', { name: `Open ${N.docker} on Machines` }), 1300)
  await s.point(storeRow(N.notes).getByRole('button', { name: `Open ${N.host} on Machines` }), 1600)
  await s.click(storeRow(N.store).getByRole('button', { name: N.store, exact: true }), 300)
  s.pause()
  await heading(N.store).waitFor({ timeout: 30000 })
  await page.getByRole('table', { name: 'Projects' }).waitFor({ timeout: 30000 })
  await page.waitForTimeout(1200)
  s.resume()
  await s.caption('demo-starter: its size, projects and Branches', 'store')
  await s.point(page.getByText('Size', { exact: true }), 1500)
  await s.caption('Backups of the whole Store show here', 'store-backups')
  await s.point(page.getByRole('heading', { name: 'Backups', level: 2 }), 1800)
  await s.caption('Its project: bookshelf', 'store-projects')
  const projectButton = page.getByRole('table', { name: 'Projects' }).getByRole('button', { name: N.project, exact: true })
  await s.point(projectButton, 1300)

  // ---- 4. The project ----
  await s.click(projectButton, 300)
  s.pause()
  await heading(N.project).waitFor({ timeout: 30000 })
  const branchButton = page.getByRole('button', { name: 'Branch' })
  await branchButton.first().waitFor({ timeout: 30000 })
  await page.waitForTimeout(1200)
  s.resume()
  await s.caption('bookshelf: its files, on main', 'project')
  await s.wait(1500)
  await s.click(branchButton, 900)
  await s.caption('Its Branches: main, and work beside it', 'project-branches')
  for (const b of N.branches) await s.point(page.getByRole('menu').last().getByRole('menuitem', { name: new RegExp(`^${b} `) }), 700)
  await s.wait(800)
  await page.keyboard.press('Escape')
  await s.wait(500)
  const historyTab = page.getByRole('tablist', { name: 'Project views' }).getByRole('tab', { name: 'History', exact: true })
  await s.click(historyTab, 300)
  s.pause()
  await page.getByRole('button', { name: `Open the ${N.branches[2]} branch` }).waitFor({ timeout: 30000 })
  await page.waitForTimeout(2500)
  s.resume()
  await s.caption('History draws every Branch beside main', 'history')
  await s.point(page.getByRole('button', { name: `Open the ${N.branches[1]} branch` }), 3000)
  await s.caption('fix-empty-title reached main; add-ratings has not yet', 'history-published')
  await s.point(page.getByRole('button', { name: `Open the ${N.branches[2]} branch` }), 1500)
  await s.point(page.getByRole('button', { name: `Open the ${N.branches[1]} branch` }), 1500)

  // ---- 5. Workspaces ----
  await s.click(page.getByRole('tablist', { name: 'Project views' }).getByRole('tab', { name: 'Workspaces', exact: true }), 1500)
  await s.caption('Workspaces: a Branch mounted in a Sandbox. Nothing mounts bookshelf now', 'project-workspaces')
  await s.point(page.getByRole('navigation', { name: 'Workspaces' }), 2000)
  await s.click(crumb(N.store), 300)
  s.pause()
  await heading(N.store).waitFor({ timeout: 30000 })
  await page.waitForTimeout(800)
  s.resume()
  await s.click(page.getByRole('button', { name: N.docker, exact: true }), 300)
  s.pause()
  await heading(N.docker).waitFor({ timeout: 30000 })
  const wsTab = page.getByRole('tablist', { name: `Sections of ${N.docker}` }).getByRole('tab', { name: /^Workspaces/ })
  if ((await wsTab.getAttribute('aria-selected')) !== 'true') await wsTab.click()
  const chip = page.locator(`[data-idle-sandboxes] [data-place="${N.box}"]`)
  await chip.waitFor({ timeout: 30000 })
  await page.waitForTimeout(1200)
  s.resume()
  await s.caption('On docker, Sandbox guide-box is ready for a Workspace', 'rail')
  await s.point(chip, 6000)
  await s.caption('')
  await s.wait(800)
} catch (error) {
  console.log(`ERROR ${String(error?.message ?? error).split('\n')[0].replace(/https?:\/\/\S*/g, '<url>')}`)
  await page.screenshot({ path: join(SHOTS_DIR, 'error.png') }).catch(() => {})
  process.exitCode = 1
} finally {
  await s.finish()
}
