/**
 * A project's own storage (GET /api/projects/<key>/storage): its saves summed
 * from their Commit counters, drawn as the staged flow from saved snapshots
 * to packed bytes, its share of the Store, main's latest tree, the growth of
 * packed bytes and what each recent save added. The first read of a long
 * history runs on the host; the page shows its progress and polls, drawing
 * the totals counted so far (`partial`) as they grow. It reads again when
 * LayerFS's call log shows a write to the project (history-changes.ts).
 *
 * What the figures are (LayerFS's `layerfs-sdk-observe` storage metrics):
 * LayerFS counts packed bytes per Commit on side Branches only (`new_stored_bytes`);
 * main's Layers, the Init's import and the publications, carry no counter, so
 * what they packed is in the Store's `stored_bytes` and in no project's. The
 * saves are this project's own; the share's rest names what else it holds
 * (this project's Init and publications, other projects), never "the rest of
 * the Store" as if it were not this project's.
 */
import { SkeletonBar, SkeletonRows } from '../ui/Skeleton.tsx'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
import { StatusDot } from '../ui/StatusDot.tsx'
import { enc, type LayerfsApi } from '../api.ts'
import { ago, when } from '../files/format.ts'
import type { Translate } from '../files/types.ts'
import { useQuery } from '../files/use-query.ts'
import { LinkButton, LoadError, Loading, Refusal } from '../ui/index.tsx'
import { exactBytes, exactCount } from './exact-count.ts'
import { writeDetailTab } from './tabs.ts'
import { shareParts } from './store-page.ts'
import type { StorageT } from './locale.ts'
import { LAYERFS_CHANGED } from '../changes.ts'
import { wroteHistory } from './history-changes.ts'
import { useHostEvents } from './hooks.ts'
import { refusalLabels } from './parts.tsx'
import { ratioText } from './measures.ts'
import { StagedStorageFlow, ratioStep, type StorageStage } from './StorageVisuals.tsx'
import type { ProjectStorageView } from './types.ts'
import css from './StorageVisuals.module.css'

/** How often the page asks again while the host reads the history. */
const POLL_MS = 1500

export interface ProjectStorageProps {
  api: LayerfsApi
  t: StorageT
  project: string
  /** Bumped by the page's Refresh. */
  tick: number
  /** Opens the owning Store's page. */
  onOpenStore: (store: string) => void
  /** The headline (packed bytes, saves, ratio); off in the conversation's Stats tab. */
  hero?: boolean
}

const ratio = (a: number, b: number): string | null => a > 0 && b > 0 ? ratioText(a / b) : null

export function ProjectStorage({ api, t, project, tick, onOpenStore, hero = true }: ProjectStorageProps): ReactNode {
  const force = useRef(false)
  // a Commit to this project (any client's): the host counts again, and so does this view
  const [changes, setChanges] = useState(0)
  useHostEvents(api, [LAYERFS_CHANGED], (event) => { if (wroteHistory(event, { store: project.slice(0, project.indexOf('/')), project })) setChanges((n) => n + 1) })
  const q = useQuery(() => {
    const refresh = force.current
    force.current = false
    return api.call<ProjectStorageView>('GET', `/api/projects/${enc(project)}/storage${refresh ? '?refresh=1' : ''}`)
  }, [api, project], { refresh: [tick, changes], cache: `project-storage:${project}` })
  const view = q.data?.project === project ? q.data : undefined
  const building = view?.building ?? null
  useEffect(() => {
    if (!building) return
    const timer = setTimeout(q.reload, POLL_MS)
    return () => clearTimeout(timer)
  }, [view, building, q.reload])
  const recount = () => { force.current = true; q.reload() }

  if (q.error && !view) return <LoadError title={t('projectStorageFailed')} error={q.error} labels={refusalLabels(t)} retryLabel={t('retry')} onRetry={q.reload} />
  if (!view) return <div className={css.dashboard}><div className={css.facts}>{[0, 1, 2, 3].map((i) => <div key={i} className={css.fact}><SkeletonBar width="50%" height={9} /><SkeletonBar width="70%" height={16} /></div>)}</div><section className={css.panel}><SkeletonRows rows={3} label={t('loading')} /></section></div>
  const s = view.totals
  // read at once, before any save is counted
  const mainFact = <Fact label={t('psMainLatest')} value={view.main ? exactBytes(view.main.logical) : '—'}
    note={view.main ? t('psMainCounts', { files: exactCount(view.main.files), dirs: exactCount(view.main.directories) }) : t('psMainUnavailable')} />
  const storeFact = <Fact label={t('psStore')} value={typeof view.store.size === 'number' ? exactBytes(view.store.size) : '—'} note={view.store.name} />
  const initFact = s ? <Fact label={t('psInit')} value={exactBytes(s.initLogical ?? 0)} note={t('psRaw')} /> : null
  const publicationsFact = s ? <Fact label={t('psPublications')} value={exactCount(s.publications)} note={t('psPublicationsNote', { bytes: exactBytes(s.publicationLogical) })} /> : null
  const openUsage = (store: string) => { writeDetailTab('store', store, 'usage'); onOpenStore(store) }
  return (
    <div className={css.dashboard}>
      {building ? <Progress t={t} building={building} first={view.partial} /> : null}
      {view.error ? <Refusal error={view.error} labels={refusalLabels(t)} /> : null}
      {s && s.saves === 0 ? (
        <>
          <section className={css.panel}>
            <div className={css.panelHead}><h3>{t('psEmptyTitle')}</h3></div>
          </section>
          <div className={css.facts}>
            {mainFact}
            {initFact}
            {publicationsFact}
            {storeFact}
          </div>
        </>
      ) : s ? (
        <>
          {hero ? (
            <div className={css.hero}>
              <strong>{exactBytes(s.stored)}</strong>
              <span>{t(view.partial ? 'psHeroSoFar' : 'psHero', { saves: t(s.saves === 1 ? 'psSavesOne' : 'psSavesN', { n: exactCount(s.saves) }), ratio: ratio(s.commitLogical, s.stored) ?? '—' })}</span>
            </div>
          ) : null}
          <Flow t={t} totals={s} />
          <Share t={t} view={view} stored={s.stored} onOpenUsage={openUsage} />
          <div className={css.facts}>
            {mainFact}
            <Fact label={t('psSaves')} value={exactCount(s.saves)} note={t('psSavesNote', { merges: exactCount(s.merges), branches: exactCount(s.savedBranches ?? s.branches) })} />
            {initFact}
            {publicationsFact}
          </div>
          <div className={css.pair}>
            <Growth t={t} growth={view.growth} saves={s.saves} />
            <Recent t={t} recent={view.recent} />
          </div>
        </>
      ) : building ? (
        <div className={css.facts}>
          {mainFact}
          {storeFact}
        </div>
      ) : null}
      <footer className={css.footer}>
        <span>{view.updatedAt ? t('psCounted', { ago: ago(view.updatedAt, Date.now(), t as Translate) }) : t('psCountedNever')}</span>
        <Button variant="outline" size="sm" disabled={!!building} icon={building ? <StatusDot state="ongoing" size={13} /> : undefined} onClick={recount}>
          {building ? t('psCounting') : t('psRecount')}
        </Button>
      </footer>
    </div>
  )
}

function Progress({ t, building, first }: { t: StorageT, building: NonNullable<ProjectStorageView['building']>, first: boolean }): ReactNode {
  const pct = building.branchesTotal > 0 ? Math.round(building.branches / building.branchesTotal * 100) : 0
  return (
    <div className={css.progress} role="status">
      <div><StatusDot state="ongoing" size={13} /><span>{first ? t('psReadingFirst') : t('psReadingUpdate')}</span></div>
      <div className={css.track}><span style={{ ['--lfs-fill' as string]: pct / 100 }} /></div>
      <span>{t('psReadingCounts', { branches: exactCount(building.branches), total: exactCount(building.branchesTotal), saves: exactCount(building.saves) })}</span>
    </div>
  )
}

function Flow({ t, totals }: { t: StorageT, totals: NonNullable<ProjectStorageView['totals']> }): ReactNode {
  const stages: StorageStage[] = [
    { label: t('psStageSnapshots'), caption: t('psStageSnapshotsCaption'), value: totals.commitLogical, tone: 'referenced' },
    { label: t('psStageUnique'), caption: t('psStageUniqueCaption'), value: totals.canonical, tone: 'canonical' },
    { label: t('psStagePacked'), caption: t('psStagePackedCaption', { bytes: exactBytes(totals.metadata) }), value: totals.stored, tone: 'stored' },
  ]
  return (
    <section className={css.panel} aria-label={t('psFlowTitle')}>
      <div className={css.panelHead}><h3>{t('psFlowTitle')}</h3></div>
      <StagedStorageFlow t={t} stages={stages} label={t('psFlowTitle')}
        steps={[ratioStep(t, totals.commitLogical, totals.canonical, t('dedupeLabel'), t('dedupeNone')), ratioStep(t, totals.canonical, totals.stored, t('compressionLabel'))]} />
    </section>
  )
}

function Share({ t, view, stored, onOpenUsage }: { t: StorageT, view: ProjectStorageView, stored: number, onOpenUsage: (store: string) => void }): ReactNode {
  const store = view.store
  const total = typeof store.stored === 'number' && store.stored > 0 ? Math.max(store.stored, stored) : null
  const share = shareParts(stored, total, store.projects)
  const name = view.project.slice(view.project.indexOf('/') + 1)
  const rest = share ? t(share.others === 0 ? 'psShareRestOwn' : share.others === 1 ? 'psShareRestProject' : 'psShareRestProjects', { name, bytes: exactBytes(share.rest), n: share.others }) : null
  return (
    <section className={css.panel} aria-label={t('psShareTitle', { store: store.name })}>
      <div className={css.panelHead}>
        <h3>{t('psShareTitle', { store: store.name })}</h3>
        <span>{total ? exactBytes(total) : null}</span>
      </div>
      {store.refusal ? <Refusal error={store.refusal} labels={refusalLabels(t)} compact /> : share ? (
        <>
          <div className={css.share} role="img" aria-label={t('psShareAria', { project: name, pct: share.pct })}>
            <span style={{ width: `${share.pct}%`, background: 'var(--storage-stored)' }} />
          </div>
          <div className={css.legend}>
            <span><i style={{ background: 'var(--storage-stored)' }} /><b>{t('psShareSaves', { name })}</b> {t('psShareThis', { bytes: exactBytes(stored), pct: share.pct })}</span>
            <span><i style={{ background: 'var(--dsw-alias-border-l2)' }} />{rest}</span>
            <LinkButton onClick={() => onOpenUsage(store.name)}>{t('viewStoreUsage')}</LinkButton>
          </div>
        </>
      ) : <p className={css.note}>{t('psShareUnavailable')}</p>}
    </section>
  )
}

function Fact({ label, value, note }: { label: string, value: string, note: string }): ReactNode {
  return <div className={css.fact}><span>{label}</span><strong>{value}</strong><span>{note}</span></div>
}

function Growth({ t, growth, saves }: { t: StorageT, growth: number[], saves: number }): ReactNode {
  const top = growth.at(-1) ?? 0
  const points = growth.map((v, i) => `${growth.length > 1 ? (i / (growth.length - 1) * 300).toFixed(1) : 150},${(96 - (top > 0 ? v / top : 0) * 88).toFixed(1)}`)
  return (
    <section className={css.panel} aria-label={t('psGrowthTitle')}>
      <div className={css.panelHead}><h3>{t('psGrowthTitle')}</h3></div>
      {growth.length > 1 ? (
        <>
          <svg className={css.growth} viewBox="0 0 300 100" preserveAspectRatio="none" role="img" aria-label={t('psGrowthAria', { bytes: exactBytes(top), saves: exactCount(saves) })}>
            <polygon className={css.growthArea} points={`0,96 ${points.join(' ')} 300,96`} fill="var(--storage-canonical)" fillOpacity=".08" />
            <polyline className={css.growthLine} points={points.join(' ')} fill="none" stroke="var(--storage-canonical)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          </svg>
          <div className={css.ends}><span>{t('psFirstSave')}</span><span><b>{exactBytes(top)}</b> {t('psAfterSaves', { saves: exactCount(saves) })}</span></div>
        </>
      ) : <p className={css.note}>{t('psNoSaves')}</p>}
    </section>
  )
}

function Recent({ t, recent }: { t: StorageT, recent: ProjectStorageView['recent'] }): ReactNode {
  const [picked, setPicked] = useState<string | null>(null)
  const max = Math.max(1, ...recent.map((r) => r.stored))
  const sum = recent.reduce((total, r) => total + r.stored, 0)
  const shown = recent.find((r) => r.id === picked)
  const describe = (r: ProjectStorageView['recent'][number]) => [r.branch, r.message || null, r.time ? when(r.time) : null, t('psAdded', { bytes: exactBytes(r.stored) })].filter(Boolean).join(' · ')
  return (
    <section className={css.panel} aria-label={t('psRecentTitle')}>
      <div className={css.panelHead}><h3>{t('psRecentTitle')}</h3><span>{t('psRecentRange', { n: recent.length })}</span></div>
      {recent.length ? (
        <>
          <div className={css.summary}>
            <span><b>{exactBytes(Math.round(sum / recent.length))}</b> {t('psAverage')}</span>
            <span><b>{exactBytes(max)}</b> {t('psLargest')}</span>
            {recent.some((r) => r.via === 'merge') ? (
              <span className={css.legend}>
                <span><i style={{ background: 'var(--storage-stored)' }} />{t('psSave')}</span>
                <span><i style={{ background: 'var(--storage-canonical)' }} />{t('psMerge')}</span>
              </span>
            ) : null}
          </div>
          <div className={css.bars} onMouseLeave={() => setPicked(null)}>
            {recent.map((r, i) => (
              <button key={r.id} type="button" className={css.barSlot} aria-label={describe(r)} aria-pressed={picked === r.id}
                onMouseEnter={() => setPicked(r.id)} onFocus={() => setPicked(r.id)} onBlur={() => setPicked(null)}>
                <span className={css.bar} data-merge={r.via === 'merge'}
                  style={{ height: `${Math.max(3, r.stored / max * 100)}%`, '--storage-delay': `${300 + i * 20}ms` } as CSSProperties} />
              </button>
            ))}
          </div>
          <div className={css.tip} aria-live="polite">{shown ? describe(shown) : null}</div>
        </>
      ) : <p className={css.note}>{t('psNoSaves')}</p>}
    </section>
  )
}
