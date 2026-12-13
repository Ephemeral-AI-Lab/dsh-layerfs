// `@` LayerFS project reference end to end (docs/specs/sessions-bind-by-use.md §4),
// on a side server with the scripted fake model:
//   DSH_LAYERFS_DEV_DIR=$PWD/.dev-at DSH_LAYERFS_DEV_OVERLAY=<fake-llm overlay> node scripts/dev.mjs --port 3105
//   DSH_LAYERFS_DEV_DIR=$PWD/.dev-at node test/e2e-project-reference.mjs [--keep]
// Makes a Store and project, types `@` + part of the project's name in a new
// session's composer, picks the LayerFS row (a chip), sends, and checks: the
// log's user message reads `@<store>/<project>`, a `layerfs-project-reference`
// context message follows it with the project block, the model saw both, and
// `session.projects` is still empty (a reference binds nothing). Screenshots
// go to `<dev dir>/project-reference-*.png`.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { zstdDecompressSync } from 'node:zlib'
import { createStore, openDev } from '../tools/e2e-lib.mjs'

const step = (m) => console.log(`\n== ${m}`)
const keep = process.argv.includes('--keep')
const dev = process.env.DSH_LAYERFS_DEV_DIR ?? fileURLToPath(new URL('../.dev', import.meta.url))
const { browser, page, logs } = await openDev()
await page.waitForFunction(() => window.__dshLayerfs, null, { timeout: 30000 })
const op = (name, args = {}) => page.evaluate(async ([n, a]) => {
  try { return { ok: true, value: await window.__dshLayerfs.op(n, a) } } catch (e) { return { ok: false, code: e.code, message: e.message } }
}, [name, args])
const must = async (name, args) => { const r = await op(name, args); if (!r.ok) throw new Error(`${name}: ${r.code} ${r.message}`); return r.value }
const http = async (method, path, body) => {
  const r = await must('http', { method, path, ...(body === undefined ? {} : { body }) })
  if (r.status < 200 || r.status >= 300) throw new Error(`${method} ${path}: ${r.status} ${JSON.stringify(r.body)}`)
  return r.body
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (what, fn, ms = 30000) => {
  const end = Date.now() + ms
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error(`timed out: ${what}`); await sleep(500) }
}
/** A session's DSH log events (stock persistence under the dev dir's DSH_HOME; zstd frames read one by one). */
function sessionEvents(sessionId) {
  const root = join(dev, 'state', 'sessions')
  const text = []
  for (const folder of (() => { try { return readdirSync(root) } catch { return [] } })()) {
    for (const name of ['session.v4.jsonl.zstd', 'session.v4.jsonl']) {
      const path = join(root, folder, sessionId, name)
      if (!existsSync(path)) continue
      const bytes = readFileSync(path)
      if (!name.endsWith('.zstd')) { text.push(bytes.toString('utf8')); continue }
      const magic = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])
      for (let at = bytes.indexOf(magic); at >= 0;) {
        const next = bytes.indexOf(magic, at + 4)
        try { text.push(zstdDecompressSync(bytes.subarray(at, next < 0 ? undefined : next)).toString('utf8')) } catch { /* a magic inside a frame */ }
        at = next
      }
    }
  }
  return text.join('').split('\n').flatMap((line) => { try { return [JSON.parse(line)] } catch { return [] } })
}
/**
 * The committed conversation messages (`user/message`, `assistant/message`), in
 * log order. The inbox record (`agent/inbox/spliced`) keeps the input as queued,
 * before `agent/pre-step`, as it does for DSH's own session mentions.
 */
function messagesOf(events) {
  return events.filter((e) => e?.type === 'user/message' || e?.type === 'assistant/message').map((e) => e.data?.message ?? e.data)
    .filter((m) => m && typeof m.source?.kind === 'string' && Array.isArray(m.content))
}
const textOf = (m) => m.content.filter((b) => b?.type === 'text').map((b) => b.text).join('')

const tag = Date.now().toString(36)
const store = `e2er${tag}`, name = 'refproj', project = `${store}/${name}`
let failed = false
try {
  step(`Store + project ${project}`)
  const src = mkdtempSync(join(dev, 'fixtures-ref-'))
  writeFileSync(join(src, 'README.md'), '# refproj\n')
  await createStore(http, store)
  const init = await http('POST', '/api/projects', { store, name, source: src })
  await until('project init', async () => (await http('GET', `/api/project-inits/${init.id}`)).step === 'done', 60000)

  step('a new session; `@` + part of the name lists the project in the menu')
  const newIn = page.locator('button[aria-label^="New session in "]').first()
  await newIn.waitFor({ state: 'attached', timeout: 15000 })
  await newIn.locator('xpath=ancestor::*[@role="treeitem"][1]').hover().catch(() => {})
  await newIn.click({ force: true })
  await page.waitForTimeout(800)
  const trigger = page.locator('button[aria-label^="Select model, current"]').first()
  if ((await trigger.count()) && !((await trigger.getAttribute('aria-label')) ?? '').includes('Fake scripted')) {
    await trigger.click()
    await page.getByText('Fake scripted', { exact: true }).last().click()
    await page.locator('[role=menu]').waitFor({ state: 'detached', timeout: 5000 }).catch(() => {})
  }
  const input = page.locator('[data-composer-input=true]').first()
  await input.click()
  await page.keyboard.type('look at ')
  await page.keyboard.type(`@${store.slice(0, 6)}`, { delay: 40 })
  const row = page.getByRole('option').filter({ hasText: project }).first()
  await row.waitFor({ timeout: 15000 })
  const rowText = await row.innerText()
  assert.match(rowText, /SQLite/, `the row names the Store's engine: ${JSON.stringify(rowText)}`)
  const menuText = await page.getByRole('listbox').first().innerText()
  assert.match(menuText, /LayerFS projects/, 'the rows carry their section heading')
  await page.screenshot({ path: join(dev, 'project-reference-menu.png') })

  step('picking inserts a chip; send')
  await row.click()
  await page.keyboard.type('please') // a pick leaves a space after the chip
  const draft = await input.innerText()
  assert.match(draft, new RegExp(`@?${project}`), `the draft holds the chip: ${JSON.stringify(draft)}`)
  await page.screenshot({ path: join(dev, 'project-reference-chip.png') })
  await page.getByRole('button', { name: 'Send message' }).click()
  const main = () => page.evaluate(() => (document.querySelector('[data-composer-input=true]')?.closest('main') ?? document.body).innerText)
  await until('the fake model answers', async () => /echo: /.test(await main()) && !(await page.getByRole('button', { name: /^Stop(?:\s|$)/ }).count()), 60000)
  const sid = await page.evaluate(() => window.__dshLayerfs?.selectedSessionId?.())
  assert.ok(sid, 'the session id')
  await page.waitForTimeout(800)
  const chip = page.locator(`[data-layerfs-project="${project}"]`).first()
  await chip.waitFor({ timeout: 10000 })
  assert.equal((await chip.innerText()).trim(), project, 'the transcript shows the sent reference as the project')
  await page.screenshot({ path: join(dev, 'project-reference-turn.png') })

  step('the log: readable user text, then the project block')
  const messages = await until('the log holds the turn', async () => {
    const all = messagesOf(sessionEvents(sid))
    return all.some((m) => m.source.kind === 'layerfs-project-reference') ? all : null
  }, 15000)
  const userIndex = messages.findIndex((m) => m.source.kind === 'user' && textOf(m).includes(`@${project}`))
  assert.ok(userIndex >= 0, `a user message reads @${project}`)
  assert.equal(textOf(messages[userIndex]), `look at @${project} please`)
  assert.ok(!messages.some((m) => textOf(m).includes('layerfs-project:')), 'no raw mention reaches a committed message')
  const ctx = messages[userIndex + 1]
  assert.equal(ctx?.source?.kind, 'layerfs-project-reference', 'the context follows the citing message')
  assert.deepEqual(ctx.source.projects, [project])
  const block = textOf(ctx)
  assert.match(block, new RegExp(`- \`${project}\`: Store \`${store}\` \\(SQLite\\)`))
  assert.match(block, /Branches: `main`/)
  assert.match(block, /binds nothing/)
  assert.match(block, /develop-in-layerfs/)
  console.log(block)
  const answer = messages.find((m) => m.source.kind === 'model')
  assert.equal(textOf(answer), `echo: look at @${project} please`, 'the model answered the readable message')

  step('nothing bound: session.projects is still []')
  assert.deepEqual((await must('session.projects', { sessionId: sid })).projects, [])
  console.log('\nOK')
} catch (error) {
  failed = true
  console.error(error)
  await page.screenshot({ path: join(dev, 'project-reference-failure.png') }).catch(() => {})
  if (logs.length) console.error(logs.join('\n'))
} finally {
  if (!keep) {
    await http('DELETE', `/api/projects/${encodeURIComponent(project)}`).catch(() => {})
    await http('DELETE', `/api/stores/${encodeURIComponent(store)}?confirm=${encodeURIComponent(store)}`).catch((e) => console.warn('cleanup:', e.message))
  }
  await browser.close()
}
process.exit(failed ? 1 : 0)
