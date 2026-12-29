/**
 * The browser's one reading of DeepSeek Harness attribution.
 *
 * The host already decides who called, which session/turn/tool call a call
 * belongs to, and whether a Commit was created by a session. This module only
 * turns those structured fields into display fields; it never parses a raw
 * caller to invent a brand name or a relationship, and it never changes a
 * Host call into an Agent call. Missing evidence stays `unknown`.
 */
import { isBackground, parseDshCaller, type CallLabel, type LabeledLine } from './logs.ts'
import type { TraceCheckpoint, TraceOp } from './trace.ts'
import { versionEffect } from './trajectory.ts'

/** How strongly the Host linked a call or Commit to a Harness session. */
export type HarnessAttribution = 'direct' | 'reconciled' | 'imported' | 'manual' | 'unknown'

/** What made the call. A background poll is never shown as an Agent tool call. */
export type HarnessCallOrigin = 'agent' | 'host' | 'background' | 'other' | 'unknown'

/**
 * Optional structured brand fields a host answer may carry. The current Host
 * does not need to send them: the adapters below read the existing structured
 * fields (`dsh`, `match`, `origin`, `source`, `checkpoint`, `caller`) and use
 * these when a newer answer supplies an explicit attribution.
 */
export interface HarnessDisplayFields {
  harnessAttribution?: HarnessAttribution
  harnessImported?: boolean
  harnessManual?: boolean
  harnessReconciled?: boolean
  harnessSessionId?: string
  harnessSessionTitle?: string
  harnessTurn?: number
  harnessToolCallId?: string
  harnessOrigin?: HarnessCallOrigin
  harnessCommitCreated?: boolean
}

/** The Commit a call or checkpoint names, with its own attribution. */
export interface HarnessCommitContext {
  id?: string
  /** True only when the Host confirms this session created it. */
  createdBySession: boolean
  attribution: HarnessAttribution
}

/** Everything a LayerFS view needs to render DeepSeek Harness attribution. */
export interface HarnessBrandContext {
  readonly product: 'LayerFS'
  /** Present only when the structured fields say the call came from Harness. */
  readonly poweredBy?: 'DeepSeek Harness'
  readonly fromHarness: boolean
  readonly callOrigin: HarnessCallOrigin
  readonly attribution: HarnessAttribution
  readonly sessionId?: string
  readonly sessionTitle?: string
  readonly turn?: number
  readonly toolCallId?: string
  readonly checkpointKind?: string
  readonly match?: 'tag' | 'commit'
  readonly imported: boolean
  readonly commit?: HarnessCommitContext
}

interface LineFields extends HarnessDisplayFields {
  dsh?: CallLabel
  caller?: string
  source?: 'receipt'
  outcome?: string
  tag?: string
  writes?: boolean
  kind?: string
  commit?: string
  layer?: string
  fast_forward?: boolean
}

const attributionOf = (fields: HarnessDisplayFields, fallback: HarnessAttribution): HarnessAttribution => {
  if (fields.harnessAttribution) return fields.harnessAttribution
  if (fields.harnessImported) return 'imported'
  if (fields.harnessReconciled) return 'reconciled'
  if (fields.harnessManual) return 'manual'
  return fallback
}

const harnessCaller = (caller: string | undefined): { fromHarness: boolean, origin: HarnessCallOrigin } => {
  if (!caller) return { fromHarness: false, origin: 'unknown' }
  if (caller === 'dsh-admin') return { fromHarness: true, origin: 'host' }
  if (parseDshCaller(caller)) return { fromHarness: true, origin: 'unknown' }
  return { fromHarness: false, origin: 'other' }
}

const brand = (
  fromHarness: boolean,
  callOrigin: HarnessCallOrigin,
  attribution: HarnessAttribution,
  rest: Partial<Omit<HarnessBrandContext, 'product' | 'fromHarness' | 'callOrigin' | 'attribution' | 'poweredBy'>> = {},
): HarnessBrandContext => ({
  product: 'LayerFS',
  ...(fromHarness ? { poweredBy: 'DeepSeek Harness' as const } : {}),
  fromHarness,
  callOrigin,
  attribution,
  imported: rest.imported ?? attribution === 'imported',
  ...rest,
})

/** A log line, using the Host's `dsh` label and receipt/commit facts only. */
function fromLineFields(line: LineFields): HarnessBrandContext {
  const label = line.dsh
  const imported = line.source === 'receipt' || label?.harnessImported === true
  const caller = harnessCaller(line.caller)
  const background = isBackground({ caller: line.caller, outcome: line.outcome ?? 'ok', tag: line.tag, writes: line.writes })
  const origin: HarnessCallOrigin = label?.harnessOrigin ?? (
    label?.origin === 'tool' ? 'agent'
      : label?.origin === 'host' ? (background ? 'background' : 'host')
        : line.caller === 'dsh-admin' ? (background ? 'background' : 'host')
          : background ? 'background'
            : caller.fromHarness ? 'unknown'
              : line.caller ? 'other' : 'unknown'
  )
  const fromHarness = !!label || caller.fromHarness
  const fallback: HarnessAttribution = imported ? 'imported'
    : !label ? 'unknown'
      : label.match === 'commit' ? 'reconciled'
        : label.checkpoint?.kind === 'manual' ? 'manual'
          : label.match === 'tag' ? 'direct' : 'unknown'
  const attribution = attributionOf(label ?? {}, fallback)
  const version = line.commit ?? line.layer
  const references = label?.checkpoint?.kind === 'restore' || label?.checkpoint?.kind === 'base'
  const createdKind = line.kind ? versionEffect(line.kind, line.fast_forward) : undefined
  const created = label?.harnessCommitCreated ?? (
    !!label && label.match === 'tag' && !imported && !references
    && (createdKind !== undefined ? createdKind === 'created' : label.checkpoint?.saved === true)
  )
  const turn = label?.harnessTurn ?? label?.checkpoint?.turn ?? label?.turn
  return brand(fromHarness, origin, attribution, {
    ...(label?.harnessSessionId ?? label?.sessionId ? { sessionId: label.harnessSessionId ?? label.sessionId } : {}),
    ...(label?.harnessSessionTitle ?? label?.title ? { sessionTitle: label.harnessSessionTitle ?? label.title } : {}),
    ...(turn !== undefined ? { turn } : {}),
    ...(label?.harnessToolCallId ?? label?.toolCallId ? { toolCallId: label.harnessToolCallId ?? label.toolCallId } : {}),
    ...(label?.checkpoint?.kind ? { checkpointKind: label.checkpoint.kind } : {}),
    ...(label?.match ? { match: label.match } : {}),
    imported,
    ...(version ? { commit: { id: version, createdBySession: created, attribution } } : {}),
  })
}

/** One Logs call: its `dsh` label is authoritative; a raw caller is never the brand. */
export function harnessBrandOfLine(line: LabeledLine): HarnessBrandContext {
  return fromLineFields(line)
}

/** A Sandbox-map event, when the line's structured label was carried onto it. */
export function harnessBrandOfMapEvent(event: LineFields): HarnessBrandContext {
  return fromLineFields(event)
}

/** One Workspace command: a session's tool call, a Host call, or another client. */
export function harnessBrandOfAgentCommand(command: LineFields & { agent?: string }): HarnessBrandContext {
  if (command.dsh || command.caller) return fromLineFields(command)
  if (command.agent === '#host') return brand(true, 'host', 'unknown')
  if (command.agent === '#other') return brand(false, 'other', 'unknown')
  if (command.agent) return brand(true, 'agent', 'direct', { sessionId: command.agent })
  return brand(false, 'unknown', 'unknown')
}

/**
 * A Commit's structured fields: the Host's `caller` names the session, while
 * optional explicit attribution fields win when a newer answer supplies them.
 */
export function harnessBrandOfCommit(
  commit: ({ id?: string, caller?: string | null } & HarnessDisplayFields),
  name?: (sessionId: string) => string | undefined,
): HarnessBrandContext {
  const parsed = commit.harnessSessionId ? { sessionId: commit.harnessSessionId } : parseDshCaller(commit.caller)
  const admin = commit.caller === 'dsh-admin'
  const origin: HarnessCallOrigin = commit.harnessOrigin ?? (admin ? 'host' : parsed ? 'agent' : commit.caller ? 'other' : 'unknown')
  const fromHarness = !!parsed || admin || origin === 'agent' || origin === 'host' || origin === 'background'
  const fallback: HarnessAttribution = commit.harnessImported ? 'imported'
    : admin ? 'manual'
      : parsed ? 'direct' : 'unknown'
  const attribution = attributionOf(commit, fallback)
  const imported = commit.harnessImported === true || attribution === 'imported'
  const sessionId = commit.harnessSessionId ?? parsed?.sessionId
  const sessionTitle = commit.harnessSessionTitle ?? (sessionId && name ? name(sessionId) : undefined)
  const created = commit.harnessCommitCreated ?? (attribution === 'direct' && !!sessionId && !imported)
  return brand(fromHarness, origin, attribution, {
    ...(sessionId ? { sessionId } : {}),
    ...(sessionTitle ? { sessionTitle } : {}),
    ...(commit.harnessTurn !== undefined ? { turn: commit.harnessTurn } : {}),
    ...(commit.harnessToolCallId ? { toolCallId: commit.harnessToolCallId } : {}),
    imported,
    ...(commit.id ? { commit: { id: commit.id, createdBySession: created, attribution } } : {}),
  })
}

/** A Trajectory LayerFS call: `origin` is the Host's Agent/Host distinction. */
export function harnessBrandOfTraceOp(
  op: TraceOp,
  context: { sessionId?: string, sessionTitle?: string, turn?: number, toolCallId?: string, checkpointKind?: string, imported?: boolean } = {},
): HarnessBrandContext {
  const imported = context.imported === true || op.harnessImported === true
  const origin: HarnessCallOrigin = op.harnessOrigin ?? (op.origin === 'tool' ? 'agent' : op.origin === 'host' ? 'host' : 'unknown')
  const fallback: HarnessAttribution = imported ? 'imported'
    : context.checkpointKind === 'manual' ? 'manual'
      : op.origin === 'tool' || op.origin === 'host' ? 'direct' : 'unknown'
  const attribution = attributionOf(op, fallback)
  const version = op.versions.find((v) => v.effect === 'created') ?? op.versions[0]
  const created = op.harnessCommitCreated ?? (!!op.versions.some((v) => v.effect === 'created') && !imported && attribution !== 'reconciled')
  const sessionId = op.harnessSessionId ?? context.sessionId
  return brand(true, origin, attribution, {
    ...(sessionId ? { sessionId } : {}),
    ...(op.harnessSessionTitle ?? context.sessionTitle ? { sessionTitle: op.harnessSessionTitle ?? context.sessionTitle } : {}),
    ...(op.harnessTurn ?? context.turn !== undefined ? { turn: op.harnessTurn ?? context.turn } : {}),
    ...(op.harnessToolCallId ?? context.toolCallId ? { toolCallId: op.harnessToolCallId ?? context.toolCallId } : {}),
    ...(context.checkpointKind ? { checkpointKind: context.checkpointKind } : {}),
    imported,
    ...(version ? { commit: { id: version.id, createdBySession: created, attribution } } : {}),
  })
}

/** A Trajectory checkpoint: its Host save is a Host call; an inherited copy is not this session's Commit. */
export function harnessBrandOfCheckpoint(
  checkpoint: TraceCheckpoint,
  context: { sessionId?: string, sessionTitle?: string, turn?: number, imported?: boolean } = {},
): HarnessBrandContext {
  const imported = context.imported === true || checkpoint.harnessImported === true
  const inherited = checkpoint.inherited !== undefined
  const fallback: HarnessAttribution = imported ? 'imported'
    : inherited ? 'reconciled'
      : checkpoint.kind === 'manual' ? 'manual'
        : checkpoint.commit ? 'direct' : 'unknown'
  const attribution = attributionOf(checkpoint, fallback)
  const references = checkpoint.kind === 'restore' || checkpoint.kind === 'base'
  const created = checkpoint.harnessCommitCreated ?? (
    !!checkpoint.commit && !imported && !inherited && !references && checkpoint.changed > 0 && !checkpoint.error
  )
  const sessionId = checkpoint.harnessSessionId ?? context.sessionId
  return brand(true, 'host', attribution, {
    ...(sessionId ? { sessionId } : {}),
    ...(checkpoint.harnessSessionTitle ?? context.sessionTitle ? { sessionTitle: checkpoint.harnessSessionTitle ?? context.sessionTitle } : {}),
    ...(checkpoint.harnessTurn ?? context.turn !== undefined ? { turn: checkpoint.harnessTurn ?? context.turn } : {}),
    ...(checkpoint.harnessToolCallId ? { toolCallId: checkpoint.harnessToolCallId } : {}),
    checkpointKind: checkpoint.kind,
    imported,
    ...(checkpoint.commit ? { commit: { id: checkpoint.commit, createdBySession: created, attribution } } : {}),
  })
}

/** A Trajectory tool-call row: the Agent tool call itself, before its LayerFS receipts. */
export function harnessBrandOfToolCall(
  tool: { callId?: string, turn?: number },
  context: { sessionId?: string, sessionTitle?: string, turn?: number } = {},
): HarnessBrandContext {
  return brand(true, 'agent', 'direct', {
    ...(context.sessionId ? { sessionId: context.sessionId } : {}),
    ...(context.sessionTitle ? { sessionTitle: context.sessionTitle } : {}),
    ...(context.turn ?? tool.turn !== undefined ? { turn: context.turn ?? tool.turn } : {}),
    ...(tool.callId ? { toolCallId: tool.callId } : {}),
  })
}

/** A folded read/poll row: background work, never an Agent tool call. */
export function harnessBrandOfBackground(
  context: { sessionId?: string, sessionTitle?: string, turn?: number } = {},
): HarnessBrandContext {
  return brand(true, 'background', 'direct', {
    ...(context.sessionId ? { sessionId: context.sessionId } : {}),
    ...(context.sessionTitle ? { sessionTitle: context.sessionTitle } : {}),
    ...(context.turn !== undefined ? { turn: context.turn } : {}),
  })
}

/** A session row: local sessions are direct; archived/stored sessions are imported. */
export function harnessBrandOfSession(
  session: ({ sessionId?: string, title?: string | null, local?: boolean, state?: string } & HarnessDisplayFields),
): HarnessBrandContext {
  const sessionId = session.harnessSessionId ?? session.sessionId
  const imported = session.harnessImported ?? (session.local === false || session.state === 'stored')
  const attribution = attributionOf(session, imported ? 'imported' : sessionId ? 'direct' : 'unknown')
  return brand(!!sessionId, 'agent', attribution, {
    ...(sessionId ? { sessionId } : {}),
    ...(session.harnessSessionTitle ?? session.title ? { sessionTitle: session.harnessSessionTitle ?? session.title ?? undefined } : {}),
    imported: imported || attribution === 'imported',
  })
}
