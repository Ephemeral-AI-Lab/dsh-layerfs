/**
 * The caller LayerFS records for a call (`LAYERFS_CALLER`; LayerFS refuses a
 * call without one, `InvalidInput`, and records it on the Commits it makes).
 * An agent's call, and a host call made for an agent session (a trace context
 * names its caller), is `dsh_<root>` in the root session and
 * `dsh_<root>_agent_<sub>` in a subagent; every other call from dsh (UI,
 * setup, catalog, Storage and Projects routes, Doctor, cleanup) is
 * {@link ADMIN_CALLER}. The host spawn (cli.ts), the agents' `bin/layerfs`
 * wrapper (tracing.ts) and `sdk.mjs` (agent-sdk.ts) apply the same rule.
 */

/** The caller of every dsh call made for no agent session. */
export const ADMIN_CALLER = 'dsh-admin'

/** LayerFS's caller bound (bytes; the cleaned form is ASCII). */
export const CALLER_MAX = 255

/** One id as a caller part: `_` is reserved for dsh's own separators. */
export function callerPart(id: string): string {
  return Array.from(id, (c) => /^[A-Za-z0-9.-]$/.test(c) ? c : '-').join('')
}

/**
 * The caller for a call in `identity`'s trace context (none: an admin call).
 * `identity` may be a session id, or an object with `sessionId` and the root's
 * id in `rootId` for a subagent. Characters outside `[A-Za-z0-9.-]` become
 * `-`, never `_`, so `dsh_<root>_` is a prefix of that root and its subagents
 * only (LayerFS's `--by` prefix rule also matches the root without the `_`).
 * The result stays within LayerFS's 255 bytes (normal ids are about 91).
 */
export function callerFor(identity: string | { sessionId?: unknown, rootId?: unknown, caller?: unknown } | null | undefined, rootId?: unknown): string {
  if (identity && typeof identity === 'object' && typeof identity.caller === 'string' && identity.caller) return identity.caller
  const id = typeof identity === 'string' ? identity : identity && typeof identity.sessionId === 'string' ? identity.sessionId : ''
  if (!id) return ADMIN_CALLER
  const root = typeof rootId === 'string' && rootId ? rootId
    : identity && typeof identity === 'object' && typeof identity.rootId === 'string' && identity.rootId ? identity.rootId : id
  const session = callerPart(id), parent = callerPart(root)
  if (parent === session) return `dsh_${parent.slice(0, CALLER_MAX - 4)}`
  const marker = '_agent_'
  const tail = `${parent}${marker}${session}`
  if (tail.length <= CALLER_MAX - 4) return `dsh_${tail}`
  // Keep the subagent marker and a usable suffix of both parts when an abnormal
  // id is long. Ordinary DSH ids never take this path.
  const subKeep = Math.min(session.length, 120)
  const rootKeep = Math.max(1, CALLER_MAX - 4 - marker.length - subKeep)
  return `dsh_${parent.slice(0, rootKeep)}${marker}${session.slice(0, subKeep)}`
}

/** The `--by` value for a root session and every subagent below it. */
export function callerTreePrefix(rootId: string): string {
  return `${callerFor(rootId)}_`
}

/**
 * The session a dsh caller names: the root for `dsh_<root>`, the subagent for
 * `dsh_<root>_agent_<sub>`. Undefined for `dsh-admin` and other callers.
 */
export function sessionOfCaller(caller: string | null | undefined): { root: string, sessionId: string, subagent?: string } | undefined {
  if (!caller?.startsWith('dsh_')) return undefined
  const body = caller.slice(4)
  if (!body) return undefined
  const marker = '_agent_'
  const at = body.indexOf(marker)
  if (at < 0) return { root: body, sessionId: body }
  const root = body.slice(0, at), subagent = body.slice(at + marker.length)
  return root && subagent ? { root, sessionId: subagent, subagent } : undefined
}
