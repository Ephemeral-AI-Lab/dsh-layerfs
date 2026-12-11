/**
 * DSH's sandbox policy with the LayerFS paths the CLI writes. Replaces the
 * `sandbox-policy` row (bundle patch). Every session resolves exactly as the
 * stock service does (its selected workspace folder is the write root), plus
 * the directories `$DSH_LAYERFS_CLI` and `$DSH_LAYERFS_SDK` write under
 * `workspace-write`: LayerFS's call log (`<home>/trace`) and the outputs the
 * managed CLI keeps (`<state>/trace`), the Store, Sandbox and machine records
 * folders of the LayerFS home. A session is bound to whatever projects it uses
 * (docs/specs/sessions-bind-by-use.md §8.2), so none of these is narrowed to
 * one project. The home lock `layerfs.lock` is a file and cannot be granted:
 * the calls that take it go through the host broker (layerfs/broker.ts).
 */
import SandboxPolicyService from '@deepseek-ai/dsh-sandbox-policy'
import { existsSync, mkdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

/** A writable root must exist before the policy names it (DSH refuses a missing one). */
const ensureDir = (dir: string): string | undefined => { try { mkdirSync(dir, { recursive: true }); return dir } catch { return undefined } }

export const name = 'dsh-layerfs-sandbox-policy'

const isDir = (path: string) => { try { return statSync(path).isDirectory() } catch { return false } }

/**
 * The LayerFS directories the CLI writes, for any session: the home's call log
 * (`trace/`), its Store, Sandbox and machine records (`store/`, `sandbox/`,
 * `machine/`) and this plugin's call outputs (`<state>/trace`). Directories
 * only: DSH refuses a policy whose extra writable roots are not existing
 * directories (every command then fails), so a missing one is not granted,
 * except `sandbox/` (made when missing: the first `sandbox create` of a home
 * makes `sandbox/<name>/`, which needs its parent) and `<state>/trace`.
 */
export function layerfsRoots(home: string | undefined, state?: string): string[] {
  const out: string[] = []
  const trace = state ? ensureDir(join(state, 'trace')) : undefined
  if (trace) out.push(trace)
  if (!home || !existsSync(home)) return out
  for (const dir of ['trace', 'store', 'sandbox', 'machine']) {
    const path = join(home, dir)
    if (dir === 'sandbox' ? ensureDir(path) && isDir(path) : isDir(path)) out.push(path)
  }
  return out
}

export default class LayerfsSandboxPolicy extends (SandboxPolicyService as any) {
  resolve(request: any = {}): any {
    const base = super.resolve(request)
    if (!request?.session?.id) return base
    const layerfs = (this as any).ctx.get?.('layerfs')
    const roots = layerfsRoots(layerfs?.home, layerfs?.state)
    if (!roots.length) return base
    const extra = [...(base.additionalWritableRoots ?? [])]
    for (const dir of roots) if (dir !== base.workspaceRoot && !extra.includes(dir)) extra.push(dir)
    return { ...base, additionalWritableRoots: extra }
  }
}
