// A stopped Create in New project shows LayerFS's message on a row under its
// status, not only in the tooltip (#114).
//   node --test test/stopped-why.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const src = (rel) => readFileSync(join(root, rel), 'utf8')

test('the stopped line shows LayerFS\'s message on its own row, clamped to three lines', () => {
  const dialog = src('src/client/projects/setup/ProjectDialog.tsx')
  const stopped = dialog.slice(dialog.indexOf('function Stopped('), dialog.indexOf('\n}\n', dialog.indexOf('function Stopped(')))
  assert.match(stopped, /\{r\.message \? <span className=\{css\.stoppedWhy\} data-stopped-why aria-hidden="true">\{r\.message\}<\/span> : null\}/, 'the message row, only when there is a message; hidden from screen readers')
  assert.match(stopped, /label=\{`\$\{word\}: \$\{r\.message\}`\}/, 'screen readers hear the message once, in the status button\'s label')
  assert.match(stopped, /detail=\{<>\{r\.message\}/, 'the tooltip keeps the full message')
  const css = src('src/client/projects/setup/dialog.module.css')
  assert.match(css.match(/\.stopped \{([^}]*)\}/)?.[1] ?? '', /flex-wrap: wrap/, 'the stopped line wraps, so the row goes under it')
  const rule = css.match(/\.stoppedWhy \{([^}]*)\}/)?.[1] ?? ''
  assert.match(rule, /flex-basis: 100%/, 'its own row under the status')
  assert.match(rule, /-webkit-line-clamp: 3/, 'clamped to three lines')
  assert.match(rule, /(?<!-webkit-)line-clamp: 3/, 'and the standard property')
  assert.match(rule, /overflow-wrap: anywhere/, 'a long path wraps')
})
