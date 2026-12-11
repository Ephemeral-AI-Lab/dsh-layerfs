/**
 * The storage flow (LayerFS Connect's `components/storage/StagedStorageFlow`):
 * stages on one byte scale, drawn flat: each stage in its own hue (the History
 * lane palette; owner 2026-12-11: colours, not greys), the band into a stage
 * tinted with it, the accent on the last stage (Packed). The values show as
 * they are, with no count-up and no staged arrival.
 */
import type { CSSProperties, ReactNode } from 'react'
import { exactBytes, type WireInteger } from './exact-count.ts'
import { coordinate, encodingRatio, integer, maximum, ratioText } from './measures.ts'
import type { StorageT } from './locale.ts'
import css from './StorageVisuals.module.css'

// ---------- staged flow ----------

/** Stage hues before the result, from the lane palette (no amber: it reads as a warning). */
const STAGE_HUES = [1, 2, 4, 6].map((n) => `var(--lf-bough-${n})`)
const stageHue = (index: number, last: number): CSSProperties => ({ '--stage': index === last ? 'var(--storage-accent)' : STAGE_HUES[index % STAGE_HUES.length] } as CSSProperties)

export interface StorageStage {
  label: string
  value: WireInteger | null | undefined
}

/** Stages share one linear byte scale. Missing values never produce a band. */
export function StagedStorageFlow({ stages, steps, label }: { stages: StorageStage[], steps: string[], label: string }): ReactNode {
  const max = maximum(stages.map((stage) => stage.value))
  const center = (index: number) => (index + .5) * 900 / stages.length
  // a stage with bytes keeps a visible mark, however small beside the first
  const height = (index: number) => { const c = coordinate(stages[index].value, max) ?? 0; return c > 0 ? Math.max(c * 120, 6) : 0 }
  // the result is the one accented stage
  const last = stages.length - 1
  return (
    <div className={css.stagedFlow}>
      <div className={css.flowLabels} style={{ gridTemplateColumns: `repeat(${stages.length}, minmax(0, 1fr))` }}>
        {stages.map((stage, index) => (
          <div className={css.stageLabel} key={stage.label} data-result={index === last || undefined} style={stageHue(index, last)}>
            <span><i />{stage.label}</span>
            <strong className={integer(stage.value) === null ? css.stageUnknown : undefined}>{exactBytes(stage.value)}</strong>
          </div>
        ))}
      </div>
      <svg className={css.flowSvg} viewBox="0 0 900 150" preserveAspectRatio="none" role="img"
        aria-label={`${label}. ${stages.map((stage) => `${stage.label}: ${exactBytes(stage.value)}`).join('; ')}`}>
        {stages.slice(1).map((stage, index) => {
          if (integer(stages[index].value) === null || integer(stage.value) === null || max === 0n) return null
          const x0 = center(index) + 3, x1 = center(index + 1) - 3, mid = (x0 + x1) / 2
          const h0 = height(index), h1 = height(index + 1)
          const d = `M${x0},${75 - h0 / 2} C${mid},${75 - h0 / 2} ${mid},${75 - h1 / 2} ${x1},${75 - h1 / 2} L${x1},${75 + h1 / 2} C${mid},${75 + h1 / 2} ${mid},${75 + h0 / 2} ${x0},${75 + h0 / 2} Z`
          return <path className={css.flowBand} key={stage.label} d={d} style={stageHue(index + 1, last)} />
        })}
        {stages.map((stage, index) => integer(stage.value) === null ? null : (
          <rect className={css.flowPillar} key={stage.label} data-result={index === last || undefined} style={stageHue(index, last)}
            x={center(index) - 3} y={75 - height(index) / 2} width="6" height={height(index)} rx="3" />
        ))}
      </svg>
      <div className={css.flowSteps} style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))`, marginInline: `${50 / stages.length}%` }}>
        {steps.map((step, index) => <span key={index}>{step}</span>)}
      </div>
    </div>
  )
}

/**
 * "3.4× deduplication", or the step marked unavailable. With `flat`, a ratio
 * under 1.05 (nothing gained, or a hair lost) shows those words instead.
 */
export function ratioStep(t: StorageT, left: unknown, right: unknown, label: string, flat?: string): string {
  const exact = encodingRatio(left, right)
  if (!exact) return t('stepUnavailable', { label })
  const n = Number(exact)
  if (flat !== undefined && n < 1.05) return flat
  return t('stepRatio', { ratio: ratioText(n), label })
}
