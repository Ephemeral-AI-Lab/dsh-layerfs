// Focus returns to the menu button after a dialog it opened closes (verification pass 2026-12-11).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const src = readFileSync(new URL('../src/client/ui/focus-return.ts', import.meta.url), 'utf8')
const entry = readFileSync(new URL('../src/client/index.tsx', import.meta.url), 'utf8')

// returnTarget, restated (the module is TypeScript)
const returnTarget = (active, body, dialogOpen, trigger) => {
  if (dialogOpen) return null
  if (active && active !== body) return null
  return trigger && trigger.isConnected ? trigger : null
}

test('focus on <body>, no dialog: back to the remembered trigger', () => {
  const body = {}, trigger = { isConnected: true }
  assert.equal(returnTarget(body, body, false, trigger), trigger)
  assert.equal(returnTarget(null, body, false, trigger), trigger)
})

test('focus already placed, another dialog open, or the trigger gone: nothing', () => {
  const body = {}, trigger = { isConnected: true }
  assert.equal(returnTarget({}, body, false, trigger), null)
  assert.equal(returnTarget(body, body, true, trigger), null)
  assert.equal(returnTarget(body, body, false, { isConnected: false }), null)
  assert.equal(returnTarget(body, body, false, null), null)
})

test('the module matches the restated rule and the entry installs it', () => {
  assert.match(src, /if \(dialogOpen\) return null\n  if \(active && active !== body\) return null\n  return trigger && trigger.isConnected \? trigger : null/)
  assert.match(src, /\[aria-haspopup\]:not\(\[aria-haspopup="false"\]\)/)
  assert.match(entry, /installFocusReturn\(\)/)
})
