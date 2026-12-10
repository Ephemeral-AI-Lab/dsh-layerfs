/** Home identity, primary need, disclosure and underline inventory tabs. */
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { FishLogo, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import { LayerfsGlyph } from '../overview/glyph.tsx'
import { tabName } from '../ui/TabBar.tsx'
import { useModalQuiet } from '../ui/modal-quiet.ts'
import css from './HomeHero.module.css'

/** The LayerFS × DSH lockup: each mark beside its name (brand names, not copy). */
export function BrandLockup(): ReactNode {
  return (
    <span className={css.lockup} aria-hidden="true">
      <LayerfsGlyph size={30} />
      <span className={css.word}>Layer<span className={css.fs}>FS</span></span>
      <span className={css.times}>×</span>
      <span className={css.fish}><FishLogo size={32} /></span>
      <span className={css.word}>DSH</span>
    </span>
  )
}

export interface HeroTab {
  key: string
  label: string
  count?: number | string | null | undefined
  hint?: string | undefined
}

/** The id of a tab's panel, for `aria-controls`. */
export const panelId = (key: string) => `ov-panel-${key}`

export function HomeHero({ title, identity, titleAside, titleDetail, tone, signal, headline, headlineTip, reason, actions, tools, toolsLabel, tabs, active, onSelect, tabsLabel, tabActions, notices }: {
  title: string
  /** Optional runtime recovery action. */
  identity?: ReactNode
  /** Optional inline disclosure beside the title (e.g. Docker status). */
  titleAside?: ReactNode
  /** Shown under the card (not in it), so the card keeps its height. */
  titleDetail?: ReactNode
  /** Semantic severity of the active primary need, when present. */
  tone?: 'danger' | 'warning' | 'neutral' | undefined
  /** Interactive problem/warning indicator (omitted when healthy). */
  signal?: ReactNode
  /** What needs you most, or that all is well. */
  headline?: ReactNode
  /** The headline (and its reason) in full, as the pill's tip: a cut pill still reads whole (finding G). */
  headlineTip?: string | undefined
  /** Why, in one plain line beside the pill: the same line the page shows (finding P). */
  reason?: string | undefined
  /** The verb that fixes the headline, and how many more need you. */
  actions?: ReactNode
  /** The home's pages (Doctor, Logs, Settings) and Refresh, in the card's top right. */
  tools: ReactNode
  toolsLabel: string
  tabs: readonly [HeroTab, ...HeroTab[]]
  active: string
  onSelect: (key: string) => void
  tabsLabel: string
  /** The selected tab's actions, at the right end of the tab bar. */
  tabActions?: ReactNode
  /** Remaining notices, immediately after the disclosure button. */
  notices?: ReactNode
}): ReactNode {
  const quiet = useModalQuiet()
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

  return (
    <>
      <div className={css.toolbar}>
        <div ref={tabList} className={css.tabList} role="tablist" aria-label={tabsLabel}>
          {tabs.map((tab, i) => {
            const selected = tab.key === active
            return (
              <Tooltip key={tab.key} label={tabName(tab)} disabled={tab.count == null || quiet} side="bottom" delayMs={160} portal>
                <button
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
              </Tooltip>
            )
          })}
        </div>
        {tabActions ? <div className={css.actions}>{tabActions}</div> : null}
      </div>

      <header className={css.hero} data-tone={alert}>
        <div className={css.heroTop}>
          <div className={css.heading}>
            {/* the page's name for assistive technology; the lockup is what shows */}
            <h1 className={css.title}><span className={css.srOnly}>{title}</span><BrandLockup /></h1>
            {identity}
            {titleAside}
          </div>
          <div role="group" className={css.tools} aria-label={toolsLabel}>{tools}</div>
          {/* one line, always there: the card keeps its height whether or not something needs you */}
          <div className={css.status} data-alert={alert}>
            {alert && (signal || headline) ? (
              <>
                <span className={css.alert} data-tone={alert} title={headlineTip ?? (typeof headline === 'string' ? headline : undefined)}>
                  {signal ? <span className={css.signalWrap}>{signal}</span> : null}
                  {headline ? <span className={css.headline}>{headline}</span> : null}
                </span>
                {reason ? <span className={css.reason} title={reason}>{reason}</span> : null}
              </>
            ) : (
              <>
                {signal ? <span className={css.signalWrap}>{signal}</span> : null}
                {headline ? <span className={css.headline}>{headline}</span> : null}
              </>
            )}
            {actions}
          </div>
        </div>
      </header>
      {titleDetail}
      {notices}
    </>
  )
}
