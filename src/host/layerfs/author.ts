/**
 * The author LayerFS records for a call (`LAYERFS_AUTHOR`; LayerFS refuses a
 * call without one, `InvalidInput`, and records it on the Commits it makes).
 * An agent's call, and a host call made for an agent session (a trace context
 * names its session), is `dsh_<sessionId>`; every other call from dsh (UI,
 * setup, catalog, Storage and Projects routes, Doctor, cleanup) is
 * {@link ADMIN_AUTHOR}. The host spawn (cli.ts), the agents' `bin/layerfs`
 * wrapper (tracing.ts) and `sdk.mjs` (agent-sdk.ts) apply the same rule.
 */

/** The author of every dsh call made for no agent session. */
export const ADMIN_AUTHOR = 'dsh-admin'

/**
 * The author for a call in `identity`'s trace context (none: an admin call).
 * A session id's characters outside `[A-Za-z0-9._-]` become `_` and it is cut
 * to 251, so the name stays within LayerFS's 1-255 bytes without control
 * characters (DSH session ids, `session-<uuid>`, pass unchanged). Self-contained, so
 * `sdk.mjs` can carry its text.
 */
export function authorFor(identity: { sessionId?: unknown } | null | undefined): string {
  const id = identity && typeof identity.sessionId === 'string' ? identity.sessionId : ''
  if (!id) return 'dsh-admin'
  return 'dsh_' + Array.from(id, (c) => /^[A-Za-z0-9._-]$/.test(c) ? c : '_').slice(0, 251).join('')
}
