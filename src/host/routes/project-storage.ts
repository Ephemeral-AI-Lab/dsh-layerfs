/**
 * A project's own storage, from the counters every saved Commit carries
 * (`new_canonical`, `new_stored`, `new_metadata`, see LayerFS's
 * `layerfs-sdk-observe/references/storage-metrics.md`). LayerFS keeps byte
 * totals per Store only; summed over one project's Commits these counters are
 * the bytes that project's saves wrote first, and over every project they add
 * up to the Store's `store.stats` totals.
 *
 * No LayerFS call sums them, so the host keeps a ledger per project in
 * `<root>/project-storage/`: one row per Commit id (a Commit never changes).
 * A refresh lists the Branches, walks each moved Branch newest first until a
 * Commit the ledger has, taking the counters from the listing itself
 * (`commit list --detail`, one call per page instead of one per
 * Commit), and counts main's Layers: its Init (the import) apart from the
 * publications that followed it. LayerFS's per-Commit counters exist on side
 * Branches only: main's Layers carry none (`new_*_bytes` null), so what an
 * Init or a publication packed is in the Store's totals but in no project's.
 * A Branch that is gone (removed,
 * renamed) takes its heads and Commits out of the ledger. Reads of one Store run one at a
 * time, so the walk is sequential: page reads of the same Store take their
 * turn between its pages. The first read of a long history runs in the
 * background; the route answers at once with what the ledger holds so far
 * (`partial` until a first read finishes) and the progress of the refresh.
 */
import { createHash } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import type { Lfs } from '../layerfs/cli.ts'
import { fixOf, pages } from './util.ts'

/** Rows per `commit list` page. */
const PAGE_SIZE = 100
/** The ledger is saved at most this often during a long read, to survive a restart. */
const SAVE_MS = 5000
/** Newest saves the page draws as bars. */
const RECENT = 30
/** Points on the growth line. */
const GROWTH_POINTS = 40
/**
 * A finished refresh is reused this long before the next one starts, unless
 * LayerFS's call log showed a write to the project since that refresh began
 * ({@link ProjectStorageLedgers.changed}): then the next read counts again.
 */
const FRESH_MS = 15_000
/** After a failed read (a Store down, a machine stopped) the next waits this long, unless forced: views ask often. */
const FAILED_MS = 60_000
/** Messages are kept this long. */
const MESSAGE = 120

/** One Commit: [time, via, logical, new_canonical, new_stored, new_metadata, branch, message]. */
type Row = [number | null, string | null, number, number, number, number, string, string]

interface Ledger {
  version: 2
  project: string
  created: number | null
  /** Commit id -> its row. */
  commits: Record<string, Row>
  /** Branch -> the head whose walk finished. */
  heads: Record<string, string>
  /** main's publication Layers (every Layer but the Init): how many, their trees' raw bytes, the newest counted. */
  publications: { count: number, logical: number, head: string | null }
  /** main's Init Layers (`via: init`, the import or the empty start): how many, their trees' raw bytes. */
  init: { count: number, logical: number }
  /** How many Branches the last refresh listed, main included; null before one. */
  branchCount: number | null
  updatedAt: number | null
}

export interface StorageProgress { branches: number, branchesTotal: number, saves: number }

/** A running refresh; `ledger` is the one it fills, read by the view while it runs. */
interface Job { promise: Promise<void>, progress: StorageProgress, ledger: Ledger | null }

const digest = (value: string) => createHash('sha256').update(value).digest('hex')
const num = (value: unknown): number => typeof value === 'number' && Number.isFinite(value) ? value : 0
/** A side Branch's own Commit (a publication on main has `source_branch`). */
const isCommit = (c: any) => !c?.source_branch

/**
 * Drops the heads and Commits of Branches the listing no longer has (removed,
 * or renamed: the new name is walked again from its head), so the totals and
 * the row's newest save are a live Branch's. A side Branch lists only its own
 * Commits, each kept under the Branch that walked it. A listing without main
 * is not trusted to say what is gone. Answers whether anything was dropped.
 */
export function forgetRemoved(ledger: Pick<Ledger, 'heads' | 'commits'>, branches: readonly { branch?: unknown }[]): boolean {
  const live = new Set(branches.map((b) => String(b?.branch ?? '')))
  if (!live.has('main')) return false
  let dropped = false
  for (const branch of Object.keys(ledger.heads)) if (!live.has(branch)) { delete ledger.heads[branch]; dropped = true }
  for (const [id, row] of Object.entries(ledger.commits)) if (!live.has(row[6])) { delete ledger.commits[id]; dropped = true }
  return dropped
}

/** The families whose writes move a project's Branches or Commits. */
const HISTORY_FAMILIES = new Set(['project', 'branch', 'commit', 'file', 'workspace'])

/**
 * The projects a batch of LayerFS's changes (layerfs/changes.ts) wrote, for
 * {@link ProjectStorageLedgers.changed}; `all` when it may have written any:
 * an unreadable log, or a Workspace call (its line names the Workspace,
 * `<sandbox>:<name>`, not the project) other than a mount or unmount. Null
 * when it wrote no project's history.
 */
export function ledgerWrites(change: { calls: readonly string[], projects: readonly string[], unknown: boolean }): readonly string[] | 'all' | null {
  if (change.unknown) return 'all'
  const history = change.calls.filter((c) => HISTORY_FAMILIES.has(c.split('.')[0] ?? ''))
  if (!history.length) return null
  if (history.some((c) => c.startsWith('workspace.') && c !== 'workspace.mount' && c !== 'workspace.unmount')) return 'all'
  return change.projects.length ? change.projects : null
}

export class ProjectStorageLedgers {
  readonly directory: string
  private readonly home: string
  private readonly jobs = new Map<string, Job>()
  private readonly errors = new Map<string, any>()
  /** Ledger key -> when its last refresh started (what it read is as new as that). */
  private readonly finished = new Map<string, number>()
  /** Project -> when LayerFS's call log last showed a write to it; `*`: a write to anything (an unreadable log). */
  private readonly writes = new Map<string, number>()

  constructor(root: string, home: string, private readonly lfs: () => Lfs, private readonly log: (line: string) => void = () => {}, private readonly now: () => number = Date.now) {
    this.directory = join(root, 'project-storage')
    this.home = resolve(home ?? root)
  }

  /** A project record's ledger file: a recreated project (another `created`) starts a new one. */
  path(project: string, created: number | null): string { return join(this.directory, `${digest(`${this.home}\0${project}\0${created ?? ''}`)}.json`) }

  async read(project: string, created: number | null): Promise<Ledger> {
    try {
      const value = JSON.parse(await readFile(this.path(project, created), 'utf8'))
      if (value.version === 2 && value.project === project && value.created === created && value.commits && value.heads && value.publications && value.init) return value
    } catch (error: any) {
      if (error.code !== 'ENOENT') this.log(`[host] project storage ledger of ${project}: ${error?.message ?? error}`)
    }
    return { version: 2, project, created, commits: {}, heads: {}, publications: { count: 0, logical: 0, head: null }, init: { count: 0, logical: 0 }, branchCount: null, updatedAt: null }
  }

  private async write(ledger: Ledger): Promise<void> {
    await mkdir(this.directory, { recursive: true })
    const file = this.path(ledger.project, ledger.created), temp = `${file}.${process.pid}.tmp`
    await writeFile(temp, JSON.stringify(ledger))
    await rename(temp, file)
  }

  /**
   * LayerFS's call log showed writes to `projects` (`all`: to anything, the
   * log could not be read): their next view counts again, however recent the
   * last refresh. A refresh running now started before the write: its answer
   * is stale too, so the read after it counts again.
   */
  changed(projects: readonly string[] | 'all'): void {
    const at = this.now()
    if (projects === 'all') this.writes.set('*', at)
    else for (const project of projects) this.writes.set(project, at)
    while (this.writes.size > 1000) this.writes.delete(this.writes.keys().next().value!)
  }

  /** Whether a write to `project` was seen after `since`. */
  private wroteSince(project: string, since: number): boolean {
    return (this.writes.get(project) ?? -Infinity) >= since || (this.writes.get('*') ?? -Infinity) >= since
  }

  /** Starts a refresh unless one runs or one finished a moment ago with no write to the project since; returns the running one. */
  refresh(project: string, created: number | null, force = false): Job | null {
    const key = this.path(project, created)
    const running = this.jobs.get(key)
    if (running) return running
    const last = this.finished.get(key)
    const fresh = last !== undefined && this.now() - last < (this.errors.has(key) ? FAILED_MS : FRESH_MS) && !this.wroteSince(project, last)
    if (!force && fresh) return null
    const started = this.now()
    const job: Job = { promise: Promise.resolve(), progress: { branches: 0, branchesTotal: 0, saves: 0 }, ledger: null }
    job.promise = this.build(project, created, job)
      .then(() => { this.errors.delete(key) }, (error: any) => {
        // the refusal's fix line rides along: the project row offers it as its one action (Start the machine, say)
        this.errors.set(key, { code: error?.code ?? 'Failed', message: error?.message ?? String(error), detail: error?.detail ?? null, ...fixOf(error) })
        this.log(`[host] project storage of ${project}: ${error?.message ?? error}`)
      })
      .finally(() => { this.jobs.delete(key); this.finished.set(key, started) })
    this.jobs.set(key, job)
    return job
  }

  /** Waits for the running refresh, if any (tests and shutdown). */
  async settle(project: string, created: number | null): Promise<void> { await this.jobs.get(this.path(project, created))?.promise }

  async close(): Promise<void> { await Promise.all([...this.jobs.values()].map((job) => job.promise)) }

  /**
   * Walks `branch` from `head` newest first (2.0 `commit list --at <head>
   * --detail`, by cursor: the cursor pins the Commit the first page read),
   * handing each page's rows to `take` until `known` matches. The long rows
   * always carry their byte counts.
   */
  private async walk(project: string, branch: string, head: string, known: (id: string) => boolean, take: (rows: any[]) => Promise<void>): Promise<void> {
    let cursor: string | null = null
    for (;;) {
      const listed: any = await this.lfs().commit.list(project, branch, { at: head, limit: PAGE_SIZE, ...(cursor ? { cursor } : {}), detail: true })
      const rows: any[] = []
      let reached = false
      for (const c of listed?.items ?? []) {
        const id = String(c.commit)
        if (known(id)) { reached = true; break }
        rows.push({ ...c, id })
      }
      await take(rows)
      const next: string | null = listed?.next_cursor ?? null
      if (reached || !next || next === cursor) return
      cursor = next
    }
  }

  /** A ledger row from a listed 2.0 Commit (`created_at`, `size`, `new_*_bytes`). */
  private row(branch: string, c: any): Row {
    const at = typeof c.created_at === 'string' ? Date.parse(c.created_at) : NaN
    return [Number.isFinite(at) ? at : null, c.via ?? null, num(c.size), num(c.new_canonical_bytes), num(c.new_stored_bytes), num(c.new_metadata_bytes), branch, String(c.message ?? '').slice(0, MESSAGE)]
  }

  private async build(project: string, created: number | null, job: Job): Promise<void> {
    const lfs = this.lfs(), progress = job.progress
    const ledger = job.ledger = await this.read(project, created)
    const branches: any[] = await pages((p) => lfs.branch.list(project, { ...p, detail: true }))
    // a Branch with no Commit of its own answers the Commit it was forked at
    const side = branches.filter((b) => b.branch !== 'main' && b.commit && b.commit !== b.forked_from)
    progress.branchesTotal = side.length
    let dirty = forgetRemoved(ledger, branches), lastWrite = this.now()
    if (ledger.branchCount !== branches.length) { ledger.branchCount = branches.length; dirty = true }
    // keep progress across a restart of a long first read
    const save = async () => { if (dirty && this.now() - lastWrite > SAVE_MS) { await this.write(ledger); dirty = false; lastWrite = this.now() } }
    for (const b of side) {
      const head: string = b.commit
      if (ledger.heads[b.branch] !== head) {
        await this.walk(project, b.branch, head, (id) => id in ledger.commits, async (rows) => {
          for (const c of rows.filter(isCommit)) {
            ledger.commits[c.id] = this.row(b.branch, c)
            progress.saves++
          }
          dirty = true
          await save()
        })
        ledger.heads[b.branch] = head
        dirty = true
      }
      progress.branches++
      await save()
    }
    // main's Layers, newest first, down to the newest one counted: the Init apart from the publications
    const main = branches.find((b) => b.branch === 'main')
    const mainHead: string | null = main?.commit ?? null
    if (mainHead && mainHead !== ledger.publications.head) {
      const layers: any[] = []
      await this.walk(project, 'main', mainHead, (id) => id === ledger.publications.head, async (rows) => { layers.push(...rows) })
      const inits = layers.filter((c) => c.via === 'init'), published = layers.filter((c) => c.via !== 'init')
      const logical = (rows: any[]) => rows.reduce((sum, c) => sum + num(c.size), 0)
      ledger.publications = { count: ledger.publications.count + published.length, logical: ledger.publications.logical + logical(published), head: mainHead }
      ledger.init = { count: ledger.init.count + inits.length, logical: ledger.init.logical + logical(inits) }
      dirty = true
    }
    ledger.updatedAt = this.now()
    await this.write(ledger)
  }

  /**
   * ProjectStorage: the ledger's totals (null while nothing is counted;
   * `partial` until a first read finishes), the newest saves, the growth of
   * packed bytes, and the running refresh. While a refresh runs the view reads
   * the ledger it fills, so the totals grow as the saves are counted.
   */
  async view(project: string, created: number | null, options: { refresh?: boolean, quiet?: boolean } = {}) {
    // quiet: the ledger as last counted, no read started (its Store can't be reached)
    const job = options.quiet ? null : this.refresh(project, created, options.refresh === true)
    const key = this.path(project, created)
    const ledger = job?.ledger ?? await this.read(project, created)
    const rows = Object.entries(ledger.commits).sort((a, b) => (a[1][0] ?? 0) - (b[1][0] ?? 0))
    const totals = ledger.updatedAt === null && !rows.length ? null : {
      // every Commit of the project: its saves on side Branches, then main's Init and publications
      commits: rows.length + ledger.publications.count + ledger.init.count,
      saves: rows.length,
      merges: rows.filter(([, r]) => r[1] === 'merge').length,
      // every Branch LayerFS lists, main included; `savedBranches`: those with a save of their own
      branches: ledger.branchCount ?? Object.keys(ledger.heads).length,
      savedBranches: Object.keys(ledger.heads).length,
      publications: ledger.publications.count,
      init: ledger.init.count,
      initLogical: ledger.init.logical,
      commitLogical: rows.reduce((sum, [, r]) => sum + r[2], 0),
      publicationLogical: ledger.publications.logical,
      canonical: rows.reduce((sum, [, r]) => sum + r[3], 0),
      stored: rows.reduce((sum, [, r]) => sum + r[4], 0),
      metadata: rows.reduce((sum, [, r]) => sum + r[5], 0),
    }
    const growth: number[] = []
    if (rows.length) {
      let sum = 0, at = 0
      for (let i = 0; i < GROWTH_POINTS; i++) {
        const end = Math.ceil((i + 1) * rows.length / GROWTH_POINTS)
        for (; at < end; at++) sum += rows[at][1][4]
        growth.push(sum)
      }
    }
    return {
      project,
      totals,
      growth,
      recent: rows.slice(-RECENT).map(([id, r]) => ({ id, time: r[0], via: r[1], logical: r[2], stored: r[4], branch: r[6], message: r[7] })),
      updatedAt: ledger.updatedAt,
      partial: ledger.updatedAt === null,
      building: job ? { ...job.progress } : null,
      error: job ? null : this.errors.get(key) ?? null,
    }
  }
}
