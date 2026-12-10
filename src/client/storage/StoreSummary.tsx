/**
 * A Store page's sections under its head (Store page design, 2026-12-11):
 * the facts strip (Size, History, Health in one card), the Projects table
 * (where each is open, its last change), and two columns: Machine (where the
 * Store lives, Move to…, the Sandboxes using it; a PostgreSQL Store's server)
 * and Activity (its newest calls from the call log, All in Logs).
 */
import { useMemo, type ReactNode } from 'react'
import { Button, IconChevronRightOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import type { LayerfsApi } from '../api.ts'
import { bytes } from '../files/format.ts'
import { openLogs } from '../logs/request.ts'
import { operationWords } from '../logs/format.ts'
import { MachineGlyph } from '../machines/icons.tsx'
import type { AvailableView, MachineSandbox } from '../machines/model.ts'
import { sandboxRuns } from '../machines/stats.ts'
import { Card, StateChip } from '../ui/index.tsx'
import { LayerfsGlyph } from '../overview/glyph.tsx'
import ptCss from './ProjectTable.module.css'
import { useQuery } from '../ui/use-query.ts'
import type { LogsListAnswer } from '../../shared/logs.ts'
import { mountsOfProject, type ProjectMount } from './HomeCards.tsx'
import type { StorageT } from './locale.ts'
import { formatWords, storeStateWords, storeTone } from './model.ts'
import { commitTotal, fileParts, type StoreProject, type StoreStats } from './store-page.ts'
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

const PART = { stored: 'ssPartData', metadata: 'spPartMetadata', free: 'spPartFree' } as const

/** Size, History and Health in one card, split by hairlines. */
export function StoreFacts({ s, stats, unread, projects, t, check }: {
  s: StoreRow, stats: StoreStats | undefined, unread: boolean, projects: readonly StoreProject[] | undefined, t: StorageT, check: ReactNode
}): ReactNode {
  const stored = typeof stats?.stored_bytes === 'number' ? stats.stored_bytes : null
  const parts = fileParts(stats)?.filter((p) => p.bytes > 0) ?? []
  const commits = projects ? commitTotal(projects).commits : null
  const branches = projects?.reduce((a, p) => a + (p.totals?.branches ?? 0), 0) ?? null
  const count = s.projectsCount ?? s.projects.length
  const fw = formatWords(s.format, t)
  return (
    <Card className={css.ssStrip} data-store-facts={s.name}>
      <div className={css.ssCol} data-ss="size">
        <span className={css.ssLabel}>{t('ssSize')}</span>
        <strong className={css.ssValue}>{stored != null ? bytes(stored) : unread ? t('ssNotRead') : '—'}</strong>
        {parts.length ? <span className={css.ssBar} aria-hidden="true">{parts.map((p) => <i key={p.key} data-part={p.key} style={{ flexGrow: Math.max(p.share, 0.02) }} />)}</span> : null}
        {parts.length ? <span className={css.ssSub}>{parts.map((p) => `${t(PART[p.key])} ${bytes(p.bytes)}`).join(' · ')}</span> : null}
      </div>
      <div className={css.ssCol} data-ss="history">
        <span className={css.ssLabel}>{t('ssHistory')}</span>
        <strong className={css.ssValue}>{commits != null ? t(commits === 1 ? 'spCommitsTotalOne' : 'spCommitsTotal', { n: commits.toLocaleString() }) : '—'}</strong>
        <span className={css.ssSub}>{[
          t(count === 1 ? 'ssProjectsOne' : 'ssProjectsN', { n: String(count) }),
          branches != null ? t(branches === 1 ? 'ssBranchesOne' : 'ssBranchesN', { n: branches.toLocaleString() }) : null,
        ].filter(Boolean).join(' · ')}</span>
      </div>
      <div className={css.ssCol} data-ss="health">
        <span className={css.ssLabel}>{t('spHealthTitle')}</span>
        <span><StateChip tone={storeTone(s.state, s.blockedBy)} dot label={storeStateWords(s.state, t)} /></span>
        {fw ? <span className={css.ssSub}>{`${t('factFormat')} ${fw}`}</span> : null}
        <span className={css.ssCheck}>{check}</span>
      </div>
    </Card>
  )
}

/** The Store's projects: name and Branches, where it is open, its last change, its size. */
export function StoreProjectRows({ s, projects, mounts, t, now, onOpen }: {
  s: StoreRow, projects: readonly StoreProject[] | undefined, mounts: Map<string, ProjectMount[]>, t: StorageT, now: number, onOpen: (id: TabId) => void
}): ReactNode {
  const rows = s.projects.map((name) => ({ name, p: projects?.find((x) => x.name === name) }))
  return (
    <div className={css.spTable} role="table" aria-label={t('tabProjects')} data-store-projects={s.name}>
      <div className={css.spHead} role="row">
        <span role="columnheader">{t('ssColName')}</span><span role="columnheader">{t('ssColOpenIn')}</span>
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
                <button type="button" className={css.ssLink} onClick={() => onOpen(`project:${s.name}/${name}` as TabId)}>{name}</button>
                {branches != null ? <span className={css.ssSub}>{t(branches === 1 ? 'ssBranchesOne' : 'ssBranchesN', { n: String(branches) })}</span> : null}
              </span>
            </span>
            <span role="cell">
              {first ? (
                <button type="button" className={ptCss.runningPill} onClick={() => onOpen(`sandbox:${first.sandbox.machine ?? ''}/${first.sandbox.name}` as TabId)} data-store-open-in={first.sandbox.name}>
                  <i aria-hidden="true" />{t('ssOpenIn', { ws: first.name, sandbox: first.sandbox.name })}{open.length > 1 ? ` +${open.length - 1}` : ''}
                </button>
              ) : <span className={css.ssSub}>{t('ssNoWorkspace')}</span>}
            </span>
            <span role="cell" className={css.ssSub}>{last}</span>
            <span role="cell">{p?.totals ? bytes(p.totals.stored) : '—'}</span>
            <button type="button" className={css.spGo} aria-label={t('openStore', { name })} onClick={() => onOpen(`project:${s.name}/${name}` as TabId)}>
              <IconChevronRightOutlineRegular size={14} />
            </button>
          </div>
        )
      })}
    </div>
  )
}

/** Where the Store lives: its machine, Move to…, the Sandboxes using it. A PostgreSQL Store: its server. */
export function StoreMachine({ s, fleet, mounts, t, onOpen, onMove, onOpenMachine }: {
  s: StoreRow, fleet: AvailableView | null, mounts: Map<string, ProjectMount[]>, t: StorageT
  onOpen: (id: TabId) => void, onMove: () => void, onOpenMachine: (name: string) => void
}): ReactNode {
  const pg = s.kind === 'postgresql'
  const m = !pg && s.machine ? fleet?.machines.find((x) => x.name === s.machine) : undefined
  const free = m ? fleet?.live?.[m.name]?.freeDisk : null
  const using = new Map<string, { b: MachineSandbox, ws: string[] }>()
  for (const list of mounts.values()) for (const x of list) {
    const at = using.get(x.sandbox.name)
    if (at) at.ws.push(x.name); else using.set(x.sandbox.name, { b: x.sandbox, ws: [x.name] })
  }
  return (
    <Card className={css.ssPanel} data-store-machine={s.machine ?? ''}>
      <h3 className={css.ssPanelTitle}>{pg ? t('factServer') : t('ssMachine')}</h3>
      {pg ? (
        <span className={css.ssMono}>{s.postgresql?.target ?? '—'}</span>
      ) : (
        <div className={css.ssMachineRow}>
          <span className={css.ssTile}><MachineGlyph platform={m?.platform ?? 'docker'} size={18} /></span>
          <span className={css.ssMachineText}>
            {s.machine ? <button type="button" className={css.ssLink} onClick={() => onOpenMachine(s.machine!)}>{s.machine}</button> : '—'}
            <span className={css.ssSub}>{[m?.platform, m?.state, free != null ? t('ssFree', { size: bytes(free) }) : null].filter(Boolean).join(' · ')}</span>
          </span>
          <Button variant="outline" size="sm" onClick={onMove} data-store-move>{t('ssMoveTo')}</Button>
        </div>
      )}
      <hr className={css.ssRule} />
      {using.size ? (
        <ul className={css.ssList}>
          {[...using.values()].map(({ b, ws }) => (
            <li key={b.name}>
              <span className={css.ssSub}>{t('ssUsedBy')} </span>
              <button type="button" className={css.ssLink} onClick={() => onOpen(`sandbox:${b.machine ?? ''}/${b.name}` as TabId)} data-store-used-by={b.name}>{b.name}</button>
              <span className={css.ssSub}> · {t(ws.length === 1 ? 'ssWorkspacesOne' : 'ssWorkspacesN', { n: String(ws.length) })}</span>
            </li>
          ))}
        </ul>
      ) : <span className={css.ssSub}>{t('spInUseNone')}</span>}
    </Card>
  )
}

/** The newest calls on this Store from the call log, in plain words, and All in Logs (filtered to it). */
export function StoreActivity({ api, s, t, now, tick }: { api: LayerfsApi, s: StoreRow, t: StorageT, now: number, tick: number }): ReactNode {
  const read = useQuery(() => api.op<LogsListAnswer>('logs.list', { project: `${s.name}/`, writes: true, limit: 5 }), [api, s.name], { refresh: [tick], cache: `store-activity:${s.name}` })
  const lines = useMemo(() => [...(read.data?.lines ?? [])].sort((a, b) => b.at - a.at).slice(0, 5), [read.data])
  return (
    <Card className={css.ssPanel} data-store-activity={s.name}>
      <div className={css.ssPanelHead}>
        <h3 className={css.ssPanelTitle}>{t('ssActivity')}</h3>
        <button type="button" className={css.ssLink} onClick={() => openLogs(api, { project: `${s.name}/` })} data-store-all-logs>{t('ssAllInLogs')}</button>
      </div>
      {lines.length ? (
        <ul className={css.ssList}>
          {lines.map((l, i) => (
            <li key={`${l.at}-${i}`} className={css.ssActivityRow}>
              <span>{operationWords(l.argv)}{l.outcome !== 'ok' ? <span className={css.ssBad}> · {l.outcome}</span> : null}</span>
              <span className={css.ssSub}>{relative(l.at, now)}</span>
            </li>
          ))}
        </ul>
      ) : <span className={css.ssSub}>{read.data ? t('ssNoActivity') : read.error ? t('ssNotRead') : '…'}</span>}
    </Card>
  )
}
