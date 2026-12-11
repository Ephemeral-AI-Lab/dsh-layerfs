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
 * The failed create of Sandbox `name` (the newest), if its create failed: Mount a Workspace says why it did
 * not start rather than "<name> is gone" (its read answers NotFound, as the Sandbox never existed).
 */
export function failedCreate(creations: Readonly<Record<string, Pick<Creation, 'id' | 'phase' | 'input' | 'startedAt' | 'error'>>>, name: string): Pick<Creation, 'id' | 'phase' | 'input' | 'startedAt' | 'error'> | null {
  return Object.values(creations).filter((c) => c.input.name === name && c.phase === 'failed').sort((a, b) => b.startedAt - a.startedAt)[0] ?? null
}

// ---------- Mount a Workspace for a project: machine first ----------

/** The host's built-in environment (host mode): `workspace mount … --host`, handles `host:<name>`. */
export const HOST_TARGET = 'host'

/**
 * Why a machine can or cannot take the project (Mount a Workspace, machine first):
 *
 *   ready        it can: a SQLite project's Store is on it, a PostgreSQL Store is attached to it, or no project is fixed
 *   busy         it is starting (or stopping): wait for it
 *   stopped      Start makes it ready
 *   attach       a PostgreSQL Store not attached to it: Attach (which starts it first when it is stopped)
 *   elsewhere    a SQLite Store on another machine: nothing to do here (a Store moves on its own page)
 *   unsupported  its platform cannot run this Store's Sandboxes
 *   blocked      its platform is not ready on this computer (Start launches the Docker Engine when that is all)
 *   broken       LayerFS cannot use it now (unreachable, not answering…): its reason, no action here
 *
 * LayerFS checks the same on every mount, host mode too (`store_allowed` with the host machine): a
 * PostgreSQL Store mounts in host mode only when the host machine is attached to it.
 */
export type FitKind = 'ready' | 'busy' | 'stopped' | 'attach' | 'elsewhere' | 'unsupported' | 'blocked' | 'broken'

/** A machine's fit for the project, and the one action that fixes it. */
export interface MachineFit {
  machine: string
  kind: FitKind
  /** A Workspace can go there now. */
  usable: boolean
  /** The one fix on its row: Start, Attach, or none. */
  action: 'start' | 'attach' | null
  /** The SQLite Store's machine (`elsewhere`). */
  storeMachine?: string | null
}

/** A machine as Mount a Workspace reads it (`MachineInfo`'s part). */
export interface FitMachine { name: string, platform: string, state: string, supports?: readonly string[] | null }

/** The project as Mount a Workspace reads it; null: no project fixed (a machine page's Mount a Workspace). */
export type FitProject = Pick<ProjectSummary, 'key' | 'kind' | 'machine'> | null

/**
 * The fit of machine `m` for `project`. `block`: its platform is not ready here
 * (needs.ts machineBlock), `'engine'` when Start clears it; `starting`: a start
 * of it runs now (this page's or one LayerFS reports).
 */
export function machineFit(m: FitMachine, project: FitProject, pg: readonly PgAttachment[] | null, opts: { block?: boolean | 'engine', starting?: boolean } = {}): MachineFit {
  const fit = (kind: FitKind, action: MachineFit['action'] = null, extra: Partial<MachineFit> = {}): MachineFit => ({ machine: m.name, kind, usable: kind === 'ready', action, ...extra })
  if (project?.kind === 'sqlite' && project.machine && project.machine !== m.name) return fit('elsewhere', null, { storeMachine: project.machine })
  if (project?.kind === 'postgresql' && m.supports && !m.supports.includes('postgresql_sandbox')) return fit('unsupported')
  if (project?.kind === 'sqlite' && m.supports && !m.supports.includes('sqlite')) return fit('unsupported')
  if (opts.starting || m.state === 'busy') return fit('busy')
  if (opts.block === 'engine') return fit('blocked', 'start')
  if (opts.block) return fit('blocked')
  if (m.state === 'broken') return fit('broken')
  const attached = project?.kind === 'postgresql' && pg ? attachedTo(pg, storeOf(project.key)).includes(m.name) : true
  // never Start here: a start alone does not make it usable; its Attach starts it first (owner, 2026-12-11)
  if (!attached) return fit('attach', 'attach')
  if (m.state === 'stopped') return fit('stopped', 'start')
  return fit('ready')
}

/** How the rows rank: usable first, then the ones one action fixes, then a wait, then the rest. */
const FIT_RANK: Record<FitKind, number> = { ready: 0, stopped: 1, attach: 2, busy: 3, blocked: 4, broken: 5, unsupported: 6, elsewhere: 7 }

/**
 * The machine rows in order: the usable ones first, then those Start or Attach
 * fixes, the rest last; within a rank the host machine, then Docker, then by name.
 */
export function machineRows<M extends FitMachine>(fits: readonly { m: M, fit: MachineFit }[]): { m: M, fit: MachineFit }[] {
  const place = (m: FitMachine) => (m.platform === 'host' ? 0 : m.platform === 'docker' ? 1 : 2)
  return [...fits].sort((a, b) => FIT_RANK[a.fit.kind] - FIT_RANK[b.fit.kind] || place(a.m) - place(b.m) || a.m.name.localeCompare(b.m.name))
}

/**
 * The rows shown and the long tail folded behind one "Show N more machines"
 * row: the stopped machines a Store is not attached to (two actions from
 * usable), and the machines that can never take the project (another
 * machine's SQLite Store, a platform that cannot run it) when there are more
 * than two of them. A tail of one is shown (its fold row would take the same room).
 */
export function foldRows<R extends { m: FitMachine, fit: MachineFit }>(rows: readonly R[]): { shown: R[], folded: R[] } {
  const never = rows.filter((r) => r.fit.kind === 'elsewhere' || r.fit.kind === 'unsupported')
  const tail = (r: R) => (r.fit.kind === 'attach' && r.m.state === 'stopped') || (never.length > 2 && never.includes(r))
  const folded = rows.filter(tail)
  if (folded.length < 2) return { shown: [...rows], folded: [] }
  return { shown: rows.filter((r) => !tail(r)), folded }
}

/** A PostgreSQL project whose Store no machine is attached to: it mounts nowhere until one is. */
export function attachedNowhere(project: FitProject, pg: readonly PgAttachment[] | null): boolean {
  return project?.kind === 'postgresql' && !!pg && attachedTo(pg, storeOf(project.key)).length === 0
}

/**
 * The machine and target chosen at first: the Sandbox chosen last for the
 * project (or the one the dialog was opened on) while its machine is usable,
 * else the one usable machine. A target is chosen for the person only when it
 * is theirs: the remembered one, or host mode on the host machine (a lone
 * Sandbox someone else made never is: "Fork and mount" was one click from
 * mounting into it, 2026-12-11).
 */
export function firstPick(fits: readonly MachineFit[], targets: readonly MachineSandbox[], last: string | null | undefined, hostMachine: string | null): { machine: string | null, target: string | null } {
  const usable = fits.filter((f) => f.usable).map((f) => f.machine)
  const machineOf = (name: string) => (name === HOST_TARGET ? hostMachine : targets.find((b) => b.name === name)?.machine ?? null)
  const lastMachine = last ? machineOf(last) : null
  if (last && lastMachine && usable.includes(lastMachine)) return { machine: lastMachine, target: last }
  if (usable.length !== 1) return { machine: null, target: null }
  const only = usable[0]!
  return { machine: only, target: only === hostMachine ? HOST_TARGET : null }
}

/** The Mount button's words for the chosen target: "Mount in journal-a", "Fork and mount on This Mac". */
export function mountLabel(target: string, forking: boolean, hostName: string): { key: 'mountInTarget' | 'mountForkInTarget' | 'mountOnHost' | 'mountForkOnHost', values: { name: string } } {
  if (target === HOST_TARGET) return { key: forking ? 'mountForkOnHost' : 'mountOnHost', values: { name: hostName } }
  return { key: forking ? 'mountForkInTarget' : 'mountInTarget', values: { name: target } }
}

/**
 * Why Mount waits (no target chosen yet), as words: choose a Sandbox on the
 * chosen machine (or make one), choose a machine, attach or start one first,
 * or no machine here can run the project.
 */
export function mountBlocker(fits: readonly MachineFit[], picked: string | null, sandboxesOnPicked: number): { key: 'mountWhyChip' | 'mountWhyNewSandbox' | 'mountWhyMachine' | 'mountWhyAttach' | 'mountWhyStart' | 'mountWhyNone', values?: { machine: string } } {
  const chosen = picked ? fits.find((f) => f.machine === picked && f.usable) : undefined
  if (chosen) return { key: sandboxesOnPicked ? 'mountWhyChip' : 'mountWhyNewSandbox', values: { machine: chosen.machine } }
  if (fits.some((f) => f.usable)) return { key: 'mountWhyMachine' }
  if (fits.some((f) => f.kind === 'attach')) return { key: 'mountWhyAttach' }
  if (fits.some((f) => f.action === 'start')) return { key: 'mountWhyStart' }
  return { key: 'mountWhyNone' }
}
