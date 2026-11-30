/**
 * A terminal: a small window with a prompt (>_). It marks every Terminal
 * button, so the verb reads at a glance beside Files and Changes.
 */
import type { ReactNode } from 'react'

export function TerminalGlyph({ size = 13 }: { size?: number }): ReactNode {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="2" />
      <path d="M4.75 6.25 6.75 8l-2 1.75M8.5 10h2.75" />
    </svg>
  )
}
