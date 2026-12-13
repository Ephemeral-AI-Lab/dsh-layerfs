/**
 * A machine job in words (machine-jobs.ts): what it does or how it ended, its
 * step among the steps, and why it waits. Shared by the Add machine dialog,
 * the machine's row and page, the Images card and the nav chip.
 */
import type { MachinesKey } from './locale.ts'
import { machineJobSteps, type MachineJob, type MachineJobKind } from './machine-jobs.ts'
import { stageWords, type Words } from './model.ts'

const w = (key: MachinesKey, values?: Record<string, string | number>): Words =>
  ({ key, ...(values ? { values: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, String(v)])) } : {}) })

const KIND: Record<MachineJobKind, 'Create' | 'Start' | 'Stop' | 'Remove' | 'Copy'> = { create: 'Create', start: 'Start', stop: 'Stop', remove: 'Remove', 'load-image': 'Copy' }

const STEP: Record<string, MachinesKey> = {
  queued: 'stepQueued', engine: 'stepEngine', check: 'stepCheck', stop: 'stepStop', delete: 'stepDelete',
  inspect: 'stepInspect', lock: 'phaseLock', export: 'stepExport', send: 'stepSend', unpack: 'phaseUnpack', held: 'stepHeld',
}

/** One step in words (LayerFS's start and create phases as the startup words were). */
export function jobStepWords(step: string, platform: string): Words {
  return STEP[step] ? w(STEP[step]) : stageWords(step, platform)
}

/** What the job does while it runs, and how it ended once it has. */
export function jobTitleWords(j: MachineJob): Words {
  const name = j.name
  const kind = j.kind === 'start' && j.input.restart === true ? 'Restart' : KIND[j.kind]
  if (!j.ended) return w(`jobDoing${kind}` as MachinesKey, { name })
  if (j.outcome === 'succeeded') return w(`jobDone${KIND[j.kind]}` as MachinesKey, { name })
  if (j.outcome === 'stopped') return w(`jobStopped${KIND[j.kind]}` as MachinesKey)
  if (j.outcome === 'unknown') return w('jobUnknown', { name })
  return w(`jobFailed${KIND[j.kind]}` as MachinesKey, { name })
}

/** Why it waits its turn, or null. */
export function jobWaitWords(j: Pick<MachineJob, 'waiting' | 'ended'>): Words | null {
  if (j.ended || !j.waiting) return null
  return 'store' in j.waiting ? w('jobWaitStore', { store: j.waiting.store }) : w('jobWaitLane', { n: j.waiting.running })
}

/** "Step 2 of 4: Booting", or why it waits; `tw` puts words in the page's language. */
export function jobLine(j: MachineJob, platform: string, tw: (words: Words) => string): string {
  const waiting = jobWaitWords(j)
  if (waiting) return tw(waiting)
  if (j.step === 'queued') return tw(w('stepQueued'))
  const steps = machineJobSteps(j)
  // a remove's Sandboxes and Stores, one at a time, named
  if (j.step === 'held') {
    const sandboxes = Array.isArray(j.input.sandboxes) ? j.input.sandboxes as string[] : []
    const stores = Array.isArray(j.input.stores) ? j.input.stores as string[] : []
    const done = j.progress?.done ?? 0
    const of = sandboxes.length + stores.length
    const what = done < sandboxes.length ? w('stepHeldSandbox', { name: sandboxes[done]!, at: done + 1, of }) : w('stepHeldStore', { name: stores[done - sandboxes.length] ?? '', at: done + 1, of })
    return tw(w('jobStepOf', { at: 1, of: steps.length, step: tw(what) }))
  }
  return tw(w('jobStepOf', { at: Math.max(0, steps.indexOf(j.step)) + 1, of: steps.length, step: tw(jobStepWords(j.step, platform)) }))
}
