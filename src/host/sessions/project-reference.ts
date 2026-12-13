/**
 * What an `@` project reference adds to a turn (docs/specs/sessions-bind-by-use.md §4).
 *
 * The composer's `@` menu inserts a project chip; its codec sends the
 * canonical mention `@[<store>/<project>](layerfs-project:<store>/<project>)`
 * (src/shared/project-reference.ts). On DSH's public `agent/pre-step`
 * waterfall (the seam `dsh-session-reference` uses for `dsh-session:` mentions)
 * this listener rewrites each mention in a direct user message to readable
 * `@<store>/<project>` and places one context message right after it: the
 * project's name, Store (engine), machine, a few Branches and how to work in
 * it. The message's source kind is this plugin's own (`MessageSourceMap` is
 * merge-extensible), so DSH's transcript shows it as a one-line notice.
 *
 * Nothing binds here. Binding stays by use: a project joins the session when
 * an agent call uses it (§2.1); the old message-mention binding stays removed.
 */
import type { Context } from '@deepseek-ai/cordis'
import { parseProjectMentions } from '../../shared/project-reference.ts'
import type { CatalogProject } from './catalog.ts'

/** This producer's message source kind. */
export const PROJECT_REFERENCE_KIND = 'layerfs-project-reference'

declare module '@deepseek-ai/dsh-llm' {
  interface MessageSourceMap {
    'layerfs-project-reference': {
      kind: 'layerfs-project-reference'
      form: 'notice'
      summary: string
      /** The referenced `<store>/<project>` keys, in first-mention order. */
      projects: string[]
    }
  }
}

/** At most this many projects are described per message (more are named only). */
export const MAX_PROJECTS = 8
/** At most this many Branch names are listed per project. */
export const MAX_BRANCHES = 8
/** A Branch read slower than this is left out of the block rather than holding the turn. */
export const BRANCH_READ_MS = 4000
/** DSH's bound for a `notice` summary (`CONTEXT_SUMMARY_MAX_CHARS`). */
const SUMMARY_MAX = 120

/** Branches that are plumbing, not work: project identity and session store markers. */
const PLUMBING = /^dsh\.(?:project|session)\./

/** What the block says about one referenced project. */
export interface ReferencedProject {
  key: string
  /** The catalog row; undefined when the catalog does not list the key. */
  row?: Pick<CatalogProject, 'store' | 'kind' | 'machine' | 'catalogState'>
  /** Branch names as listed; null when they could not be read in time. */
  branches?: readonly string[] | null
}

const ENGINES: Record<string, string> = { sqlite: 'SQLite', postgresql: 'PostgreSQL' }

/** One project's line. */
function projectLine(p: ReferencedProject): string {
  if (!p.row) return `- \`${p.key}\`: not in this app's LayerFS catalog (removed, on a Store this app does not connect, or misnamed).`
  const store = p.key.split('/')[0]
  const engine = p.row.kind ? ` (${ENGINES[p.row.kind] ?? p.row.kind})` : ''
  const parts = [`Store \`${p.row.store || store}\`${engine}`]
  if (p.row.machine) parts.push(`machine \`${p.row.machine}\``)
  let line = `- \`${p.key}\`: ${parts.join(', ')}`
  if (p.row.catalogState === 'unavailable' || p.row.catalogState === 'identity-mismatch') line += '; its Store is not reachable now'
  const branches = (p.branches ?? []).filter((b) => !PLUMBING.test(b))
  if (branches.length) {
    const sorted = [...branches].sort((a, b) => (a === 'main' ? -1 : b === 'main' ? 1 : 0))
    const shown = sorted.slice(0, MAX_BRANCHES).map((b) => `\`${b}\``).join(', ')
    line += `; Branches: ${shown}${sorted.length > MAX_BRANCHES ? ` (+${sorted.length - MAX_BRANCHES} more)` : ''}`
  }
  return `${line}.`
}

/**
 * The context block for one message's references.
 * @param projects - the referenced projects, in first-mention order.
 */
export function renderProjectContext(projects: readonly ReferencedProject[], more = 0): string {
  return [
    '## LayerFS project reference',
    `The person referenced ${projects.length + more === 1 ? 'this LayerFS project' : 'these LayerFS projects'} in the message above. A reference binds nothing: a project joins this conversation only when your own \`"$DSH_LAYERFS_CLI"\` calls use it.`,
    '',
    ...projects.map(projectLine),
    ...(more > 0 ? [`- and ${more} more referenced project${more === 1 ? '' : 's'}, named in the message.`] : []),
    '',
    'Work in a project with `"$DSH_LAYERFS_CLI"` in bash (or `$DSH_LAYERFS_SDK`), never a bare `layerfs`; read LayerFS\'s skill `develop-in-layerfs` first (its `references/cli.md` lists the calls).',
  ].join('\n')
}

/** The notice's one-line summary. */
export function projectSummary(keys: readonly string[]): string {
  const text = `${keys.length === 1 ? 'LayerFS project' : 'LayerFS projects'} ${keys.join(', ')}`
  return text.length <= SUMMARY_MAX ? text : `${text.slice(0, SUMMARY_MAX - 1)}…`
}

/** Message helpers from `@deepseek-ai/dsh-llm`, passed in for tests. */
export interface MessageKit {
  createUserMessage: (input: { content: any[], source: any }) => any
  freezeMessage: (message: any) => any
}

export interface ProjectReferenceDeps {
  /** The project catalog (`projects.catalog`'s rows). */
  catalog: () => Promise<readonly CatalogProject[]>
  /** One project's Branch names; may reject. */
  branches: (key: string, signal?: AbortSignal) => Promise<readonly string[]>
  kit: () => Promise<MessageKit>
}

/** Settle within `ms`, else null (a slow or failed read is left out). */
async function within<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([promise.catch(() => null), new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), ms) })])
  } finally { clearTimeout(timer) }
}

/**
 * Rewrite the project mentions in direct user messages and place each
 * message's context right after it. Messages without a mention pass as they are.
 * @param messages - the step's admitted messages.
 * @param deps - catalog and Branch reads, message helpers.
 * @param signal - the turn's cancellation.
 */
export async function expandProjectReferences(messages: readonly any[], deps: ProjectReferenceDeps, signal?: AbortSignal): Promise<any[]> {
  if (!messages.some(hasMention)) return [...messages]
  const kit = await deps.kit()
  let catalog: Promise<readonly CatalogProject[]> | null = null
  const rows = () => (catalog ??= deps.catalog().catch(() => []))
  const out: any[] = []
  for (const message of messages) {
    if (!hasMention(message)) { out.push(message); continue }
    const keys: string[] = []
    const content = message.content.map((block: any) => {
      if (block?.type !== 'text') return block
      const parsed = parseProjectMentions(block.text)
      for (const key of parsed.projects) if (!keys.includes(key)) keys.push(key)
      return { ...block, text: parsed.text }
    })
    if (!keys.length) { out.push(message); continue }
    signal?.throwIfAborted()
    const listed = await rows()
    const described = keys.slice(0, MAX_PROJECTS)
    const projects = await Promise.all(described.map(async (key): Promise<ReferencedProject> => {
      const row = listed.find((r) => r.key === key && r.catalogState !== 'removed')
      if (!row) return { key }
      const branches = await within(deps.branches(key, signal), BRANCH_READ_MS)
      return { key, row, branches }
    }))
    signal?.throwIfAborted()
    out.push(kit.freezeMessage({ ...message, content }))
    out.push(kit.createUserMessage({
      source: { kind: PROJECT_REFERENCE_KIND, form: 'notice', summary: projectSummary(keys), projects: keys },
      content: [{ type: 'text', text: renderProjectContext(projects, keys.length - described.length) }],
    }))
  }
  return out
}

function hasMention(message: any): boolean {
  return message?.source?.kind === 'user' && Array.isArray(message.content)
    && message.content.some((block: any) => block?.type === 'text' && typeof block.text === 'string' && block.text.includes('](layerfs-project:'))
}

/**
 * Listen on `agent/pre-step` for every agent. Registered without `prepend`, so
 * it runs inside DSH's session-reference listener; the two parse disjoint URI
 * schemes, so their order does not change either result.
 */
export function registerProjectReference(ctx: Context, deps: ProjectReferenceDeps): void {
  const log = ctx.logger('layerfs')
  ctx.on('agent/pre-step' as any, async ({ signal }: any, next: () => Promise<any>) => {
    const decision = await next()
    if (decision?.kind !== 'enter') return decision
    try {
      return { ...decision, messages: await expandProjectReferences(decision.messages, deps, signal) }
    } catch (error: any) {
      if (signal?.aborted) throw error
      // The reference is context, never a gate: a failure sends the message as written.
      log.warn('project reference: %s', error?.message ?? error)
      return decision
    }
  })
}
