/**
 * The Diagnose buttons of the Machines and Storage pages. LayerFS 2.0 has one
 * doctor per kind of thing (`home|machine|store|sandbox|backup doctor`): a
 * button starts that thing's doctor (`POST /api/doctor/runs`, one attempt) and
 * stays on its page. The Doctor page is hidden; the run's outcome shows in
 * Center's doctor bar ({@link DoctorOutcomeBar}), followed through its
 * `doctor-run` events.
 */
import { useState, useSyncExternalStore, type ReactNode } from 'react'
import { Button, IconCloseOutlineRegular, IconInspectOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import type { LayerfsApi } from '../api.ts'
import { StatusDot } from '../ui/StatusDot.tsx'
import { openFindings, type DoctorFinding, type DoctorRun, type Kind } from '../../shared/doctor.ts'
import type { DoctorKey, DoctorT } from './locale.ts'
import css from './Doctor.module.css'

/** What a Diagnose button checks: the home, or one machine, Sandbox, Store or bucket. */
export type DoctorTarget = 'host' | 'machine' | 'sandbox' | 'store.integrity' | 'store.connection' | 'backup.connection'

const KIND: Record<DoctorTarget, Kind> = {
  host: 'home', machine: 'machine', sandbox: 'sandbox', 'store.integrity': 'store', 'store.connection': 'store', 'backup.connection': 'bucket',
}

const newId = (): string => {
  const c = globalThis.crypto
  return typeof c?.randomUUID === 'function' ? c.randomUUID().replaceAll('-', '') : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`.padEnd(16, '0')
}

/** The newest Diagnose run started here: running, then what its doctor answered. */
export interface DoctorOutcome {
  id: string
  kind: Kind
  name: string | null
  state: 'running' | 'done' | 'failed'
  findings: DoctorFinding[]
  /** On `failed`: why there is no answer. */
  reason?: string
}

let outcome: DoctorOutcome | null = null
const listeners = new Set<() => void>()
const publish = (next: DoctorOutcome | null) => { outcome = next; for (const l of listeners) l() }
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
export const dismissDoctorOutcome = (): void => publish(null)
export const useDoctorOutcome = (): DoctorOutcome | null => useSyncExternalStore(subscribe, () => outcome)

const ENDED = ['done', 'failed', 'stopped']

/**
 * Starts the doctor of one thing; resolves when it has ended (its outcome is
 * published for the doctor bar). A target already being checked is not
 * started twice: the run that ends for it is the one followed.
 */
export function useStartDoctor(api: LayerfsApi): (target: DoctorTarget, name?: string) => Promise<void> {
  return async (target, name) => {
    const kind = KIND[target]
    const named = kind === 'home' || !name ? null : name
    const id = newId()
    const mine = () => outcome?.id === id
    publish({ id, kind, name: named, state: 'running', findings: [] })
    let off = () => {}
    const ended = new Promise<DoctorRun>((resolve) => {
      off = api.onEvent('doctor-run', (e) => {
        const run = e.data as DoctorRun | undefined
        if (run && run.kind === kind && (run.name ?? null) === named && ENDED.includes(run.state)) resolve(run)
      })
    })
    try {
      await api.call('POST', '/api/doctor/runs', { runs: [{ id, kind, ...(named ? { name: named } : {}) }] })
      const run = await ended
      if (!mine()) return
      if (run.state === 'done') publish({ id, kind, name: named, state: 'done', findings: openFindings([run]).findings })
      else publish({ id, kind, name: named, state: 'failed', findings: [], reason: run.failure?.message ?? run.failure?.reason ?? run.state })
    } catch (e) {
      if (mine()) publish({ id, kind, name: named, state: 'failed', findings: [], reason: (e as { message?: string })?.message ?? String(e) })
      throw e
    } finally { off() }
  }
}

/** Center's doctor bar: the newest Diagnose run, until dismissed. */
export function DoctorOutcomeBar({ t }: { t: DoctorT }): ReactNode {
  const o = useDoctorOutcome()
  if (!o) return null
  const what = o.kind === 'home' ? t('doThisHost') : `${t(`doKind_${o.kind}` as DoctorKey)} ${o.name ?? ''}`.trim()
  const tone = o.state === 'running' ? 'neutral' : o.state === 'failed' || o.findings.some((f) => f.severity === 'error') ? 'danger' : o.findings.length ? 'warning' : 'success'
  const head = o.state === 'running' ? t('doRunning', { what })
    : o.state === 'failed' ? t('doFailed', { what, reason: o.reason ?? '' })
    : o.findings.length ? t(o.findings.length === 1 ? 'doProblemsOne' : 'doProblems', { what, n: o.findings.length })
    : t('doClear', { what })
  return (
    <div className={css.bar} role="status" data-tone={tone} data-doctor-outcome={o.state}>
      {o.state === 'running' ? <StatusDot state="ongoing" size={11} /> : <span className={css.dot} aria-hidden="true" />}
      <div className={css.body}>
        <span className={css.head}>{head}</span>
        {o.findings.length ? (
          <ul className={css.findings}>
            {o.findings.map((f) => <li key={f.id}><span className={css.where}>{f.id}</span>{f.message ?? f.check ?? ''}</li>)}
          </ul>
        ) : null}
      </div>
      <Button variant="ghost" size="sm" icon={<IconCloseOutlineRegular size={12} />} aria-label={t('close')} title={t('close')} onClick={dismissDoctorOutcome} />
    </div>
  )
}

/** A Diagnose button: the thing's doctor, its outcome in the doctor bar. */
export function DoctorAction({ api, target, name, label, className }: { api: LayerfsApi, t: DoctorT, target: DoctorTarget, name?: string | undefined, label: string, className?: string | undefined }): ReactNode {
  const start = useStartDoctor(api)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  const press = () => {
    setBusy(true); setFailed(null)
    start(target, name).catch((e) => setFailed((e as { message?: string })?.message ?? String(e))).finally(() => setBusy(false))
  }
  return (
    <Button variant="outline" size="sm" className={className} icon={busy ? <StatusDot state="ongoing" size={11} /> : <IconInspectOutlineRegular size={13} />} disabled={busy} onClick={press} title={failed ?? undefined}>{label}</Button>
  )
}
