/**
 * The host broker: the few LayerFS calls an agent's shell cannot make itself.
 * `sandbox create`, `sandbox remove` and `workspace mount` write the LayerFS
 * home lock (`<home>/layerfs.lock`), and DSH's command sandbox grants
 * directories only, while the lock sits beside `secret/` and every Store, so
 * no grant can cover it alone (FIX-LOG F10). The managed CLI (tracing.ts
 * `nativeWrapper`) hands exactly these calls to the host instead: it writes
 * `<dir>/<tag>.args` (NUL-separated words), `.tag`, `.caller` and then
 * `.ready`; the host claims it (`.taken`), checks it against the session its
 * caller names, runs the pinned CLI with the same tag and caller outside the
 * command sandbox, and answers `.out`, `.err` and `.code`, which the wrapper
 * prints as its own. A request never runs twice.
 *
 * What a session may ask (`brokerCheck`): a Sandbox it names itself (never
 * `dsh-…`, `native`, `docker` or `host`), removing only a Sandbox it created
 * here, and mounts of a project it names (any project: a session binds the
 * projects it uses; a `project` set on the session limits it to that one) on
 * `--host` or in a Sandbox it created,
 * without `--force` (which ends other Workspaces) or `--path` (a host folder
 * outside its sandbox). Created Sandboxes are kept in `<dir>/owned.json` by
 * owner session.
 */
import { spawn } from 'node:child_process'
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, watch, writeFileSync, type FSWatcher } from 'node:fs'
import { join } from 'node:path'
import { parseDshCaller } from '../../shared/logs.ts'
import { rootOf } from '../folder.ts'

/** Calls the managed CLI hands to the host. */
export const BROKERED = new Set(['sandbox create', 'sandbox remove', 'workspace mount'])
const RESERVED = new Set(['native', 'docker', 'host'])

export interface BrokerSession {
  /** The session that owns what its tree creates (a subagent's root). */
  owner: string
  /** The one project its mounts may name; unset, any project (sessions bind by use). */
  project?: string
}

const option = (args: readonly string[], name: string): string | undefined => {
  const at = args.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`))
  if (at < 0) return undefined
  const word = args[at]!
  return word.includes('=') ? word.slice(word.indexOf('=') + 1) : args[at + 1]
}
const has = (args: readonly string[], name: string) => args.some((a) => a === `--${name}` || a.startsWith(`--${name}=`))

/** Why a session may not make this call through the host, or null when it may. */
export function brokerCheck(args: readonly string[], session: BrokerSession, owned: readonly string[]): string | null {
  const call = `${args[0]} ${args[1]}`
  if (!BROKERED.has(call)) return `${call} is not one of the calls dsh makes for agents`
  if (call === 'sandbox create') {
    const name = args[2]
    if (!name || name.startsWith('-')) return 'name the Sandbox to create'
    if (name.startsWith('dsh-') || RESERVED.has(name)) return `the Sandbox name ${name} is reserved`
    return null
  }
  if (call === 'sandbox remove') {
    const name = args[2]
    if (!name || name.startsWith('-')) return 'name the Sandbox to remove'
    return owned.includes(name) ? null : `Sandbox ${name} was not created by this conversation: only Sandboxes it created can be removed`
  }
  // workspace mount <project> <branch> --sandbox S | --host
  if (!args[2] || args[2].startsWith('-')) return 'name the project to mount'
  if (session.project && args[2] !== session.project) return `mount only this conversation's project, ${session.project}`
  if (has(args, 'force')) return 'mount without --force: it ends other Workspaces'
  if (has(args, 'path')) return 'mount without --path: the Workspace goes in its default folder'
  const sandbox = option(args, 'sandbox')
  if (sandbox !== undefined) return owned.includes(sandbox) ? null : `mount in a Sandbox this conversation created (or --host), not ${sandbox}`
  return has(args, 'host') ? null : 'mount with --sandbox <a Sandbox you created> or --host'
}

export interface BrokerHost {
  /** `<state>/trace/broker`, writable from the agents' command sandbox. */
  dir: string
  /** The pinned CLI, its home and image cache, or null while nothing is pinned. */
  target: () => { cli: string, home: string, cacheHome: string | null } | null
  /** The session a call's caller names (its root owns what it creates), or null. */
  session: (sessionId: string) => BrokerSession | null
  warn: (message: string) => void
}

const atomic = (path: string, text: string) => { writeFileSync(`${path}.tmp`, text, { mode: 0o600 }); renameSync(`${path}.tmp`, path) }

export class Broker {
  private watcher?: FSWatcher
  private readonly running = new Set<string>()
  constructor(private readonly host: BrokerHost) {}

  start(): void {
    mkdirSync(this.host.dir, { recursive: true, mode: 0o700 })
    // what waited while the host was down: an old request is answered once, never run (its shell gave up)
    for (const name of readdirSync(this.host.dir)) if (name.endsWith('.ready')) this.refuseStale(name.slice(0, -'.ready'.length))
    this.watcher = watch(this.host.dir, (_event, file) => {
      const name = String(file ?? '')
      if (name.endsWith('.ready')) void this.handle(name.slice(0, -'.ready'.length))
    })
    this.watcher.on('error', (error) => this.host.warn(`broker watch: ${String(error)}`))
    this.watcher.unref?.()
  }

  stop(): void { this.watcher?.close(); this.watcher = undefined }

  private path(base: string, ext: string): string { return join(this.host.dir, `${base}.${ext}`) }

  private owned(): Record<string, string[]> {
    try { return JSON.parse(readFileSync(join(this.host.dir, 'owned.json'), 'utf8')) } catch { return {} }
  }

  private own(owner: string, name: string, add: boolean): void {
    const all = this.owned()
    const list = new Set(all[owner] ?? [])
    if (add) list.add(name); else list.delete(name)
    all[owner] = [...list]
    if (!all[owner]!.length) delete all[owner]
    atomic(join(this.host.dir, 'owned.json'), JSON.stringify(all, null, 2))
  }

  private answer(base: string, code: number, err: string): void {
    try {
      writeFileSync(this.path(base, 'out'), '')
      writeFileSync(this.path(base, 'err'), err)
      atomic(this.path(base, 'code'), String(code))
    } catch (error) { this.host.warn(`broker answer ${base}: ${String(error)}`) }
  }

  private refuseStale(base: string): void {
    try { writeFileSync(this.path(base, 'taken'), '', { flag: 'wx' }) } catch { return }
    this.answer(base, 125, 'error: dsh restarted before it ran this call; run it again  (Unavailable)\n')
  }

  private async handle(base: string): Promise<void> {
    // a watch event also fires when the shell removes the files it was answered with: only a request still ready counts
    if (this.running.has(base) || !existsSync(this.path(base, 'ready'))) return
    try { writeFileSync(this.path(base, 'taken'), '', { flag: 'wx' }) } catch { return }
    this.running.add(base)
    try {
      const args = readFileSync(this.path(base, 'args'), 'utf8').split('\0')
      if (args.at(-1) === '') args.pop()
      const tag = readFileSync(this.path(base, 'tag'), 'utf8').trim()
      const caller = readFileSync(this.path(base, 'caller'), 'utf8').trim()
      // the session is the caller's (`dsh_<root>[_agent_<sub>]`, set by the agent's shell)
      const id = parseDshCaller(caller)?.sessionId
      const session = id ? this.host.session(id) : null
      const target = this.host.target()
      if (!session || !target) return this.answer(base, 125, `error: ${!target ? 'no LayerFS CLI is pinned' : 'this call names no conversation'}  (Unavailable)\n`)
      const why = brokerCheck(args, session, this.owned()[session.owner] ?? [])
      if (why) return this.answer(base, 125, `error: ${why}  (InvalidInput)\n`)
      const env: NodeJS.ProcessEnv = { ...process.env, LAYERFS_ROOT: rootOf(target.home), LAYERFS_LOGS_TAG: tag, LAYERFS_CALLER: caller || 'dsh-admin' }
      for (const k of ['LAYERFS_BUNDLE', 'LAYERFS_BUILD', 'LAYERFS_DAEMON']) delete env[k]
      // the same name under the variable a LayerFS from before the caller rename reads
      env.LAYERFS_AUTHOR = env.LAYERFS_CALLER
      if (target.cacheHome) env.XDG_CACHE_HOME = target.cacheHome
      const out = createWriteStream(this.path(base, 'out')), err = createWriteStream(this.path(base, 'err'))
      const code = await new Promise<number>((resolve) => {
        const child = spawn(target.cli, args, { env, stdio: ['ignore', 'pipe', 'pipe'] })
        child.stdout.pipe(out); child.stderr.pipe(err)
        child.on('error', (error) => { err.write(`error: ${error.message}  (Failed)\n`); resolve(125) })
        child.on('close', (c, signal) => resolve(c ?? (signal ? 128 + 15 : 125)))
      })
      await Promise.all([new Promise((r) => out.end(r)), new Promise((r) => err.end(r))])
      if (code === 0 && args[0] === 'sandbox') this.own(session.owner, args[2]!, args[1] === 'create')
      atomic(this.path(base, 'code'), String(code))
    } catch (error) {
      this.answer(base, 125, `error: ${String((error as Error)?.message ?? error)}  (Failed)\n`)
    } finally {
      this.running.delete(base)
    }
  }
}

/** Remove a request's files (the wrapper does once it has printed the answer; tests and cleanup too). */
export function clearRequest(dir: string, base: string): void {
  for (const ext of ['args', 'tag', 'caller', 'ready', 'taken', 'out', 'err', 'code']) rmSync(join(dir, `${base}.${ext}`), { force: true })
}
