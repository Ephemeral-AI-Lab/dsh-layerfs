/**
 * A machine whose worker is of another LayerFS build than dsh's CLI (one
 * root, one build: LayerFS #1131, dsh-layerfs #92), as both faces word it.
 *
 * LayerFS's refusal of a call that reached such a worker (`route::guest::hello`
 * `Hello::mismatch`, kept by `other_build`) is `Unavailable` with no `fix`
 * (review F5) and, in the long form (`--detail`), a `detail` naming both sides
 * of the worker hello: `worker` (what runs) and `expected` (what this CLI
 * deploys), each `{ protocol, bundle }` with the sealed bundle's hash (null for
 * a worker run from no sealed bundle). A live probe (`machine get --with live`)
 * of such a machine records it `broken` with reason `outdated` and names the
 * worker's side in `live.worker`. Keyed on these fields, never on LayerFS's
 * words. The one repair is a person's Start with this build (`machine start`
 * with dsh's CLI), which replaces the worker and closes the machine's
 * Sandboxes; dsh never runs it on its own.
 */

/** One side of a worker hello: the protocol it speaks and the hash of the sealed bundle it runs from. */
export interface WorkerSide {
  readonly protocol: number | string | null
  readonly bundle: string | null
}

const isSide = (v: unknown): v is WorkerSide =>
  !!v && typeof v === 'object' && !Array.isArray(v) && 'protocol' in v && 'bundle' in v

/** The two sides LayerFS's other-build refusal names in its `detail`, or null when `detail` is not that refusal's. */
export function otherBuildSides(detail: unknown): { worker: WorkerSide, expected: WorkerSide } | null {
  const d = detail as { worker?: unknown, expected?: unknown } | null
  if (!d || typeof d !== 'object' || !isSide(d.worker) || !isSide(d.expected)) return null
  return { worker: d.worker, expected: d.expected }
}

/**
 * The build a worker side names, as LayerFS's refusal shows it (`build_word`):
 * the first 12 characters of its bundle hash, else `protocol N` for a worker
 * run from no sealed bundle; null when nothing is known.
 */
export function buildWord(side: { protocol?: number | string | null, bundle?: string | null } | null | undefined): string | null {
  if (!side) return null
  if (typeof side.bundle === 'string' && side.bundle) return side.bundle.slice(0, 12)
  if (side.protocol != null && side.protocol !== '') return `protocol ${side.protocol}`
  return null
}

/** A commit as dsh shows a build's: its first 10 characters. */
export const shortCommit = (commit: string | null | undefined): string | null =>
  typeof commit === 'string' && commit ? commit.slice(0, 10) : null

/** The failure a session or a Sandbox create carries for a machine of another build (`machine_other_build`). */
export interface OtherBuild {
  readonly machine: string
  /** The worker's build ({@link buildWord}), null when unknown. */
  readonly worker: string | null
  /** dsh's CLI's build ({@link buildWord} of what it deploys), null when unknown. */
  readonly expected: string | null
  /** Sandboxes on the machine that Start with this build closes; null when unknown. */
  readonly sandboxes: number | null
}

/** "the 3 Sandboxes on it" / "the Sandbox on it" / "any Sandbox on it (none now)" / "the Sandboxes on it". */
function closes(n: number | null): string {
  if (n === null) return 'the Sandboxes on it'
  if (n === 0) return 'any Sandbox on it (none now)'
  return n === 1 ? 'the Sandbox on it' : `the ${n} Sandboxes on it`
}

/**
 * The refusal's sentence (host side, English; the pages word it from the
 * failure's fields in their own locale): both builds and the fix, a person's
 * Start with this build on the Machines page, and what it closes.
 */
export function otherBuildMessage(b: OtherBuild): string {
  const worker = b.worker ? `LayerFS build ${b.worker}` : 'another LayerFS build'
  const cli = b.expected ? ` (dsh's CLI is build ${b.expected})` : ''
  return `Machine ${b.machine} runs ${worker}, not the build of dsh's CLI${cli}. `
    + `Start it with this build on Machines › ${b.machine} › Start with this build: that replaces its worker and closes ${closes(b.sandboxes)}. `
    + 'dsh does not do this on its own.'
}
