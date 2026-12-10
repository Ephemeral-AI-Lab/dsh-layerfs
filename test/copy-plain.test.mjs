// Copy in the terminal copies the text as shown, without ANSI escapes (verification pass 2026-12-11).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const src = readFileSync(new URL('../src/client/ui/CommandBlock.tsx', import.meta.url), 'utf8')
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]/g
const plainCopy = (output) => (output && output.includes('\x1b') ? output.replace(ANSI, '') : undefined)

test('red stderr copies without escape codes', () => {
  assert.equal(plainCopy('\x1b[31mcat: nope.txt: No such file or directory\x1b[39m'), 'cat: nope.txt: No such file or directory')
  assert.equal(plainCopy('ok\n\x1b[31merr\x1b[39m'), 'ok\nerr')
})

test('plain output keeps DSH default copy', () => {
  assert.equal(plainCopy('hello'), undefined)
  assert.equal(plainCopy(undefined), undefined)
})

test('CommandBlock passes the plain text to TerminalBlock', () => {
  assert.match(src, /copyText=\{copyText \?\? plainCopy\(output\)\}/)
  assert.match(src, /const ANSI = \/\\x1b\\\[\[0-9;\?\]\*\[ -\/\]\*\[@-~\]\/g/)
})
