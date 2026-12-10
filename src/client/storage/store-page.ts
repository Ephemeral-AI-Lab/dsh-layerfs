/**
 * The Store page's tabs and the numbers its views draw, kept free of React so
 * they are unit tested (test/store-page.test.mjs).
 *
 * - Tabs: Overview and Projects (and Machines for PostgreSQL).
 * - The database file's parts (`store get --with stats`: content packs, metadata, reusable pages).
 * - The Store's growth from the host's observation journal of `store.stats` reads.
 * - Each project's share of the Store's packed bytes, from the project ledgers.
 * - The project cards: order, search and the Sandboxes running per project.
 */
export type StoreTab = 'projects' | 'machines'

/** A Store page's tabs: a PostgreSQL Store's add the machines its Sandboxes run on. */
export function storeTabs(kind: string): StoreTab[] {
  // no Overview: the Store's state, kind, place and size sit in the page's head line (page simplification, 2026-12-11)
  return kind === 'postgresql' ? ['projects', 'machines'] : ['projects']
}

/** `GET /api/stores/<name>/stats`: the Store's engine and its `store get --with stats` section (LayerFS 2.0). */
export interface StoreStats {
  engine?: string
  /** The file with its write-ahead log (sqlite), the schema (PostgreSQL). */
  size?: number | null
  logical_bytes?: number | null
  canonical_bytes?: number | null
  stored_bytes?: number | null
  metadata_bytes?: number | null
  /** The database's pages. */
  file_bytes?: number | null
  /** Reusable (free) pages; null for PostgreSQL. */
  reusable_bytes?: number | null
  dedupe?: string | null
  compression?: string | null
}

export interface FilePart { key: 'stored' | 'metadata' | 'free', bytes: number, share: number }

/**
 * The metadata pack bytes LayerFS counts twice in a Store's stats. Its
 * `stored_bytes` is every pack body, metadata packs included; its
 * `metadata_bytes` is the metadata packs plus the file's page overhead
 * (file - free - stored). So stored + metadata + free exceeds the file by
 * exactly the metadata packs. Zero when the file or a part is not reported.
 */
export function metadataPackOverlap(stats: StoreStats | null | undefined): number {
  const file = num(stats?.file_bytes), stored = num(stats?.stored_bytes), metadata = num(stats?.metadata_bytes)
  if (file === null || stored === null || metadata === null) return 0
  const over = stored + metadata + (num(stats?.reusable_bytes) ?? 0) - file
  return Math.max(0, Math.min(stored, metadata, over))
}

/**
 * What fills the database file: content packs, metadata (its packs with the
 * page overhead) and free pages. The metadata packs LayerFS also counts in
 * `stored_bytes` are taken out of the content part once (metadataPackOverlap),
 * so with the file reported the parts add up to its pages. Parts LayerFS did
 * not report are left out, never guessed. Null when none is known.
 */
export function fileParts(stats: StoreStats | null | undefined): FilePart[] | null {
  if (!stats) return null
  const field = { stored: 'stored_bytes', metadata: 'metadata_bytes', free: 'reusable_bytes' } as const
  const overlap = metadataPackOverlap(stats)
  const parts = (['stored', 'metadata', 'free'] as const)
    .map((key) => { const bytes = num(stats[field[key]]); return { key, bytes: key === 'stored' && bytes !== null ? bytes - overlap : bytes } })
    .filter((p): p is { key: FilePart['key'], bytes: number } => p.bytes !== null)
  const sum = parts.reduce((a, p) => a + p.bytes, 0)
  if (!parts.length || sum <= 0) return null
  return parts.map((p) => ({ ...p, share: p.bytes / sum }))
}

/** Unique content over its packed bytes (`canonical / stored`), when both are known and nonzero. */
export function compressionOf(stats: StoreStats | null | undefined): number | null {
  const canonical = num(stats?.canonical_bytes), stored = num(stats?.stored_bytes)
  return canonical && stored && canonical > 0 && stored > 0 ? canonical / stored : null
}

/** `GET /api/stores/<name>/observations`: the host's journal of successful `store.stats` reads. */
export interface ObservationJournal {
  gapAfterMs: number
  series: { identity: string, startedAt: number, points: { observedAt: number, stats: StoreStats }[] }[]
}

/** One read: the file, its content packs (`stored`, metadata packs taken out) and metadata. */
export interface GrowthPoint { at: number, file: number | null, stored: number | null, metadata: number | null }

/**
 * The newest series of the journal (a Store recreated under the same name
 * starts a new one) as runs: a gap longer than the journal's `gapAfterMs`
 * between two reads starts a new run, drawn as a break, never filled in.
 */
export function growthRuns(journal: ObservationJournal | null | undefined): GrowthPoint[][] {
  const series = journal?.series?.length ? journal.series[journal.series.length - 1] : null
  if (!series) return []
  const gap = journal!.gapAfterMs > 0 ? journal!.gapAfterMs : 30 * 60_000
  const runs: GrowthPoint[][] = []
  let last: number | null = null
  for (const p of [...series.points].sort((a, b) => a.observedAt - b.observedAt)) {
    // `stored` is the content packs, as the file card's part: metadata packs are in `metadata`
    const stored = num(p.stats?.stored_bytes)
    const point = { at: p.observedAt, file: num(p.stats?.file_bytes), stored: stored === null ? null : stored - metadataPackOverlap(p.stats), metadata: num(p.stats?.metadata_bytes) }
    if (last === null || p.observedAt - last > gap) runs.push([point])
    else runs[runs.length - 1]!.push(point)
    last = p.observedAt
  }
  return runs
}

/** `GET /api/stores/<name>/projects`: one project's ledger totals, newest Commit and main's file count. */
export interface StoreProject {
  name: string
  created: number | null
  totals: { saves: number, merges: number, branches: number, stored: number, metadata: number, commitLogical: number, canonical: number, publications?: number } | null
  last: { id: string, time: number | null, branch: string, message: string } | null
  /** main's file count and the raw size of its files (`bytes`, from project.stats), null when not read. */
  files: { files: number | null, bytes?: number | null, complete: boolean } | null
  partial: boolean
  building: { branches: number, branchesTotal: number, saves: number } | null
  /** Why the ledger could not be read: LayerFS's refusal, with its fix line when it gave one. */
  error: { code: string, message: string, fix?: string } | null
}

export interface StoreProjectsView { store: string, projects: StoreProject[] }

export interface ProjectShare { name: string, bytes: number, share: number, hue: number }

/**
 * Each project's packed bytes (its Commits' `new_stored`, metadata included)
 * as a share of all projects' sum; a project with nothing counted yet is left
 * out. Hues follow the name order so a project keeps its color between views.
 */
export function projectShares(projects: readonly StoreProject[]): ProjectShare[] {
  const rows = projects.map((p) => ({ name: p.name, bytes: p.totals?.stored ?? 0 })).filter((p) => p.bytes > 0)
  const sum = rows.reduce((a, p) => a + p.bytes, 0)
  return rows.map((p) => ({ ...p, share: sum > 0 ? p.bytes / sum : 0, hue: hueOf(p.name, projects) })).sort((a, b) => b.bytes - a.bytes)
}

/** One of six hues by the project's place in name order. */
export function hueOf(name: string, projects: readonly { name: string }[]): number {
  const names = projects.map((p) => p.name).sort()
  const i = names.indexOf(name)
  return (i < 0 ? 0 : i) % 6
}

/** `session`: last session first, by an order frozen by the table (ProjectTable.tsx); `orderProjects` leaves it to the caller. */
export type ProjectOrder = 'session' | 'recent' | 'name' | 'commits' | 'branches' | 'size'

/** The rows in the chosen order (names A→Z, figures largest first), filtered by a case-blind name search. A project never saved sorts after saved ones by recency. */
export function orderProjects(projects: readonly StoreProject[], order: ProjectOrder, query: string): StoreProject[] {
  const q = query.trim().toLowerCase()
  const shown = projects.filter((p) => p.name.toLowerCase().includes(q))
  const byName = (a: StoreProject, b: StoreProject) => a.name.localeCompare(b.name)
  if (order === 'name') return shown.sort(byName)
  if (order === 'size') return shown.sort((a, b) => (projectRowSize(b)?.bytes ?? -1) - (projectRowSize(a)?.bytes ?? -1) || byName(a, b))
  if (order === 'commits') return shown.sort((a, b) => (b.totals?.saves ?? -1) - (a.totals?.saves ?? -1) || byName(a, b))
  if (order === 'branches') return shown.sort((a, b) => (b.totals?.branches ?? -1) - (a.totals?.branches ?? -1) || byName(a, b))
  const at = (p: StoreProject) => p.last?.time ?? p.created ?? -1
  return shown.sort((a, b) => at(b) - at(a) || byName(a, b))
}

/** Sandboxes of this Store's projects whose daemon runs now (`live` true, or a ready/running record when `live` is not reported), per project name. */
export function runningByProject(store: string, sandboxes: readonly { project: string | null, state?: string, live?: boolean | null }[] | null | undefined): Map<string, number> {
  const counts = new Map<string, number>()
  for (const b of sandboxes ?? []) {
    if (!b.project || !b.project.startsWith(`${store}/`)) continue
    // 2.0 calls a running Sandbox `ready` (1.x said `running`)
    const running = b.live === true || (b.live === undefined && (b.state === 'ready' || b.state === 'running'))
    if (!running) continue
    const name = b.project.slice(store.length + 1)
    counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  return counts
}

/** A listed Sandbox as the Store page counts it (the machines view's row). */
export interface CountedSandbox {
  name: string
  state?: string
  live?: boolean | null
  /** The Stores its daemons serve (records layout 4). */
  stores?: readonly string[] | null
  /** Its Workspaces' projects (`<store>/<project>`), as the view lists them. */
  projects?: readonly string[] | null
  /** A count in the machines view, or rows naming their project. */
  workspaces?: number | readonly { project?: string | null }[] | null
  mounts?: readonly { project?: string | null }[] | null
  /** An earlier build's one project. */
  project?: string | null
}

/**
 * The Sandboxes that run now and hold this Store: a daemon of it, or a Workspace of one of its
 * projects (records layout 4 binds a Sandbox to no project, so `project` alone counted none).
 * Running is the Sandboxes tab's: `ready` (or 1.x `running`) and not seen ended (`live` false).
 * Names, sorted; each Sandbox once however many of the Store's projects it holds.
 */
export function runningSandboxesOf(store: string, sandboxes: readonly CountedSandbox[] | null | undefined): string[] {
  const out = new Set<string>()
  for (const b of sandboxes ?? []) {
    if (!(b.state === 'ready' || b.state === 'running') || b.live === false) continue
    const projects = [...(b.projects ?? []), ...(Array.isArray(b.workspaces) ? b.workspaces : []).map((w) => w?.project), ...(b.mounts ?? []).map((m) => m?.project), b.project]
    const held = (b.stores ?? []).includes(store) || projects.some((p) => typeof p === 'string' && p.startsWith(`${store}/`))
    if (held) out.add(b.name)
  }
  return [...out].sort()
}

/**
 * The sum of the projects' Commits, whether every ledger has finished its
 * first read, and the first refusal of a ledger that has nothing counted
 * (its Store cannot be read: no total is coming).
 */
export function commitTotal(projects: readonly StoreProject[]): { commits: number, complete: boolean, refused: string | null } {
  return {
    commits: projects.reduce((a, p) => a + (p.totals?.saves ?? 0), 0),
    complete: projects.every((p) => !p.partial && p.totals !== null),
    refused: projects.find((p) => p.error && p.totals === null)?.error?.message ?? null,
  }
}

/** The commit total in words: unread, counted (one or many) or still counting. */
export function commitTotalWords(c: { commits: number, complete: boolean, refused: string | null }): { key: 'spCommitsUnread' | 'spCommitsTotal' | 'spCommitsTotalOne' | 'spCommitsCounting', n: string } {
  const n = c.commits.toLocaleString()
  if (c.refused && !c.commits) return { key: 'spCommitsUnread', n }
  if (c.complete || c.refused) return { key: c.commits === 1 ? 'spCommitsTotalOne' : 'spCommitsTotal', n }
  return { key: 'spCommitsCounting', n }
}

/**
 * The sentence LayerFS refuses a Store of an older format with (#776): a
 * SQLite Store of schema version 2, a PostgreSQL Store of 2 or 3.
 */
const OLD_FORMAT = /(?:SQLite|PostgreSQL) Store schema version \d+ \([^)]*\): not supported by this release and not migrated; create a new Store/

/** Why a Store could not be read: `outdated` for one of an older format, LayerFS's sentence, its fix line. */
export interface StoreUnread { outdated: boolean, message: string, fix: string | null }

/**
 * A refused Store read (its stats) in the page's terms, null when there is
 * none. An older-format Store is the one LayerFS answers with
 * `detail.code: 'OldStore'` (public `Unsupported`), with its fix (`store
 * upgrade`, else remove or disconnect); the refusal's sentence never decides
 * it (#804 rewrites it). A build before #776 answers `Failed` with a version
 * sentence inside its open error's text: that sentence is only cut out of it,
 * so no nested error text reaches a card (the Store reads Not read).
 */
export function storeUnread(error: unknown): StoreUnread | null {
  if (!error) return null
  const e = (typeof error === 'object' ? error : {}) as { message?: unknown, detail?: unknown, fix?: unknown }
  const message = typeof e.message === 'string' ? e.message : error instanceof Error ? error.message : String(error)
  const detail = e.detail && typeof e.detail === 'object' ? e.detail as { code?: unknown } : null
  const fix = typeof e.fix === 'string' && e.fix ? e.fix : null
  const said = OLD_FORMAT.exec(message)?.[0]
  return { outdated: detail?.code === 'OldStore', message: said ?? message, fix }
}

/** Whether a ledger is still being read (and the answer worth asking again): partial or building, not refused. */
export const stillCounting = (p: StoreProject): boolean => (p.partial || p.building !== null) && !(p.error && !p.building)

/** The session store's Branch prefix (host `STORE_PREFIX`): one Branch per archived DSH conversation. */
const SESSION_BRANCH = 'dsh.session.'
const SESSION_SAVE = /^dsh session ([0-9a-f]+): events (\d+)\.\.(\d+)/

/**
 * A project's newest Commit as one readable line: a session-store save
 * (`dsh session <id>: events a..b (n bytes)`) becomes its session and event
 * range; any other Commit keeps its message. The Branch is named unless it is
 * a session archive Branch, which the session line already says.
 */
export function commitLine(last: NonNullable<StoreProject['last']>): { session: { id: string, range: string } | null, message: string, branch: string | null } {
  const m = SESSION_SAVE.exec(last.message)
  const branch = last.branch && !last.branch.startsWith(SESSION_BRANCH) ? last.branch : null
  if (m) return { session: { id: m[1]!, range: `${m[2]}–${m[3]}` }, message: last.message, branch }
  return { session: null, message: last.message.split('\n')[0]!.trim(), branch }
}

/**
 * A project row's Size, the larger truthful figure: the packed bytes its
 * side-Branch Commits wrote (`totals.stored`), or the raw size of the files on
 * main (`raw`; `complete` false when the walk stopped at its budget) when that
 * is larger, as for a project that is only its Init or import (main's Layers
 * carry no packed-byte counters) or one whose side Commits are tiny (D2).
 * Null when neither is known.
 */
export function projectRowSize(p: Pick<StoreProject, 'totals' | 'files'>): { bytes: number, raw: boolean, complete: boolean } | null {
  const stored = p.totals && p.totals.stored > 0 ? p.totals.stored : 0
  const raw = p.files?.bytes
  // the larger truthful figure (D2): a project with tiny side Commits (313 B) but
  // ~450 KB on main reads main's raw files, not only what its side Commits packed
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > stored) return { bytes: raw, raw: true, complete: p.files!.complete }
  if (stored > 0) return { bytes: stored, raw: false, complete: true }
  return null
}

/** main's file count as a figure: "1,234", "10,000+" past the read budget, or null when unknown. */
export function filesNumber(files: StoreProject['files']): string | null {
  if (!files || files.files === null) return null
  return `${files.files.toLocaleString()}${files.complete ? '' : '+'}`
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** What the Activity tab shows from the `logs.list` pages it read (the newest first, then each "Show older"). */
export interface StoreActivityView<L> {
  /** Every line read, newest first, each once. */
  lines: L[]
  /** The cursor "Show older" continues from, while older calls may hold more. */
  older?: string
  /**
   * With no line: `none` when the read reached the log's end (the Store has no
   * such call), `notRecent` when it stopped first (none among the calls read so far).
   */
  empty?: 'none' | 'notRecent'
}

type ActivityLine = { at: number, tag?: string, argv: readonly string[] }
type ActivityPage<L> = { lines: L[], next?: string, has_more: boolean }

/**
 * The Activity tab's view of its pages: a page that holds no line but has more
 * (a scan stopped at its budget) never reads as "no calls yet".
 */
export function storeActivityView<L extends ActivityLine>(pages: readonly ActivityPage<L>[]): StoreActivityView<L> {
  const seen = new Set<string>()
  const lines: L[] = []
  for (const page of pages) {
    for (const line of page.lines) {
      const key = `${line.at}|${line.tag ?? ''}|${line.argv.join('\u0000')}`
      if (seen.has(key)) continue
      seen.add(key)
      lines.push(line)
    }
  }
  lines.sort((a, b) => b.at - a.at)
  const last = pages[pages.length - 1]
  const older = last?.has_more && last.next ? last.next : undefined
  return { lines, ...(older ? { older } : {}), ...(lines.length || !last ? {} : { empty: older ? 'notRecent' as const : 'none' as const }) }
}
