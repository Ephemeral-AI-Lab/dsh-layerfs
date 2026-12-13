/**
 * A Store page's shared parts (the page's layout is StoreOverview.tsx): the
 * projects table (where each is open, its Branches, its last change, its
 * size) and the full Usage (what fills the Store and what each project's
 * saves packed), opened from the Usage card's Details.
 *
 * One meaning per figure, the same source on every page:
 * - a Store's Size is LayerFS's `size`: the file with its write-ahead log (a
 *   PostgreSQL Store's schema), as the Store list, the Move dialog and Stats show it;
 * - its packed data (`stored_bytes`) and the rest of the file show only in Usage, labelled;
 * - a project's Size is the packed bytes it holds in its Store (projectRowSize), its
 *   Commits every Commit (Init and publications too), its Branches every Branch.
 */
import type { ReactNode } from 'react'
import { IconChevronRightOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import { bytes } from '../files/format.ts'
import type { MachineSandbox } from '../machines/model.ts'
import { sandboxRuns } from '../machines/stats.ts'
import { LayerfsGlyph } from '../overview/glyph.tsx'
import { StateChip } from '../ui/index.tsx'
import { mountsOfProject, type ProjectMount } from './HomeCards.tsx'
import type { StorageT } from './locale.ts'
import { fileParts, projectRowSize, sizeText, storeUsage, type StoreProject, type StoreStats } from './store-page.ts'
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
  const text = a < 45 ? f.format(0, 'second') : a < 3600 ? f.format(Math.round(s / 60), 'minute') : a < 86400 ? f.format(Math.round(s / 3600), 'hour') : f.format(Math.round(s / 86400), 'day')
  // English's short style abbreviates with a dot ("5 min. ago"); every other "ago" on these pages has none
  return lang.startsWith('en') ? text.replace(/\.(?=\s|$)/g, '') : text
}

/** Every Workspace mounting one of the Store's projects now, by project. */
export function storeMounts(s: StoreRow, stores: readonly StoreRow[], sandboxes: readonly MachineSandbox[] | null): Map<string, ProjectMount[]> {
  const out = new Map<string, ProjectMount[]>()
  for (const name of s.projects) out.set(name, mountsOfProject(sandboxes ?? [], stores, s.name, name, sandboxRuns))
  return out
}


const PART = { stored: 'suPartContent', metadata: 'spPartMetadata', free: 'spPartFree', wal: 'suPartWal' } as const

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
export function StoreProjectRows({ s, names, projects, mounts, t, now, onOpen }: {
  s: StoreRow, /** The rows to show (filtered or the first few); every project by default. */ names?: readonly string[], projects: readonly StoreProject[] | undefined, mounts: Map<string, ProjectMount[]>, t: StorageT, now: number, onOpen: (id: TabId) => void
}): ReactNode {
  const rows = (names ?? s.projects).map((name) => ({ name, p: projects?.find((x) => x.name === name) }))
  const anyOpen = rows.some(({ name }) => (mounts.get(name)?.length ?? 0) > 0)
  return (
    <div className={css.spTable} role="table" aria-label={t('tabProjects')} data-store-projects={s.name} data-open={anyOpen ? undefined : 'none'}>
      <div className={css.spHead} role="row">
        <span role="columnheader">{t('ssColName')}</span>{anyOpen ? <span role="columnheader">{t('ssColOpenIn')}</span> : null}
        <span role="columnheader">{t('soBranches')}</span><span role="columnheader">{t('ssColLastChange')}</span><span role="columnheader">{t('ssSize')}</span><span aria-hidden="true" />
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
              <span className={css.spMark} aria-hidden="true"><LayerfsGlyph size={16} /></span>
              <span className={css.spName}>
                {/* one line (design spec 2026-12-11): its Branches are the name's tip */}
                <button type="button" className={css.ssLink} onClick={() => onOpen(`project:${s.name}/${name}` as TabId)}>{name}</button>
              </span>
            </span>
            {anyOpen ? <span role="cell" className={css.spOpen}>
              {first ? (
                <StateChip tone="success" fill dot onClick={() => onOpen(`sandbox:${first.sandbox.machine ?? ''}/${first.sandbox.name}` as TabId)} data-store-open-in={first.sandbox.name}
                  label={`${t('ssOpenIn', { ws: first.name, sandbox: first.sandbox.name })}${open.length > 1 ? ` +${open.length - 1}` : ''}`} />
              ) : null}
            </span> : null}
            <span role="cell" className={css.spNum} data-col="branches">{branches != null ? branches.toLocaleString() : '—'}</span>
            <span role="cell" className={`${css.ssSub} ${css.spLast}`}>{last}</span>
            {((z) => <span role="cell" className={css.spNum} title={t(z?.estimate ? 'ovSizeTitle' : 'ovSizeTitleAlone')}>{sizeText(z, bytes) ?? '—'}</span>)(p ? projectRowSize(p) : null)}
            <button type="button" className={css.spGo} aria-label={t('ssOpenProject', { name })} onClick={() => onOpen(`project:${s.name}/${name}` as TabId)}>
              <IconChevronRightOutlineRegular size={14} />
            </button>
          </div>
        )
      })}
    </div>
  )
}
