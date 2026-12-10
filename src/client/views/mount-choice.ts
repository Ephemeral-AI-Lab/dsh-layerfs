/**
 * Which Workspace a Workspaces list shows, without React (views/SandboxView.tsx `MountsView`,
 * storage/MachineWorkspaces.tsx): after an unmount, the person's own nearest Workspace or none,
 * never one another caller mounted (2026-12-11: the × chose another agent's); and the Sandboxes
 * being made, shown at once as Starting… places.
 */
import { parseDshCaller } from '../../shared/logs.ts'
import type { MountedWorkspace, MountPlace } from './model.ts'

/** The plugin's own LayerFS caller (the person, through this app). */
export const ADMIN_CALLER = 'dsh-admin'

/**
 * Whether the person (this app, `dsh-admin`) or one of this conversation's agents (`mine`, session ids) mounted
 * `ws`; a Workspace whose mounting caller LayerFS did not name counts as someone else's.
 */
export function ownMount(ws: Pick<MountedWorkspace, 'caller'>, mine?: ReadonlySet<string>): boolean {
  if (ws.caller === ADMIN_CALLER) return true
  // a subagent counts by its own id or its conversation's (root)
  const by = parseDshCaller(ws.caller)
  return !!by && !!mine && (mine.has(by.sessionId) || mine.has(by.root))
}

/** After `gone` leaves `list` (in list order): the nearest one that `own` accepts, the later first at the same distance; none. */
export function nextOwn<T extends { id: string }>(list: readonly T[], gone: string, own: (item: T) => boolean): string | null {
  const at = list.findIndex((x) => x.id === gone)
  const from = at < 0 ? 0 : at
  for (let d = 1; d < list.length + 1; d++) {
    for (const i of [from + d, from - d]) {
      const x = list[i]
      if (x && x.id !== gone && own(x)) return x.id
    }
  }
  return null
}

/**
 * The Sandboxes being made on the machine (`creating`) that its list does not hold yet, as empty
 * places ahead of the rest: New Sandbox closes on admission and the Sandbox shows a few seconds later
 * (2026-12-11), so its heading shows at once, Starting….
 */
export function withCreating(places: readonly MountPlace[], creating: readonly string[], machine: string): MountPlace[] {
  const here = new Set(places.map((p) => p.sandbox))
  return [...creating.filter((name) => !here.has(name)).map((name): MountPlace => ({ sandbox: name, machine, host: false, state: 'busy', workspaces: [] })), ...places]
}

/**
 * What an empty pane says: `none` (nothing mounted: the list's own empty words) or `pick` (Workspaces listed, none
 * chosen, as after unmounting the person's last own one; it said "No Workspaces mounted yet" beside another's, 2026-12-11).
 */
export function emptyPaneKind(listed: number): 'none' | 'pick' {
  return listed > 0 ? 'pick' : 'none'
}
