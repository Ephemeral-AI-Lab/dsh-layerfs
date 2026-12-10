/**
 * A Store's Projects tab: a summary line, search and Add project over the
 * shared project table (ProjectTable.tsx ProjectGrid), the same one Home ›
 * Projects shows, without the Store column. Its headings sort (Last session
 * first, held still while sessions run); a row's size has a thin bar for its share of this Store; a row
 * opens to its sessions or Workspaces, and its name opens the project page.
 */
import { PageSearch } from '../ui/PageSearch.tsx'
import { useState, type ReactNode } from 'react'
import { IconPlusOutlineRegular, IconSearchOutlineRegular, Input } from '@deepseek-ai/dsh-client-ui-primitives'
import { bytes } from '../files/format.ts'
import type { AvailableView, MachineSandbox } from '../machines/model.ts'
import { sandboxRuns } from '../machines/stats.ts'
import type { LayerfsApi } from '../api.ts'
import { Card, ExplainedButton } from '../ui/index.tsx'
import type { StorageT } from './locale.ts'
import type { TabId } from './tabs.ts'
import type { StoreRow } from './types.ts'
import { mountsOfProject } from './HomeCards.tsx'
import { ProjectGrid, placeholderProject, type OpenWorkspace, useSessionLists, useSessionOrder } from './ProjectTable.tsx'
import { commitTotal, commitTotalWords, orderProjects, type ProjectOrder, type StoreProject } from './store-page.ts'
import css from './StorePage.module.css'

export interface StoreProjectsProps {
  api: LayerfsApi
  /** A row's Workspace chip opens that Workspace (StoragePage passes it). */
  onOpenWorkspace?: OpenWorkspace | undefined
  store: { name: string, kind: string, state?: string | null }
  /** The Store's project names (store.get), drawn while the ledgers are read. */
  names: readonly string[]
  projects: readonly StoreProject[] | undefined
  /** The Store's stored bytes (store.stats): a row's bar is its share of them. */
  stored: number | null
  /** The Store could not be read (its stats were refused): no Commit total is claimed. */
  unread?: boolean | undefined
  /** Every Store, to tell a bare project name in a Workspace's record apart (HomeCards mountsOfProject). */
  stores: readonly StoreRow[]
  fleet: AvailableView | null
  t: StorageT
  now: number
  tick: number
  canAdd: boolean
  addDisabledReason?: string | null | undefined
  onAdd: () => void
  /** Open a page by its id (the project, a Sandbox). */
  onOpen: (id: TabId) => void
}

export function StoreProjects({ api, store, names, projects, stored, unread = false, stores, fleet, t, now, tick, canAdd, addDisabledReason, onAdd, onOpen, onOpenWorkspace }: StoreProjectsProps): ReactNode {
  const [query, setQuery] = useState('')
  const [order, setOrder] = useState<ProjectOrder>('session')
  // Until the host answers, a row per name with no figures.
  const rows: readonly StoreProject[] = projects ?? names.map(placeholderProject)
  const keys = names.map((n) => `${store.name}/${n}`)
  const sessions = useSessionLists(api, keys)
  const frozen = useSessionOrder(`store:${store.name}`, keys, sessions, order === 'session', tick)
  // Last session: the held order (rows never move while sessions run), the rest by recency until it exists
  const shown = order === 'session'
    ? byFrozen(orderProjects(rows, 'recent', query), frozen, (p) => `${store.name}/${p.name}`)
    : orderProjects(rows, order, query)
  const sandboxes: readonly MachineSandbox[] = fleet?.sandboxes ?? []
  const mountsOf = (name: string) => mountsOfProject(sandboxes, stores, store.name, name, sandboxRuns)
  const runningAll = names.reduce((a, n) => a + mountsOf(n).filter((m) => sandboxRuns(m.sandbox)).length, 0)
  const commits = commitTotal(rows)
  const summary = [
    unread && !commits.commits ? t('spCommitsUnread')
      : projects ? t(commitTotalWords(commits).key, { n: commitTotalWords(commits).n }) : null,
    stored && stored > 0 ? bytes(stored) : null,
    runningAll ? t('spRunningN', { n: String(runningAll) }) : null,
  ].filter(Boolean).join(' · ')
  const place = (machine: string | null | undefined) => machine ?? '?'
  return (
    <div className={css.stack}>
      <div className={css.toolbar}>
        <span className={css.muted}>{summary}</span>
        <span className={css.spacer} />
        {rows.length > 4 ? (
          <PageSearch>
            <Input className={css.search} icon={<IconSearchOutlineRegular size={13} />} placeholder={t('searchProjects')} aria-label={t('searchProjects')}
              value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape' && query) { e.preventDefault(); setQuery('') } }} />
          </PageSearch>
        ) : null}
        <ExplainedButton variant="primary" size="sm" icon={<IconPlusOutlineRegular size={12} />} disabled={!canAdd || !!addDisabledReason} disabledReason={addDisabledReason ?? undefined} onClick={onAdd}>{t('addProject')}</ExplainedButton>
      </div>
      {shown.length ? (
        <ProjectGrid api={api} t={t} now={now} label={t('tabProjects')} showStore={false} order={order} onOrder={setOrder} fleet={fleet} place={place} tick={tick} onOpen={onOpen}
          onOpenWorkspace={onOpenWorkspace}
          rows={shown.map((p) => ({
            key: `${store.name}/${p.name}`,
            store,
            p,
            mounts: mountsOf(p.name),
            share: stored && p.totals ? Math.min(1, p.totals.stored / stored) : null,
            // the same size answer as Home's row, so the two pages never disagree (verification pass 2026-12-11: "—" here, 257 B on Home)
            sizeRoute: { alone: rows.length === 1 },
            sessions: sessions.lists.get(`${store.name}/${p.name}`) ?? null,
          }))} />
      ) : <Card className={css.panel}><p className={css.muted}>{query ? t('noMatchingProjects') : t('noProjects')}</p></Card>}
    </div>
  )
}

/** `rows` in a held key order; rows the order does not know (new since) keep their place after it. Null: as given. */
function byFrozen<T>(rows: readonly T[], frozen: readonly string[] | null, keyOf: (row: T) => string): T[] {
  if (!frozen) return [...rows]
  const rank = new Map(frozen.map((k, i) => [k, i]))
  const of = (row: T) => rank.get(keyOf(row)) ?? Number.MAX_SAFE_INTEGER
  return rows.map((row, at) => ({ row, at })).sort((a, b) => of(a.row) - of(b.row) || a.at - b.at).map(({ row }) => row)
}
