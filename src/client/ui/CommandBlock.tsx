/**
 * One command as a console block, in terminal order: `$ command` on one line
 * with a quiet meta at its end (who ran it, when, how long, ok or exit N, and
 * the block's actions: Run again, Cancel), then its output, indented. A failed
 * command's block has a danger edge. DSH's TerminalBlock draws the command and
 * the output (Copy, long output folded in the middle). A Workspace's live
 * terminal and the commands the agents ran there both draw their commands
 * with it.
 */
import { type ReactNode } from 'react'
import clsx from 'clsx'
import { TerminalBlock, type TerminalBlockLabels } from '@deepseek-ai/dsh-client-ui-primitives'
import { clockTime, dateTime } from './locale-sync.ts'
import type { commandEn } from './command-locale.ts'
import css from './command-block.module.css'
import { StatusDot } from './StatusDot.tsx'

/** The class of the scroller the blocks sit in: a narrow one puts each block's meta under its command. */
export const consoleClass: string = css.console!

/** Any area's translator: each dictionary carries the `cb_` keys. */
export type CommandT = (key: keyof typeof commandEn, params?: Record<string, string>) => string
type T = CommandT

/** DSH's terminal block copy, from the `cb_` keys every area's dictionary carries (ui/command-locale.ts). */
export function commandLabels(t: T): TerminalBlockLabels {
  return {
    commandLine: (n) => t('cb_commandLine', { n: String(n) }),
    signal: (signal) => t('cb_signal', { signal }),
    exitCode: (code) => t('cb_exit', { code: String(code) }),
    noExitCode: t('cb_noExit'),
    running: t('cb_running'),
    failed: t('cb_failed'),
    done: t('cb_done'),
    copy: t('cb_copy'),
    copied: t('cb_copied'),
    noOutput: t('cb_noOutput'),
    collapseAria: t('cb_collapseAria'),
    collapse: t('cb_collapse'),
    expandAria: (n) => t('cb_expandAria', { n: String(n) }),
    expand: (n) => t('cb_expand', { n: String(n) }),
  }
}

/**
 * stdout, then stderr (LayerFS does not interleave them). stderr is red only
 * when the command failed: tools print progress and warnings there too.
 */
export function joinStreams(stdout: string, stderr: string, failed: boolean): string {
  const err = failed && stderr ? stderr.replace(/\n$/, '').split('\n').map((line) => `\x1b[31m${line}\x1b[39m`).join('\n') : stderr
  return [stdout.replace(/\n$/, ''), err].filter(Boolean).join('\n')
}

/** ANSI colour/control sequences (joinStreams paints failed stderr red with them). */
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]/g

/**
 * What Copy puts on the clipboard: DSH's TerminalBlock copies the raw output when
 * no copyText is given, escape codes included; copy the text as shown instead.
 */
export function plainCopy(output: string | undefined): string | undefined {
  return output && output.includes('\x1b') ? output.replace(ANSI, '') : undefined
}

export interface CommandBlockProps {
  t: T
  command: string
  output?: string | undefined
  /** Settled exit code: 0 draws no pill, null the no-exit-code pill; undefined while running. */
  exitCode?: number | null | undefined
  /** A pill word that wins over the exit code (cancelled, failed to start). */
  signal?: string | undefined
  running?: boolean | undefined
  /** Who ran it (an agent's name), drawn in its lane colour. */
  who?: ReactNode
  /** The agent's lane colour (a CSS colour value). */
  lane?: string | undefined
  /** When it started, epoch ms. */
  at?: number | undefined
  /** How long it ran, or has been running, in words. */
  duration?: string | undefined
  /** One muted line under the block (a sandbox refusal the tool reported). */
  note?: ReactNode
  /** Controls at the end of the meta line (Run again, Cancel). */
  actions?: ReactNode
  /** Copy payload when the command is copied rather than the output (no output yet). */
  copyText?: string | undefined
  title?: string | undefined
  className?: string | undefined
  /** Just appeared (run here, or ended while shown): it fades in with a brief highlight. */
  fresh?: boolean | undefined
  [data: `data-${string}`]: string | undefined
}

export function CommandBlock({ t, command, output, exitCode, signal, running, who, lane, at, duration, note, actions, copyText, title, className, fresh, ...data }: CommandBlockProps): ReactNode {
  const failed = !running && (signal !== undefined || (exitCode !== undefined && exitCode !== 0))
  // the result, as text at the meta's end (ok / exit N / cancelled): no chip
  const result = running ? null
    : signal !== undefined ? { text: signal, tone: 'neutral' }
      : exitCode === null ? { text: t('cb_noExit'), tone: 'neutral' }
        : exitCode === undefined ? null
          : exitCode === 0 ? { text: t('cb_ok'), tone: 'ok' } : { text: t('cb_exit', { code: String(exitCode) }), tone: 'bad' }
  const parts: ReactNode[] = [
    who != null ? <span key="who" className={css.who}>{who}</span> : null,
    at != null ? <time key="at" dateTime={new Date(at).toISOString()} title={dateTime(at, { dateStyle: 'full', timeStyle: 'medium' })}>{clockTime(at, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</time> : null,
    running ? <span key="run" className={css.running} data-cb-result="running"><StatusDot state="ongoing" size={7} />{duration ? `${t('cb_running')} ${duration}` : t('cb_running')}</span>
      : duration ? <span key="ms">{duration}</span> : null,
    result ? <span key={`r-${result.tone}`} className={css.result} data-tone={result.tone} data-cb-result={result.tone}>{result.text}</span> : null,
  ].filter(Boolean)
  return (
    <div className={clsx(css.block, className)} style={lane ? { ['--lane' as string]: lane } : undefined} title={title}
      data-state={running ? 'running' : failed ? 'failed' : 'done'} data-fresh={fresh ? '' : undefined} {...data}>
      <TerminalBlock className={css.terminal} command={command} output={output} running={running} runStateDot={false} copyText={copyText ?? plainCopy(output)} labels={commandLabels(t)} />
      <div className={css.meta}>
        {parts.flatMap((part, i) => (i ? [<span key={`s${i}`} className={css.sep} aria-hidden="true">·</span>, part] : [part]))}
        {actions ? <span className={css.actions}>{actions}</span> : null}
      </div>
      {note ? <div className={css.note}>{note}</div> : null}
    </div>
  )
}
