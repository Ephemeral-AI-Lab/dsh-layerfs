/**
 * The projects a session is bound to (docs/specs/sessions-bind-by-use.md §2,
 * §3): one read model for the tab row, the project picker, Files, History,
 * Workspaces and Stats.
 *
 * The host answers `session.projects { sessionId }` for a root session and
 * sends `layerfs-session { sessionId, projects: true }` when the list changes.
 * Its answer shape is the host half's contract; the client keeps its own type
 * here (`src/shared/` belongs to the host half).
 *
 * One store per api reads each root at most once per coalescing window and
 * keeps three answers per id: `ready` (bound projects, possibly none),
 * `loading` (no answer yet) and `unknown` (the last read failed: the last list
 * stays on screen and Retry reads again).
 */
import { useEffect, useSyncExternalStore } from 'react'
import type { LayerfsApi } from '../api.ts'

/** One project of a session, as `session.projects` answers it. */
export interface SessionProject {
  /** `<store>/<project>`; the list is ordered by first use. */
  project: string
  /** Branches the session's callers wrote, newest last (may be empty). */
  branches: string[]
  /** The receipt that bound it (null: only mentioned). */
  first: string | null
  at: string
  /** Named in the conversation (`@` or `<store>/<project>`) but never used by a call. */
  mentioned: boolean
  /** How many of the session's calls on it were writes. */
  writes: number
  /** Why its Store or machine cannot be reached now (LayerFS's reason). */
  unreachable?: string
}

/** `session.projects` answer. */
export interface SessionProjectsAnswer {
  /** The root session. */
  sessionId: string
  projects: SessionProject[]
}

export const SESSION_PROJECTS_OP = 'session.projects'
/** One coalescing window (the UI data-loading rule: at least 500 ms). */
export const SESSION_PROJECTS_COALESCE_MS = 500

const text = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined)

/** One answer row, checked: a row without a project name is dropped, the rest defaulted. */
function projectOf(raw: unknown): SessionProject | null {
  if (!raw || typeof raw !== 'object') return null
  const row = raw as Record<string, unknown>
  const project = text(row.project)
  if (!project) return null
  const unreachable = text(row.unreachable)
  return {
    project,
    branches: Array.isArray(row.branches) ? row.branches.filter((b): b is string => typeof b === 'string' && !!b) : [],
    first: text(row.first) ?? null,
    at: text(row.at) ?? '',
    mentioned: row.mentioned === true,
    writes: typeof row.writes === 'number' && Number.isFinite(row.writes) ? row.writes : 0,
    ...(unreachable ? { unreachable } : {}),
  }
}

/** Typed client wrapper of `session.projects`: the answer, normalized (a repeated project keeps its first row). */
export async function readSessionProjects(api: Pick<LayerfsApi, 'op'>, sessionId: string): Promise<SessionProjectsAnswer> {
  const answer = await api.op<unknown>(SESSION_PROJECTS_OP, { sessionId })
  const body = (answer && typeof answer === 'object' ? answer : {}) as Record<string, unknown>
  const seen = new Set<string>()
  const projects: SessionProject[] = []
  for (const raw of Array.isArray(body.projects) ? body.projects : []) {
    const row = projectOf(raw)
    if (!row || seen.has(row.project)) continue
    seen.add(row.project)
    projects.push(row)
  }
  return { sessionId: text(body.sessionId) ?? sessionId, projects }
}

// ── pure helpers ───────────────────────────────────────────────────────────

/** Projects the session's calls used, in first-use order. */
export const boundProjects = (list: readonly SessionProject[] | undefined): SessionProject[] => (list ?? []).filter((p) => !p.mentioned)
/** Projects only named in the conversation. */
export const mentionedProjects = (list: readonly SessionProject[] | undefined): SessionProject[] => (list ?? []).filter((p) => p.mentioned)
/** At least one project is bound: the project tabs and the LayerFS Trajectory show. */
export const hasBound = (list: readonly SessionProject[] | undefined): boolean => (list ?? []).some((p) => !p.mentioned)
/** The project the picker starts on: the first one bound. */
export const defaultActive = (list: readonly SessionProject[] | undefined): string | null => boundProjects(list)[0]?.project ?? null

/**
 * The project the views show: the person's choice while the session still
 * lists it (bound or mentioned), else the first one bound. It never follows a
 * later call on its own.
 */
export function resolveActive(list: readonly SessionProject[] | undefined, chosen: string | null | undefined): string | null {
  if (chosen && (list ?? []).some((p) => p.project === chosen)) return chosen
  return defaultActive(list)
}

/** The Branch Files opens on: the session's newest written Branch of the project, else `main`. */
export const openingBranch = (project: SessionProject | null | undefined): string => project?.branches.at(-1) ?? 'main'

/** The picker's `1/3`: the active project's place among the bound ones (null with one, or for a mentioned one). */
export function positionOf(list: readonly SessionProject[] | undefined, active: string | null): { at: number, of: number } | null {
  const bound = boundProjects(list)
  const at = bound.findIndex((p) => p.project === active)
  return bound.length > 1 && at >= 0 ? { at: at + 1, of: bound.length } : null
}

/** One of six hues by the project's place in the session's list (first use), so a project keeps its colour in every tab. */
export function projectHue(list: readonly SessionProject[] | undefined, project: string | null | undefined): number | null {
  if (!project) return null
  const at = (list ?? []).findIndex((p) => p.project === project)
  return at < 0 ? null : at % 6
}

/** Stats' first level: this session over every bound project. */
export interface SessionTotals {
  /** Sum of the session's writes. */
  saves: number
  /** Projects with at least one Branch the session wrote. */
  written: number
  rows: { project: string, writes: number, branches: string[], unreachable?: string }[]
}

export function sessionTotals(list: readonly SessionProject[] | undefined): SessionTotals {
  const bound = boundProjects(list)
  return {
    saves: bound.reduce((n, p) => n + p.writes, 0),
    written: bound.filter((p) => p.branches.length > 0).length,
    rows: bound.map((p) => ({ project: p.project, writes: p.writes, branches: [...p.branches], ...(p.unreachable ? { unreachable: p.unreachable } : {}) })),
  }
}

/** The project a LayerFS call names, from its canonical CLI words (family, call, positionals, `--options`). */
export function projectOfArgv(argv: readonly string[] | undefined): string | null {
  if (!argv || argv.length < 2) return null
  const family = String(argv[0])
  const call = String(argv[1]).replaceAll('_', '-')
  let first: string | undefined
  let option: string | undefined
  for (let i = 2; i < argv.length; i++) {
    const word = String(argv[i])
    if (word.startsWith('--')) {
      const eq = word.indexOf('=')
      const name = eq > 0 ? word.slice(2, eq) : word.slice(2)
      const value = eq > 0 ? word.slice(eq + 1) : argv[i + 1] !== undefined && !String(argv[i + 1]).startsWith('--') ? String(argv[++i]) : undefined
      if (name === 'project' && value) option = value
      continue
    }
    if (first === undefined) first = word
  }
  const named = (value: string | undefined) => (value && !value.startsWith('<') && /^[^/\s]+\/[^/\s]+$/.test(value) ? value : null)
  if (['file', 'commit', 'branch', 'project'].includes(family)) return named(first) ?? named(option)
  if (family === 'workspace' && call === 'mount') return named(first) ?? named(option)
  return named(option)
}

// ── the store ──────────────────────────────────────────────────────────────

export type SessionProjectsState = 'loading' | 'ready' | 'unknown'

export interface SessionProjectsEntry {
  readonly state: SessionProjectsState
  /** The last list read (kept through `unknown`); undefined before any answer. */
  readonly projects?: readonly SessionProject[]
  /** Why the last read failed (only on `unknown`). */
  readonly error?: unknown
}

const LOADING: SessionProjectsEntry = Object.freeze({ state: 'loading' })

const sameProjects = (a: readonly SessionProject[] | undefined, b: readonly SessionProject[] | undefined): boolean =>
  a === b || (!!a && !!b && a.length === b.length && a.every((p, i) => {
    const q = b[i]!
    return p.project === q.project && p.first === q.first && p.at === q.at && p.mentioned === q.mentioned && p.writes === q.writes
      && p.unreachable === q.unreachable && p.branches.length === q.branches.length && p.branches.every((x, j) => x === q.branches[j])
  }))

export class SessionProjectsStore {
  private readonly entries = new Map<string, SessionProjectsEntry>()
  private readonly listeners = new Set<() => void>()
  private readonly pending = new Set<string>()
  private readonly running = new Set<string>()
  private timer: ReturnType<typeof setTimeout> | undefined
  private soon = false
  private readonly offs: (() => void)[]

  constructor(private readonly api: Pick<LayerfsApi, 'op' | 'onEvent'>, private readonly coalesceMs = SESSION_PROJECTS_COALESCE_MS) {
    this.offs = [
      this.api.onEvent('layerfs-session', (event) => this.sessionEvent(event)),
      this.api.onEvent('connection', () => this.refresh(this.entries.keys())),
    ]
  }

  /** The last answer for one root; a stable object until it changes. */
  entry = (id: string): SessionProjectsEntry => this.entries.get(id) ?? LOADING

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /**
   * Read these roots again, in one coalesced window; a read never drops for a
   * newer one. A root never read yet is read at once (a tab opening does not
   * wait out the window); the window is for changes.
   */
  refresh = (ids: Iterable<string>): void => {
    let added = false
    let fresh = false
    for (const id of ids) {
      if (typeof id !== 'string' || !id || this.pending.has(id)) continue
      this.pending.add(id)
      added = true
      if (!this.entries.has(id) && !this.running.has(id)) fresh = true
    }
    if (!added) return
    if (fresh) {
      if (this.timer !== undefined) { clearTimeout(this.timer); this.timer = undefined }
      if (!this.soon) { this.soon = true; queueMicrotask(() => { this.soon = false; void this.flush() }) }
    } else this.schedule()
  }

  /** Read one root now (the person pressed Retry). */
  retry = (id: string): void => {
    if (!id) return
    this.pending.add(id)
    if (this.timer !== undefined) { clearTimeout(this.timer); this.timer = undefined }
    void this.flush()
  }

  dispose(): void {
    if (this.timer !== undefined) clearTimeout(this.timer)
    this.timer = undefined
    this.pending.clear()
    for (const off of this.offs.splice(0)) off()
    this.listeners.clear()
  }

  private sessionEvent(event: { data?: { sessionId?: unknown, projects?: unknown } }): void {
    const data = event?.data
    if (!data || data.projects !== true) return
    const id = data.sessionId
    if (typeof id === 'string' && id) { if (this.entries.has(id)) this.refresh([id]) }
    else this.refresh(this.entries.keys())
  }

  private schedule(): void {
    if (this.timer !== undefined || this.soon) return
    this.timer = setTimeout(() => { this.timer = undefined; void this.flush() }, this.coalesceMs)
  }

  /** Pending roots not being read now (a root being read is read again when its read settles). */
  private waiting(): boolean {
    for (const id of this.pending) if (!this.running.has(id)) return true
    return false
  }

  private async flush(): Promise<void> {
    // a root already being read waits for that read to settle (its refresh stays
    // pending); no timer runs for it meanwhile, so a read that never settles
    // leaves nothing ticking
    const ids = [...this.pending].filter((id) => !this.running.has(id))
    for (const id of ids) this.pending.delete(id)
    if (this.waiting()) this.schedule()
    await Promise.all(ids.map(async (id) => {
      this.running.add(id)
      if (!this.entries.has(id)) this.entries.set(id, LOADING)
      let next: SessionProjectsEntry
      try {
        const answer = await readSessionProjects(this.api, id)
        next = { state: 'ready', projects: answer.projects }
      } catch (error) {
        const last = this.entries.get(id)
        next = { state: 'unknown', ...(last?.projects ? { projects: last.projects } : {}), error }
      } finally {
        this.running.delete(id)
      }
      if (this.put(id, next)) this.notify()
      if (this.pending.has(id)) this.schedule()
    }))
  }

  private put(id: string, next: SessionProjectsEntry): boolean {
    const previous = this.entries.get(id)
    if (previous && previous.state === next.state && previous.error === next.error && sameProjects(previous.projects, next.projects)) return false
    // an unchanged list keeps its array, so memoized views do not redraw
    const projects = previous?.projects && next.projects && sameProjects(previous.projects, next.projects) ? previous.projects : next.projects
    this.entries.set(id, { ...next, ...(projects ? { projects } : {}) })
    return true
  }

  private notify(): void {
    for (const listener of [...this.listeners]) listener()
  }
}

const stores = new WeakMap<object, SessionProjectsStore>()

/** The one store of an api (created on first use). */
export function sessionProjectsStore(api: Pick<LayerfsApi, 'op' | 'onEvent'>): SessionProjectsStore {
  let store = stores.get(api)
  if (!store) { store = new SessionProjectsStore(api); stores.set(api, store) }
  return store
}

/** Drop an api's store (tests). */
export function disposeSessionProjects(api: object): void {
  stores.get(api)?.dispose()
  stores.delete(api)
}

/** One root's projects, live. */
export function useSessionProjects(api: LayerfsApi, root: string): SessionProjectsEntry {
  const store = sessionProjectsStore(api)
  useEffect(() => { store.refresh([root]) }, [store, root])
  return useSyncExternalStore(store.subscribe, () => store.entry(root), () => store.entry(root))
}

// ── the person's active project, per session ───────────────────────────────

/** What the choices are kept in (localStorage in the browser; a test passes a map). */
export interface ChoiceStorage { getItem(key: string): string | null, setItem(key: string, value: string): void }

export const ACTIVE_PROJECT_KEY = 'dsh-layerfs:active-project'
/** Sessions whose choice is kept; the oldest go first. */
export const ACTIVE_PROJECT_KEEP = 200

/**
 * The project the person picked per root session, kept in this browser like
 * the views' other state. Only a pick writes it; a call never does.
 */
export class ActiveProjectChoices {
  private readonly listeners = new Set<() => void>()
  private choices: Record<string, string>

  constructor(private readonly storage: ChoiceStorage | undefined = defaultStorage()) {
    this.choices = this.load()
  }

  get = (root: string): string | null => this.choices[root] ?? null

  set = (root: string, project: string): void => {
    if (!root || !project || this.choices[root] === project) return
    const next = { ...this.choices }
    delete next[root]
    next[root] = project
    const keys = Object.keys(next)
    for (const key of keys.slice(0, Math.max(0, keys.length - ACTIVE_PROJECT_KEEP))) delete next[key]
    this.choices = next
    try { this.storage?.setItem(ACTIVE_PROJECT_KEY, JSON.stringify(next)) } catch { /* private window: kept for this page only */ }
    for (const listener of [...this.listeners]) listener()
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  private load(): Record<string, string> {
    try {
      const value = JSON.parse(this.storage?.getItem(ACTIVE_PROJECT_KEY) ?? '{}')
      if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
      return Object.fromEntries(Object.entries(value).filter((e): e is [string, string] => typeof e[1] === 'string'))
    } catch { return {} }
  }
}

function defaultStorage(): ChoiceStorage | undefined {
  try { return globalThis.localStorage ?? undefined } catch { return undefined }
}

let choices: ActiveProjectChoices | null = null
/** The page's one choice store. */
export function activeProjectChoices(): ActiveProjectChoices {
  return (choices ??= new ActiveProjectChoices())
}

/** The active project of a root (resolved against its list), and the setter a pick calls. */
export function useActiveProject(root: string, list: readonly SessionProject[] | undefined): [string | null, (project: string) => void] {
  const store = activeProjectChoices()
  const chosen = useSyncExternalStore(store.subscribe, () => store.get(root), () => store.get(root))
  return [resolveActive(list, chosen), (project: string) => store.set(root, project)]
}
