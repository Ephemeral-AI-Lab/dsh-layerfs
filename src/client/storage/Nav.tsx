/**
 * The Storage page's navigation, in one bar over the page: Back and Forward
 * through the pages visited, a breadcrumb from Home (the Overview) down to
 * the page, Jump to (⌘K / Ctrl+K), the running transfers, Add and "…".
 * "…" holds Doctor and Logs (their pages), Settings (the setup modal) and
 * Refresh; on Home those four sit in the head card instead, so the bar there
 * is only Jump to and Add. Back and Forward hide while neither can move.
 *
 * A crumb with siblings carries a switcher: the current page's crumb opens a
 * menu of the pages beside it (the other Stores, machines, projects in the
 * Store…), and an ancestor's chevron does the same for its level, so you move
 * sideways without going back. Jump to lists every machine, Store, project,
 * Sandbox and available session with where it lives, filtered as you type.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react'
import clsx from 'clsx'
import { Button, IconChevronDownOutlineRegular, IconChevronLeftOutlineRegular, IconChevronRightOutlineRegular, IconEllipsisOutlineRegular, IconPlusOutlineRegular, IconRefreshOutlineRegular, IconSearchOutlineRegular, IconStopFillRegular, IconSettingsOutlineRegular, Menu, MenuItemButton, Modal, ShortcutKeys, modalSelector } from '@deepseek-ai/dsh-client-ui-primitives'
import { StatusDot } from '../ui/StatusDot.tsx'
import { LogsPanelIcon } from '../logs/index.tsx'
import { setupDialog } from '../setup/store.ts'
import type { SessionsSource } from '../views/hooks.ts'
import type { StorageT } from './locale.ts'
import { doingWords, jobPercent, stopBlocked, waitWords } from './model.ts'
import { INIT_NO_STOP, initPercent, initProject } from './inits.ts'
import { StopIcon } from './StopIcon.tsx'
import { ProgressBar } from '../ui/ProgressBar.tsx'
import { percentOf as exportPercent, running as exportRunning, stoppable as exportStoppable, type ProjectExport } from '../exports/model.ts'
import { forgetPages, visitPage, type PageHistory, type TabId } from './tabs.ts'
import { rankJump } from './jump-rank.ts'
import type { ProjectInitJob, StorageJob } from './types.ts'
import { EASE_MOVE, FADE_MS, cancelMotion, fade, isTouchLayout, reducedMotion } from '../ui/flip.ts'
import css from './Nav.module.css'

/** Keep the last visit when DSH remounts Center on the same connection. */
const lastVisits = new WeakMap<object, PageHistory>()

/** Back and Forward over the pages visited. */
export interface NavHistory {
  current: TabId
  canBack: boolean
  canForward: boolean
  /** Show `id`, dropping anything Forward held (no-op when it already shows). */
  open: (id: TabId) => void
  back: () => void
  forward: () => void
  /** Drop pages that no longer exist (a removed Store and its projects); the page showing falls back to the one before. */
  forget: (gone: (id: TabId) => boolean) => void
}

export function useNavHistory(owner: object): NavHistory {
  const [h, setH] = useState<PageHistory>(() => lastVisits.get(owner) ?? { stack: ['overview'], at: 0 })
  useEffect(() => { lastVisits.set(owner, h) }, [owner, h])
  const open = useCallback((id: TabId) => setH((s) => visitPage(s, id)), [])
  const back = useCallback(() => setH((s) => (s.at > 0 ? { ...s, at: s.at - 1 } : s)), [])
  const forward = useCallback(() => setH((s) => (s.at < s.stack.length - 1 ? { ...s, at: s.at + 1 } : s)), [])
  const forget = useCallback((gone: (id: TabId) => boolean) => setH((s) => forgetPages(s, gone)), [])
  return {
    current: h.stack[h.at] ?? 'overview',
    canBack: h.at > 0,
    canForward: h.at < h.stack.length - 1,
    open, back, forward, forget,
  }
}

/** A page beside another, for a crumb's switcher. */
export interface Sibling {
  id: TabId
  label: string
  /** Where it lives or what it is, in a few words. */
  meta?: string | undefined
  /** Starts a group under this heading. */
  group?: string | undefined
}

/** One crumb: the last one is the page showing. */
export interface Crumb {
  key: string
  label: string
  icon?: ReactNode
  /** Where clicking the crumb leads (none on the page showing). */
  go?: (() => void) | undefined
  /** The pages beside this one, for its switcher; `id` marks which is this one. */
  siblings?: readonly Sibling[] | undefined
  id?: TabId | undefined
}

/** Something Jump to can open. */
export interface JumpItem {
  id: TabId
  /** Its group heading (Projects, Stores, …). */
  group: string
  label: string
  /** Where it lives, so a name reads without a tree around it. */
  where: string
  icon?: ReactNode
}

/** An entry in the Add menu. */
export interface AddItem {
  id: string
  label: string
  icon?: ReactNode
  /** Starts a new group: a separator line above it. */
  group?: boolean
  run: () => void
  disabledReason?: string | undefined
}

/** A page of its own under Home (Doctor, Logs), also listed in Jump to. */
export interface NavPage {
  id: TabId
  label: string
}

export interface NavBarProps {
  searchRef?: (node: HTMLDivElement | null) => void
  t: StorageT
  history: NavHistory
  crumbs: readonly Crumb[]
  sessions: SessionsSource | undefined
  onSession: (id: string) => void
  jump: readonly JumpItem[]
  jobs: readonly StorageJob[]
  /** Add project jobs running (storage/inits.ts). */
  inits?: readonly ProjectInitJob[] | undefined
  /** Stop a Store's job; none hides its Stop. */
  onStopJob?: ((job: StorageJob) => Promise<unknown>) | undefined
  onStopInit?: ((job: ProjectInitJob) => Promise<unknown>) | undefined
  /** Exports running (exports/model.ts), with their Stop. */
  exports?: readonly ProjectExport[] | undefined
  onStopExport?: ((job: ProjectExport) => Promise<unknown>) | undefined
  /** Opens an export's project. */
  onOpenProject?: ((key: string) => void) | undefined
  /** Other running jobs, each with its words, bar and Stop already made (machine and Sandbox jobs, in their own words). */
  more?: readonly NavJob[] | undefined
  refreshing: boolean
  /** None on Home, whose head card has Refresh. */
  onRefresh?: (() => void) | undefined
  /** Home's head card holds Logs, Settings and Refresh; every other page reaches them through "…". */
  home?: boolean
  add: readonly AddItem[]
  onOpen: (id: TabId) => void
}

/** Which ancestors fold into "…" first: the middle ones from the left, then Home, then the parent. */
function foldOrder(n: number): number[] {
  if (n < 2) return []
  const mid: number[] = []
  for (let i = 1; i <= n - 3; i++) mid.push(i)
  return n >= 3 ? [...mid, 0, n - 2] : [0]
}

function HomeIcon({ size = 15 }: { size?: number }): ReactNode {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" aria-hidden="true">
      <path d="M2.5 7.2 8 2.8l5.5 4.4V13a.5.5 0 0 1-.5.5H9.6V10H6.4v3.5H3a.5.5 0 0 1-.5-.5V7.2Z" />
    </svg>
  )
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)

export function NavBar({ searchRef, t, history, crumbs, jump, sessions, onSession, jobs, inits = [], onStopJob, onStopInit, exports = [], onStopExport, onOpenProject, more = [], refreshing, onRefresh, add, onOpen, home = false }: NavBarProps): ReactNode {
  const [jumping, setJumping] = useState<false | 'desktop' | 'address'>(false)
  const barRef = useRef<HTMLElement>(null)
  const crumbListRef = useRef<HTMLOListElement | null>(null)
  const jumpRef = useRef<HTMLButtonElement>(null)
  const addrRef = useRef<HTMLButtonElement>(null)
  const jumpFocusedRef = useRef<null | 'desktop' | 'address'>(null)
  // A phone's breadcrumb scrolls sideways: keep the page showing in sight when
  // the path changes (Home is current, or Logs, Doctor, a Store …). The crumbs are
  // a new array on every render (a poll, a job's progress), so the effect keys on
  // the path: a re-render must not snap back a strip the reader has swiped.
  const path = crumbs.map((c) => c.key).join('\u0000')
  // Fold ancestors into "…" until the strip fits on desktop; 641–834 scrolls sideways like base.
  const order = useMemo(() => foldOrder(crumbs.length), [crumbs.length])
  const [widthTick, setWidthTick] = useState(0)
  const [foldState, setFoldState] = useState({ key: '', n: 0 })
  const foldKey = `${path}|${widthTick}`
  const fold = foldState.key === foldKey ? foldState.n : 0
  useLayoutEffect(() => {
    const list = crumbListRef.current
    if (!list || typeof list.getClientRects !== 'function' || list.getClientRects().length === 0) return
    if (typeof getComputedStyle === 'function' && getComputedStyle(list).overflowX === 'auto') return
    if (list.scrollWidth > list.clientWidth + 1 && fold < order.length) setFoldState({ key: foldKey, n: fold + 1 })
  })
  const hidden = new Set(order.slice(0, fold))
  const firstHidden = crumbs.findIndex((_, i) => hidden.has(i))
  const squeezed = order.length > 0 && fold >= order.length
  useLayoutEffect(() => {
    const list = crumbListRef.current
    if (list) list.scrollLeft = list.scrollWidth
  }, [path, widthTick])
  const syncJumpFocus = useCallback(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mobile = window.matchMedia('(max-width: 640px)').matches
    const active = document.activeElement
    const modalOpen = !!document.querySelector(modalSelector)
    const fromDesktop = active === jumpRef.current || (!modalOpen && active === document.body && jumpFocusedRef.current === 'desktop')
    const fromAddress = active === addrRef.current || (!modalOpen && active === document.body && jumpFocusedRef.current === 'address')
    if (mobile && fromDesktop && addrRef.current) {
      jumpFocusedRef.current = 'address'
      addrRef.current.focus({ preventScroll: true })
    } else if (!mobile && fromAddress && jumpRef.current) {
      jumpFocusedRef.current = 'desktop'
      jumpRef.current.focus({ preventScroll: true })
    }
  }, [])
  // Hand off focus immediately when the 640px breakpoint flips between .jumpField and <AddressField>.
  useEffect(() => {
    if (typeof window === 'undefined') return
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null
      if (!jumpRef.current?.contains(target) && !addrRef.current?.contains(target)) jumpFocusedRef.current = null
    }
    const mq = typeof window.matchMedia === 'function' ? window.matchMedia('(max-width: 640px)') : null
    mq?.addEventListener('change', syncJumpFocus)
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => {
      mq?.removeEventListener('change', syncJumpFocus)
      document.removeEventListener('pointerdown', onPointerDown, true)
    }
  }, [syncJumpFocus])
  // Keep the current crumb in sight if the strip narrows (viewport resize or orientation change)
  // without snapping back on same-path polls when the width has not changed.
  useEffect(() => {
    const list = crumbListRef.current
    if (!list || typeof ResizeObserver === 'undefined') return
    let width = list.clientWidth + (barRef.current?.clientWidth ?? 0) * 10000
    const ro = new ResizeObserver(() => {
      syncJumpFocus()
      const next = list.clientWidth + (barRef.current?.clientWidth ?? 0) * 10000
      if (next !== width) {
        width = next
        setWidthTick((n) => n + 1)
        if (list.scrollWidth > list.clientWidth) list.scrollLeft = list.scrollWidth
      }
    })
    ro.observe(list)
    if (barRef.current) ro.observe(barRef.current)
    return () => ro.disconnect()
  }, [syncJumpFocus])
  // ⌘K / Ctrl+K opens Jump to while this page shows and nothing modal is open over it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'k' || !(isMac ? e.metaKey : e.ctrlKey) || e.altKey || e.shiftKey) return
      const bar = barRef.current
      if (!bar || bar.getClientRects().length === 0 || document.querySelector(modalSelector)) return
      e.preventDefault()
      jumpFocusedRef.current = null
      setJumping('desktop')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const running = jobs.filter((j) => !j.ended && j.kind !== 'compact')
  const navJobs: NavJob[] = [
    ...running.map((j): NavJob => ({
      key: j.id, label: `${j.store} · ${doingWords(j, t)}`, pct: jobPercent(j), waiting: waitWords(j.waiting, t), open: () => onOpen(`store:${j.store}`),
      stop: onStopJob && j.kind !== 'upgrade' ? { label: t('jobStopOf', { what: `${j.store} · ${doingWords(j, t)}` }), blocked: stopBlocked(j, t), stopping: !!j.stopping, run: () => onStopJob(j) } : undefined,
    })),
    ...inits.filter((j) => !j.ended).map((j): NavJob => ({
      key: j.id, label: t('initAddingTo', { name: initProject(j), store: j.store }), pct: initPercent(j), waiting: waitWords(j.waiting, t), open: () => onOpen(`store:${j.store}`),
      stop: onStopInit ? { label: t('initStopTitle', { name: initProject(j) }), blocked: INIT_NO_STOP.includes(j.step) ? t('initStopRecording') : null, stopping: !!j.stopping, run: () => onStopInit(j) } : undefined,
    })),
    ...exports.filter(exportRunning).map((j): NavJob => ({
      key: j.id, label: t('navExporting', { project: j.project }), pct: j.phase === 'export' ? exportPercent(j) : null, waiting: waitWords(j.waiting, t),
      open: () => (onOpenProject ? onOpenProject(j.project) : onOpen(`project:${j.project}` as TabId)),
      stop: onStopExport ? { label: t('navExportStop', { project: j.project }), blocked: exportStoppable(j) || j.phase === 'stopping' ? null : t('navExportLate'), stopping: j.phase === 'stopping', run: () => onStopExport(j) } : undefined,
    })),
    ...more,
  ]
  return (
    <header ref={barRef} className={css.bar} aria-label={t('navLabel')}>
      <span className={css.history} data-idle={!history.canBack && !history.canForward ? '' : undefined}>
        <Button variant="ghost" size="sm" className={css.iconButton} aria-label={t('navBack')} title={t('navBack')} disabled={!history.canBack}
          icon={<IconChevronLeftOutlineRegular size={16} />} onClick={history.back} />
        <Button variant="ghost" size="sm" className={clsx(css.iconButton, css.forwardButton)} aria-label={t('navForward')} title={t('navForward')} disabled={!history.canForward}
          icon={<IconChevronRightOutlineRegular size={16} />} onClick={history.forward} />
      </span>
      <nav className={css.crumbs} aria-label={t('crumbsLabel')}>
        <ol className={css.crumbList} ref={crumbListRef} data-squeezed={squeezed || undefined}>
          {crumbs.map((c, i) => {
            const sep = i > 0 ? <IconChevronRightOutlineRegular size={12} className={css.crumbSep} aria-hidden="true" /> : null
            if (hidden.has(i)) {
              if (i !== firstHidden) return null
              return <li key="fold" className={css.crumbItem}>{sep}<FoldCrumb crumbs={crumbs.filter((_, j) => hidden.has(j))} t={t} /></li>
            }
            return (
              <li key={c.key} className={css.crumbItem}>
                {sep}
                <CrumbView crumb={c} current={i === crumbs.length - 1} t={t} onOpen={onOpen} />
              </li>
            )
          })}
        </ol>
      </nav>
      <AddressField buttonRef={addrRef} crumbs={crumbs} t={t}
        onFocus={() => { jumpFocusedRef.current = 'address' }}
        onBlur={(e) => { if (e.relatedTarget && e.relatedTarget !== jumpRef.current) jumpFocusedRef.current = null }}
        onClick={() => { jumpFocusedRef.current = null; setJumping('address') }} />
      <div ref={searchRef} className={css.pageSearch} role="search" data-nav-page-search />
      <span className={css.tools}>
        {navJobs.length > 0 ? <Jobs jobs={navJobs} t={t} /> : null}
        <button ref={jumpRef} type="button" className={css.jumpField}
          onFocus={() => { jumpFocusedRef.current = 'desktop' }}
          onBlur={(e) => { if (e.relatedTarget && e.relatedTarget !== addrRef.current) jumpFocusedRef.current = null }}
          onClick={() => { jumpFocusedRef.current = null; setJumping('desktop') }}
          aria-label={t('jumpTo')} title={t('jumpTo')} aria-haspopup="dialog" aria-keyshortcuts={isMac ? 'Meta+K' : 'Control+K'}>
          <IconSearchOutlineRegular size={14} className={css.jumpIcon} aria-hidden="true" />
          <span className={css.jumpText}>{t('jumpTo')}</span>
          <ShortcutKeys keys={[isMac ? '⌘' : 'Ctrl', 'K']} className={css.jumpKeys} />
        </button>
        <AddMenu items={add} t={t} />
        <NavMore t={t} always={!home} refreshing={refreshing} onRefresh={onRefresh} onOpen={onOpen} jobs={running} history={history} />
      </span>
      {jumping ? <JumpDialog here={jumping === 'address' ? crumbs : undefined} items={jump} sessions={sessions} onSession={(id) => { setJumping(false); onSession(id) }} t={t} onClose={() => setJumping(false)} onOpen={(id) => { setJumping(false); onOpen(id) }} /> : null}
    </header>
  )
}

/** A crumb: a link, the page showing, and a switcher when it has siblings. */
function CrumbView({ crumb: c, current, t, onOpen }: { crumb: Crumb, current: boolean, t: StorageT, onOpen: (id: TabId) => void }): ReactNode {
  const [open, setOpen] = useState(false)
  const switcher = !!c.siblings && c.siblings.length > 1
  const body = (
    <>
      {c.icon ? <span className={css.crumbIcon} aria-hidden="true">{c.icon}</span> : null}
      <span className={css.crumbLabel} data-flip-part={current ? 'crumb' : undefined}>{c.label}</span>
    </>
  )
  const menu = (anchor: ReactNode) => (
    <Menu open={open} onClose={() => setOpen(false)} portal autoFocus dense anchor={anchor} listClassName={clsx(css.switchList, css.moreList)}>
      {(c.siblings ?? []).map((s, i) => (
        <MenuItemButton key={s.id} current={s.id === c.id} separatorBefore={i > 0 && !!s.group && s.group !== c.siblings?.[i - 1]?.group}
          onSelect={() => { setOpen(false); if (s.id !== c.id) onOpen(s.id) }}>
          <span className={css.sibling}>
            <span className={css.siblingName}>{s.label}</span>
            {s.meta ? <span className={css.siblingMeta}>{s.meta}</span> : null}
          </span>
        </MenuItemButton>
      ))}
    </Menu>
  )
  if (current) {
    if (!switcher) return <span className={clsx(css.crumb, css.crumbCurrent)} aria-current="page">{body}</span>
    return menu(
      <button type="button" className={clsx(css.crumb, css.crumbCurrent)} aria-current="page" aria-haspopup="menu" aria-expanded={open}
        title={t('crumbSwitch', { name: c.label })} onClick={() => setOpen((v) => !v)}>
        {body}<IconChevronDownOutlineRegular size={12} className={css.crumbCaret} aria-hidden="true" />
      </button>,
    )
  }
  return (
    <span className={css.crumbPair}>
      {c.go ? <button type="button" className={css.crumb} onClick={c.go}>{body}</button> : <span className={css.crumb}>{body}</span>}
      {switcher ? menu(
        <button type="button" className={css.crumbMore} aria-label={t('crumbSwitch', { name: c.label })} title={t('crumbSwitch', { name: c.label })}
          aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <IconChevronDownOutlineRegular size={12} aria-hidden="true" />
        </button>,
      ) : null}
    </span>
  )
}

/** One running job in the nav: a Store's job or an Add project, with what opens it and its Stop. */
export interface NavJob {
  key: string
  label: string
  /** Whole percent, or null while it can't be told (an import that counts no bytes). */
  pct: number | null
  /** Set while its call waits its turn: why, in words (shown as "Waiting"). */
  waiting?: string | null | undefined
  open: () => void
  stop?: { label: string, blocked: string | null, stopping: boolean, run: () => Promise<unknown> } | undefined
}

/** The running jobs: one opens its page and has its Stop beside it; several open a list with a Stop under each. */
function Jobs({ jobs, t }: { jobs: readonly NavJob[], t: StorageT }): ReactNode {
  const [open, setOpen] = useState(false)
  const first = jobs[0]!
  const label = jobs.length === 1 ? first.label : t('jobsMore', { n: jobs.length })
  // the chip's share and bar follow a job that is under way; "Waiting" only when all of them wait
  const lead = jobs.find((j) => !j.waiting) ?? first
  const share = (j: NavJob) => (j.waiting ? ` · ${j.waiting}` : j.pct === null ? '' : ` ${j.pct}%`)
  const button = (
    <button type="button" className={css.jobs} title={jobs.map((j) => `${j.label}${share(j)}`).join('\n')}
      aria-haspopup={jobs.length > 1 ? 'menu' : undefined} aria-expanded={jobs.length > 1 ? open : undefined}
      onClick={() => (jobs.length === 1 ? first.open() : setOpen((v) => !v))}>
      <span className={css.jobsLabel}>{label}</span>
      {lead.waiting ? <span className={css.jobsShare}>{t('jobWaiting')}</span> : lead.pct !== null ? <span className={css.jobsShare}>{`${lead.pct}%`}</span> : null}
      <ProgressBar className={css.jobsTrack} percent={lead.pct} sweep={lead.pct === null && !lead.waiting} />
    </button>
  )
  if (jobs.length === 1) {
    return (
      <span className={css.jobsPair}>
        {button}
        {first.stop ? <StopIcon label={first.stop.label} blocked={first.stop.blocked} stopping={first.stop.stopping} stoppingLabel={t('upgradeStopping')} onStop={first.stop.run} /> : null}
      </span>
    )
  }
  return (
    <Menu open={open} onClose={() => setOpen(false)} portal autoFocus align="end" anchor={button} listClassName={css.moreList}>
      {jobs.flatMap((j, i) => [
        <MenuItemButton key={j.key} separatorBefore={i > 0} onSelect={() => { setOpen(false); j.open() }}>
          <span className={css.sibling}>
            <span className={css.siblingName}>{j.label}</span>
            <span className={css.siblingMeta} title={j.waiting ?? undefined}>{j.waiting ? t('jobWaiting') : j.pct === null ? '…' : `${j.pct}%`}</span>
          </span>
        </MenuItemButton>,
        j.stop ? (
          <MenuItemButton key={`${j.key}:stop`} icon={<IconStopFillRegular size={12} />} disabled={j.stop.stopping || j.stop.blocked !== null}
            disabledReason={j.stop.stopping ? t('upgradeStopping') : j.stop.blocked ?? undefined}
            onSelect={() => { setOpen(false); void j.stop!.run().catch(() => {}) }}>
            {t('jobStop')}
          </MenuItemButton>
        ) : null,
      ])}
    </Menu>
  )
}

const PHONE = '(max-width: 640px)'
const isPhone = () => typeof window === 'undefined' || typeof window.matchMedia !== 'function' || window.matchMedia(PHONE).matches
function subscribePhone(onChange: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {}
  const mq = window.matchMedia(PHONE)
  mq.addEventListener('change', onChange)
  return () => mq.removeEventListener('change', onChange)
}

/** Logs, Settings, Refresh (and on a phone Forward and every transfer) behind one "…": on a phone everywhere, and at every width on pages other than Home. */
function NavMore({ t, always, refreshing, onRefresh, onOpen, jobs, history }: {
  /** Shown at every width (a page without Home's head card), not only on a phone. */
  always: boolean
  history: NavHistory
  t: StorageT
  refreshing: boolean
  onRefresh?: (() => void) | undefined
  onOpen: (id: TabId) => void
  jobs: readonly StorageJob[]
}): ReactNode {
  const [open, setOpen] = useState(false)
  // Forward has its own arrow above a phone's width; the menu carries it only where that arrow folds.
  const phone = useSyncExternalStore(subscribePhone, isPhone, () => true)
  return (
    <Menu open={open} onClose={() => setOpen(false)} portal autoFocus align="end" listClassName={css.moreList}
      anchor={(
        <Button variant="ghost" size="sm" className={clsx(css.iconButton, css.moreTool)} data-always={always ? '' : undefined} aria-label={t('navMore')} title={t('navMore')}
          aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)} icon={<IconEllipsisOutlineRegular size={16} />}>
        </Button>
      )}>
      {phone ? <MenuItemButton icon={<IconChevronRightOutlineRegular size={14} />} disabled={!history.canForward} onSelect={() => { setOpen(false); history.forward() }}>{t('navForward')}</MenuItemButton> : null}
      <MenuItemButton separatorBefore={phone} icon={<LogsPanelIcon size={14} />} onSelect={() => { setOpen(false); onOpen('logs') }}>{t('navLogs')}</MenuItemButton>
      <MenuItemButton icon={<IconSettingsOutlineRegular size={14} />} onSelect={() => { setOpen(false); setupDialog.open() }}>{t('navSettings')}</MenuItemButton>
      {onRefresh ? (
        <MenuItemButton icon={<IconRefreshOutlineRegular size={14} />} disabled={refreshing} onSelect={() => { setOpen(false); onRefresh() }}>{t('refresh')}</MenuItemButton>
      ) : null}
      {jobs.map((j, i) => (
        <MenuItemButton key={j.id} separatorBefore={i === 0} icon={<StatusDot state="ongoing" size={10} />}
          onSelect={() => { setOpen(false); onOpen(`store:${j.store}`) }}>
          {`${j.store} · ${doingWords(j, t)} · ${jobPercent(j)}%`}
        </MenuItemButton>
      ))}
    </Menu>
  )
}

/** The ancestors folded out of the strip, behind one "…" crumb. */
function FoldCrumb({ crumbs, t }: { crumbs: readonly Crumb[], t: StorageT }): ReactNode {
  const [open, setOpen] = useState(false)
  return (
    <Menu open={open} onClose={() => setOpen(false)} portal autoFocus dense listClassName={css.moreList}
      anchor={(
        <button type="button" className={clsx(css.crumb, css.crumbFold)} aria-label={t('crumbHidden')} title={t('crumbHidden')}
          aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <IconEllipsisOutlineRegular size={14} aria-hidden="true" />
        </button>
      )}>
      {crumbs.map((c, i) => (
        <MenuItemButton key={c.key} icon={i === 0 && c.key === 'root' ? <HomeIcon size={14} /> : undefined} disabled={!c.go} onSelect={() => { setOpen(false); c.go?.() }}>{c.label}</MenuItemButton>
      ))}
    </Menu>
  )
}

type AddressMode = 'all' | 'no-earlier' | 'ellipsis-trail' | 'no-ellipsis' | 'cur-only'

function addressModes(n: number): AddressMode[] {
  if (n >= 4) return ['all', 'no-earlier', 'ellipsis-trail', 'no-ellipsis', 'cur-only']
  if (n === 3) return ['all', 'ellipsis-trail', 'no-ellipsis', 'cur-only']
  if (n === 2) return ['all', 'cur-only']
  return ['cur-only']
}

/** Option C phone address field: collapses ancestors before ever ellipsizing the current page; opens Jump to with Where you are first. */
function AddressField({ buttonRef, crumbs, t, onClick, onFocus, onBlur }: {
  buttonRef?: RefObject<HTMLButtonElement | null>
  crumbs: readonly Crumb[]
  t: StorageT
  onClick: () => void
  onFocus?: () => void
  onBlur?: (e: React.FocusEvent<HTMLButtonElement>) => void
}): ReactNode {
  const cur = crumbs[crumbs.length - 1]!
  const trail = crumbs.slice(1, -1)
  const earlier = trail.slice(0, -1)
  const parent = trail[trail.length - 1]
  const path = crumbs.map((c) => c.key).join('\u0000')
  const modes = useMemo(() => addressModes(crumbs.length), [crumbs.length])
  const [widthTick, setWidthTick] = useState(0)
  const [stepState, setStepState] = useState({ key: '', n: 0 })
  const stepKey = `${path}|${widthTick}`
  const step = stepState.key === stepKey ? stepState.n : 0
  const mode = modes[Math.min(step, modes.length - 1)]!
  const squeezed = step >= modes.length
  const localRef = useRef<HTMLButtonElement>(null)
  const ref = buttonRef ?? localRef
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || typeof el.getClientRects !== 'function' || el.getClientRects().length === 0) return
    if (el.scrollWidth > el.clientWidth + 1 && step < modes.length) setStepState({ key: stepKey, n: step + 1 })
  })
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    let w = el.clientWidth
    const ro = new ResizeObserver(() => {
      if (el.clientWidth !== w) {
        w = el.clientWidth
        setWidthTick((n) => n + 1)
      }
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  const showHome = mode !== 'cur-only'
  const showEarlier = mode === 'all' && earlier.length > 0
  const showEllipsis = (mode === 'no-earlier' && earlier.length > 0) || (mode === 'ellipsis-trail' && trail.length > 0)
  const showParent = (mode === 'all' || mode === 'no-earlier') && !!parent
  return (
    <button ref={ref} type="button" className={css.addrField} data-squeezed={squeezed || undefined}
      onClick={onClick} onFocus={onFocus} onBlur={onBlur}
      aria-label={t('jumpTo')} title={t('jumpTo')}
      aria-description={t('crumbsDesc', { path: crumbs.map((c) => c.label).join(' › ') })}
      aria-haspopup="dialog" aria-keyshortcuts={isMac ? 'Meta+K' : 'Control+K'}>
      {showHome ? (
        <>
          <span className={css.addrHome}><HomeIcon /></span>
          {crumbs.length > 1 ? <IconChevronRightOutlineRegular size={12} className={css.crumbSep} aria-hidden="true" /> : null}
        </>
      ) : null}
      {showEarlier ? (
        <>
          <span className={css.addrEarlier}>{earlier.map((c) => c.label).join(' › ')}</span>
          <IconChevronRightOutlineRegular size={12} className={css.crumbSep} aria-hidden="true" />
        </>
      ) : null}
      {showEllipsis ? (
        <>
          <span className={css.addrEllipsis} aria-hidden="true">…</span>
          <IconChevronRightOutlineRegular size={12} className={css.crumbSep} aria-hidden="true" />
        </>
      ) : null}
      {showParent ? (
        <>
          <span className={css.addrParent}>{parent.label}</span>
          <IconChevronRightOutlineRegular size={12} className={css.crumbSep} aria-hidden="true" />
        </>
      ) : null}
      <span className={css.addrHere} aria-current="page" data-flip-part="crumb">{cur.label}</span>
      <IconSearchOutlineRegular size={14} className={css.addrSearch} aria-hidden="true" />
    </button>
  )
}

function AddMenu({ items, t }: { items: readonly AddItem[], t: StorageT }): ReactNode {
  const [open, setOpen] = useState(false)
  return (
    <Menu open={open} onClose={() => setOpen(false)} portal autoFocus align="end" listClassName={css.moreList}
      anchor={(
        <Button variant="outline" size="sm" className={css.addButton} icon={<IconPlusOutlineRegular size={13} />} aria-haspopup="menu" aria-expanded={open}
          aria-label={t('addMenu')} onClick={() => setOpen((v) => !v)}><span className={css.addText}>{t('addMenu')}</span></Button>
      )}>
      {items.map((x) => <MenuItemButton key={x.id} icon={x.icon} separatorBefore={!!x.group} disabled={!!x.disabledReason} disabledReason={x.disabledReason}
        onSelect={() => { setOpen(false); x.run() }}>{x.label}</MenuItemButton>)}
    </Menu>
  )
}

/** The most results Jump to lists at once. */
const JUMP_MAX = 60

const noSubscription = () => () => {}
const noCatalog = () => undefined

// Jump to's rows follow the query (docs/specs/continuous-transitions.md, 8):
// a row that still matches slides to its new rank, a row that newly matches
// fades in. Typing is keyboard-paced, so moves are short and never throttled;
// only a change of the query moves them, never a catalog refresh.
const JUMP_MOVE_MS = [180, 240] as const
const jumpMoves = new WeakMap<Element, Animation>()

/** The rows' tops in the list's content (scroll included), where they are on screen now. */
function jumpTops(list: HTMLElement): Map<string, number> {
  const base = list.getBoundingClientRect().top - list.scrollTop
  const tops = new Map<string, number>()
  for (const el of list.querySelectorAll<HTMLElement>('[data-jump-key]')) tops.set(el.dataset.jumpKey!, el.getBoundingClientRect().top - base)
  return tops
}

function useJumpMotion(listRef: RefObject<HTMLDivElement | null>, q: string): () => void {
  const before = useRef<Map<string, number> | null>(null)
  useLayoutEffect(() => {
    const from = before.current
    before.current = null
    const list = listRef.current
    if (!from || !list) return
    const still = reducedMotion()
    const ms = JUMP_MOVE_MS[isTouchLayout() ? 1 : 0]
    const els = [...list.querySelectorAll<HTMLElement>('[data-jump-key]')]
    // a new keystroke takes over from wherever the rows are: `from` was read with the running moves applied
    for (const el of els) { jumpMoves.get(el)?.cancel(); cancelMotion(el) }
    const to = jumpTops(list)
    for (const el of els) {
      const prev = from.get(el.dataset.jumpKey!)
      if (prev === undefined) { fade(el, 'in', { from: 0.35, duration: still ? FADE_MS : ms }); continue }
      const dy = prev - to.get(el.dataset.jumpKey!)!
      if (still || Math.abs(dy) < 0.5) continue
      const a = el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: ms, easing: EASE_MOVE })
      jumpMoves.set(el, a)
    }
  }, [listRef, q])
  // call just before the query changes
  return () => { if (listRef.current && typeof Element.prototype.animate === 'function') before.current = jumpTops(listRef.current) }
}

/** Jump to: a filtered list of everything, opened with Enter or a click. */
function JumpDialog({ here, items, sessions, onSession, t, onClose, onOpen }: { here?: readonly Crumb[] | undefined, items: readonly JumpItem[], sessions: SessionsSource | undefined, onSession: (id: string) => void, t: StorageT, onClose: () => void, onOpen: (id: TabId) => void }): ReactNode {
  const [q, setQ] = useState('')
  const [cursor, setAt] = useState(0)
  const catalog = useSyncExternalStore(sessions?.subscribe ?? noSubscription, sessions?.getSnapshot ?? noCatalog)
  const listRef = useRef<HTMLDivElement>(null)
  const armMotion = useJumpMotion(listRef, q)
  const hits = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
    // byId may retain summaries outside the selectable catalog (e.g. a focused session).
    const available = (catalog?.ids ?? []).flatMap(id => {
      const row = catalog?.byId?.[id]
      if (!row) return []
      const projected = catalog?.projectionsBySession?.[id]?.values?.title
      const label = typeof projected === 'string' && projected.trim() ? projected : row.displayTitle || row.title || id
      return [{ sessionId: id, id, group: t('jumpSessions'), label, where: id }]
    })
    // Option C: with nothing typed, where you are comes first (immediate parent first with a back chevron), then the pages beside it.
    const cur = here?.[here.length - 1]
    const ancestors = here ? here.slice(0, -1) : []
    const parentIdx = ancestors.length - 1
    const local: (JumpItem & { run?: (() => void) | undefined })[] = !here || words.length ? [] : [
      ...ancestors.map((c, i) => ({
        id: (c.id ?? c.key) as TabId,
        group: t('jumpHere'),
        label: c.label,
        where: here.slice(0, i).map((x) => x.label).join(' › '),
        icon: i === parentIdx ? <IconChevronLeftOutlineRegular size={14} /> : i === 0 ? <HomeIcon size={14} /> : undefined,
        run: c.go,
      })).reverse(),
      ...(cur?.siblings ?? []).filter((x) => x.id !== cur?.id).map((x) => ({ id: x.id, group: t('navBeside'), label: x.label, where: x.meta ?? '' })),
    ]
    const localIds = new Set(local.map((x) => x.id))
    const entries = [...local, ...(localIds.size ? items.filter((x) => !localIds.has(x.id)) : items), ...available]
    return rankJump(entries, q).slice(0, JUMP_MAX)
  }, [here, items, catalog, q, t])
  const at = Math.max(0, Math.min(cursor, hits.length - 1))
  const activate = (hit: (typeof hits)[number]) => 'run' in hit && typeof hit.run === 'function' ? (onClose(), hit.run()) : 'sessionId' in hit ? onSession(hit.sessionId) : onOpen(hit.id)
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${at}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [at])
  const optionId = (i: number) => `lfs-jump-${i}`
  return (
    <Modal open headless onClose={onClose} title={t('jumpTitle')} className={css.jumpDialog}>
      <div className={css.jumpQuery}>
        <IconSearchOutlineRegular size={16} className={css.jumpIcon} aria-hidden="true" />
        <input className={css.jumpInput} value={q} autoFocus spellCheck={false} autoComplete="off" placeholder={t('jumpPlaceholder')}
          role="combobox" aria-expanded="true" aria-controls="lfs-jump-list" aria-label={t('jumpTitle')}
          aria-activedescendant={hits.length ? optionId(at) : undefined}
          onChange={(e) => { armMotion(); setQ(e.target.value); setAt(0) }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setAt(Math.min(at + 1, Math.max(0, hits.length - 1))) }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(Math.max(0, at - 1)) }
            else if (e.key === 'Enter') { e.preventDefault(); const hit = hits[at]; if (hit) activate(hit) }
          }} />
      </div>
      <div ref={listRef} id="lfs-jump-list" className={css.jumpList} role="listbox" aria-label={t('jumpTitle')}>
        {hits.length === 0 && q.trim() ? <p className={css.jumpNothing}>{t('jumpNothing', { q: q.trim() })}</p> : null}
        {hits.map((x, i) => (
          <div key={`${x.group}:${x.id}`} role="presentation">
            {i === 0 || hits[i - 1]!.group !== x.group ? <div className={css.jumpGroup} role="presentation" data-jump-key={`group:${x.group}`}>{x.group}</div> : null}
            <div id={optionId(i)} data-index={i} data-jump-key={`${x.group}:${x.id}`} role="option" aria-selected={i === at} className={css.jumpItem} data-active={i === at || undefined}
              onMouseMove={() => { if (i !== at) setAt(i) }} onClick={() => activate(x)}>
              {'icon' in x && x.icon ? <span className={css.jumpItemIcon} aria-hidden="true">{x.icon}</span> : null}
              <span className={css.jumpItemName}>{x.label}</span>
              <span className={css.jumpItemWhere}>{x.where}</span>
            </div>
          </div>
        ))}
      </div>
    </Modal>
  )
}
