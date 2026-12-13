/** Storage's pure rules: placement, attention and job words. No React. */
import type { Tone } from '../ui/index.tsx'
import type { JobKind, JobWait, StorageJob, StorageView, StoreFormat, StoreRow } from './types.ts'
import type { StorageKey, StorageT } from './locale.ts'
import { isHostName } from '../../shared/host-machine.ts'

/** A sqlite Store saved under the LayerFS home (on the host machine, `macos-host` / `linux-host`). */
export const inHome = (s: StoreRow): boolean => s.kind === 'sqlite' && isHostName(s.machine)

/** project.init goes into a ready Store (LayerFS refuses a busy, blocked or broken one). */
export const canAddProject = (s: StoreRow): boolean => s.state === 'ready'

/**
 * Why an action that requires a Ready Store (Push, Pull, Move, Backup,
 * Restore, Compact) waits, or null when the Store is ready. A Store that a
 * project is being added to waits for it (Add project itself never does:
 * its caller passes the row without `adding`).
 */
export function storeWaitsFor(
  s: Pick<StoreRow, 'name' | 'state' | 'blockedBy' | 'op' | 'fix' | 'job' | 'adding'>,
  t: StorageT,
  runningJob = false,
): string | null {
  if (s.adding && !runningJob && !s.job) return t('storeAddingWait', { name: s.adding })
  const localBusy = runningJob || !!s.job
  if (s.state === 'ready' && !localBusy) return null
  if (localBusy) return t('storeNeedsOpFinish')
  if (s.state === 'busy') {
    if (s.op) {
      const op = s.op.phase ? `${s.op.name} · ${s.op.phase}` : s.op.name
      return t('opRunning', { op })
    }
    return t('storeNeedsOpFinish')
  }
  if (s.state === 'blocked' && s.blockedBy?.machine) {
    const r = s.blockedBy.reason
    if (!r || r === 'stopped') return t('compactNeedsMachine', { machine: s.blockedBy.machine })
    if (r === 'busy') return t('storeNeedsMachineBusy', { machine: s.blockedBy.machine })
    return t('compactNeedsMachineFixed', { machine: s.blockedBy.machine })
  }
  if (s.state === 'broken') {
    return s.fix === `layerfs store compact ${s.name}` ? t('storeNeedsCompact') : t('storeNeedsRepair')
  }
  return t('compactNeedsIdle')
}

/**
 * Why the Store menu's Compact waits, or null when it is offered. Shares
 * {@link storeWaitsFor}, except a `broken` Store whose fix is
 * `layerfs store compact <store>` (an earlier run's outcome unknown) is
 * offered, since running it is that fix.
 */
export function compactWaitsFor(
  s: Pick<StoreRow, 'name' | 'state' | 'blockedBy' | 'op' | 'fix' | 'job' | 'adding'>,
  t: StorageT,
  runningJob = false,
): string | null {
  if (!runningJob && !s.job && !s.adding && s.state === 'broken' && s.fix === `layerfs store compact ${s.name}`) return null
  return storeWaitsFor(s, t, runningJob)
}

/**
 * Why a blocked Store waits, from its `blocked_by` (2.0: the machine at the
 * root of the block with that machine's state, `stopped` or `busy`, or its
 * broken reason): stopped, busy, a record LayerFS cannot read (`failed`),
 * or any other broken reason in words. `place` names the machine.
 */
export function blockedWords(b: { machine?: string, reason: string }, t: StorageT, place: (m: string) => string = (m) => m): string {
  const machine = place(b.machine ?? '?')
  switch (b.reason) {
    case '': case 'stopped': return t('machineStopped', { machine })
    case 'busy': return t('machineBusyBlock', { machine })
    case 'failed': return t('machineUnreadableBlock', { machine })
    default: return t('machineBrokenBlock', { machine })
  }
}

/**
 * A PostgreSQL Store's size as LayerFS measures it (`store get --with stats`):
 * stored pack bodies plus metadata (`stored_bytes`, `metadata_bytes`), or null
 * when neither was reported. Unlike the projects' Commit counters it includes
 * what Init saved.
 */
export function pgStoreBytes(st: { stored_bytes?: number | null, metadata_bytes?: number | null } | null | undefined): number | null {
  const stored = st?.stored_bytes ?? null, metadata = st?.metadata_bytes ?? null
  return stored === null && metadata === null ? null : (stored ?? 0) + (metadata ?? 0)
}

const byName = (a: StoreRow, b: StoreRow) => a.name.localeCompare(b.name)

/** The board's order: the home's Stores, those on machines (by machine), then PostgreSQL. */
export function orderStores(stores: readonly StoreRow[]): StoreRow[] {
  const sqlite = stores.filter((s) => s.kind === 'sqlite').sort(byName)
  return [
    ...sqlite.filter(inHome),
    ...sqlite.filter((s) => !inHome(s)).sort((a, b) => (a.machine ?? '').localeCompare(b.machine ?? '') || byName(a, b)),
    ...stores.filter((s) => s.kind === 'postgresql').sort(byName),
  ]
}

/** Which group of the board a Store belongs to. */
export const groupOf = (s: StoreRow): 'home' | 'machines' | 'postgresql' => s.kind === 'postgresql' ? 'postgresql' : inHome(s) ? 'home' : 'machines'

/** The machines a sqlite Store can live on (the host machine is the home), by name. */
export function machinePlaces(view: StorageView): StorageView['machines'] {
  return view.machines
    .filter((m) => !isHostName(m.name) && (!m.supports || m.supports.includes('sqlite')))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** A Store the explorer lets you drag to another place (the Store menu's move gating). */
export const canMove = (s: StoreRow): boolean =>
  s.kind === 'sqlite' && !s.job && s.state === 'ready'

/** A tree row's status dot and the words that explain it. */
export interface RowSignal { state: 'error' | 'warning' | 'ongoing', reason: string }

/** A Store waiting on its stopped machine (`blocked_by { machine, reason: stopped }`, LayerFS gives no fix). */
export const stoppedBlock = (s: Pick<StoreRow, 'state' | 'blockedBy'>): boolean =>
  s.state === 'blocked' && ['', 'stopped'].includes(s.blockedBy?.reason ?? '')

/** The machine a Store waits on while that machine is broken (not stopped or busy), or null (F3). */
export const brokenBlock = (s: Pick<StoreRow, 'state' | 'blockedBy'>): string | null =>
  s.state === 'blocked' && s.blockedBy?.machine && !['', 'stopped', 'busy'].includes(s.blockedBy.reason) ? s.blockedBy.machine : null

/** Whether a SQLite Store's banner/action should treat it as waiting on a stopped machine (a broken Store keeps priority). */
export const storeMachineStopped = (s: Pick<StoreRow, 'kind' | 'state' | 'blockedBy'>, machineState?: string | null): boolean =>
  s.state !== 'broken' && !brokenBlock(s) && (stoppedBlock(s) || (s.kind === 'sqlite' && machineState === 'stopped'))

/** Whether a SQLite Store's machine is broken or has an unreadable record. */
export const storeMachineBroken = (s: Pick<StoreRow, 'kind' | 'state' | 'blockedBy'>, machineState?: string | null): boolean =>
  !!brokenBlock(s) || (s.kind === 'sqlite' && machineState === 'broken')

/** Notice / card status tone for a Store: red only for a broken Store or broken machine; stopped machine is neutral. */
export function storeNoticeTone(s: Pick<StoreRow, 'kind' | 'state' | 'blockedBy'>, machineState?: string | null): 'danger' | undefined {
  if (s.state === 'broken' || storeMachineBroken(s, machineState)) return 'danger'
  return undefined
}

export type MachineHealthKey = 'spMachineRunning' | 'spMachineStopped' | 'spMachineBroken' | 'spMachineUnreadable' | 'spMachineBusy' | 'spMachineUnknown'

/** Overview Health › Machine row: grades the machine by its own state (even when the Store itself is broken). */
export function overviewMachineHealth(s: Pick<StoreRow, 'kind' | 'machine' | 'state' | 'blockedBy'>, machineState?: string | null): { tone: 'ok' | 'info' | 'danger', key: MachineHealthKey } {
  if (storeMachineBroken(s, machineState)) {
    return { tone: 'danger', key: s.blockedBy?.reason === 'failed' ? 'spMachineUnreadable' : 'spMachineBroken' }
  }
  if (stoppedBlock(s) || (s.kind === 'sqlite' && machineState === 'stopped')) return { tone: 'info', key: 'spMachineStopped' }
  if (machineState === 'busy' || (s.state === 'blocked' && s.blockedBy?.reason === 'busy')) return { tone: 'info', key: 'spMachineBusy' }
  if (machineState === 'ready' || (isHostName(s.machine) && machineState !== 'broken')) return { tone: 'ok', key: 'spMachineRunning' }
  return { tone: 'info', key: 'spMachineUnknown' }
}

/** How much a Store needs you, and why: its running or failed job first, then its own state. */
export function storeSignal(s: StoreRow, job: StorageJob | undefined, machineState: string | null | undefined, t: StorageT): RowSignal | null {
  if (job && !job.ended) return { state: 'ongoing', reason: doingWords(job, t) }
  if (job?.error) return { state: 'error', reason: endedWords(job, t) }
  // the state's word and its reason; the fix is the card's one action
  if (s.state === 'broken') return { state: 'error', reason: brokenWords(s, t) }
  if (brokenBlock(s)) return { state: 'error', reason: blockedWords(s.blockedBy!, t) }
  if (stoppedBlock(s)) return null
  if (s.state === 'blocked') return s.blockedBy?.reason === 'busy' ? null : { state: 'warning', reason: s.blockedBy?.machine ? blockedWords(s.blockedBy, t) : storeStateWords(s.state, t, s.blockedBy?.reason) }
  if (s.state === 'unknown') return { state: 'warning', reason: storeStateWords(s.state, t) }
  return null
}

/** A Sandbox's state in the machine pages' words: Lost for a broken one whose daemon ended (`lost`, `missing`), else the state word. */
export function sandboxStateWords(b: { state: string, reason?: string | null }, t: StorageT): string {
  if (b.state === 'broken' && (b.reason === 'lost' || b.reason === 'missing')) return t('sandboxLost')
  return storeStateWords(b.state, t)
}

/** A Store's 2.0 state as a chip tone. Stopped machines stay neutral; broken machines and broken Stores are red. */
export function storeTone(state: string, blockedBy?: StoreRow['blockedBy']): Tone {
  if (state === 'ready') return 'success'
  if (state === 'busy') return 'info'
  if (state === 'stopped') return 'neutral'
  if (state === 'broken') return 'danger'
  if (state === 'blocked') {
    if (brokenBlock({ state, blockedBy })) return 'danger'
    if (stoppedBlock({ state, blockedBy }) || blockedBy?.reason === 'busy') return 'neutral'
    return 'warning'
  }
  return 'neutral'
}

const REASON_KEYS = new Map<string, StorageKey>([
  ['corrupt', 'reasonCorrupt'],
  ['outdated', 'reasonOutdated'],
  ['missing', 'reasonMissing'],
  ['unreachable', 'reasonUnreachable'],
  ['failed', 'reasonFailed'],
  ['unresolved', 'reasonUnresolved'],
  ['lost', 'reasonLost'],
  ['engine_down', 'reasonEngineDown'],
  ['unsupported', 'reasonUnsupported'],
  ['not_answering', 'reasonNotAnswering'],
])

/** A Store's state in words (one of the six), with its localized reason when given: `Broken · corrupt` / `损坏 · 数据损坏`. */
export function storeStateWords(state: string, t: StorageT, reason?: string | null): string {
  const word = (() => {
    switch (state) {
      case 'ready': return t('stateReady')
      case 'busy': return t('stateBusy')
      case 'stopped': return t('stateStopped')
      case 'blocked': return t('stateBlocked')
      case 'broken': return t('stateBroken')
      default: return t('stateUnknown')
    }
  })()
  if (!reason) return word
  const key = REASON_KEYS.get(reason.toLowerCase())
  const text = key ? t(key) : reason.replace(/_/g, ' ')
  return `${word} · ${text}`
}

/**
 * A broken PostgreSQL Store with no saved password: every call is refused
 * until its connection is given again (`store connect` with the user and
 * password: Edit connection…).
 */
export const needsLogin = (s: Pick<StoreRow, 'kind' | 'state' | 'postgresql'>): boolean =>
  s.kind === 'postgresql' && s.state === 'broken' && s.postgresql?.passwordSaved === false

/** A broken Store's words: an unknown outcome, a PostgreSQL Store with no saved password, else the state word and its reason. */
export function brokenWords(s: Pick<StoreRow, 'kind' | 'state' | 'reason' | 'postgresql'>, t: StorageT): string {
  if (s.reason === 'unresolved') return t('unresolved')
  if (needsLogin(s)) return `${t('stateBroken')} · ${t('reasonNoLogin')}`
  return storeStateWords(s.state, t, s.reason)
}

/** Whether a Store's sessions are unavailable (owner Q-R3): broken (outdated, missing, …) or blocked, until its fix. */
export const sessionsUnavailable = (s: { state?: string | null, op?: { name: string } | null } | undefined): boolean =>
  s?.state === 'broken' || s?.state === 'blocked' || (s?.state === 'busy' && !!s.op && !sharedOp(opWord(s.op.name)))

/** Why sessions can't open on the Store now: an operation that holds it to itself (a restore, a move), or a Store that can't open. */
export function sessionsBlockedWhy(s: { name?: string, state?: string | null, op?: { name: string } | null } | undefined, t: StorageT): string {
  if (s?.state === 'busy' && s.op) return t('ovSessionBusy', { what: busyWords(opWord(s.op.name), t) })
  return t('ovSessionBlocked')
}

/**
 * A Store's hover tip: LayerFS's own sentence when its answer has one; a
 * PostgreSQL Store with no saved password says to edit its connection;
 * else its fix line.
 */
export function storeTip(s: Pick<StoreRow, 'name' | 'kind' | 'state' | 'reason' | 'postgresql' | 'message' | 'fix'>, t: StorageT): string | undefined {
  if (s.message) return s.message
  if (needsLogin(s)) return t('pgNoLoginTip', { store: s.name })
  // a broken PostgreSQL Store with no sentence of its own: this computer's last check says why (UI pass 2026-12-10)
  const host = s.kind === 'postgresql' && s.state === 'broken' && s.postgresql?.host && !s.postgresql.host.ok ? s.postgresql.host.error : null
  return s.fix ?? host ?? undefined
}

/** A tip's first clause, for a visible line (LayerFS appends "; SQLSTATE …; … omitted" notes the tip keeps). */
export const tipLine = (tip: string): string => tip.split('; ')[0]!.trim()

/** A Store's one action from its `fix`, when the line is a layerfs call the page can name (the card shows it as the tip's action). */
export const storeFix = (s: Pick<StoreRow, 'fix'>): string | null => (typeof s.fix === 'string' && s.fix.startsWith('layerfs ') ? s.fix : null)

/** Where a Store is, in words: the home, a machine, or PostgreSQL. */
export const placeWords = (machine: string | null | undefined): string => machine ?? '?'

// ---------- jobs ----------

/** The phases each call reports, in order. */
export const STEPS: Record<JobKind, readonly string[]> = {
  push: ['check', 'snapshot', 'send', 'verify', 'install', 'record', 'retire'],
  pull: ['check', 'snapshot', 'send', 'verify', 'install', 'record', 'retire'],
  move: ['check', 'snapshot', 'send', 'verify', 'install', 'record', 'retire'],
  // backup.create and backup.restore (LayerFS on_progress)
  backup: ['check', 'snapshot', 'send', 'hash', 'upload'],
  restore: ['check', 'download', 'verify', 'install'],
  // a sqlite Store's; the host names a PostgreSQL Store's own (`steps`)
  compact: ['mark', 'build', 'verify', 'install'],
  // a sqlite Store's; a PostgreSQL Store's (check, convert) come from the host (`steps`)
  upgrade: ['check', 'convert', 'verify', 'commit'],
}

export type StepState = 'done' | 'now' | 'failed' | 'todo'

export function stepsOf(j: StorageJob): { step: string, state: StepState }[] {
  const seen = j.phases?.filter((p) => p.half === (j.half ?? null)).map((p) => p.phase) ?? []
  const base = j.steps?.length ? j.steps : STEPS[j.kind]
  const extras = seen.filter((p) => !base.includes(p))
  const cur = j.error?.phase ?? j.phase ?? null
  const steps = [...base, ...extras, ...(cur && !base.includes(cur) && !extras.includes(cur) ? [cur] : [])]
  const ok = j.ended !== null && j.error === null && (!j.outcome || j.outcome === 'succeeded')
  const at = j.error ? steps.lastIndexOf(j.error.phase ?? j.phase ?? '') : j.phase ? steps.lastIndexOf(j.phase) : j.ended ? -1 : 0
  return steps.map((step, i) => ({ step, state: ok || i < at ? 'done' : i === at ? (j.error ? 'failed' : 'now') : 'todo' }))
}

/**
 * How long each step of a job takes next to the others, so the bar moves at the pace the work does;
 * a kind not listed weighs its steps equally. Backup: measured on 3080 (2026-12-12, ex378, a 1.1 GB
 * SQLite Store on docker to MinIO): check 0.7 s, snapshot 44 s, send 51 s, hash 2 s, upload 18 s.
 * A step the job went past without starting it (a Store on this computer has no send) weighs nothing.
 */
export const STEP_WEIGHTS: Partial<Record<JobKind, Readonly<Record<string, number>>>> = {
  backup: { check: 1, snapshot: 38, send: 44, hash: 2, upload: 15 },
}

export function rawShareOf(j: StorageJob): number {
  if (j.ended) return 1
  const steps = stepsOf(j)
  const at = Math.max(0, steps.findIndex((s) => s.state === 'now'))
  const inner = j.total ? Math.min(1, Math.max(0, (j.done ?? 0) / j.total)) : 0
  const table = STEP_WEIGHTS[j.kind]
  const seen = new Set((j.phases ?? []).filter((p) => p.half === (j.half ?? null)).map((p) => p.phase))
  const weights = steps.map((s, i) => (!table ? 1 : i < at && seen.size > 0 && !seen.has(s.step) ? 0 : table[s.step] ?? 1))
  const all = weights.reduce((n, w) => n + w, 0) || 1
  const before = weights.slice(0, at).reduce((n, w) => n + w, 0)
  const halfShare = (before + (weights[at] ?? 0) * inner) / all
  const half = j.kind === 'move' ? (j.half === 'push' ? 1 : 0) : 0
  const runs = j.kind === 'move' ? 2 : 1
  return Math.min(0.99, Math.max(0, (half + halfShare) / runs))
}

/** Monotonic share done (0..1): never regresses past `maxShare`, never reaches 1 until ended. */
export function shareOf(j: StorageJob): number {
  if (j.ended) return 1
  return Math.min(0.99, Math.max(rawShareOf(j), j.maxShare ?? 0))
}

export function jobPercent(j: StorageJob): number {
  return Math.round(shareOf(j) * 100)
}

const halfRank = (half: StorageJob['half']): number => (half === 'push' ? 2 : half === 'pull' ? 1 : 0)

/** Merge an incoming job snapshot without letting stale polls regress progress or phases. */
export function mergeJob(old: StorageJob | undefined, incoming: StorageJob): StorageJob {
  if (!old) return incoming.ended ? incoming : { ...incoming, maxShare: rawShareOf(incoming) }
  if (old.ended && !incoming.ended) return old
  // an older copy (a start's or Stop's answer arriving after the job's next event) never replaces a newer one
  if (old.rev != null && incoming.rev != null && incoming.rev < old.rev) return old
  if (incoming.ended) return { ...incoming, maxShare: 1 }
  const oldShare = shareOf(old)
  const nextRaw = rawShareOf(incoming)
  const oldHalf = halfRank(old.half)
  const nextHalf = halfRank(incoming.half)
  const oldPhases = old.phases?.length ?? 0
  const nextPhases = incoming.phases?.length ?? 0
  if (nextHalf < oldHalf) return old
  if (nextHalf === oldHalf && nextPhases < oldPhases) return old
  if (nextHalf === oldHalf && nextPhases === oldPhases && incoming.phase === old.phase && (incoming.done ?? -1) < (old.done ?? -1)) return old
  const maxShare = Math.min(0.99, Math.max(oldShare, nextRaw, incoming.maxShare ?? 0))
  // an upgrade's Cancel is sticky: once the host says stopping, a stale poll never turns it back into Cancel
  const stopping = !!(old.stopping || incoming.stopping)
  if (old.ended === incoming.ended && old.phase === incoming.phase && old.done === incoming.done && old.total === incoming.total && old.half === incoming.half && old.maxShare === maxShare && !!old.stopping === stopping) return old
  return { ...incoming, maxShare, ...(stopping ? { stopping } : {}) }
}

export function movePushFailed(j: Pick<StorageJob, 'kind' | 'half' | 'phase' | 'outcome' | 'error'>): boolean {
  if (j.kind !== 'move' || !j.error) return false
  const phase = j.error.phase ?? j.phase ?? null
  if (phase === 'retire' || j.outcome === 'unknown' || j.outcome === 'interrupted') return false
  if (j.error.note === 'pulled') return true
  return j.half === 'push'
}

export const DISK_HEADROOM_RATIO = 1.15
export interface DiskFit {
  state: 'ok' | 'tight' | 'full' | 'unknown'
  free: number | null
  need: number | null
  shortBy: number
}
export function diskFit(free: number | null | undefined, size: number | null | undefined): DiskFit {
  if (free == null || size == null || size <= 0) return { state: 'unknown', free: free ?? null, need: size ?? null, shortBy: 0 }
  if (free < size) return { state: 'full', free, need: size, shortBy: size - free }
  if (free < Math.ceil(size * DISK_HEADROOM_RATIO)) return { state: 'tight', free, need: size, shortBy: 0 }
  return { state: 'ok', free, need: size, shortBy: 0 }
}

/** A step in words. */
export function stepWords(step: string | null, t: StorageT): string {
  switch (step) {
    case 'check': return t('stepCheck')
    case 'snapshot': return t('stepSnapshot')
    case 'send': return t('stepSend')
    case 'verify': return t('stepVerify')
    case 'hash': return t('stepHash')
    case 'upload': return t('stepUpload')
    case 'download': return t('stepDownload')
    case 'install': return t('stepInstall')
    case 'record': return t('stepRecord')
    case 'retire': return t('stepRetire')
    case 'mark': return t('stepMark')
    case 'build': return t('stepBuild')
    case 'swap': return t('stepSwap')
    case 'cleanup': return t('stepCleanup')
    case 'convert': return t('stepConvert')
    case 'commit': return t('stepCommit')
    case null: return t('stepStarting')
    // a step this page has no word for: a plain word, never LayerFS's step code
    default: return t('stepWorking')
  }
}

/** What a running job does, in words. */
export function doingWords(j: StorageJob, t: StorageT): string {
  switch (j.kind) {
    case 'push': return t(j.made ? 'jobMaking' : 'jobPushing', { place: placeWords(j.target) })
    case 'pull': return t('jobPulling', { place: placeWords(j.from) })
    case 'move': return t('jobMoving', { place: placeWords(j.target) })
    case 'backup': return t('jobBackingUp', { place: j.target })
    case 'restore': return t('jobRestoring', { place: j.target })
    case 'compact': return t('jobCompacting', { place: j.store })
    case 'upgrade': return t('jobUpgrading', { place: j.store })
  }
}

/** A job refused because something holds its Store (a compaction while Workspaces are mounted: `InUse`, `MountsActive`). UI pass 3 F10. */
export const inUseJob = (j: Pick<StorageJob, 'error'>): boolean => j.error?.code === 'InUse' || j.error?.code === 'MountsActive'

/** What holds a Store, by the Sandboxes running its daemon (records layout 4: `stores`; an earlier build's, its one `project`). The in-use refusal names only a count. */
export const storeHolders = <B extends { name: string, project?: string | null, stores?: readonly string[] | null }>(store: string, sandboxes: readonly B[]): B[] =>
  sandboxes.filter((b) => (b.stores?.length ? b.stores.includes(store) : !!b.project && b.project.startsWith(`${store}/`)))

/** A Sandbox as the job notices name it: what holds a Store. */
type Holder = { name: string, machine?: string | null, project?: string | null, stores?: readonly string[] | null }

/**
 * A failed job's tip and what holds its Store, the same on Home and on its
 * Store (UI pass 3 F10): for an in-use refusal, the holding Sandboxes first,
 * then LayerFS's code and words, then its fix line (as `fixTip` words it).
 */
export function jobEnd<B extends Holder>(j: Pick<StorageJob, 'error' | 'store'>, sandboxes: readonly B[], t: StorageT, fixTip: (line: string) => string = (line) => line): { holders: B[], tip: string | undefined } {
  const holders = j.error && inUseJob(j) ? storeHolders(j.store, sandboxes) : []
  const tip = j.error ? [...(holders.length ? [t('jobInUseHolders', { holders: holders.map((b) => b.name).join(', ') })] : []), `${j.error.code}: ${j.error.message}`, ...(j.error.fix ? [fixTip(j.error.fix)] : [])].join('\n') : undefined
  return { holders, tip }
}

/**
 * An in-use refusal in plain words, from the refusal's own holders (LayerFS's
 * `detail.holders`), for when no running Sandbox explains it: "When it failed,
 * 263 mounts from work held it". Null when it names none. The holders are the
 * ones at the failure, not now (finding Q): `when` ("at 07:12") dates them.
 * With Doctor off this line is the hint (UI pass 2026-12-10).
 */
export function inUseLine(j: Pick<StorageJob, 'error'>, t: StorageT, when?: string | null): string | null {
  if (!j.error || !inUseJob(j)) return null
  const list: any[] = Array.isArray((j.error.detail as any)?.holders) ? (j.error.detail as any).holders : []
  if (!list.length) return null
  const names = [...new Set(list.map((h) => String(h?.sandbox ?? h?.entity ?? '')).filter(Boolean))]
  const shown = names.slice(0, 3).join(', ') + (names.length > 3 ? ` +${names.length - 3}` : '')
  const n = list.length.toLocaleString()
  if (when) return shown ? t('jobInUseMountsAt', { n, names: shown, when }) : t('jobInUseMountsNAt', { n, when })
  return shown ? t('jobInUseMounts', { n, names: shown }) : t('jobInUseMountsN', { n })
}

/** A failure's clock time for "When it failed at 07:12": the time today, else the date and time. */
export function failedAt(ended: number | null | undefined, now: number = Date.now()): string | null {
  if (ended == null || !Number.isFinite(ended)) return null
  const ms = ended < 1e12 ? ended * 1000 : ended
  const d = new Date(ms)
  const sameDay = new Date(now).toDateString() === d.toDateString()
  return sameDay ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

/** The page a holding Sandbox opens on. */
export const holderTab = (b: Holder): `sandbox:${string}` => `sandbox:${b.machine ?? ''}/${b.name}`

/** How a job ended, in words. `size` writes a byte count (a compaction's freed space); without it the count is left out. */
export function endedWords(j: StorageJob, t: StorageT, size?: (n: number) => string): string {
  if (j.kind === 'upgrade') return upgradeEnd(j, t).word
  if (j.outcome === 'unknown') return t('jobUnknown')
  if (j.outcome === 'interrupted') return t('jobInterrupted')
  // a Stop LayerFS honoured left both sides as they were
  if (j.outcome === 'stopped' && j.kind === 'backup') return t('jobBackupStopped', { place: j.target })
  if (j.outcome === 'stopped' && j.kind === 'restore') return t('jobRestoreStopped', { store: j.store })
  if (j.outcome === 'stopped' && j.kind === 'move' && j.half === 'push') return t('jobMoveStoppedHome', { store: j.store })
  if (j.outcome === 'stopped') return t('jobStoppedStore', { store: j.store })
  const place = j.kind === 'pull' ? placeWords(j.from) : j.kind === 'compact' ? j.store : j.kind === 'backup' || j.kind === 'restore' ? j.target : placeWords(j.target)
  const failPhase = j.error?.phase ?? j.phase ?? null
  if (j.error && failPhase === 'retire' && (j.kind === 'push' || j.kind === 'pull' || j.kind === 'move')) {
    return j.kind === 'pull' || j.half === 'pull'
      ? t('jobRetireHome', { from: placeWords(j.from) })
      : t('jobRetireTarget', { place: placeWords(j.target) })
  }
  if (movePushFailed(j)) {
    return inUseJob(j)
      ? t('jobMovePushInUse', { place })
      : failPhase ? t('jobMovePushFailed', { place, phase: stepWords(failPhase, t) }) : t('jobMovePushFailedEarly', { place })
  }
  if (j.error && j.kind === 'move' && j.half === 'pull' && j.from) {
    const from = placeWords(j.from)
    return inUseJob(j)
      ? t('jobMovePullInUse', { place, from })
      : failPhase ? t('jobMovePullFailed', { place, from, phase: stepWords(failPhase, t) }) : t('jobMovePullFailedEarly', { place, from })
  }
  // in use is its own word; a failure names its step in words, never LayerFS's step code (UI pass 3 F10)
  if (j.error && inUseJob(j)) return t('jobInUse', { what: kindWords(j.kind, t), place })
  if (j.error) return failedWords(j.kind, place, failPhase, t)
  switch (j.kind) {
    case 'push': return t(j.made ? 'jobMade' : 'jobPushed', { place })
    case 'pull': return t('jobPulled', { place })
    case 'move': return t('jobMoved', { place })
    case 'backup':
    case 'restore': {
      // how much it moved and how long it took, when both are known
      const moved = movedBytes(j)
      const took = j.ended && j.started ? j.ended - j.started : null
      const key = j.kind === 'backup' ? (moved !== null && size && took !== null ? 'jobBackedUpIn' : 'jobBackedUp') : (moved !== null && size && took !== null ? 'jobRestoredIn' : 'jobRestored')
      return t(key, { place, size: moved !== null && size ? size(moved) : '', time: took !== null ? elapsedWords(took) : '' })
    }
    case 'compact': {
      // the report's own words: nothing was worth rebuilding, or what the Store shrank by
      if (j.result?.outcome === 'unchanged') return t('jobCompactedNone', { place })
      const freed = j.result?.freed_bytes
      return size && typeof freed === 'number' && freed > 0 ? t('jobCompactedFreed', { place, freed: size(freed) }) : t('jobCompacted', { place })
    }
  }
}

// ---------- Store formats and upgrades (#804) ----------

/**
 * A Store's format in its details row: "3 (latest)", "2 · latest 3", "4 ·
 * newer than this LayerFS", "2 · no upgrade path" (`unsupported`), and
 * "unknown" when it could not be read (`unknown`: a stopped machine, an
 * unreachable server; or an unrecognized `unsupported` one); null when not reported.
 */
export function formatWords(f: StoreFormat | null | undefined, t: StorageT): string | null {
  if (!f) return null
  if (f.status === 'unknown' || f.version === null) return f.status === 'unknown' || f.status === 'unsupported' ? t('fmtUnknown') : null
  const v = String(f.version)
  if (f.status === 'current') return t('fmtLatest', { v })
  if (f.status === 'newer') return t('fmtNewer', { v })
  if (f.status === 'unsupported') return t('fmtNoPath', { v })
  return f.latest !== null ? t('fmtBehind', { v, latest: String(f.latest) }) : v
}

/** A Store's format as a tip: "Format 2 · latest 3", "Format 3 (latest)", "Format 4 · newer than this LayerFS". */
export function formatTip(f: StoreFormat | null | undefined, t: StorageT): string | null {
  const words = formatWords(f, t)
  return words ? t('fmtTip', { words }) : null
}

/**
 * The chip a Store's format earns on its row and page head, or null: an older
 * one with an upgrade path (`outdated`) reads Outdated in red, one with none
 * (`unsupported`) Unsupported format in red, a newer one Newer format in
 * amber; a format that could not be read (`unknown`) earns none. Only from
 * `--with format`; no sentence parsing.
 */
export function formatChip(f: StoreFormat | null | undefined, t: StorageT): { tone: 'danger' | 'warning', label: string } | null {
  if (!f) return null
  if (f.status === 'outdated') return { tone: 'danger', label: t('spOutdated') }
  if (f.status === 'unsupported') return { tone: 'danger', label: t('fmtUnsupportedChip') }
  if (f.status === 'newer') return { tone: 'warning', label: t('fmtNewerChip') }
  return null
}

/** Whether a fix line is `layerfs store upgrade <store>` (the Store's own Upgrade… runs it, not Remove… or Disconnect…). */
export const namesUpgrade = (fix: string | null | undefined, store?: string): boolean => {
  const m = typeof fix === 'string' ? /^layerfs store upgrade (\S+)$/.exec(fix.trim()) : null
  return !!m && (store === undefined || m[1] === store || m[1] === `'${store}'`)
}

/** Whether a Store offers Upgrade…: the runtime has store.upgrade and its format (or a refusal's fix) names it. */
export function canUpgrade(s: Pick<StoreRow, 'name' | 'format'>, view: Pick<StorageView, 'upgrade'> | undefined, refusalFix?: string | null): boolean {
  if (!view?.upgrade) return false
  return s.format?.status === 'outdated' || namesUpgrade(s.format?.fix, s.name) || namesUpgrade(refusalFix, s.name)
}

/** The Upgrade dialog's format line, "Format 2 → 3", or null when the format is not known. */
export function upgradeLine(f: StoreFormat | null | undefined, t: StorageT): string | null {
  return f?.version != null && f.latest != null ? t('fmtArrow', { from: String(f.version), to: String(f.latest) }) : null
}

/** Whether a running upgrade's Cancel is refused: it reached `commit`, the point of no return. */
export const upgradeFinishing = (j: Pick<StorageJob, 'phase' | 'ended'>): boolean => !j.ended && j.phase === 'commit'

export type UpgradeEndState = 'ok' | 'idle' | 'error' | 'warning'

/**
 * How an upgrade ended, as a signal: its state, word and tip (#804 §10).
 * Upgraded green (tip: the format it is at now); cancelled before COMMIT,
 * nothing changed, neutral; failed red with LayerFS's words, which name the
 * check; unknown or interrupted amber with `check` (its Check reads the
 * format), and after a Check, Upgraded or Outdated as the format says.
 */
export function upgradeEnd(j: StorageJob, t: StorageT): { state: UpgradeEndState, word: string, tip: string | null, check: boolean } {
  const place = j.store
  const latest = (v: unknown) => (typeof v === 'number' ? t('fmtTip', { words: t('fmtLatest', { v: String(v) }) }) : null)
  if (j.outcome === 'succeeded' || (!j.outcome && j.ended && !j.error)) {
    const current = j.result?.outcome === 'current'
    return { state: 'ok', word: t(current ? 'jobUpgradeCurrent' : 'jobUpgraded', { place }), tip: latest(j.result?.format_after), check: false }
  }
  if (j.outcome === 'stopped') return { state: 'idle', word: t('jobUpgradeStopped', { place }), tip: t('upgradeStoppedTip'), check: false }
  if (j.outcome === 'unknown' || j.outcome === 'interrupted') {
    const f = j.observation?.kind === 'upgrade' ? j.observation.value?.format as StoreFormat | undefined : undefined
    const amber = t(j.outcome === 'interrupted' ? 'jobUpgradeInterrupted' : 'jobUpgradeUnknown', { place })
    // the host's own look at a restart (`auto`) settles nothing: still interrupted, its read only in the tip, Check offered
    if (j.observation?.auto) return { state: 'warning', word: amber, tip: [t('upgradeUnknownTip'), formatTip(f, t)].filter(Boolean).join('\n'), check: true }
    // a person's Check that read the format settles it: no Check again
    if (f?.status === 'current') return { state: 'ok', word: t('jobUpgraded', { place }), tip: latest(f.version), check: false }
    if (f?.status === 'outdated') return { state: 'error', word: t('jobUpgradeOutdated', { place }), tip: [t('upgradeOutdatedTip'), formatTip(f, t)].filter(Boolean).join('\n'), check: false }
    // the Check could not read the format (no `--with format`, a stopped machine, an unreachable server): still unknown
    if (f?.status === 'unknown') return { state: 'warning', word: amber, tip: [t('upgradeFormatUnknownTip'), formatTip(f, t)].filter(Boolean).join('\n'), check: true }
    return { state: 'warning', word: amber, tip: t('upgradeUnknownTip'), check: true }
  }
  const tip = j.error ? [`${j.error.code}: ${j.error.message}`, ...(j.error.fix ? [j.error.fix] : [])].join('\n') : null
  const phase = j.error?.phase ?? j.phase ?? null
  return { state: 'error', word: inUseJob(j) ? t('jobInUse', { what: kindWords(j.kind, t), place }) : failedWords(j.kind, place, phase, t), tip, check: false }
}

/** A running job's step in words, naming where its bytes go when the step moves them (a backup's copy and upload, a restore's download). */
export function jobStepWords(j: Pick<StorageJob, 'kind' | 'phase' | 'target'>, t: StorageT): string {
  if (j.kind === 'backup' && j.phase === 'send') return t('stepCopyHere')
  if (j.kind === 'backup' && j.phase === 'upload') return t('stepUploadTo', { place: j.target })
  if (j.kind === 'restore' && j.phase === 'download') return t('stepDownloadFrom', { place: j.target })
  return stepWords(j.phase, t)
}

/** When the job's current step began: its phase's first record, else the job's start. */
export function stepStartedAt(j: Pick<StorageJob, 'phase' | 'half' | 'phases' | 'started'>): number {
  const p = (j.phases ?? []).find((x) => x.phase === j.phase && x.half === (j.half ?? null))
  return p?.at ?? j.started
}

/** How many bytes a backup or restore moved: LayerFS's answer, else the last step's total. */
export function movedBytes(j: Pick<StorageJob, 'result' | 'total'>): number | null {
  const r = j.result as { size?: unknown, bytes?: unknown } | null | undefined
  if (typeof r?.size === 'number') return r.size
  if (typeof r?.bytes === 'number') return r.bytes
  return j.total ?? null
}

/** An operation's name as one word, as LayerFS's `intent::word` shows it: `backup.create` is backup, `backup.restore` restore, `store.move` move. */
export function opWord(name: string | null | undefined): string | null {
  if (!name) return null
  if (name === 'backup.create') return 'backup'
  if (name === 'backup.restore') return 'restore'
  return name.slice(name.lastIndexOf('.') + 1)
}

/** Whether an operation shares its Store (`intent::exclusive` is false for both): a backup and a compaction run beside its readers and writers. */
export const sharedOp = (op: string | null | undefined): boolean => op === 'backup' || op === 'compact'

/** The operation the Store runs now, as one word: this host's running job first, else the Store's own `op` (another client's); null when none runs. */
export function busyOp(s: Pick<StoreRow, 'state' | 'op'>, job?: Pick<StorageJob, 'kind' | 'ended'> | null): string | null {
  if (job && !job.ended) return job.kind === 'push' || job.kind === 'pull' ? 'move' : job.kind
  return s.op ? opWord(s.op.name) : null
}

const BUSY_WORDS: Record<string, Parameters<StorageT>[0]> = { backup: 'stateBackingUp', restore: 'stateRestoring', compact: 'stateCompacting', move: 'stateMoving', upgrade: 'stateUpgrading', remove: 'stateRemoving' }

/** A busy Store's state in words: what it does ("Backing up", "Restoring"), "Busy" for an operation without its own word. */
export const busyWords = (op: string | null | undefined, t: StorageT): string => t((op && BUSY_WORDS[op]) || 'stateBusy')

/** A busy Store's tip: what still works while the operation runs. */
export const busyTip = (op: string | null | undefined, t: StorageT): string => t(sharedOp(op) ? 'busyTipShared' : 'busyTipExclusive')

/**
 * Whether the Store's running operation shares it: LayerFS runs a backup and a compaction beside the
 * Store's readers and writers (`intent::exclusive`), so mounts, commits and Add project go on.
 */
export function runsBeside(s: Pick<StoreRow, 'state' | 'op'>, job?: Pick<StorageJob, 'kind' | 'ended'> | null): boolean {
  if (job && !job.ended) return sharedOp(busyOp(s, job)) && (s.state === 'ready' || (s.state === 'busy' && (!s.op || sharedOp(opWord(s.op.name)))))
  return s.state === 'busy' && !!s.op && sharedOp(opWord(s.op.name))
}

/** Why a restore of the Store waits for its Workspaces: LayerFS refuses one while anything holds the Store (`InUse`); null when none is mounted. */
export const restoreWaitsFor = (s: Pick<StoreRow, 'name'>, mounted: number, t: StorageT): string | null =>
  mounted > 0 ? t('bkRestoreNeedsClosed', { count: mounted, store: s.name }) : null

/**
 * Whether a running backup or restore can still stop (LayerFS stops it at its next safe point, leaving
 * the Store and the bucket as they were); a restore's install, one rename, can't. Null: it can; else why not.
 */
export function stopBlocked(j: Pick<StorageJob, 'kind' | 'phase' | 'ended'>, t: StorageT): string | null {
  if (j.ended) return t('jobCantStop')
  if (j.kind === 'restore' && j.phase === 'install') return t('jobStopInstalling')
  return j.phase && NO_STOP[j.kind].includes(j.phase) ? t('jobStopPast', { step: stepWords(j.phase, t) }) : null
}

/**
 * The phases where a job can no longer stop (the host's jobs.ts NO_STOP): past
 * LayerFS's point of no return a Stop is refused, so it never turns a
 * finishing job into an unknown one. A backup stops anywhere.
 */
export const NO_STOP: Record<JobKind, readonly string[]> = {
  push: ['install', 'record', 'retire'],
  pull: ['install', 'record', 'retire'],
  move: ['install', 'record', 'retire'],
  backup: [],
  restore: ['install'],
  compact: ['install', 'swap', 'cleanup'],
  upgrade: ['commit'],
}

/** Asks the host to stop Storage job `id` (any kind; refused past its point of no return). */
export const stopStorageJob = (api: { call: <T>(method: string, path: string, body?: unknown) => Promise<T> }, id: string): Promise<StorageJob> =>
  api.call<StorageJob>('POST', `/api/storage-jobs/${encodeURIComponent(id)}/stop`)

/** What a Stop keeps, as its tip: the Store (and a bucket's copy) as they were. */
export const stopTip = (j: Pick<StorageJob, 'kind'>, t: StorageT): string => t(j.kind === 'backup' || j.kind === 'restore' ? 'jobStopTip' : j.kind === 'move' ? 'jobStopTipMove' : 'jobStopTipStore')

/** Elapsed time as m:ss (h:mm:ss past an hour). */
export function elapsedWords(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60
  const two = (n: number) => String(n).padStart(2, '0')
  return h ? `${h}:${two(m)}:${two(r)}` : `${m}:${two(r)}`
}

/** A job kind as a noun. */
export function kindWords(kind: JobKind, t: StorageT): string {
  switch (kind) {
    case 'push': return t('kindPush')
    case 'pull': return t('kindPull')
    case 'move': return t('kindMove')
    case 'backup': return t('kindBackup')
    case 'restore': return t('kindRestore')
    case 'compact': return t('kindCompact')
    case 'upgrade': return t('kindUpgrade')
  }
}

/** The backups and restores through a bucket that its page shows: every running one, then each Store's last one while it failed (until dismissed) or ended well a minute ago. */
export function bucketJobs(jobs: readonly StorageJob[], bucket: string, dismissed: ReadonlySet<string>, now: number): StorageJob[] {
  const mine = jobs.filter((j) => (j.kind === 'backup' || j.kind === 'restore') && j.target === bucket)
  const stores = [...new Set(mine.map((j) => j.store))]
  return stores.map((store) => cardJob(mine, store, dismissed, now)).filter((j): j is StorageJob => !!j)
    .sort((a, b) => Number(!!a.ended) - Number(!!b.ended) || b.started - a.started)
}

/** How long a job that ended well stays on its Store. */
export const SHOW_DONE_MS = 60_000

/** The job a Store shows: running, else its newest ended job while it failed (until dismissed) or ended well a minute ago. */
export function cardJob(jobs: readonly StorageJob[], store: string, dismissed: ReadonlySet<string>, now: number): StorageJob | undefined {
  const mine = jobs.filter((j) => j.store === store)
  const running = mine.find((j) => !j.ended)
  if (running) return running
  const last = mine.filter((j) => j.ended).sort((a, b) => b.ended! - a.ended!)[0]
  if (!last || dismissed.has(last.id)) return undefined
  return last.error || now - last.ended! < SHOW_DONE_MS ? last : undefined
}

/**
 * Whether a failed job's notice no longer holds (UI pass 3 F11): its Store is
 * gone, or a later job of the same kind on that Store ended without an error
 * (a compaction that failed, then one that worked).
 */
export function failureSuperseded(job: Pick<StorageJob, 'id' | 'kind' | 'store' | 'ended'>, jobs: readonly Pick<StorageJob, 'id' | 'kind' | 'store' | 'ended' | 'error'>[], stores: readonly { name: string }[]): boolean {
  if (!stores.some((s) => s.name === job.store)) return true
  const sameFamily = (kind: JobKind) => kind === job.kind || (job.kind === 'move' && (kind === 'push' || kind === 'pull'))
  return jobs.some((j) => j.id !== job.id && j.store === job.store && sameFamily(j.kind) && j.ended != null && job.ended != null && j.ended > job.ended && !j.error)
}

/** How many jobs run, and how many failed and are not dismissed. */
export function jobCounts(jobs: readonly StorageJob[], dismissed: ReadonlySet<string>) {
  const latest = new Map<string, StorageJob>()
  for (const j of jobs) if (!latest.has(j.store) || j.started > latest.get(j.store)!.started) latest.set(j.store, j)
  const last = [...latest.values()]
  return { running: last.filter((j) => !j.ended).length, failed: last.filter((j) => j.ended && j.error && !dismissed.has(j.id)).length }
}

// ---------- PostgreSQL: the machines attached to a Store ----------

/** The machines attached to a PostgreSQL Store, in LayerFS's order. */
export function attachedMachines(s: Pick<StoreRow, 'attached'>): string[] {
  return (s.attached ?? []).map((a) => a.machine)
}

/** The PostgreSQL Stores attached to `machine`, or with a Sandbox there now (`busy`: their names), by name. */
export function pgStoresOn(view: Pick<StorageView, 'stores'>, machine: string, busy: ReadonlySet<string> = new Set()): StoreRow[] {
  return view.stores.filter((s) => s.kind === 'postgresql' && (attachedMachines(s).includes(machine) || busy.has(s.name))).sort((a, b) => a.name.localeCompare(b.name))
}

/** Whether a new PostgreSQL session may be placed on `m`: it runs, runs PostgreSQL Sandboxes and is not broken (the host's placement.ts). */
export const pgPlaceable = (m: { state?: string | null, supports?: readonly string[] | null } | undefined): boolean =>
  !!m && (!m.supports || m.supports.includes('postgresql_sandbox')) && (m.state ?? 'ready') === 'ready'

/**
 * The machine a new session of PostgreSQL Store `s` runs on when the person
 * names none (the host's placement.ts order, without its Sandbox read): the
 * project's last machine while it is attached, else the only attached
 * machine, else none (null: the person picks one). Never a broken or stopped
 * machine, and never a machine guessed.
 */
export function pgDefaultMachine(s: Pick<StoreRow, 'attached'> | undefined, machines: readonly { name: string, state?: string | null, supports?: readonly string[] | null }[], last?: string | null): string | null {
  const ok = (name: string | null | undefined): name is string => !!name && pgPlaceable(machines.find((m) => m.name === name))
  const rows = s?.attached ?? []
  if (ok(last) && rows.some((a) => a.machine === last)) return last
  return rows.length === 1 && ok(rows[0]!.machine) ? rows[0]!.machine : null
}

/** "<what> <place> failed while <step>", or without the step when LayerFS refused before naming one. */
function failedWords(kind: JobKind, place: string, phase: string | null, t: StorageT): string {
  const what = kindWords(kind, t)
  return phase ? t('jobFailed', { what, place, phase: stepWords(phase, t) }) : t('jobFailedEarly', { what, place })
}

/** A job whose call still waits its turn, in words (behind the host's running long calls, or another call on its Store); null once it runs. */
export function waitWords(w: JobWait | null | undefined, t: StorageT): string | null {
  if (!w) return null
  return 'store' in w ? t('jobWaitStore', { store: w.store }) : t('jobWaitLane', { count: w.running })
}
