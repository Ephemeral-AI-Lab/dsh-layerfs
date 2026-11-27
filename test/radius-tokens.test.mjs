// Every corner radius in the client uses the --lf-radius-* vocabulary (src/client/ui/radius.module.css),
// or 0 / 50% / inherit. Keeps hard-coded and undefined radius tokens from coming back.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const root = new URL('../src/client/', import.meta.url).pathname
const files = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith('.css') ? [join(dir, e.name)] : [])
const ok = /^(0|50%|inherit|var\(--lf-radius-[a-z]+\))$/

test('border-radius values come from the --lf-radius-* tokens', () => {
  const bad = []
  for (const f of files(root)) {
    if (f.endsWith('ui/radius.module.css')) continue
    readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
      const m = line.replace(/\/\*.*?\*\//g, '').match(/border(?:-(?:top|bottom)-(?:left|right))?-radius\s*:\s*([^;]+)/)
      if (m && !m[1].trim().split(/\s+(?![^(]*\))/).every((v) => ok.test(v))) bad.push(`${f.slice(root.length)}:${i + 1} ${m[1].trim()}`)
    })
  }
  assert.deepEqual(bad, [])
})

test('every --lf-radius-* token used is defined', () => {
  const defined = new Set([...readFileSync(join(root, 'ui/radius.module.css'), 'utf8').matchAll(/(--lf-radius-[a-z]+)\s*:/g)].map((m) => m[1]))
  const used = new Set(files(root).flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/var\((--lf-radius-[a-z]+)\)/g)].map((m) => m[1])))
  assert.deepEqual([...used].filter((t) => !defined.has(t)), [])
})
