// Deleting a Sandbox is called Delete everywhere: the project page's Workspaces
// tab opens the same Delete Sandbox dialog as the Store and machine pages (what
// is lost, the space freed) instead of a generic "Close Sandbox?" confirm, and
// no Storage or machine copy calls a Sandbox delete "Close".
//   node --test test/sandbox-delete-words.test.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { locales as storage } from '../src/client/storage/locale.ts'
import { locales as machines } from '../src/client/machines/locale.ts'

const src = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('the project page deletes a Sandbox through the shared Delete Sandbox dialog', () => {
  const page = src('src/client/storage/ProjectSandboxes.tsx')
  assert.match(page, /<DeleteSandboxDialog name=\{deleting\}/)
  assert.doesNotMatch(page, /'DELETE'/, 'no delete of its own behind a generic confirm')
  assert.equal(storage.en.deleteSandbox, 'Delete Sandbox…')
})

test('no copy calls deleting a Sandbox "Close"', () => {
  // a label or an instruction ("Close X", "Close its Sandboxes first"), not a description of what a restart does
  const close = /\b[Cc]los(e|ing)\b[^.]*\bSandbox|\bclose them first|请先关闭|关闭 ?(\d|\{n\}|Sandbox)/
  for (const [area, locales] of [['storage', storage], ['machines', machines]]) {
    for (const [lang, words] of Object.entries(locales)) {
      const stale = Object.entries(words).filter(([, v]) => typeof v === 'string' && close.test(v))
      assert.deepEqual(stale, [], `${area} ${lang}`)
    }
  }
  for (const lang of ['en', 'zh']) assert.equal(storage[lang].smRemoveSandbox, storage[lang].deleteSandbox, 'Store › Machines says the same')
})
