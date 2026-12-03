/**
 * The Doctor page (DESIGN-doctor.md): a rail of places (Home, Machines,
 * Stores, Sandboxes, Buckets), each with one dot for its rollup, and the
 * selected place's pane: its header (tree facts, the rollup in words, Check,
 * and Verify data on a Store), "This <kind>" and its children by kind.
 *
 * Rows come from the records tree; what each node is, from the newest doctor
 * answer that covered it. Opening the page runs no doctor. The model is
 * `model.ts`, the calls `use-doctor.ts`, the parts `Row.tsx`.
 */
import { usePageReading } from '../storage/PaneBar.tsx'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { Button, IconRefreshOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import type { HostError, LayerfsApi } from '../api.ts'
import type { StorageT } from '../storage/locale.ts'
import { refusalLabels } from '../storage/parts.tsx'
import { Empty, LoadError, Loading, Page } from '../ui/index.tsx'
import { hasDoctor, parseId, type Kind, type VerifyRun } from '../../shared/doctor.ts'
import type { DoctorT } from './locale.ts'
import { blockedLine, headWords, isPlace, labelOf, problemsOf, railOf, sectionsOf, WAIT_SHOWN_MS, type Item, type Section, type View } from './model.ts'
import { Dot, factsOf, KindIcon, ProblemEntry, Row, StatusWord, verifyingWords, VerifyResult, wordsOf, type Words } from './Row.tsx'
import { useDoctor, verifyKey, type Doctor } from './use-doctor.ts'
import css from './DoctorPage.module.css'

/** The place each host's page had selected: reopening the page keeps it. */
const SELECTED = new WeakMap<object, string>()

const LINKED: readonly Kind[] = ['machine', 'store', 'sandbox', 'bucket']

function useClock(ms: number): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(timer)
  }, [ms])
  return now
}

/** The page inside its frame (exported for the scenario tests). */
export function DoctorBody({ api, t, ts, refreshKey }: { api: LayerfsApi, t: DoctorT, ts: StorageT, refreshKey: number }): ReactNode {
  const w = useMemo(() => wordsOf(t), [t])
  const doctor = useDoctor(api, refreshKey)
  usePageReading(doctor.loading)
  const { view, state } = doctor
  // a call still waiting for its turn reads Waiting to start after a moment: the clock ticks each second meanwhile
  const now = useClock(Object.values(state.running).some((r) => r.run.state === 'queued') ? 1000 : 30_000)
  const [selected, setSelected] = useState<string>(() => SELECTED.get(api) ?? 'home')
  const touched = useRef(SELECTED.has(api))
  const pane = useRef<HTMLDivElement | null>(null)
  const focusRow = useRef<string | null>(null)

  const select = (id: string, by = true) => {
    if (by) touched.current = true
    SELECTED.set(api, id)
    setSelected(id)
    doctor.readPlace(id)
  }
  /** A link to a node: its place, or the place it sits in with its row in sight. */
  const go = (id: string) => {
    if (isPlace(id)) { select(id); return }
    for (let at = view.world.items.get(id)?.parent ?? null, guard = 0; at && guard < 32; at = view.world.items.get(at)?.parent ?? null, guard++) {
      if (isPlace(at)) { focusRow.current = id; select(at); return }
    }
  }

  // a place opened with the page (a Diagnose button elsewhere): its run is in sight
  const runningPlace = Object.values(state.running).map((r) => (r.run.kind === 'home' ? 'home' : `${r.run.kind}:${r.run.name}`)).find((id) => view.world.items.has(id))
  useEffect(() => {
    if (!touched.current && runningPlace && isPlace(runningPlace)) { touched.current = true; select(runningPlace, false) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runningPlace])

  // the selected place's own tree, once it is known (a place picked before the tree came)
  const known = view.world.items.has(selected)
  useEffect(() => { if (known) doctor.readPlace(selected) }, [known, selected, doctor.readPlace])

  useLayoutEffect(() => {
    const id = focusRow.current
    if (!id || !pane.current) return
    focusRow.current = null
    const row = pane.current.querySelector<HTMLElement>(`[data-id="${globalThis.CSS?.escape?.(id) ?? id}"]`)
    row?.scrollIntoView({ block: 'nearest' })
    row?.querySelector<HTMLElement>('[tabindex]')?.focus({ preventScroll: true })
  })

  if (!state.tree) {
    const error = doctor.error as HostError | undefined
    if (doctor.loading || error === undefined) return <Loading label={w.t('dpLoading')} />
    if (error.code === 'Unsupported') return <Empty title={w.t('dpUnsupportedTitle')}>{w.t('dpUnsupported')}</Empty>
    return <LoadError title={w.t('dpLoadFailed')} error={error} labels={refusalLabels(ts)} retryLabel={w.t('dpRetry')} onRetry={doctor.reload} />
  }

  const place = view.world.items.get(selected) ?? view.world.items.get('home')!
  return (
    <div className={css.root}>
      <Rail view={view} w={w} selected={place.id} home={state.tree.home} select={select} />
      <section className={css.pane} ref={pane} aria-labelledby="doctor-pane-title">
        <Head item={place} view={view} w={w} doctor={doctor} now={now} homePath={state.tree.home.home} version={state.tree.home.version} />
        <Sections item={place} view={view} w={w} doctor={doctor} go={go} />
      </section>
    </div>
  )
}

// ---------------------------------------------------------------- rail

export function Rail({ view, w, selected, home, select }: { view: View, w: Words, selected: string, home: { home: string, version: string | null }, select(id: string): void }): ReactNode {
  const groups = railOf(view.world)
  const item = (id: string, title: ReactNode, sub: string | null, kind: Kind) => {
    const running = !!view.runFor(id)
    return (
      <button key={id} type="button" className={clsx(css.item, kind === 'home' && css.homeItem)} aria-current={selected === id ? 'page' : undefined} onClick={() => select(id)}>
        <KindIcon kind={kind} node={view.world.items.get(id)?.node} />
        <span className={css.itemText}>
          <span className={css.itemName}>{title}</span>
          {sub ? <span className={css.itemSub}>{sub}</span> : null}
        </span>
        <Dot status={view.rollup(id)} running={running} />
        <span className={css.sr}>{w.st(view.rollup(id))}</span>
      </button>
    )
  }
  return (
    <nav className={css.rail} aria-label={w.t('dpRailLabel')}>
      {item('home', w.t('dpHome'), home.home, 'home')}
      {groups.map((g) => (
        <div key={g.group} className={css.group} role="group" aria-label={w.t(`dpGroup_${g.group}`)}>
          <div className={css.groupLabel}>{w.t(`dpGroup_${g.group}`)}</div>
          {g.ids.map((id) => {
            const it = view.world.items.get(id)!
            return item(id, labelOf(it), railSub(it), it.kind)
          })}
          {!g.ids.length ? <div className={css.itemNone}>{w.t('dpNone')}</div> : null}
          {g.more ? <div className={css.itemMore} title={w.t('dpMoreTip', { n: g.more })}>{w.t('dpMore', { n: g.more })}</div> : null}
        </div>
      ))}
    </nav>
  )
}

function railSub(item: Item): string | null {
  const n = item.node
  const s = (v: unknown) => (typeof v === 'string' && v ? v : null)
  if (item.kind === 'store') return n.engine === 'sqlite' && s(n.machine) ? `sqlite · ${n.machine as string}` : s(n.engine)
  if (item.kind === 'machine') return s(n.platform)
  if (item.kind === 'sandbox') return s(n.machine)
  if (item.kind === 'bucket') return s(n.provider)
  return null
}

// ---------------------------------------------------------------- header

export function Head({ item, view, w, doctor, now, homePath, version }: { item: Item, view: View, w: Words, doctor: Doctor, now: number, homePath: string, version: string | null }): ReactNode {
  const head = headWords(view, item.id)
  const verdict = view.verdict(item.id)
  const running = view.runFor(item.id)
  const facts = item.kind === 'home' ? [homePath, version ? `LayerFS ${version}` : null].filter((x): x is string => !!x) : factsOf(item, view, w)
  const target = item.kind === 'home' ? 'home' : `${item.kind}:${item.name}`
  // the last outcome of this place's own doctor
  const last = [...doctor.state.last].reverse().find((r) => (r.kind === 'home' ? 'home' : `${r.kind}:${r.name}`) === target)
  const observed = typeof verdict?.observed_at === 'string' ? Date.parse(verdict.observed_at) : NaN
  const took = typeof verdict?.took_ms === 'number' ? verdict.took_ms : null
  const refused = doctor.refused[item.id]
  const verifyRun = item.kind === 'store' ? doctor.state.verifies[`store:${item.name}`] : undefined
  const verifying = verifyRun && (verifyRun.state === 'queued' || verifyRun.state === 'running')
  const stopping = !!running?.stopping
  const p = running?.progress
  // a run the host holds `queued` has not started: it waits for its turn (its Store's or its lane's), and says so (F12)
  const waiting = !!running && running.run.state === 'queued' && !p && now - running.run.started >= WAIT_SHOWN_MS
  const checking = !running ? null : p ? (p.total ? w.t('dpChecking', { phase: p.phase, done: p.done, total: p.total }) : w.t('dpCheckingNoTotal', { phase: p.phase })) : waiting ? w.t('dpWaitingTurn') : w.t('dpCheckingStart')
  return (
    <header className={css.head}>
      <div className={css.headMain}>
        <div className={css.headTitle}>
          <KindIcon kind={item.kind} node={item.node} />
          <h2 id="doctor-pane-title" className={clsx(css.title, (item.kind === 'workspace' || item.kind === 'project') && css.mono)}>{item.kind === 'home' ? w.t('dpHome') : labelOf(item)}</h2>
        </div>
        {facts.length ? <div className={css.headFacts}>{facts.join(' · ')}</div> : null}
        {!Number.isNaN(observed) ? <div className={css.headFacts}>{took !== null ? w.t('dpLastRun', { ago: w.ago(observed, now), took: w.took(took) }) : w.t('dpLastRunNoTook', { ago: w.ago(observed, now) })}</div> : null}
        {last?.state === 'failed' ? <div className={css.headNote} data-tone="error">{w.t('dpRunFailed', { reason: w.why(last.failure?.reason ?? 'lost') })}</div> : null}
        {last?.state === 'done' && last.stopped ? <div className={css.headNote}>{w.t('dpStoppedPartial')}</div> : null}
        {refused ? <div className={css.headNote} data-tone="error" role="alert">{w.t('dpRefused', { message: refused.message })}</div> : null}
        {doctor.refused[verifyKey('store', item.name)] && item.kind === 'store' ? <div className={css.headNote} data-tone="error" role="alert">{w.t('dpRefused', { message: doctor.refused[verifyKey('store', item.name)]!.message })}</div> : null}
      </div>
      <div className={css.headEnd}>
        <span className={css.headStatus}>
          <Dot status={head?.status ?? null} running={!!running} />
          <StatusWord status={head?.status ?? null} w={w}>{!head ? w.st(null) : head.status === 'ok' ? w.st('ok') : w.n(`dpHead_${head.status}`, head.n)}</StatusWord>
        </span>
        <div className={css.headActions}>
          {item.kind === 'home' ? <Button variant="ghost" size="sm" aria-label={w.t('dpRetry')} title={w.t('dpRetry')} icon={<IconRefreshOutlineRegular size={15} />} onClick={doctor.reload} /> : null}
          {item.kind === 'store' ? (
            verifying ? (
              <span className={css.progressBox}>
                <span className={css.progress} aria-live="polite">{verifyingWords(verifyRun!, w)}</span>
                <Button variant="outline" size="sm" onClick={() => doctor.cancelVerify(verifyRun!.id)}>{w.t('dpCancel')}</Button>
              </span>
            ) : <Button variant="outline" size="sm" title={w.t('dpVerifyTip', { name: item.name })} onClick={() => doctor.verify('store', item.name)}>{w.t('dpVerify')}</Button>
          ) : null}
          {running ? (
            <span className={css.progressBox}>
              <span className={css.progress} aria-live="polite" title={waiting && !stopping ? w.t('dpWaitingTip') : undefined}>{stopping ? w.t('dpStopping') : checking}</span>
              <Button variant="outline" size="sm" title={w.t('dpStopTip')} aria-disabled={stopping || undefined} onClick={() => { if (!stopping) doctor.stop(running.run.id) }}>{w.t('dpStop')}</Button>
            </span>
          ) : hasDoctor(item.kind) ? (
            <Button variant="primary" size="sm" title={w.t('dpCheckTip', { name: item.kind === 'home' ? w.t('dpHome') : labelOf(item) })} onClick={() => doctor.check(item.id)}>{w.t('dpCheck')}</Button>
          ) : null}
        </div>
      </div>
    </header>
  )
}

// ---------------------------------------------------------------- sections

const TITLE: Record<Section['key'], string> = {
  problems: 'dpSec_problems', self: '', workers: 'dpSec_workers', sandboxes: 'dpSec_sandboxes', storesHere: 'dpSec_storesHere',
  reaches: 'dpSec_reaches', reachedFrom: 'dpSec_reachedFrom', projects: 'dpSec_projects', daemons: 'dpSec_daemons', workspaces: 'dpSec_workspaces',
}

export function Sections({ item, view, w, doctor, go }: { item: Item, view: View, w: Words, doctor: Doctor, go(id: string): void }): ReactNode {
  const sections = sectionsOf(view.world, item.id)
  const remedyOf = (node: string) => Object.values(doctor.state.remedies).filter((r) => r.node === node).at(-1) ?? null
  const verifyOf = (id: string): VerifyRun | undefined => {
    const at = parseId(id)
    return at && (at.kind === 'project' || at.kind === 'store') ? doctor.state.verifies[`${at.kind}:${at.name}`] : undefined
  }
  const rowOf = (id: string, self = false) => {
    const it = view.world.items.get(id)
    if (!it) return null
    return (
      <Row key={id} item={it} view={view} w={w} self={self} go={go} refused={doctor.refused} remedy={doctor.remedy}
        remedyOf={remedyOf} link={!self && LINKED.includes(it.kind)}
        {...(it.kind === 'project' ? { verify: () => doctor.verify('project', it.name), verifyRun: verifyOf(id), cancelVerify: () => { const r = verifyOf(id); if (r) doctor.cancelVerify(r.id) } } : {})} />
    )
  }
  const storeVerify = item.kind === 'store' ? doctor.state.verifies[`store:${item.name}`] : undefined
  return (
    <div className={css.body}>
      {sections.map((s) => {
        if (s.key === 'problems') {
          const problems = problemsOf(view)
          return (
            <div key={s.key} className={css.section}>
              <h3 className={css.secTitle}>{w.t(TITLE.problems)}</h3>
              {problems.length ? problems.map((p) => <ProblemEntry key={p.id} p={p} w={w} go={go} />)
                : <p className={css.empty}>{view.verdicts.size ? w.t('dpNoProblems') : w.t('dpNoResults')}</p>}
            </div>
          )
        }
        if (s.key === 'self') {
          return (
            <div key={s.key} className={css.section}>
              <h3 className={css.secTitle}>{w.t(`dpThis_${item.kind}`)}</h3>
              {rowOf(item.id, true)}
            </div>
          )
        }
        const blocked = blockedLine(view, s.rows)
        return (
          <div key={s.key} className={css.section}>
            <h3 className={css.secTitle}>{w.t(TITLE[s.key])}</h3>
            {blocked ? <p className={css.empty}>{w.t('dpBlockedLine', { name: labelOf(view.world.items.get(blocked.by) ?? { kind: 'home', name: '' }) })}</p> : null}
            {s.rows.length ? s.rows.map((id) => rowOf(id)) : <p className={css.empty}>{w.t('dpNone')}</p>}
            {s.more ? <p className={css.more} title={w.t('dpMoreTip', { n: s.more })}>{w.t('dpMore', { n: s.more })}</p> : null}
          </div>
        )
      })}
      {storeVerify && storeVerify.state !== 'queued' && storeVerify.state !== 'running' ? (
        <div className={css.section}>
          <h3 className={css.secTitle}>{w.t('dpSec_verify')}</h3>
          <VerifyResult run={storeVerify} w={w} />
        </div>
      ) : null}
    </div>
  )
}

/** `refreshKey`: the top bar's Refresh; each new value reads the tree and the host's results again. */
export function DoctorPage({ api, t, ts, refreshKey = 0 }: {
  api: LayerfsApi
  t: DoctorT
  ts: StorageT
  refreshKey?: number
}): ReactNode {
  return (
    <Page wide label={t('healthTitle')}>
      <DoctorBody api={api} t={t} ts={ts} refreshKey={refreshKey} />
    </Page>
  )
}
