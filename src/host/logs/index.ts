/**
 * Logs area, host half (docs/specs/layerfs-logs.md §5–§6).
 *
 * Operations (the `layerfs` Remote):
 *   logs.list LogsListArgs   one page of call log lines, newest first, each
 *                            labelled with the project session, turn and
 *                            checkpoint it belongs to (`dsh`, see CallLabel),
 *                            for a session tag, imported receipts follow this machine's lines
 *                            (`source: 'receipt'`)
 *   logs.project {project, sandboxes?, limit?}
 *                            one project's calls, newest first and labelled: the
 *                            lines naming it and those on its Sandboxes (`projectCalls`)
 *   logs.reset {}            clear LayerFS's call log and the stored outputs
 *   logs.output {tag}        what one call made through DSH printed (`CallOutput`),
 *                            or `{missing: true}` when none is kept
 *
 * Event: `logs` when a call's output lands in `trace/outputs/` (at most once a second).
 */
import type { Context } from '@deepseek-ai/cordis'
import { mkdirSync, watch, type FSWatcher } from 'node:fs'
import { join } from 'node:path'
import { callerMatches, LOGS_EVENT, parseDshCaller, receiptOfTag, stepOfTag, writesCall, type CallLabel, type CallLine, type LabeledLine, type LogsListArgs, type LogsListAnswer, type LogsOutputAnswer, type LogsProjectAnswer } from '../../shared/logs.ts'
import { brandMetadataOf } from '../../shared/harness-meta.ts'
import { compactRaw, hasOutput, RAW_DIR, RAW_SETTLE_MS, readOutput, validOutputTag } from '../layerfs/call-output.ts'

/** Finished raw outputs are compacted into records at most this often. */
const COMPACT_MS = 10_000
import type { Checkpoint } from '../sessions/state.ts'
import { listArgs, matches, projectCalls, readCalls, resetCalls, type CallPage, type ProjectPlaces } from './source.ts'
import { SessionRecords } from '../sessions/records.ts'
import { pages } from '../layerfs/cli.ts'

/**
 * Where the project is mounted now, from LayerFS's own Workspace records:
 * each Workspace handle with the time its current mount began, and its Sandbox.
 * Ended mounts come from `projectCalls`' own mount/unmount scan.
 */
async function projectPlaces(ctx: Context, project: string): Promise<ProjectPlaces> {
  const rows = await pages((paging) => ctx.layerfs.lfs.workspace.list({ project, detail: true, ...paging })).catch(() => [] as any[])
  const sandboxes = new Set<string>()
  const handles: { handle: string, from: number, to?: number }[] = []
  for (const row of rows) {
    const handle = typeof row?.workspace === 'string' ? row.workspace : ''
    if (!handle.includes(':')) continue
    const sandbox = typeof row.sandbox === 'string' && row.sandbox ? row.sandbox : handle.slice(0, handle.indexOf(':'))
    if (sandbox) sandboxes.add(sandbox)
    const at = typeof row.mounted_at === 'string' ? Date.parse(row.mounted_at) : NaN
    handles.push({ handle, from: Number.isFinite(at) ? at : 0 })
  }
  return { sandboxes: [...sandboxes], handles }
}

export const name = 'dsh-layerfs-logs'
export const inject = ['layerfs', 'layerfsRemote']

interface SessionFacts { title?: string, invocations: any[], checkpoints: Checkpoint[] }

/** What one page's labels need from a session: read once per session per page. */
async function facts(ctx: Context, sessionId: string): Promise<SessionFacts> {
  const sessions = ctx.get('layerfsSessions' as never) as any
  const sidecar = await new SessionRecords(ctx).readSidecar(sessionId).catch(() => undefined)
  const local: Checkpoint[] | undefined = sessions?.checkpoints?.(sessionId)
  const live = (ctx.get('sessions' as never) as any)?.get?.(sessionId)
  let title: string | undefined
  try {
    const titles = live?.snapshotEvents?.(0)?.filter((e: any) => e.type === 'session/title' && typeof e.data?.title === 'string') ?? []
    title = titles.at(-1)?.data.title
  } catch { /* title is optional */ }
  title ??= typeof sidecar?.title === 'string' ? sidecar.title : undefined
  return {
    ...(title ? { title } : {}),
    invocations: Array.isArray(sidecar?.invocations) ? sidecar.invocations : [],
    checkpoints: local?.length ? local : Array.isArray(sidecar?.checkpoints) ? sidecar.checkpoints : [],
  }
}

const checkpointLabel = (c: Checkpoint, saved: boolean): NonNullable<CallLabel['checkpoint']> =>
  ({ kind: c.kind, turn: c.turn, changed: c.changed, saved })

/**
 * The §5 join. The line's `caller` names the session (a subagent's compound
 * caller names the subagent); the tag's last part names the sidecar receipt.
 * That receipt gives origin, turn and tool call; the checkpoint whose
 * `receipt` matches is this call's (`saved` only when its save created a
 * version).
 */
export async function label(ctx: Context, lines: readonly CallLine[], outputs?: string): Promise<LabeledLine[]> {
  const cache = new Map<string, Promise<SessionFacts>>()
  const of = (id: string) => { let f = cache.get(id); if (!f) cache.set(id, f = facts(ctx, id)); return f }
  const out: LabeledLine[] = []
  const stored = (line: CallLine): { output?: true } => outputs && line.tag && hasOutput(outputs, line.tag) ? { output: true } : {}
  for (const line of lines) {
    const owner = parseDshCaller(line.caller)
    const receiptId = receiptOfTag(line.tag)
    if (owner && receiptId) {
      const f = await of(owner.sessionId)
      const receipt = f.invocations.find((i) => i?.id === receiptId)
      const checkpoint = f.checkpoints.find((c) => c.receipt === receiptId)
      const turn = Number.isInteger(receipt?.turn) ? receipt.turn : checkpoint?.turn
      const brand = brandMetadataOf(receipt?.brand)
      const dsh: CallLabel = {
        sessionId: owner.sessionId, match: 'tag',
        ...(f.title ? { title: f.title } : {}),
        ...(receipt?.origin === 'tool' || receipt?.origin === 'host' ? { origin: receipt.origin } : checkpoint ? { origin: 'host' as const } : {}),
        ...(Number.isInteger(turn) ? { turn } : {}),
        ...(typeof receipt?.toolCallId === 'string' ? { toolCallId: receipt.toolCallId } : stepOfTag(line.tag) && !stepOfTag(line.tag)!.startsWith('host.') ? { toolCallId: stepOfTag(line.tag)! } : {}),
        ...(checkpoint ? { checkpoint: checkpointLabel(checkpoint, !!checkpoint.commit && checkpoint.changed > 0) } : {}),
        ...(brand ? { brand } : {}),
      }
      out.push({ ...line, dsh, ...stored(line) })
      continue
    }
    out.push({ ...line, ...stored(line) })
  }
  return out
}

/** The session a caller filter names exactly (`dsh_<root>` or a subagent caller; a tree prefix names its root). */
export function sessionOfBy(by: string | undefined): string | undefined {
  const first = by?.split(',')[0]?.trim()
  if (!first) return undefined
  return parseDshCaller(first.endsWith('_') ? first.slice(0, -1) : first)?.sessionId
}

/**
 * A call log line rebuilt from a sidecar receipt (§4): the receipt's own
 * `at`, `ms`, redacted `argv`, outcome code, kind, first version and tag.
 * Receipts written before those fields existed (no `at`) give none.
 */
export function receiptLine(receipt: any): CallLine | undefined {
  if (!receipt || typeof receipt !== 'object' || typeof receipt.id !== 'string' || typeof receipt.sessionId !== 'string' || !Number.isFinite(receipt.at)) return undefined
  const words = Array.isArray(receipt.argv) && receipt.argv.length >= 2 && receipt.argv.every((w: unknown) => typeof w === 'string') ? receipt.argv as string[] : undefined
  const [family, call] = String(receipt.operation ?? '').split('.')
  const argv = words ?? (family && call ? [family, call.replaceAll('_', '-')] : undefined)
  if (!argv) return undefined
  const version = Array.isArray(receipt.versions) ? receipt.versions.find((v: any) => v && typeof v.id === 'string') : undefined
  const outcome = receipt.outcome === 'success' ? 'ok' : typeof receipt.code === 'string' && receipt.code ? receipt.code : receipt.outcome === 'unknown' ? 'Unknown' : 'Failed'
  return {
    v: 1, at: receipt.at, ms: Number.isFinite(receipt.ms) ? Math.max(0, receipt.ms) : 0, client: 'cli', argv, outcome,
    ...(typeof receipt.kind === 'string' ? { kind: receipt.kind } : {}),
    ...(version?.kind === 'Commit' ? { commit: version.id } : version?.kind === 'Layer' ? { layer: version.id } : {}),
    ...(typeof receipt.caller === 'string' && receipt.caller ? { caller: receipt.caller } : {}),
    ...(typeof receipt.tag === 'string' && receipt.tag ? { tag: receipt.tag } : {}),
    ...(writesCall(argv) ? { writes: true } : {}),
  }
}

const RECEIPT_CURSOR = 'receipt:'

/**
 * Lines for one session's imported receipts (never in this machine's log),
 * newest first, passing `args`' filters, minus any whose tag this machine's
 * log does hold (a session re-imported where it ran).
 */
async function importedLines(ctx: Context, sessionId: string, args: LogsListArgs): Promise<CallLine[]> {
  const sidecar = await new SessionRecords(ctx).readSidecar(sessionId).catch(() => undefined)
  const rows = (Array.isArray(sidecar?.invocations) ? sidecar.invocations : []).filter((r: any) => r?.imported === true && r.sessionId === sessionId)
  if (!rows.length) return []
  // The caller filter chose this session's sidecar; its receipts are matched on the other filters.
  // A receipt that recorded another caller (`dsh-admin`) is not this session's call: a session
  // caller filter never shows it (receipts from before caller recording have none and stay).
  const { cursor: _cursor, limit: _limit, by, ...filters } = args
  const lines = rows.map(receiptLine).filter((line: CallLine | undefined): line is CallLine => !!line && matches(line, filters) && (!by || !line.caller || callerMatches(line.caller, by)))
  if (!lines.length) return []
  const local = new Set<string>()
  if (by) {
    let cursor: string | undefined
    for (let round = 0; round < 20; round++) {
      const page = await readCalls(ctx.layerfs, { by, limit: 1000, ...(cursor ? { cursor } : {}) }).catch(() => undefined)
      if (!page) break
      for (const line of page.lines) if (line.tag) local.add(line.tag)
      if (!page.has_more || !page.next) break
      cursor = page.next
    }
  }
  return lines.filter((line: CallLine) => !line.tag || !local.has(line.tag)).sort((a: CallLine, b: CallLine) => b.at - a.at)
}

/**
 * `logs.list`: one page of LayerFS's call log; for a session caller (`by`), once that
 * log has no more lines, the session's imported receipts follow
 * (`source: 'receipt'`, paged by a `receipt:<offset>` cursor).
 */
export async function listPage(ctx: Context, args: LogsListArgs): Promise<{ page: CallPage, receipts: number }> {
  const sessionId = sessionOfBy(args.by)
  const limit = args.limit ?? 100
  if (args.cursor?.startsWith(RECEIPT_CURSOR)) {
    const from = Number(args.cursor.slice(RECEIPT_CURSOR.length))
    if (!sessionId || !Number.isInteger(from) || from < 0) throw Object.assign(new Error('The log cursor is not valid; list from the start'), { code: 'InvalidInput' })
    const all = await importedLines(ctx, sessionId, args)
    const lines = all.slice(from, from + limit), more = from + lines.length < all.length
    return { page: { lines, ...(more ? { next: `${RECEIPT_CURSOR}${from + lines.length}` } : {}), has_more: more, skipped: 0, source: 'layerfs' }, receipts: lines.length }
  }
  const page = await readCalls(ctx.layerfs, args)
  if (!sessionId || page.has_more) return { page, receipts: 0 }
  const all = await importedLines(ctx, sessionId, args)
  if (!all.length) return { page, receipts: 0 }
  const lines = all.slice(0, Math.max(0, limit - page.lines.length)), more = lines.length < all.length
  return { page: { ...page, lines: [...page.lines, ...lines], ...(more ? { next: `${RECEIPT_CURSOR}${lines.length}` } : {}), has_more: more }, receipts: lines.length }
}

export function apply(ctx: Context): void {
  // A call's end shows as its output (LayerFS writes the call log line itself): the agent shell's raw
  // `.exit` (bash wrapper), the SDK's record or the host's own. One `logs` event a second at most.
  let timer: NodeJS.Timeout | undefined, dirty = false
  const fire = () => {
    if (timer) { dirty = true; return }
    dirty = false
    ctx.layerfs.emit(LOGS_EVENT, { at: Date.now() })
    timer = setTimeout(() => { timer = undefined; if (dirty) fire() }, 1000)
    timer.unref?.()
  }
  ctx.effect(() => () => { clearTimeout(timer); timer = undefined }, 'dsh-layerfs: logs event')
  // Finished raw calls become records (`compactRaw`) at most every `COMPACT_MS`: a raw `.exit` arms one
  // trailing run once it has settled, so the last call of a burst is folded in too (records' own `.json`
  // writes never re-arm it).
  const outputs = ctx.layerfs.outputs
  let compactedAt = 0
  let pending: ReturnType<typeof setTimeout> | undefined
  const ended = (file: string | Buffer | null) => {
    const name = String(file ?? '')
    if (name && !name.endsWith('.exit') && !name.endsWith('.json')) return
    fire()
    if (name.endsWith('.json') || pending) return
    const wait = Math.max(RAW_SETTLE_MS + 500, compactedAt + COMPACT_MS - Date.now())
    pending = setTimeout(() => { pending = undefined; compactedAt = Date.now(); compactRaw(outputs) }, wait)
    pending.unref?.()
  }
  ctx.effect(() => {
    const watchers: FSWatcher[] = []
    for (const dir of [outputs, join(outputs, RAW_DIR)]) {
      try {
        mkdirSync(dir, { recursive: true, mode: 0o700 })
        const watcher = watch(dir, (_event, file) => ended(file))
        watcher.on('error', () => {})
        watcher.unref?.()
        watchers.push(watcher)
      } catch { /* no watch: the page still reloads on its own actions */ }
    }
    compactRaw(outputs)
    return () => { for (const watcher of watchers) watcher.close(); clearTimeout(pending); pending = undefined }
  }, 'dsh-layerfs: outputs watch')

  ctx.layerfsRemote.operate(ctx, {
    'logs.list': async (args: any): Promise<LogsListAnswer> => {
      const { page, receipts } = await listPage(ctx, listArgs(args))
      const lines = await label(ctx, page.lines, ctx.layerfs.outputs)
      const from = lines.length - receipts
      return { ...page, lines: lines.map((line, index) => index >= from ? { ...line, source: 'receipt' as const } : line) }
    },
    'logs.project': async (args: any): Promise<LogsProjectAnswer> => {
      const project = typeof args?.project === 'string' ? args.project : ''
      if (!/^[^/\s]+\/[^/\s]+$/.test(project)) throw Object.assign(new Error('logs.project needs a project, <store>/<project>'), { code: 'InvalidInput' })
      const known = Array.isArray(args?.sandboxes) ? args.sandboxes.filter((s: unknown): s is string => typeof s === 'string' && !!s) : []
      const limit = Number.isFinite(args?.limit) ? Math.max(1, Math.min(2000, Math.floor(args.limit))) : 500
      const page = await projectCalls(ctx.layerfs, project, known, limit, undefined, await projectPlaces(ctx, project))
      return { ...page, lines: await label(ctx, page.lines, ctx.layerfs.outputs) }
    },
    'logs.output': async (args: any): Promise<LogsOutputAnswer> => {
      const tag = args?.tag
      if (!validOutputTag(tag)) throw Object.assign(new Error('logs.output needs the tag of a call made through DSH'), { code: 'InvalidInput' })
      return readOutput(ctx.layerfs.outputs, tag)
    },
    'logs.reset': async () => {
      const answer = await resetCalls(ctx.layerfs)
      ctx.layerfs.emit(LOGS_EVENT, { at: Date.now() })
      return answer
    },
  })
}
