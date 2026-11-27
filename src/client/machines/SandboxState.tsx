/**
 * The one Sandbox state marker (DESIGN-zh.md §5.2): a StatusDot and its word in
 * the same state tone. The dot never carries meaning alone; unrecognized
 * LayerFS states show raw in the neutral tone (matching `thingLook`).
 */
import type { ReactNode } from 'react'
import clsx from 'clsx'
import type { StateDotState } from '@deepseek-ai/dsh-client-ui-primitives'
import { StateChip, type Tone } from '../ui/index.tsx'
import { useMachinesMaybe, type Translate } from './context.tsx'
import { locales, type MachinesKey } from './locale.ts'
import type { SandboxState as SandboxUiState } from './model.ts'
import css from './machines.module.css'

const LOOK: Record<SandboxUiState, { tone: Tone, dot: StateDotState, key: MachinesKey }> = {
  running: { tone: 'success', dot: 'done', key: 'stRunning' },
  stopped: { tone: 'danger', dot: 'error', key: 'stStopped' },
  machineDown: { tone: 'neutral', dot: 'idle', key: 'stMachineDown' },
  creating: { tone: 'info', dot: 'ongoing', key: 'stCreating' },
  deleting: { tone: 'info', dot: 'ongoing', key: 'stDeleting' },
}

const fallbackT: Translate = (key) => locales.en[key]

export function SandboxState({ state, compact, t, className }: {
  state: SandboxUiState | (string & {})
  compact?: boolean | undefined
  t?: Translate | undefined
  className?: string | undefined
}): ReactNode {
  const mc = useMachinesMaybe()
  const tr = t ?? mc?.t ?? fallbackT
  const known = Object.prototype.hasOwnProperty.call(LOOK, state) ? LOOK[state as SandboxUiState] : null
  const tone: Tone = known?.tone ?? 'neutral'
  const dot: StateDotState = known?.dot ?? 'idle'
  const word = known ? tr(known.key) : state === 'unknown' ? tr('stateUnknown') : state
  return (
    <StateChip
      tone={tone}
      dot={dot !== 'ongoing'}
      live={dot === 'ongoing'}
      label={word}
      className={clsx(compact && css.sbStateCompact, className)}
      data-sandbox-state={state}
    />
  )
}
