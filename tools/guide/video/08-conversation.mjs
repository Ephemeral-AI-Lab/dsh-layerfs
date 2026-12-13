#!/usr/bin/env node
// Feature video, part 3: an existing conversation. Nothing is typed, sent, forked, restored or committed:
// it explores the LayerFS parts of the guide fixture's session "Handbook notes"
// (tools/guide/fixture-session.mjs: Branch guide-notes in guide-notes/handbook and demo-starter/bookshelf,
// Workspace host:gn-notes, one refused call, the last turn's checkpoint writing both projects).
// Before a run, in the dev server's own state:
//   - the session is renamed "Handbook notes" (DSH's row menu › Rename);
//   - the plugin's state folder for that server holds the session's bindings and receipts
//     (bindings.json, sessions/, trace/outputs/ copied from the fixture server's state folder).
// Every caption point also writes a screenshot to --shots <dir> (default: beside --out, <name>-shots/),
// cut out of the film. Page errors, console errors and warnings, and failed requests are printed at the
// end; a page error fails the run.
//   DSH_LAYERFS_DEV_DIR=<dir with url.txt> node tools/guide/video/08-conversation.mjs [--out <mp4>] [--shots <dir>]
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { devUrl, dismiss } from '../../ui.mjs'

const SESSION_TITLE = process.env.GUIDE_SESSION_TITLE ?? 'Handbook notes'
const PROJECT = 'guide-notes/handbook'
const OTHER = 'demo-starter/bookshelf'
const BRANCH = 'guide-notes'
const WS = 'gn-notes'
const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const args = process.argv.slice(2)
const flag = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback }
const repo = fileURLToPath(new URL('../../../', import.meta.url))
const out = resolve(flag('--out', join(tmpdir(), 'part3.mp4')))
const SHOTS = resolve(flag('--shots', join(dirname(out), `${basename(out, '.mp4')}-shots`)))
const SCRATCH = process.env.GUIDE_SCRATCH ?? tmpdir()
const SHOWN_HOME = '/Users/you'

// ---- the recording kit (as in 03-machines-and-stores.mjs, without its terminal card and tutorial shots) ----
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
/** In the page: a visible pointer, a caption bar, and private paths shown as examples. */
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
/** What went wrong in the page while filming (printed at the end). */
const problems = { pageErrors: [], console: [], requests: [] }
async function studio() {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true })
  const dir = mkdtempSync(join(tmpdir(), 'guide-video-'))
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, locale: 'en-US',
    recordVideo: { dir, size: { width: 1440, height: 900 } } })
  await context.addInitScript(() => { try { localStorage.setItem('dsh-layerfs:debug', '1') } catch {} })
  await context.addInitScript(pageKit, { pairs: pathPairs() })
  const page = await context.newPage()
  const hide = (s) => String(s).replace(/https?:\/\/\S*/g, '<url>')
  page.on('pageerror', (e) => problems.pageErrors.push(hide(e.message)))
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.console.push(`${m.type()}: ${hide(m.text()).slice(0, 300)}`) })
  page.on('response', (r) => { if (r.status() >= 400) problems.requests.push(`${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`) })
  page.on('requestfailed', (r) => { if (!/ERR_ABORTED/.test(r.failure()?.errorText ?? '')) problems.requests.push(`failed ${new URL(r.url()).pathname}: ${r.failure()?.errorText}`) })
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
    /** A full-page screenshot to the shots folder, cut out of the film. */
    async snap(what) {
      s.pause()
      mkdirSync(SHOTS, { recursive: true })
      await page.screenshot({ path: join(SHOTS, `${String(++shotNo).padStart(2, '0')}-${what}.png`), fullPage: true }).catch(() => {})
      s.resume()
    },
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
      if (what) { await page.waitForTimeout(400); await s.snap(what) }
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
    async finish() {
      const video = page.video()
      await context.close()
      const webm = join(dir, 'film.webm')
      await video.saveAs(webm)
      await browser.close()
      const keep = cuts.filter(([a, b]) => b - a > 0.2)
      writeFileSync(join(SCRATCH, 'cuts-08.json'), JSON.stringify(keep))
      const filter = keep.length
        ? `select='not(${keep.map(([a, b]) => `between(t,${a.toFixed(2)},${b.toFixed(2)})`).join('+')})',setpts=N/FRAME_RATE/TB`
        : 'null'
      mkdirSync(dirname(out), { recursive: true })
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', webm, '-vf', filter, '-c:v', 'libx264', '-preset', 'slow', '-crf', '30',
        '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', out])
      rmSync(dir, { recursive: true, force: true })
      if (shim) rmSync(shim, { recursive: true, force: true })
      console.log(`wrote ${out.split(homedir()).join(SHOWN_HOME)}`)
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
const tab = (name) => page.getByRole('tab', { name, exact: true }).first()
const picker = () => page.locator('[data-project-picker]').first()
const inspector = () => page.getByRole('complementary', { name: 'Record details' })
const dialog = () => page.getByRole('dialog').last()
/** A LayerFS call line under a tool call. */
const opLine = (text) => page.locator('[class*=opRow]').filter({ hasText: text })

/** Open a conversation tab, cutting the wait for `ready` out of the film. */
async function openTab(name, ready, after = 1500) {
  await s.click(tab(name), 300)
  s.pause()
  await ready().waitFor({ timeout: 30000 })
  await s.wait(800)
  s.resume()
  await s.wait(after)
}

try {
  // ---- 1. The conversation, and the projects it used ----
  const row = page.getByRole('treeitem', { name: new RegExp(`^${SESSION_TITLE}`) })
  s.pause()
  await row.waitFor({ timeout: 30000 }).catch(() => { throw new Error(`no session "${SESSION_TITLE}" in the sidebar (rename the fixture session first; see the note at the top)`) })
  s.resume()
  await s.caption('An existing conversation: what did its agent do in LayerFS?')
  await s.wait(1500)
  await s.click(row, 300)
  s.pause()
  await picker().waitFor({ timeout: 30000 }).catch(() => { throw new Error('the session shows no project picker: its bindings are not in this server\'s state (see the note at the top)') })
  if (!(await tab('Chat').getAttribute('aria-selected').then((v) => v === 'true'))) await tab('Chat').click()
  await s.wait(1500)
  s.resume()
  await s.caption('Its agent ran LayerFS commands from bash, like any other tool', 'chat')
  await s.wait(2500)
  await s.caption('The project picker: this conversation used two projects')
  await s.click(picker(), 1200)
  await s.point(page.getByRole('menuitem', { name: new RegExp(OTHER) }))
  await s.snap('picker')
  await s.wait(800)
  await s.click(page.getByRole('menuitem', { name: new RegExp(PROJECT) }), 1200)

  await s.caption('Trajectory: each tool call, with the LayerFS calls it made')
  await openTab('Trajectory', () => page.getByText('Turn checkpoint').first(), 1500)
  await s.snap('trajectory')
  await s.point(page.getByRole('toolbar', { name: 'Trajectory toolbar' }).locator('[class*=counts]').or(page.locator('[class*=timelineToggle] [class*=counts]')))
  await s.wait(1500)
  const last = opLine(`file write ${PROJECT}`).last()
  await last.scrollIntoViewIfNeeded()
  await s.wait(600)
  await s.caption('The last turn wrote both projects: each call is tagged with its project', 'both-projects')
  await s.point(opLine(`file write ${OTHER}`).last().locator('[data-project-tag]'))
  await s.wait(1200)
  await s.point(last.locator('[data-project-tag]'))
  await s.wait(1800)

  // ---- 2. History ----
  await s.caption(`History: every Branch, opened on the session's Branch ${BRANCH}`)
  await openTab('History', () => page.getByRole('button', { name: `Open the ${BRANCH} branch` }), 1200)
  await s.snap('history')
  await s.point(page.getByRole('button', { name: /Branches?, main included$/ }))
  await s.wait(1500)
  await s.point(page.getByRole('button', { name: `Open the ${BRANCH} branch` }))
  await s.wait(1500)

  // ---- 3. Workspaces ----
  await s.caption('Workspaces: where the agent mounted it (on this computer)')
  await openTab('Workspaces', () => page.locator(`[data-ws-item="host:${WS}"]`), 1000)
  await s.snap('workspaces')
  await s.point(page.getByText('This computer', { exact: true }))
  await s.wait(1000)
  await s.click(page.locator(`[data-ws-item="host:${WS}"]`), 1200)
  await s.caption('Its terminal keeps the commands the agent ran there', 'terminal')
  await s.point(page.getByText(/exit 125/).first())
  await s.wait(2000)
  await s.caption('⋯ holds Copy path, Open on machine page and Unmount…')
  await s.click(page.getByRole('button', { name: `More for ${WS}` }), 1000)
  await s.snap('ws-menu')
  await s.wait(1500)
  await page.keyboard.press('Escape')
  await s.wait(600)

  // ---- 4. Files ----
  await s.caption(`Files: the project as committed on ${BRANCH}`)
  await openTab('Files', () => page.getByRole('button', { name: 'Branch', exact: true }), 800)
  await s.snap('files')
  await s.point(page.getByRole('button', { name: 'Branch', exact: true }))
  await s.wait(1200)
  await s.click(page.getByRole('treeitem', { name: 'notes', exact: true }), 1000)
  await s.click(page.getByRole('treeitem', { name: 'draft.txt' }), 1500)
  await s.caption('draft.txt: written by file calls, then by a command in the Workspace', 'file')
  await s.wait(2500)

  // ---- 5. The last turn's checkpoint, and what the session changed ----
  await s.caption('The last turn\'s checkpoint: a new Commit in each project it wrote')
  await openTab('Trajectory', () => page.getByText('Turn checkpoint').first(), 600)
  const cp = page.locator('[data-row^="c:"]').last()
  // the list can still settle (scroll) right after the tab opens: click again until the inspector shows it
  for (let i = 0; i < 3; i++) {
    await cp.scrollIntoViewIfNeeded()
    await s.click(cp.locator('[class*=rowMain]'), 1000)
    if (await inspector().locator('[data-checkpoint-actions]').isVisible().catch(() => false)) break
  }
  s.pause()
  await inspector().locator('[data-checkpoint-actions]').waitFor({ timeout: 10000 })
  s.resume()
  await s.snap('checkpoint')
  await s.point(inspector().locator('[data-project-tag]').first())
  await s.wait(1000)
  await s.point(inspector().locator('[data-project-tag]').last())
  await s.wait(1000)
  await s.point(inspector().locator('[data-checkpoint-fork]').first())
  await s.wait(1200)
  await s.point(inspector().locator('[data-checkpoint-restore]').last())
  await s.caption('Fork from here or Restore to here: one pair per project')
  await s.wait(2200)

  await s.caption(`Compare main with ${BRANCH}: everything the session changed`)
  await openTab('History', () => page.getByRole('button', { name: `Open the ${BRANCH} branch` }), 400)
  await s.click(page.getByRole('button', { name: `Open the ${BRANCH} branch` }), 1200)
  await s.snap('commit')
  await s.wait(1200)
  await s.click(page.getByRole('button', { name: 'Compare', exact: true }), 300)
  s.pause()
  await dialog().getByText(/files? changed/).waitFor({ timeout: 30000 })
  await s.wait(800)
  s.resume()
  await s.snap('compare')
  await s.wait(1200)
  await s.click(dialog().getByText('/notes/index.md'), 1800)
  await s.click(dialog().getByRole('button', { name: /close/i }), 800)

  // ---- 6. The refused call ----
  await s.caption('One call was refused: sandbox get notes-box, NotFound')
  await openTab('Trajectory', () => page.getByText('Turn checkpoint').first(), 600)
  const refused = page.locator('[data-row^="r:"]').filter({ hasText: 'Refused: NotFound' }).first()
  await refused.scrollIntoViewIfNeeded()
  await s.point(refused.getByText('Refused: NotFound'))
  await s.wait(1200)
  const seq = (await refused.getAttribute('data-row')).split(':')[1]
  await s.click(page.locator(`[data-row="r:${seq}"] [class*=rowMain]`), 1000)
  await s.click(inspector().getByRole('tab', { name: 'LayerFS', exact: true }), 1000)
  await s.caption('A refusal changes nothing and binds nothing; Open in Logs shows the call')
  await s.point(inspector().getByRole('button', { name: 'Open in Logs' }))
  await s.snap('refused')
  await s.wait(2500)
  await s.caption('')
  await s.wait(800)
} catch (error) {
  console.log(`ERROR ${String(error?.message ?? error).split('\n')[0].replace(/https?:\/\/\S*/g, '<url>')}`)
  await page.screenshot({ path: join(SCRATCH, 'rec-08-error.png') }).catch(() => {})
  process.exitCode = 1
} finally {
  await s.finish()
  const { pageErrors, console: logs, requests } = problems
  console.log(`page errors: ${pageErrors.length}${pageErrors.map((e) => `\n  ${e}`).join('')}`)
  console.log(`console errors and warnings: ${logs.length}${[...new Set(logs)].map((e) => `\n  ${e}`).join('')}`)
  console.log(`failed requests: ${requests.length}${[...new Set(requests)].map((e) => `\n  ${e}`).join('')}`)
  if (pageErrors.length) process.exitCode = 1
}
