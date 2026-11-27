/**
 * Machine filter strip above the Home Sandboxes list (RD4, DESIGN-zh.md §3, §5.3):
 * shows "All machines" + one chip per machine with status flag, Sandbox count,
 * free space, and thin disk meter. Clicking toggles filtering by that machine.
 */
import type { ReactNode } from 'react'
import { useMachinesMaybe, type Translate } from './context.tsx'
import { MachineGlyph } from './icons.tsx'
import { locales } from './locale.ts'
import { gib } from './model.ts'
import { LOW_SPACE_SHARE } from './TabWarnings.tsx'
import css from './machines.module.css'

export interface MachineStripItem {
  name: string
  title: string
  platform: string
  os?: 'mac' | 'linux' | 'pc' | undefined
  state: string
  sandboxCount: number
  free: number | null
  total: number | null
  lowSpace?: boolean | undefined
  stale?: boolean | undefined
}

const fallbackT: Translate = (key, params) => {
  let out: string = locales.en[key]
  if (params) for (const [k, v] of Object.entries(params)) out = out.split(`{${k}}`).join(v)
  return out
}

const sandboxCountWord = (n: number, t: Translate): string =>
  (n === 1 ? t('mSandboxesOne') : t('mSandboxes', { n: String(n) }))

export function MachineStrip({
  machines,
  totalSandboxes,
  selected,
  onSelect,
  t: tOverride,
}: {
  machines: readonly MachineStripItem[]
  totalSandboxes: number
  selected: string | null
  onSelect: (machine: string | null) => void
  t?: Translate | undefined
}): ReactNode {
  const mc = useMachinesMaybe()
  const t = tOverride ?? mc?.t ?? fallbackT

  return (
    <div className={css.strip} role="group" aria-label={t('colMachine')} data-machine-strip>
      <button
        type="button"
        className={css.stripChip}
        aria-pressed={selected === null}
        data-machine-chip="all"
        onClick={() => onSelect(null)}
      >
        <span className={css.stripChipTitle}>{t('allMachines')}</span>
        <span className={css.stripChipSub}>{sandboxCountWord(totalSandboxes, t)}</span>
      </button>
      {machines.map((m) => {
        const stopped = m.state === 'stopped'
        const stale = !stopped && !!m.stale
        const low = !stopped && !stale && (m.lowSpace ?? (m.state === 'ready' && m.free != null && m.total != null && m.total > 0 && m.free / m.total < LOW_SPACE_SHARE))
        const usedShare = m.free != null && m.total != null && m.total > 0
          ? Math.max(0, Math.min(1, 1 - m.free / m.total))
          : null
        const unknown = usedShare == null
        const sub = m.free != null
          ? `${sandboxCountWord(m.sandboxCount, t)} · ${t('mFree', { free: gib(m.free) })}`
          : sandboxCountWord(m.sandboxCount, t)
        return (
          <button
            key={m.name}
            type="button"
            className={css.stripChip}
            aria-pressed={selected === m.name}
            data-machine-chip={m.name}
            data-stopped={stopped || undefined}
            data-stale={stale || undefined}
            title={stale ? t('mPartial', { machine: m.title }) : undefined}
            onClick={() => onSelect(selected === m.name ? null : m.name)}
          >
            <span className={css.stripChipTitle}>
              <MachineGlyph platform={m.platform} os={m.os} size={14} />
              <span>{m.title}</span>
              {stopped
                ? <span className={css.stripFlag} data-tone="neutral">{t('mStopped')}</span>
                : stale
                  ? <span className={css.stripFlag} data-tone="warning">{t('mNoAnswer')}</span>
                  : low
                    ? <span className={css.stripFlag} data-tone="warning">{t('mLow')}</span>
                    : null}
            </span>
            <span className={css.stripChipSub}>{sub}</span>
            <span className={css.stripMini} data-low={low || undefined} data-unknown={unknown || undefined} aria-hidden="true">
              {!unknown && <span style={{ width: `${usedShare * 100}%` }} />}
            </span>
          </button>
        )
      })}
    </div>
  )
}
