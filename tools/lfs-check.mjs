#!/usr/bin/env node
// LayerFS state before/after a test (docs/specs/backend-e2e-tests.md §3.4): a
// read-only snapshot of a dev server's PRIVATE LayerFS home, and the difference
// between two snapshots, with the calls the dev server made between them (the
// `dsh`-caller lines of LayerFS's own call log, `home log`).
//
//   node tools/lfs-check.mjs [<dev dir>] [--save <file>] [--diff <before.json>] [--json]
//
// <dev dir> defaults to $DSH_LAYERFS_DEV_DIR, else .dev. The LayerFS folder (LayerFS's
// root, passed as LAYERFS_ROOT) is <dev dir>/layerfs, the one scripts/dev.mjs gives the
// server, and the home is found in it: <dev dir>/layerfs/home (never ~/.layerfs). The
// pinned CLI is $DSH_LAYERFS_CLI (scripts/runtime-pin.mjs); nothing else is looked for.
// Every CLI call made here is a read (`list`, `get`, `doctor`) without a `dsh` caller, so
// none of them counts as one of the dev server's calls.
//
// snapshot(devDir) → { at, root, home, machines, stores, projects, sandboxes, workspaces, branches,
//   mounts, doctor, daemonLogs, calls, errors }
// diff(before, after) → { failures: [{ kind, message }], notes: [{ kind, message }] }
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { runtimePin } from '../scripts/runtime-pin.mjs'
import { setWriteClass, writesCall } from '../src/shared/logs.ts'
import { lineOfItem } from '../src/host/logs/source.ts'
import { homeIn } from '../src/host/folder.ts'

/**
 * A call-log line's argv is a write when the pinned CLI's own call table says so
 * (`help --json` `form.writes`), the rule the host marks its Logs lines with
 * (`setWriteClass` at discovery). The table is read once, on first use.
 */
let classed = false
export function isWriteCall(argv, cli = pinnedCli()) {
  if (!classed) {
    const out = execFileSync(cli, ['help', '--json'], { encoding: 'utf8', timeout: 15_000, maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })
    setWriteClass(JSON.parse(out).calls ?? [])
    classed = true
  }
  return writesCall((argv ?? []).map(String))
}

/** Daemon log lines that are problems. */
const LOG_ERROR = /\bpanic(?:ked)?\b|\bERROR\b|\bFATAL\b|\bAbort(?:ed)?\b/
/**
 * Daemon log lines recorded but not failures. ConnectionFailure: the host daemon logs one
 * for every client connection that closes after its reply (cause `CloseFailed … UnexpectedEof`,
 * request `end-session`), i.e. on every ordinary CLI read; reported as a note with the count.
 */
const LOG_NOTED = [{ re: /^ConnectionFailure \{/, kind: 'ConnectionFailure' }]

/** The pinned CLI the dev server uses (env, else newest installed runtime in ~/.layerfs; never in a private root named by LAYERFS_ROOT). */
export function pinnedCli(env = process.env) {
  if (env.DSH_LAYERFS_CLI) return env.DSH_LAYERFS_CLI
  const { LAYERFS_ROOT: _ignored, ...rest } = env
  const pin = runtimePin(rest)
  if (!pin) throw new Error('lfs-check: no LayerFS CLI (set DSH_LAYERFS_CLI)')
  return pin.cli
}

/** The home LayerFS finds in a root: the root itself while it holds layerfs.json, else `<root>/home`. */
export { homeIn }

/** The private LayerFS root (the folder, LAYERFS_ROOT) of a dev dir, `<dev dir>/layerfs`; refuses the user's ~/.layerfs. */
export function privateRoot(devDir) {
  const root = resolve(devDir, 'layerfs')
  const user = resolve(homedir(), '.layerfs')
  const real = (p) => { try { return realpathSync(p) } catch { return p } }
  if (real(root) === real(user) || real(root).startsWith(`${real(user)}/`)) throw new Error(`lfs-check: refusing the user's LayerFS folder ${user}`)
  return root
}

/** The private home of a dev dir (found in {@link privateRoot}); refuses the user's home. */
export const privateHome = (devDir) => homeIn(privateRoot(devDir))

/** Files named like logs under the home, skipping Workspace mount trees. */
function daemonLogFiles(home, mounted) {
  const out = []
  const walk = (dir, depth) => {
    if (depth > 8) return
    let entries = []
    try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      const path = join(dir, e.name)
      if (e.isDirectory()) {
        if (e.name === 'workspaces' || e.name === 'store' || mounted.has(path)) continue
        walk(path, depth + 1)
      } else if (e.isFile() && /(^|[.-])log(\.\d+)?$|\.log(\.\d+)?$|^daemon\.(out|err)$/.test(e.name)) out.push(path)
    }
  }
  walk(home, 0)
  return out.sort()
}

/** Problem lines of one log file: counts by normalized text (addresses, ports and numbers folded). */
function scanLog(path) {
  const errors = {}, noted = {}
  let text = ''
  try { text = readFileSync(path, 'utf8') } catch { return { size: null, errors, noted } }
  for (const line of text.split('\n')) {
    if (!line) continue
    const n = LOG_NOTED.find((x) => x.re.test(line))
    if (n) { noted[n.kind] = (noted[n.kind] ?? 0) + 1; continue }
    if (LOG_ERROR.test(line)) {
      const key = line.replace(/\d+/g, 'N').slice(0, 300)
      errors[key] = (errors[key] ?? 0) + 1
    }
  }
  return { size: Buffer.byteLength(text), errors, noted }
}

/** Every item of a paged CLI listing. */
function listAll(run, args) {
  const items = []
  let pos = null
  for (let i = 0; i < 100; i++) {
    const page = run([...args, ...(pos ? ['--page-pos', String(pos)] : [])])
    items.push(...(page?.items ?? []))
    pos = page?.next_page_pos ?? null
    if (!pos || page?.has_more === false) break
  }
  return items
}

/**
 * Snapshot a dev dir's private LayerFS home and call log (read only).
 * @param devDir - the dev server's `DSH_LAYERFS_DEV_DIR`.
 * @param opts.cli - the pinned CLI (default {@link pinnedCli}).
 * @param opts.sandboxDetail - `sandbox get` each Sandbox for its Workspaces (default true, at most 40).
 */
export async function snapshot(devDir, { cli = pinnedCli(), sandboxDetail = true } = {}) {
  const root = privateRoot(devDir), home = homeIn(root)
  if (!existsSync(home)) throw new Error(`lfs-check: no LayerFS home at ${home}`)
  const errors = []
  const env = { ...process.env, LAYERFS_ROOT: root, LAYERFS_CALLER: 'dsh-admin' }
  delete env.LAYERFS_LOGS_TAG
  const run = (args) => {
    try {
      // `--json`: LayerFS main prints text into a pipe (layerfs#899); these words have no `--`
      const out = execFileSync(cli, [...args, '--json'], { env, encoding: 'utf8', timeout: 60_000, maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })
      return JSON.parse(out)
    } catch (e) {
      const stderr = String(e.stderr ?? '').trim().slice(0, 400)
      const stdout = String(e.stdout ?? '').trim()
      let refusal = null
      try { refusal = JSON.parse(stdout || stderr) } catch {}
      errors.push({ argv: args.join(' '), status: e.status ?? null, code: refusal?.code ?? null, message: refusal?.message ?? (stderr || e.message) })
      return null
    }
  }
  // Rows name themselves by their noun in LayerFS main (`machine`, `store`, `sandbox`, `branch`); older builds said `name`.
  const machineList = run(['machine', 'list'])
  const machines = (machineList?.items ?? machineList?.machines ?? []).map((m) => ({ name: m.machine ?? m.name, platform: m.platform ?? null, state: m.state ?? null }))
  const stores = {}
  for (const s of run(['store', 'list'])?.items ?? []) stores[s.store ?? s.name] = { kind: s.engine ?? s.kind ?? null, machine: s.machine ?? null, projects: s.projects ?? [] }
  const projects = {}
  for (const p of listAll(run, ['project', 'list'])) projects[p.project ?? `${p.store}/${p.name}`] = { machine: p.machine ?? null, id: p.id ?? null }
  const sandboxes = {}, workspaces = {}
  const sbx = listAll(run, ['sandbox', 'list'])
  const sandboxName = (s) => s.sandbox ?? s.name ?? s.id
  for (const s of sbx) sandboxes[sandboxName(s)] = { project: s.project ?? null, machine: s.machine ?? null, state: s.state ?? null }
  if (sandboxDetail) {
    for (const s of sbx.slice(0, 40)) {
      if (s.state && s.state !== 'running') continue
      const got = run(['sandbox', 'get', sandboxName(s)])
      for (const w of got?.workspaces ?? []) workspaces[`${sandboxName(s)}:${w.workspace ?? w.name ?? w.namespace}`] = { branch: w.branch ?? null, mounted: !!w.mounted, dirty: (w.dirty?.entries ?? 0) + (w.dirty?.inodes ?? 0) }
    }
  }
  const branches = {}
  for (const project of Object.keys(projects)) branches[project] = listAll(run, ['branch', 'list', project]).map((b) => b.branch ?? b.name).sort()
  let mounts = []
  try { mounts = execFileSync('mount', [], { encoding: 'utf8' }).split('\n').filter((l) => l.includes(home)).map((l) => l.trim()) } catch (e) { errors.push({ argv: 'mount', message: e.message }) }
  const mountPoints = new Set(mounts.map((l) => l.match(/ on (.+?) \(/)?.[1]).filter(Boolean))
  const doctorReport = run(['doctor'])
  const doctor = (doctorReport?.findings ?? []).map((f) => ({
    severity: f.severity ?? 'error',
    entity: f.entity ? `${f.entity.kind ?? ''}:${f.entity.name ?? ''}` : '',
    message: String(f.message ?? ''),
  }))
  const daemonLogs = {}
  for (const file of daemonLogFiles(home, mountPoints)) daemonLogs[file] = scanLog(file)
  const calls = { at: Date.now() }
  return { at: Date.now(), root, home, cli, machines, stores, projects, sandboxes, workspaces, branches, mounts, doctor, daemonLogs, calls, errors }
}

/**
 * The dev server's calls between two snapshots, oldest first: the lines of LayerFS's own
 * call log (`home log --detail`, newest first, paged) with a `dsh` caller, logged from
 * `before.calls.at` to `after.calls.at`. `home log` is quiet: reading it adds no line.
 */
export function callsSince(before, after) {
  const env = { ...process.env, LAYERFS_ROOT: after.root, LAYERFS_CALLER: 'dsh-admin' }
  delete env.LAYERFS_LOGS_TAG
  const from = before.calls?.at ?? 0, to = after.calls?.at ?? Date.now()
  const out = []
  let cursor = null
  for (let page = 0; page < 100; page++) {
    const text = execFileSync(after.cli, ['home', 'log', '--json', '--detail', '--limit', '1000', ...(cursor ? ['--cursor', cursor] : [])], { env, encoding: 'utf8', timeout: 60_000, maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })
    const answer = JSON.parse(text)
    let older = false
    for (const item of answer?.items ?? []) {
      const line = lineOfItem(item)
      if (!line) { out.push({ malformed: JSON.stringify(item).slice(0, 200) }); continue }
      if (line.at < from) { older = true; continue }
      if (line.at <= to && line.caller?.startsWith('dsh')) out.push(line)
    }
    cursor = typeof answer?.next_cursor === 'string' && answer.next_cursor ? answer.next_cursor : null
    if (older || !cursor) break
  }
  return out.reverse()
}

const keysAdded = (a, b) => Object.keys(b ?? {}).filter((k) => !(k in (a ?? {})))
const keysRemoved = (a, b) => Object.keys(a ?? {}).filter((k) => !(k in (b ?? {})))
/** Doctor findings compared without the numbers in their text (counts and ports change between reads). */
const findingKey = (f) => `${f.severity}|${f.entity}|${f.message.replace(/\d+(\.\d+)?/g, 'N')}`

/**
 * What changed between two snapshots.
 * @param opts.allowOutcomes - `(line) => reason|null`: non-ok call outcomes to report as notes.
 * @returns {{ failures: {kind, message}[], notes: {kind, message}[], calls: object[] }}
 */
export function diff(before, after, { allowOutcomes = () => null } = {}) {
  const failures = [], notes = []
  const fail = (kind, message) => failures.push({ kind, message })
  const note = (kind, message) => notes.push({ kind, message })
  const machinesBefore = new Map((before.machines ?? []).map((m) => [m.name, m]))
  for (const m of after.machines ?? []) {
    const was = machinesBefore.get(m.name)
    if (!was) fail('machine', `new machine ${m.name}`)
    else if (was.state !== m.state) fail('machine', `machine ${m.name} ${was.state} → ${m.state}`)
  }
  for (const s of keysAdded(before.stores, after.stores)) fail('store', `new Store ${s}`)
  for (const s of keysRemoved(before.stores, after.stores)) fail('store', `Store ${s} disappeared`)
  for (const p of keysAdded(before.projects, after.projects)) fail('project', `new project ${p}`)
  for (const p of keysRemoved(before.projects, after.projects)) fail('project', `project ${p} disappeared`)
  for (const s of keysAdded(before.sandboxes, after.sandboxes)) fail('sandbox', `new Sandbox ${s} (${after.sandboxes[s].project})`)
  for (const s of keysRemoved(before.sandboxes, after.sandboxes)) fail('sandbox', `Sandbox ${s} disappeared`)
  for (const [s, v] of Object.entries(after.sandboxes)) {
    const was = before.sandboxes[s]
    if (was && was.state !== v.state) fail('sandbox', `Sandbox ${s} ${was.state} → ${v.state}`)
  }
  for (const w of keysAdded(before.workspaces, after.workspaces)) fail('workspace', `new Workspace ${w} (branch ${after.workspaces[w].branch})`)
  for (const w of keysRemoved(before.workspaces, after.workspaces)) fail('workspace', `Workspace ${w} disappeared`)
  for (const [w, v] of Object.entries(after.workspaces)) {
    const was = before.workspaces[w]
    if (!was) continue
    if (was.mounted !== v.mounted) fail('workspace', `Workspace ${w} ${was.mounted ? 'unmounted' : 'mounted'}`)
    if (was.branch !== v.branch) fail('workspace', `Workspace ${w} branch ${was.branch} → ${v.branch}`)
    if (was.dirty !== v.dirty) fail('workspace', `Workspace ${w} dirty ${was.dirty} → ${v.dirty}`)
  }
  for (const [project, names] of Object.entries(after.branches)) {
    const was = new Set(before.branches[project] ?? [])
    const now = new Set(names)
    for (const b of names) if (!was.has(b)) fail('branch', `new branch ${project}@${b}`)
    for (const b of was) if (!now.has(b)) fail('branch', `branch ${project}@${b} disappeared`)
  }
  const mountsBefore = new Set(before.mounts)
  for (const m of after.mounts) if (!mountsBefore.has(m)) fail('mount', `new mount ${m}`)
  const mountsAfter = new Set(after.mounts)
  for (const m of before.mounts) if (!mountsAfter.has(m)) fail('mount', `mount gone ${m}`)
  const findingsBefore = new Set(before.doctor.map(findingKey))
  for (const f of after.doctor) {
    if (findingsBefore.has(findingKey(f))) continue
    if (f.severity === 'warning') note('doctor', `new doctor warning ${f.entity}: ${f.message}`)
    else fail('doctor', `new doctor ${f.severity} ${f.entity}: ${f.message}`)
  }
  for (const [file, log] of Object.entries(after.daemonLogs)) {
    const was = before.daemonLogs[file] ?? { errors: {}, noted: {} }
    for (const [line, n] of Object.entries(log.errors)) if (n > (was.errors[line] ?? 0)) fail('daemon-log', `${file}: ${n - (was.errors[line] ?? 0)}× ${line}`)
    for (const [kind, n] of Object.entries(log.noted)) if (n > (was.noted[kind] ?? 0)) note('daemon-log', `${file.replace(after.home, '<home>')}: +${n - (was.noted[kind] ?? 0)} ${kind} lines`)
  }
  const errorsBefore = new Set(before.errors.map((e) => `${e.argv}|${e.code}`))
  for (const e of after.errors) if (!errorsBefore.has(`${e.argv}|${e.code}`)) fail('lfs-check', `CLI ${e.argv}: ${e.code ?? e.status} ${e.message}`)
  const calls = callsSince(before, after)
  for (const line of calls) {
    if (line.malformed) { fail('call-log', `malformed line ${line.malformed}`); continue }
    const words = (line.argv ?? []).join(' ')
    if (line.outcome && line.outcome !== 'ok') {
      const reason = allowOutcomes(line)
      if (reason) note('call-log', `${line.outcome}: ${words} (allowed: ${reason})`)
      else fail('call-log', `${line.outcome}: ${words} [${line.tag ?? ''}]`)
    }
    if (isWriteCall(line.argv)) fail('call-log', `write call during a read-only window: ${words} → ${line.outcome} [${line.tag ?? ''}]`)
  }
  return { failures, notes, calls }
}

/** One line per difference, failures first. */
export function formatDiff({ failures, notes, calls }) {
  const out = [`lfs-check: ${failures.length} failure(s), ${notes.length} note(s), ${calls?.length ?? 0} CLI call(s) logged`]
  for (const f of failures) out.push(`  FAIL ${f.kind}: ${f.message}`)
  for (const n of notes) out.push(`  note ${n.kind}: ${n.message}`)
  return out.join('\n')
}

// CLI entry.
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2)
  const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined }
  const positional = args.filter((a, i) => !a.startsWith('--') && !['--save', '--diff'].includes(args[i - 1]))
  const devDir = positional[0] ?? process.env.DSH_LAYERFS_DEV_DIR ?? fileURLToPath(new URL('../.dev', import.meta.url))
  const snap = await snapshot(devDir)
  if (opt('--save')) writeFileSync(opt('--save'), JSON.stringify(snap, null, 2))
  if (opt('--diff')) {
    const result = diff(JSON.parse(readFileSync(opt('--diff'), 'utf8')), snap)
    console.log(args.includes('--json') ? JSON.stringify(result, null, 2) : formatDiff(result))
    process.exit(result.failures.length ? 1 : 0)
  }
  if (args.includes('--json') || !opt('--save')) {
    if (args.includes('--json')) console.log(JSON.stringify(snap, null, 2))
    else {
      console.log(`home ${snap.home}`)
      console.log(`stores ${Object.keys(snap.stores).length} · projects ${Object.keys(snap.projects).length} · sandboxes ${Object.keys(snap.sandboxes).length} · workspaces ${Object.keys(snap.workspaces).length} · branches ${Object.values(snap.branches).reduce((n, b) => n + b.length, 0)} · mounts ${snap.mounts.length}`)
      console.log(`doctor ${snap.doctor.length} finding(s): ${snap.doctor.map((f) => f.severity).join(', ') || 'none'}`)
      console.log(`daemon logs ${Object.keys(snap.daemonLogs).length}: ${Object.values(snap.daemonLogs).reduce((n, l) => n + Object.values(l.errors).reduce((a, b) => a + b, 0), 0)} error line(s)`)
      console.log(`call log read at ${new Date(snap.calls.at).toISOString()}`)
      if (snap.errors.length) console.log(`CLI errors:\n${snap.errors.map((e) => `  ${e.argv}: ${e.code ?? e.status} ${e.message}`).join('\n')}`)
    }
  }
}
