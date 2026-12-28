/**
 * One agent command (command-items.ts) as a command block, under who ran it:
 * the Workspace pane's terminal (machines/TerminalPane.tsx) draws the agents'
 * commands with it beside the ones typed there.
 */
import type { ReactNode } from 'react'
import type { AgentCommand } from './command-items.ts'
import { CommandBlock, joinStreams, type CommandT } from '../ui/CommandBlock.tsx'
import { duration } from '../machines/terminal.ts'
import { HarnessCallContext, type BrandT } from '../ui/HarnessBrand.tsx'
import { harnessBrandOfAgentCommand } from '../../shared/harness-brand.ts'
import brandCss from '../ui/harness-brand.module.css'

/** One agent command as a block, under who ran it. */
export function AgentCommandBlock({ item, t, who, lane, actions, notKept, loading, fresh }: {
  item: AgentCommand
  t: CommandT
  who: ReactNode
  lane?: string | undefined
  actions?: ReactNode
  /** The words for a command the log did not keep, and for output still being read. */
  notKept: string
  loading: string
  /** Just appeared while shown: fades in with a brief highlight. */
  fresh?: boolean | undefined
}): ReactNode {
  const brand = harnessBrandOfAgentCommand(item)
  return (
    <>
      <CommandBlock t={t} data-agent-command={item.key} command={item.command ?? notKept} title={item.typed}
        output={item.loading ? loading : joinStreams(item.stdout, item.stderr, item.exitCode !== 0)}
        exitCode={item.exitCode} signal={item.signal} who={who} lane={lane} at={item.at}
        duration={item.ms > 0 ? duration(item.ms) : undefined} actions={actions}
        note={item.sandbox ? t('cb_sandbox', { text: item.sandbox }) : undefined} fresh={fresh} />
      <HarnessCallContext brand={brand} t={t as unknown as BrandT} compact showCommit={false} className={brandCss.agentCommand} />
    </>
  )
}
