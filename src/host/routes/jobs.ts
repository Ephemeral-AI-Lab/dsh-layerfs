/**
 * Storage transfer jobs: their persisted records, failure outcomes, summaries
 * and the fresh observations that gate recovery. Port of Connect `host/jobs/`.
 * Push, pull and move are the host's words for `store move` to a machine, to
 * the host machine, and through it; their phases are check, snapshot, send, verify,
 * install, record, retire.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { READ_TIMEOUT_MS, type Lfs } from '../layerfs/cli.ts'
import { stringify } from './util.ts'

/** One storage job (Connect's StorageJob). */
export interface StorageJob {
  id: string
  kind: 'push' | 'pull' | 'move' | 'backup' | 'restore' | 'compact' | 'upgrade'
  store: string
  target: string
  from: string | null
  file: string | null
  started: number
  ended: number | null
  half: 'pull' | 'push' | null
  phase: string | null
  phases: { phase: string, half: string | null, at: number }[]
  /** The phases the call reports, in order, when the host knows them before the run (a compaction). */
  steps?: readonly string[]
  /** `stopped`: an upgrade its Cancel ended before COMMIT (LayerFS answered `Cancelled`; nothing changed). */
  outcome: 'succeeded' | 'failed' | 'unknown' | 'interrupted' | 'stopped' | null
  /** An upgrade's Cancel was asked: SIGTERM went (or goes, once the call reports its first phase) to its CLI. */
  stopping?: boolean
  /** Set while the call waits its turn: behind the host's running long calls (`lane`, how many run at once), or behind another call on its Store. */
  waiting?: JobWait | null
  /** Counts the job's updates: a page keeps the copy with the higher one (an answer can arrive after a newer event). */
  rev?: number
  pid: number | null
  observation: any
  summary: string | null
  done: number | null
  total: number | null
  error: any
  result: unknown
  reconcileError?: { code: string, message: string }
  /** A push that places a Store a New Store dialog just made (its words say created on, not pushed to). */
  made?: boolean
  recovery?: unknown
}

/** Transfer failures retain the CLI's declared authority. Never infer rollback. */
/** The phases store.compact reports, by Store family (LayerFS `on_progress`, GC decision A13). */
export const COMPACT_STEPS = { sqlite: ['mark', 'build', 'verify', 'install'], postgresql: ['mark', 'build', 'swap', 'cleanup'] } as const

/**
 * The phases store.upgrade reports, by Store family (#804 §5). `commit` is the
 * point of no return: from there a Cancel is refused.
 */
export const UPGRADE_STEPS = { sqlite: ['check', 'convert', 'verify', 'commit'], postgresql: ['check', 'convert'] } as const

export function failureOutcome(error: any, phase: string | null): StorageJob['outcome'] {
  if (error?.code === 'Unknown' || (error?.transport && error.transport !== 'refusal') || ['install', 'record'].includes(phase ?? '')) return 'unknown'
  if (error?.code === 'Interrupted') return 'interrupted'
  return 'failed'
}

/** Why a job's call waits its turn ({@link StorageJob.waiting}). */
export type JobWait = { lane: string, running: number } | { store: string }
/** What a job's run passes with each CLI call. */
export interface JobHooks { on_spawn: (pid: number) => void, on_wait: (why: JobWait) => void, wait_signal: AbortSignal }

/**
 * How an upgrade's refusal ended it: LayerFS's own reply decides, never the
 * phase it was in. A Cancel before COMMIT answers `Failed` with
 * `detail.code: Cancelled` (nothing changed): `stopped`; a lost reply or a
 * killed CLI is `unknown` (its Check reads the format); any other refusal
 * changed nothing: `failed`.
 */
export function upgradeOutcome(error: any): StorageJob['outcome'] {
  // stopped while it waited its turn: it never started
  if (error?.code === 'Stopped' && error?.detail?.committed === false && error?.detail?.phase === null && error?.transport === 'refusal') return 'stopped'
  if (error?.code === 'Failed' && error?.detail?.code === 'Cancelled' && (!error?.transport || error.transport === 'refusal')) return 'stopped'
  return failureOutcome(error, null)
}

/**
 * How a backup's or restore's refusal ended it: a Stop LayerFS honoured (`Stopped`, nothing committed)
 * left the Store and the bucket as they were: `stopped`; anything else as any transfer (a stop or failure
 * in a restore's install is `unknown`).
 */
export function backupOutcome(error: any, phase: string | null): StorageJob['outcome'] {
  if (error?.code === 'Stopped' && error?.detail?.committed !== true && (!error?.transport || error.transport === 'refusal')) return 'stopped'
  return failureOutcome(error, phase)
}

/**
 * The phases where a job can no longer stop: LayerFS is past its point of no
 * return there (a move installs, then records the Store's new place; a
 * restore's install and a SQLite compaction's install are one rename; a
 * PostgreSQL compaction swaps then cleans up; an upgrade commits). A Stop is
 * refused in them, so it never turns a finishing job into an unknown one.
 * A backup stops anywhere: the Store is only read and the bucket keeps its
 * last finished copy.
 */
export const NO_STOP: Record<StorageJob['kind'], readonly string[]> = {
  push: ['install', 'record', 'retire'],
  pull: ['install', 'record', 'retire'],
  move: ['install', 'record', 'retire'],
  backup: [],
  restore: ['install'],
  compact: ['install', 'swap', 'cleanup'],
  upgrade: ['commit'],
}

/** Whether job `job` is past its point of no return (see {@link NO_STOP}). */
export const pastStop = (job: Pick<StorageJob, 'kind' | 'phase'>): boolean => !!job.phase && NO_STOP[job.kind].includes(job.phase)

export function transferSummary(job: StorageJob): string | null {
  if (job.outcome === 'unknown') return 'Outcome unknown · Inspect'
  if (job.outcome === 'interrupted') return 'Interrupted · Final result unavailable'
  if (job.outcome === 'stopped') return job.kind === 'move' && job.half === 'push' ? 'Stopped · Store stays on this computer' : 'Cancelled · nothing changed'
  if (!job.error) return null
  if (job.phase === 'retire') return job.kind === 'pull' || job.half === 'pull'
    ? 'On Home; source copy not removed'
    : `Moved to ${job.target}; old copy on Home not removed`
  if (job.kind === 'move' && job.half === 'push') return `Push to ${job.target} failed; Store stays on this computer`
  return null
}

/**
 * Fresh observations gate explicit recovery. They never turn a missing reply
 * into success. A Store's is `store get --with live` (it settles a backup or
 * restore whose owner is gone); a transfer may be retried when the Store is
 * ready again after a certain failure, and resolved (the same `store move`,
 * LayerFS's own `fix`) when it is broken `unresolved` and the machine is ready.
 */
/** The format an upgrade's Check answers when the CLI cannot read it (`--with format` not in its table). */
export const UNKNOWN_FORMAT = { version: null, latest: null, status: 'unknown', fix: null } as const

/** @param storeFormat - the CLI takes `store get --with format` (else an upgrade's Check reads format unknown). */
export async function inspectJob(lfs: Lfs, job: StorageJob, storeFormat = false) {
  const at = Date.now()
  const live = () => lfs.store.get(job.store, { detail: true, with: ['live'] })
  if (job.kind === 'backup') return { at, kind: 'backup', value: await lfs.backup.list({ bucket: job.target, detail: true }), action: null }
  if (job.kind === 'restore') return { at, kind: 'restore', value: await live(), action: null }
  // a compaction is never resolved from here: the next store.compact adopts and settles what a run left
  if (job.kind === 'compact') return { at, kind: 'compact', value: await live(), action: null }
  // an upgrade's Check: the Store's format alone (`--with format` reads only the version, works on an old Store);
  // `current` reads Upgraded, `outdated` Outdated with the upgrade again as its fix
  // (only when the CLI lists it: else the format is unknown, and the card says so)
  if (job.kind === 'upgrade') return { at, kind: 'upgrade', value: storeFormat ? await lfs.store.get(job.store, { detail: true, with: ['format'], timeout_ms: READ_TIMEOUT_MS }) : { store: job.store, format: { ...UNKNOWN_FORMAT } }, action: null }
  const status = await live()
  const direction = job.kind === 'move' ? job.half ?? 'pull' : job.kind
  const machine = direction === 'pull' ? job.from : job.target
  let action: string | null = null
  if (status?.state === 'ready' && job.outcome === 'failed' && job.phase !== 'retire') action = 'retry'
  if (status?.state === 'broken' && status?.reason === 'unresolved' && typeof status?.fix === 'string' && /^layerfs store move /.test(status.fix) && machine) {
    // the machine's live state (2.0 `machine get --with live`): a resolve needs it ready
    const target = await lfs.machine.get(machine, { detail: true, with: ['live'] })
    if ((target?.state ?? 'ready') === 'ready' && !target?.op) action = 'resolve'
  }
  return { at, kind: 'transfer', value: status, direction, action }
}

/** Host-owned transfer records (`<root>/storage-jobs.json`). A restart retains custody, never replays work. */
export class JobStore {
  readonly file: string | null
  readonly jobs = new Map<string, StorageJob>()

  constructor(directory: string | null) {
    this.file = directory ? join(directory, 'storage-jobs.json') : null
    if (!directory || !this.file) return
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    let records: unknown
    try { records = JSON.parse(readFileSync(this.file, 'utf8')) } catch (error: any) {
      if (error.code === 'ENOENT') return
      throw new Error(`Storage job records could not be read: ${error.message}`)
    }
    if (!Array.isArray(records)) throw new Error('Storage job records are malformed')
    for (const record of records as StorageJob[]) {
      if (!record.ended) Object.assign(record, { ended: Date.now(), outcome: 'interrupted', error: { code: 'Interrupted', message: 'Host restarted; final result unavailable. Remote work may still finish.', phase: record.phase, detail: null }, recovery: null })
      this.jobs.set(record.id, record)
    }
    this.save()
  }

  save(): void {
    if (!this.file) return
    const records = [...this.jobs.values()]
    while (records.length > 30) {
      const at = records.findIndex((j) => j.ended)
      if (at < 0) break
      this.jobs.delete(records[at].id)
      records.splice(at, 1)
    }
    writeFileSync(`${this.file}.tmp`, stringify(records), { mode: 0o600 })
    renameSync(`${this.file}.tmp`, this.file)
  }
}
