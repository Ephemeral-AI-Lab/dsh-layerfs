/**
 * The project page's Sessions tab: the DSH sessions that used this project
 * (bound by use, docs/specs/sessions-bind-by-use.md §5), from the same
 * `sessions.list` read (`useProjectSessions`: cached
 * per project, reread on `layerfs-session` events coalesced, what is on
 * screen kept while it rereads). A row: its title, its state (Active while
 * DSH runs it, Interrupted, In Store, else Idle), the Branch it last wrote
 * here and its latest call on this project; running sessions first, then by
 * that call, newest first (project-sessions.ts). A row
 * opens its session (`sessions.open`). New session starts an ordinary DSH
 * session with a draft naming the project. A Store that is broken or blocked
 * lists its sessions but neither opens nor starts one (owner Q-R3).
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Button, IconPlusOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import type { LayerfsApi } from '../api.ts'
import { ago, when } from '../files/format.ts'
import { EmptyState } from '../files/States.tsx'
import type { Translate } from '../files/types.ts'
import { useProjectSessions } from '../projects/hooks.ts'
import { formatSessionFailure } from '../projects/session-failure.ts'
import { Card, LoadError, Loading, Refusal, Section, StateChip } from '../ui/index.tsx'
import { StatusDot } from '../ui/StatusDot.tsx'
import type { StorageT } from './locale.ts'
import { refusalLabels } from './parts.tsx'
import { countedSessions } from './project-list.ts'
import { newSessionPrompt, sessionLook, sessionsRunningFirst } from './project-sessions.ts'
import { sessionsBlockedWhy, sessionsUnavailable } from './model.ts'
import { useNewSession, useNow, useRunningSessions } from './hooks.ts'
import type { StoreRow } from './types.ts'
import { BrandLine, HarnessSessionLabel } from '../ui/HarnessBrand.tsx'
import { harnessBrandOfSession } from '../../shared/harness-brand.ts'
import css from './Storage.module.css'

/** The New session button (the page header, this tab's header, its empty state). */
export function NewSessionButton({ api, t, project, store, variant = 'outline', fresh }: {
  api: LayerfsApi, t: StorageT, project: string, store?: StoreRow | undefined
  variant?: 'primary' | 'outline'
  /** A shared starter, so the page's buttons show one busy state. */
  fresh?: ReturnType<typeof useNewSession> | undefined
}): ReactNode {
  const own = useNewSession(api)
  const start = fresh ?? own
  const down = sessionsUnavailable(store)
  return (
    <Button variant={variant} size="sm" data-new-session={project} disabled={down || start.busy}
      title={down ? sessionsBlockedWhy(store, t) : t('sessionsNewTitle')}
      icon={start.busy ? <StatusDot state="ongoing" size={13} /> : <IconPlusOutlineRegular size={13} />}
      onClick={() => start.start(newSessionPrompt(project, t))}>{t('sessionsNew')}</Button>
  )
}

export function ProjectSessions({ api, t, project, tick, store }: {
  api: LayerfsApi, t: StorageT, project: string, tick: number, store?: StoreRow | undefined
}): ReactNode {
  const tt = t as Translate
  const read = useProjectSessions(api, project, true)
  // the page's Refresh reads again (the first draw already read)
  const first = useRef(tick)
  const { reload } = read
  useEffect(() => { if (tick !== first.current) reload() }, [tick])
  const isRunning = useRunningSessions(api)
  // a draft (opened, nothing sent) is not one of its sessions: the Home row counts the same
  const sessions = useMemo(() => sessionsRunningFirst(countedSessions(read.sessions), isRunning), [read.sessions, isRunning])
  const fresh = useNewSession(api)
  const now = useNow(30_000)
  const down = sessionsUnavailable(store)
  const [failed, setFailed] = useState<unknown>(undefined)
  const open = (sessionId: string) => {
    if (down) return
    setFailed(undefined)
    void api.op('sessions.open', { sessionId, project }).catch(setFailed)
  }
  const onKey = (e: KeyboardEvent<HTMLTableRowElement>, sessionId: string) => {
    if (e.target !== e.currentTarget) return
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(sessionId) }
  }
  const create = <NewSessionButton api={api} t={t} project={project} store={store} fresh={fresh} variant={sessions.length ? 'outline' : 'primary'} />
  if (read.error && !read.loaded) return <LoadError title={t('sessionsFailed')} error={read.error} labels={refusalLabels(t)} retryLabel={t('retry')} onRetry={read.reload} />
  if (!read.loaded) return <Loading label={t('ptReadingSessions')} />
  return (
    <Section title={t('sessions')} count={String(sessions.length)} actions={sessions.length ? create : undefined}>
      <div className={css.harnessBrand}><BrandLine t={t} /></div>
      {failed !== undefined ? <Refusal error={failed} labels={refusalLabels(t)} /> : null}
      {fresh.failed ? <Refusal error={new Error(fresh.failed)} labels={refusalLabels(t)} /> : null}
      {sessions.length === 0 ? (
        <Card data-project-sessions={project}><EmptyState title={t('sessionsNone')} action={create}>{t('sessionsNoneBody')}</EmptyState></Card>
      ) : (
        <Card className={css.tableCard} data-project-sessions={project}>
          <table className={css.table}>
            <thead>
              <tr>
                <th>{t('colSession')}</th>
                <th>{t('colState')}</th>
                <th className={css.wide} title={t('colBranchTitle')}>{t('colBranch')}</th>
                <th className={css.num} title={t('colLastCallTitle')}>{t('colLastCall')}</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((x) => {
                const look = sessionLook(x, isRunning)
                const fail = look.kind === 'interrupted' ? formatSessionFailure(x.failure, x.error, t, store?.name ?? project.slice(0, project.indexOf('/')), undefined, store?.kind) : null
                const title = x.title || t('ptUntitled')
                const brand = harnessBrandOfSession(x)
                return (
                  <tr key={x.sessionId} data-session={x.sessionId} data-session-state={look.kind}
                    className={down ? undefined : css.rowLink} tabIndex={down ? undefined : 0} role={down ? undefined : 'link'}
                    aria-label={down ? undefined : `${t('sessionsOpen')} ${title}`}
                    title={down ? t('ovSessionBlocked') : fail?.message ?? x.error ?? undefined}
                    onClick={() => open(x.sessionId)} onKeyDown={(e) => onKey(e, x.sessionId)}>
                    <td data-card-title data-label={t('colSession')}>
                      <span className={css.rowTitle}>{title}</span>
                      <HarnessSessionLabel brand={brand} t={t} className={css.sessionHarness} />
                    </td>
                    <td data-label={t('colState')}>
                      <StateChip tone={look.tone ?? 'neutral'} dot={look.kind === 'running'} label={t(look.words)} />
                    </td>
                    <td data-label={t('colBranch')} className={css.wide}>{x.branch ? <code className={css.mono}>{x.branch}</code> : <span className={css.muted}>—</span>}</td>
                    <td data-label={t('colLastCall')} className={`${css.num} ${css.muted}`} title={x.updatedAt ? when(x.updatedAt) : undefined}>{x.updatedAt ? ago(x.updatedAt, now, tt) : '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </Card>
      )}
    </Section>
  )
}
