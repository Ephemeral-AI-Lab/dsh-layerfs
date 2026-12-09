/**
 * `layerfs-changed`: LayerFS changed through any client of the home (an
 * agent's CLI, a session's shell, another tool), as the host read it from
 * LayerFS's call log (src/host/layerfs/changes.ts). At most one event per two
 * seconds, naming the families, calls, projects and Stores written.
 *
 * The host already turns the changes its views show into the events the pages
 * follow (`storage` for Stores, projects, machines and backups;
 * `layerfs-workspaces-changed` for mounts), so most readers need nothing more.
 * A reader of something else follows `layerfs-changed` for its own families
 * only: an agent's run writes files every second, and a page that reread on
 * each of those would read as often as it did on a timer.
 */
import type { HostEvent } from './api.ts'

export const LAYERFS_CHANGED = 'layerfs-changed'

/** Whether a `layerfs-changed` event wrote any of `families` (`machine`, `sandbox`, …); one the host could not read (`unknown`) wrote every family. */
export function changeTouches(event: HostEvent | undefined, families: readonly string[]): boolean {
  const data = event?.data
  if (!data || typeof data !== 'object') return false
  if (data.unknown === true) return true
  return Array.isArray(data.families) && data.families.some((f: unknown) => typeof f === 'string' && families.includes(f))
}
