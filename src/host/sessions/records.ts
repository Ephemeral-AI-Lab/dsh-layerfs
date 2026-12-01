/**
 * A project session's LayerFS records, keyed by session id
 * (docs/specs/stock-session-logs.md §5): the project that owns it, its binding
 * sidecar, call receipts, binding events, deletion record and the project
 * identity check. The plugin reaches these only through here, never through
 * DSH's `sessionPersistence` registry; DSH's log itself stays with
 * `localPersistence` (store.ts).
 *
 * Backed for now by the `layerfs-session-persistence` row, which keeps these
 * files beside the log. A later step keeps them in the plugin's own
 * `sessions/<id>/` and drops the row; callers do not change then.
 *
 * Without the row (a stock profile, a unit fake) each method answers as the old
 * guarded call did: undefined, empty or false, and a refusal only where one is
 * meaningful (`readReceipts`); `supports` says which records are kept.
 */
import type { Context } from '@deepseek-ai/cordis'
import type { BindingEvent } from '../../shared/bindings.ts'
import { CliError } from '../layerfs/cli.ts'
import type { Invocation } from '../layerfs/tracing.ts'
import type { ReceiptPage, SessionSidecar } from '../session-persistence.ts'
import type { CatalogProject, ProjectCatalog } from './catalog.ts'

export class SessionRecords {
  constructor(private readonly ctx: Context) {}

  /** The backing row, resolved per call: a profile reload replaces it. */
  private get row(): any { return (this.ctx as any).get?.('sessionPersistence') }

  /**
   * Whether the backing store keeps this kind of record. Callers that must
   * refuse, or skip work, when it does not ask before calling.
   */
  supports(op: 'recordInvocation' | 'recordBindingEvent' | 'readBindingEvents' | 'ownedSessionIds' | 'assertSessionIdentity'): boolean {
    return typeof this.row?.[op] === 'function'
  }

  // ---------------------------------------------------------------- ownership

  /** The project that owns `id` on this DSH (local metadata, no LayerFS call). */
  ownerOf(id: string): { project: string } | undefined { return this.row?.ownerOf?.(id) }
  /** The owning project's UUID. */
  projectIdOf(id: string): string | undefined { return this.row?.projectIdOf?.(id) }
  /** Owned session ids, optionally of one project address or UUID. */
  ownedSessionIds(project?: string, projectId?: string): string[] { return this.row?.ownedSessionIds?.(project, projectId) ?? [] }
  /**
   * Record that `session` (a live session or its id) belongs to `project`, or
   * with `null` to none. Today this also moves the log to the owner's store.
   */
  async migrateProject(session: unknown, project: string | null): Promise<void> { await this.row?.migrateProject?.(session, project) }
  /** Whether this conversation was deleted here (only an explicit import brings it back). */
  isDeleted(id: string): boolean { return !!this.row?.isDeleted?.(id) }
  /** Lift a deletion record (an explicit open or import). */
  undelete(id: string): void { this.row?.undelete?.(id) }
  /** Delete owned conversations and their records, leaving a deletion record. @returns the ids removed. */
  async deleteSessions(ids: readonly string[]): Promise<string[]> { return (await this.row?.deleteSessions?.(ids)) ?? [] }

  // ----------------------------------------------------------------- identity

  /** The project catalog (identity claims and checks), when records are kept. */
  get catalog(): ProjectCatalog | undefined { return this.row?.catalog }
  /** Known projects, with a row for every owner whose project is not listed live. */
  async catalogProjects(): Promise<CatalogProject[]> { return (await this.row?.catalogProjects?.()) ?? [] }
  /**
   * The owning project's row, checked live: throws `ProjectIdentityChanged` when
   * its UUID no longer matches. Undefined for a session no project owns.
   */
  async assertSessionIdentity(id: string): Promise<CatalogProject | undefined> { return await this.row?.assertSessionIdentity?.(id) }

  // ------------------------------------------------------- sidecar and receipts

  /**
   * The session's binding sidecar (`binding.json`). `cached` shares the kept
   * value (read only); otherwise a copy. `invocations` is lazy. `snapshot` is a
   * log stat the caller already holds (saves a stat while the sidecar sits beside the log).
   */
  async readSidecar(id: string, options?: { cached?: boolean, snapshot?: unknown }): Promise<SessionSidecar | undefined> {
    return await this.row?.readSidecar?.(id, options)
  }
  /** Change the sidecar under its lock. */
  async updateSidecar(id: string, fn: (sidecar: SessionSidecar) => void): Promise<void> { await this.row?.updateSidecar?.(id, fn) }
  /** The receipts file (`calls.jsonl`), for a tail read; undefined when it cannot be located. */
  async receiptsPath(id: string): Promise<string | undefined> {
    return await Promise.resolve(this.row?.receiptsPath?.(id)).catch(() => undefined)
  }
  /** A page of retained receipts (see `ReceiptPage`). */
  async readReceipts(id: string, options: { from?: number, limit?: number } = {}): Promise<ReceiptPage> {
    const row = this.row
    if (typeof row?.readReceipts !== 'function') throw new CliError('Unavailable', 'Project session receipts are not available')
    return await row.readReceipts(id, options)
  }
  /** Append one call's receipt (no-op for a session no project owns). */
  async recordInvocation(invocation: Invocation): Promise<void> { await this.row?.recordInvocation?.(invocation) }
  /** Fold a successful read into the session's read counter. */
  async aggregateInvocation(invocation: Invocation): Promise<void> { await this.row?.aggregateInvocation?.(invocation) }

  // ----------------------------------------------------------- binding events

  /** Append a binding event; answers whether it was written (false for a repeat id). */
  async recordBindingEvent(event: BindingEvent): Promise<boolean> { return !!(await this.row?.recordBindingEvent?.(event)) }
  /** A session's binding events, oldest first. */
  async readBindingEvents(id: string): Promise<BindingEvent[]> { return (await this.row?.readBindingEvents?.(id)) ?? [] }
  /** Merge imported events by id. @returns how many were added. */
  async mergeBindingEvents(id: string, events: readonly unknown[]): Promise<number> { return (await this.row?.mergeBindingEvents?.(id, events)) ?? 0 }
}

/**
 * DSH's own session log, through the public persistence API only (`create`,
 * `open`, `stat`, `list`, `flush`): the LayerFS row's non-importing local
 * backend while that row is loaded, else DSH's persistence service itself.
 * Never imports a missing session; callers that want one import it first.
 */
export function localPersistence(ctx: Context): any {
  const persistence = (ctx as any).get?.('sessionPersistence')
  return persistence?.local ?? persistence
}
