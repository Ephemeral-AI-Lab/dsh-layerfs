/**
 * The plugin's own background reads that run as a `workspace exec` (the
 * Changes panel reads a changed file's current side that way,
 * workspace-changes.ts). While one runs, LayerFS lists it among the
 * Workspace's running commands like any other client's, and the pages said
 * "Another client · if" / "Also running: if · this app" for a moment after
 * every Changes view (2026-12-11). Each such exec is remembered by its exec id
 * from its start event until a while after it ends (a kept `sandbox get`
 * answer read while it ran still lists it: an exec clears no kept answer,
 * layerfs/changes.ts QUIET), and the Sandbox reads leave it out of `running`.
 */

/** How long an ended background read is still left out (longer than any kept Sandbox answer). */
export const BACKGROUND_KEEP_MS = 120_000

export class BackgroundExecs {
  /** `<ws>\u0000<exec>` -> null while it runs, else when it ended. */
  private readonly known = new Map<string, number | null>()

  constructor(private readonly now: () => number = Date.now) {}

  /** Whether `execId` in Workspace `ws` is one of the plugin's background reads (running, or ended a moment ago). */
  has(ws: string, execId: string): boolean {
    const at = this.known.get(`${ws}\u0000${execId}`)
    return at === null || (at !== undefined && this.now() - at < BACKGROUND_KEEP_MS)
  }

  /**
   * Runs `exec` (an SDK `workspace.exec` with `options`) as a background read: its exec id, named by
   * the start event (`on_progress` `{ exec }`), is remembered until the call ends either way.
   */
  async run<T>(ws: string, options: Record<string, unknown>, exec: (options: Record<string, unknown>) => Promise<T>): Promise<T> {
    let key: string | null = null
    const given = options.on_progress as ((p: unknown) => void) | undefined
    const on_progress = (p: any) => {
      if (!key && typeof p?.exec === 'string' && p.exec) { key = `${ws}\u0000${p.exec}`; this.known.set(key, null) }
      given?.(p)
    }
    try { return await exec({ ...options, on_progress }) } finally {
      this.sweep()
      if (key) this.known.set(key, this.now())
    }
  }

  /** Forgets the ended reads past {@link BACKGROUND_KEEP_MS}. */
  private sweep(): void {
    const now = this.now()
    for (const [key, at] of this.known) if (at !== null && now - at >= BACKGROUND_KEEP_MS) this.known.delete(key)
  }

  /** `running` without the background reads (a Workspace row of a Sandbox read, in place). */
  strip<T extends { ws?: string, running?: { execId: string }[] | null }>(w: T): T {
    if (w.ws && Array.isArray(w.running) && w.running.some((r) => this.has(w.ws!, r.execId))) w.running = w.running.filter((r) => !this.has(w.ws!, r.execId))
    return w
  }
}
