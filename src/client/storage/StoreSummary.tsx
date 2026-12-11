/**
 * A Store page's parts, in the machine page's shape (Store page, 2026-12-11):
 * the head row's facts (Size, History, Health), then the tabs' panels:
 * Projects (where each is open, its last change, its size), Usage (what fills
 * the Store and what each project's saves packed) and Activity (the calls
 * that wrote it, All in Logs); Machines is StoreMachines.tsx.
 *
 * One meaning per figure, the same source on every page:
 * - a Store's Size is LayerFS's `size`: the file with its write-ahead log (a
 *   PostgreSQL Store's schema), as the Store list, the Move dialog and Stats show it;
 * - its packed data (`stored_bytes`) and the rest of the file show only in Usage, labelled;
 * - a project's Size is the raw size of main's files (projectRowSize), its
 *   Commits every Commit (Init and publications too), its Branches every Branch.
 */
import { useMemo, useState, type ReactNode } from 'react'
import { IconChevronRightOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import type { LayerfsApi } from '../api.ts'
import { bytes } from '../files/format.ts'
import { openLogs } from '../logs/request.ts'
import { operationWords } from '../logs/format.ts'
import type { MachineSandbox } from '../machines/model.ts'
import { sandboxRuns } from '../machines/stats.ts'
import { LayerfsGlyph } from '../overview/glyph.tsx'
import { StateChip } from '../ui/index.tsx'
import { useQuery } from '../ui/use-query.ts'
import type { LogsListAnswer } from '../../shared/logs.ts'
import { mountsOfProject, type ProjectMount } from './HomeCards.tsx'
import type { StorageT } from './locale.ts'
import { formatWords } from './model.ts'
import { fileParts, historyWords, projectRowSize, storeActivityView, storeHistory, storeUsage, type StoreProject, type StoreStats } from './store-page.ts'
import type { TabId } from './tabs.ts'
import type { StoreRow } from './types.ts'
import css from './Storage.module.css'

/** The page's language, for relative times. */
export const pageLang = (): string => (typeof document !== 'undefined' && document.documentElement.lang) || 'en'

/** "now", "5 min ago", "3 hr ago", "2 days ago" in the interface language. */
export function relative(at: number | null | undefined, now: number, lang: string = pageLang()): string {
  if (at == null) return '—'
  const ms = at < 1e12 ? at * 1000 : at
  const s = Math.round((ms - now) / 1000)
  const f = new Intl.RelativeTimeFormat(lang, { numeric: 'auto', style: 'short' })
  const a = Math.abs(s)
  return a < 45 ? f.format(0, 'second') : a < 3600 ? f.format(Math.round(s / 60), 'minute') : a < 86400 ? f.format(Math.round(s / 3600), 'hour') : f.format(Math.round(s / 86400), 'day')
}

/** Every Workspace mounting one of the Store's projects now, by project. */
export function storeMounts(s: StoreRow, stores: readonly StoreRow[], sandboxes: readonly MachineSandbox[] | null): Map<string, ProjectMount[]> {
  const out = new Map<string, ProjectMount[]>()
  for (const name of s.projects) out.set(name, mountsOfProject(sandboxes ?? [], stores, s.name, name, sandboxRuns))
  return out
}

export const dotOf = (tone: string): 'done' | 'error' | 'warning' | 'ongoing' | 'idle' =>
  tone === 'success' ? 'done' : tone === 'danger' ? 'error' : tone === 'warning' ? 'warning' : tone === 'info' ? 'ongoing' : 'idle'

const PART = { stored: 'suPartContent', metadata: 'spPartMetadata', free: 'spPartFree', wal: 'suPartWal' } as const

/**
 * The head row's facts, as the machine page shows CPU, memory and disk:
 * Size (the Store's `size`, with what fills its file), History (storeHistory: every
 * Commit and Branch, "—" with a tip when not counted, never 0), Health (the format and Check integrity).
 */
export function StoreMetrics({ s, stats, unread, projects, t, free, onCheck }: {
  s: StoreRow, stats: StoreStats | undefined, unread: boolean, projects: readonly StoreProject[] | undefined, t: StorageT, free: number | null, onCheck: () => void
}): ReactNode {
  const size = typeof stats?.size === 'number' ? stats.size : null
  const parts = fileParts(stats)?.filter((p) => p.bytes > 0) ?? []
  const fw = formatWords(s.format, t)
  // never 0 for what was not counted: "— commits" with LayerFS's refusal as the tip, "so far" while counting
  const history = historyWords(storeHistory(projects), s.projectsCount ?? s.projects.length, t)
  return (
    <span className={css.stMetrics} data-store-facts={s.name}>
      <span className={css.stMetric} data-ss="size" title={parts.map((p) => `${t(PART[p.key])} ${bytes(p.bytes)}`).join(' · ') || undefined}>
        <span className={css.stLabel}>{t('ssSize')}</span>
        {parts.length ? <span className={css.ssBar} aria-hidden="true">{parts.map((p) => <i key={p.key} data-part={p.key} style={{ flexGrow: Math.max(p.share, 0.02) }} />)}</span> : null}
        <span data-store-size>{size != null ? bytes(size) : unread ? t('ssNotRead') : '—'}</span>
      </span>
      {free != null ? (
        <span className={css.stMetric} data-ss="free"><span className={css.stLabel}>{t('ssDisk')}</span><span>{t('ssFree', { size: bytes(free) })}</span></span>
      ) : null}
      <span className={css.stMetric} data-ss="history" data-history={history.state ?? undefined} title={history.tip ?? undefined} aria-busy={history.state === 'counting' || undefined}>
        <span className={css.stLabel}>{t('ssHistory')}</span>
        <span>{history.text}</span>
      </span>
      <span className={css.stMetric} data-ss="health">
        <span className={css.stLabel}>{t('spHealthTitle')}</span>
        {fw ? <span>{`${t('factFormat')} ${fw}`}</span> : null}
        <button type="button" className={css.stCheck} onClick={onCheck} data-store-check>{t('ssCheckIntegrity')}</button>
      </span>
    </span>
  )
}

/**
 * The Usage tab: the Store's Size and what fills it (packed data, metadata,
 * free pages, the write-ahead log), then the packed data by what wrote it:
 * each project's saves (their Commits' own counters), and the rest that
 * LayerFS counts for the Store only (Init imports and publications to main).
 */
export function StoreUsage({ s, stats, unread, projects, t }: { s: StoreRow, stats: StoreStats | undefined, unread: boolean, projects: readonly StoreProject[] | undefined, t: StorageT }): ReactNode {
  if (!stats) return <p className={css.stEmpty}>{unread ? t('ssNotRead') : '…'}</p>
  const u = storeUsage(stats, projects ?? null)
  return (
    <div className={css.suPanel} data-store-usage={s.name}>
      <section className={css.suSection} aria-label={t('ssSize')}>
        <div className={css.suHead}><h3>{t('ssSize')}</h3><strong>{u.size != null ? bytes(u.size) : '—'}</strong></div>
        {u.parts.length ? (
          <>
            <span className={css.suBar} aria-hidden="true">{u.parts.map((p) => <i key={p.key} data-part={p.key} style={{ flexGrow: Math.max(p.share, 0.01) }} />)}</span>
            <ul className={css.suLegend}>
              {u.parts.map((p) => <li key={p.key} data-part={p.key}><i aria-hidden="true" /><span>{t(PART[p.key])}</span><b>{bytes(p.bytes)}</b></li>)}
            </ul>
          </>
        ) : null}
      </section>
      {u.packed != null ? (
        <section className={css.suSection} aria-label={t('suPacked')}>
          <div className={css.suHead}><h3>{t('suPacked')}</h3><strong>{bytes(u.packed)}</strong></div>
          <ul className={css.suRows}>
            {u.projects.map((p) => <li key={p.name}><span>{t('suSavesOf', { name: p.name })}</span><b>{p.bytes != null ? bytes(p.bytes) : '…'}</b></li>)}
            {u.rest != null ? <li data-usage-rest><span>{t('suRest')}</span><b>{bytes(u.rest)}</b></li> : null}
          </ul>
        </section>
      ) : null}
    </div>
  )
}

/** The Store's projects: name and Branches, where it is open, its last change, its size. */
export function StoreProjectRows({ s, projects, mounts, t, now, onOpen }: {
  s: StoreRow, projects: readonly StoreProject[] | undefined, mounts: Map<string, ProjectMount[]>, t: StorageT, now: number, onOpen: (id: TabId) => void
}): ReactNode {
  const rows = s.projects.map((name) => ({ name, p: projects?.find((x) => x.name === name) }))
  const anyOpen = rows.some(({ name }) => (mounts.get(name)?.length ?? 0) > 0)
  return (
    <div className={css.spTable} role="table" aria-label={t('tabProjects')} data-store-projects={s.name} data-open={anyOpen ? undefined : 'none'}>
      <div className={css.spHead} role="row">
        <span role="columnheader">{t('ssColName')}</span>{anyOpen ? <span role="columnheader">{t('ssColOpenIn')}</span> : null}
        <span role="columnheader">{t('ssColLastChange')}</span><span role="columnheader">{t('ssSize')}</span><span aria-hidden="true" />
      </div>
      {rows.map(({ name, p }) => {
        const open = mounts.get(name) ?? []
        const first = open[0]
        const branches = p?.totals?.branches
        const last = p?.last?.time != null ? t('ssChanged', { when: relative(p.last.time, now) })
          : p?.created != null ? t('ssCreatedWhen', { when: relative(p.created, now) }) : '—'
        return (
          <div key={name} className={css.spRow} role="row" data-store-project={name}>
            <span role="cell" className={css.spIdent}>
              <span className={css.spMark} aria-hidden="true"><LayerfsGlyph size={20} /></span>
              <span className={css.spName}>
                {/* one line (design spec 2026-12-11): its Branches are the name's tip */}
                <button type="button" className={css.ssLink} title={branches != null ? t(branches === 1 ? 'ssBranchesOne' : 'ssBranchesN', { n: String(branches) }) : undefined} onClick={() => onOpen(`project:${s.name}/${name}` as TabId)}>{name}</button>
              </span>
            </span>
            {anyOpen ? <span role="cell" className={css.spOpen}>
              {first ? (
                <StateChip tone="success" fill dot onClick={() => onOpen(`sandbox:${first.sandbox.machine ?? ''}/${first.sandbox.name}` as TabId)} data-store-open-in={first.sandbox.name}
                  label={`${t('ssOpenIn', { ws: first.name, sandbox: first.sandbox.name })}${open.length > 1 ? ` +${open.length - 1}` : ''}`} />
              ) : null}
            </span> : null}
            <span role="cell" className={`${css.ssSub} ${css.spLast}`}>{last}</span>
            <span role="cell" className={css.spNum} title={t('ovSizeFilesTitle')}>{((z) => (z ? `${bytes(z.bytes)}${z.complete ? '' : '+'}` : '—'))(p ? projectRowSize(p) : null)}</span>
            <button type="button" className={css.spGo} aria-label={t('ssOpenProject', { name })} onClick={() => onOpen(`project:${s.name}/${name}` as TabId)}>
              <IconChevronRightOutlineRegular size={14} />
            </button>
          </div>
        )
      })}
    </div>
  )
}

/**
 * The newest calls that wrote this Store, from the call log, in plain words:
 * LayerFS's `home log --store S --writes` (removed projects' calls included),
 * one native page per read, so the tab is never a partial scan.
 */
export function StoreActivity({ api, s, t, now, tick }: { api: LayerfsApi, s: StoreRow, t: StorageT, now: number, tick: number }): ReactNode {
  const args = useMemo(() => ({ store: s.name, writes: true, limit: ACTIVITY_PAGE }), [s.name])
  const read = useQuery(() => api.op<LogsListAnswer>('logs.list', args), [api, args], { refresh: [tick], cache: `store-activity:${s.name}` })
  /** Pages read through "Show older", after the newest page (reset when the Store changes). */
  const [older, setOlder] = useState<{ store: string, pages: LogsListAnswer[] }>({ store: s.name, pages: [] })
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [olderError, setOlderError] = useState(false)
  const olderPages = older.store === s.name ? older.pages : []
  const view = useMemo(() => storeActivityView(read.data ? [read.data, ...olderPages] : []), [read.data, olderPages])
  const showOlder = async (cursor: string) => {
    setLoadingOlder(true)
    setOlderError(false)
    try {
      const page = await api.op<LogsListAnswer>('logs.list', { ...args, cursor })
      setOlder((o) => ({ store: s.name, pages: [...(o.store === s.name ? o.pages : []), page] }))
    } catch { setOlderError(true) } finally { setLoadingOlder(false) }
  }
  const more = view.older
    ? <button type="button" className={css.stTabLink} disabled={loadingOlder} aria-busy={loadingOlder} onClick={() => { void showOlder(view.older!) }} data-store-activity-older>{olderError ? t('ssNotRead') : t('ssShowOlder')}</button>
    : null
  if (!view.lines.length) {
    const said = !read.data ? (read.error ? t('ssNotRead') : '…') : view.empty === 'notRecent' ? t('ssNoRecentActivity') : t('ssNoActivity')
    return <div className={css.stEmpty}><span>{said}</span>{more}</div>
  }
  return (
    <>
      <ul className={css.stList} data-store-activity={s.name}>
        {view.lines.map((l, i) => (
          <li key={`${l.at}-${i}`} className={css.stRow}>
            <span className={css.stRowMain}>
              <span>{operationWords(l.argv)}{l.outcome !== 'ok' ? <span className={css.ssBad}> · {l.outcome}</span> : null}</span>
              {l.caller ? <span className={css.ssSub}>{l.caller}</span> : null}
            </span>
            <span className={css.ssSub}>{relative(l.at, now)}</span>
          </li>
        ))}
      </ul>
      {more ? <div className={css.stMore}>{more}</div> : null}
    </>
  )
}

/** Calls the Activity tab reads at a time. */
const ACTIVITY_PAGE = 20

/** All in Logs: the Logs page filtered to this Store. */
export function AllInLogs({ api, s, t }: { api: LayerfsApi, s: StoreRow, t: StorageT }): ReactNode {
  return <button type="button" className={css.stTabLink} onClick={() => openLogs(api, { project: `${s.name}/` })} data-store-all-logs>{t('ssAllInLogs')}</button>
}
