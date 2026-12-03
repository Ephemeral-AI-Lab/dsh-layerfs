#!/usr/bin/env node
// A STAND-IN LayerFS CLI for the Doctor page: it answers the calls the page
// makes with the real answers of doctor-examples.json, per scenario
// (doctor-scenarios.mjs):
//
//   home get --with tree --detail                 the records tree
//   machine|store|sandbox tree --full --detail    one place's tree
//   <family> doctor --detail …                    the scenario's answer; with --progress, its
//                                                 captured progress lines on stderr first
//   store|project verify --progress               the scenario's answer, after its progress lines
//   store repair-mount-holders, sandbox remove    a remedy step: counted, never passed on; once
//                                                 every step ran, the scenario answers its `after` calls
//   --version --json, help --json                 the captured discovery
//
// SIGTERM during a doctor or a Verify answers the partial answer LayerFS gives
// (`reason: cancelled`), exit 0, as LayerFS does. Everything else goes to
// $LFS_REAL_CLI unchanged when it is set (a private dev server keeps its other
// pages); without it the stand-in refuses it `Unsupported`.
//
//   DSH_LAYERFS_CLI=test/fixtures/doctor-cli.mjs  LFS_DOCTOR_DIR=<a folder>  [LFS_REAL_CLI=<the real CLI>]
// (without LFS_DOCTOR_DIR: the folder around LAYERFS_ROOT's `home`, as the route tests set it up)
//
// <LFS_DOCTOR_DIR>/control.json, read on every call, every key optional:
//   { "scenario": "down",              a key of SCENARIOS (default healthy)
//     "step": 0,                       ms before each progress line
//     "refuse": { "store.repair_mount_holders": "Conflict" },   refuse a call with this code
//     "lose": ["store.doctor"] }       exit without an answer (a lost reply)
// state.json there counts remedy steps. Every process adds `<epoch ms> <argv JSON>` to spawns.log.
import { spawn } from 'node:child_process'
import { appendFileSync, readFileSync, writeFileSync, writeSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { answerFor, callKey, cancelledDoctor, cancelledVerify, EXAMPLES } from './doctor-scenarios.mjs'

const realCli = process.env.LFS_REAL_CLI
const args = process.argv.slice(2)
// the stand-in's folder: LFS_DOCTOR_DIR, else the folder around the home it is given (a test's)
const root = process.env.LAYERFS_ROOT
const dir = process.env.LFS_DOCTOR_DIR ?? (root ? (basename(root) === 'home' ? dirname(root) : root) : null)
const discovery = args[0] === '--version' || args[0] === 'help'
if (!dir && !(discovery && !realCli)) { process.stderr.write('doctor-cli: set LFS_DOCTOR_DIR\n'); process.exit(2) }
if (dir) try { appendFileSync(join(dir, 'spawns.log'), `${Date.now()} ${JSON.stringify(args)}\n`) } catch { /* the folder is gone: still answer */ }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
function emit(fd, text) {
  const data = Buffer.from(text)
  for (let done = 0; done < data.length;) {
    try { done += writeSync(fd, data, done) } catch (error) {
      if (error?.code !== 'EAGAIN') throw error
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5)
    }
  }
}
const answer = (value) => { emit(1, `${JSON.stringify(value)}\n`); process.exit(0) }
const refuse = (code, message) => { emit(2, `${JSON.stringify({ error: code, message })}\n`); process.exit(125) }
const json = (name) => { try { return JSON.parse(readFileSync(join(dir, name), 'utf8')) } catch { return {} } }
const control = json('control.json')
const scenario = control.scenario ?? 'healthy'
const state = () => { const s = json('state.json'); return s.scenario === scenario ? s : { scenario, steps: 0, remedied: false } }

function pass() {
  if (!realCli) refuse('Unsupported', `the Doctor stand-in does not answer \`${args.slice(0, 2).join(' ')}\`; set LFS_REAL_CLI to pass it on`)
  const child = spawn(realCli, args, { stdio: 'inherit' })
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(signal, () => { try { child.kill(signal) } catch { /* already gone */ } })
  child.on('error', () => process.exit(127))
  child.on('exit', (code, signal) => { if (signal) process.kill(process.pid, signal); else process.exit(code ?? 1) })
}

const [family, rawCall] = args
const call = String(rawCall ?? '').replace(/-/g, '_')
const dash = args.indexOf('--')
const words = dash >= 0 ? args.slice(2, dash) : args.slice(2)
const positionals = dash >= 0 ? args.slice(dash + 1) : words.filter((a) => !a.startsWith('--'))
const flag = (name) => words.some((a) => a === `--${name}` || a === `--${name}=true`)
const kindOf = (f) => (f === 'backup' ? 'bucket' : f)

if (control.refuse?.[`${family}.${call}`]) refuse(control.refuse[`${family}.${call}`], `the stand-in refuses ${family} ${call}`)
if ((control.lose ?? []).includes(`${family}.${call}`)) process.exit(0)

/** Progress lines, then the answer; on SIGTERM the partial answer, at once. */
async function stream(lines, full, partial) {
  let stopped = false
  process.on('SIGTERM', () => { stopped = true })
  for (const line of lines) {
    if (stopped) break
    if (control.step) await sleep(control.step)
    if (stopped) break
    if (flag('progress')) emit(2, `${JSON.stringify(line)}\n`)
  }
  // a Stop that comes at the very end still gets the partial answer, as LayerFS's does
  if (control.hold) for (let i = 0; i < control.hold / 10 && !stopped; i++) await sleep(10)
  answer(stopped ? partial(full) : full)
}

if (family === '--version' || family === 'help') {
  if (realCli) pass()
  else if (family === '--version') answer(EXAMPLES.examples.version)
  else answer(EXAMPLES.examples.help)
} else if (family === 'home' && call === 'get' && words.includes('tree')) {
  const tree = answerFor(scenario, 'tree:home')
  answer(tree.answer)
} else if (call === 'tree' && ['machine', 'store', 'sandbox'].includes(family)) {
  const got = answerFor(scenario, callKey('tree', family, positionals[0]))
  if (!got) refuse('NotFound', `no ${family} ${positionals[0]}`)
  answer(got.answer)
} else if (call === 'doctor' && ['home', 'machine', 'store', 'project', 'sandbox', 'workspace', 'backup'].includes(family)) {
  const got = answerFor(scenario, callKey('doctor', kindOf(family), positionals[0]), state().remedied)
  if (!got) refuse('NotFound', `no ${family} ${positionals[0] ?? ''}`)
  await stream(got.progress, got.answer, cancelledDoctor)
} else if (call === 'verify' && (family === 'store' || family === 'project')) {
  const got = answerFor(scenario, callKey('verify', family, positionals[0]))
  if (!got) refuse('NotFound', `no ${family} ${positionals[0]}`)
  await stream(got.progress, got.answer, cancelledVerify)
} else if ((family === 'store' && call === 'repair_mount_holders') || (family === 'sandbox' && call === 'remove')) {
  // a remedy step (never passed on: a stand-in's `sandbox remove` must not reach a real home).
  // Once the scenario's remedy has had all its steps, the scenario answers its `after` calls.
  const s = state()
  s.steps = (s.steps ?? 0) + 1
  const offered = answerFor(scenario, 'doctor:store:local')?.answer?.remedy
  if (offered && s.steps >= offered.steps.length) s.remedied = true
  writeFileSync(join(dir, 'state.json'), JSON.stringify(s))
  answer(family === 'sandbox' ? { sandbox: positionals[0] ?? null, removed: true } : { action: positionals[2] ?? null, operation: words[words.indexOf('--op') + 1] ?? null, status: 'settled' })
} else pass()
