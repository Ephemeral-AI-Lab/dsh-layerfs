/**
 * The composer's `@` LayerFS project source (docs/specs/sessions-bind-by-use.md §4).
 *
 * Registered through DSH's public trigger registry
 * (`ctx.inputTriggers.registerSource`, @deepseek-ai/dsh-client-ui-input-trigger):
 * its rows join the `@` menu beside DSH's own file and session group. A pick
 * inserts a reference chip (`ReferenceInsert`); on send the source's codec
 * serializes it to the canonical mention (src/shared/project-reference.ts),
 * which the host turns into readable text plus one context message. Binding
 * stays by use: nothing here or on the host binds the project.
 *
 * Pure: the catalog read, the copy and the row icon are passed in, so the
 * candidate list, filter and insert payload are testable without a browser.
 */
import { formatProjectMention, isProjectKey, PROJECT_REFERENCE_SOURCE, readableProjectMention } from '../../shared/project-reference.ts'
import type { ReferenceKey } from './locale.ts'

/** The catalog row fields the source reads (`projects.catalog`). */
export interface ReferenceProjectRow {
  key: string
  name?: string
  store?: string
  kind?: string | null
  machine?: string | null
  catalogState?: string
}

/** One `@` menu row (DSH's `InputTriggerCandidate`, the fields this source fills). */
export interface ProjectCandidate {
  readonly name: string
  readonly description?: string
  readonly section?: string
  readonly value?: string
  readonly icon?: unknown
}

/** The insert a pick asks for (DSH's `ReferenceInsert`). */
export interface ProjectInsert {
  readonly source: string
  readonly ref: string
  readonly label: string
  readonly clipboardText: string
}

export type Translate = (key: ReferenceKey, vars?: Record<string, string | number>) => string

/** The most rows the source offers for one query. */
export const MAX_CANDIDATES = 50
/** How long a catalog answer serves the menu before the next open reads it again. */
export const CATALOG_KEEP_MS = 30_000

/** The row's secondary text: the Store's engine and its machine. */
export function projectDetail(row: ReferenceProjectRow, t: Translate): string {
  const engine = row.kind === 'sqlite' || row.kind === 'postgresql' ? t(row.kind) : (row.kind || t('engineUnknown'))
  const base = row.machine ? t('detail', { engine, machine: row.machine }) : t('detailNoMachine', { engine })
  return row.catalogState === 'unavailable' || row.catalogState === 'identity-mismatch' ? `${base} · ${t('unavailable')}` : base
}

/**
 * The menu rows for one query: projects whose `<store>/<project>` key contains
 * the query (case-insensitive), a project-name or key prefix first, then by key.
 * Removed projects and keys the mention form cannot carry are left out.
 * @param rows - the catalog.
 * @param query - the text after `@`.
 * @param t - the reference copy.
 * @param icon - the rows' glyph component, if any.
 */
export function projectCandidates(rows: readonly ReferenceProjectRow[], query: string, t: Translate, icon?: unknown): ProjectCandidate[] {
  const q = query.trim().toLowerCase()
  const seen = new Set<string>()
  const ranked: { row: ReferenceProjectRow, rank: number }[] = []
  for (const row of rows) {
    const key = row.key
    if (!key || seen.has(key) || row.catalogState === 'removed' || !isProjectKey(key)) continue
    const k = key.toLowerCase()
    const name = (row.name ?? key.split('/')[1]).toLowerCase()
    if (q && !k.includes(q)) continue
    seen.add(key)
    const rank = !q ? 0 : name.startsWith(q) || k.startsWith(q) ? 0 : 1
    ranked.push({ row, rank })
  }
  ranked.sort((a, b) => a.rank - b.rank || a.row.key.localeCompare(b.row.key))
  const section = t('section')
  return ranked.slice(0, MAX_CANDIDATES).map(({ row }) => ({
    name: row.key,
    description: projectDetail(row, t),
    section,
    value: row.key,
    ...(icon ? { icon } : {}),
  }))
}

/** The chip a picked project inserts. */
export function projectInsert(key: string): ProjectInsert {
  return { source: PROJECT_REFERENCE_SOURCE, ref: key, label: key, clipboardText: readableProjectMention(key) }
}

export interface ProjectSourceDeps {
  /** One catalog read (`projects.catalog`). */
  load: () => Promise<readonly ReferenceProjectRow[]>
  t: Translate
  icon?: unknown
  /** Each catalog answer as it lands (the sent-text rule follows it). */
  onCatalog?: (rows: readonly ReferenceProjectRow[]) => void
  /** Clock, for tests. */
  now?: () => number
}

/**
 * The `@` source object, shaped as DSH's `InputTriggerSource`: candidates from
 * a kept catalog (read once when a session's composer warms, again when a
 * project or Store changes or the answer is older than {@link CATALOG_KEEP_MS}),
 * a pick that inserts the chip, and the codec that sends it as a mention.
 */
export function createProjectSource(deps: ProjectSourceDeps) {
  const now = deps.now ?? Date.now
  let rows: readonly ReferenceProjectRow[] | null = null
  let readAt = 0
  let stale = false
  let reading: Promise<readonly ReferenceProjectRow[]> | null = null
  const read = (): Promise<readonly ReferenceProjectRow[]> => {
    if (reading) return reading
    const started = now()
    stale = false
    reading = deps.load().then((answer) => {
      rows = answer
      readAt = started
      deps.onCatalog?.(answer)
      return answer
    }).finally(() => { reading = null })
    return reading
  }
  const catalog = async (): Promise<readonly ReferenceProjectRow[]> => {
    if (rows && !stale && now() - readAt < CATALOG_KEEP_MS) return rows
    try {
      return await read()
    } catch (error) {
      // A failed refresh keeps the last answer on screen; with none, the group drops.
      if (rows) return rows
      throw error
    }
  }
  return {
    trigger: '@' as const,
    name: PROJECT_REFERENCE_SOURCE,
    /** After DSH's own file and session group. */
    order: 10,
    /** The rows carry their own section heading. */
    showGroupTitle: false,
    async candidates(_session: unknown, req: { query: string, quoted?: boolean, signal: AbortSignal }): Promise<readonly ProjectCandidate[]> {
      // An open quoted `@"…` token is a file path; a project key needs no quotes.
      if (req.quoted) return []
      const list = await catalog()
      if (req.signal.aborted) return []
      return projectCandidates(list, req.query, deps.t, deps.icon)
    },
    onPick({ candidate }: { candidate: ProjectCandidate }): { insert: ProjectInsert } | undefined {
      const key = candidate.value ?? candidate.name
      return isProjectKey(key) ? { insert: projectInsert(key) } : undefined
    },
    warm(): void { void catalog().catch(() => {}) },
    codec: {
      clipboardText: (ref: string) => readableProjectMention(ref),
      serialize: (ref: string) => Promise.resolve(formatProjectMention(ref)),
    },
    /** A project or Store changed: the next menu open reads the catalog again. */
    invalidate(): void { stale = true },
  }
}

export type ProjectSource = ReturnType<typeof createProjectSource>

/** The user-text node id of a sent project reference. */
export const PROJECT_TEXT_ID = 'layerfs-project'

/** One matched project reference in sent text (DSH's `UserTextNode` shape). */
export interface ProjectTextNode {
  readonly id: typeof PROJECT_TEXT_ID
  readonly start: number
  readonly end: number
  readonly data: { readonly project: string }
}

const AFTER = /[\s.,;:!?，。；：！？)]/u

/**
 * The sent-text rule (DSH's `UserTextRule`): `@<store>/<project>` for a project
 * the catalog lists, at a whitespace boundary, so the transcript shows it as a
 * LayerFS project rather than as a file path. Order 20: before DSH's file rule
 * (30) at the same start, after its session rule (10).
 * @param keys - the catalog's project keys; a new set is a new rule (re-registered).
 */
export function projectTextRule(keys: ReadonlySet<string>) {
  const sorted = [...keys].sort((a, b) => b.length - a.length)
  return {
    id: PROJECT_TEXT_ID,
    order: 20,
    match(text: string, from: number): ProjectTextNode | undefined {
      if (!sorted.length) return undefined
      for (let at = text.indexOf('@', from); at >= 0; at = text.indexOf('@', at + 1)) {
        if (at > 0 && !/\s/u.test(text[at - 1])) continue
        for (const key of sorted) {
          const end = at + 1 + key.length
          if (!text.startsWith(key, at + 1)) continue
          if (end < text.length && !AFTER.test(text[end])) continue
          return { id: PROJECT_TEXT_ID, start: at, end, data: { project: key } }
        }
      }
      return undefined
    },
  }
}

/** The keys a catalog answer names (removed projects left out), for {@link projectTextRule}. */
export function projectKeys(rows: readonly ReferenceProjectRow[]): Set<string> {
  return new Set(rows.filter((r) => r.catalogState !== 'removed' && isProjectKey(r.key)).map((r) => r.key))
}
