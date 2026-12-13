// Narrow shapes (issue #112): DSH 0.3's Modal card (`width: min(380px, 100%)`,
// one class, loaded after the plugin's CSS) beat every plugin class that sized
// a dialog, CSS modules scope container names per file, and fixed columns
// squeezed names to a few pixels at phone width. Assert the source so a later
// edit cannot quietly put a 380px dialog or a one-letter-a-line column back.
//   node --test test/narrow-layouts.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const client = join(root, 'src/client')
const src = (p) => readFileSync(join(client, p), 'utf8')
const files = (dir, ext) => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n)
  return statSync(p).isDirectory() ? files(p, ext) : p.endsWith(ext) ? [p] : []
})
const uncomment = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '')
const block = (css, selector) => {
  const i = css.indexOf(selector)
  assert.ok(i >= 0, `${selector} exists`)
  return css.slice(i, css.indexOf('}', i) + 1)
}

test('DSH Modal card: the rule the plugin has to outrank', (t) => {
  const p = join(root, 'node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/Modal.module.css')
  if (!existsSync(p)) return t.skip('DSH primitives not installed')
  assert.match(readFileSync(p, 'utf8'), /\.dialog\s*\{[^}]*width:\s*min\(380px, 100%\)/)
})

// leaf rules at any @media/@container depth, as [selectors, declarations]
const rules = (css) => {
  const out = []
  const walk = (s) => {
    for (let i = 0; i < s.length;) {
      const open = s.indexOf('{', i)
      if (open < 0) break
      let depth = 1
      let j = open + 1
      for (; depth && j < s.length; j++) depth += s[j] === '{' ? 1 : s[j] === '}' ? -1 : 0
      const head = s.slice(i, open).trim()
      const body = s.slice(open + 1, j - 1)
      if (head.startsWith('@')) walk(body)
      else out.push([head.split(',').map((x) => x.trim()), body])
      i = j
    }
  }
  walk(uncomment(css))
  return out
}
// each <Modal …> opening tag, and the expression in its className={…} (braces balanced)
const modalTags = (tsx) => [...tsx.matchAll(/<Modal\b/g)].map((m) => {
  let depth = 0
  let j = m.index
  for (; j < tsx.length; j++) {
    if (tsx[j] === '{') depth++
    else if (tsx[j] === '}') depth--
    else if (tsx[j] === '>' && depth === 0) break
  }
  return tsx.slice(m.index, j)
})
const classNameOf = (tag) => {
  const i = tag.indexOf('className={')
  if (i < 0) return ''
  let depth = 1
  let j = i + 11
  for (; depth && j < tag.length; j++) depth += tag[j] === '{' ? 1 : tag[j] === '}' ? -1 : 0
  return tag.slice(i + 11, j - 1)
}

test('the rule reader sees every rule, inside media blocks too', () => {
  const r = rules('.a { width: 1px } @media (x) { .b { width: 2px } .c, .d { gap: 0 } } .e{}')
  assert.deepEqual(r.map(([sels]) => sels.join(',')), ['.a', '.b', '.c,.d', '.e'])
  assert.equal(classNameOf('<Modal open className={`${toneScope} ${css.dialog}`} title={t(\'x\')}'), '`${toneScope} ${css.dialog}`')
})

test('a class that sizes a DSH Modal outranks the card ([role] or a doubled class)', () => {
  const found = []
  let seen = 0
  for (const file of files(client, '.tsx')) {
    const tsx = readFileSync(file, 'utf8')
    const imports = new Map([...tsx.matchAll(/import (\w+) from '([^']+\.module\.css)'/g)].map((m) => [m[1], join(dirname(file), m[2])]))
    for (const tag of modalTags(tsx)) {
      for (const [, alias, name] of classNameOf(tag).matchAll(/\b(\w+)\.(\w+)\b/g)) {
        const cssFile = imports.get(alias)
        if (!cssFile) continue
        seen++
        // a bare `.name` (alone or in a selector list) that sets a width loses to the card
        for (const [sels, body] of rules(readFileSync(cssFile, 'utf8'))) {
          if (sels.includes(`.${name}`) && /(^|;|\s)width\s*:/.test(body)) found.push(`${relative(root, file)}: .${name} in ${relative(root, cssFile)}`)
        }
      }
    }
  }
  assert.ok(seen >= 8, `read the Modal classes (${seen})`)
  assert.deepEqual(found, [], 'size a Modal with .x[role=\'dialog\'] (DialogFrame sizes itself)')
})

test('the dialogs that were 380px ask for their own width', () => {
  assert.match(block(src('files/History.module.css'), ".diffModal[role='dialog'] {"), /width:\s*min\(880px, 100%\)/)
  assert.match(block(src('files/History.module.css'), ".compareModal[role='dialog'] {"), /width:\s*min\(1040px, 100%\)/)
  const machines = src('machines/machines.module.css')
  assert.match(block(machines, ".spaceDialog[role='dialog'] {"), /width:\s*min\(640px/)
  assert.match(block(machines, ".modalDialog[role='dialog'] {"), /width:\s*min\(520px/)
  assert.match(src('machines/MachineImages.tsx'), /className=\{clsx\(css\.dialog, css\.modalDialog\)\}/)
  assert.match(block(src('machines/terminal.module.css'), ".dialog[role='dialog'] {"), /width:\s*min\(480px, 100%\)/)
})

test('a container query names a container declared in its own CSS module', () => {
  const missing = []
  for (const file of files(client, '.css')) {
    const css = uncomment(readFileSync(file, 'utf8'))
    const declared = new Set([...css.matchAll(/container(?:-name)?\s*:\s*([\w-]+)\s*(?:\/|;)/g)].map((m) => m[1]))
    for (const m of css.matchAll(/@container\s+([a-zA-Z][\w-]*)\s*\(/g)) if (!declared.has(m[1])) missing.push(`${relative(root, file)}: ${m[1]}`)
  }
  assert.deepEqual(missing, [], 'CSS modules scope container names per file')
})

test('the commit-diff dialog body is the diff\'s files-main container', () => {
  assert.match(block(src('files/Files.module.css'), '.diffHost {'), /container:\s*files-main \/ inline-size/)
  assert.match(src('files/ProjectHistory.tsx'), /contentClassName=\{clsx\(css\.diffModalBody, filesCss\.diffHost\)\}/)
  assert.doesNotMatch(block(src('files/History.module.css'), '.diffModalBody {'), /container/)
})

test('the Doctor page queries a wrapper, not itself', () => {
  const css = src('doctor/DoctorPage.module.css')
  assert.doesNotMatch(block(css, '.root {'), /container/)
  assert.match(block(css, '.frame {'), /container-type:\s*inline-size/)
  assert.match(src('doctor/DoctorPage.tsx'), /<div className=\{css\.frame\}>\s*<div className=\{css\.root\}>/)
})

test('touch rules give text fields 44px, never a checkbox', () => {
  for (const file of files(client, '.css')) {
    const css = uncomment(readFileSync(file, 'utf8'))
    assert.doesNotMatch(css, /:is\([^)]*\binput,/, `${relative(root, file)}: a bare input in :is() stretches checkboxes`)
  }
  assert.match(src('logs/logs.module.css'), /\.filters input:not\(\[type='checkbox'\], \[type='radio'\]\),/)
  assert.match(src('setup/setup.module.css'), /\.modal input:not\(\[type='checkbox'\], \[type='radio'\]\) \{/)
  assert.match(src('ui/ui.module.css'), /\.touchField\.touchField \{\s*height:\s*var\(--lfs-tap, 44px\)/)
  assert.match(src('storage/Storage.module.css'), /\.fieldInput\.fieldInput \{\s*height:\s*var\(--lfs-tap, 44px\)/)
})

test('phone footers keep each action at least its label and wrap', () => {
  const ui = src('ui/ui.module.css')
  assert.match(block(ui, '  .confirmFooter {'), /flex-wrap:\s*wrap/)
  assert.match(block(ui, '  .confirmFooter > button {'), /flex:\s*1 1 max-content/)
  assert.match(block(src('ui/dialog.module.css'), '.foot {'), /flex-wrap:\s*wrap/)
  for (const p of ['exports/ExportDialog.module.css', 'exports/Export.module.css', 'picker/picker.module.css']) {
    assert.doesNotMatch(src(p), /button \{\s*flex:\s*1 1 0;/, `${p}: a 1 1 0 button shrinks below its label`)
  }
})

test('phone tables keep a readable name column', () => {
  const backups = src('storage/Backups.module.css')
  const phone = backups.slice(backups.indexOf('@media (max-width: 480px)'))
  assert.match(block(phone, '  .tr {'), /grid-template-columns:\s*minmax\(0, 1fr\) auto 32px/)
  assert.match(block(phone, '  .thead {'), /display:\s*none/)
  assert.match(block(backups, '.bucketFilter {'), /overflow-x:\s*auto/)
  assert.match(block(src('storage/StoreOverview.module.css'), '.cardHead {'), /flex-wrap:\s*wrap/)
  const machines = src('machines/machines.module.css')
  const images = machines.slice(machines.indexOf('.imgTr[data-earlier] .imgRowMain'))
  assert.match(images, /@media \(max-width: 640px\) \{\s*\.imgTr \{\s*grid-template-columns:\s*32px minmax\(0, 1fr\) auto 32px/)
  assert.match(block(machines, '.creatingActions {'), /flex-wrap:\s*wrap/)
  assert.match(machines, /@container lfs-dt-group \(max-width: 320px\)/)
  assert.match(block(machines, '.spCols {'), /minmax\(0, 1fr\) minmax\(0, 1\.2fr\)/)
  assert.match(machines, /@container \(max-width: 600px\) \{\s*\.spCols/)
})

test('logs: caller chips keep their width; Attach rows read box, mark, name', () => {
  const logs = src('logs/logs.module.css')
  assert.match(block(logs, '  .railGroup {'), /flex:\s*none/)
  const pg = src('storage/PgDialogs.module.css')
  assert.match(block(pg, '.check.check {'), /display:\s*contents/)
  assert.match(block(pg, '.check > span:first-child {'), /order:\s*0/)
  assert.match(block(src('storage/Nav.module.css'), '.switchList.switchList {'), /max-width:\s*min\(420px/)
})

test('the setup folder tree has two rows on a phone sheet', () => {
  const css = src('setup/setup.module.css')
  const phone = css.slice(css.lastIndexOf('@media (max-width: 640px)'))
  assert.match(block(phone, '  .treeLine {'), /grid-template-columns:\s*16px 20px minmax\(0, 1fr\) max-content/)
  assert.match(block(phone, '  .treeActions {'), /grid-row:\s*1/)
})
