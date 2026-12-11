// New project dialog: the "New SQLite Store" tile's label never sits under its
// check and fits at phone width ("New SQLite S…" at 390 px). Checked rendered at
// 390x844 (label scrollWidth = clientWidth); this pins the rules that do it.
//   node --test test/new-project-add-tile.test.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const css = readFileSync(new URL('../src/client/projects/setup/dialog.module.css', import.meta.url), 'utf8')
const px = (re) => Number(re.exec(css)?.[1])

test('the selected add tile keeps its label clear of the check', () => {
  const pad = px(/\.ghostOn \{ padding: 0 (\d+)px; \}/)
  const check = px(/\.tileCheck \{[^}]*width: (\d+)px;/)
  const right = px(/\.ghostOn \.tileCheck \{[^}]*right: (\d+)px;/)
  assert.ok(pad >= check + right, `padding ${pad}px holds the ${check}px check at ${right}px`)
})

test('at phone width "All N" takes its own width and the add tile the rest', () => {
  const phone = /@media \(max-width: 480px\) \{\s*\.tileActions \{ display: flex; \}\s*\.tileActions > \.ghostCell \{ flex: 1 1 auto; min-width: 0; \}\s*\.tileActions > \.ghostCell:not\(:last-child\) \{ flex: 0 0 auto; \}/
  assert.match(css, phone)
})
