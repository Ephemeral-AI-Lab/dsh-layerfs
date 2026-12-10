/**
 * The header search's result list (DSH's Workspaces search, metadata part):
 * one flat list of matching project conversations in place of the project
 * tree. Choosing one opens it and clears the search. An archived result is
 * greyed and offers Unarchive, as in DSH: pressing it explains that it opens
 * after Unarchive, without clearing the query. A refusal stays here.
 */
import { useState, useSyncExternalStore, type ReactNode } from 'react'
import clsx from 'clsx'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ListT } from './list-locale.ts'
import { searchSessions, SEARCH_LIMIT } from './search.ts'
import type { SidebarData } from './ProjectList.tsx'
import type { SessionRowServices } from './session-actions.tsx'
import css from './list.module.css'

const NO_LIST: NonNullable<SessionRowServices['pinSource']> = { getSnapshot: () => ({}), subscribe: () => () => {} }

export function SearchResults({ query, data, t, selected, services, onOpened }: {
  query: string, data: SidebarData, t: ListT, selected?: string | undefined, services?: SessionRowServices | undefined, onOpened: () => void
}): ReactNode {
  const [note, setNote] = useState<{ kind: 'info' | 'error', message: string } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const list = services?.pinSource ?? NO_LIST
  const archivedIds = useSyncExternalStore(list.subscribe.bind(list), () => list.getSnapshot().archivedSessionIds)
  if (!data.recent) return <div className={css.notice}>{t('loading')}</div>
  const hits = searchSessions(query, data.recent, data.titles, data.projectName, archivedIds)
  const run = (sessionId: string, work: () => Promise<unknown>, done: () => void) => {
    if (busy) return
    setBusy(sessionId); setNote(null)
    void work().then(done, (e: unknown) => setNote({ kind: 'error', message: String((e as Error)?.message ?? e) })).finally(() => setBusy(null))
  }
  return <div className={css.tree} data-layerfs-search-results="">
    {note ? <div className={clsx(css.notice, note.kind === 'error' && css.error)} role={note.kind === 'error' ? 'alert' : 'status'}>{note.message}</div> : null}
    {hits.length ? <ul className={css.sessions} aria-label={t('searchSessions')}>
      {hits.map((hit) => {
        const title = hit.title || t('untitled')
        return <li key={hit.sessionId} className={clsx(css.sessionItem, css.searchItem)} data-archived={hit.archived || undefined}>
          <button type="button" className={css.session} data-selected={selected === hit.sessionId || undefined} data-search-result={hit.sessionId}
            aria-disabled={hit.archived || undefined} aria-busy={busy === hit.sessionId || undefined}
            aria-description={hit.archived ? t('archivedCannotOpen') : undefined} title={`${title} · ${hit.projectName}`}
            onClick={() => hit.archived
              ? setNote({ kind: 'info', message: t('archivedCannotOpen') })
              : run(hit.sessionId, () => data.open(hit.sessionId, hit.project), () => { onOpened(); data.reload() })}>
            <span className={css.slot} aria-hidden="true" />
            <span className={css.title}>{title}</span>
            <span className={css.searchMeta}>{hit.archived ? t('archivedResult') : hit.projectName}</span>
          </button>
          {hit.archived && services?.unarchive ? <Button className={css.searchAction} variant="ghost" size="sm" disabled={busy === hit.sessionId}
            aria-label={`${t('unarchiveSession')} ${title}`} data-unarchive-session={hit.sessionId}
            onClick={() => run(hit.sessionId, () => services.unarchive!(hit.sessionId), data.reload)}>{t('unarchiveSession')}</Button> : null}
        </li>
      })}
    </ul> : <div className={css.notice} role="status">{t('noMatches')}</div>}
    {hits.length >= SEARCH_LIMIT ? <div className={css.notice}>{t('searchLimit', { n: SEARCH_LIMIT })}</div> : null}
  </div>
}
