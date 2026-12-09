/**
 * Legacy runtime folders in the LayerFS home, which older dsh-layerfs versions
 * filled (docs/specs/homes.md §3):
 *
 *   <home>/runtime/<version>-<cli sha256, 12>/
 *     bin/layerfs            the CLI
 *     bin/layerfs-daemon     the host machine's daemon (macOS)
 *     bundle/<platform>/     the Linux bundle (bundle.json)
 *
 * dsh no longer installs into or cleans this folder: a build is a folder the
 * user keeps anywhere, and LayerFS runs the daemon and bundle beside its CLI
 * (layerfs/build.ts). Each legacy folder has that layout, so it is still a
 * build folder: a saved pin naming one keeps working, the runtime picker lists
 * them, and nothing here writes. The lab removes them once nothing runs from them.
 *
 * Also: build identity stamps of daemons and bundles (read from files).
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { isAbsolute, join, relative } from 'node:path'

export interface InstalledRuntime {
  readonly id: string
  readonly dir: string
  readonly cli: string
  readonly daemon: string | null
  readonly bundle: string | null
  /** Its CLI file's modification time (ms): the build's own time, which an install keeps. Newest first by it. */
  readonly at: number
}

/** `<home>/runtime`. */
export const runtimeRoot = (home: string): string => join(home, 'runtime')

/** Whether `path` lies inside `dir`. */
export function inside(dir: string, path: string): boolean {
  const r = relative(dir, path)
  return r !== '' && !r.startsWith('..') && !isAbsolute(r)
}

/** The installed runtimes, newest first. */
export function installedRuntimes(home: string): InstalledRuntime[] {
  const root = runtimeRoot(home)
  let names: string[]
  try { names = readdirSync(root) } catch { return [] }
  const found: InstalledRuntime[] = []
  for (const id of names) {
    const dir = join(root, id)
    const cli = join(dir, 'bin', 'layerfs')
    if (id.includes('.tmp-') || !existsSync(cli)) continue
    const daemon = join(dir, 'bin', 'layerfs-daemon')
    let bundle: string | null = null
    try { bundle = readdirSync(join(dir, 'bundle')).map((p) => join(dir, 'bundle', p)).find((p) => existsSync(join(p, 'bundle.json'))) ?? null } catch {}
    found.push({ id, dir, cli, daemon: existsSync(daemon) ? daemon : null, bundle, at: statSync(cli).mtimeMs })
  }
  return found.sort((a, b) => b.at - a.at || b.id.localeCompare(a.id))
}

/**
 * An installed runtime's pieces by id (`<home>/runtime/<id>`): its CLI, and the
 * daemon and bundle it holds. The CLI path is answered even when it is missing,
 * so a pin naming a removed runtime reports that file rather than another pin.
 */
export function runtimePieces(home: string, id: string): { cli: string, daemon: string | null, bundle: string | null } {
  const found = installedRuntimes(home).find((r) => r.id === id)
  return found ?? { cli: join(runtimeRoot(home), id, 'bin', 'layerfs'), daemon: null, bundle: null }
}

// ---------------------------------------------------------------- build identity

/** A piece's build: its commit (40 hex) and whether its tree was dirty; null where it says nothing. */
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
