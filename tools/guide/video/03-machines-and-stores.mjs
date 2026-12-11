#!/usr/bin/env node
// Walk-through video for docs/guide/tutorials/03-machines-and-stores.md, filmed while doing the tutorial
// for real. It CREATES the Lima machine tutorial-box, connects the PostgreSQL Store notes-pg (from the
// CLI: no password is ever typed into the page), attaches docker and tutorial-box, makes projects
// journal and tasks, Sandboxes journal-a, journal-b, tasks-a, the SQLite Store tasks-sqlite (moved from
// docker to tutorial-box), and at the end deletes the Sandboxes, detaches and stops tutorial-box.
// Nothing is removed. Before a run: none of those names exist, database notes_pg exists and is empty,
// and NOTES_DIR (default ~/notes) holds README.md and todo.md.
// With --shots it also takes the tutorial's screenshots (tools/guide/shots/tutorial-3.mjs through
// tools/guide/shoot.mjs) at the moments they need; those stretches are cut out of the film. When a
// shot fails it waits for the file <scratch>/go (create it to go on) and says PAUSED.
//   DSH_LAYERFS_DEV_DIR=<dir with url.txt> PG_PASSWORD_FILE=<file> node tools/guide/video/03-machines-and-stores.mjs [--shots] [--out <mp4>]
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { devUrl, dismiss } from '../../ui.mjs'

const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const args = process.argv.slice(2)
const flag = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback }
const repo = fileURLToPath(new URL('../../../', import.meta.url))
const out = resolve(flag('--out', join(repo, 'docs/guide/tutorials/video/03-machines-and-stores.mp4')))
const SHOTS = args.includes('--shots')
// --from project: start at "Add a project" (Store connected, machines attached), for a second take whose film is joined to the first's
const FROM = flag('--from')
const SCRATCH = process.env.GUIDE_SCRATCH ?? tmpdir()

const N = { box: 'tutorial-box', pg: 'notes-pg', sqlite: 'tasks-sqlite', notes: 'journal', todo: 'tasks',
  sbA: 'journal-a', sbB: 'journal-b', sbC: 'tasks-a', a: 'on-box', b: 'on-docker', c: 'after-move' }
const PG_URL = process.env.PG_URL ?? 'postgresql://192.168.2.129:55440/notes_pg?sslmode=disable'
const NOTES_DIR = process.env.NOTES_DIR ?? join(homedir(), 'notes')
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
      writeFileSync(join(SCRATCH, 'cuts-03.json'), JSON.stringify(keep))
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

const MOD = 'tools/guide/shots/tutorial-3.mjs'
const s = await studio()
const { page } = s
const bar = page.locator('header[aria-label="Home navigation"]')
const dialog = () => page.getByRole('dialog').last()
const gone = () => page.getByRole('dialog').waitFor({ state: 'detached', timeout: 120000 }).catch(() => {})
const panel = () => page.getByRole('tabpanel').last()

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
const tab = (name, ms = 2000) => s.click(page.getByRole('tab', { name: new RegExp(`^${name}`) }), ms)
/** One line in a Workspace's Terminal; waits for `until` in its output. */
async function run(workspace, line, until) {
  const input = page.getByRole('textbox', { name: `Command for ${workspace}` })
  await s.type(input, line, 25)
  await input.press('Enter')
  await page.getByText(until).last().waitFor({ timeout: 60000 })
  await s.wait(2500)
}
/** Mount a Workspace dialog: Sandbox, (Branch main), New Branch name, Fork and mount. */
async function mount(sandboxRadio, branch, chooseMain = false) {
  const d = dialog()
  await s.click(d.getByRole('radio', { name: sandboxRadio }), 1800)
  if (chooseMain) {
    await s.click(d.getByRole('button', { name: 'Branch', exact: true }), 800)
    await s.click(page.getByRole('menu').last().getByRole('menuitem', { name: 'main (fork only)' }), 1200)
  }
  await s.type(d.getByRole('textbox', { name: 'New Branch name' }), branch)
  await s.click(d.getByRole('button', { name: 'Fork and mount' }), 300)
  await gone()
  await s.wait(2500)
}
async function deleteSandbox(name) {
  await s.click(page.getByRole('button', { name: `Actions for ${name}` }), 700)
  await s.click(page.getByRole('menu').last().getByRole('menuitem', { name: 'Delete Sandbox…' }), 2500)
  await s.click(dialog().getByRole('button', { name: 'Delete', exact: true }), 300)
  await gone()
  await s.wait(2500)
}

let d
try {
  if (!FROM) {
    await s.shots(MOD, ['t3-01-add-machine', 't3-04-connect-database'])
    await center()
    const home = bar.getByRole('navigation', { name: 'Location' }).getByRole('button', { name: 'Home', exact: true })
    if (await home.count()) await s.click(home, 1500)
    await s.caption('Tutorial 3: machines and Stores, where your projects live')
    await s.wait(2500)

    // ---- 1. Add a machine ----
    await s.caption('1. Add a machine: Add › New machine')
    await add('New machine')
    await s.wait(1000)
    await s.caption('Lima › Create: name tutorial-box, 2 CPUs, 2G of memory, 20G of disk')
    await s.click(dialog().getByRole('button', { name: 'Create Lima machine' }), 1200)
    const form = dialog().getByRole('form')
    await s.type(form.getByRole('textbox', { name: 'Name' }), N.box)
    await s.type(form.getByRole('textbox', { name: 'Memory' }), '2G')
    await s.point(form.getByText(/^This Mac has/))
    await s.wait(2500)
    await s.caption('Create: keep the dialog open while the VM boots (about 25 seconds; shortened here)')
    await s.click(form.getByRole('button', { name: 'Create', exact: true }), 4000)
    s.pause()
    await page.getByRole('heading', { name: N.box, level: 1, exact: true }).waitFor({ timeout: 180000 })
    s.resume()
    await s.caption('The machine starts by itself: Running, 2 cores, memory and disk')
    await s.wait(3500)
    await s.caption('Its tabs: Workspaces (Sandboxes), Stores, Images')
    await tab('Stores', 2500)
    await tab('Images', 3500)
    await tab('Workspaces', 2000)
    await s.shots(MOD, ['t3-02-machine-page', 't3-03-machine-images'])

    // ---- 2. One PostgreSQL Store on two machines ----
    await s.caption('2. Connect the database: Add › Connect a database')
    await add('Connect a database')
    d = dialog()
    await s.type(d.getByRole('textbox', { name: 'Name' }), N.pg)
    await s.type(d.getByRole('textbox', { name: 'Address' }), PG_URL, 25)
    await s.type(d.getByRole('textbox', { name: 'User' }), 'postgres')
    await s.caption('We leave the password out of the browser: Cancel, and connect from a terminal')
    await s.point(d.getByRole('textbox', { name: 'Password' }))
    await s.wait(2500)
    await s.click(d.getByRole('button', { name: 'Cancel' }), 800)
    await s.terminal([`$ layerfs store connect ${N.pg} '${PG_URL}' \\`, '    --user postgres --password-stdin < <password file>'])
    const pw = process.env.PG_PASSWORD_FILE
    if (!pw) throw new Error('set PG_PASSWORD_FILE')
    const r = spawnSync('layerfs', ['store', 'connect', N.pg, PG_URL, '--user', 'postgres', '--password-stdin'], { stdio: [openSync(pw, 'r'), 'pipe', 'pipe'], encoding: 'utf8' })
    if (r.status !== 0) throw new Error(`store connect: ${r.stderr}`)
    await s.wait(1500)
    await s.terminal([`$ layerfs store connect ${N.pg} '${PG_URL}' \\`, '    --user postgres --password-stdin < <password file>', r.stdout.trim()])
    await s.wait(3000)
    await s.terminal([])
    await s.shots(MOD, ['t3-05-attach-machines', 't3-06-add-project'])

    await s.caption(`Attach two machines: ${N.pg} › Machines › Attach machine`)
    await jump(N.pg, new RegExp(`^${N.pg} PostgreSQL`))
    await tab('Machines', 1500)
    await s.click(page.getByRole('button', { name: 'Attach machine' }), 1500)
    d = dialog()
    await s.click(d.getByRole('checkbox', { name: 'docker', exact: true }), 600)
    await s.click(d.getByRole('checkbox', { name: N.box, exact: true }), 1200)
    await s.caption('Attach and check: each machine is checked before it is saved')
    await s.click(d.getByRole('button', { name: 'Attach and check' }), 300)
    await gone()
    await s.wait(3000)

  } else {
    // a second take from the project on: notes-pg's page, its machines attached (the first take's film is kept up to here)
    s.pause()
    await center()
    await jump(N.pg, new RegExp(`^${N.pg} PostgreSQL`))
    await tab('Machines', 1500)
    s.resume()
    await s.shots(MOD, ['t3-06-add-project'])
  }
  await s.caption(`Add a project: ${N.notes}, from a folder on this Mac`)
  await s.click(page.getByRole('button', { name: 'Add project' }), 1200)
  d = dialog()
  await s.type(d.getByRole('textbox', { name: 'Project name' }), N.notes)
  await s.type(d.getByRole('textbox', { name: 'Source folder (optional)' }), shown(NOTES_DIR))
  await s.click(d.getByRole('button', { name: 'Create project' }), 300)
  await gone()
  await s.wait(2000)

  await s.caption(`A Sandbox on each machine: New Sandbox on the ${N.box} row`)
  await tab('Machines', 1500)
  await s.click(panel().getByRole('button', { name: 'New Sandbox' }).nth(1), 2000)
  await s.type(dialog().getByRole('textbox', { name: 'Name' }), N.sbA)
  await s.click(dialog().getByRole('button', { name: 'Create', exact: true }), 300)
  await gone()
  await s.wait(2000)
  await s.caption(`and on the docker row`)
  await s.click(panel().getByRole('button', { name: 'New Sandbox' }).nth(0), 2000)
  await s.type(dialog().getByRole('textbox', { name: 'Name' }), N.sbB)
  await s.click(dialog().getByRole('button', { name: 'Create', exact: true }), 300)
  await gone()
  await s.wait(3000)

  await s.caption(`Mount ${N.notes} in each: the project's Workspaces tab › Mount a Workspace`)
  await tab('Projects', 1500)
  await s.click(panel().getByRole('button', { name: N.notes, exact: true }), 2500)
  await tab('Workspaces', 2000)
  await s.click(panel().getByRole('button', { name: 'Mount a Workspace' }), 2500)
  await s.caption(`Sandbox ${N.sbA} (on ${N.box}), fork a new Branch ${N.a} from main`)
  await mount(new RegExp(`^${N.sbA} `), N.a)
  await s.caption('Its Terminal: which machine is this?')
  await run(N.a, 'echo "running on $(uname -n)"; cat README.md', /running on/)
  await s.caption(`+ to mount again: Sandbox ${N.sbB} (docker), Branch main, new Branch ${N.b}`)
  await s.click(page.getByRole('navigation', { name: 'Workspaces' }).getByRole('button', { name: 'Mount a Workspace' }), 2500)
  await mount(new RegExp(`^${N.sbB} `), N.b, true)
  await run(N.b, 'echo "running on $(uname -n)"; cat README.md', /running on/)
  await s.caption(`Same files from the same Store: ${N.a} runs in the Lima VM, ${N.b} in a Docker container`)
  await s.click(page.getByRole('tab', { name: new RegExp(`^${N.a} `) }), 3500)
  await s.shots(MOD, ['t3-07-two-sandboxes', 't3-08-machine-stores', 't3-09-store-machines'])

  // ---- Detach a machine ----
  await s.caption(`Detach a machine: ${N.pg} › Machines`)
  await jump(N.pg, new RegExp(`^${N.pg} PostgreSQL`))
  await tab('Machines', 2000)
  await s.caption('While a Sandbox of the Store is on a machine, its row says so instead of offering Detach')
  await s.point(panel().getByText(new RegExp(`is on ${N.box}: delete it`)))
  await s.wait(3500)
  await s.caption(`Delete the Sandbox: ⋯ › Delete Sandbox… (committed work stays on its Branch)`)
  await s.click(page.getByRole('button', { name: `Actions for ${N.sbA}` }), 700)
  await s.click(page.getByRole('menu').last().getByRole('menuitem', { name: 'Delete Sandbox…' }), 3500)
  await s.click(dialog().getByRole('button', { name: 'Delete', exact: true }), 300)
  await gone()
  await s.wait(2500)
  await s.shots(MOD, ['t3-10-detach-confirm'])
  await s.caption(`Now Detach shows on the ${N.box} row`)
  await s.click(page.getByRole('button', { name: `Detach ${N.box}` }), 2500)
  await s.click(dialog().getByRole('button', { name: 'Detach', exact: true }), 300)
  await gone()
  await s.wait(3000)
  await s.shots(MOD, ['t3-11-detached'])

  // ---- 3. Move a SQLite Store ----
  await s.caption(`3. Move a SQLite Store: Add › New Store, ${N.sqlite} on docker`)
  await add('New Store')
  d = dialog()
  await s.type(d.getByRole('textbox', { name: 'Name' }), N.sqlite)
  await s.click(d.getByRole('radio', { name: /^docker/ }), 1000)
  await s.click(d.getByRole('button', { name: 'Create Store' }), 300)
  await gone()
  await s.wait(2500)
  await s.caption(`Add project ${N.todo} from the same folder`)
  await s.click(page.getByRole('button', { name: 'Add project' }), 1200)
  d = dialog()
  await s.type(d.getByRole('textbox', { name: 'Project name' }), N.todo)
  await s.type(d.getByRole('textbox', { name: 'Source folder (optional)' }), shown(NOTES_DIR))
  await s.click(d.getByRole('button', { name: 'Create project' }), 300)
  await gone()
  await s.wait(2500)
  await s.shots(MOD, ['t3-12-move-dialog'])
  await s.caption(`⋯ › Move to…: choose ${N.box}`)
  await s.click(page.getByRole('button', { name: `${N.sqlite} actions` }), 700)
  await s.click(page.getByRole('menu').last().getByRole('menuitem', { name: 'Move to…' }), 2500)
  await s.click(dialog().getByRole('radio', { name: new RegExp(`^${N.box} `) }), 1500)
  await s.caption('Pull to this Mac, then push to the new machine')
  await s.point(dialog().getByText(/^Pull to this Mac/))
  await s.wait(2500)
  await s.click(dialog().getByRole('button', { name: `Move to ${N.box}` }), 300)
  await page.getByText(`Moved to ${N.box}`).first().waitFor({ timeout: 120000 })
  await s.wait(3000)

  await s.caption(`Use it there: ${N.todo} › Workspaces › Mount a Workspace`)
  await s.click(panel().getByRole('button', { name: N.todo, exact: true }), 2500)
  await tab('Workspaces', 2000)
  await s.click(panel().getByRole('button', { name: 'Mount a Workspace' }), 2500)
  await s.caption(`A SQLite project mounts only on its Store's machine: New Sandbox… on ${N.box}`)
  await s.wait(2000)
  await s.click(dialog().getByRole('button', { name: 'New Sandbox…' }), 2500)
  await s.type(dialog().getByRole('textbox', { name: 'Name' }), N.sbC)
  await s.click(dialog().getByRole('button', { name: 'Create', exact: true }), 300)
  await page.getByRole('dialog', { name: 'New Sandbox' }).waitFor({ state: 'detached', timeout: 120000 })
  await s.wait(2000)
  d = dialog()
  await s.type(d.getByRole('textbox', { name: 'New Branch name' }), N.c)
  await s.click(d.getByRole('button', { name: 'Fork and mount' }), 300)
  await gone()
  await s.wait(2500)
  await run(N.c, 'echo "- moved from docker to $(uname -n)" >> todo.md && cat todo.md', /moved from docker/)
  await s.caption('Commit it')
  await s.click(page.getByRole('tabpanel').first().getByRole('button', { name: 'Commit', exact: true }), 1200)
  await s.type(dialog().getByRole('textbox', { name: 'Commit message' }), `Note the move to ${N.box}`)
  await s.click(dialog().getByRole('button', { name: 'Commit', exact: true }), 300)
  await gone()
  await s.wait(3000)
  await s.caption(`The Store's Machine tab: ${N.sbC} on ${N.box}`)
  await s.click(bar.getByRole('navigation', { name: 'Location' }).getByRole('button', { name: N.sqlite, exact: true }), 2000)
  await tab('Machine', 3500)
  await s.shots(MOD, ['t3-13-moved-workspace', 't3-14-moved-store', 't3-15-unmount-menu'])

  // ---- Clean up ----
  await s.caption(`Clean up: unmount ${N.b} (its ⋯ › Unmount…)`)
  await jump(N.notes, new RegExp(`^${N.notes} `))
  await tab('Workspaces', 2000)
  await s.click(page.getByRole('tab', { name: new RegExp(`^${N.b} `) }), 1500)
  await s.click(page.getByRole('button', { name: `More for ${N.b}` }), 1000)
  await s.click(page.getByRole('menu').last().getByRole('menuitem', { name: 'Unmount…' }), 300)
  // a dialog only when something is uncommitted
  if (await page.getByRole('dialog').count()) await s.click(dialog().getByRole('button', { name: 'Discard and unmount' }), 300)
  await gone()
  await s.wait(2500)
  await s.shots(MOD, ['t3-16-delete-sandbox'])
  await s.caption(`Delete ${N.sbB} and detach docker`)
  await jump(N.pg, new RegExp(`^${N.pg} PostgreSQL`))
  await tab('Machines', 2000)
  await deleteSandbox(N.sbB)
  await s.click(page.getByRole('button', { name: 'Detach docker' }), 2000)
  await s.click(dialog().getByRole('button', { name: 'Detach', exact: true }), 300)
  await gone()
  await s.wait(2500)
  await s.caption(`Delete ${N.sbC} (its Workspace goes with it; the Commit stays)`)
  await jump(N.sqlite, new RegExp(`^${N.sqlite} SQLite`))
  await tab('Machine', 2000)
  await deleteSandbox(N.sbC)
  await s.shots(MOD, ['t3-17-stop-machine'])
  await s.caption(`Stop ${N.box}: Stop, then Stop`)
  await jump(N.box, new RegExp(`^${N.box} `))
  await s.click(page.getByRole('button', { name: `Stop (${N.box})` }), 2000)
  await s.click(dialog().getByRole('button', { name: 'Stop', exact: true }), 300)
  await page.getByText('Stopped', { exact: true }).first().waitFor({ timeout: 120000 })
  await s.wait(3000)
  await s.caption(`${N.sqlite}'s file is on ${N.box}: while it is stopped, the Store waits for it`)
  await jump(N.sqlite, new RegExp(`^${N.sqlite} SQLite`))
  await s.wait(4000)
  await s.caption('')
  await s.wait(800)
} catch (error) {
  console.log(`ERROR ${String(error?.message ?? error).split('\n')[0].replace(/https?:\/\/\S*/g, '<url>')}`)
  await page.screenshot({ path: join(SCRATCH, 'rec-03-error.png') }).catch(() => {})
  process.exitCode = 1
} finally {
  await s.finish()
}
