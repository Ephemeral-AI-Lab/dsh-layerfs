#!/usr/bin/env node
// Walk-through video for docs/guide/tutorials/02-review.md. It replays the results of the recorded
// run (project tutorial/tiny-site, 2026-12-10): no agent runs, nothing is mounted or committed. The
// Mount a Workspace and New Sandbox dialogs are filled in and cancelled; everything else is read only.
//   DSH_LAYERFS_DEV_DIR=<dir with url.txt> node tools/guide/video/02-review.mjs [--out docs/guide/tutorials/video/02-review.mp4]
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { devUrl, dismiss } from '../../ui.mjs'

const SESSION = process.env.TUTORIAL_SESSION ?? 'session-10686abd-2403-466b-9fde-c0ee9059eb31'
const SHORT = SESSION.replace(/^session-/, '').slice(0, 8)
const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const args = process.argv.slice(2)
const flag = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback }
const out = resolve(flag('--out', fileURLToPath(new URL('../../../docs/guide/tutorials/video/02-review.mp4', import.meta.url))))

// ---- the recording kit (the same in each tutorial's recorder) ----
/**
 * recordVideo needs Playwright's own ffmpeg build (ffmpeg-<revision>/ffmpeg-mac). When it is not
 * installed, point PLAYWRIGHT_BROWSERS_PATH at a scratch folder whose ffmpeg-mac is this computer's
 * ffmpeg (it must have libvpx; the browser is the system Chrome, so nothing else is read from there).
 * Run before playwright-core loads.
 */
function ffmpegShim() {
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(homedir(), 'Library/Caches/ms-playwright')
  const browsers = JSON.parse(readFileSync(new URL('../../../node_modules/playwright-core/browsers.json', import.meta.url), 'utf8'))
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
/** In the page: a visible mouse pointer, a caption bar, and private paths shown short. */
function pageKit(pairs) {
  const swap = (s) => { if (!s) return s; for (const [from, to] of pairs) if (s.includes(from)) s = s.split(from).join(to); return s }
  const mask = () => {
    if (!document.body) return
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let n = w.nextNode(); n; n = w.nextNode()) { const v = swap(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v }
    for (const el of document.querySelectorAll('input, textarea')) { const v = swap(el.value); if (v !== el.value) el.value = v }
  }
  const boot = () => {
    if (document.getElementById('guide-cursor')) return
    const c = document.createElement('div')
    c.id = 'guide-cursor'
    Object.assign(c.style, { position: 'fixed', left: '-40px', top: '-40px', width: '18px', height: '18px', marginLeft: '-9px', marginTop: '-9px', borderRadius: '9px',
      background: 'rgba(229,72,77,0.35)', border: '2px solid #e5484d', pointerEvents: 'none', zIndex: '2147483647', transition: 'transform 120ms' })
    document.body.append(c)
    addEventListener('mousemove', (e) => { c.style.left = `${e.clientX}px`; c.style.top = `${e.clientY}px` }, true)
    addEventListener('mousedown', () => { c.style.transform = 'scale(0.7)' }, true)
    addEventListener('mouseup', () => { c.style.transform = '' }, true)
    setInterval(mask, 250)
  }
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', boot); else boot()
}
function pathPairs() {
  const pairs = []
  const dev = process.env.DSH_LAYERFS_DEV_DIR?.replace(/\/$/, '')
  if (dev) for (const p of new Set([dev, dev.replace(/^\/private(?=\/)/, ''), `/private${dev}`])) pairs.push([p, '~/.dev-guide'])
  pairs.push([homedir(), '~'])
  return pairs.sort((a, b) => b[0].length - a[0].length)
}
async function studio() {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true })
  const dir = mkdtempSync(join(tmpdir(), 'guide-video-'))
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: 'en-US',
    recordVideo: { dir, size: { width: 1440, height: 900 } } })
  await context.addInitScript(() => { try { localStorage.setItem('dsh-layerfs:debug', '1') } catch {} })
  await context.addInitScript(pageKit, pathPairs())
  const page = await context.newPage()
  const t0 = Date.now()
  const cuts = []
  let cutFrom = null
  const s = {
    page,
    wait: (ms = 1500) => page.waitForTimeout(ms),
    /** Leave out of the film what happens until `resume` (loading). */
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
    /** Move the pointer to an element at a person's pace. */
    async point(locator) {
      const loc = locator.first()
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
    async type(locator, text) {
      await s.point(locator)
      await locator.first().click()
      await locator.first().press('ControlOrMeta+a')
      await locator.first().pressSequentially(text, { delay: 40 })
      await page.waitForTimeout(800)
    },
    async scroll(dy, steps = 6) {
      await page.mouse.move(860, 450, { steps: 15 })
      for (let i = 0; i < steps; i++) { await page.mouse.wheel(0, dy / steps); await page.waitForTimeout(90) }
      await page.waitForTimeout(900)
    },
    async tab(name) { await s.click(page.getByRole('tab', { name, exact: true }), 2200) },
    async session(id) {
      s.pause()
      await page.evaluate((x) => window.__dshLayerfs?.openSession(x), id)
      await page.waitForTimeout(3000)
      s.resume()
    },
    async projects() {
      const lfs = page.getByRole('button', { name: 'Show LayerFS projects' })
      if (await lfs.isVisible().catch(() => false)) await s.click(lfs)
      await page.getByRole('region', { name: 'LayerFS Projects' }).waitFor({ timeout: 15000 })
    },
    /** Write the film: drop the cut stretches, then H.264. */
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

const s = await studio()
const { page } = s
try {
  await s.session(SESSION)
  await s.caption('Tutorial 2 replays the results of an earlier run (2026-12-10): no agent runs, nothing is mounted or committed.')
  await s.projects()
  await s.wait(2500)

  await s.caption('1. Who did what: the 3 subagents menu lists each subagent and its task')
  await s.tab('Chat')
  await s.click(page.getByRole('button', { name: /subagents$/ }), 3000)
  await s.point(page.getByText('w-parser: parser module and tests'))
  await s.wait(1500)
  await page.keyboard.press('Escape')
  await s.wait(800)

  await s.caption('2. Call by call: Trajectory lists the main agent\'s tool calls and the LayerFS calls under them')
  await s.tab('Trajectory')
  await s.wait(2000)
  await s.click(page.getByRole('checkbox', { name: 'Only LayerFS writes' }), 2500)
  await s.caption('Only LayerFS writes hides the reads; each turn ends in a Turn checkpoint')
  await s.scroll(600)
  await s.wait(1500)
  await s.click(page.getByRole('checkbox', { name: 'Only LayerFS writes' }), 1200)

  await s.caption('3. How the work branched: History draws the Branches against time')
  await s.tab('History')
  await s.wait(2500)
  await s.caption('try-toc: the table of contents, tried on a side Branch')
  await s.click(page.getByRole('button', { name: 'Open the try-toc branch' }), 3000)
  await s.caption('my-edit: the reader\'s own edit, two changed paths')
  await s.click(page.getByRole('button', { name: 'Open the my-edit branch' }), 3500)

  await s.caption('4. The files, at any Commit: Files, with Blame and a file\'s History')
  await s.tab('Files')
  await s.wait(1500)
  await s.click(page.getByRole('treeitem', { name: /^site/ }), 1200)
  await s.click(page.getByRole('treeitem', { name: /index\.html/ }), 2000)
  await s.click(page.getByRole('tab', { name: 'History', exact: true }).last(), 2500)
  const other = page.getByRole('checkbox', { name: 'Include other branches' })
  if (!(await other.isChecked().catch(() => true))) await s.click(other, 2500)
  await s.caption('Include other branches: the same file as try-toc changed it')
  await s.wait(2500)

  await s.caption('5. Every call: LayerFS › Logs, filtered to this session')
  await s.click(page.getByRole('navigation', { name: 'Global panels' }).getByRole('button', { name: 'LayerFS', exact: true }), 2500)
  const home = page.locator('header[aria-label="Home navigation"]').getByRole('navigation', { name: 'Location' }).getByRole('button', { name: 'Home', exact: true })
  if (await home.count()) await s.click(home, 2000)
  await s.click(page.getByRole('group', { name: 'Logs, Settings and Refresh' }).getByRole('button', { name: 'Logs', exact: true }), 2500)
  await s.click(page.getByRole('navigation', { name: 'Callers' }).getByRole('button', { name: new RegExp(`^${SHORT}`) }), 2000)
  s.pause()
  for (let i = 0; i < 20; i++) {
    if (await page.getByRole('table', { name: 'Calls' }).getByRole('row').count() > 12) break
    const more = page.getByRole('button', { name: 'Load older calls' })
    if (!(await more.isVisible().catch(() => false))) break
    await more.click()
    await page.waitForTimeout(2500)
  }
  s.resume()
  await s.caption('An older session\'s calls show after Load older calls; the chips count them by kind')
  await s.wait(3000)
  await s.scroll(500)
  await s.wait(1200)

  await s.caption('6. Your own edit: the session\'s Workspaces tab › Mount a Workspace')
  await s.session(SESSION)
  await s.tab('Workspaces')
  await s.click(page.getByRole('button', { name: 'Mount a Workspace' }), 2500)
  const d = page.getByRole('dialog', { name: 'Mount a Workspace' })
  await s.caption('New Sandbox…: on docker, named review (cancelled here)')
  await s.click(d.getByRole('button', { name: 'New Sandbox…' }), 2000)
  const nd = page.getByRole('dialog', { name: 'New Sandbox' })
  await s.type(nd.getByRole('textbox', { name: 'Name' }), 'review')
  await s.wait(1500)
  await s.click(nd.getByRole('button', { name: 'Cancel' }), 1200)
  await s.caption('With a Sandbox chosen: fork my-edit from the session Branch (cancelled here)')
  await s.click(d.getByRole('radiogroup', { name: 'Sandbox' }).getByRole('radio', { name: /^work / }), 2500)
  await s.click(d.getByRole('tab', { name: 'Fork a new Branch' }), 800)
  await s.type(d.getByRole('textbox', { name: 'New Branch name' }), 'my-edit')
  await s.point(d.getByRole('button', { name: 'Fork and mount' }))
  await s.wait(2000)
  await s.click(d.getByRole('button', { name: 'Cancel' }), 1200)
  await s.caption('In our run: 145 tests passed, the edit was committed on my-edit')
  await s.tab('History')
  await s.click(page.getByRole('button', { name: 'Open the my-edit branch' }), 3500)

  await s.caption('7. The agent brought my-edit in, ran 145 tests and published a Layer to main')
  await s.tab('Chat')
  s.pause()
  await page.getByText(/^Published Layer on/).first().scrollIntoViewIfNeeded().catch(() => {})
  s.resume()
  await s.wait(3500)
  await s.caption('History: main gains L2, with a dotted Publish line from the session Branch')
  await s.tab('History')
  await s.point(page.getByText('L2', { exact: true }))
  await s.wait(2500)
  await s.caption('Stats: the project\'s storage after the publish')
  await s.tab('Stats')
  await s.wait(3500)
  await s.caption('Clean up: delete your Sandbox review from docker\'s Workspaces tab; the Branch my-edit stays.')
  await s.wait(3000)
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  await s.finish()
}
