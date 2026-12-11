import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { CliError, pages, type Lfs } from '../layerfs/cli.ts'
import type { LiveProjects } from './bindings.ts'

/**
 * The projects this home knows, and their identities.
 *
 * Sessions bound by use know a project by its name and the creation time LayerFS
 * lists for it ({@link ProjectCatalog.liveProjects}: `project list`'s
 * `created_at`, kept until LayerFS's call log shows a project or Store change),
 * docs/specs/sessions-bind-by-use.md §2.
 *
 * Legacy project sessions (before bind by use) carry a UUID an earlier build
 * minted inside the project, the branch `dsh.project.<uuid>`
 * (docs/specs/project-sessions.md, "Project identity"). This build only reads
 * those markers (the session store's owners, `sessions.list {projectId}`, the
 * routes' identity check); it never writes one.
 */
export interface ProjectIdentity {
  /** The UUID. */
  id: string
  name: string
  created: number
}
export interface CatalogProject {
  projectId: string
  identity?: ProjectIdentity
  key: string
  name: string
  store: string
  kind: string | null
  machine: string | null
  created: number | null
  lastSeen: number
  catalogState?: 'available' | 'unavailable' | 'removed' | 'identity-mismatch'
  catalogError?: string
  storeState?: string | null
}

export const identityHash = (value: unknown): string => createHash('sha256').update(JSON.stringify(value)).digest('hex')

export const PROJECT_BRANCH_PREFIX = 'dsh.project.'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
/** Rows of a project that carries no UUID marker carry this id. */
export const UNCLAIMED = 'unclaimed:'

export const identityBranch = (id: string): string => `${PROJECT_BRANCH_PREFIX}${id}`

/**
 * The UUID among a project's branch names. Two installations of an earlier build
 * claiming at once could leave two identity branches; the smallest UUID wins everywhere.
 */
export function uuidOfBranches(names: readonly string[]): string | null {
  const ids = names.filter((name) => name.startsWith(PROJECT_BRANCH_PREFIX))
    .map((name) => name.slice(PROJECT_BRANCH_PREFIX.length)).filter((id) => UUID.test(id)).sort()
  return ids[0] ?? null
}

const keyOf = (info: any): string => info.project ?? `${info.store}/${info.name}`
/** A 2.0 project row (`project get/list --detail`) in the catalog's words: its name, engine as `kind`, `created` in ms. */
const viewOf = (info: any, project?: string): any => {
  const key = info?.project ?? project
  const at = typeof info?.created_at === 'string' ? Date.parse(info.created_at) : NaN
  return { ...info, project: key, name: String(key).split('/')[1], kind: info?.engine ?? null, created: Number.isFinite(at) ? at : null }
}
/** A project row's creation time as LayerFS reports it: `created_at`, else the catalog's `created` ms. */
export const createdText = (info: any): string | null =>
  typeof info?.created_at === 'string' && info.created_at ? info.created_at
    : typeof info?.created === 'number' && Number.isFinite(info.created) ? new Date(info.created).toISOString() : null
/** A `project list` and a `store list` as the names and creation times of the live projects and the Stores reported down. */
function liveOf(rows: readonly any[], stores: readonly any[]): LiveProjects {
  return {
    projects: new Map(rows.map((info) => [keyOf(info), createdText(info)])),
    down: new Set(stores.filter((s) => typeof s?.state === 'string' && DOWN_STATES.has(s.state)).map((s) => String(s.store))),
  }
}
/**
 * How long a remembered project LayerFS answered as removed (NotFound) is listed as removed without asking again: listings run on a
 * timer, and each would otherwise spend a failed project.get per removed project.
 * A project that returns shows in the live listing, which this never skips.
 */
const GONE_MS = 10 * 60_000
/**
 * How long a listing trusts that a live project has no identity branch before
 * reading its Branches again. Listings run on every open page's timer and each
 * unclaimed project costs a full `branch list`; a marker written through any
 * client of this home is a Branch that LayerFS's call log shows
 * ({@link ProjectCatalog.changed}), so only one written by another computer
 * sharing the Store shows up this much later. Resolving reads never use this.
 */
export const UNCLAIMED_MS = 30 * 60_000
/**
 * How long a listing reports a live project whose identity read failed (its Store
 * is down or unreachable) as unavailable without reading it again: listings run on
 * every open page's timer, and a dead Store would otherwise spend a failed
 * `branch list` per project on each. Resolving a conversation still reads.
 */
const FAILING_MS = 60_000
/**
 * Store states in which LayerFS cannot answer for the Store's projects (its
 * machine is stopped, its database unreachable): a listing reads no identity
 * Branches there and lists the projects as unavailable with the Store's reason,
 * until `store list` says the Store works again.
 */
const DOWN_STATES = new Set(['broken', 'blocked'])
const changed = () => new CliError('ProjectIdentityChanged', 'This name now refers to another project. The original conversation remains available; recover its original project before continuing.')

/** Durable inventory, independent of the current live LayerFS listing. */
export class ProjectCatalog {
  private readonly path: string
  /** address -> when and how LayerFS last answered it as removed (GONE_MS) */
  private readonly gone = new Map<string, { at: number, message: string }>()
  /** `<address>\0<created>` -> when a listing last read it as unclaimed (UNCLAIMED_MS) */
  private readonly unclaimed = new Map<string, number>()
  /** `<address>\0<created>` -> when and why a listing's identity read last failed (FAILING_MS) */
  private readonly failing = new Map<string, { at: number, message: string }>()
  /** The listing in flight: every open page's timer asks at once, and they share one read. */
  private listing: Promise<CatalogProject[]> | null = null
  constructor(private readonly lfs: () => Lfs, root: string) { this.path = join(root, 'projects.json') }
  private read(): Record<string, CatalogProject> {
    if (!existsSync(this.path)) return {}
    const value = JSON.parse(readFileSync(this.path, 'utf8'))
    if (value.version !== 1 || !value.projects || typeof value.projects !== 'object' || Array.isArray(value.projects)) throw new Error('Invalid project catalog')
    return value.projects
  }
  private write(projects: Record<string, CatalogProject>): void {
    mkdirSync(dirname(this.path), { recursive: true })
    const temporary = `${this.path}.${randomUUID()}.tmp`
    writeFileSync(temporary, JSON.stringify({ version: 1, projects }, null, 2), { mode: 0o600 })
    renameSync(temporary, this.path)
  }
  retained(): CatalogProject[] { return Object.values(this.read()) }
  get(id: string): CatalogProject | undefined { return this.read()[id] }
  remember(row: CatalogProject): CatalogProject {
    const all = this.read()
    all[row.projectId] = row
    this.write(all)
    return row
  }

  private readonly reading = new Map<string, Promise<string | null>>()

  /** The last `project list` as names and creation times, with the Stores reported down; null until read or after a change. */
  private live: LiveProjects | null = null
  private liveRead: Promise<LiveProjects | null> | null = null
  /** Moves on every {@link forgetLive}: a listing that started before it is not kept. */
  private liveGeneration = 0

  /** A project or Store changed (LayerFS's call log, a removal here): the next identity read lists the projects again. */
  forgetLive(): void { this.live = null; this.liveRead = null; this.liveGeneration++ }

  /**
   * The projects LayerFS lists now, by name with their creation time
   * (`created_at`), and the Stores it reports down (their projects may be
   * missing from the list without being gone). One listing is shared by every
   * caller and kept until {@link forgetLive}; `cached` answers only what is kept
   * (no CLI call). Null when the listing failed.
   */
  liveProjects({ cached = false }: { cached?: boolean } = {}): Promise<LiveProjects | null> {
    if (this.live || cached) return Promise.resolve(this.live)
    if (!this.liveRead) {
      const generation = this.liveGeneration
      this.liveRead = (async () => {
        try {
          const rows = (await pages((paging) => this.lfs().project.list({ ...paging, detail: true }))).map((info) => viewOf(info))
          const stores = await this.lfs().store.list({ detail: true }).then((answer: any) => answer?.items ?? [], () => [])
          const live = liveOf(rows, stores)
          if (generation === this.liveGeneration) this.live = live
          return live
        } catch { return null } finally { if (generation === this.liveGeneration) this.liveRead = null }
      })()
    }
    return this.liveRead
  }

  /**
   * The creation time of the live project at `project` (`created_at`): from the
   * kept listing, else one `project get` (a project made since). Null when it
   * cannot be read, undefined when LayerFS answers that there is none.
   */
  async createdOf(project: string): Promise<string | null | undefined> {
    const live = await this.liveProjects()
    if (live?.projects.has(project)) return live.projects.get(project) ?? null
    try {
      const created = createdText(await this.lfs().project.get(project, { detail: true }))
      this.live?.projects.set(project, created)
      return created
    } catch (error: any) {
      return error?.code === 'NotFound' || error?.code === 'NoSuchStore' ? undefined : null
    }
  }

  /**
   * Branches of these projects changed (LayerFS's call log, changes.ts), or of
   * any project (`null`): a listing reads their identity Branches again.
   */
  changed(projects: readonly string[] | null): void {
    // a write nobody named (another client's) says nothing about a Store that failed: its back-off stays
    if (!projects) { this.unclaimed.clear(); return }
    for (const map of [this.unclaimed, this.failing]) for (const key of [...map.keys()]) if (projects.includes(key.slice(0, key.indexOf('\0')))) map.delete(key)
  }

  /**
   * The UUID on the project's branches, or null when it has none. Concurrent
   * lookups of one project share one read: parallel subagents all resolve their
   * parent's project as they start.
   */
  uuidOf(project: string): Promise<string | null> {
    let read = this.reading.get(project)
    if (!read) {
      read = this.readUuid(project).finally(() => this.reading.delete(project))
      this.reading.set(project, read)
    }
    return read
  }

  /** One fresh read of the project's identity Branches (`branch list --prefix dsh.project.`); one attempt. */
  private async readUuid(project: string): Promise<string | null> {
    const branches = await pages((paging) => this.lfs().branch.list(project, { prefix: 'dsh.project.', ...paging }))
    return uuidOfBranches(branches.map((b: any) => String(b?.branch ?? b)))
  }

  private observe(info: any, id: string): CatalogProject {
    const key = keyOf(info)
    const name = info.name ?? key.split('/')[1]
    return this.remember({ projectId: id, identity: { id, name, created: info.created }, key, name, store: info.store ?? key.split('/')[0],
      kind: info.kind ?? null, machine: info.machine ?? null, created: info.created ?? null, lastSeen: Date.now() })
  }

  /**
   * The live project at `project` with the UUID an earlier build left on it.
   * A project with none is refused `ProjectIdentityChanged`: no identity is ever minted.
   */
  async resolve(project: string): Promise<CatalogProject> {
    const info = viewOf(await this.lfs().project.get(project, { detail: true }), project)
    const id = await this.uuidOf(project)
    if (!id) throw changed()
    return this.observe(info, id)
  }

  /**
   * The project at `project` must still be `expected`. An `unclaimed:` id from a
   * listing names its address: the live project there is accepted as it is
   * (with the UUID it carries, if any). Read only.
   */
  async assert(project: string, expected: string): Promise<CatalogProject> {
    if (expected.startsWith(UNCLAIMED)) {
      if (expected !== `${UNCLAIMED}${project}`) throw changed()
      const info = viewOf(await this.lfs().project.get(project, { detail: true }), project)
      const id = await this.uuidOf(project)
      if (id) return this.observe(info, id)
      return { projectId: expected, key: project, name: info.name ?? project.split('/')[1], store: info.store ?? project.split('/')[0],
        kind: info.kind ?? null, machine: info.machine ?? null, created: info.created ?? null, lastSeen: Date.now() }
    }
    const live = await this.resolve(project)
    if (live.projectId !== expected) throw changed()
    return live
  }

  /**
   * Every live project with its UUID, plus remembered projects that are gone,
   * moved or replaced. A project with no UUID marker is listed as
   * `unclaimed:<store>/<project>`. A remembered
   * `(address, created)` pair reuses its UUID without reading branches again.
   */
  list(): Promise<CatalogProject[]> {
    if (!this.listing) this.listing = this.listOnce().finally(() => { this.listing = null })
    // each caller gets its own array (record-store adds owners' rows to it)
    return this.listing.then((rows) => [...rows])
  }

  private async listOnce(): Promise<CatalogProject[]> {
    const retained = this.retained()
    let live: any[]
    try { live = (await pages((paging) => this.lfs().project.list({ ...paging, detail: true }))).map((info) => viewOf(info)) }
    catch (error: any) {
      if (!retained.length) throw error
      return retained.map((row) => ({ ...row, catalogState: 'unavailable', catalogError: String(error?.message ?? error), storeState: null }))
    }
    // each Store's state from one `store list` (records), not one `store get` per Store; null when that read failed
    const generation = this.liveGeneration
    const stores = await this.lfs().store.list({ detail: true })
      .then((answer: any) => { if (generation === this.liveGeneration) this.live = liveOf(live, Array.isArray(answer?.items) ? answer.items : []); return answer })
      .then((answer: any) => new Map<string, { state: string | null, reason: string | null }>((Array.isArray(answer?.items) ? answer.items : []).map((s: any) => [String(s?.store), {
        state: typeof s?.state === 'string' ? s.state : null,
        reason: typeof s?.reason === 'string' ? s.reason : typeof s?.blocked_by?.reason === 'string' ? s.blocked_by.reason : null,
      }])), () => null)
    const down = (store: string): string | null => {
      const s = stores?.get(store)
      return s?.state && DOWN_STATES.has(s.state) ? `${store}: ${[s.state, s.reason].filter(Boolean).join(' · ')}` : null
    }
    const listed = new Set<string>()
    const rows: CatalogProject[] = []
    const seen = new Map<string, string>()
    for (const info of live) {
      const key = keyOf(info)
      const store = info.store ?? key.split('/')[0]
      const known = retained.find((row) => row.key === key && row.created === info.created && !row.projectId.startsWith(UNCLAIMED))
      let id: string | null = known?.projectId ?? null
      let failure: any
      const unclaimedKey = `${key}\0${info.created ?? ''}`
      const checked = this.unclaimed.get(unclaimedKey)
      const failed = this.failing.get(unclaimedKey)
      const storeDown = down(store)
      // a Store LayerFS reports down answers nothing: no read until it works again
      if (!id && storeDown) failure = storeDown
      else if (!id && failed && Date.now() - failed.at < FAILING_MS) failure = failed.message
      else if (!id && !(checked !== undefined && Date.now() - checked < UNCLAIMED_MS)) {
        id = await this.uuidOf(key).catch((error) => { failure = error; return null })
        if (failure) this.failing.set(unclaimedKey, { at: Date.now(), message: String(failure?.message ?? failure) })
        else this.failing.delete(unclaimedKey)
        if (!id && !failure) this.unclaimed.set(unclaimedKey, Date.now())
      }
      if (id) this.unclaimed.delete(unclaimedKey)
      listed.add(unclaimedKey)
      const storeState = stores?.get(store)?.state ?? null
      const base = { key, name: info.name ?? key.split('/')[1], store, kind: info.kind ?? null, machine: info.machine ?? null, created: info.created ?? null, lastSeen: Date.now(), storeState }
      if (!id) {
        rows.push({ ...base, projectId: `${UNCLAIMED}${key}`, catalogState: failure ? 'unavailable' : 'available', ...(failure ? { catalogError: String(failure?.message ?? failure) } : {}) })
        continue
      }
      const row = known && known.projectId === id ? { ...known, ...base } : this.observe(info, id)
      // A restored copy beside its original carries the same UUID: only the first address owns it.
      if (seen.has(id)) {
        rows.push({ ...row, ...base, catalogState: 'identity-mismatch', catalogError: `This project carries the same identity as ${seen.get(id)} (a restored copy?). Conversations stay with ${seen.get(id)}.` })
        continue
      }
      seen.set(id, key)
      rows.push({ ...row, ...base, catalogState: 'available' })
    }
    for (const map of [this.unclaimed, this.failing]) for (const key of map.keys()) if (!listed.has(key)) map.delete(key)
    for (const row of retained) {
      if (row.projectId.startsWith(UNCLAIMED) || seen.has(row.projectId)) continue
      const replaced = live.some((info) => keyOf(info) === row.key)
      if (replaced) {
        rows.push({ ...row, storeState: null, catalogState: 'identity-mismatch', catalogError: 'This name now refers to a different project.' })
        continue
      }
      // what the listings already say, without asking per project: a working Store that no longer lists it
      // removed it; a Store no longer listed was deleted; a Store reported down cannot say
      const store = row.store ?? row.key.split('/')[0]
      if (stores) {
        const listed = stores.get(store)
        if (!listed || listed.state === 'ready') {
          rows.push({ ...row, storeState: null, catalogState: 'removed', catalogError: listed ? `${row.key} is no longer in ${store}.` : `The Store ${store} no longer exists.` })
          continue
        }
        const why = down(store)
        if (why) {
          rows.push({ ...row, storeState: listed.state, catalogState: 'unavailable', catalogError: why })
          continue
        }
      }
      const known = this.gone.get(row.key)
      if (known && Date.now() - known.at < GONE_MS) {
        rows.push({ ...row, storeState: null, catalogState: 'removed', catalogError: known.message })
        continue
      }
      try {
        await this.lfs().project.get(row.key)
        this.gone.delete(row.key)
        rows.push({ ...row, storeState: null, catalogState: 'identity-mismatch', catalogError: 'This name now refers to a different project.' })
      } catch (error: any) {
        // a project of a deleted Store is answered NoSuchStore, not NotFound
        const removed = error?.code === 'NotFound' || error?.code === 'NoSuchStore'
        if (removed) this.gone.set(row.key, { at: Date.now(), message: String(error?.message ?? error) })
        else this.gone.delete(row.key)
        rows.push({ ...row, storeState: null, catalogState: removed ? 'removed' : 'unavailable', catalogError: String(error?.message ?? error) })
      }
    }
    return rows
  }
}
