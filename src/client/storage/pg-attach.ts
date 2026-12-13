/**
 * Attaching machines to a PostgreSQL Store (`store attach`), as Store ›
 * Machines' picker (PgDialogs.tsx AttachPicker) and Mount a Workspace's
 * per-machine Attach (machines/MountForProject.tsx) both run it: a reach test
 * from the machine (`POST /api/stores/:store/attach-test`, LayerFS's
 * `store attach --dry-run`), then the attach, checked from the machine again
 * (`POST /api/stores/:store/attach`). A refusal comes back as a test result,
 * the step it stopped at in `error.step`.
 */
import { enc, type LayerfsApi } from '../api.ts'
import type { PgAttachResult, PgReachTest } from './types.ts'

/** A refused call as a failed reach (no step: it never dialled). */
export const refusedReach = (e: unknown): PgReachTest => {
  const err = e as { code?: unknown, message?: unknown } | null
  return { ok: false, latencyMs: null, version: null, error: { code: String(err?.code ?? 'Failed'), message: String(err?.message ?? e), step: null } }
}

/** Store `store`'s reach from `machine`, recording nothing; a refusal is a failed reach. */
export function testAttach(api: LayerfsApi, store: string, machine: string): Promise<PgReachTest> {
  return api.call<PgReachTest>('POST', `/api/stores/${enc(store)}/attach-test`, { machine }).then((r) => r, refusedReach)
}

/**
 * Attaches `machines` to Store `store`, each checked from its machine; one result per machine.
 * `call`: a host call id (ui/host-call.ts), so a Stop can drop it while it waits its turn or between machines.
 */
export function attachStore(api: LayerfsApi, store: string, machines: readonly string[], call?: string): Promise<PgAttachResult> {
  return api.call<PgAttachResult>('POST', `/api/stores/${enc(store)}/attach`, { machines, ...(call ? { call } : {}) })
}

/**
 * One machine's Attach: its reach test first, then the attach. Resolves to
 * the failed reach (the test's or the attach's own), or null once attached.
 */
export async function attachOne(api: LayerfsApi, store: string, machine: string): Promise<PgReachTest | null> {
  const test = await testAttach(api, store, machine)
  if (!test.ok) return test
  try {
    const answer = await attachStore(api, store, [machine])
    const row = answer.results.find((r) => r.machine === machine)
    return !row || row.ok ? null : { ok: false, latencyMs: null, version: null, error: row.error }
  } catch (e) {
    return refusedReach(e)
  }
}
