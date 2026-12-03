import type { ReactNode } from 'react'
import { StateDot, type StateDotState } from '@deepseek-ai/dsh-client-ui-primitives'

export function StatusDot({ state, size, className }: {
  state: StateDotState
  size?: number | undefined
  className?: string | undefined
  label?: string | undefined
}): ReactNode {
  return state === 'ongoing' ? <StateDot state="ongoing" size={size} className={className} /> : null
}
