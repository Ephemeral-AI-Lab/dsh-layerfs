/**
 * What a records-layout-4 Sandbox's rows leave out, read from LayerFS's own
 * answers: whether a row is an earlier build's Sandbox (layout 3), and the
 * project of each Workspace (`workspace list --detail`; `sandbox list` and
 * `sandbox get` name only the Stores its daemons serve).
 */
import { pages } from './cli.ts'

/**
 * A Sandbox an earlier LayerFS build recorded (records layout 3: one project,
 * one daemon). This build never runs or migrates it: every call that would run
 * it is refused `Unsupported` ("created by an earlier build", fix `layerfs
 * sandbox remove <name>`), and `sandbox remove` forgets its records. `sandbox
 * list` and `sandbox get` still answer it, as `ready`, with no `stores` and no
 * `daemons`, while its Workspace records remain: a layout-4 Sandbox with a
 * Workspace always has the Store daemon that serves it. So a row is an
 * earlier build's when it lists Workspaces (`workspaces`, or `records`, the
 * count of its `workspace list` rows) and serves no Store, or when a refusal
 * says so. Never read from its name.
 */
/**
 * The built-in host environment (LayerFS b09f95fb51, host mode): Workspaces
 * mounted on this host with no Sandbox (`workspace mount <project> <branch>
 * --host [--path P]`, handles `host:<name>`). `sandbox list` names it once it
 * holds a Workspace; it runs on the host machine and is never removed.
 */
export const HOST_ENVIRONMENT = 'host'

export function legacySandbox(s: any, records = 0): boolean {
  if (!s || typeof s !== 'object') return false
  if (s.layout === 3 || s.legacy === true) return true
  const words = `${s.message ?? ''} ${s.reason ?? ''}`
  if ((s.reason === 'unsupported' || s.code === 'Unsupported') && /earlier build/i.test(words)) return true
  const listed = Array.isArray(s.workspaces) ? s.workspaces.length : 0
  return Array.isArray(s.stores) && s.stores.length === 0 && (!Array.isArray(s.daemons) || s.daemons.length === 0) && (listed > 0 || records > 0)
}

/**
 * The project of each Workspace (`<sandbox>:<name>` -> `<store>/<project>`):
 * `workspace list --detail` rows name it (records layout 4; `sandbox get` and
 * `sandbox list` do not). Best effort: a CLI without the call, a read that
 * fails, or a row without a project leaves those Workspaces unnamed.
 */
export async function workspaceProjects(lfs: any, sandbox?: string): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  for (const [ws, project] of await workspaceRecords(lfs, sandbox)) if (project) out.set(ws, project)
  return out
}

/**
 * Every Workspace record `workspace list --detail` answers, with its project (null: an earlier build's, or none named); empty when it cannot be read.
 * `callers`, when given, gets each mount's caller (`sandbox get` names none; the Workspaces lists choose the person's own by it).
 */
export async function workspaceRecords(lfs: any, sandbox?: string, callers?: Map<string, string>, records?: Map<string, WorkspaceRecord>): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>()
  try {
    const rows = await pages((p) => lfs.workspace.list({ ...p, detail: true, ...(sandbox ? { sandbox } : {}) }))
    for (const r of rows) {
      if (typeof r?.workspace !== 'string') continue
      out.set(r.workspace, typeof r?.project === 'string' && r.project ? r.project : null)
      if (callers && typeof r?.caller === 'string' && r.caller) callers.set(r.workspace, r.caller)
      if (records) records.set(r.workspace, recordOf(r))
    }
  } catch { /* none read */ }
  return out
}

/** A Workspace as `workspace list --detail` records it (the Sandbox's own read may not hold it). */
export interface WorkspaceRecord { ws: string, name: string, branch: string | null, project: string | null, mountedAt: number | null, caller: string | null }

function recordOf(r: any): WorkspaceRecord {
  const ws = String(r.workspace)
  const at = typeof r?.mounted_at === 'string' ? Date.parse(r.mounted_at) : NaN
  return {
    ws, name: ws.slice(ws.indexOf(':') + 1),
    branch: typeof r?.branch === 'string' && r.branch ? r.branch : null,
    project: typeof r?.project === 'string' && r.project ? r.project : null,
    mountedAt: Number.isFinite(at) ? at : null,
    caller: typeof r?.caller === 'string' && r.caller ? r.caller : null,
  }
}

/**
 * The Workspaces LayerFS's records list in Sandbox `sandbox` that its read (`held`, `sandbox get`) does not hold:
 * the process serving their Store there has ended (a daemon stopped or killed). They are still mounted as far as
 * LayerFS's records go, so a page lists them (the machine page dropped them: "it lost its Workspaces", 2026-12-11).
 */
export function unheldWorkspaces(records: ReadonlyMap<string, WorkspaceRecord>, sandbox: string, held: Iterable<string>, now = Date.now(), graceMs = UNHELD_GRACE_MS): WorkspaceRecord[] {
  const have = new Set(held)
  // a mount newer than the Sandbox read's kept answer may simply not be in it yet
  return [...records.values()].filter((r) => r.ws.startsWith(`${sandbox}:`) && !have.has(r.ws) && (r.mountedAt == null || now - r.mountedAt > graceMs))
}
/** How long a new mount may be missing from a Sandbox read (its kept answer lives 10 s, routes/util.ts SANDBOX_KEEP_MS). */
export const UNHELD_GRACE_MS = 30_000

/** One mounted Workspace of a machine, as the Mount card's Recent offers it again. */
export interface MountedOnMachine { workspace: string, sandbox: string, project: string, branch: string, mountedAt: number | null }

/**
 * The Workspaces mounted in `machine`'s Sandboxes (the host environment
 * included), newest first by `mounted_at`, from `sandbox list --machine` and
 * `workspace list --detail`; only rows naming a project and a Branch (an
 * earlier build's name none). At most `limit`; empty when either read fails.
 */
export async function machineWorkspaces(lfs: any, machine: string, limit = 20): Promise<MountedOnMachine[]> {
  try {
    const [boxes, rows] = await Promise.all([
      pages((p) => lfs.sandbox.list({ ...p, machine })),
      pages((p) => lfs.workspace.list({ ...p, detail: true })),
    ])
    const names = new Set(boxes.map((b: any) => String(b?.sandbox ?? b?.name ?? '')).filter(Boolean))
    const out: MountedOnMachine[] = []
    for (const r of rows) {
      const ws = typeof r?.workspace === 'string' ? r.workspace : null
      const sandbox = typeof r?.sandbox === 'string' && r.sandbox ? r.sandbox : ws?.slice(0, ws.indexOf(':')) ?? ''
      if (!ws || !names.has(sandbox) || typeof r?.project !== 'string' || !r.project || typeof r?.branch !== 'string' || !r.branch) continue
      const at = typeof r.mounted_at === 'string' ? Date.parse(r.mounted_at) : NaN
      out.push({ workspace: ws, sandbox, project: r.project, branch: r.branch, mountedAt: Number.isFinite(at) ? at : null })
    }
    return out.sort((a, b) => (b.mountedAt ?? 0) - (a.mountedAt ?? 0)).slice(0, limit)
  } catch { return [] }
}
