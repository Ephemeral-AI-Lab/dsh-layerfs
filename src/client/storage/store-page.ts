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

/** One part of a Store's Size in its Usage: the file's parts (fileParts) and its write-ahead log. */
export interface UsagePart { key: 'stored' | 'metadata' | 'free' | 'wal', bytes: number, share: number }

/** A Store's Usage: its Size and parts, its packed data, each project's saves' share of it and the rest. */
export interface StoreUsageView {
  /** LayerFS's `size`: the file with its write-ahead log (a PostgreSQL Store's schema). */
  size: number | null
  /** The parts that add up to `size` (a part LayerFS did not report is left out). */
  parts: UsagePart[]
  /** `stored_bytes`: every pack body, metadata packs included. */
  packed: number | null
  /** What each project's saves packed (its ledger's `stored`), largest first; null while not counted. */
  projects: { name: string, bytes: number | null }[]
  /** Packed data no save counts: Init imports and publications to main (LayerFS keeps no per-project figure for them); null when unknown. */
  rest: number | null
}

/**
 * The Usage tab's figures, all from one `store get --with stats` answer and
 * the projects' ledgers: the file's parts (fileParts) plus its write-ahead
 * log (`size - file_bytes`, a SQLite Store's only), so the parts add up to
 * the Size the page's head shows; then the packed data split between the
 * projects' saves and the rest.
 */
export function storeUsage(stats: StoreStats, projects: readonly StoreProject[] | null): StoreUsageView {
  const size = num(stats.size)
  const file = num(stats.file_bytes)
  const parts: Omit<UsagePart, 'share'>[] = [...(fileParts(stats) ?? [])].map(({ key, bytes }) => ({ key, bytes }))
  const wal = size !== null && file !== null && stats.engine !== 'postgresql' ? size - file : 0
  if (wal > 0) parts.push({ key: 'wal', bytes: wal })
  const shown = parts.filter((p) => p.bytes > 0)
  const sum = shown.reduce((a, p) => a + p.bytes, 0)
  const packed = num(stats.stored_bytes)
  const rows = (projects ?? []).map((p) => ({ name: p.name, bytes: p.totals && !p.partial ? p.totals.stored : null }))
    .sort((a, b) => (b.bytes ?? -1) - (a.bytes ?? -1) || a.name.localeCompare(b.name))
  const counted = rows.every((r) => r.bytes !== null) && projects !== null
  const saves = rows.reduce((a, r) => a + (r.bytes ?? 0), 0)
  return {
    size,
    parts: shown.map((p) => ({ ...p, share: sum > 0 ? p.bytes / sum : 0 })),
    packed,
    projects: rows,
    rest: packed !== null && counted ? Math.max(0, packed - saves) : null,
  }
}

/**
 * The share bar's parts: this project's saves as a part of the Store's packed
 * data (`pct`, one decimal), and the rest with how many other projects it
 * holds (`others`; 0: the rest is this project's own Init and publications,
 * which LayerFS counts for the Store only). Null when the Store's total is unknown.
 */
export function shareParts(saves: number, total: number | null, projects: number | null): { pct: number, rest: number, others: number } | null {
  if (!total || total <= 0) return null
  return { pct: Math.round(saves / total * 1000) / 10, rest: Math.max(0, total - saves), others: Math.max(0, (projects ?? 1) - 1) }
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
  /** The ledger's totals (ProjectStorageView): `commits` every Commit, `branches` every Branch listed (main included). */
  totals: { commits?: number, saves: number, merges: number, branches: number, savedBranches?: number, stored: number, metadata: number, commitLogical: number, canonical: number, publications?: number, init?: number } | null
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
  if (order === 'commits') return shown.sort((a, b) => (commitsOf(b.totals) ?? -1) - (commitsOf(a.totals) ?? -1) || byName(a, b))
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
    commits: projects.reduce((a, p) => a + (commitsOf(p.totals) ?? 0), 0),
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

/** One figure of a Store's History: counted, still being counted (`n` so far, when any), or not counted (LayerFS's refusal, when it gave one). */
export type HistoryFigure = { state: 'counted', n: number } | { state: 'counting', n: number | null } | { state: 'unknown', why: string | null }

/**
 * A Store's History (the page head): every Commit and every Branch of its
 * projects, summed over their ledgers. LayerFS answers no Commit or Branch
 * count (not `store get --with stats`, not `project stats`, not the lists),
 * so the host counts each project's Branches and Commits itself
 * (project-storage.ts). A project not counted yet never adds 0: while its
 * ledger is read the sum is `counting`, and when the read failed (a refusal,
 * the Store unreachable) it is `unknown`. Null until the projects answered.
 */
export function storeHistory(projects: readonly StoreProject[] | null | undefined): { commits: HistoryFigure, branches: HistoryFigure } | null {
  if (!projects) return null
  const sum = (of: (p: StoreProject) => number | null | undefined) => {
    const known = projects.filter((p) => p.totals !== null)
    return known.length ? known.reduce((a, p) => a + (of(p) ?? 0), 0) : null
  }
  const commits = sum((p) => commitsOf(p.totals)), branches = sum((p) => p.totals?.branches)
  const done = projects.filter((p) => p.totals === null || p.partial)
  if (!done.length) return { commits: { state: 'counted', n: commits ?? 0 }, branches: { state: 'counted', n: branches ?? 0 } }
  if (done.some(stillCounting)) return { commits: { state: 'counting', n: commits }, branches: { state: 'counting', n: branches } }
  const why = done.find((p) => p.error)?.error?.message ?? null
  return { commits: { state: 'unknown', why }, branches: { state: 'unknown', why } }
}

/** The keys {@link historyWords} speaks with (storage locale). */
export type HistoryWordKey = 'spCommitsTotal' | 'spCommitsTotalOne' | 'spCommitsCounting' | 'ssCommitsCountingNone' | 'ssCommitsUnknown'
  | 'ssProjectsOne' | 'ssProjectsN' | 'ssBranchesOne' | 'ssBranchesN' | 'ssBranchesUnknown' | 'ssHistoryCountingTip' | 'ssHistoryUnknownTip'

/**
 * The head's History line and its tip: "3 commits · 1 project · 26 Branches";
 * "12 commits so far" while counting; "— commits · 1 project · — Branches"
 * with LayerFS's refusal as the tip when they could not be counted. Before the
 * projects answered, only the project count (from the Store's record).
 */
export function historyWords(history: ReturnType<typeof storeHistory>, projectCount: number, t: (key: HistoryWordKey, vars?: Record<string, string>) => string): { text: string, tip: string | null, state: 'counted' | 'counting' | 'unknown' | null } {
  const projects = t(projectCount === 1 ? 'ssProjectsOne' : 'ssProjectsN', { n: String(projectCount) })
  if (!history) return { text: projects, tip: null, state: null }
  const n = (v: number) => v.toLocaleString()
  const c = history.commits, b = history.branches
  const commits = c.state === 'counted' ? t(c.n === 1 ? 'spCommitsTotalOne' : 'spCommitsTotal', { n: n(c.n) })
    : c.state === 'counting' ? (c.n !== null ? t('spCommitsCounting', { n: n(c.n) }) : t('ssCommitsCountingNone'))
    : t('ssCommitsUnknown')
  // a ledger lists its Branches before it walks them: the count is whole while its Commits are still counted
  const branches = b.state !== 'unknown' && b.n !== null ? t(b.n === 1 ? 'ssBranchesOne' : 'ssBranchesN', { n: n(b.n) }) : t('ssBranchesUnknown')
  const tip = c.state === 'counting' ? t('ssHistoryCountingTip') : c.state === 'unknown' ? t('ssHistoryUnknownTip', { why: c.why ? ` (${c.why})` : '' }) : null
  return { text: [commits, projects, branches].join(' · '), tip, state: c.state }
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
 * A project's Size, the same figure on every page (Home, the Store page, the
 * project page's head): the raw size of the files on main at its head
 * (`files.bytes`, from project.stats; `complete` false when the walk stopped
 * at its budget). Never the packed bytes its saves wrote: LayerFS keeps no
 * packed figure for what an Init or a publication wrote, so a project's packed
 * share is the Stats tab's, labelled there. Null when main was not read.
 */
export function projectRowSize(p: Pick<StoreProject, 'files'>): { bytes: number, complete: boolean } | null {
  const raw = p.files?.bytes
  return typeof raw === 'number' && Number.isFinite(raw) ? { bytes: raw, complete: p.files!.complete } : null
}

/** Every Commit of a project (`totals.commits`; a ledger before it counted saves only). */
export const commitsOf = (totals: StoreProject['totals']): number | null => (totals ? totals.commits ?? totals.saves : null)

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
 * (a scan stopped at its budget: only a CLI without `home log --store`/`--writes`
 * scans) never reads as "no calls yet".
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

/**
 * Why a machine cannot be detached from a PostgreSQL Store now: LayerFS
 * refuses while a Sandbox of the Store is recorded on it. Null when it can.
 * One sentence for one Sandbox and for several, naming the action that
 * clears it (Delete Sandbox), as every place showing a Detach says it.
 */
export function detachBlocked(sandboxes: number, machine: string, t: (key: 'rowDetachBusyOne' | 'rowDetachBusyN', vars: { n: number, machine: string }) => string): string | null {
  if (sandboxes <= 0) return null
  return t(sandboxes === 1 ? 'rowDetachBusyOne' : 'rowDetachBusyN', { n: sandboxes, machine })
}

/**
 * The Sandboxes made from a Store's machine row that are not yet the
 * Store's (no Workspace of it): each with its listed state, or none while
 * its create runs. One already listed as the Store's (`holders`) leaves.
 */
export function newSandboxRows(made: readonly { name: string }[], holders: readonly string[], listed: readonly { name: string, state?: string | null }[]): { name: string, state: string | null }[] {
  return made.filter((m) => !holders.includes(m.name)).map((m) => {
    const row = listed.find((b) => b.name === m.name)
    return { name: m.name, state: row?.state && row.state !== 'gone' ? row.state : null }
  }).filter((m, i, all) => all.findIndex((x) => x.name === m.name) === i)
}
