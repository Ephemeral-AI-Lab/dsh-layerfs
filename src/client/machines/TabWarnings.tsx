/**
 * Tab warning marks and tooltip (DESIGN-zh.md §5.6, scheme 2: dot + count per
 * warning kind). Wraps `TabBar` without modifying it: reads `[role=tab][data-key]`
 * geometry on 120 ms hover or immediate keyboard focus, and passes marks/a11y
 * text through `TabBar`'s existing `count` and `hint` props.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { StatusDot } from '../ui/index.tsx'
import type { TabItem } from '../ui/TabBar.tsx'
import { useMachinesMaybe, type Translate } from './context.tsx'
import { locales } from './locale.ts'
import { gib, sandboxState, type SandboxStateInput } from './model.ts'
import { LOW_SPACE_SHARE } from './space.ts'
import css from './machines.module.css'

export const NAMES_SHOWN = 3
export { LOW_SPACE_SHARE }
export const TAB_TIP_DELAY_MS = 120

export type TabWarnKind = 'stopped' | 'machineDown' | 'machineStopped' | 'lowSpace' | 'storeDanger' | 'storeWarning'

export interface TabWarning {
  kind: TabWarnKind
  dot: 'error' | 'idle' | 'warning'
  n: number
  line: string
}

export interface MachineWarningInput {
  name: string
  title?: string | undefined
  state: string
  free?: number | null | undefined
  total?: number | null | undefined
  lowSpace?: boolean | undefined
}

const fallbackT: Translate = (key, params) => {
  let out: string = locales.en[key]
  if (params) for (const [k, v] of Object.entries(params)) out = out.split(`{${k}}`).join(v)
  return out
}

export function formatWarningNames(names: readonly string[], t: Translate): string {
  const sep = t('tipJoinNames')
  if (names.length <= NAMES_SHOWN) return names.join(sep)
  return t('tipMore', { names: names.slice(0, NAMES_SHOWN).join(sep), n: String(names.length) })
}

export const tipSandboxesLabel = (n: number, t: Translate): string =>
  (n === 1 ? t('tipSandboxesOne') : t('tipSandboxes', { n: String(n) }))

export const tipMachinesLabel = (n: number, t: Translate): string =>
  (n === 1 ? t('tipMachinesOne') : t('tipMachines', { n: String(n) }))

/**
 * Compute Sandbox tab warnings from the listed Sandboxes and machine states.
 * On a Machine page's Sandbox tab, pass `{ includeMachineDown: false }` since
 * the machine's own stopped banner already explains that state.
 */
export function sandboxTabWarnings(
  sandboxes: readonly (SandboxStateInput & { name: string, machine?: string | null })[],
  machines: ReadonlyMap<string, { state?: string | null, title?: string | null }> | readonly { name: string, state?: string | null, title?: string | null }[],
  t: Translate,
  opts?: { includeMachineDown?: boolean | undefined },
): TabWarning[] {
  const machineMap: ReadonlyMap<string, { state?: string | null, title?: string | null }> =
    Array.isArray(machines) ? new Map(machines.map((m) => [m.name, m])) : (machines as ReadonlyMap<string, { state?: string | null, title?: string | null }>)
  const stopped: string[] = []
  const down: string[] = []
  const includeDown = opts?.includeMachineDown !== false

  for (const sb of sandboxes) {
    const m = sb.machine ? machineMap.get(sb.machine) : undefined
    const st = sandboxState(sb, m?.state)
    if (st === 'stopped') {
      stopped.push(sb.name)
    } else if (st === 'machineDown' && includeDown) {
      const mLabel = m?.title ?? sb.machine ?? ''
      down.push(mLabel ? t('tipSbMachineItem', { sandbox: sb.name, machine: mLabel }) : sb.name)
    }
  }

  const out: TabWarning[] = []
  if (stopped.length) out.push({ kind: 'stopped', dot: 'error', n: stopped.length, line: t('tipSbStopped', { n: String(stopped.length), names: formatWarningNames(stopped, t) }) })
  if (down.length) out.push({ kind: 'machineDown', dot: 'idle', n: down.length, line: t('tipSbMachineDown', { n: String(down.length), names: formatWarningNames(down, t) }) })
  return out
}

/** Compute Machines tab warnings (stopped machines and machines with < 8% free space). */
export function machineTabWarnings(machines: readonly MachineWarningInput[], t: Translate): TabWarning[] {
  const stopped: string[] = []
  const low: string[] = []

  for (const m of machines) {
    const label = m.title ?? m.name
    if (m.state === 'stopped') {
      stopped.push(label)
      continue
    }
    if (m.state !== 'ready' && m.state !== 'running') continue
    const isLow = m.lowSpace ?? (m.free != null && m.total != null && m.total > 0 && m.free / m.total < LOW_SPACE_SHARE)
    if (isLow) low.push(t('tipMLowOne', { machine: label, free: gib(m.free) }))
  }

  const out: TabWarning[] = []
  if (stopped.length) out.push({ kind: 'machineStopped', dot: 'idle', n: stopped.length, line: t('tipMStopped', { n: String(stopped.length), names: formatWarningNames(stopped, t) }) })
  if (low.length) out.push({ kind: 'lowSpace', dot: 'warning', n: low.length, line: t('tipMLow', { n: String(low.length), names: formatWarningNames(low, t) }) })
  return out
}

export interface StoreWarningInput {
  name: string
  projects: readonly string[]
  tone?: 'warning' | 'danger' | undefined
  reason?: string | undefined
}

/** Compute Stores and Projects tab warnings from Store trouble states. */
export function storeTabWarnings(
  stores: readonly StoreWarningInput[],
  t: Translate,
): { storeWarnings: TabWarning[], projectWarnings: TabWarning[] } {
  const dangerStores: string[] = []
  const warnStores: string[] = []
  const dangerProjects: string[] = []
  const warnProjects: string[] = []

  for (const s of stores) {
    if (!s.tone) continue
    const label = s.reason ? t('tipSbMachineItem', { sandbox: s.name, machine: s.reason }) : s.name
    if (s.tone === 'danger') {
      dangerStores.push(label)
      for (const p of s.projects) dangerProjects.push(`${s.name}/${p}`)
    } else {
      warnStores.push(label)
      for (const p of s.projects) warnProjects.push(`${s.name}/${p}`)
    }
  }

  const storeWarnings: TabWarning[] = []
  if (dangerStores.length) storeWarnings.push({ kind: 'storeDanger', dot: 'error', n: dangerStores.length, line: t('tipStoresError', { n: String(dangerStores.length), names: formatWarningNames(dangerStores, t) }) })
  if (warnStores.length) storeWarnings.push({ kind: 'storeWarning', dot: 'warning', n: warnStores.length, line: t('tipStoresWarn', { n: String(warnStores.length), names: formatWarningNames(warnStores, t) }) })

  const projectWarnings: TabWarning[] = []
  if (dangerProjects.length) {
    const names = formatWarningNames(dangerProjects, t)
    const line = dangerProjects.length === 1
      ? t('tipProjectsErrorOne', { names })
      : t('tipProjectsError', { n: String(dangerProjects.length), names })
    projectWarnings.push({ kind: 'storeDanger', dot: 'error', n: dangerProjects.length, line })
  }
  if (warnProjects.length) {
    const names = formatWarningNames(warnProjects, t)
    const line = warnProjects.length === 1
      ? t('tipProjectsWarnOne', { names })
      : t('tipProjectsWarn', { n: String(warnProjects.length), names })
    projectWarnings.push({ kind: 'storeWarning', dot: 'warning', n: warnProjects.length, line })
  }

  return { storeWarnings, projectWarnings }
}

/** Accessible hint text for `TabItem.hint` when warnings exist; undefined when clean. */
export function tabWarningHint(
  total: number | string,
  warnings: readonly TabWarning[],
  t: Translate,
  unit: 'sandboxes' | 'machines' | 'projects' | 'stores' = 'sandboxes',
): string | undefined {
  if (!warnings.length) return undefined
  const lines = warnings.map((x) => x.line).join(t('tipJoinLines'))
  if (typeof total !== 'number') return lines
  const prefix = t(unit === 'machines' ? 'tipMachinesTotalA11y' : 'tipTotalA11y', { n: String(total) })
  return `${prefix}${lines}`
}

/** Scheme 2 mark cluster passed as `TabItem.count`: total + coloured dot and count per warning kind. */
export function TabWarningCount({ total, warnings }: { total: number | string, warnings: readonly TabWarning[] }): ReactNode {
  return (
    <span className={css.tabWarnCount}>
      <span>{total}</span>
      {warnings.map((x) => (
        <span key={x.kind} className={css.tabWarnMark} data-kind={x.kind}>
          <StatusDot state={x.dot} size={8} />
          <b>{x.n}</b>
        </span>
      ))}
    </span>
  )
}

/** Build a `TabItem` with warning marks in `count` and screen-reader summary in `hint`. */
export function tabWithWarnings(opts: {
  key: string
  label: string
  total: number | string
  warnings: readonly TabWarning[]
  t: Translate
  unit?: 'sandboxes' | 'machines' | 'projects' | 'stores' | undefined
  id?: string | undefined
  controls?: string | undefined
  fid?: string | undefined
}): TabItem {
  const { key, label, total, warnings, t, unit, id, controls, fid } = opts
  return {
    key,
    label,
    count: warnings.length ? <TabWarningCount total={total} warnings={warnings} /> : total,
    hint: tabWarningHint(total, warnings, t, unit),
    ...(id ? { id } : {}),
    ...(controls ? { controls } : {}),
    ...(fid ? { fid } : {}),
  }
}

/**
 * Tooltip host wrapping `TabBar`: opens 120 ms after mouse hover or immediately
 * on keyboard focus, closes on Escape / pointer leave / blur.
 */
export function TabWarnings({ warnings, totals, t, delayMs = TAB_TIP_DELAY_MS, children }: {
  warnings: Readonly<Record<string, readonly TabWarning[]>>
  totals: Readonly<Record<string, string>>
  t?: Translate | undefined
  delayMs?: number | undefined
  children: ReactNode
}): ReactNode {
  const mc = useMachinesMaybe()
  const tr = t ?? mc?.t ?? fallbackT
  const box = useRef<HTMLDivElement | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const pendingKey = useRef<string | null>(null)
  const warningsRef = useRef(warnings)
  warningsRef.current = warnings
  const [at, setAt] = useState<{ key: string, left: number, top: number } | null>(null)

  const cancel = () => {
    clearTimeout(timer.current)
    timer.current = undefined
    pendingKey.current = null
  }

  useEffect(() => () => { clearTimeout(timer.current) }, [])

  const tip = at && warnings[at.key]?.length ? warnings[at.key]! : null

  useEffect(() => {
    if (!tip) return undefined
    const onEsc = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        clearTimeout(timer.current)
        pendingKey.current = null
        setAt(null)
      }
    }
    window.addEventListener('keydown', onEsc)
    return () => window.removeEventListener('keydown', onEsc)
  }, [tip])

  const measure = (tab: HTMLElement, key: string) => {
    if (!box.current) return null
    const r = tab.getBoundingClientRect()
    const b = box.current.getBoundingClientRect()
    return { key, left: Math.max(0, r.left - b.left), top: r.bottom - b.top + 6 }
  }

  const onPointerOver = (target: EventTarget | null, pointerType: string) => {
    if (pointerType === 'touch' || (typeof matchMedia === 'function' && matchMedia('(hover: none)').matches)) {
      cancel()
      setAt(null)
      return
    }
    const tab = target instanceof Element ? target.closest<HTMLElement>('[role=tab]') : null
    const key = tab?.dataset.key
    if (!tab || !key || !warnings[key]?.length || !box.current) {
      cancel()
      setAt(null)
      return
    }
    if (at?.key === key || pendingKey.current === key) return
    cancel()
    setAt(null)
    pendingKey.current = key
    timer.current = setTimeout(() => {
      pendingKey.current = null
      if (!tab.isConnected || !warningsRef.current[key]?.length) return
      const next = measure(tab, key)
      if (next) setAt(next)
    }, delayMs)
  }

  const onFocus = (target: EventTarget | null) => {
    const tab = target instanceof Element ? target.closest<HTMLElement>('[role=tab]') : null
    const key = tab?.dataset.key
    if (!tab || !key || !warnings[key]?.length || !box.current) {
      cancel()
      setAt(null)
      return
    }
    // Only pop immediately on keyboard focus (:focus-visible), so mouse clicks still wait for the 120 ms hover delay.
    let visible = true
    try { visible = tab.matches(':focus-visible') } catch { visible = true }
    if (!visible) return
    cancel()
    const next = measure(tab, key)
    if (next) setAt(next)
  }

  return (
    <div
      ref={box}
      className={css.tabTipHost}
      data-tab-tip-host
      onPointerOver={(e) => onPointerOver(e.target, e.pointerType)}
      onPointerLeave={() => { cancel(); setAt(null) }}
      onFocus={(e) => onFocus(e.target)}
      onBlur={() => { cancel(); setAt(null) }}
      onKeyDown={(e) => { if (e.key === 'Escape') { cancel(); setAt(null) } }}
    >
      {children}
      {tip && at && (
        <div className={css.tabTip} role="tooltip" style={{ left: at.left, top: at.top }}>
          <p className={css.tabTipHead}>{totals[at.key] ?? ''}{tr('tipNeeds')}</p>
          <ul className={css.tabTipList}>
            {tip.map((x) => (
              <li key={x.kind} className={css.tabTipItem}>
                <StatusDot state={x.dot} size={8} />
                <span>{x.line}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
