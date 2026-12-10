/**
 * A LayerFS build folder (LayerFS "one root, builds beside their CLI"): the
 * CLI runs the host daemon and the Linux bundle that sit beside it.
 *
 *   <build>/bin/layerfs            the CLI
 *   <build>/bin/layerfs-daemon     the host daemon (macOS)
 *   <build>/bundle/linux-<arch>/   worker, Sandbox daemon, helper, image (bundle.json)
 *
 * LayerFS finds them from its CLI's own path (links resolved); a process that
 * is not a LayerFS CLI (the in-Node SDK) names the folder with
 * `LAYERFS_BUILD=<build>`. dsh keeps only the CLI path in its own config and
 * reads the rest from here. Also: build identity stamps of daemons and
 * bundles (read from files) and the verdict of a piece against the CLI.
 */
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { basename, dirname, isAbsolute, join } from 'node:path'

/** The Linux architecture word LayerFS names bundles with (`linux-aarch64`, `linux-x86_64`). */
export function linuxArch(arch: string = process.arch): string {
  return arch === 'arm64' ? 'aarch64' : arch === 'x64' ? 'x86_64' : arch
}

/** What sits beside a CLI: its build folder, the host daemon and the Linux bundle paths (present or not). */
export interface BuildPieces {
  /** `<dir of the CLI, links resolved>/..`. */
  readonly folder: string
  /** `<dir of the CLI>/layerfs-daemon`. */
  readonly daemon: string
  /** `<folder>/bundle/linux-<arch>`. */
  readonly bundle: string
}

const real = (path: string): string => { try { return realpathSync(path) } catch { return path } }

/** The build pieces beside `cli` (links resolved, as LayerFS resolves them). */
export function buildOf(cli: string, arch?: string): BuildPieces {
  const bin = dirname(real(cli))
  const folder = dirname(bin)
  return { folder, daemon: join(bin, 'layerfs-daemon'), bundle: join(folder, 'bundle', `linux-${linuxArch(arch)}`) }
}

const isFile = (p: string): boolean => { try { return statSync(p).isFile() } catch { return false } }
const isDir = (p: string): boolean => { try { return statSync(p).isDirectory() } catch { return false } }

/** Why a Settings → Runtime entry is not a CLI in a build folder. */
export const NOT_A_BUILD = 'Choose a build folder (bin/layerfs, bin/layerfs-daemon, bundle/linux-<arch>/), or its bin/layerfs, as an absolute path'

/**
 * The CLI a Settings → Runtime entry names, links resolved (the real file,
 * so a later relink of a link never leaves dsh on a stale identity): an
 * absolute path to the CLI, its `bin` folder or its build folder. Null unless
 * the CLI is `<build>/bin/layerfs` (its parent folder is `bin`), where
 * LayerFS and `LAYERFS_BUILD` find the daemon and the bundle.
 */
export function cliOfChoice(given: string): string | null {
  if (!isAbsolute(given)) return null
  let cli: string | null = null
  if (isFile(given)) cli = given
  else if (isDir(given)) cli = isFile(join(given, 'bin', 'layerfs')) ? join(given, 'bin', 'layerfs') : isFile(join(given, 'layerfs')) ? join(given, 'layerfs') : null
  if (!cli) return null
  const resolved = real(cli)
  return basename(dirname(resolved)) === 'bin' && isFile(resolved) ? resolved : null
}

/** The pieces of a build that are there: the daemon (macOS only) and the bundle (holds bundle.json). */
export function presentPieces(cli: string, platform: string = process.platform): { daemon: string | null, bundle: string | null } {
  const b = buildOf(cli)
  return {
    daemon: platform === 'darwin' && existsSync(b.daemon) ? b.daemon : null,
    bundle: existsSync(join(b.bundle, 'bundle.json')) ? b.bundle : null,
  }
}

export interface BuildStamp { readonly commit: string | null, readonly dirty: boolean | null }

/** `matches` (same commit, both clean), `other` (different commits), `unknown` (a commit or a clean tree cannot be told), `missing` (no such piece). */
export type Verdict = 'matches' | 'other' | 'unknown' | 'missing'

/** LayerFS's rule (`home get` `matches`): false when the commits differ, true when equal and both clean, else unknown. */
export function verdictOf(cli: BuildStamp | null, piece: BuildStamp | null): Verdict {
  if (!piece) return 'missing'
  if (!cli?.commit || !piece.commit) return 'unknown'
  if (cli.commit !== piece.commit) return 'other'
  return cli.dirty === false && piece.dirty === false ? 'matches' : 'unknown'
}

/** A Linux bundle's build from its bundle.json (`source.head`, `source.dirty`), or null when unreadable. */
export function bundleStamp(dir: string | null | undefined): BuildStamp | null {
  if (!dir) return null
  try {
    const b = JSON.parse(readFileSync(join(dir, 'bundle.json'), 'utf8'))
    const head = typeof b?.source?.head === 'string' && /^[0-9a-f]{40}$/.test(b.source.head) ? b.source.head : null
    return { commit: head, dirty: typeof b?.source?.dirty === 'boolean' ? b.source.dirty : null }
  } catch { return null }
}

const stamps = new Map<string, { key: string, stamp: BuildStamp }>()
const MARK = Buffer.from('layerfs-build-identity:')

/**
 * A `layerfs-daemon`'s build from the identity LayerFS stamps into it
 * (`layerfs-build-identity:<commit>:clean|dirty`), read from the file, never
 * by running it; kept by path, size and modification time. A daemon from
 * before the stamp answers `{ commit: null, dirty: null }`; a missing file null.
 */
export function daemonStamp(path: string | null | undefined): BuildStamp | null {
  if (!path) return null
  let st
  try { st = statSync(path) } catch { return null }
  const key = `${st.size}:${st.mtimeMs}`
  const kept = stamps.get(path)
  if (kept?.key === key) return kept.stamp
  let stamp: BuildStamp = { commit: null, dirty: null }
  try {
    const data = readFileSync(path)
    for (let at = data.indexOf(MARK); at >= 0; at = data.indexOf(MARK, at + 1)) {
      const m = /^([0-9a-f]{40}):(clean|dirty)/.exec(data.subarray(at + MARK.length, at + MARK.length + 48).toString('latin1'))
      if (m) { stamp = { commit: m[1]!, dirty: m[2] === 'dirty' }; break }
    }
  } catch { /* unreadable: unknown */ }
  stamps.set(path, { key, stamp })
  return stamp
}

const hashes = new Map<string, { key: string, hash: string | null }>()

/**
 * The sealed hash a Linux bundle's bundle.json names (`hash`): what LayerFS's
 * worker hello calls the bundle a worker runs from, and what this CLI
 * deploys (the `expected.bundle` of its other-build refusal). Kept by path,
 * size and modification time; null when there is no readable bundle.json.
 */
export function sealedHash(dir: string | null | undefined): string | null {
  if (!dir) return null
  const file = join(dir, 'bundle.json')
  let st
  try { st = statSync(file) } catch { return null }
  const key = `${st.size}:${st.mtimeMs}`
  const kept = hashes.get(file)
  if (kept?.key === key) return kept.hash
  let hash: string | null = null
  try { const b = JSON.parse(readFileSync(file, 'utf8')); hash = typeof b?.hash === 'string' && b.hash ? b.hash : null } catch { /* unreadable: unknown */ }
  hashes.set(file, { key, hash })
  return hash
}
