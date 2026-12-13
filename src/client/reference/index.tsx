/**
 * LayerFS projects in the composer's `@` menu (docs/specs/sessions-bind-by-use.md §4),
 * through DSH's public trigger registry (`ctx.inputTriggers`). The source itself
 * is `project-source.ts`; this file wires it to the catalog op, the copy and the
 * host events that change the catalog, and shows a sent `@<store>/<project>` in
 * the transcript as a project (a `ctx.uiConversation.userText` rule and its
 * `conversation.user.text.node` renderer) instead of as DSH's file chip.
 */
import type { ReactNode } from 'react'
import type { LayerfsApi } from '../api.ts'
import { LayerfsGlyph } from '../overview/glyph.tsx'
import { locales, NS, type ReferenceKey } from './locale.ts'
import { createProjectSource, PROJECT_TEXT_ID, projectKeys, projectTextRule, type ReferenceProjectRow } from './project-source.ts'
import css from './reference.module.css'

/** The menu row glyph: the LayerFS mark in the menu's icon color. */
function ProjectGlyph({ size, className }: { size?: number | undefined, className?: string | undefined }): ReactNode {
  return <LayerfsGlyph mono size={size ?? 16} className={className} />
}

/** A sent project reference: display only (the project's pages are a navigation the reference does not own). */
function ProjectReference({ node, raw }: { node: { data: { project: string } }, raw: string }): ReactNode {
  return (
    <span className={css.chip} title={raw} data-layerfs-project={node.data.project}>
      <LayerfsGlyph mono className={css.icon} />{node.data.project}
    </span>
  )
}

/** Host events after which the catalog may hold other projects (invalidation.ts lists the same). */
const CATALOG_EVENTS = ['projects', 'projects-changed', 'storage', 'storage-changed', 'layerfs-workspaces-changed', 'connection']

export function registerProjectReference(ctx: any, api: LayerfsApi): void {
  ctx.effect(() => ctx.locale.register(NS, locales), 'dsh-layerfs: reference locale')
  const t = ctx.locale.bind(NS) as (key: ReferenceKey, vars?: Record<string, string | number>) => string

  // The sent-text rule follows the catalog: a changed key set registers a new
  // rule, which publishes a new rule revision, so open transcripts re-read.
  let keys = new Set<string>()
  let ruleOwner: ((keys: ReadonlySet<string>) => void) | null = null
  const onCatalog = (rows: readonly ReferenceProjectRow[]) => {
    const next = projectKeys(rows)
    if (next.size === keys.size && [...next].every((k) => keys.has(k))) return
    keys = next
    ruleOwner?.(keys)
  }

  const source = createProjectSource({
    load: async () => (await api.op<{ rows: ReferenceProjectRow[] }>('projects.catalog', undefined, { share: true })).rows ?? [],
    t,
    icon: ProjectGlyph,
    onCatalog,
  })
  ctx.effect(() => {
    const offs = CATALOG_EVENTS.map((type) => api.onEvent(type, () => source.invalidate()))
    return () => { for (const off of offs) off() }
  }, 'dsh-layerfs: reference catalog events')

  // Only when DSH's trigger pipeline is loaded; without it, plain text naming still works.
  ctx.inject(['inputTriggers'], (scope: any) => {
    scope.effect(() => scope.inputTriggers.registerSource(source), 'dsh-layerfs: @ project source')
  })

  ctx.inject(['uiConversation'], (scope: any) => {
    scope.effect(() => {
      let dispose: (() => void) | null = null
      const register = (next: ReadonlySet<string>) => {
        dispose?.()
        dispose = scope.uiConversation.userText.register(projectTextRule(next))
      }
      ruleOwner = register
      register(keys)
      // Sessions on screen before any composer warmed: read the catalog once for their text.
      source.warm()
      return () => { ruleOwner = null; dispose?.(); dispose = null }
    }, 'dsh-layerfs: project user-text rule')
  })
  ctx.effect(() => ctx.slots.inject('conversation.user.text.node', () => ctx.slots.register({
    name: 'conversation.user.text.node', key: PROJECT_TEXT_ID, priority: 100,
  }, ProjectReference)), 'dsh-layerfs: project user-text node')
}
