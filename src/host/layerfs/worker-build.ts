/**
 * A machine whose worker is of another LayerFS build (dsh-layerfs #92), as the
 * host answers it: a Sandbox create (a session's, the New Sandbox dialog's) or
 * a session's readiness check on such a machine is refused `Unavailable`
 * naming both builds and the person's fix, Machines › M › Start with this
 * build, with how many Sandboxes that closes. LayerFS's `detail` (`worker`,
 * `expected`) is kept; `machine` and `sandboxes` are added beside it, and the
 * error carries a `machine_other_build` failure for the session rows. Nothing
 * here starts or stops a machine (shared/worker-build.ts).
 */
import { CliError, type Lfs } from './cli.ts'
import { buildWord, otherBuildMessage, otherBuildSides, type OtherBuild, type WorkerSide } from '../../shared/worker-build.ts'
import type { SessionFailure } from '../../shared/pg-failure.ts'

/**
 * Whether a LayerFS refusal says the machine's worker is of another build:
 * `Unavailable` with the long form's `detail` naming both sides of the worker
 * hello, `worker` and `expected` (shared/worker-build.ts). The host worker's
 * hello mismatch (`expected` has `home_id` and `build`, no `bundle`) is not
 * this. Never keyed on words or `fix`.
 */
export function workerOfOtherBuild(error: any): boolean {
  return error?.code === 'Unavailable' && otherBuildSides(error?.detail) !== null
}

/** How many Sandboxes a machine record holds (`sandboxes_count` beside a cut list), or null when it cannot be read. */
export async function sandboxesOn(lfs: Lfs, machine: string): Promise<number | null> {
  try {
    const m: any = await lfs.machine.get(machine, { detail: true })
    if (typeof m?.sandboxes_count === 'number') return m.sandboxes_count
    return Array.isArray(m?.sandboxes) ? m.sandboxes.length : null
  } catch { return null }
}

/** The refusal dsh answers for a machine of another build, with LayerFS's `detail` (when it gave one) kept. */
export function otherBuildRefusal(b: OtherBuild, detail: Record<string, unknown> | null = null): CliError {
  const failure: SessionFailure = {
    code: 'machine_other_build', machine: b.machine,
    ...(b.worker ? { worker: b.worker } : {}), ...(b.expected ? { expected: b.expected } : {}), ...(b.sandboxes !== null ? { sandboxes: b.sandboxes } : {}),
  }
  const error = new CliError('Unavailable', otherBuildMessage(b), { ...(detail ?? {}), machine: b.machine, sandboxes: b.sandboxes }, 'refusal', null)
  return Object.assign(error, { failure })
}

/**
 * `error` as dsh answers it: LayerFS's other-build refusal of a call on
 * `machine` becomes {@link otherBuildRefusal} (both builds from its
 * `detail`, the Sandbox count from the machine's record); any other error is
 * returned as it is.
 */
export async function namedOtherBuild(error: any, lfs: Lfs, machine: string): Promise<any> {
  if (!workerOfOtherBuild(error)) return error
  const sides = otherBuildSides(error.detail)!
  const sandboxes = await sandboxesOn(lfs, machine)
  return otherBuildRefusal({ machine, worker: buildWord(sides.worker), expected: buildWord(sides.expected), sandboxes }, error.detail as Record<string, unknown>)
}

/**
 * Whether a machine record (`machine get --detail`) says its worker is of
 * another build: `broken` with reason `outdated`, which a live probe of this
 * build records, and no fix. An earlier build's record with no vm_name is
 * `outdated` too, but carries LayerFS's `machine remove` fix: not this.
 */
export const recordOfOtherBuild = (m: any): boolean =>
  m?.state === 'broken' && m?.reason === 'outdated' && !(typeof m?.fix === 'string' && m.fix)

/**
 * The refusal for a machine whose record says its worker is of another build
 * ({@link recordOfOtherBuild}): the worker's build from one live probe
 * (`machine get --with live`, its `live.worker`), dsh's from the bundle beside
 * its CLI (`expected`, bundle.json's hash), the Sandboxes from the record.
 */
export async function outdatedRefusal(lfs: Lfs, machine: string, record: any, expected: string | null): Promise<CliError> {
  let worker: WorkerSide | null = null
  try {
    const got: any = await lfs.machine.get(machine, { detail: true, with: ['live'] })
    const w = got?.live?.worker
    if (w && typeof w === 'object') worker = { protocol: w.protocol ?? null, bundle: typeof w.bundle === 'string' ? w.bundle : null }
  } catch { /* the worker's build stays unknown */ }
  const sandboxes = typeof record?.sandboxes_count === 'number' ? record.sandboxes_count : Array.isArray(record?.sandboxes) ? record.sandboxes.length : null
  return otherBuildRefusal({ machine, worker: buildWord(worker), expected: expected ? expected.slice(0, 12) : null, sandboxes },
    worker ? { worker, expected: { protocol: null, bundle: expected } } : null)
}
