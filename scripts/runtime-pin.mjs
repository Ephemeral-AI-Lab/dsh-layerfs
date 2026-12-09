// The LayerFS CLI dev servers and live tests use when DSH_LAYERFS_CLI is unset:
// the newest legacy runtime folder in the user's LayerFS home (found in `$LAYERFS_ROOT`,
// else ~/.layerfs: the root itself while it holds layerfs.json, else <root>/home).
// Each is a build folder (bin/layerfs, bin/layerfs-daemon, bundle/linux-<arch>/): the
// CLI runs the daemon and bundle beside it. Its binaries are only read; dev servers and
// tests still run on a private LayerFS home.
import { existsSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

/** `{ cli }` from env, else the newest legacy runtime folder's CLI, else null. */
export function runtimePin(env = process.env) {
  if (env.DSH_LAYERFS_CLI) return { cli: env.DSH_LAYERFS_CLI }
  const layerfsRoot = env.LAYERFS_ROOT || join(homedir(), '.layerfs')
  const home = existsSync(join(layerfsRoot, 'layerfs.json')) ? layerfsRoot : join(layerfsRoot, 'home')
  const root = join(home, 'runtime')
  let names = []
  try { names = readdirSync(root) } catch { return null }
  const found = names.filter((id) => !id.includes('.tmp-') && existsSync(join(root, id, 'bin', 'layerfs')))
    .map((id) => ({ cli: join(root, id, 'bin', 'layerfs'), at: statSync(join(root, id, 'bin', 'layerfs')).mtimeMs }))
    .sort((a, b) => b.at - a.at)
  return found[0] ? { cli: found[0].cli } : null
}
