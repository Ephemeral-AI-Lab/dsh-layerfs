/**
 * Where a Sandbox create and a Sandbox remove can still stop
 * (docs/specs/progress-and-stop.md §3A), shared by the host's job tables
 * (routes/sandbox-creates.ts) and the pages' Stop buttons. LayerFS stops
 * `sandbox.create` before `start` and `sandbox.remove` in `cancel` (with
 * `--force`), before `stop`; change these lists, and only these, after the live
 * checks of §5 settle the windows. Pure: no I/O.
 */

/**
 * A create stops while it waits its turn (`queued`), while the host starts its
 * machine (`machine`: the create then never runs) and in the image copy's phases.
 * Not in `start` (LayerFS starts the Sandbox) nor `mount` (the Branch mounts).
 */
export const CREATE_STOP_WINDOWS: readonly string[] = ['queued', 'machine', 'inspect', 'lock', 'export', 'send', 'unpack']

/** A remove stops while it waits its turn and while a forced one cancels commands; `stop` and `delete` are past the point. */
export const REMOVE_STOP_WINDOWS: readonly string[] = ['queued', 'cancel']

/** Whether a create's Stop is refused in `phase`, and why (a key the page words and the host's message). */
export function createStopBlocked(phase: string): 'start' | 'mount' | 'past' | null {
  if (CREATE_STOP_WINDOWS.includes(phase)) return null
  return phase === 'start' ? 'start' : phase === 'mount' ? 'mount' : 'past'
}

/** Whether a remove's Stop is refused in `step` (past the point), else null. */
export const removeStopBlocked = (step: string): 'past' | null => (REMOVE_STOP_WINDOWS.includes(step) ? null : 'past')
