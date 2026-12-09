/**
 * A Store's Overview tab: a row of chips that sum it up (the machine or the
 * connection, its size on disk, projects and Commits, backups), a PostgreSQL
 * Store's connection, then its storage (what fills the database file), how
 * the Store grew, which projects wrote it beside the Sandboxes that hold it
 * now, and its details with removal at their foot. No activity feed:
 * a job in flight is the page's own panel; a problem is the page's notice.
 */
import { useContext, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Button, IconChevronRightOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import { enc, type LayerfsApi } from '../api.ts'
import { ago, bytes, when } from '../files/format.ts'
import type { Translate } from '../files/types.ts'
import { MachineGlyph, SandboxGlyph } from '../machines/icons.tsx'
import { useQuery } from '../ui/use-query.ts'
import { Card, DangerButton, Fact, Facts, FixAction, FixContext, resolveFix } from '../ui/index.tsx'
import type { StorageT } from './locale.ts'
import { backupChip, formatWords, namesUpgrade, overviewMachineHealth, pgStoreBytes } from './model.ts'
import { refusalLabels } from './parts.tsx'
import { Signal } from './Signal.tsx'
import { StatusDot } from '../ui/StatusDot.tsx'
import { PgConnectionCard } from './PgPanels.tsx'
import { overviewBackupHealth, storeBackups } from './store-backups.ts'
import { commitTotal, commitTotalWords, compressionOf, fileParts, growthRuns, hueOf, projectShares, storeUnread, type ObservationJournal, type StoreProject, type StoreStats, type StoreUnread } from './store-page.ts'
import { hostStatus, pgSummary, REACH_LABEL, type ReachStatus } from './store-rows.ts'
import type { StorageView, StoreRow } from './types.ts'
import css from './StorePage.module.css'
import storageCss from './Storage.module.css'

export interface StoreOverviewProps {
  store: StoreRow
  view: StorageView
  t: StorageT
  api: LayerfsApi
  now: number
  /** `store.stats` (the page reads it, as the Projects tab's shares need it too). */
  stats: StoreStats | undefined
  /** Why the last stats read was refused. */
  statsError: unknown
  projects: readonly StoreProject[] | undefined
  /** The running Sandboxes that hold this Store (store-page.ts runningSandboxesOf), by name. */
  running: readonly string[]
  /** Each running Sandbox's machine, when the machines list names it (its mark, and where it opens). */
  runningOn?: Readonly<Record<string, string | null | undefined>> | undefined
  /** Opens a Sandbox's page (this computer's environment: its machine's page). */
  onOpenSandbox?: ((name: string, machine: string) => void) | undefined
  machineState: string | null | undefined
  onTab: (tab: 'projects' | 'backups' | 'machines') => void
  onRemove: () => void
  /** The Upgrade dialog, when the runtime has store.upgrade and the Store's format names it (#804). */
  onUpgrade?: (() => void) | undefined
  /** A PostgreSQL Store's Check is running (this computer, then its machines). */
  checking?: boolean
  onEditConnection?: () => void
}

/** A chip's tone: green when all is well, red for a problem, grey for the rest (a stopped machine, no backup yet). */
type ChipTone = 'ok' | 'warning' | 'danger' | 'info' | 'neutral'
interface SummaryChip { key: string, tone: ChipTone, value?: string | undefined, text: string, title?: string | undefined, onOpen?: (() => void) | undefined }

const healthTone = (tone: ReachStatus['tone']): ChipTone => (tone === 'ok' ? 'ok' : tone === 'danger' ? 'danger' : tone === 'warning' ? 'warning' : 'info')
/** The built-in environment of this computer. */
const HOST_SANDBOX = 'host'
/** A project session's own Sandbox (`dsh-<id>`): listed after the named ones, by a short name. */
const isSessionSandbox = (name: string) => /^dsh-[0-9a-z]{12,}$/.test(name)
/** Sandboxes shown before a "+n" chip. */
const SANDBOX_CHIPS = 8

export function StoreOverview({ store: s, view, t, api, now, stats, statsError, projects, running, runningOn, onOpenSandbox, machineState, onTab, onRemove, onUpgrade, checking = false, onEditConnection }: StoreOverviewProps): ReactNode {
  const pg = s.kind === 'postgresql'
  // Each stats read is journaled by the host, so the journal is read again after one.
  const journal = useQuery(() => api.call<ObservationJournal>('GET', `/api/stores/${enc(s.name)}/observations`), [api, s.name], { refresh: [stats], cache: `store-observations:${s.name}` })
  // a Store whose read was refused (an older format, say) claims no counts
  const unread = stats ? null : storeUnread(statsError)
  const chips = summaryChips({ s, view, t, now, stats, statsError, projects, unread, machineState, checking, onTab })

  return (
    <div className={css.stack}>
      <ul className={css.chips} data-store-health aria-label={t('spHealthTitle')}>
        {chips.map((c) => {
          const body = (
            <>
              <i className={css.chipMark} aria-hidden="true" />
              {c.value ? <strong className={css.chipValue}>{c.value}</strong> : null}
              <span className={css.chipText}>{c.text}</span>
              {c.onOpen ? <IconChevronRightOutlineRegular size={12} className={css.chipGo} aria-hidden="true" /> : null}
            </>
          )
          return (
            <li key={c.key} data-tone={c.tone} data-chip={c.key}>
              {c.onOpen ? <button type="button" className={css.chipButton} title={c.title} onClick={c.onOpen}>{body}</button>
                : <span className={css.chipBody} title={c.title}>{body}</span>}
            </li>
          )
        })}
      </ul>

      {pg && onEditConnection ? <PgConnectionCard s={s} t={t} now={now} checking={checking} onEdit={onEditConnection} /> : null}
      <FileCard stats={stats} unread={unread} pg={pg} t={t} onRemove={onRemove} onUpgrade={view.upgrade && namesUpgrade(unread?.fix ?? s.format?.fix, s.name) ? onUpgrade : undefined} />
      {/* The host journals a read only when store.stats names the Store's identity
          (store_id, store_generation); a build without it records nothing, so no card. */}
      {growthRuns(journal.data).length ? <GrowthCard journal={journal.data} t={t} now={now} /> : null}
      <div className={css.overviewPair}>
        <WhoWroteCard projects={projects} stats={stats} unread={unread} pg={pg} t={t} onAll={() => onTab('projects')} />
        <InUseCard running={running} runningOn={runningOn} view={view} t={t} onOpen={onOpenSandbox} />
      </div>

      <Card className={css.panel} data-store-details>
        <header className={css.panelHead}><h2 className={css.panelTitle}>{t('storeFacts')}</h2></header>
        <div className={css.detailsFacts}>
          <Facts>
            {s.created != null ? <Fact label={t('factCreated')}>{when(s.created)}</Fact> : null}
            {!pg ? <Fact label={t('factFile')}>{s.size ? bytes(s.size.bytes) : null}</Fact> : null}
            {formatWords(s.format, t) ? <Fact label={t('factFormat')}>{formatWords(s.format, t)}</Fact> : null}
            {pg ? <Fact label={t('factServer')} mono>{s.postgresql?.target}</Fact> : null}
          </Facts>
        </div>
        <div className={css.detailsDanger}>
          <div className={css.detailsDangerText}>
            <p className={storageCss.dangerTitle}>{pg ? t('disconnectStoreTitle') : t('removeStoreTitle')}</p>
            <p className={storageCss.sectionNote}>{pg ? t('disconnectStoreBody') : t('removeStoreBody')}</p>
          </div>
          <DangerButton appearance="outline" size="sm" onClick={onRemove}>{pg ? t('disconnect') : t('remove')}</DangerButton>
        </div>
      </Card>
    </div>
  )
}

/**
 * The Overview's chips, in reading order: a Store that could not be read
 * first, then where it runs (a SQLite Store's machine; a PostgreSQL Store's
 * connection and machines), its size on disk (a SQLite file with its
 * write-ahead log), its projects and Commits, and its backups. Tones follow
 * the machine pages: a stopped machine and a missing backup stay grey.
 */
function summaryChips({ s, view, t, now, stats, statsError, projects, unread, machineState, checking, onTab }: {
  s: StoreRow, view: StorageView, t: StorageT, now: number, stats: StoreStats | undefined, statsError: unknown, projects: readonly StoreProject[] | undefined
  unread: StoreUnread | null, machineState: string | null | undefined, checking: boolean, onTab: StoreOverviewProps['onTab']
}): SummaryChip[] {
  const tt = t as Translate
  const pg = s.kind === 'postgresql'
  const out: SummaryChip[] = []
  if (unread) out.push({ key: 'store', tone: unread.outdated ? 'danger' : 'warning', text: unread.outdated ? t('spOutdated') : t('spUnread'), title: unread.message })
  if (pg) {
    const host = hostStatus(s, checking)
    out.push({ key: 'host', tone: healthTone(host.tone), text: `${t('spConnection')} · ${t(REACH_LABEL[host.key])}` })
    const sum = pgSummary(s, view)
    const n = String(sum.machines.length)
    out.push(!sum.machines.length ? { key: 'machines', tone: 'warning', text: t('rowNoMachinesBody'), onOpen: () => onTab('machines') }
      : sum.failed ? { key: 'machines', tone: 'danger', text: t('pgRowFailed', { n: sum.failed }), onOpen: () => onTab('machines') }
        : sum.stopped ? { key: 'machines', tone: 'info', text: t('pgRowStopped', { n: sum.stopped }), onOpen: () => onTab('machines') }
          : { key: 'machines', tone: 'ok', text: t('spMachinesOk', { n }), onOpen: () => onTab('machines') })
  } else {
    const mh = overviewMachineHealth(s, machineState)
    out.push({ key: 'machine', tone: mh.tone, text: t(mh.key, { machine: s.machine ?? '?' }) })
  }
  // size on disk: a SQLite Store's file with its write-ahead log (the gap to the database file is the log)
  const total = pg ? (stats?.file_bytes ?? pgStoreBytes(stats)) : s.size?.bytes ?? null
  if (total != null) {
    const file = !pg ? stats?.file_bytes ?? null : null
    const wal = file != null && total > file ? total - file : 0
    const stale = !pg && s.size?.stale && s.size.seen ? t('rowLastRead', { when: ago(s.size.seen, now, tt) }) : undefined
    out.push({
      key: 'size', tone: 'neutral', value: bytes(total), text: wal ? t('spOnDiskLog', { wal: bytes(wal) }) : t('spOnDisk'),
      title: [wal && file != null ? t('spOnDiskTitle', { file: bytes(file), wal: bytes(wal) }) : null, stale].filter(Boolean).join('\n') || undefined,
    })
  } else if (!stats && !statsError) out.push({ key: 'size', tone: 'neutral', text: t('spReading') })
  // projects and their Commits
  const count = s.projectsCount ?? s.projects.length
  const commits = projects ? commitTotal(projects) : null
  const commitWords = unread && (unread.outdated || !commits?.commits) ? t('spCommitsUnread')
    : commits ? t(commitTotalWords(commits).key, { n: commitTotalWords(commits).n }) : null
  out.push({ key: 'projects', tone: 'neutral', value: String(count), text: [t(count === 1 ? 'spChipProjectOne' : 'spChipProjects'), commitWords].filter(Boolean).join(' · '), onOpen: () => onTab('projects') })
  // backups: a PostgreSQL Store's are the server's own
  if (pg) out.push({ key: 'backup', tone: 'info', text: t('spPgBackups') })
  else {
    const backups = storeBackups(s, view.buckets)
    const bh = overviewBackupHealth(backups)
    const text = bh.kind === 'problem' ? backupChip(bh.state, t).label
      : bh.kind === 'none' ? t('noBackup')
      : bh.kind === 'store_changed' ? (bh.at !== null ? t('spBackupBehind', { ago: ago(bh.at, now, tt) }) : t('spBackupBehindUndated'))
      : bh.kind === 'bucket_changed' ? backupChip('bucket_changed', t).label
      : bh.kind === 'not_checked' ? backupChip('unknown', t).label
      : bh.kind === 'not_listed' ? backupChip(null, t).label
      : bh.at !== null ? t('spBackupOk', { ago: ago(bh.at, now, tt) }) : t('spBackupOkUndated')
    const bucket = bh.kind === 'store_changed' ? bh.bucket : backups[0]?.link.bucket
    out.push({ key: 'backup', tone: bh.tone, text, title: [bucket, bh.at !== null ? when(bh.at) : null].filter(Boolean).join(' · ') || undefined, onOpen: () => onTab('backups') })
  }
  return out
}

/**
 * A Store that could not be read: its word (Outdated for an older format,
 * else Not read) with LayerFS's sentence as the tip, and one action: an
 * outdated Store's fix (`store remove`, or `store disconnect` for a
 * PostgreSQL one) as the page's own Remove… or Disconnect…, else its fix
 * line where the page can run it. No nested error text on the card.
 */
export function StoreUnreadSignal({ unread, pg, t, onRemove, onUpgrade }: { unread: StoreUnread, pg: boolean, t: StorageT, onRemove?: (() => void) | undefined, onUpgrade?: (() => void) | undefined }): ReactNode {
  const fixes = useContext(FixContext)
  const resolved = unread.outdated ? null : resolveFix(fixes, unread.fix)
  const line = resolved?.line || null
  const fix = fixes ? resolved?.fix ?? null : null
  const word = unread.outdated ? t('spOutdated') : t('spUnread')
  // an outdated Store's fix: Upgrade… when it names store upgrade (#804), else the page's own Remove… or Disconnect…
  const action = unread.outdated && onUpgrade ? <Button variant="outline" size="sm" onClick={onUpgrade}>{t('upgradeStore')}</Button>
    : unread.outdated
    ? (onRemove ? <DangerButton appearance="outline" size="sm" onClick={onRemove}>{pg ? t('disconnect') : t('remove')}</DangerButton> : undefined)
    : fix && fixes && line ? <FixAction line={line} fix={fix} runner={fixes} labels={refusalLabels(t)} /> : undefined
  return (
    <span data-store-unread={unread.outdated ? 'outdated' : 'refused'}>
      <Signal state={unread.outdated ? 'error' : 'warning'} title={word} label={`${word}: ${unread.message}`}
        anchorText={<span className={css.unreadWord}><StatusDot state={unread.outdated ? 'error' : 'warning'} size={8} />{word}</span>}
        detail={<>{unread.message}{line && !fix ? <><br /><code>{fixes ? fixes.tip(line) : line}</code></> : null}</>}
        action={action} />
    </span>
  )
}

/** The database file's pages by part, and unique content over its packed bytes. */
function FileCard({ stats, unread, pg, t, onRemove, onUpgrade }: { stats: StoreStats | undefined, unread: StoreUnread | null, pg: boolean, t: StorageT, onRemove: () => void, onUpgrade?: (() => void) | undefined }): ReactNode {
  const [hovered, setHovered] = useState<string | null>(null)
  const barId = useId()
  const barRef = useRef<HTMLDivElement>(null)
  const styleRef = useRef<HTMLStyleElement>(null)
  const parts = fileParts(stats)
  const ratio = compressionOf(stats)
  const words: Record<string, string> = { stored: t('spPartStored'), metadata: t('spPartMetadata'), free: t('spPartFree') }
  const barParts = parts?.filter((p) => p.bytes > 0) ?? []
  const labelKey = barParts.map((p) => `${p.key}:${words[p.key]} ${Math.round(p.share * 100)}%`).join('|')
  useLayoutEffect(() => {
    const bar = barRef.current, styleEl = styleRef.current
    if (!bar || !styleEl) return
    const fontKey = () => {
      const cs = getComputedStyle(bar)
      return `${cs.fontFamily}|${cs.fontSize}`
    }
    const measure = () => {
      styleEl.textContent = ''
      const scope = `[data-bar="${CSS.escape(barId)}"]`
      const rules: string[] = []
      for (const seg of bar.children) {
        const part = (seg as HTMLElement).dataset.part
        const label = seg.firstElementChild as HTMLElement | null
        if (!part || !label) continue
        label.style.maxWidth = 'none'
        label.style.flexShrink = '0'
        const need = Math.max(label.scrollWidth, label.getBoundingClientRect().width)
        label.style.maxWidth = ''
        label.style.flexShrink = ''
        if (need > 0) rules.push(`@container (max-width: ${Math.max(0, need - 0.01).toFixed(2)}px){${scope} [data-part="${CSS.escape(part)}"]>span{display:none}}`)
      }
      styleEl.textContent = rules.join('\n')
    }
    let lastFont = fontKey()
    let lastWidth = bar.clientWidth
    measure()
    const onResize = () => {
      const nextFont = fontKey()
      const nextWidth = bar.clientWidth
      const revealed = lastWidth === 0 && nextWidth > 0
      lastWidth = nextWidth
      if (nextFont !== lastFont || revealed) { lastFont = nextFont; measure() }
    }
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(onResize) : null
    observer?.observe(bar)
    document.fonts?.addEventListener('loadingdone', measure)
    return () => {
      observer?.disconnect()
      document.fonts?.removeEventListener('loadingdone', measure)
    }
  }, [barId, labelKey])
  return (
    <Card className={css.panel} data-store-file>
      <header className={css.panelHead}>
        <h2 className={css.panelTitle}>{pg ? t('spFileTitlePg') : t('spFileTitle')}</h2>
        {stats?.file_bytes != null ? <span className={css.panelFigure} title={t('spDatabaseFile')}>{bytes(stats.file_bytes)}</span> : null}
        {ratio !== null ? <span className={css.packedChip}>{t('spRatio', { n: ratio >= 10 ? Math.round(ratio) : ratio.toFixed(1) })}</span> : null}
      </header>
      {parts ? (
        <>
          <style ref={styleRef} />
          <div ref={barRef} data-bar={barId} className={css.partsBar} role="img" aria-label={parts.map((p) => `${words[p.key]} ${bytes(p.bytes)} (${Math.round(p.share * 100)}%)`).join(', ')}>
            {barParts.map((p) => {
              const pct = Math.round(p.share * 100)
              return (
                <span
                  key={p.key}
                  className={css.partSeg}
                  data-part={p.key}
                  data-dim={hovered && hovered !== p.key ? '' : undefined}
                  style={{ width: `${(p.share * 100).toFixed(2)}%` }}
                  title={`${words[p.key]} · ${bytes(p.bytes)} (${pct}%)`}
                  onMouseEnter={() => setHovered(p.key)}
                  onMouseLeave={() => setHovered(null)}
                >
                  <span className={css.partLabel}>{words[p.key]} {pct}%</span>
                </span>
              )
            })}
          </div>
          <div className={css.legendRow}>
          <ul className={css.partsLegend}>
            {parts.filter((p) => p.key !== 'free' || p.bytes > 0).map((p) => (
              <li
                key={p.key}
                data-dim={hovered && hovered !== p.key ? '' : undefined}
                onMouseEnter={() => setHovered(p.key)}
                onMouseLeave={() => setHovered(null)}
              >
                <span className={css.legendName}><i data-part={p.key} />{words[p.key]}</span>
                <span className={css.legendValue}>{bytes(p.bytes)}</span>
                <span className={css.legendShare}>{Math.round(p.share * 100)}%</span>
              </li>
            ))}
          </ul>
          {ratio !== null && stats?.canonical_bytes != null && stats.stored_bytes != null ? (
            <p className={css.ratioLine}>{t('spCompression', { canonical: bytes(stats.canonical_bytes), stored: bytes(stats.stored_bytes) })}</p>
          ) : null}
          </div>
        </>
      ) : unread ? <StoreUnreadSignal unread={unread} pg={pg} t={t} onRemove={onRemove} onUpgrade={onUpgrade} />
        : <p className={css.muted}>{stats ? t('spFileUnknown') : t('spReading')}</p>}
    </Card>
  )
}

const W = 600, H = 120

/** File, content and metadata over the host's reads; gaps longer than the journal's are breaks. Drawn once one read is recorded. */
function GrowthCard({ journal, t, now }: { journal: ObservationJournal | undefined, t: StorageT, now: number }): ReactNode {
  const runs = growthRuns(journal)
  const points = runs.flat()
  const from = points[0]?.at ?? now, to = Math.max(points[points.length - 1]?.at ?? now, from + 1)
  const max = Math.max(1, ...points.map((p) => Math.max(p.file ?? 0, (p.stored ?? 0) + (p.metadata ?? 0))))
  const x = (at: number) => ((at - from) / (to - from)) * W
  const y = (v: number) => H - 4 - (v / max) * (H - 10)
  const path = (run: typeof points, value: (p: (typeof points)[number]) => number) => run.map((p, i) => `${i ? 'L' : 'M'}${x(p.at).toFixed(1)} ${y(value(p)).toFixed(1)}`).join(' ')
  return (
    <Card className={css.panel} data-store-growth>
      <header className={css.panelHead}>
        <h2 className={css.panelTitle}>{t('spGrowthTitle')}</h2>
        <span className={css.legendInline}>
          <span><i data-series="file" />{t('spDatabaseFile')}</span>
          <span><i data-part="stored" />{t('spPartStored')}</span>
          <span><i data-part="metadata" />{t('spPartMetadata')}</span>
        </span>
      </header>
      {points.length >= 2 ? (
        <>
          <svg className={css.growth} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={t('spGrowthLabel', { n: String(points.length) })}>
            {runs.map((run, i) => run.length > 1 ? (
              <g key={i}>
                <path data-part="stored" d={`${path(run, (p) => p.stored ?? 0)} L${x(run[run.length - 1]!.at)} ${H} L${x(run[0]!.at)} ${H} Z`} />
                <path data-part="metadata" d={`${path(run, (p) => (p.stored ?? 0) + (p.metadata ?? 0))} L${[...run].reverse().map((p) => `${x(p.at).toFixed(1)} ${y(p.stored ?? 0).toFixed(1)}`).join(' L')} Z`} />
                <path data-series="file" d={path(run, (p) => p.file ?? 0)} vectorEffect="non-scaling-stroke" />
              </g>
            ) : (
              <circle key={i} data-series="file" cx={x(run[0]!.at)} cy={y(run[0]!.file ?? 0)} r={2} />
            ))}
          </svg>
          <div className={css.axis}><span>{when(from)}</span><span>{when(to)}</span></div>
        </>
      ) : <p className={css.muted}>{t('spGrowthFew')}</p>}
    </Card>
  )
}

/** Include bytes from before commit accounting so the shares add up to the stored content. */
function WhoWroteCard({ projects, stats, unread, pg, t, onAll }: { projects: readonly StoreProject[] | undefined, stats: StoreStats | undefined, unread: StoreUnread | null, pg: boolean, t: StorageT, onAll: () => void }): ReactNode {
  const shares = projects ? projectShares(projects) : []
  const counted = shares.reduce((a, p) => a + p.bytes, 0)
  const stored = typeof stats?.stored_bytes === 'number' ? stats.stored_bytes : null
  const rest = stored !== null && stored > counted ? stored - counted : 0
  const whole = counted + rest
  const refused = projects ? commitTotal(projects).refused : null
  // A project whose only Commits are its import has no counters (LayerFS leaves an init Commit's new_* bytes null):
  // it is still listed, and when it is the Store's one project the bytes no Commit counted are its own.
  const named = new Set(shares.map((p) => p.name))
  const uncounted = (projects ?? []).filter((p) => !named.has(p.name)).map((p) => ({ name: p.name, bytes: 0, hue: hueOf(p.name, projects ?? []) }))
  const only = projects?.length === 1 ? projects[0]!.name : null
  const rows = [
    ...[...shares, ...uncounted].map((p) => ({ key: p.name, name: p.name, bytes: p.bytes + (p.name === only ? rest : 0), hue: String(p.hue) })),
    ...(rest > 0 && !only ? [{ key: '#rest', name: t('spSharesRest'), bytes: rest, hue: 'rest' }] : []),
  ]
  return (
    <Card className={`${css.panel} ${css.pairCard}`} data-store-shares>
      <header className={css.panelHead}>
        <h2 className={css.panelTitle}>{t('spSharesTitle')}</h2>
        <button type="button" className={css.panelLink} onClick={onAll}>{t('spAll')}<IconChevronRightOutlineRegular size={12} aria-hidden="true" /></button>
      </header>
      <div className={css.pairBody}>
      {whole > 0 ? (
        <ul className={css.shares}>
          {rows.map((p) => {
            const pct = Math.round(p.bytes / whole * 100)
            return (
              <li key={p.key} className={css.shareBlock} data-hue={p.hue} title={`${p.name} ${bytes(p.bytes)}`}>
                <span className={css.shareName}><i aria-hidden="true" />{p.name}</span>
                <span className={css.shareBar} aria-hidden="true"><i style={{ width: `${Math.max(1, pct)}%` }} /></span>
                <span className={css.shareValue}>{bytes(p.bytes)}</span>
                <span className={css.sharePct}>{pct}%</span>
              </li>
            )
          })}
        </ul>
      ) : unread ? <StoreUnreadSignal unread={unread} pg={pg} t={t} />
        : refused ? <StoreUnreadSignal unread={storeUnread({ message: refused })!} pg={pg} t={t} />
          : <p className={css.muted}>{!projects ? t('spReading') : t('spSharesNone')}</p>}
      </div>
    </Card>
  )
}

/**
 * The Sandboxes that hold the Store now, as chips: this computer first, then
 * the named ones, then project sessions' own (`dsh-…`, by a short name); each
 * with its machine's mark, opening its page. More than {@link SANDBOX_CHIPS}
 * fold into a "+n" chip.
 */
function InUseCard({ running, runningOn, view, t, onOpen }: { running: readonly string[], runningOn: StoreOverviewProps['runningOn'], view: StorageView, t: StorageT, onOpen: StoreOverviewProps['onOpenSandbox'] }): ReactNode {
  const [all, setAll] = useState(false)
  const order = (name: string) => (name === HOST_SANDBOX ? 0 : isSessionSandbox(name) ? 2 : 1)
  const sorted = [...running].sort((a, b) => order(a) - order(b) || a.localeCompare(b))
  const shown = all ? sorted : sorted.slice(0, SANDBOX_CHIPS)
  const platformOf = (machine: string | null | undefined) => view.machines.find((m) => m.name === machine)?.platform
  const sandboxes = running.filter((n) => n !== HOST_SANDBOX).length
  return (
    <Card className={`${css.panel} ${css.pairCard}`} data-store-running>
      <header className={css.panelHead}>
        <h2 className={css.panelTitle}>{t('spInUseTitle')}</h2>
        {running.length ? <span className={css.panelCount}>{[sandboxes ? t(sandboxes === 1 ? 'spSandboxOne' : 'spSandboxes', { n: String(sandboxes) }) : null, running.includes(HOST_SANDBOX) ? t('spThisComputer') : null].filter(Boolean).join(' · ')}</span> : null}
      </header>
      <div className={css.pairBody}>
      {running.length ? (
        <ul className={css.sandboxChips}>
          {shown.map((name) => {
            const machine = runningOn?.[name] ?? undefined
            const platform = platformOf(machine)
            const session = isSessionSandbox(name)
            const label = name === HOST_SANDBOX ? t('spThisComputer') : session ? `${name.slice(0, 8)}…` : name
            const body = (
              <>
                <span className={css.sandboxMark}>{platform ? <MachineGlyph platform={platform} size={12} /> : <SandboxGlyph size={12} />}</span>
                <span className={css.sandboxName}>{label}</span>
                {session ? <span className={css.sandboxTag}>{t('spSessionTag')}</span> : null}
              </>
            )
            const title = [name, machine].filter(Boolean).join(' · ')
            return (
              <li key={name} data-sandbox-chip={name}>
                {onOpen && machine ? <button type="button" className={css.sandboxChip} title={title} onClick={() => onOpen(name, machine)}>{body}</button>
                  : <span className={css.sandboxChip} title={title}>{body}</span>}
              </li>
            )
          })}
          {!all && sorted.length > shown.length ? (
            <li><button type="button" className={css.sandboxChip} data-more onClick={() => setAll(true)}>{t('spMoreSandboxes', { n: String(sorted.length - shown.length) })}</button></li>
          ) : null}
        </ul>
      ) : <p className={css.muted}>{t('spInUseNone')}</p>}
      </div>
    </Card>
  )
}
