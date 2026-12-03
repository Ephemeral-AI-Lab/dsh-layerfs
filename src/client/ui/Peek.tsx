/**
 * The Peek: one item's summary in an overlay panel at the page's right edge.
 * `Page` owns the dock over its scroll column; a `Peek` rendered anywhere
 * inside the page portals into it, and while one is there the dock opens
 * over the page (which keeps its width), grown from the row that opened it. Its left edge drags it wider or
 * narrower (←/→ on the focused edge, double-click resets); the width is kept
 * for every page. On a phone it is a full-height sheet.
 * Without a dock (a page that has none) the Peek draws where it is rendered.
 *
 * The parts are shared by every kind of item: a head (icon tile, name, state,
 * one line under it, ×), stat tiles, titled lists of items, a note, and the
 * action row (the main action filled, Open → at the end). Esc closes; ↑/↓
 * move to the next row of the table it peeks. Every word is a prop.
 */
import { createContext, useContext, useEffect, useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import clsx from 'clsx'
import { IconChevronRightOutlineRegular, IconCloseOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import { usePeekMotion } from './peek-motion.ts'
import { useScrollFeedback } from './use-scroll-feedback.ts'
import scrollCss from './scroll-feedback.module.css'
import css from './peek.module.css'

/** The page's dock: the element Peeks portal into, and a hold that opens it while a Peek is mounted. */
export interface PeekSlotValue {
  el: HTMLElement | null
  hold: () => () => void
  /** The dock's width in px, and setting it (clamped to the page; `save` keeps it). */
  width: number
  resize: (width: number, save: boolean) => void
}

/** Where the dock starts and how far ←/→ move its edge. */
const PEEK_DEFAULT = 480
const PEEK_STEP = 24

export const PeekSlot = createContext<PeekSlotValue | null>(null)

export type PeekTone = 'success' | 'warning' | 'danger' | 'accent' | 'neutral'

export interface PeekProps {
  /** Accessible name of the panel (the item's name). */
  label: string
  icon: ReactNode
  /** The icon tile's tint: the item's kind or state (a project, ready Store or running Sandbox light blue, a broken one red); gray without. */
  iconTone?: PeekTone | undefined
  /** A small state dot on the tile's corner (a machine keeps its brand mark on gray). */
  iconDot?: PeekTone | undefined
  title: string
  mono?: boolean | undefined
  /** Beside the title: a state chip. */
  state?: ReactNode
  /** One line under the title. */
  sub?: ReactNode
  closeLabel: string
  /** The drag edge's accessible name ("Resize panel"). */
  resizeLabel: string
  onClose: () => void
  /** ↑/↓: the next or previous row of the table. */
  onMove?: ((delta: number) => void) | undefined
  /** The action row; `open` is the link to the item's page at its end. */
  actions?: ReactNode
  open?: { label: string, onClick: () => void } | undefined
  /** Reset focus to the panel when this changes (the item shown). */
  focusKey?: string | undefined
  className?: string | undefined
  data?: Record<`data-${string}`, string | undefined> | undefined
  children?: ReactNode
}

export function Peek({ label, icon, iconTone, iconDot, title, mono, state, sub, closeLabel, resizeLabel, onClose, onMove, actions, open, focusKey, className, data, children }: PeekProps): ReactNode {
  const onScroll = useScrollFeedback()
  const slot = useContext(PeekSlot)
  const hold = slot?.hold
  useLayoutEffect(() => hold?.(), [hold])
  const ref = useRef<HTMLElement | null>(null)
  useEffect(() => { ref.current?.focus({ preventScroll: true }) }, [focusKey ?? title, slot?.el])
  // grow from the row that opened it, shrink back on close (peek-motion.ts)
  usePeekMotion(ref, slot?.el ?? null, title, focusKey ?? title)
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.defaultPrevented) return
    if (e.key === 'Escape') { e.preventDefault(); onClose(); return }
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && onMove) {
      const target = e.target as Element
      if (target.closest('input, textarea, select, [role="menu"]')) return
      e.preventDefault()
      onMove(e.key === 'ArrowDown' ? 1 : -1)
    }
  }
  const panel = (
    <aside ref={ref} onScroll={onScroll} className={clsx(css.peek, scrollCss.scroll, !slot && css.inline, className)} tabIndex={-1} aria-label={label} onKeyDown={onKeyDown} data-peek="" {...data}>
      <header className={css.head}>
        <span className={css.icon} data-tone={iconTone} aria-hidden="true">{icon}</span>
        <span className={css.titles}>
          <span className={css.titleRow}>
            <h2 className={css.title} data-mono={mono || undefined} title={title}>{title}</h2>
            {state}
          </span>
          {sub ? <span className={css.sub}>{sub}</span> : null}
        </span>
        <button type="button" className={css.close} aria-label={closeLabel} title={closeLabel} onClick={onClose} data-peek-close="">
          <IconCloseOutlineRegular size={14} />
        </button>
      </header>
      {children}
      {actions || open ? (
        <div className={css.actions} data-peek-actions="">
          {actions && <div className={css.actionGroup}>{actions}</div>}
          {open ? (
            <button type="button" className={css.open} onClick={open.onClick} data-peek-open="">
              {open.label}<IconChevronRightOutlineRegular size={13} />
            </button>
          ) : null}
        </div>
      ) : null}
    </aside>
  )
  if (!slot) return panel
  return slot.el ? createPortal(<><PeekEdge slot={slot} label={resizeLabel} />{panel}</>, slot.el) : null
}

/** The dock's left edge: drag (or ←/→) to make the Peek wider or narrower. */
function PeekEdge({ slot, label }: { slot: PeekSlotValue, label: string }): ReactNode {
  /** Where the drag started; a press that does not move is a click (double-click resets). */
  const drag = useRef<{ x: number, moved: boolean } | null>(null)
  const widthAt = (x: number) => (slot.el?.getBoundingClientRect().right ?? x) - x
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { x: e.clientX, moved: false }
  }
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d) return
    if (!d.moved && Math.abs(e.clientX - d.x) < 3) return
    if (!d.moved) { d.moved = true; e.currentTarget.dataset.dragging = '' }
    slot.resize(widthAt(e.clientX), false)
  }
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    drag.current = null
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
    delete e.currentTarget.dataset.dragging
    if (d?.moved) slot.resize(widthAt(e.clientX), true)
  }
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowLeft' ? PEEK_STEP : e.key === 'ArrowRight' ? -PEEK_STEP : 0
    if (step) { e.preventDefault(); slot.resize(slot.width + step, true) }
    else if (e.key === 'Home' || e.key === 'Enter') { e.preventDefault(); slot.resize(PEEK_DEFAULT, true) }
  }
  return (
    <div className={css.edge} role="separator" aria-orientation="vertical" aria-label={label} title={label}
      aria-valuenow={slot.width} tabIndex={0} data-peek-edge=""
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
      onDoubleClick={() => slot.resize(PEEK_DEFAULT, true)} onKeyDown={onKeyDown} />
  )
}

export interface PeekStat {
  key?: string
  label: string
  value: ReactNode
  /** 0..1: a thin bar under the value. */
  meter?: number | null | undefined
  title?: string | undefined
  tone?: PeekTone | undefined
}

/** Two columns of small tiles: a label over its value, with an optional meter. */
export function PeekStats({ items }: { items: readonly (PeekStat | null | false | undefined)[] }): ReactNode {
  const shown = items.filter((x): x is PeekStat => !!x)
  if (!shown.length) return null
  return (
    <dl className={css.stats} data-peek-stats="" data-count={shown.length}>
      {shown.map((s) => {
        const share = s.meter == null ? null : Math.max(0, Math.min(1, s.meter))
        return (
          <div key={s.key ?? s.label} className={css.stat} data-tone={s.tone} title={s.title}>
            <dt className={css.statLabel}>{s.label}</dt>
            <dd className={css.statValue}>{s.value}</dd>
            {share != null ? (
              <dd className={css.meter} data-tone={share > 0.9 ? 'danger' : share > 0.75 ? 'warning' : undefined} aria-hidden="true">
                <span style={{ width: `${(share * 100).toFixed(1)}%` }} />
              </dd>
            ) : null}
          </div>
        )
      })}
    </dl>
  )
}

export interface PeekFact {
  key?: string
  label: string
  value: ReactNode
  /** Before the value: a small glyph (the Store's kind, the machine's OS). */
  icon?: ReactNode
  /** The value opens its page. */
  onClick?: (() => void) | undefined
  title?: string | undefined
  mono?: boolean | undefined
  /** After the value, muted ("SQLite", "+2"). */
  aside?: ReactNode
}

/** Label-and-value lines ("Store", "Runs on", "Created"); a value that opens its page is a link. */
export function PeekFacts({ items }: { items: readonly (PeekFact | null | false | undefined)[] }): ReactNode {
  const shown = items.filter((x): x is PeekFact => !!x)
  if (!shown.length) return null
  return (
    <dl className={css.facts} data-peek-facts="">
      {shown.map((f) => {
        const body = <>{f.icon ? <span className={css.factIcon} aria-hidden="true">{f.icon}</span> : null}<span className={css.factText} data-mono={f.mono || undefined}>{f.value}</span></>
        return (
          <div key={f.key ?? f.label} className={css.fact}>
            <dt className={css.factLabel}>{f.label}</dt>
            <dd className={css.factValue} title={f.title}>
              {f.onClick ? <button type="button" className={css.factLink} onClick={f.onClick}>{body}</button> : body}
              {f.aside ? <span className={css.factAside}>{f.aside}</span> : null}
            </dd>
          </div>
        )
      })}
    </dl>
  )
}

/** A titled list: its count as a badge, its add verb at the end of the head, then its items (or its empty line). */
export function PeekSection({ title, count, action, empty, more, children, data }: {
  title: string, count?: number | string | null | undefined, action?: ReactNode, empty?: ReactNode
  /** Under the list: "+N more" and the like. */
  more?: ReactNode
  children?: ReactNode
  data?: Record<`data-${string}`, string | undefined> | undefined
}): ReactNode {
  return (
    <section className={css.section} aria-label={title} {...data}>
      <header className={css.sectionHead}>
        <h3 className={css.sectionTitle}>{title}</h3>
        {count != null ? <span className={css.count}>{count}</span> : null}
        {action ? <span className={css.sectionAction}>{action}</span> : null}
      </header>
      {children ?? (empty ? <p className={css.empty}>{empty}</p> : null)}
      {more ? <div className={css.more}>{more}</div> : null}
    </section>
  )
}

/** The items of a PeekSection. */
export function PeekItems({ children }: { children: ReactNode }): ReactNode {
  return <ul className={css.items}>{children}</ul>
}

/** One item: its glyph or dot, its name, a muted detail, then what sits at its end; a button when it opens something. */
export function PeekItem({ icon, tone, name, mono, sub, meta, end, trailing, onClick, title, disabled, data }: {
  icon?: ReactNode
  /** A state dot before the name (instead of, or after, the icon). */
  tone?: PeekTone | undefined
  name: ReactNode
  mono?: boolean | undefined
  /** A second, muted line under the name (a Workspace's project, Branch and Commit). */
  sub?: ReactNode
  meta?: ReactNode
  end?: ReactNode
  /** After the end, outside the item's button: a remove ×. */
  trailing?: ReactNode
  onClick?: (() => void) | undefined
  title?: string | undefined
  disabled?: boolean | undefined
  data?: Record<`data-${string}`, string | undefined> | undefined
}): ReactNode {
  const body = (
    <>
      {icon ? <span className={css.itemIcon} aria-hidden="true">{icon}</span> : null}
      {sub
        ? <span className={css.itemText}><span className={css.itemName} data-mono={mono || undefined}>{name}</span><span className={css.itemSub}>{sub}</span></span>
        : <span className={css.itemName} data-mono={mono || undefined}>{name}</span>}
      {meta ? <span className={css.itemMeta}>{meta}</span> : <span className={css.itemGrow} />}
      {end != null && end !== false ? <span className={css.itemEnd}>{end}</span> : null}
    </>
  )
  return (
    <li className={css.itemRow} {...data}>
      {onClick
        ? <button type="button" className={css.item} title={title} disabled={disabled} onClick={onClick}>{body}</button>
        : <div className={css.item} title={title}>{body}</div>}
      {trailing}
    </li>
  )
}

/** A small text verb in a section's head ("+ New session"). */
export function PeekLink({ children, icon, onClick, disabled, title, data }: {
  children: ReactNode, icon?: ReactNode, onClick: () => void, disabled?: boolean | undefined, title?: string | undefined
  data?: Record<`data-${string}`, string | undefined> | undefined
}): ReactNode {
  return <button type="button" className={css.link} onClick={onClick} disabled={disabled} title={title} {...data}>{icon}{children}</button>
}

/** A line that says why the item needs you, in its tone. */
export function PeekNote({ tone, children }: { tone: 'danger' | 'warning' | 'neutral', children: ReactNode }): ReactNode {
  return <div className={css.note} data-tone={tone}>{children}</div>
}

/** A chip: a state with its dot, or a short fact or name with its small glyph (a branch, a project, "6 uncommitted"). */
export function PeekChip({ tone, label, dot, icon, mono, title }: {
  tone: PeekTone, label: string, dot?: boolean, icon?: ReactNode, mono?: boolean | undefined, title?: string | undefined
}): ReactNode {
  return (
    <span className={css.chip} data-tone={tone} data-mono={mono || undefined} title={title}>
      {icon ? <span className={css.chipIcon} aria-hidden="true">{icon}</span> : null}
      {label}
    </span>
  )
}
