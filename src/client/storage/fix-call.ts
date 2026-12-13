/** A refusal's fix line as the host call the page's own button for it makes (Center's FixContext). */
import { enc, type LayerfsApi } from '../api.ts'
import type { RunnableFix } from '../../shared/doctor.ts'
import type { PgAttachResult } from './types.ts'
import { runSandboxRemove } from '../machines/sandbox-removes.ts'
import { runMachineJob } from '../machines/machine-jobs.ts'

/**
 * The host call a refusal's fix line runs: the route the page's own button for
 * it takes. `doctor` and `connection` are not calls: Center starts the
 * doctor (and opens the Doctor page) or opens the Edit connection dialog
 * itself. `call`: the host call id (host-calls.ts) a prune or an attach sends, so the
 * button shows its progress and Stop; the other fixes are jobs with their own.
 */
export function fixCall(api: LayerfsApi, fix: RunnableFix, call?: string): Promise<unknown> {
  // a fix the page stopped (a prune's `{ stopped }`, a job that ended stopped) is not done: it throws `Stopped`,
  // which the button takes back to idle without a refusal, and a chain runs nothing after it
  return runFix(api, fix, call).then((answer) => {
    if (stoppedAnswer(answer)) throw Object.assign(new Error('Stopped'), { code: 'Stopped', transport: 'refusal' })
    return answer
  })
}

function stoppedAnswer(answer: unknown): boolean {
  if (!answer || typeof answer !== 'object') return false
  const a = answer as { stopped?: unknown, outcome?: unknown }
  return a.stopped === true || a.outcome === 'stopped'
}

function runFix(api: LayerfsApi, fix: RunnableFix, call?: string): Promise<unknown> {
  const named = call ? { call } : {}
  switch (fix.kind) {
    // machine jobs (machine-jobs.ts): every view shows them with their Stop; the fix waits for the end and throws the refusal
    case 'start': case 'restart': return runMachineJob(api, 'start', fix.machine, fix.kind === 'restart' ? { restart: true } : {})
    case 'stop': return runMachineJob(api, 'stop', fix.machine)
    case 'prune': return api.call('POST', `/api/machines/${enc(fix.machine)}/prune-images`, { unused: true, ...named })
    // a created machine whose record has no vm_name: LayerFS removes its record alone
    case 'removeMachine': return runMachineJob(api, 'remove', fix.machine)
    case 'compact': return api.call('POST', `/api/stores/${enc(fix.store)}/compact`, {})
    // an older-format Store to the latest format (#804): a Storage job with its phases and Cancel
    case 'upgrade': return api.call('POST', `/api/stores/${enc(fix.store)}/upgrade`, {})
    // a Store record LayerFS cannot place (no `kind`): its records go; the route asks the name as its confirm
    case 'removeStore': return api.call('DELETE', `/api/stores/${enc(fix.store)}?confirm=${enc(fix.store)}`)
    // a remove job (its bar and Stop in the lists and the nav chip); its refusal is the fix's
    case 'removeSandbox': return runSandboxRemove(api, fix.sandbox)
    case 'delete': return api.call('DELETE', `/api/projects/${enc(fix.project)}`)
    case 'homeInit': return api.op('setup.init')
    // a PostgreSQL Store's Sandbox on a machine not attached to it: attach it (checked from there)
    // the machine's own answer is the fix's: a refused attach throws its refusal (the route answers 200 with each machine's)
    case 'attach': return api.call<PgAttachResult>('POST', `/api/stores/${enc(fix.store)}/attach`, { machines: [fix.machine], ...named }).then((answer) => {
      const failed = answer?.results?.find((r) => !r.ok)
      if (failed && !failed.ok) throw Object.assign(new Error(failed.error.message), failed.error)
      return answer
    })
    case 'doctor': case 'connection': return Promise.reject(new Error(`the ${fix.kind} fix is Center's own, not a host call`))
    // a multi-command fix: its steps in order, one attempt each; the first refusal ends it (nothing after it runs)
    case 'chain': return fix.steps.reduce<Promise<unknown>>((before, step) => before.then(() => fixCall(api, step)), Promise.resolve())
  }
}
