// The LayerFS CLI dev servers and live tests use: DSH_LAYERFS_CLI (the bin/layerfs of a
// build folder: bin/layerfs, bin/layerfs-daemon, bundle/linux-<arch>/; the CLI runs the
// daemon and bundle beside it). Nothing else is looked for: no legacy runtime folder in
// the LayerFS home and no PATH. Dev servers and tests still run on a private LayerFS home.

/** `{ cli }` from DSH_LAYERFS_CLI, else null. */
export function runtimePin(env = process.env) {
  return env.DSH_LAYERFS_CLI ? { cli: env.DSH_LAYERFS_CLI } : null
}
