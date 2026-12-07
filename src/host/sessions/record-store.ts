/**
 * The plugin's own records of project sessions, keyed by session id
 * (docs/specs/stock-session-logs.md §3, §5): which project owns each session
 * (`index.json`, with deletion records), the project catalog, and each
 * session's `binding.json` (annotations), `calls.jsonl` (receipts) and
 * `bindings.jsonl` (binding events) in `<state>/sessions/<id>/`.
 *
 * DSH keeps the conversation log itself in its own store; nothing here reads or
 * routes it. Callers reach this service through `SessionRecords` (records.ts).
 */
import { Service, type Context } from '@deepseek-ai/cordis'
import { randomUUID } from 'node:crypto'
import { closeSync, existsSync, fsyncSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync, writeSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { ProjectCatalog, type ProjectIdentity, type CatalogProject } from './catalog.ts'
import { CliError } from '../layerfs/cli.ts'
import {
  foldRead, RECEIPT_CAP, RECEIPT_META, receiptDisposition, readOnlyOperation, withReceiptMeta,
  type Invocation, type ReceiptMeta,
} from '../layerfs/tracing.ts'
import { BINDINGS_CAP, BINDINGS_FILE, BINDINGS_MARKER, completeTarget, isBindingEvent, parseBindings, type BindingEvent } from '../../shared/bindings.ts'

declare module '@deepseek-ai/cordis' {
  interface Context { layerfsRecords: LayerfsRecords }
}

/** A project session's owner: `key` and `identity.id` are both the project UUID. */
export type Owner = { project: string, key: string, identity: ProjectIdentity }
/** `index.json`: owners, and conversations deleted on purpose (never imported back implicitly). */
export type SessionIndex = { version: 1, sessions: Record<string, Owner>, deleted: Record<string, { project: string, at: number }> }
export const INDEX_FILE = 'index.json'


/**
 * A session's LayerFS files sit in `<state>/sessions/<id>/`
 * (docs/specs/stock-session-logs.md §3), one receipt per line, so a metadata read
 * never parses a long session's history:
 *
 * - `binding.json` keeps annotations only (`version`, `sessionId`, `project`,
 *   `title`, `checkpoints`, `archive`, `bindingKind`, `codeBranch`, ...).
 * - `calls.jsonl` keeps the receipts, append-only. A write is one
 *   `writeSync` on a descriptor opened `a+` (`O_APPEND`) and no fsync per line:
 *   the tool call already ran and its tagged call-log line rebuilds the receipt
 *   (see tracing.ts), so a crash losing the unsynced tail does not lose a call.
 *   Migration and compaction fsync because they move data.
 *
 * The byte budget bounds an outlier session (83k receipts is ~55 MB). When the
 * file would exceed it, compaction keeps the newest complete lines and puts a
 * marker at the top recording how many older receipts were dropped.
 */
const RECEIPTS_FILE = 'calls.jsonl'
const SIDECAR_FILE = 'binding.json'
/** Receipts bytes retained per session; past this the oldest lines are dropped. */
const RECEIPT_BYTE_BUDGET = 32 * 1024 * 1024
/** First line of a compacted receipts file; it is not a receipt. */
const RECEIPTS_MARKER = '$layerfsReceipts'
/** Parsed receipts files kept hot: the trajectory rereads one session. */
const RECEIPT_CACHE_ENTRIES = 8
const RECEIPT_CACHE_BYTES = 64 * 1024 * 1024

/** A page of a session's retained receipts, oldest first unless `from` is negative. */
export interface ReceiptPage {
  /** The receipts in the requested window. Rows are shared cached objects: read, do not mutate. */
  invocations: any[]
  /** Retained receipts after id de-duplication. */
  total: number
  /** Index of the first returned receipt in retained order. */
  from: number
  /** Older receipts were dropped by the byte budget, or this page is not the whole set. */
  truncated: boolean
  /** Receipts permanently dropped by the byte budget (from the compaction marker). */
  dropped: number
  /** Unparseable lines skipped (a crashed final line is one). */
  skipped: number
  /** Bytes read from the receipts file when this page was loaded (0 on a cache hit). */
  bytes: number
}

/** One parsed receipts file, before paging. */
interface ReceiptLoad { receipts: any[], dropped: number, skipped: number, bytes: number }

/** The receipts sibling of a sidecar path. */
function receiptsPathOf(sidecar: string): string { return join(dirname(sidecar), RECEIPTS_FILE) }
/**
 * The binding events sibling of a sidecar path (`bindings.jsonl`,
 * docs/specs/workspace-bindings.md §4): written only by the host, append-only,
 * the same discipline as `calls.jsonl` (one `writeSync` per line on an `a+`
 * descriptor, no fsync per line). A handful of lines per session; past
 * {@link BINDINGS_CAP} lines the oldest are dropped behind a marker line.
 */
function bindingsPathOf(sidecar: string): string { return join(dirname(sidecar), BINDINGS_FILE) }

/** Device, inode, size and nanosecond times: an append or replacement changes it. */
function fileIdentity(path: string): { key: string, bytes: number } | undefined {
  try {
    const s = statSync(path, { bigint: true })
    return { key: `${s.dev}:${s.ino}:${s.size}:${s.mtimeNs}:${s.ctimeNs}`, bytes: Number(s.size) }
  } catch { return undefined }
}

/** Write a whole file durably, then rename it into place (atomic replacement). */
function atomicBytes(path: string, data: Buffer | string): void {
  mkdirSync(dirname(path), { recursive: true })
  const tmp = `${path}.${randomUUID()}.tmp`
  const fd = openSync(tmp, 'w', 0o600)
  try { writeSync(fd, typeof data === 'string' ? Buffer.from(data) : data); fsyncSync(fd) } finally { closeSync(fd) }
  renameSync(tmp, path)
}

/** Receipts merged by id: the first occurrence keeps its place, the last value wins. */
function dedupeReceipts(rows: readonly any[]): any[] {
  const out: any[] = []
  const byId = new Map<string, number>()
  for (const row of rows) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) continue
    if (typeof row.id === 'string') {
      const at = byId.get(row.id)
      if (at !== undefined) { out[at] = row; continue }
      byId.set(row.id, out.length)
    }
    out.push(row)
  }
  return out
}

/** Parse one receipts file. A partial or corrupt line is skipped, never fatal. */
function receiptLoadOf(buffer: Buffer): ReceiptLoad {
  const receipts: any[] = []
  const byId = new Map<string, number>()
  let dropped = 0, skipped = 0
  for (const line of buffer.toString('utf8').split('\n')) {
    if (!line) continue
    let row: any
    try { row = JSON.parse(line) } catch { skipped++; continue }
    if (row && typeof row === 'object' && !Array.isArray(row) && row[RECEIPTS_MARKER]) {
      const count = Number(row[RECEIPTS_MARKER]?.dropped)
      if (Number.isFinite(count) && count > 0) dropped = Math.max(dropped, count)
      continue
    }
    if (!row || typeof row !== 'object' || Array.isArray(row)) { skipped++; continue }
    if (typeof row.id === 'string') {
      const at = byId.get(row.id)
      if (at !== undefined) { receipts[at] = row; continue }
      byId.set(row.id, receipts.length)
    }
    receipts.push(row)
  }
  return { receipts, dropped, skipped, bytes: buffer.byteLength }
}

/** Page a parsed file. A negative `from` counts back from the newest receipt. */
function pageOf(load: ReceiptLoad, from?: number, limit?: number): ReceiptPage {
  const total = load.receipts.length
  let start = from === undefined || !Number.isFinite(from) ? 0 : Math.trunc(from)
  if (start < 0) start = Math.max(0, total + start)
  start = Math.min(Math.max(0, start), total)
  const count = limit === undefined || !Number.isFinite(limit) ? total - start : Math.max(0, Math.trunc(limit))
  const invocations = load.receipts.slice(start, start + count)
  return { invocations, total, from: start, truncated: load.dropped > 0 || start > 0 || start + invocations.length < total, dropped: load.dropped, skipped: load.skipped, bytes: load.bytes }
}

/** The value a caller sees. `invocations` is lazy when receipts live beside the
 * file: it is empty-cost until read, and is not part of the on-disk metadata. */
export interface SessionSidecar {
  version: 1
  sessionId: string
  project: string
  invocations: any[]
  /** The read-only receipt counter (see `layerfs/tracing.ts`); absent before the first fold. */
  receipts?: ReceiptMeta
  archive?: { count: number, updatedAt: number, error?: string }
  [key: string]: any
}


function atomicJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true })
  const tmp = `${path}.${randomUUID()}.tmp`
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
  renameSync(tmp, path)
}

/** Identifies one version of a file; atomic replacement changes the inode. */
function signatureOf(path: string): string {
  try { const s = statSync(path); return `${s.ino}:${s.size}:${s.mtimeMs}` } catch { return 'missing' }
}


/** An owner's key and identity: the project UUID. */
const PROJECT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
/** Validate one owner entry; a damaged index must not silently turn project sessions normal. */
export function assertOwner(owner: any): asserts owner is Owner {
  if (!owner || !PROJECT_UUID.test(owner.key) || !PROJECT_UUID.test(owner.identity?.id) || typeof owner.project !== 'string' || !/^[a-z0-9][a-z0-9_.-]*\/[a-z0-9][a-z0-9_.-]*$/.test(owner.project)) throw new Error('Invalid LayerFS session owner identity')
}
/** Read `index.json` (an absent file is empty). */
export function readIndex(path: string): SessionIndex {
  const value = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : { version: 1, sessions: {}, deleted: {} }
  if (value?.version !== 1 || !value.sessions || typeof value.sessions !== 'object' || Array.isArray(value.sessions)) throw new Error('Invalid LayerFS session index')
  if (!value.deleted || typeof value.deleted !== 'object' || Array.isArray(value.deleted)) value.deleted = {}
  for (const owner of Object.values(value.sessions)) assertOwner(owner)
  return value
}
/** A session id usable as a folder name. */
const SESSION_DIR = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/

const pause = new Int32Array(new SharedArrayBuffer(4))
/**
 * Hold an exclusive lock file while `run` executes. Short synchronous critical
 * sections only (read, change one entry, rename). A lock left by a crashed
 * process is broken after `staleMs`.
 */
export function withFileLock<T>(lock: string, run: () => T, { timeoutMs = 10_000, staleMs = 30_000 } = {}): T {
  mkdirSync(dirname(lock), { recursive: true })
  const deadline = Date.now() + timeoutMs
  let fd: number | undefined
  while (fd === undefined) {
    try { fd = openSync(lock, 'wx', 0o600) } catch (error: any) {
      if (error?.code !== 'EEXIST') throw error
      try { if (Date.now() - statSync(lock).mtimeMs > staleMs) { unlinkSync(lock); continue } } catch { continue }
      if (Date.now() > deadline) throw new Error(`Timed out waiting for ${lock}`)
      Atomics.wait(pause, 0, 0, 10)
    }
  }
  try { return run() } finally {
    closeSync(fd)
    try { unlinkSync(lock) } catch { /* already broken as stale */ }
  }
}

export class LayerfsRecords extends Service {
  static inject = ['layerfs']
  private catalogInstance?: { root: string, catalog: ProjectCatalog }
  private indexCache?: SessionIndex
  private indexPath?: string
  private indexSignature?: string
  /**
   * Parsed sidecars kept for the trajectory's frequent reads, by file path and
   * identity. Re-parsing `binding.json` on every event would dominate the
   * Trajectory tab. A rewrite replaces the inode, so a hit is a fresh read.
   * Bounded by count and source bytes.
   */
  private readonly sidecars = new Map<string, { id: string, key: string, bytes: number, meta: any, value: SessionSidecar }>()
  /** Session id -> its sidecar path, so a write can drop exactly that entry. */
  private readonly sidecarPaths = new Map<string, string>()
  private sidecarBytes = 0
  /** Parsed receipts files, kept apart from metadata so one never pays for the other. */
  private receiptCache?: { entries: Map<string, { key: string, load: ReceiptLoad }>, bytes: number }
  private get receiptsCache(): { entries: Map<string, { key: string, load: ReceiptLoad }>, bytes: number } {
    return (this.receiptCache ??= { entries: new Map(), bytes: 0 })
  }
  /** Tests may lower the cap; production uses {@link RECEIPT_BYTE_BUDGET}. */
  private receiptBudget?: number
  private get receiptBudgetBytes(): number { return this.receiptBudget ?? RECEIPT_BYTE_BUDGET }

  constructor(ctx: Context) {
    super(ctx, 'layerfsRecords')
  }

  private get service(): any { return (this as any).ctx.get('layerfs') }
  private get store(): any { return (this as any).ctx.get('layerfsSessions')?.store }
  /** `<state>/sessions`: the index, the catalog and one folder per session. */
  get projectHome(): string { return this.service.projectSessionHome }

  // ---------------------------------------------------------------- the index

  /**
   * `index.json`, reloaded when another process replaced it; writes change it
   * under a lock against the file's current contents, so concurrent writers
   * never drop each other's entries.
   */
  private get index(): SessionIndex {
    const path = join(this.projectHome, INDEX_FILE)
    const signature = signatureOf(path)
    if (!this.indexCache || this.indexPath !== path || this.indexSignature !== signature) {
      this.indexCache = readIndex(path)
      this.indexPath = path
      this.indexSignature = signature
    }
    return this.indexCache!
  }
  /** Change the index under its lock. */
  private writeIndex(change: (index: SessionIndex) => void): void {
    const path = join(this.projectHome, INDEX_FILE)
    withFileLock(`${path}.lock`, () => {
      const index = readIndex(path)
      change(index)
      atomicJson(path, index)
      this.indexCache = index
      this.indexPath = path
      this.indexSignature = signatureOf(path)
    })
  }
  /** Set (or with `undefined`, remove) one session's owner. */
  private setOwner(id: string, owner: Owner | undefined): void {
    this.writeIndex((index) => { if (owner) index.sessions[id] = owner; else delete index.sessions[id] })
    this.invalidateSidecar(id)
    this.invalidateDiscovery(undefined)
  }

  /** Ownership is local durable metadata, readable without reaching LayerFS. */
  ownerOf(id: string): { project: string } | undefined {
    if (!this.service) return undefined
    const owner = this.index.sessions[id]
    return owner ? { project: owner.project } : undefined
  }
  ownedSessionIds(project?: string, projectId?: string): string[] {
    if (!this.service) return []
    return Object.entries(this.index.sessions).filter(([, owner]) => (!project || owner.project === project) && (!projectId || owner.identity.id === projectId)).map(([id]) => id)
  }
  projectIdOf(id: string): string | undefined { return this.index.sessions[id]?.identity.id }
  get catalog(): ProjectCatalog {
    if (this.catalogInstance?.root !== this.projectHome) this.catalogInstance = { root: this.projectHome, catalog: new ProjectCatalog(() => this.service.lfs, this.projectHome) }
    return this.catalogInstance.catalog
  }
  /** Reading local logs requires no Store. Execution and archive writes must
   * freshly find the owner's project UUID at its address, including on an
   * already mounted session; a missing or different UUID blocks them. */
  async assertSessionIdentity(id: string): Promise<CatalogProject | undefined> {
    const owner = this.index.sessions[id]
    if (!owner) return undefined
    const expected = owner.identity.id
    const row = await this.catalog.resolve(owner.project, { claim: false }).catch((error: any) => {
      if (error?.code === 'ProjectIdentityChanged') throw new CliError('ProjectIdentityChanged', 'The project identity changed. Conversation history was retained and execution is blocked.')
      throw error
    })
    if (row.projectId !== expected) throw new CliError('ProjectIdentityChanged', 'The project identity changed. Conversation history was retained and execution is blocked.')
    return row
  }
  async catalogProjects(): Promise<CatalogProject[]> {
    const rows = await this.catalog.list()
    // Owners whose project is not listed live keep a row, so their histories stay reachable.
    for (const owner of Object.values(this.index.sessions)) {
      const id = owner.identity.id
      if (rows.some((row) => row.projectId === id)) continue
      const [store, name] = owner.project.split('/')
      const row: CatalogProject = { projectId: id, identity: owner.identity, key: owner.project, name, store, kind: null, machine: null,
        created: owner.identity.created ?? null, lastSeen: 0, catalogState: 'unavailable', catalogError: 'The original project identity cannot currently be verified.', storeState: null }
      this.catalog.remember(row)
      rows.push(row)
    }
    return rows
  }

  /**
   * Record that `session` (a live session or its id) belongs to `project`, or
   * with `null` to none. Ownership only: DSH keeps the log where it is. A
   * session already owned by the same project has its identity checked.
   */
  async migrateProject(session: any, project: string | null): Promise<void> {
    const id = typeof session === 'string' ? session : String(session.id)
    const old = this.index.sessions[id]
    if (!project) { if (old) this.setOwner(id, undefined); return }
    const row = await this.catalog.resolve(project)
    if (old && old.project === project) await this.assertSessionIdentity(id)
    const next: Owner = { project, key: row.projectId, identity: row.identity! }
    if (old && old.project === next.project && old.key === next.key) return
    this.setOwner(id, next)
    // The binding names the new project (projectId follows the owner).
    if (existsSync(this.sidecarFile(id))) await this.updateSidecar(id, (value) => { value.project = project })
  }

  /** Whether this conversation was deleted here. Only an explicit import brings it back. */
  isDeleted(id: string): boolean { return !!this.index.deleted[id] }
  /** An explicit import of a deleted conversation lifts its deletion record. */
  undelete(id: string): void {
    if (!this.isDeleted(id)) return
    this.writeIndex((index) => { delete index.deleted[id] })
  }
  /**
   * Delete project conversations (docs/specs/stock-session-logs.md §8): DSH
   * archives each one (DSH has no session delete, so its log stays in DSH's
   * store as an archived session), then its LayerFS records and owner entry go
   * and a deletion record keeps store sync and open-by-id from importing it back.
   * A session with no log (a never-started draft) cannot be archived; its
   * records still go.
   * @returns the ids whose owner entry or records were removed.
   */
  async deleteSessions(ids: readonly string[]): Promise<string[]> {
    if (!this.service) return []
    const registry = (this as any).ctx.get('workspaceRegistry')
    const removed: string[] = []
    const deleted: SessionIndex['deleted'] = {}
    for (const id of ids) {
      const owner = this.index.sessions[id]
      if (!owner) continue
      await Promise.resolve(registry?.archiveSession?.(id)).catch(() => {})
      deleted[id] = { project: owner.project, at: Date.now() }
      this.invalidateSidecar(id)
      if (SESSION_DIR.test(id)) rmSync(join(this.projectHome, id), { recursive: true, force: true })
      this.invalidateDiscovery(owner.project)
      removed.push(id)
    }
    if (removed.length) {
      this.writeIndex((index) => { for (const id of removed) delete index.sessions[id]; Object.assign(index.deleted, deleted) })
      this.invalidateDiscovery(undefined)
    }
    return removed
  }

  // ------------------------------------------------------- sidecar and receipts

  /** `<state>/sessions/<id>/binding.json`. */
  private sidecarFile(id: string): string {
    if (!SESSION_DIR.test(id)) throw new CliError('InvalidInput', `Not a session id: ${id}`)
    return join(this.projectHome, id, SIDECAR_FILE)
  }
  /** The sidecar path, by id (async for the callers written against a log lookup). */
  private async sidecarPath(id: string, _snapshot?: unknown): Promise<string> { return this.sidecarFile(String(id)) }

  private sidecarIdentity(path: string): { key: string, bytes: number } | undefined { return fileIdentity(path) }
  /** Drop only the sidecar entry: its receipts file did not change with the metadata. */
  private forgetSidecarEntry(path: string): void {
    const kept = this.sidecars.get(path)
    if (!kept) return
    this.sidecars.delete(path)
    this.sidecarBytes -= kept.bytes
    if (this.sidecarPaths.get(kept.id) === path) this.sidecarPaths.delete(kept.id)
  }
  private forgetSidecar(path: string): void {
    this.forgetReceipts(receiptsPathOf(path))
    this.forgetSidecarEntry(path)
  }
  private forgetReceipts(path: string): void {
    const kept = this.receiptsCache.entries.get(path)
    if (!kept) return
    this.receiptsCache.entries.delete(path)
    this.receiptsCache.bytes -= kept.load.bytes
  }
  private rememberReceipts(path: string, key: string, load: ReceiptLoad): void {
    this.forgetReceipts(path)
    this.receiptsCache.entries.set(path, { key, load })
    this.receiptsCache.bytes += load.bytes
    while (this.receiptsCache.entries.size > RECEIPT_CACHE_ENTRIES || (this.receiptsCache.bytes > RECEIPT_CACHE_BYTES && this.receiptsCache.entries.size > 1)) {
      const oldest = this.receiptsCache.entries.keys().next().value
      if (oldest === undefined) break
      this.forgetReceipts(oldest)
    }
  }
  private rememberSidecar(path: string, id: string, key: string, bytes: number, meta: any): void {
    // Replacing the metadata does not touch calls.jsonl; keep its parsed cache.
    this.forgetSidecarEntry(path)
    this.sidecars.set(path, { id, key, bytes, meta, value: this.sidecarValue(path, meta) })
    this.sidecarPaths.set(id, path)
    this.sidecarBytes += bytes
    while (this.sidecars.size > 1024 || (this.sidecarBytes > 64 * 1024 * 1024 && this.sidecars.size > 1)) {
      const oldest = this.sidecars.keys().next().value as string
      this.forgetSidecar(oldest)
    }
  }
  /** Drop one session's cached sidecar after its file, its log or its route changed. */
  private invalidateSidecar(id: string): void {
    const path = this.sidecarPaths.get(id)
    if (path !== undefined) this.forgetSidecar(path)
    this.sidecarPaths.delete(id)
  }
  /** A local write changed what a project's stored-session list shows (save, import, delete). */
  private invalidateDiscovery(project: string | undefined): void {
    try { this.store?.invalidateDiscovery?.(project) } catch { /* the discovery memo is best effort */ }
  }
  /** Read one sidecar file; overridable so a test can count real file reads. */
  private readSidecarFile(path: string): SessionSidecar | undefined {
    return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) as SessionSidecar : undefined
  }
  /** Read one receipts file; overridable so a test can count real receipts reads. */
  private readReceiptsFile(path: string): Buffer | undefined {
    try { return readFileSync(path) } catch (error: any) {
      if (error?.code === 'ENOENT') return undefined
      throw error
    }
  }
  /** One parsed receipts file while its identity holds (an append moves size/mtime). */
  private receiptLoadAt(sidecarPath: string): ReceiptLoad | undefined {
    const path = receiptsPathOf(sidecarPath)
    const identity = fileIdentity(path)
    if (identity === undefined) { this.forgetReceipts(path); return undefined }
    const kept = this.receiptsCache.entries.get(path)
    if (kept?.key === identity.key) {
      // Keep it hot for the next read.
      this.receiptsCache.entries.delete(path)
      this.receiptsCache.entries.set(path, kept)
      return kept.load
    }
    const buffer = this.readReceiptsFile(path)
    if (buffer === undefined) { this.forgetReceipts(path); return undefined }
    const load = receiptLoadOf(buffer)
    this.rememberReceipts(path, identity.key, load)
    return load
  }
  /** Receipts for a sidecar: its sibling `calls.jsonl`. */
  private receiptsFor(sidecarPath: string): ReceiptLoad {
    return this.receiptLoadAt(sidecarPath) ?? { receipts: [], dropped: 0, skipped: 0, bytes: 0 }
  }
  /** What a `cached: true` read shares: metadata plus a lazy receipts property. */
  private sidecarValue(path: string, meta: any): SessionSidecar {
    const value: any = { ...meta }
    // The receipts array carries the counter (non-enumerably) for trajectory
    // inputs that hand over only the array; `value.receipts` is the same object.
    Object.defineProperty(value, 'invocations', {
      enumerable: true, configurable: true,
      // Metadata consumers (sessions.list) never pay for this; receipt readers do.
      get: () => withReceiptMeta(this.receiptsFor(path).receipts, meta[RECEIPT_META]),
    })
    return value
  }
  /** What an ordinary read returns: metadata deep-copied, receipts copied on access. */
  private sidecarCopy(path: string, meta: any): SessionSidecar {
    const copy: any = structuredClone(meta)
    let memo: any[] | undefined
    Object.defineProperty(copy, 'invocations', {
      enumerable: true, configurable: true,
      get: () => (memo ??= withReceiptMeta(structuredClone(this.receiptsFor(path).receipts), meta[RECEIPT_META])),
    })
    return copy
  }
  /**
   * The session's `binding.json`, kept while the file's identity holds. `cached`
   * shares the value (the Trajectory tab rereads on every event); every other
   * caller gets a copy, so it can keep or mutate it freely. A sidecar passed in
   * by a caller that has already stat'ed the log (`snapshot`) avoids that stat.
   * An absent sidecar is never cached, so one written later shows next read.
   *
   * A metadata read never opens `calls.jsonl`: `invocations` is lazy. A caller
   * that touches it pays for the retained receipts; paged readers use
   * {@link readReceipts}.
   */
  async readSidecar(id: string, options: { cached?: boolean, snapshot?: any } = {}): Promise<SessionSidecar | undefined> {
    const path = await this.sidecarPath(id, options.snapshot)
    const identity = this.sidecarIdentity(path)
    if (identity === undefined) { this.invalidateSidecar(id); return undefined }
    const kept = this.sidecars.get(path)
    if (kept?.key === identity.key) {
      // Keep it hot for the next read.
      this.sidecars.delete(path)
      this.sidecars.set(path, kept)
      return options.cached ? kept.value : this.sidecarCopy(path, kept.meta)
    }
    const meta = this.readSidecarFile(path)
    if (meta === undefined) { this.invalidateSidecar(id); return undefined }
    this.rememberSidecar(path, id, identity.key, identity.bytes, meta)
    const entry = this.sidecars.get(path)!
    return options.cached ? entry.value : this.sidecarCopy(path, entry.meta)
  }
  /**
   * One session's receipts, paged: `from` indexes retained order, oldest first
   * (a negative value counts back from the newest, so `{ from: -50 }` is the
   * newest page), and `limit` bounds the result. The file is streamed from disk
   * once per identity; stale entries are never served after a write.
   */
  /** The session's receipts file (`layerfs/calls.jsonl`), found by id; it may not exist yet. */
  async receiptsPath(id: string): Promise<string> { return receiptsPathOf(await this.sidecarPath(id)) }
  async readReceipts(id: string, options: { from?: number, limit?: number, snapshot?: any } = {}): Promise<ReceiptPage> {
    const path = await this.sidecarPath(id, options.snapshot)
    return pageOf(this.receiptsFor(path), options.from, options.limit)
  }
  /** Write all receipts (an assigned array, import merge and the count cap), atomically and durably. */
  private writeReceipts(sidecarPath: string, rows: readonly any[], dropped = 0): void {
    // Same marker B1's byte compaction writes: the cumulative count a reader
    // skips and reports as `dropped`/`truncated`.
    let text = dropped > 0 ? `${JSON.stringify({ [RECEIPTS_MARKER]: { version: 1, truncated: true, dropped, at: Date.now() } })}\n` : ''
    for (const row of rows) text += `${JSON.stringify(row)}\n`
    const path = receiptsPathOf(sidecarPath)
    atomicBytes(path, text)
    // The rows are already in memory: seed the parsed cache instead of making
    // the next trajectory read parse them back off disk.
    const identity = fileIdentity(path)
    if (identity) this.rememberReceipts(path, identity.key, { receipts: dedupeReceipts(rows), dropped, skipped: 0, bytes: identity.bytes })
    else this.forgetReceipts(path)
  }
  /** Receipts kept per session; overridable so a test can use a small cap. */
  private receiptCap?: number
  private get receiptLimit(): number { return this.receiptCap ?? RECEIPT_CAP }
  /**
   * The per-session cap: keep the newest {@link receiptLimit} receipts, drop the
   * oldest and record the cumulative count in the file's marker. Runs after an
   * append (the parsed file is already cached, so a steady session costs no
   * re-read); returns whether it trimmed.
   */
  private trimReceipts(sidecarPath: string): boolean {
    const load = this.receiptsFor(sidecarPath)
    const cap = this.receiptLimit
    if (load.receipts.length <= cap) return false
    const drop = load.receipts.length - cap
    this.writeReceipts(sidecarPath, load.receipts.slice(drop), load.dropped + drop)
    return true
  }
  /**
   * Fold one append into the parsed cache, but only when that cache was current
   * right before the write (same identity): otherwise a foreign append would be
   * hidden. A metadata rewrite alone no longer drops this cache.
   */
  private noteReceiptAppend(sidecarPath: string, receipt: any, previousKey: string | undefined): void {
    const path = receiptsPathOf(sidecarPath)
    const kept = this.receiptsCache.entries.get(path)
    if (!kept) return
    if (previousKey === undefined || kept.key !== previousKey) { this.forgetReceipts(path); return }
    const rows = kept.load.receipts
    if (receipt && typeof receipt === 'object' && typeof receipt.id === 'string') {
      const at = rows.findIndex((row: any) => row?.id === receipt.id)
      if (at >= 0) rows[at] = receipt
      else rows.push(receipt)
    } else rows.push(receipt)
    const identity = fileIdentity(path)
    if (identity === undefined) { this.forgetReceipts(path); return }
    this.receiptsCache.bytes += identity.bytes - kept.load.bytes
    kept.load.bytes = identity.bytes
    kept.key = identity.key
  }
  /**
   * Append one receipt with a single `O_APPEND` write and no fsync: the call
   * already happened and its tagged call-log line can rebuild the receipt, so
   * paying a disk flush per tool call would slow every turn for no recoverable
   * data. A tail left without a newline by a crash gets one first.
   */
  private appendReceipt(sidecarPath: string, receipt: any): boolean {
    const path = receiptsPathOf(sidecarPath)
    let compacted = false
    try {
      if (statSync(path).size > this.receiptBudgetBytes) { this.compactReceipts(path); compacted = true }
    } catch { /* no receipts file yet */ }
    const fd = openSync(path, 'a+', 0o600)
    try {
      const size = Number(fstatSync(fd).size)
      if (size > 0) {
        const last = Buffer.alloc(1)
        readSync(fd, last, 0, 1, size - 1)
        if (last[0] !== 10) writeSync(fd, '\n')
      }
      writeSync(fd, `${JSON.stringify(receipt)}\n`)
    } finally { closeSync(fd) }
    return compacted
  }
  /**
   * Bound one outlier session: keep the newest complete lines up to the byte
   * budget and prepend a marker with the cumulative dropped count. The rewrite
   * is atomic (tmp, fsync, rename), so a crash keeps the old file intact.
   */
  private compactReceipts(path: string): void {
    const buffer = readFileSync(path)
    if (!buffer.byteLength) return
    let dropped = 0
    let bodyStart = 0
    const firstNewline = buffer.indexOf(10)
    if (buffer[0] === 0x7b && firstNewline > 0) {
      try {
        const first = JSON.parse(buffer.subarray(0, firstNewline).toString('utf8'))
        if (first?.[RECEIPTS_MARKER]) {
          dropped = Math.max(0, Number(first[RECEIPTS_MARKER].dropped) || 0)
          bodyStart = firstNewline + 1
        }
      } catch { /* a corrupt first line is just dropped below */ }
    }
    const keepFrom = Math.max(bodyStart, buffer.byteLength - this.receiptBudgetBytes)
    let cut = keepFrom
    if (cut > bodyStart) {
      const newline = buffer.indexOf(10, cut)
      cut = newline < 0 ? buffer.byteLength : newline + 1
    } else cut = bodyStart
    let lines = 0
    for (let at = bodyStart; at < cut; at++) if (buffer[at] === 10) lines++
    const marker = { [RECEIPTS_MARKER]: { version: 1, truncated: true, dropped: dropped + lines, at: Date.now() } }
    atomicBytes(path, Buffer.concat([Buffer.from(`${JSON.stringify(marker)}\n`), buffer.subarray(cut)]))
    this.forgetReceipts(path)
  }
  async updateSidecar(id: string, fn: (sidecar: SessionSidecar) => void): Promise<void> {
    const path = await this.sidecarPath(id)
    const owner = this.index.sessions[id]
    if (!owner?.project) return
    const project = owner.project
    // Synchronous under the lock every writer of this sidecar takes: concurrent
    // appenders cannot migrate or rewrite on top of a stale read.
    withFileLock(`${path}.lock`, () => {
      const text = existsSync(path) ? readFileSync(path, 'utf8') : undefined
      const value: any = text === undefined ? { version: 1, sessionId: id, project } : JSON.parse(text)
      if (!value.version) value.version = 1
      if (!value.sessionId) value.sessionId = id
      if (!value.project) value.project = project
      let assigned: any[] | undefined
      let assignedFlag = false
      Object.defineProperty(value, 'invocations', {
        enumerable: true, configurable: true,
        get: () => assigned !== undefined ? assigned : this.receiptsFor(path).receipts,
        set: (next: any) => { assignedFlag = true; assigned = Array.isArray(next) ? next : [] },
      })
      fn(value)
      // A callback that replaces the property (Object.assign) still goes through
      // the setter; one that deletes it leaves the stored receipts alone.
      const descriptor = Object.getOwnPropertyDescriptor(value, 'invocations')
      if (!assignedFlag && descriptor && descriptor.get === undefined && Array.isArray(descriptor.value)) { assignedFlag = true; assigned = descriptor.value }
      if (assignedFlag) {
        this.writeReceipts(path, assigned!)
        this.trimReceipts(path)
      }
      delete value.invocations
      // Imported sidecars cannot override the verified destination identity.
      value.projectId = this.projectIdOf(id)
      value.projectIdentity = owner.identity
      atomicJson(path, value)
      // A cached read sees the value just written; the new file identity also
      // makes every other entry stale on its own.
      const identity = this.sidecarIdentity(path)
      if (identity) this.rememberSidecar(path, id, identity.key, identity.bytes, value)
      else this.forgetSidecar(path)
    })
  }
  /**
   * Fold one read-only host call into the session's receipt counter instead of
   * writing a receipt: called by `traceInvocation` through the process-wide
   * sink. The metadata counter is bumped under the sidecar lock and the cached
   * read sees it immediately (no TTL). A refusal is
   * recorded separately as a receipt but still moves the counter's last
   * outcome, so the aggregate line stays truthful.
   */
  async aggregateInvocation(invocation: Invocation): Promise<void> {
    const id = String(invocation?.sessionId ?? '')
    const operation = typeof invocation?.operation === 'string' ? invocation.operation : ''
    if (!id || !operation) return
    const path = await this.sidecarPath(id)
    const owner = this.index.sessions[id]
    if (!owner?.project) return
    const at = Number.isFinite(invocation.at) ? invocation.at! : Date.now()
    const outcome = invocation.outcome === 'refusal' || invocation.outcome === 'unknown' ? invocation.outcome : 'success'
    withFileLock(`${path}.lock`, () => {
      const text = existsSync(path) ? readFileSync(path, 'utf8') : undefined
      const meta: any = text === undefined ? { version: 1, sessionId: id, project: owner.project } : JSON.parse(text)
      if (!meta.version) meta.version = 1
      if (!meta.project) meta.project = owner.project
      meta[RECEIPT_META] = foldRead(meta[RECEIPT_META], { operation, at, outcome }, { count: outcome === 'success', cap: this.receiptLimit })
      meta.projectId = this.projectIdOf(id)
      meta.projectIdentity = owner.identity
      atomicJson(path, meta)
      // A cached read sees the bumped counter at once: the file identity moved,
      // and this entry matches it; no TTL, no receipts re-read.
      const identity = this.sidecarIdentity(path)
      if (identity) this.rememberSidecar(path, id, identity.key, identity.bytes, meta)
      else this.forgetSidecar(path)
    })
  }
  // ------------------------------------------------------------ binding events

  /** Parsed `bindings.jsonl` files by path, while the file's identity holds (lazy: tests build the object without field initializers). */
  private bindingsCacheMap?: Map<string, { key: string, events: BindingEvent[], dropped: number }>
  private get bindingsCache(): Map<string, { key: string, events: BindingEvent[], dropped: number }> { return (this.bindingsCacheMap ??= new Map()) }
  /** Event lines kept per session; overridable so a test can use a small cap. */
  private bindingCap?: number
  /** One events file, parsed once per identity (an append moves size/mtime). */
  private bindingsAt(sidecarPath: string): { events: BindingEvent[], dropped: number } {
    const path = bindingsPathOf(sidecarPath)
    const identity = fileIdentity(path)
    if (!identity) { this.bindingsCache.delete(path); return { events: [], dropped: 0 } }
    const kept = this.bindingsCache.get(path)
    if (kept?.key === identity.key) return kept
    let text = ''
    try { text = readFileSync(path, 'utf8') } catch (error: any) { if (error?.code !== 'ENOENT') throw error }
    const parsed = parseBindings(text)
    const entry = { key: identity.key, events: parsed.events, dropped: parsed.dropped }
    this.bindingsCache.set(path, entry)
    while (this.bindingsCache.size > 256) this.bindingsCache.delete(this.bindingsCache.keys().next().value!)
    return entry
  }
  /**
   * Append events to one session's `bindings.jsonl` (the caller holds the
   * sidecar lock): an id already in the file is skipped, so an event made from
   * a receipt (`r:<receiptId>`) is written once however often the log is
   * rebuilt. Past the cap the oldest lines are dropped behind a marker.
   */
  private appendBindings(sidecarPath: string, rows: readonly BindingEvent[]): number {
    const known = new Set(this.bindingsAt(sidecarPath).events.map((e) => e.id))
    const fresh = rows.filter((row) => isBindingEvent(row) && !known.has(row.id) && (known.add(row.id), true))
    if (!fresh.length) return 0
    const path = bindingsPathOf(sidecarPath)
    mkdirSync(dirname(path), { recursive: true })
    const fd = openSync(path, 'a+', 0o600)
    try {
      const size = Number(fstatSync(fd).size)
      if (size > 0) {
        const last = Buffer.alloc(1)
        readSync(fd, last, 0, 1, size - 1)
        if (last[0] !== 10) writeSync(fd, '\n')
      }
      for (const row of fresh) writeSync(fd, `${JSON.stringify(row)}\n`)
    } finally { closeSync(fd) }
    const after = this.bindingsAt(sidecarPath)
    const cap = this.bindingCap ?? BINDINGS_CAP
    if (after.events.length > cap) {
      const drop = after.events.length - cap
      const marker = { [BINDINGS_MARKER]: { version: 1, truncated: true, dropped: after.dropped + drop, at: Date.now() } }
      atomicBytes(path, [JSON.stringify(marker), ...after.events.slice(drop).map((e) => JSON.stringify(e))].join('\n') + '\n')
      this.bindingsCache.delete(path)
    }
    return fresh.length
  }
  /**
   * Record one binding event in its session's `layerfs/bindings.jsonl`
   * (docs/specs/workspace-bindings.md §4). Only project sessions keep them;
   * an event whose id is already recorded is a no-op. Answers whether it was written.
   */
  async recordBindingEvent(event: BindingEvent): Promise<boolean> {
    if (!isBindingEvent(event)) return false
    const id = event.sessionId
    if (!this.index.sessions[id]?.project) return false
    const path = await this.sidecarPath(id)
    return withFileLock(`${path}.lock`, () => this.appendBindings(path, [event]) > 0)
  }
  /** A session's binding events, oldest first (empty for a session without any, or without a log). */
  async readBindingEvents(id: string): Promise<BindingEvent[]> {
    if (!this.index.sessions[id]?.project) return []
    const path = await this.sidecarPath(id).catch(() => undefined)
    return path ? this.bindingsAt(path).events : []
  }
  /** A store import's events, merged by id: local events stay, unknown ones are appended in their stored order. */
  async mergeBindingEvents(id: string, events: readonly unknown[]): Promise<number> {
    if (!this.index.sessions[id]?.project) return 0
    const rows = (Array.isArray(events) ? events : []).filter(isBindingEvent)
    if (!rows.length) return 0
    const path = await this.sidecarPath(id)
    return withFileLock(`${path}.lock`, () => this.appendBindings(path, rows))
  }
  /**
   * The events a receipt's target is completed from: the session's own and, for
   * a subagent's shared binding, its parent's (whose Workspace it works in).
   */
  private async targetEvents(id: string): Promise<BindingEvent[]> {
    const own = await this.readBindingEvents(id).catch(() => [] as BindingEvent[])
    const meta: any = await this.readSidecar(id, { cached: true }).catch(() => undefined)
    const parent = meta?.bindingKind === 'shared' && typeof meta.sharedParent === 'string' ? meta.sharedParent : undefined
    if (!parent || parent === id) return own
    const theirs = await this.readBindingEvents(parent).catch(() => [] as BindingEvent[])
    return theirs.length ? [...theirs, ...own] : own
  }

  async recordInvocation(invocation: any): Promise<void> {
    const id = String(invocation.sessionId)
    const path = await this.sidecarPath(id)
    const owner = this.index.sessions[id]
    if (!owner?.project) return
    // The receipt target (spec §5) is filled once, here: what the call's words
    // named, completed from the session's latest mount of that Workspace.
    if (invocation && typeof invocation === 'object' && invocation.target && typeof invocation.target === 'object') {
      const events = await this.targetEvents(id)
      // A call log line is dated to the second: a call made in the second its mount ended is after it.
      const at = Number.isFinite(invocation.at) ? invocation.at + (invocation.at % 1000 === 0 ? 999 : 0) : Date.now()
      const target = completeTarget(invocation.target, events, at, typeof invocation.operation === 'string' ? invocation.operation : undefined)
      if (target) invocation = { ...invocation, target }
    }
    const operation = typeof invocation.operation === 'string' ? invocation.operation : ''
    const readOnly = !!operation && readOnlyOperation(operation, Array.isArray(invocation.argv) ? invocation.argv : undefined)
    // A host read that bypassed traceInvocation is still a counter, not a row;
    // a tool's tagged line is the agent's command and always keeps its receipt.
    const observe = readOnly && receiptDisposition(invocation, invocation.origin === 'tool' ? 'tool' : 'host') === 'aggregate'
    withFileLock(`${path}.lock`, () => {
      const text = existsSync(path) ? readFileSync(path, 'utf8') : undefined
      const meta: any = text === undefined ? { version: 1, sessionId: id, project: owner.project } : JSON.parse(text)
      if (!meta.version) meta.version = 1
      if (!meta.project) meta.project = owner.project
      // Metadata lands before the append; a retry can only add receipts.
      meta.projectId = this.projectIdOf(id)
      meta.projectIdentity = owner.identity
      if (observe) {
        meta[RECEIPT_META] = foldRead(meta[RECEIPT_META], { operation, at: Number.isFinite(invocation.at) ? invocation.at : Date.now(), outcome: 'success' }, { cap: this.receiptLimit })
        atomicJson(path, meta)
        const foldedIdentity = this.sidecarIdentity(path)
        if (foldedIdentity) this.rememberSidecar(path, id, foldedIdentity.key, foldedIdentity.bytes, meta)
        else this.forgetSidecar(path)
        return
      }
      atomicJson(path, meta)
      const receiptKey = fileIdentity(receiptsPathOf(path))?.key
      const compacted = this.appendReceipt(path, invocation)
      const identity = this.sidecarIdentity(path)
      if (identity) this.rememberSidecar(path, id, identity.key, identity.bytes, meta)
      else this.forgetSidecar(path)
      if (compacted) this.forgetReceipts(receiptsPathOf(path))
      else this.noteReceiptAppend(path, invocation, receiptKey)
      // The cap is a count bound beside the byte bound: the newest receipts
      // survive, the oldest are dropped and the file marker says how many.
      this.trimReceipts(path)
    })
  }
}
