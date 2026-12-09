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
 * reads the rest from here. A legacy `<home>/runtime/<id>/` folder has the
 * same layout, so a config naming its `bin/layerfs` keeps working.
 */
import { existsSync, realpathSync, statSync } from 'node:fs'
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

/**
 * The CLI a Settings → Runtime entry names: an absolute path to the CLI file
 * itself, or to a build folder (then its `bin/layerfs`). Null when it names
 * neither.
 */
export function cliOfChoice(given: string): string | null {
  if (!isAbsolute(given)) return null
  if (isFile(given)) return given
  if (isDir(given)) {
    const cli = join(given, 'bin', 'layerfs')
    if (isFile(cli)) return cli
    // the bin folder itself
    if (basename(given) === 'bin' && isFile(join(given, 'layerfs'))) return join(given, 'layerfs')
  }
  return null
}

/** The pieces of a build that are there: the daemon (macOS only) and the bundle (holds bundle.json). */
export function presentPieces(cli: string, platform: string = process.platform): { daemon: string | null, bundle: string | null } {
  const b = buildOf(cli)
  return {
    daemon: platform === 'darwin' && existsSync(b.daemon) ? b.daemon : null,
    bundle: existsSync(join(b.bundle, 'bundle.json')) ? b.bundle : null,
  }
}
