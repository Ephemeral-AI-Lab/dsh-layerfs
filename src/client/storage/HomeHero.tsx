/** Home's tabs, and under them one unframed line when something needs you (design spec 2026-12-11: no hero card). */
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { tabName } from '../ui/TabBar.tsx'
import css from './HomeHero.module.css'

export interface HeroTab {
  key: string
  label: string
  count?: number | string | null | undefined
  hint?: string | undefined
}

/** The id of a tab's panel, for `aria-controls`. */
export const panelId = (key: string) => `ov-panel-${key}`

export function HomeHero({ title, identity, titleAside, titleDetail, tone, signal, headline, headlineTip, reason, actions, tabs, active, onSelect, tabsLabel, tabActions, notices }: {
  /** The page's name, for assistive technology (the nav bar shows it). */
  title: string
  /** Optional runtime recovery action, at the start of the problem line. */
  identity?: ReactNode
  /** Optional inline disclosure on the problem line (e.g. Docker status). */
  titleAside?: ReactNode
  /** Shown under the problem line. */
  titleDetail?: ReactNode
  /** Semantic severity of the active primary need, when present. */
  tone?: 'danger' | 'warning' | 'neutral' | undefined
  /** Interactive problem/warning indicator (omitted when healthy). */
  signal?: ReactNode
  /** What needs you most, or that all is well. */
  headline?: ReactNode
  /** The headline (and its reason) in full, as its tip. */
  headlineTip?: string | undefined
  /** Why, in plain words beside the headline: the same line the page shows (finding P). */
  reason?: string | undefined
  /** The verb that fixes the headline, and how many more need you. */
  actions?: ReactNode
  tabs: readonly [HeroTab, ...HeroTab[]]
  active: string
  onSelect: (key: string) => void
  tabsLabel: string
  /** The selected tab's actions, at the right end of the tab bar. */
  tabActions?: ReactNode
  /** Remaining notices, immediately after the disclosure button. */
  notices?: ReactNode
}): ReactNode {
  const tabList = useRef<HTMLDivElement>(null)
  // A phone's tab strip scrolls sideways: bring the tab just chosen fully into sight.
  useEffect(() => {
    const list = tabList.current
    if (!list || list.scrollWidth <= list.clientWidth) return
    const tab = list.querySelector<HTMLElement>('[data-active]')
    if (!tab) return
    const edge = list.getBoundingClientRect()
    const box = tab.getBoundingClientRect()
    if (box.left < edge.left) list.scrollLeft -= edge.left - box.left
    else if (box.right > edge.right) list.scrollLeft += box.right - edge.right
  }, [active])

  const onTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return
    e.preventDefault()
    const next = e.key === 'Home' ? 0
      : e.key === 'End' ? tabs.length - 1
        : (index + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length
    const target = tabs[next]
    if (!target) return
    onSelect(target.key)
    document.getElementById(`ov-tab-${target.key}`)?.focus()
  }

  const alert = tone && tone !== 'neutral' ? tone : undefined
  // one line under the tabs, only when something needs you (no card, no all-clear sentence)
  const line = !!(identity || titleAside || signal || headline || actions)

  return (
    <>
      <h1 className={css.srOnly}>{title}</h1>
      <div className={css.toolbar}>
        <div ref={tabList} className={css.tabList} role="tablist" aria-label={tabsLabel}>
          {tabs.map((tab, i) => {
            const selected = tab.key === active
            return (
              <button
                key={tab.key}
                id={`ov-tab-${tab.key}`}
                data-key={tab.key}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={panelId(tab.key)}
                tabIndex={selected ? 0 : -1}
                className={css.tab}
                data-active={selected || undefined}
                aria-label={tabName(tab)}
                onClick={() => onSelect(tab.key)}
                onKeyDown={(e) => onTabKeyDown(e, i)}
              >
                <span className={css.tabLabel}>
                  <span className={css.label} data-text={tab.label}><span>{tab.label}</span></span>
                </span>
                {tab.hint ? <span className={css.srOnly}>, {tab.hint}</span> : null}
              </button>
            )
          })}
        </div>
        {tabActions ? <div className={css.actions}>{tabActions}</div> : null}
      </div>

      {line ? (
        <div className={css.status} data-alert={alert}>
          {identity}
          {titleAside}
          {signal ? <span className={css.signalWrap}>{signal}</span> : null}
          {headline ? <span className={css.headline} title={alert ? headlineTip ?? (typeof headline === 'string' ? headline : undefined) : undefined}>{headline}</span> : null}
          {alert && reason ? <span className={css.reason}>{reason}</span> : null}
          {actions}
        </div>
      ) : null}
      {titleDetail}
      {notices}
    </>
  )
}
