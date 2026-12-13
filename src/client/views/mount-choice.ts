/**
 * Which Workspace a Workspaces list shows, without React (views/SandboxView.tsx `MountsView`,
 * storage/MachineWorkspaces.tsx): after an unmount, the person's own nearest Workspace or none,
 * never one another caller mounted (2026-12-11: the × chose another agent's); and the Sandboxes
 * being made, shown at once as Starting… places.
 */
import { parseDshCaller } from '../../shared/logs.ts'
import type { MountedWorkspace, MountPlace } from './model.ts'
import { HOST_AGENT, OTHER_AGENT } from './command-items.ts'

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
 * (2026-12-11), so its heading shows at once, Starting…. A create that failed (`state` broken) keeps its
 * place the same way, with why and Retry (it vanished from the machine page, review 2026-12-11).
 */
export function withCreating(places: readonly MountPlace[], creating: readonly string[], machine: string, state: 'busy' | 'broken' = 'busy'): MountPlace[] {
  const here = new Set(places.map((p) => p.sandbox))
  return [...creating.filter((name) => !here.has(name)).map((name): MountPlace => ({ sandbox: name, machine, host: false, state, workspaces: [] })), ...places]
}

/**
 * What an empty pane says: `none` (nothing mounted: the list's own empty words) or `pick` (Workspaces listed, none
 * chosen, as after unmounting the person's last own one; it said "No Workspaces mounted yet" beside another's, 2026-12-11).
 */
export function emptyPaneKind(listed: number): 'none' | 'pick' {
  return listed > 0 ? 'pick' : 'none'
}

/**
 * What a split shows after Workspace `gone` was unmounted: its pane goes, every other pane stays (the split
 * showed "Choose a Workspace" with two panes still open when no own Workspace was left, 2026-12-11).
 */
export function splitAfterUnmount(panes: readonly string[], gone: string): string[] {
  return panes.filter((id) => id !== gone)
}

/**
 * The panes a split draws: its panes still listed, and the chosen one (`current`) added last, at most `max`.
 * Without a chosen one (after unmounting the person's last own Workspace) the remaining panes still show.
 */
export function splitPanes(panes: readonly string[], listed: ReadonlySet<string>, current: string | null | undefined, max: number): string[] {
  const ids = panes.filter((id) => listed.has(id))
  if (current && !ids.includes(current)) ids.push(current)
  return ids.slice(-max)
}

/** Whether a split draws its panes: two or more, or any while none is chosen (they stay on screen). */
export function drawSplit(shown: number, chosen: boolean): boolean {
  return shown > 1 || (!chosen && shown > 0)
}

/** The words for who ran a command (a command block, a running chip) where no conversation names its agents (the machine page). */
export interface AgentWords { host: string, other: string, session: (short: string) => string }

/**
 * An agent of the call log in words: this app's own calls (`#host`) as "You", other clients' (`#other`) as such,
 * a session by its title (`named`), else by its short id; never the raw `#host` / `#other` key or a bare id
 * (the machine page showed "#other" and "fakesess01" over commands, 2026-12-11).
 */
export function agentWords(id: string, named: (id: string) => string | undefined, words: AgentWords): string {
  if (id === HOST_AGENT) return words.host
  if (id === OTHER_AGENT) return words.other
  return named(id) ?? words.session(id.replace(/^session-/, '').slice(0, 8))
}

/**
 * A conversation's Workspaces tab shows the picker's project only (Files, History and Stats show it too): the
 * places with that project's Workspaces, and how many each other project has (its empty state names them).
 * A Workspace whose project is not known stays.
 */
export function inProject(places: readonly MountPlace[], project: string): { places: MountPlace[], others: [string, number][] } {
  const others = new Map<string, number>()
  const kept = places.map((p) => ({
    ...p,
    workspaces: p.workspaces.filter((ws) => {
      if (!ws.project || ws.project === project) return true
      others.set(ws.project, (others.get(ws.project) ?? 0) + 1)
      return false
    }),
  })).filter((p) => p.workspaces.length > 0)
  return { places: kept, others: [...others] }
}

/** Is this Workspace the session's: mounted by one of its callers (its Workspaces tab mounts as the
 *  conversation, so that one too), or used by its agents' calls since its mount. */
export function sessionMounted(ws: MountedWorkspace, mine: ReadonlySet<string>, used: ReadonlySet<string>, bindingWs?: string): boolean {
  if (ws.session) return false
  const by = parseDshCaller(ws.caller)?.sessionId
  return (!!by && mine.has(by)) || used.has(ws.id) || bindingWs === ws.id
}
