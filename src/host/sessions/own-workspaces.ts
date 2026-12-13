/**
 * A conversation's own Workspaces, told to its agent (owner 2026-12-12).
 *
 * A Workspace mounted from a conversation's Workspaces tab runs as the
 * conversation (`dsh_<root>`, `forSession`), so LayerFS records it as the
 * conversation's: it is its agent's to work in. The agent did not make that
 * call, so a short system-prompt context names the Workspaces LayerFS records
 * with the conversation's caller, mounted now. A Workspace mounted from a
 * machine's or project's page is the app's (`dsh-admin`) and is named to no
 * agent.
 *
 * The prompt context's text is read synchronously, so the rows are kept here:
 * read again before a root agent's step when they are older than
 * {@link FRESH_MS} or a mount or unmount was logged since (waiting at most
 * {@link WARM_WAIT_MS}; a slow read leaves the earlier rows).
 */

/** One Workspace the conversation's caller mounted. */
export interface OwnWorkspace {
  ws: string
  project: string | null
  branch: string | null
}

/** Rows younger than this are used as they are. */
export const FRESH_MS = 60_000
/** A step waits at most this long for a fresh read. */
export const WARM_WAIT_MS = 1_500
/** The context names at most this many (newest first); more are counted. */
export const NOTE_MAX = 8

const text = (v: unknown): string | null => typeof v === 'string' && v ? v : null

/** The rows of a `workspace list --detail --by <caller>` read that are exactly the caller's (not a subagent's), newest first. */
export function ownRows(items: readonly any[], caller: string): OwnWorkspace[] {
  return items
    .filter((w) => w && typeof w.workspace === 'string' && w.caller === caller)
    .sort((a, b) => String(b.mounted_at ?? '').localeCompare(String(a.mounted_at ?? '')))
    .map((w) => ({ ws: w.workspace, project: text(w.project), branch: text(w.branch) }))
}

/** The context for a conversation's agent: '' when it has none. */
export function ownWorkspacesNote(rows: readonly OwnWorkspace[]): string {
  if (!rows.length) return ''
  const shown = rows.slice(0, NOTE_MAX)
  return [
    '## Your LayerFS Workspaces',
    'These Workspaces are mounted for this conversation (LayerFS records it as their caller), some by the person from its Workspaces tab. Work in them: run commands with `"$DSH_LAYERFS_CLI" workspace exec <workspace> \'<command>\'`, edit with `file` calls, and commit with `workspace commit` when the person asks.',
    ...shown.map((r) => `- \`${r.ws}\`${r.project ? `: project \`${r.project}\`` : ''}${r.branch ? `, Branch \`${r.branch}\`` : ''}`),
    ...(rows.length > shown.length ? [`- and ${rows.length - shown.length} more (\`"$DSH_LAYERFS_CLI" workspace list --by "$DSH_LAYERFS_CALLER"\`)`] : []),
  ].join('\n')
}

/** The kept rows per root conversation. */
export class OwnWorkspaces {
  private readonly kept = new Map<string, { at: number, rows: OwnWorkspace[] }>()
  private readonly reading = new Map<string, Promise<void>>()
  private changed = 0

  /** @param list - one `workspace list --detail --by <caller>` read, every page. */
  constructor(private readonly list: (caller: string) => Promise<readonly any[]>, private readonly now: () => number = Date.now) {}

  /** A mount or unmount was logged: every conversation's rows are read again before its next step. */
  stale(): void { this.changed = this.now() }

  /** The rows known now for `root` (none before the first read). */
  rows(root: string): OwnWorkspace[] { return this.kept.get(root)?.rows ?? [] }

  /** Read `root`'s rows again when old or stale, waiting at most `waitMs`. Never throws. */
  async warm(root: string, caller: string, waitMs = WARM_WAIT_MS): Promise<void> {
    const had = this.kept.get(root)
    if (had && this.now() - had.at < FRESH_MS && had.at > this.changed) return
    let read = this.reading.get(root)
    if (!read) {
      const started = this.now()
      read = this.list(caller)
        .then((items) => { this.kept.set(root, { at: started, rows: ownRows(items, caller) }) })
        .catch(() => { /* the earlier rows stay */ })
        .finally(() => this.reading.delete(root))
      this.reading.set(root, read)
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    await Promise.race([read, new Promise<void>((resolve) => { timer = setTimeout(resolve, waitMs) })])
    if (timer) clearTimeout(timer)
  }
}
