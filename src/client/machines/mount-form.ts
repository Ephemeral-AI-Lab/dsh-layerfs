/**
 * The Mount a Workspace card's choices (docs/specs/sandbox-terminals.md
 * "Mount a Workspace"): the projects of the Stores on the Sandbox's machine,
 * grouped by Store; the chosen project's Branches (main, the user's own, the
 * session tail folded); a new Branch's suggested name; and the last picks,
 * remembered per machine in this browser.
 */
import type { Creation, MachineSandbox, ProjectSummary } from './model.ts'

/** A Store on the machine and its projects, in name order. */
export interface StoreGroup { store: string, kind: string | null, projects: ProjectSummary[] }

/** A PostgreSQL Store and the machines attached to it (`GET /api/machines` `postgresql`). */
export interface PgAttachment { name: string, attached?: readonly { machine: string }[] | null }

/** The machines a PostgreSQL Store `store` is attached to, in LayerFS's order (none when it is not listed). */
export function attachedTo(pg: readonly PgAttachment[], store: string): string[] {
  return (pg.find((s) => s.name === store)?.attached ?? []).map((a) => a.machine)
}

/**
 * The projects a Workspace on `machine` can come from: a SQLite project whose
 * Store is on that machine (`ProjectSummary.machine`), and a PostgreSQL
 * project whose Store is attached to it (`pg`: a PostgreSQL Store is on no
 * machine; every attached machine mounts it). The rest is counted in
 * `elsewhere`, by Store. No machine: none.
 */
export function mountableProjects(list: readonly ProjectSummary[], machine: string | null | undefined, pg: readonly PgAttachment[] = []): { groups: StoreGroup[], elsewhere: number } {
  const groups = new Map<string, StoreGroup>()
  const away = new Set<string>()
  for (const p of list) {
    const store = storeOf(p.key)
    const here = !!machine && (p.kind === 'postgresql' ? attachedTo(pg, store).includes(machine) : p.machine === machine)
    if (!here) { away.add(store); continue }
    const g = groups.get(store) ?? { store, kind: p.kind, projects: [] }
    g.projects.push(p)
    groups.set(store, g)
  }
  for (const g of groups.values()) { away.delete(g.store); g.projects.sort((a, b) => a.key.localeCompare(b.key)) }
  return { groups: [...groups.values()].sort((a, b) => a.store.localeCompare(b.store)), elsewhere: away.size }
}

/**
 * The machines a project's Workspaces can run on: a SQLite project's Store
 * machine, a PostgreSQL project's attached machines; null when not known (any
 * machine is offered and LayerFS refuses what it cannot mount).
 */
export function projectMachines(project: Pick<ProjectSummary, 'key' | 'kind' | 'machine'> | null | undefined, pg: readonly PgAttachment[] | null): string[] | null {
  if (!project) return null
  if (project.kind === 'postgresql') return pg ? attachedTo(pg, storeOf(project.key)) : null
  return project.machine ? [project.machine] : null
}

const storeOf = (key: string): string => key.slice(0, Math.max(0, key.indexOf('/'))) || key

/** Branches the plugin keeps for itself (files/api.ts isInternalBranch): never offered. */
const internal = (name: string): boolean => name.startsWith('dsh.project.') || name.startsWith('dsh.session.')
/** A project session's own code Branch (`dsh.<id>`): offered, folded behind one row. */
export const isSessionBranch = (name: string): boolean => name.startsWith('dsh.') && !internal(name)

/** A project's Branches as the card offers them: main (fork only), the user's own, the session tail. */
export function branchGroups(names: readonly string[]): { main: boolean, own: string[], session: string[] } {
  const shown = names.filter((n) => !internal(n))
  return {
    main: shown.includes('main'),
    own: shown.filter((n) => n !== 'main' && !isSessionBranch(n)).sort((a, b) => a.localeCompare(b)),
    session: shown.filter(isSessionBranch).sort((a, b) => a.localeCompare(b)),
  }
}

const NAME = /^[a-z0-9][a-z0-9._-]{0,62}$/

/**
 * A free name for a Branch forked from `from`: `<from>-fork` (`work` for main;
 * a session Branch's long id is cut), then `-2`, `-3`… past the names taken,
 * always a valid Branch name of at most 63 characters.
 */
export function forkName(from: string, taken: readonly string[]): string {
  const stem = (from === 'main' ? 'work' : isSessionBranch(from) ? 'session' : from).toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^[^a-z0-9]+/, '') || 'work'
  const used = new Set(taken)
  for (let n = 1; ; n++) {
    const tail = n === 1 ? '-fork' : `-fork-${n}`
    const name = `${stem.slice(0, 63 - tail.length).replace(/[^a-z0-9]+$/, '')}${tail}`
    if (NAME.test(name) && !used.has(name)) return name
  }
}

/** One remembered mount: the project, the Branch picked, and whether a new Branch was forked from it (at a Commit). */
export interface MountRecent { project: string, branch: string, fork: boolean, at?: string | null }

const RECENT_KEY = 'dsh-layerfs:mount-recent:'
const RECENT_MAX = 3

/** The last mounts on `machine`, newest first; none when storage is blocked or holds something else. */
export function readRecents(machine: string | null | undefined, store: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): MountRecent[] {
  if (!machine || !store) return []
  try {
    const parsed: unknown = JSON.parse(store.getItem(RECENT_KEY + machine) ?? '[]')
    if (!Array.isArray(parsed)) return []
    return parsed.filter((r): r is MountRecent => !!r && typeof r.project === 'string' && typeof r.branch === 'string' && typeof r.fork === 'boolean').slice(0, RECENT_MAX)
  } catch { return [] }
}

/** Remembers `pick` as the newest on `machine` (the same pick once), keeping three. */
export function saveRecent(machine: string | null | undefined, pick: MountRecent, store: Pick<Storage, 'getItem' | 'setItem'> | undefined = globalThis.localStorage): MountRecent[] {
  if (!machine || !store) return []
  const same = (r: MountRecent) => r.project === pick.project && r.branch === pick.branch && r.fork === pick.fork && (r.at ?? null) === (pick.at ?? null)
  const next = [{ ...pick, at: pick.at ?? null }, ...readRecents(machine, store).filter((r) => !same(r))].slice(0, RECENT_MAX)
  try { store.setItem(RECENT_KEY + machine, JSON.stringify(next)) } catch { /* a blocked store remembers nothing */ }
  return next
}

/** A Commit id as the card shows it. */
export const shortCommit = (id: string): string => id.slice(0, 7)
/** What `at` accepts: a Commit id (or its prefix), 4 to 128 hex characters (LayerFS ids are 66). */
export const COMMIT_ID = /^[0-9a-f]{4,128}$/i

/** A Recent chip: one of this browser's own remembered picks. */
export type RecentPick = MountRecent

/**
 * The Recent chips: this browser's own last mounts on the machine (newest
 * first), each once, only projects the card offers (`keys`), at most `max`.
 * What others mounted on the machine (another agent's Workspace) is never a
 * Recent: it preselected someone else's Branch (2026-12-11).
 */
export function recentPicks(remembered: readonly MountRecent[], keys: ReadonlySet<string>, max = 4): RecentPick[] {
  const out: RecentPick[] = []
  const seen = new Set<string>()
  for (const r of remembered) {
    const key = `${r.project}\u0000${r.branch}\u0000${r.fork}\u0000${r.at ?? ''}`
    if (out.length < max && keys.has(r.project) && !seen.has(key)) { seen.add(key); out.push(r) }
  }
  return out
}

/**
 * A project session's own Sandbox: `dsh-` names are reserved for them (layerfs/broker.ts), as the host's
 * session sweep reads them. It closes with its conversation, so nothing else is mounted in it.
 */
export const isSessionSandbox = (name: string): boolean => name.startsWith('dsh-')

/**
 * Where Mount a Workspace can put a Workspace: the Sandboxes on `machines`
 * (a SQLite project's Store machine, a PostgreSQL project's attached machines,
 * the machine page's own; null: any machine), never a session's own Sandbox
 * nor an earlier build's, in name order.
 */
export function mountTargets(sandboxes: readonly MachineSandbox[], machines: readonly string[] | null | undefined): MachineSandbox[] {
  return sandboxes.filter((b) => !isSessionSandbox(b.name) && !b.legacy && (!machines || (!!b.machine && machines.includes(b.machine))))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/**
 * The target chosen at first: the one chosen last for the project while it is offered, else this
 * computer's own (`host`) when it is the only one, else none. A lone Sandbox someone else made is
 * never chosen for the person: "Fork and mount" was one click from mounting into it (2026-12-11).
 */
export function firstTarget(targets: readonly MachineSandbox[], last: string | null | undefined): string | null {
  return (targets.find((b) => b.name === last) ?? (targets.length === 1 && targets[0]!.name === 'host' ? targets[0] : undefined))?.name ?? null
}

/**
 * The failed create of Sandbox `name` (the newest), if its create failed: Mount a Workspace says why it did
 * not start rather than "<name> is gone" (its read answers NotFound, as the Sandbox never existed).
 */
export function failedCreate(creations: Readonly<Record<string, Pick<Creation, 'id' | 'phase' | 'input' | 'startedAt' | 'error'>>>, name: string): Pick<Creation, 'id' | 'phase' | 'input' | 'startedAt' | 'error'> | null {
  return Object.values(creations).filter((c) => c.input.name === name && c.phase === 'failed').sort((a, b) => b.startedAt - a.startedAt)[0] ?? null
}
