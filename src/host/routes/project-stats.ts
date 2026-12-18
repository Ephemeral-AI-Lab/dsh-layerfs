/**
 * `project.stats` answers kept by Commit, one cache for every reader of a
 * saved tree's counts: the Store listing's files and Home's Size
 * (projects.ts `mainFiles`), `GET /api/projects/:id/stats` (the Stats tab's
 * main counts), the end of an Add project, and an export's total
 * (project-exports.ts). routes/router.ts `createGroups` makes the one cache
 * they share and passes it to `Projects` and `ProjectExports`.
 *
 * A saved Commit's tree never changes, so neither do its counts: an answer is
 * kept by `project|branch|commit|path` and LayerFS walks that tree once per
 * Branch that asks. The Branch is part of the key because LayerFS refuses an
 * `--at` outside the Branch's history (`NoSuchCommit`): a Commit kept for
 * one Branch never answers for another whose history lacks it. Every read
 * names its Commit (`--at`; a Branch's head is read first with `branch get`,
 * which is cheap) and asks `--detail`, so the one answer serves every reader.
 *
 * A complete count depends on the tree alone. A partial one (`partial`: the
 * count stopped at its work bound, a number of visits over the tree in the
 * walk's own order) depends on the LayerFS build too, since a build may change
 * the bound or the order. So the cache records the build its partial answers
 * were counted by (the pinned CLI's commit, from its discovery) and drops them
 * when the build in use is another one, or unknown (a dirty build, or no
 * discovery): on load after a restart, and after the runtime is changed.
 *
 * - Reads in flight are shared: two readers of one Commit on one Branch at once make one call.
 * - At most {@link STATS_KEEP} answers are kept; the one used longest ago goes first.
 * - Kept in `<home>/stat/project-stats.json` as store-sizes.ts keeps its
 *   sizes, so a restart walks no tree again: read on first use, written
 *   through a temporary file and a rename. A cache made with no folder keeps
 *   its answers in memory only and never writes a file.
 * - A refusal is never kept: the next read asks again.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Discovery, Lfs } from '../layerfs/cli.ts'

/** How many answers are kept, by `project|branch|commit|path`. */
export const STATS_KEEP = 1000

/** One saved tree's counts (`project stats --detail`), in the routes' words. */
export interface TreeStats {
  /** The Commit counted, its full id. */
  commit: string
  files: number | null
  directories: number | null
  symlinks: number | null
  /** `size`: the raw bytes of its files. */
  logical: number | null
  /** False when LayerFS's count stopped at its work bound (`partial`). */
  complete: boolean
}

/**
 * The file's shape: `build` counted the partial answers, `entries` oldest use
 * first. A file of another format (format 1 had no Branch in its keys) is not read.
 */
interface Kept { format: 2, build: string | null, entries: [string, TreeStats][] }

/** The LayerFS build a discovery names: its commit, or null when unknown or dirty (a dirty build can change at one commit). */
export const buildOf = (discovery: Partial<Discovery> | null | undefined): string | null => {
  const identity = discovery?.identity
  return identity && typeof identity.commit === 'string' && identity.commit && identity.dirty !== true ? identity.commit : null
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const statsKey = (project: string, branch: string, commit: string, path: string): string => `${project}|${branch}|${commit}|${path}`
const isStats = (v: any): v is TreeStats => !!v && typeof v === 'object' && typeof v.commit === 'string' && typeof v.complete === 'boolean'
  && ['files', 'directories', 'symlinks', 'logical'].every((k) => v[k] === null || typeof v[k] === 'number')

export class ProjectStatsCache {
  /** Null when made with no folder: answers are kept in memory only. */
  readonly path: string | null
  private kept: Map<string, TreeStats> | null = null
  /** The build the kept partial answers were counted by (null: none is kept). */
  private build: string | null = null
  private readonly flying = new Map<string, Promise<TreeStats>>()

  /**
   * @param dir - the stat folder (`<home>/stat`); null keeps the answers in memory only.
   * @param lfs - the CLI client of the moment.
   * @param buildNow - the LayerFS build in use (`buildOf` the pinned CLI's discovery); null when unknown.
   * @param limit - how many answers are kept.
   */
  constructor(dir: string | null | undefined, private readonly lfs: () => Lfs, private readonly buildNow: () => Promise<string | null> = async () => null, private readonly limit: number = STATS_KEEP) {
    this.path = dir ? join(dir, 'project-stats.json') : null
  }

  /** How many answers are kept now. */
  get size(): number { return this.load().size }

  /**
   * The tree at a Branch's head: the head is read (`branch get`), then
   * counted as {@link at} counts it.
   * @param project - `<store>/<project>`.
   * @param branch - the Branch.
   * @param path - only this folder or file; absent or `/` is the whole tree.
   */
  async head(project: string, branch: string, path?: string | null): Promise<TreeStats> {
    const record: any = await this.lfs().branch.get(project, branch)
    const commit = typeof record?.commit === 'string' ? record.commit : ''
    if (!commit) throw Object.assign(new Error(`${project}: Branch ${branch} has no head Commit to count.`), { code: 'NotFound', detail: null })
    return this.at(project, branch, commit, path)
  }

  /**
   * The tree of one Commit (a full id, or a prefix of 8 or more characters),
   * read on `branch` the first time and answered from what is kept for that
   * Branch after that. LayerFS refuses an `--at` outside the Branch's history
   * (`NoSuchCommit`); the refusal is passed through and never kept.
   * @param project - `<store>/<project>`.
   * @param branch - a Branch whose history holds the Commit.
   * @param commit - the Commit.
   * @param path - only this folder or file; absent or `/` is the whole tree.
   */
  async at(project: string, branch: string, commit: string, path?: string | null): Promise<TreeStats> {
    const where = path && path !== '/' ? path : '/'
    const key = statsKey(project, branch, commit, where)
    const kept = await this.current()
    const hit = kept.get(key)
    if (hit) {
      // used now: it goes last, the newest use
      kept.delete(key)
      kept.set(key, hit)
      return hit
    }
    const flying = this.flying.get(key)
    if (flying) return flying
    const read = Promise.resolve()
      .then(() => this.lfs().project.stats(project, { branch, at: commit, ...(where === '/' ? {} : { path: where }), detail: true }))
      .then((s: any) => {
        const stats: TreeStats = {
          commit: typeof s?.commit === 'string' && s.commit ? s.commit : commit,
          files: num(s?.file_count),
          directories: num(s?.dir_count),
          symlinks: num(s?.symlink_count),
          logical: num(s?.size),
          complete: s?.partial !== true,
        }
        this.keep(key, stats)
        // a prefix asked: the full id finds it too
        if (stats.commit !== commit) this.keep(statsKey(project, branch, stats.commit, where), stats)
        this.save()
        return stats
      })
      .finally(() => this.flying.delete(key))
    this.flying.set(key, read)
    return read
  }

  /** What is kept, its partial answers dropped when the build in use is not the one that counted them. */
  private async current(): Promise<Map<string, TreeStats>> {
    const now = await Promise.resolve().then(() => this.buildNow()).catch(() => null)
    const kept = this.load()
    if (now === null || now !== this.build) {
      let dropped = false
      for (const [key, stats] of kept) if (!stats.complete) { kept.delete(key); dropped = true }
      this.build = now
      if (dropped) this.save()
    }
    return kept
  }

  private keep(key: string, stats: TreeStats): void {
    const kept = this.load()
    kept.delete(key)
    kept.set(key, stats)
    while (kept.size > this.limit) kept.delete(kept.keys().next().value!)
  }

  private load(): Map<string, TreeStats> {
    if (this.kept) return this.kept
    this.kept = new Map()
    if (!this.path) return this.kept
    try {
      const value = JSON.parse(readFileSync(this.path, 'utf8')) as Partial<Kept>
      const entries = value?.format === 2 && Array.isArray(value.entries) ? value.entries : []
      this.build = value?.format === 2 && typeof value.build === 'string' ? value.build : null
      for (const entry of entries) {
        if (Array.isArray(entry) && typeof entry[0] === 'string' && isStats(entry[1])) this.keep(entry[0], entry[1])
      }
    } catch {}
    return this.kept
  }

  private save(): void {
    if (!this.path || !this.kept) return
    try {
      mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 })
      const tmp = `${this.path}.${process.pid}.tmp`
      const value: Kept = { format: 2, build: this.build, entries: [...this.kept.entries()] }
      writeFileSync(tmp, JSON.stringify(value), { mode: 0o600 })
      renameSync(tmp, this.path)
    } catch {}
  }
}
