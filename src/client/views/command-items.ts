/**
 * What the agents ran in a Workspace, one item per command, oldest first. The
 * call log redacts commands and keeps little output, so each call is joined
 * to the agent's tool call that made it (its tag's receipt id →
 * `session.trajectory`), whose arguments hold the command the agent typed and
 * whose result holds what it printed (`session.trajectory.record`). A call
 * with no tool call (another client, a log not loaded) keeps its redacted
 * words and what this plugin kept of its output (`logs.output`). Calls one
 * tool call made share one item. The Workspace pane (machines/TerminalPane.tsx)
 * and the Workspace terminal (machines/TerminalPane.tsx) draw them.
 */
import { useEffect, useMemo, useState } from 'react'
import { parseDshCaller, receiptOfTag, type CallLabel, type LabeledLine, type LogsOutputAnswer } from '../../shared/logs.ts'
import type { TrajectoryAnswer, TrajectoryDetail } from '../../shared/trajectory.ts'
import type { LayerfsApi } from '../api.ts'
import { execWords, sanitizeCommand, targetsOf, toolResult, type MapEvent } from './model.ts'

/** Newest commands kept. */
const ENTRIES = 40
/** Output characters kept per command (the tail: where results and errors are). */
const OUTPUT_TAIL = 6000

export interface AgentCommand {
  key: string
  /** Who ran it: a session id, or the caller's own word for the calls outside sessions. */
  agent: string
  at: number
  /** Run time of its calls, ms. */
  ms: number
  /** The line as the agent typed it, else the log's redacted words; null when neither was kept. */
  command: string | null
  /** The command as typed, unshortened (a tooltip). */
  typed?: string
  stdout: string
  stderr: string
  /** The exit code; null when it failed without one; 0 when it went through. */
  exitCode: number | null
  /** The call's refusal when the command printed no exit code. */
  signal?: string
  /** What the sandbox refused, as the tool reported it. */
  sandbox: string | null
  /** Its tool call is still being read. */
  loading: boolean
  /** The Host's structured session label, when the log carried one. */
  dsh?: CallLabel
  /** The caller LayerFS recorded, when known. */
  caller?: string
  /** The call came from an imported receipt. */
  source?: 'receipt'
  /** The call's log tag. */
  tag?: string
  /** The call is of the write class. */
  writes?: boolean
  /** The call's outcome (`ok`, a refusal code). */
  outcome?: string
}

interface ToolRef { sessionId: string, seq: number, name: string, summary?: string, result?: string, isError?: boolean }
interface Entry { key: string, events: MapEvent[], tool?: ToolRef }

/** Receipt id → the tool call that made it, per session, read once per growth of the calls. */
function useToolCalls(api: LayerfsApi, events: readonly MapEvent[]) {
  const sessions = [...new Set(events.map((e) => parseDshCaller(e.caller)?.sessionId).filter((id): id is string => !!id))].sort()
  const key = `${sessions.join('|')}#${events.filter((e) => e.tag).length}`
  const [byReceipt, setByReceipt] = useState<Map<string, ToolRef>>(new Map())
  useEffect(() => {
    let live = true
    Promise.all(sessions.map((sessionId) => api.op<TrajectoryAnswer>('session.trajectory', { sessionId }).then((answer) => {
      const out: [string, ToolRef][] = []
      for (const turn of answer.turns ?? []) for (const record of turn.records ?? []) {
        if (record.kind !== 'tool') continue
        const ref: ToolRef = { sessionId, seq: record.seq, name: record.name, summary: record.summary, result: record.result, isError: record.isError }
        for (const op of record.ops ?? []) out.push([op.id, ref])
      }
      return out
    }, () => [] as [string, ToolRef][]))).then((pairs) => { if (live) setByReceipt(new Map(pairs.flat())) })
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, key])
  return byReceipt
}

/** The bash command in a tool call's arguments, else the raw arguments. */
function commandOf(args: string | undefined, fallback: string | undefined): string | undefined {
  if (!args) return fallback
  try {
    const value = JSON.parse(args)
    for (const k of ['command', 'cmd', 'script']) if (typeof value?.[k] === 'string' && value[k].trim()) return value[k]
  } catch { /* not JSON */ }
  return args.trim() || fallback
}

const tail = (text: string) => text.length > OUTPUT_TAIL ? `…${text.slice(-OUTPUT_TAIL)}` : text

/** The agents' commands among `all` (a Workspace's calls, oldest first). */
export function useAgentCommands(api: LayerfsApi, all: readonly MapEvent[], wsName: string): AgentCommand[] {
  // A terminal shows what ran: the execs (mounts and saves are not commands).
  const events = useMemo(() => all.filter((e) => e.method === 'workspace.exec'), [all])
  const tools = useToolCalls(api, events)
  const entries = useMemo(() => {
    const out: Entry[] = []
    for (const e of events) {
      const receipt = receiptOfTag(e.tag)
      const tool = receipt ? tools.get(receipt) : undefined
      const last = out.at(-1)
      if (tool && last?.tool && last.tool.sessionId === tool.sessionId && last.tool.seq === tool.seq) last.events.push(e)
      else out.push({ key: tool ? `${tool.sessionId}:${tool.seq}` : e.id, events: [e], ...(tool ? { tool } : {}) })
    }
    return out.slice(-ENTRIES)
  }, [events, tools])

  // Full arguments and result of the tool calls kept; what this plugin kept for the others.
  const [details, setDetails] = useState<Record<string, TrajectoryDetail | null>>({})
  const [outputs, setOutputs] = useState<Record<string, LogsOutputAnswer>>({})
  const wanted = entries.map((entry) => entry.key).join('|')
  useEffect(() => {
    let live = true
    for (const entry of entries) {
      if (entry.tool) {
        if (entry.key in details) continue
        const { sessionId, seq } = entry.tool
        api.op<TrajectoryDetail>('session.trajectory.record', { sessionId, seq })
          .then((d) => { if (live) setDetails((m) => ({ ...m, [entry.key]: d })) }, () => { if (live) setDetails((m) => ({ ...m, [entry.key]: null })) })
      } else {
        const e = entry.events[0]!
        if (!e.tag || !e.output || e.tag in outputs) continue
        api.op<LogsOutputAnswer>('logs.output', { tag: e.tag })
          .then((o) => { if (live) setOutputs((m) => ({ ...m, [e.tag!]: o })) }, () => { if (live) setOutputs((m) => ({ ...m, [e.tag!]: { missing: true } })) })
      }
    }
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, wanted])

  return useMemo(() => entries.map((entry): AgentCommand => {
    const first = entry.events[0]!
    const failed = entry.events.find((e) => e.outcome !== 'ok')
    const detail = entry.tool ? details[entry.key] : undefined
    const typed = entry.tool ? commandOf(detail?.args, entry.tool.summary) : undefined
    const kept = !entry.tool && first.tag ? outputs[first.tag] : undefined
    const keptOk = kept && !('missing' in kept) ? kept : undefined
    const raw = entry.tool ? (detail?.result ?? entry.tool.result ?? '').trim() : ''
    const parsed = toolResult(raw === '(no output)' ? '' : raw)
    const exit = entry.tool ? parsed.exit : keptOk?.exit ?? undefined
    // the redacted words of a call no tool call explains, without the shell that wraps the line
    const words = entry.tool ? null : execWords(first.argv)?.replace(/^(?:ba)?sh -l?c /, '') ?? null
    return {
      key: entry.key, agent: first.agent, at: first.at, ms: entry.events.reduce((sum, e) => sum + (e.ms ?? 0), 0),
      command: typed ? sanitizeCommand(typed, wsName) : words, ...(typed ? { typed } : {}),
      stdout: tail(entry.tool ? parsed.stdout : (keptOk?.stdout ?? '').trim()),
      stderr: tail(entry.tool ? parsed.stderr : (keptOk?.stderr ?? '').trim()),
      // one word for a failure: the exit code when the command printed one, else the call's outcome
      exitCode: exit ?? (failed || entry.tool?.isError ? null : 0),
      ...(exit == null && failed ? { signal: failed.outcome } : {}),
      sandbox: parsed.sandbox,
      loading: !!entry.tool && detail === undefined && !entry.tool.result,
      ...(first.dsh ? { dsh: first.dsh } : {}),
      ...(first.caller ? { caller: first.caller } : {}),
      ...(first.source === 'receipt' ? { source: 'receipt' as const } : {}),
      ...(first.tag ? { tag: first.tag } : {}),
      ...(first.writes === true ? { writes: true } : {}),
      outcome: first.outcome,
    }
  }), [entries, details, outputs, wsName])
}

/** The caller's word for a call outside the agent sessions: this plugin's own (`dsh:-:…`), or another client's. */
export const HOST_AGENT = '#host'
export const OTHER_AGENT = '#other'
export const agentOfLine = (line: { tag?: string, caller?: string }): string => parseDshCaller(line.caller)?.sessionId ?? (line.caller === 'dsh-admin' ? HOST_AGENT : OTHER_AGENT)

/**
 * A Workspace's commands from the call log (newest first, as `logs.project`
 * answers): its `workspace exec` calls since it was last mounted (the handle
 * is reused across mounts), as the items above take them. This plugin's own
 * execs are left out: its command log (the terminal's own commands) has them.
 */
export function workspaceExecs(lines: readonly LabeledLine[], ws: string, since?: number | null): MapEvent[] {
  const named = (line: LabeledLine) => targetsOf(line.argv).ws ?? line.workspace
  const method = (line: LabeledLine) => `${line.argv[0]}.${String(line.argv[1] ?? '').replaceAll('_', '-')}`
  const mounted = since ?? Math.max(0, ...lines.filter((l) => l.outcome === 'ok' && method(l) === 'workspace.mount' && named(l) === ws).map((l) => l.at))
  return [...lines].reverse()
    .filter((l) => method(l) === 'workspace.exec' && named(l) === ws && l.at >= mounted && agentOfLine(l) !== HOST_AGENT)
    .map((l, i) => ({
      id: `${l.at}:${l.tag ?? ''}:${i}`, agent: agentOfLine(l), method: 'workspace.exec', outcome: l.outcome, at: l.at, ms: l.ms, start: 0, end: 0,
      argv: [...l.argv], ws, execWs: ws, ...(l.caller ? { caller: l.caller } : {}), ...(l.tag ? { tag: l.tag } : {}), ...(l.output ? { output: true } : {}),
      ...(l.dsh ? { dsh: l.dsh } : {}), ...(l.source === 'receipt' ? { source: 'receipt' as const } : {}), ...(l.writes === true ? { writes: true } : {}),
    }))
}
