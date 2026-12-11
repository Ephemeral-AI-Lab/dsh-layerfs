#!/usr/bin/env node
// Read-only crawl of every LayerFS panel, page, tab and dialog on a side server
// (docs/specs/backend-e2e-tests.md §4.5). Dialogs and menus are opened and
// dismissed, never submitted; Build/Reset/Remove/Delete/Stop/Start/Run/Check
// all/Diagnose are never clicked.
//
//   DSH_LAYERFS_DEV_DIR=$PWD/.dev-crawl node test/e2e-crawl.mjs [--only <panel>[,<panel>]] [--keep-going]
//     [--sizes 1280x820,900x800] [--schemes light,dark] [--headed]
//
// The server needs a fake-llm overlay (DSH_LAYERFS_DEV_OVERLAY, dev/fake-llm/README.md).
// The crawl seeds itself before its first snapshot, once per dev dir (reused on later
// runs): Store `e2ecrawl` with projects `demo` and `notes`, and one ordinary session
// whose own `"$DSH_LAYERFS_CLI"` calls fork and write a task Branch of `demo` and list
// `notes`'s Branches, so it is bound to both (docs/specs/sessions-bind-by-use.md).
// `--no-seed` crawls what the server already has (the session views then need a
// session bound to a project). Remove the seed with `node tools/cleanup-dev.mjs`.
//
// Per view: console and page errors, host requests (status >= 500, transport-unknown,
// 4xx not allowed below), horizontal overflow outside a horizontal scroller, unnamed
// controls and dialogs and duplicate ids (CDP accessibility tree). Around the crawl:
// a tools/lfs-check.mjs snapshot before and after; any difference fails (the crawl is
// read only). Screenshots go to <dev dir>/shots/ (for review, not compared).
// Without --keep-going the crawl stops visiting after the first view with a failure.
// A self-test first plants an unnamed button/dialog, a duplicate id and an overflowing
// element and exits 2 if any check misses them. Runtime: about 1.7 min per size×scheme
// (62 views on the seed), ~7 min for the default 4; narrow with --sizes/--schemes.
// Views: the Overview and its Add dialogs, the project side panel (Peek) with its
// Sessions, each Store, machine, Sandbox and project page (Files, History,
// Workspaces, Sessions, Stats, their menus; the Sessions tab lists the seeded
// session, and New session is only seen, never pressed), Logs, Settings, and the seeded session's tabs:
// Chat, the LayerFS Trajectory, Files, History, Workspaces and Stats (its two
// levels), the project picker open on each project tab, and switching it.
// Panels (for --only): resources, peek, store, machine, sandbox, project, logs,
// settings, conversation.
import { fileURLToPath } from 'node:url'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { CHROME, createStore, runTurn } from '../tools/e2e-lib.mjs'
import { devUrl, dismiss } from '../tools/ui.mjs'
import { diff as lfsDiff, formatDiff, isWriteCall, snapshot } from '../tools/lfs-check.mjs'

const argv = process.argv.slice(2)
const opt = (name, fallback) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : fallback }
const only = opt('--only') ? new Set(opt('--only').split(',')) : null
const keepGoing = argv.includes('--keep-going')
const noShots = argv.includes('--no-shots')
const sizes = opt('--sizes', '1280x820,900x800').split(',')
const schemes = opt('--schemes', 'light,dark').split(',')
const devDir = process.env.DSH_LAYERFS_DEV_DIR ?? fileURLToPath(new URL('../.dev', import.meta.url))
const shots = join(devDir, 'shots')
rmSync(shots, { recursive: true, force: true })
if (!noShots) mkdirSync(shots, { recursive: true })

// ---------------------------------------------------------------- allow-lists
/** 4xx host answers that are a page's normal state, by `METHOD path` pattern; each with its reason. */
const ALLOW_4XX = [
  // (none yet: add `{ route: /^GET \/api\/…/, status: 404, reason: '…' }`)
]
/** Host operations whose refusal is a normal state, by name and code. */
const ALLOW_OP_ERRORS = [
  // (none yet: add `{ op: 'session.state', code: 'NotFound', reason: '…' }`)
]
/** Non-ok call-log outcomes that are a normal read result (lfs-check). */
const ALLOW_OUTCOMES = [
  // The project catalog learns that a remembered project is gone by asking for it; it then
  // remembers the answer (catalog.ts GONE_MS), so a second ask in one crawl is a failure.
  ...['NoSuchStore', 'NoSuchProject'].map((outcome) => ({ argv: /^project get /, outcome, once: true, reason: 'the project catalog checking a removed project (once per project)' })),
]
/** Overflowing elements that are fine, by descriptor pattern; each with its reason. */
const ALLOW_OVERFLOW = [
  // (none yet)
]
/** Console messages that are not this plugin's errors. */
const ALLOW_CONSOLE = [
  // (none yet)
]

// ---------------------------------------------------------------- browser setup
const [w0, h0] = sizes[0].split('x').map(Number)
const browser = await chromium.launch({ executablePath: CHROME, headless: !argv.includes('--headed'), args: ['--lang=en-US'] })
const page = await browser.newPage({ viewport: { width: w0, height: h0 }, locale: 'en-US' })
await page.addInitScript(() => { try { localStorage.setItem('dsh-layerfs:debug', '1') } catch {} })
const logs = []
page.on('console', (m) => { if (m.type() === 'error') logs.push(`[error] ${m.text()}`) })
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`))
await page.goto(devUrl(), { waitUntil: 'networkidle' })
await page.locator('[data-composer-input=true], [role=treeitem]').first().waitFor({ timeout: 30000 })
await page.waitForTimeout(500)
await dismiss(page)
page.setDefaultTimeout(15000)
await page.waitForFunction(() => window.__dshLayerfs, null, { timeout: 30000 })

// ---------------------------------------------------------------- seed (before the first snapshot)
// (`notes`, not `build`: the crawler refuses to click anything named like Build.)
const SEED = { store: 'e2ecrawl', main: 'e2ecrawl/demo', other: 'e2ecrawl/notes' }
const seedOp = async (name, args = {}) => {
  const r = await page.evaluate(async ([n, a]) => {
    try { return { ok: true, value: await window.__dshLayerfs.op(n, a) } } catch (e) { return { ok: false, code: e.code, message: e.message } }
  }, [name, args])
  if (!r.ok) throw new Error(`seed: ${name}: ${r.code} ${r.message}`)
  return r.value
}
const seedHttp = async (method, path, body) => {
  const r = await seedOp('http', { method, path, ...(body === undefined ? {} : { body }) })
  if (r.status < 200 || r.status >= 300) throw new Error(`seed: ${method} ${path}: ${r.status} ${JSON.stringify(r.body)}`)
  return r.body
}
/** Both seed projects are bound to this session (its own calls used them). */
const bindsSeed = async (sessionId) => {
  const projects = (await seedOp('session.projects', { sessionId })).projects.filter((p) => p.state !== 'removed').map((p) => p.project)
  return projects.includes(SEED.main) && projects.includes(SEED.other)
}
/** The seed's Store, projects and bound session, made once per dev dir; answers the session id. */
async function seed() {
  const known = new Set(((await seedHttp('GET', '/api/projects')) ?? []).map((p) => p.key))
  if (![SEED.main, SEED.other].every((key) => known.has(key))) {
    await createStore(seedHttp, SEED.store).catch((e) => { if (!/exist/i.test(e.message)) throw e })
    for (const key of [SEED.main, SEED.other].filter((k) => !known.has(k))) {
      const name = key.split('/')[1]
      const src = mkdtempSync(join(devDir, `crawl-${name}-`))
      mkdirSync(join(src, 'src'))
      writeFileSync(join(src, 'README.md'), `# ${name}\n`)
      writeFileSync(join(src, 'src', 'index.js'), 'export const seed = 1\n')
      const init = await seedHttp('POST', '/api/projects', { store: SEED.store, name, source: src })
      for (let i = 0; ; i++) {
        const step = (await seedHttp('GET', `/api/project-inits/${init.id}`)).step
        if (step === 'done') break
        if (step === 'failed' || i > 240) throw new Error(`seed: ${key} init ${step}`)
        await page.waitForTimeout(500)
      }
    }
  }
  for (const row of (await seedOp('sessions.list', { project: SEED.main, localOnly: true })).sessions) {
    if (row.local && await bindsSeed(row.sessionId)) return row.sessionId
  }
  const task = `crawl-${Date.now().toString(36)}`
  const cli = '"$DSH_LAYERFS_CLI"'
  const command = `${cli} branch fork ${SEED.main} ${task} main && printf 'seed\\n' | ${cli} file write ${SEED.main} ${task} /notes/crawl.md -m "crawl seed" && ${cli} branch list ${SEED.other}`
  const turn = await runTurn(page, { message: `bash: ${command}` })
  if (!turn.ok || !turn.sessionId) throw new Error(`seed: the session turn: ${turn.error ?? 'no session'}`)
  for (let i = 0; i < 60 && !(await bindsSeed(turn.sessionId)); i++) await page.waitForTimeout(500)
  if (!(await bindsSeed(turn.sessionId))) throw new Error(`seed: ${turn.sessionId} is not bound to ${SEED.main} and ${SEED.other}`)
  // Let the turn's own host work (checkpoint, receipts) land before the first snapshot.
  await page.waitForTimeout(3000)
  return turn.sessionId
}
let seedSession = null
if (!argv.includes('--no-seed')) {
  seedSession = await seed()
  console.log(`crawl: seed session ${seedSession} bound to ${SEED.main} and ${SEED.other}`)
}
logs.length = 0
const before = await snapshot(devDir)

const cdp = await page.context().newCDPSession(page)
await cdp.send('DOM.enable')
await cdp.send('Accessibility.enable')

/** Wrap window.__dshLayerfs.call and .op (call goes through op's closure, so both are seen once). Idempotent. */
const instrument = () => page.evaluate(() => {
  const rec = window.__crawl ??= { calls: [], inflight: 0, last: 0 }
  const wrap = (api) => {
    if (!api || api.__crawlWrapped) return api
    const track = (entry, run) => {
      rec.calls.push(entry); rec.inflight++; rec.last = performance.now()
      const t0 = performance.now()
      return run().then((value) => { entry.status = 'ok'; return value }, (error) => {
        entry.status = typeof error?.status === 'number' ? error.status : 0
        entry.code = error?.code ?? null
        entry.transport = error?.transport ?? null
        entry.message = String(error?.message ?? error).slice(0, 300)
        throw error
      }).finally(() => { entry.ms = Math.round(performance.now() - t0); rec.inflight--; rec.last = performance.now() })
    }
    const call = api.call, op = api.op
    api.call = (method, path, body) => track({ kind: 'call', method, path: String(path) }, () => call(method, path, body))
    api.op = (name, args) => track({ kind: 'op', name }, () => op(name, args))
    api.__crawlWrapped = true
    return api
  }
  let current = wrap(window.__dshLayerfs)
  if (!Object.getOwnPropertyDescriptor(window, '__dshLayerfs')?.set) {
    Object.defineProperty(window, '__dshLayerfs', { configurable: true, get: () => current, set: (v) => { current = wrap(v) } })
  }
  return rec.calls.length
})
await instrument()

/** Wait until no host request is in flight and none started for 600 ms (at most `max` ms). */
async function quiesce(max = 8000) {
  const end = Date.now() + max
  await page.waitForTimeout(300)
  while (Date.now() < end) {
    const idle = await page.evaluate(() => window.__crawl && window.__crawl.inflight === 0 && performance.now() - window.__crawl.last > 600).catch(() => true)
    if (idle) break
    await page.waitForTimeout(150)
  }
  await page.waitForTimeout(250)
}

// ---------------------------------------------------------------- in-page checks
/** Shared in-page descriptor: a short selector path, and whether this plugin owns the element. */
const DESCRIBE = `(el) => {
  const clean = (c) => c.replace(/^_/, '').replace(/_[a-z0-9]{5}_\\d+$/, '')
  const part = (e) => {
    let s = e.tagName.toLowerCase()
    const role = e.getAttribute('role'); if (role) s += '[role=' + role + ']'
    const cls = [...e.classList].map(clean).filter(Boolean).slice(0, 2); if (cls.length) s += '.' + cls.join('.')
    const label = e.getAttribute('aria-label') || e.getAttribute('title'); if (label) s += '[' + JSON.stringify(label.slice(0, 40)) + ']'
    return s
  }
  const path = []
  for (let e = el, i = 0; e && e !== document.body && i < 4; e = e.parentElement, i++) path.unshift(part(e))
  // Plugin CSS Modules keep readable names (file_local); DSH's are hashed (_local_hash_n).
  let owner = 'dsh'
  for (let e = el; e && e !== document.body; e = e.parentElement) {
    if ([...e.attributes].some((a) => a.name.startsWith('data-layerfs')) || [...e.classList].some((c) => /^[a-z][A-Za-z0-9]*_[A-Za-z][A-Za-z0-9]*$/.test(c))) { owner = 'layerfs'; break }
  }
  const text = (el.innerText || el.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 60)
  return { selector: path.join(' > '), owner, text }
}`

async function overflowCheck() {
  return page.evaluate((describeSrc) => {
    const describe = eval(describeSrc)
    const W = window.innerWidth
    const scrollsX = (e) => { const o = getComputedStyle(e).overflowX; return o === 'auto' || o === 'scroll' }
    const found = []
    for (const el of document.body.querySelectorAll('*')) {
      const r = el.getBoundingClientRect()
      if (r.width === 0 || r.height === 0 || r.right <= W + 1 || r.left >= W - 1 || r.bottom <= 0 || r.top >= window.innerHeight) continue
      const s = getComputedStyle(el)
      if (s.visibility === 'hidden' || s.display === 'none' || Number(s.opacity) === 0) continue
      // Exempt: inside a horizontal scroller, or clipped (overflow hidden/clip, e.g. an ellipsis)
      // by an ancestor that itself ends inside the viewport.
      let inside = false
      for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
        if (scrollsX(a) && a.scrollWidth > a.clientWidth) { inside = true; break }
        const o = getComputedStyle(a).overflowX
        if ((o === 'hidden' || o === 'clip') && a.getBoundingClientRect().right < W - 1) { inside = true; break }
        if (getComputedStyle(a).display === 'none') { inside = true; break }
      }
      if (!inside) found.push(el)
    }
    const outer = found.filter((el) => !found.some((o) => o !== el && o.contains(el)))
    return {
      pageScroll: document.documentElement.scrollWidth > W + 1 ? document.documentElement.scrollWidth : null,
      items: outer.slice(0, 20).map((el) => ({ ...describe(el), right: Math.round(el.getBoundingClientRect().right), width: W })),
    }
  }, DESCRIBE)
}

const NAMED_ROLES = new Set(['button', 'link', 'textbox', 'searchbox', 'combobox', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'tab', 'checkbox', 'radio', 'switch', 'slider', 'spinbutton', 'option', 'treeitem'])
async function a11yCheck() {
  const { nodes } = await cdp.send('Accessibility.getFullAXTree')
  const bad = []
  for (const n of nodes) {
    if (n.ignored) continue
    const role = n.role?.value
    const name = String(n.name?.value ?? '').trim()
    if (name) continue
    if (NAMED_ROLES.has(role)) bad.push({ n, problem: `${role} without a name` })
    else if (role === 'dialog' || role === 'alertdialog') bad.push({ n, problem: `${role} without a name` })
  }
  const out = []
  for (const { n, problem } of bad.slice(0, 40)) {
    let d = { selector: `(backend node ${n.backendDOMNodeId})`, owner: 'unknown', text: '' }
    try {
      const { object } = await cdp.send('DOM.resolveNode', { backendNodeId: n.backendDOMNodeId })
      const r = await cdp.send('Runtime.callFunctionOn', { objectId: object.objectId, functionDeclaration: `function () { return (${DESCRIBE})(this.nodeType === 1 ? this : this.parentElement) }`, returnByValue: true })
      d = r.result.value ?? d
      await cdp.send('Runtime.releaseObject', { objectId: object.objectId }).catch(() => {})
    } catch {}
    out.push({ problem, ...d })
  }
  const dupIds = await page.evaluate(() => {
    const seen = new Map()
    for (const el of document.querySelectorAll('[id]')) { if (!el.id) continue; seen.set(el.id, (seen.get(el.id) ?? 0) + 1) }
    return [...seen].filter(([, n]) => n > 1).map(([id, n]) => ({ id, n }))
  })
  return { unnamed: out, dupIds }
}

// ---------------------------------------------------------------- issue registry
const issues = new Map() // key → { severity, category, message, views:Set, shot }
let currentView = '', currentShot = ''
function report(severity, category, key, message) {
  const k = `${severity}|${category}|${key}`
  const hit = issues.get(k) ?? { severity, category, message, views: new Set(), shot: currentShot }
  hit.views.add(currentView)
  issues.set(k, hit)
}
const failuresIn = (view) => [...issues.values()].some((i) => i.severity === 'fail' && i.views.has(view))

async function checkView(mark) {
  // Console and page errors.
  for (const line of logs.slice(mark.logs)) {
    const allowed = ALLOW_CONSOLE.find((a) => a.pattern.test(line))
    if (allowed) report('note', 'console', line, `${line} (allowed: ${allowed.reason})`)
    else report('fail', 'console', line.replace(/\d+/g, 'N').slice(0, 200), line.slice(0, 500))
  }
  // Host requests made while the view was shown.
  const calls = await page.evaluate((from) => window.__crawl.calls.slice(from), mark.calls)
  for (const c of calls) {
    if (c.status === 'ok' || c.status === undefined) continue
    if (c.kind === 'call') {
      const route = `${c.method} ${c.path.split('?')[0]}`
      const shape = route.replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/g, ':id')
      const line = `${route} → ${c.status} ${c.code ?? ''}${c.transport ? ` (${c.transport})` : ''}: ${c.message ?? ''}`
      if (c.transport === 'transport-unknown') report('fail', 'host', `${shape}|transport`, line)
      else if (c.status >= 500 || c.status === 0) report('fail', 'host', `${shape}|${c.status}|${c.code}`, line)
      else if (c.status >= 400) {
        const allowed = ALLOW_4XX.find((a) => a.route.test(route) && (a.status === undefined || a.status === c.status))
        if (allowed) report('note', 'host', `${shape}|${c.status}`, `${line} (allowed: ${allowed.reason})`)
        else report('fail', 'host', `${shape}|${c.status}|${c.code}`, line)
      }
    } else {
      const allowed = ALLOW_OP_ERRORS.find((a) => a.op === c.name && (a.code === undefined || a.code === c.code))
      const line = `op ${c.name} → ${c.code ?? c.status}: ${c.message ?? ''}`
      if (allowed) report('note', 'host', `op ${c.name}|${c.code}`, `${line} (allowed: ${allowed.reason})`)
      else report('fail', 'host', `op ${c.name}|${c.code}`, line)
    }
  }
  // Horizontal overflow.
  const of = await overflowCheck()
  if (of.pageScroll) report('fail', 'overflow', `page|${currentView.split(' ')[0]}`, `the page scrolls horizontally (${of.pageScroll}px > viewport)`)
  for (const item of of.items) {
    const allowed = ALLOW_OVERFLOW.find((a) => a.pattern.test(item.selector))
    const msg = `${item.selector} right=${item.right}px > ${item.width}px ${item.text ? `“${item.text}”` : ''}`
    if (allowed) report('note', 'overflow', item.selector, `${msg} (allowed: ${allowed.reason})`)
    else report(item.owner === 'layerfs' ? 'fail' : 'note', item.owner === 'layerfs' ? 'overflow' : 'overflow (DSH-owned)', item.selector, msg)
  }
  // Accessibility.
  const ax = await a11yCheck()
  for (const u of ax.unnamed) {
    const layerfs = u.owner === 'layerfs'
    report(layerfs ? 'fail' : 'note', layerfs ? 'a11y' : 'a11y (DSH-owned)', `${u.problem}|${u.selector}`, `${u.problem}: ${u.selector}${u.text ? ` “${u.text}”` : ''}`)
  }
  for (const d of ax.dupIds) report('fail', 'a11y', `dup-id|${d.id.replace(/:r[0-9a-z]+:|«r[0-9a-z]+»/g, ':r:')}`, `duplicate id "${d.id}" ×${d.n}`)
}

// ---------------------------------------------------------------- navigation helpers
const sleep = (ms) => page.waitForTimeout(ms)
async function escapeAll() {
  for (let i = 0; i < 3; i++) {
    const open = await page.locator('[role=dialog]:visible, [role=menu]:visible, [role=listbox]:visible').count()
    if (!open) return
    await page.keyboard.press('Escape'); await sleep(250)
  }
  // A dialog that ignores Escape: its Cancel/Close button.
  const dialog = page.getByRole('dialog').last()
  if (await dialog.isVisible().catch(() => false)) {
    const close = dialog.getByRole('button', { name: /^(Cancel|Close)$/i })
    if (await close.count()) await close.first().click()
    await sleep(250)
  }
}
const nav = () => page.getByRole('navigation', { name: 'Global panels' })
async function panel(name) {
  await escapeAll()
  await nav().getByRole('button', { name, exact: true }).first().click()
  await sleep(400)
}
const openPanelId = (id) => page.evaluate((i) => window.__dshLayerfs.openPanel(i), id)
/** The Home page's navigation bar (Back/Forward, breadcrumb, Jump to, Refresh, Add). */
const bar = () => page.locator('header[aria-label="Home navigation"]')
async function resources() {
  await escapeAll()
  if (!(await bar().isVisible().catch(() => false))) await panel('LayerFS')
  await bar().waitFor()
}
const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** A tool page: Logs, Settings (the Doctor page is hidden). Home's head card holds them; every other page's bar has them behind "More". */
async function centerPage(name) {
  await resources()
  const named = new RegExp(`^${name}\\b`)
  const more = bar().getByRole('button', { name: 'More', exact: true }).first()
  if (await more.isVisible().catch(() => false)) {
    await more.click()
    await page.getByRole('menuitem', { name: named }).first().click()
  } else {
    await editor().getByRole('button', { name: named }).first().click()
  }
  await sleep(400)
}
/** The Overview: the breadcrumb's Home crumb (absent when the Overview already shows). */
async function home() {
  await resources()
  const root = bar().getByRole('navigation', { name: 'Location' }).getByRole('button', { name: 'Home', exact: true })
  if (await root.count()) await root.first().click()
  await sleep(300)
}
/** Open a page through Jump to: the result named `label` (and, when given, living in `where`). */
async function jumpTo(label, where) {
  await resources()
  await bar().getByRole('button', { name: /^Jump to/ }).click()
  const box = page.getByRole('combobox', { name: 'Jump to' })
  await box.fill(where ? `${label} ${where}` : label)
  const option = page.getByRole('listbox', { name: 'Jump to' }).getByRole('option')
    .filter({ has: page.locator('span', { hasText: new RegExp(`^${esc(label)}$`) }) }).first()
  await option.click()
  await sleep(300)
}
/** Open an entry of the bar's Add menu, require its dialog, leave it open. */
async function addMenu(name) {
  await resources()
  await bar().getByRole('button', { name: 'Add', exact: true }).click()
  return openAndDismiss(page.getByRole('menuitem', { name, exact: true }))
}
/** The Overview on one of its sections. */
async function overviewTab(tab) {
  await home()
  await editor().getByRole('tab', { name: new RegExp(`^${tab}\\b`) }).first().click()
  await sleep(300)
}
/** The Home page showing. */
const editor = () => page.locator('[data-storage-page]:visible').first()
/** Open a dialog or menu from `trigger`, require it to appear, then dismiss it. */
async function openAndDismiss(trigger, kind = 'dialog') {
  await trigger.click()
  const shown = page.locator(kind === 'menu' ? '[role=menu]:visible, [role=listbox]:visible' : '[role=dialog]:visible, [role=alertdialog]:visible').first()
  await shown.waitFor({ timeout: 5000 })
  await sleep(500)
  return shown
}
const SAFE = (name) => !/\b(Build|Reset|Remove|Delete|Stop|Start|Run|Check all|Diagnose|Close)\b/i.test(name)
const btn = (scope, name) => { if (!SAFE(String(name))) throw new Error(`crawler refuses to click ${name}`); return scope.getByRole('button', { name, exact: typeof name === 'string' }).first() }

// ---------------------------------------------------------------- discovered resources
const machines = before.machines ?? []
const stores = Object.keys(before.stores)
const projects = Object.keys(before.projects)
const sandboxes = Object.entries(before.sandboxes).filter(([, s]) => s.state === 'running').map(([name, s]) => ({ name, short: /^dsh-[0-9a-f]{12,}$/.test(name) ? name.slice(4, 11) : name, ...s }))
/** The session whose tabs the crawl visits: the seed's, else (--no-seed) the newest one bound to a project. */
let session = seedSession
if (!session) {
  for (const project of projects) {
    const row = (await seedOp('sessions.list', { project, localOnly: true }).catch(() => ({ sessions: [] }))).sessions.find((r) => r.local)
    if (row) { session = row.sessionId; break }
  }
}
/** The session's projects in first-use order (the picker's rows), and its first one (the Peek that lists it). */
const sessionProjects = session ? (await seedOp('session.projects', { sessionId: session })).projects.filter((p) => p.state !== 'removed').map((p) => p.project) : []
const sessionProject = sessionProjects[0] ?? projects[0]
if (!sessionProject) {
  console.error(`crawl: ${devDir} has no project (run without --no-seed to seed one)`)
  process.exit(2)
}
if (!session) console.log('crawl: no session bound to a project: the session views are skipped')

// ---------------------------------------------------------------- views
// Each view: { panel, name, go }. `go` navigates and may open/dismiss a dialog; the
// checks and the screenshot run after it with the view as it is left.
const views = []
const view = (panelName, name, go) => views.push({ panel: panelName, name, go })

view('resources', 'overview', async () => { await home(); await editor().getByRole('tablist', { name: /Projects, Stores/ }).waitFor() })
for (const tab of ['Projects', 'Stores', 'Machines']) {
  view('resources', `overview tab ${tab}`, () => overviewTab(tab))
}
// (The Stores tab is one table since the page simplification: no SQLite/PostgreSQL views to visit.)
view('resources', 'overview doctor findings', async () => {
  await home()
  const show = editor().getByRole('button', { name: 'Show findings', exact: true })
  if (await show.count()) await show.first().click()
})
// The bar's Add menu.
view('resources', 'dialog New Store', () => addMenu('New Store'))
view('resources', 'dialog New machine', () => addMenu('New machine'))
view('resources', 'dialog Connect a database', () => addMenu('Connect a database'))
view('resources', 'machines board', async () => {
  await overviewTab('Machines')
  await editor().locator('[data-machine]').first().waitFor()
})
view('resources', 'jump to', async () => {
  await resources()
  await bar().getByRole('button', { name: /^Jump to/ }).click()
  await page.getByRole('combobox', { name: 'Jump to' }).fill(projects[0]?.split('/')[1] ?? 'x'); await sleep(500)
})

for (const store of stores) {
  view('store', `store ${store}`, async () => { await jumpTo(store); await editor().getByRole('heading', { name: store, exact: true }).waitFor() })
  view('store', `store ${store} actions menu`, async () => { await jumpTo(store); await openAndDismiss(btn(editor(), `${store} actions`), 'menu') })
  view('store', `store ${store} dialog Add project`, async () => { await jumpTo(store); await openAndDismiss(btn(editor(), 'Add project')) })
  // The current crumb is a switcher only when the Store has siblings.
  if (stores.length > 1) view('store', `store ${store} switcher`, async () => { await jumpTo(store); await openAndDismiss(bar().getByRole('button', { name: store, exact: true }), 'menu') })
  view('store', `store ${store} details`, async () => {
    await jumpTo(store)
    const details = editor().getByRole('group', { name: 'Store details' })
    if (await details.count()) await details.locator('summary').first().click()
  })
}

for (const m of machines) {
  const open = () => jumpTo(m.name)
  view('machine', `machine ${m.name}`, async () => { await open(); await editor().getByRole('heading', { level: 1 }).first().waitFor() })
  view('machine', `machine ${m.name} menu`, async () => { await open(); await openAndDismiss(btn(editor(), 'Machine actions'), 'menu') })
  view('machine', `machine ${m.name} details`, async () => {
    await open()
    const details = editor().getByRole('group', { name: 'Details' })
    if (await details.count()) await details.locator('summary').first().click()
  })
}

for (const s of sandboxes) {
  view('sandbox', `sandbox ${s.short}`, async () => { await jumpTo(s.name); await editor().getByRole('heading', { name: s.name, exact: true }).waitFor() })
  view('sandbox', `sandbox ${s.short} menu`, async () => { await jumpTo(s.name); await openAndDismiss(btn(editor(), `More for Sandbox ${s.name}`), 'menu') })
}
if (sandboxes.length) {
  view('sandbox', 'dialog New Sandbox', async () => {
    await overviewTab('Machines')
    await openAndDismiss(editor().getByRole('button', { name: 'New Sandbox', exact: true }).first())
  })
}

for (const project of projects) {
  const [store, name] = project.split('/')
  const open = async (tab) => {
    await jumpTo(name, store)
    const views = page.getByRole('tablist', { name: 'Project views' })
    await views.waitFor()
    if (tab) await views.getByRole('tab', { name: tab, exact: true }).click()
    await sleep(300)
  }
  for (const tab of ['Files', 'History', 'Workspaces', 'Stats']) view('project', `project ${project} ${tab}`, () => open(tab))
  // The Sessions tab (docs/specs/sessions-bind-by-use.md §5): read only, so New session is
  // looked for, never pressed (it would start a DSH session).
  view('project', `project ${project} Sessions`, async () => {
    await open('Sessions')
    const list = page.locator(`[data-project-sessions="${project}"]`).first()
    await list.waitFor({ timeout: 15000 })
    if (!(await page.locator(`button[data-new-session="${project}"]:visible`).count())) report('fail', 'content', `project-new-session|${project}`, `the ${project} page shows no New session button`)
    if (session && sessionProjects.includes(project)) {
      // Content check: a session bound by use is listed on each project it used.
      const listed = list.locator(`[data-session="${session}"]`)
      await listed.first().waitFor({ timeout: 8000 }).catch(() => {})
      if (!(await listed.count())) report('fail', 'content', `project-sessions|${project}`, `the ${project} Sessions tab does not list session ${session}`)
    }
  })
  view('project', `project ${project} Files folder`, async () => {
    await open('Files')
    const files = page.getByRole('tree', { name: 'Files' })
    const folder = files.getByRole('treeitem').filter({ has: page.getByRole('button') }).first()
    if (await folder.count()) await folder.getByRole('button').first().click()
  })
  for (const sub of ['Blame', 'History']) {
    view('project', `project ${project} Files ${sub}`, async () => {
      await open('Files')
      const fileView = page.getByRole('tablist', { name: 'File view' })
      if (await fileView.count()) await fileView.getByRole('tab', { name: sub, exact: true }).click()
    })
  }
  view('project', `project ${project} branch picker`, async () => {
    await open('Files')
    await btn(page.getByRole('complementary', { name: 'Files' }), 'Branch').click()
    await sleep(600)
  })
  view('project', `project ${project} History branches`, async () => {
    await open('History')
    const branches = page.getByRole('button', { name: /^Branches \d+$/ })
    if (await branches.count()) await branches.first().click()
    await sleep(500)
  })
  view('project', `project ${project} actions menu`, async () => { await open(null); await openAndDismiss(btn(page, `${name} actions`), 'menu') })
}

view('logs', 'Logs', async () => {
  await centerPage('Logs'); await page.getByRole('heading', { name: 'Logs', level: 1 }).waitFor()
  // Content check: with "Writes only" the table lists no read call (tools/lfs-check.mjs isWriteCall).
  const writes = page.getByRole('checkbox', { name: 'Writes only' })
  if (!(await writes.isChecked())) await writes.click()
  await quiesce(4000)
  const commands = await page.locator('table tr code').allInnerTexts()
  for (const text of commands) {
    const words = text.trim().split(/\s+/)
    // Only the Command cells (`layerfs <family> <call> …`); other code in a row is an id.
    if (words[0] !== 'layerfs') continue
    const argv = words.slice(1)
    if (!isWriteCall(argv)) report('fail', 'content', `logs-writes-only|${argv.slice(0, 2).join(' ')}`, `Logs "Writes only" lists a read call: layerfs ${argv.slice(0, 2).join(' ')}`)
  }
})
view('logs', 'Logs reads', async () => {
  await centerPage('Logs')
  const reads = page.getByRole('button', { name: 'Show reads', exact: true })
  if (await reads.count()) await reads.click()
  else { const w = page.getByRole('checkbox', { name: 'Writes only' }); if (await w.isChecked()) await w.click() }
})
view('logs', 'Logs Refused', async () => { await centerPage('Logs'); await page.getByRole('tablist', { name: 'Outcome' }).getByRole('tab', { name: 'Refused' }).click() })
// (The Operation menu became family chips; the client choice is the page's one menu.)
view('logs', 'Logs client menu', async () => { await centerPage('Logs'); await openAndDismiss(page.getByRole('button').filter({ hasText: /^All clients$/ }).first(), 'menu') })
view('settings', 'Settings opens the setup modal', async () => { await centerPage('Settings'); await page.locator('[data-setup-modal]').waitFor(); await page.keyboard.press('Escape'); await page.locator('[data-setup-modal]').waitFor({ state: 'detached' }) })
view('settings', 'Setup modal runtime picker', async () => { await centerPage('Settings'); const m = page.locator('[data-setup-modal]'); await m.waitFor(); await m.getByRole('button', { name: 'Change version' }).click(); await m.getByRole('button', { name: 'Use this build' }).waitFor(); await page.keyboard.press('Escape') })

// The project side panel (Peek) on the Overview's Projects: its figures, Sessions and Workspaces.
/** The Overview's Projects with `project` in the Peek (a row's Enter opens it, as its click does). */
const peekProject = async (project) => {
  await overviewTab('Projects')
  const peek = page.locator(`[data-project-peek="${project}"]`).first()
  // Home keeps its Peek open across tabs and visits (peek-memory), and Enter on the peeked row closes it.
  await sleep(300)
  if (!(await peek.isVisible().catch(() => false))) {
    const row = editor().locator(`[data-project="${project}"] [role=row]`).first()
    await row.waitFor()
    await row.focus()
    await page.keyboard.press('Enter')
  }
  await peek.waitFor()
  return peek
}
view('peek', `project peek ${sessionProject}`, async () => {
  const peek = await peekProject(sessionProject)
  const sessions = peek.locator('[data-peek-list=sessions]')
  await sessions.waitFor()
  if (session) {
    // Content check: a session bound by use is listed under each project it used.
    const listed = sessions.locator(`[data-session="${session}"]`)
    await listed.first().waitFor({ timeout: 8000 }).catch(() => {})
    if (!(await listed.count())) report('fail', 'content', `peek-sessions|${sessionProject}`, `the ${sessionProject} side panel does not list session ${session} under Sessions`)
  }
})
if (sessionProjects[1]) view('peek', `project peek ${sessionProjects[1]}`, () => peekProject(sessionProjects[1]))

// The bound session: DSH's Chat, then this plugin's tabs (docs/specs/sessions-bind-by-use.md §3).
/** Open a conversation tab by name: its tab when shown, or its row in the More menu when the strip folds it. */
const openTab = async (name) => {
  const tab = page.getByRole('tab', { name, exact: true }).first()
  if (await tab.isVisible().catch(() => false)) { await tab.click(); return }
  const more = page.getByRole('button', { name: 'More conversation views' }).first()
  await more.click()
  await page.getByRole('menuitem', { name, exact: true }).first().click()
}
/** The seeded session on screen (opened from its project's side panel, the way a person does), on `tab`. */
const openSession = async (tab) => {
  await escapeAll()
  const current = await page.evaluate(() => window.__dshLayerfs?.selectedSessionId?.() ?? null)
  const shown = current === session && await page.getByRole('tab', { name: 'Chat', exact: true }).first().isVisible().catch(() => false)
  if (!shown) {
    const peek = await peekProject(sessionProject)
    await peek.locator(`[data-session="${session}"]`).first().click()
    await page.getByRole('tab', { name: 'Chat', exact: true }).first().waitFor({ timeout: 20000 })
    // The project tabs follow the session's bindings (one `session.projects` read).
    await page.getByRole('tab', { name: 'Files', exact: true }).or(page.getByRole('button', { name: 'More conversation views' })).first().waitFor({ timeout: 20000 })
  }
  await openTab(tab)
  await sleep(400)
}
/** The project picker of the project tab on screen (it sits at the right of the tab's header row). */
const picker = () => page.locator('button[data-project-picker]:visible').first()
/** Pick `project` in the open tab's picker (a view choice, kept per session; no LayerFS call). */
const pick = async (project) => {
  await picker().click()
  await page.locator('[role=menu]:visible').first().waitFor()
  await page.locator('[role=menu]:visible [role^=menuitem]').filter({ hasText: project }).first().click()
  await page.locator(`button[data-project-picker="${project}"]:visible`).first().waitFor()
}
if (session) {
  for (const tab of ['Chat', 'Trajectory', 'Files', 'History', 'Workspaces', 'Stats']) view('conversation', `session ${tab}`, () => openSession(tab))
  view('conversation', 'session Trajectory is the LayerFS one', async () => {
    await openSession('Trajectory')
    await page.getByRole('checkbox', { name: 'Only LayerFS writes' }).first().waitFor()
    if ((await page.getByRole('tab', { name: 'Trajectory', exact: true }).count()) !== 1) report('fail', 'content', 'one-trajectory-tab', 'the bound session shows more than one Trajectory tab')
  })
  for (const tab of ['Files', 'History', 'Stats']) {
    view('conversation', `session ${tab} picker open`, async () => { await openSession(tab); await openAndDismiss(picker(), 'menu') })
  }
  view('conversation', 'session Stats is the active project', async () => {
    await openSession('Stats')
    await page.locator(`[data-project-stats="${sessionProject}"]`).first().waitFor()
    // the session-over-all-projects panel was dropped (owner 2026-12-11)
    if (await page.locator('[data-session-totals]').count()) report('fail', 'content', 'stats-session-totals', 'Stats still shows the session-over-all-projects panel')
  })
  if (sessionProjects[1]) {
    // Switching on one tab switches Files, History and Stats together; the next view switches back.
    view('conversation', 'session picker switches project', async () => {
      await openSession('Stats')
      await pick(sessionProjects[1])
      await page.locator(`[data-project-stats="${sessionProjects[1]}"]`).first().waitFor()
      await openTab('Files')
      await page.locator(`button[data-project-picker="${sessionProjects[1]}"]:visible`).first().waitFor()
    })
    view('conversation', 'session picker back to the first project', async () => {
      await openSession('Files')
      await pick(sessionProjects[0])
    })
  }
  view('conversation', 'session back to Chat', () => openSession('Chat'))
}

// ---------------------------------------------------------------- self-test of the checks
// Plant an unnamed plugin-owned button, an unnamed dialog, a duplicate id and an element past the
// right edge; every check must see them, so a clean crawl means clean pages, not blind checks.
{
  await page.evaluate(() => {
    const box = document.createElement('div')
    box.id = 'crawl-selftest'; box.className = 'selftest_probe'
    box.innerHTML = '<button type="button"></button><div role="dialog"></div><i id="crawl-dup">a</i><i id="crawl-dup">b</i><div style="position:absolute;left:10px;top:10px;width:5000px;height:4px;background:transparent"></div>'
    document.body.appendChild(box)
  })
  const of = await overflowCheck()
  const ax = await a11yCheck()
  await page.evaluate(() => document.getElementById('crawl-selftest')?.remove())
  const missing = []
  if (!of.items.some((i) => i.selector.includes('selftest_probe') && i.owner === 'layerfs')) missing.push('overflow')
  if (!ax.unnamed.some((u) => u.problem === 'button without a name' && u.owner === 'layerfs')) missing.push('unnamed button')
  if (!ax.unnamed.some((u) => u.problem === 'dialog without a name')) missing.push('unnamed dialog')
  if (!ax.dupIds.some((d) => d.id === 'crawl-dup')) missing.push('duplicate id')
  if (missing.length) { console.error(`crawl: self-test failed, checks blind to: ${missing.join(', ')}`); await browser.close(); process.exit(2) }
  console.log('crawl: self-test ok (overflow, unnamed button/dialog, duplicate id detected)')
}

// ---------------------------------------------------------------- run
const selected = views.filter((v) => !only || only.has(v.panel))
if (!selected.length) { console.error(`no views for --only ${[...only].join(',')}`); process.exit(2) }
console.log(`crawl: ${selected.length} views × ${sizes.length} sizes × ${schemes.length} schemes on ${devDir}`)
const started = Date.now()
let stopped = false
outer: for (const size of sizes) {
  const [w, h] = size.split('x').map(Number)
  await page.setViewportSize({ width: w, height: h })
  for (const scheme of schemes) {
    await page.emulateMedia({ colorScheme: scheme })
    for (const v of selected) {
      currentView = `${v.name} @${size} ${scheme}`
      const file = `${size}-${scheme}-${v.panel}-${v.name}`.replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 150) + '.png'
      currentShot = join(shots, file)
      await instrument()
      const mark = { logs: logs.length, calls: await page.evaluate(() => window.__crawl.calls.length) }
      try {
        await v.go()
      } catch (e) {
        report('fail', 'crawler', `${v.panel}|${v.name}|${String(e.message).split('\n')[0].slice(0, 120)}`, `could not reach ${v.name}: ${String(e.message).split('\n')[0]}`)
      }
      await quiesce()
      if (!noShots) await page.screenshot({ path: currentShot }).catch(() => {})
      await checkView(mark).catch((e) => report('fail', 'crawler', `check|${e.message}`, `checks failed on ${v.name}: ${e.message}`))
      await escapeAll().catch(() => {})
      process.stdout.write(failuresIn(currentView) ? 'F' : '.')
      if (!keepGoing && failuresIn(currentView)) { stopped = true; break outer }
    }
  }
}
console.log(`\ncrawl: visited in ${Math.round((Date.now() - started) / 1000)} s${stopped ? ' (stopped at the first failing view; --keep-going visits all)' : ''}`)
await escapeAll().catch(() => {})
await browser.close()

// ---------------------------------------------------------------- lfs-check
await new Promise((r) => setTimeout(r, 1500))
const after = await snapshot(devDir)
/** `once` outcomes: how often each command was answered so far. */
const seenOutcomes = new Map()
const delta = lfsDiff(before, after, {
  allowOutcomes: (line) => {
    const command = (line.argv ?? []).join(' ')
    const allowed = ALLOW_OUTCOMES.find((a) => a.outcome === line.outcome && a.argv.test(command))
    if (!allowed) return null
    const n = (seenOutcomes.get(command) ?? 0) + 1
    seenOutcomes.set(command, n)
    return allowed.once && n > 1 ? null : allowed.reason
  },
})
currentView = 'lfs-check'; currentShot = ''
for (const f of delta.failures) report('fail', `lfs-check ${f.kind}`, f.message.replace(/\d+/g, 'N'), f.message)
for (const n of delta.notes) report('note', `lfs-check ${n.kind}`, n.message.replace(/\d+/g, 'N'), n.message)

// ---------------------------------------------------------------- report
const all = [...issues.values()]
const byCategory = new Map()
for (const i of all) { const list = byCategory.get(i.category) ?? []; list.push(i); byCategory.set(i.category, list) }
console.log(`\n${formatDiff(delta)}\n`)
for (const severity of ['fail', 'note']) {
  const cats = [...byCategory].filter(([, list]) => list.some((i) => i.severity === severity))
  if (!cats.length) continue
  console.log(severity === 'fail' ? '==== FAILURES' : '==== NOTES (not failures)')
  for (const [cat, list] of cats) {
    const items = list.filter((i) => i.severity === severity)
    console.log(`-- ${cat} (${items.length})`)
    for (const i of items) {
      const views = [...i.views]
      console.log(`  • ${i.message}`)
      console.log(`      in ${views.length} view(s): ${views.slice(0, 3).join('; ')}${views.length > 3 ? '; …' : ''}`)
      if (i.shot) console.log(`      shot ${i.shot}`)
    }
  }
}
const failures = all.filter((i) => i.severity === 'fail').length
console.log(`\ncrawl: ${failures ? `FAIL (${failures} issue(s))` : 'PASS'} · ${all.length - failures} note(s) · screenshots in ${shots}`)
process.exit(failures ? 1 : 0)
