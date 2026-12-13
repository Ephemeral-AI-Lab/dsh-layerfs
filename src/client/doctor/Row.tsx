/**
 * The Doctor page's parts (DESIGN-doctor §3 to §6): a status dot and word, a
 * row, the finding box under a row with its remedy and in-place confirmation,
 * the Problems list and the Verify section. What each says comes from the
 * answers; the words around them from the locale.
 */
import { useEffect, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
import { DangerButton } from '../ui/index.tsx'
import { MachineGlyph, SandboxGlyph, StoreKindGlyph } from '../machines/icons.tsx'
import { LayerfsGlyph } from '../overview/glyph.tsx'
import { backupRemedy, confirms, parseId, safetyOf, type Kind, type Node, type Remedy, type RemedyRun, type Status, type VerifyRun } from '../../shared/doctor.ts'
import { evidenceOf, labelOf, type Item, type Problem, type View } from './model.ts'
import type { DoctorT } from './locale.ts'
import type { Refused } from './use-doctor.ts'
import css from './DoctorPage.module.css'

// ---------------------------------------------------------------- words

type Loose = (key: string, params?: Record<string, string | number>) => string
export type Words = ReturnType<typeof wordsOf>

export function wordsOf(t: DoctorT) {
  const tt = t as unknown as Loose
  const n = (key: string, count: number): string => (count === 1 ? tt(`${key}One`) : tt(key, { n: count }))
  /** A LayerFS code as the locale words it, else as it came. */
  const known = (prefix: string, code: string): string => {
    const word = tt(`${prefix}${code}`)
    return word === `${prefix}${code}` || !word ? code.replace(/_/g, ' ') : word
  }
  return {
    t: tt,
    n,
    st: (s: Status | null): string => tt(`dpSt_${s ?? 'not_checked'}`),
    kind: (k: string): string => known('dpKind_', k),
    why: (r: string): string => known('dpWhy_', r),
    safety: (s: string): string => known('dpSafety_', s),
    layer: (l: string): string => known('dpLayer_', l),
    ago: (at: number, now: number): string => {
      const min = Math.floor((now - at) / 60000)
      if (min < 1) return tt('dpAgoNow')
      if (min < 60) return tt('dpAgoMin', { n: min })
      if (min < 60 * 24) return tt('dpAgoHour', { n: Math.floor(min / 60) })
      return tt('dpAgoDay', { n: Math.floor(min / 1440) })
    },
    took: (ms: number): string => (ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`),
    /** A node as words: its kind and name ("Store local"), or Home. */
    node: (id: string): string => {
      const at = parseId(id)
      return !at ? id : at.kind === 'home' ? tt('dpHome') : `${known('dpKind_', at.kind)} ${at.name}`
    },
    /** A remedy's label: its steps' verbs, in order ("Settle and release"). */
    remedyLabel: (remedy: Remedy): string => {
      const verbs: string[] = []
      for (const s of remedy.steps) {
        const action = (s.args as { action?: unknown } | null)?.action
        const verb = (typeof action === 'string' && action ? action : s.call.slice(s.call.indexOf('.') + 1)).replace(/[-_]+/g, ' ')
        if (!verbs.includes(verb)) verbs.push(verb)
      }
      const text = verbs.join(tt('dpAnd'))
      return text.charAt(0).toUpperCase() + text.slice(1)
    },
  }
}

// ---------------------------------------------------------------- marks

const TONE: Record<Status, string> = { ok: 'ok', notice: 'notice', warning: 'warning', error: 'error', not_checked: 'nc' }

/** A status dot: filled by status, a hollow ring for `not_checked` and for no result yet; spinning while checked. */
export function Dot({ status, running }: { status: Status | null, running?: boolean }): ReactNode {
  return <span className={css.dot} data-tone={running ? 'run' : status ? TONE[status] : 'nc'} aria-hidden="true" />
}

export function StatusWord({ status, w, children }: { status: Status | null, w: Words, children?: ReactNode }): ReactNode {
  return <span className={css.word} data-tone={status ? TONE[status] : 'nc'}>{children ?? w.st(status)}</span>
}

/** A kind's 16 px line icon. */
export function KindIcon({ kind, node }: { kind: Kind, node?: Node | undefined }): ReactNode {
  if (kind === 'home') return <LayerfsGlyph size={16} mono />
  if (kind === 'machine') return <MachineGlyph platform={String(node?.platform ?? '')} size={16} mono />
  if (kind === 'store') return <StoreKindGlyph kind={String(node?.engine ?? 'sqlite')} size={16} mono />
  if (kind === 'sandbox') return <SandboxGlyph size={16} />
  return <LayerfsGlyph size={16} mono />
}

/** A node's tree facts, muted: what the records say about it. */
export function factsOf(item: Pick<Item, 'kind' | 'node' | 'children' | 'counts'>, view: View | null, w: Words): string[] {
  const n = item.node
  const s = (v: unknown) => (typeof v === 'string' && v ? v : null)
  const count = (list: string, kind: Kind) => {
    const shown = view ? item.children.filter((c) => view.world.items.get(c)?.kind === kind).length : 0
    const all = item.counts[list] ?? shown
    return all ? w.n(`dpCount_${list}`, all) : null
  }
  const out: Array<string | null> = (() => {
    switch (item.kind) {
      case 'machine': return [s(n.platform), s(n.state), count('sandboxes', 'sandbox')]
      case 'store': return [s(n.engine) && n.engine === 'sqlite' && s(n.machine) ? `sqlite · ${n.machine as string}` : s(n.engine), s(n.state), count('projects', 'project')]
      case 'sandbox': return [s(n.machine), s(n.image), s(n.state), sandboxWorkspaces(item, view, w)]
      case 'daemon': return [s(n.store)]
      case 'workspace': return [s(n.project), s(n.branch)]
      case 'worker': return [s(n.machine)]
      default: return []
    }
  })()
  return out.filter((x): x is string => !!x)
}

function sandboxWorkspaces(item: Pick<Item, 'children'>, view: View | null, w: Words): string | null {
  if (!view) return null
  let all = 0
  for (const d of item.children) {
    const daemon = view.world.items.get(d)
    if (daemon?.kind !== 'daemon') continue
    all += daemon.counts.workspaces ?? daemon.children.length
  }
  return all ? w.n('dpCount_workspaces', all) : null
}

// ---------------------------------------------------------------- not checked

/** "Not checked: blocked by <dependency>" (linked) or its reason. */
export function NotChecked({ node, w, go }: { node: Node, w: Words, go(id: string): void }): ReactNode {
  const by = node.blocked_by
  if (by && typeof by === 'object') {
    const kind = Object.keys(by).find((k) => k !== 'status')
    const name = kind ? by[kind] : null
    const id = kind && name ? `${kind}:${name}` : null
    const place = id && ['machine', 'store', 'sandbox'].includes(kind!)
    return (
      <span className={css.nc}>
        {w.t('dpBlockedBy')}{' '}
        {place ? <button type="button" className={css.link} onClick={(e) => { e.stopPropagation(); go(id!) }}>{w.kind(kind!)} {name}</button>
          : <span>{kind ? `${w.kind(kind)} ${name ?? ''}` : ''}</span>}
      </span>
    )
  }
  // no reason given: plain Not checked, never one LayerFS did not say
  return <span className={css.nc}>{node.reason ? w.t('dpNotChecked', { reason: w.why(String(node.reason)) }) : w.st('not_checked')}</span>
}

// ---------------------------------------------------------------- a row

export interface RowProps {
  item: Item
  view: View
  w: Words
  /** The finding box's state and actions. */
  remedyOf(node: string): RemedyRun | null
  refused: Readonly<Record<string, Refused>>
  go(id: string): void
  remedy(node: string, remedy: Remedy, confirm?: string): void
  /** A project row's Verify data, and its last or running Verify. */
  verify?: (() => void) | undefined
  verifyRun?: VerifyRun | undefined
  /** Cancel of that row's running Verify. */
  cancelVerify?: (() => void) | undefined
  /** This row links to its own place. */
  link?: boolean
  /** "This <kind>": the node's own verdict, not its rollup. */
  self?: boolean
}

export function Row({ item, view, w, remedyOf, refused, go, remedy, verify, verifyRun, cancelVerify, link, self }: RowProps): ReactNode {
  const verdict = view.verdict(item.id)
  const own = view.status(item.id)
  const status = self || !item.children.length ? own : view.rollup(item.id)
  const running = !!view.runFor(item.id)
  const facts = factsOf(item, view, w)
  const mono = item.kind === 'workspace' || item.kind === 'project' || item.kind === 'daemon' || item.kind === 'store_reach'
  const finding = verdict && (own === 'error' || own === 'warning')
  const verifying = verifyRun && (verifyRun.state === 'queued' || verifyRun.state === 'running')
  const name = item.kind === 'home' ? w.t('dpHome') : labelOf(item)
  const body = (
    <>
      <Dot status={status} running={running} />
      <span className={css.rowName}>
        <span className={clsx(css.name, mono && css.mono)}>{name}</span>
        {own === 'not_checked' && verdict ? <NotChecked node={verdict} w={w} go={go} />
          : <span className={css.facts}>{facts.join(' · ')}</span>}
        {own === 'notice' && verdict?.check ? <code className={css.check}>{verdict.check}</code> : null}
        {own === 'notice' && verdict?.message ? <span className={css.facts}>{verdict.message}</span> : null}
      </span>
      <span className={css.rowEnd}>
        {verify ? (
          <span className={clsx(css.rowVerify, verifying && css.shown)}>
            {verifying ? (
              // its progress is the line under the row; Cancel ends it (SIGTERM), keeping what it reached
              <Button variant="outline" size="sm" title={w.t('dpCancelVerifyTip', { name: item.name })}
                onClick={(e: { stopPropagation(): void }) => { e.stopPropagation(); cancelVerify?.() }}>{w.t('dpCancel')}</Button>
            ) : (
              <Button variant="outline" size="sm" title={w.t('dpVerifyTip', { name: item.name })}
                onClick={(e: { stopPropagation(): void }) => { e.stopPropagation(); verify() }}>{w.t('dpVerify')}</Button>
            )}
          </span>
        ) : null}
        <StatusWord status={status} w={w} />
        {link ? <span className={css.go} aria-hidden="true">›</span> : null}
      </span>
    </>
  )
  return (
    <div className={css.rowWrap} data-id={item.id}>
      {link ? (
        <div role="link" tabIndex={0} className={clsx(css.row, css.rowLink)} aria-label={w.t('dpOpen', { name })}
          onClick={() => go(item.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(item.id) } }}>
          {body}
        </div>
      ) : <div className={css.row} tabIndex={verify ? -1 : undefined}>{body}</div>}
      {finding ? <Finding id={item.id} node={verdict} w={w} run={remedyOf(item.id)} checking={running} refused={refused[item.id]} remedy={remedy} /> : null}
      {verifyRun && !self ? <VerifyResult run={verifyRun} w={w} compact /> : null}
    </div>
  )
}

// ---------------------------------------------------------------- the finding box

export function Finding({ id, node, w, run, checking = false, refused, remedy }: {
  id: string
  node: Node
  w: Words
  run: RemedyRun | null
  /** A doctor runs over this node now (a remedy's re-check among them): its answer is about to change. */
  checking?: boolean
  refused?: Refused | undefined
  remedy(node: string, remedy: Remedy, confirm?: string): void
}): ReactNode {
  const [confirming, setConfirming] = useState(false)
  const tone = node.status === 'error' ? 'error' : 'warning'
  // a remedy that backs up (or connects a bucket) is not offered: the Store page and Home › Buckets do that
  const fix = node.remedy && Array.isArray(node.remedy.steps) && node.remedy.steps.length && !backupRemedy(node.remedy) ? node.remedy : null
  // a newer answer's remedy is another remedy: an open confirmation closes
  useEffect(() => { setConfirming(false) }, [fix?.id])
  const evidence = evidenceOf(node.evidence)
  const label = fix ? w.remedyLabel(fix) : ''
  // the button's accessible name says what it acts on ("Remove: Sandbox dev"); its visible words stay short
  const named = fix ? w.t('dpRemedyNamed', { remedy: label, node: w.node(id) }) : ''
  // the worst of the remedy's and its steps' safety
  const safety = fix ? safetyOf(fix) : 'read'
  // busy while it runs and until the node's doctor answers again
  const busy = run?.state === 'running' || checking
  const press = () => {
    if (!fix || busy) return
    if (confirms(safety)) setConfirming(true)
    else remedy(id, fix)
  }
  if (confirming && fix) {
    return <RemedyConfirm tone={tone} fix={fix} safety={safety} label={label} named={named} w={w} onCancel={() => setConfirming(false)} onRun={() => { setConfirming(false); remedy(id, fix, safety) }} />
  }
  return (
    <div className={css.finding} data-tone={tone}>
      <div className={css.msg}>{node.message ?? node.check}</div>
      <div className={css.meta}>
        {node.check ? <code>{node.check}</code> : null}
        {evidence.map((e, i) => <span key={i} className={css.ev} title={e.key}>{e.value}</span>)}
      </div>
      <div className={css.act}>
        {fix ? (
          <>
            <Button variant="outline" size="sm" aria-busy={busy || undefined} aria-disabled={busy || undefined} aria-label={named} onClick={press}>{label}</Button>
            <span className={css.safety} data-safety={safety} title={w.t(`dpSafetyTip_${safety}`)}>{w.safety(safety)}</span>
            {run ? <RemedyLine run={run} checking={checking} w={w} /> : null}
          </>
        ) : node.no_fix_reason ? <span className={css.noFix}>{w.t('dpNoFix', { reason: node.no_fix_reason })}</span> : null}
        {refused ? <span className={css.refused}>{w.t('dpRefused', { message: refused.message })}</span> : null}
      </div>
    </div>
  )
}

/**
 * A disruptive or destructive remedy's confirmation, in place of its finding
 * box: the safety word and the remedy's `impact`, then Cancel and the action
 * (amber for disruptive, red for destructive). No modal.
 */
export function RemedyConfirm({ tone, fix, safety = safetyOf(fix), label, named = label, w, onCancel, onRun }: { tone: 'error' | 'warning', fix: Remedy, safety?: string, label: string, /** the action's accessible name, with its node */ named?: string, w: Words, onCancel(): void, onRun(): void }): ReactNode {
  return (
    <div className={css.finding} data-tone={tone} data-confirm={safety} role="group" aria-label={named}>
      <div className={css.confirmLead}>
        <span className={css.safety} data-safety={safety}>{w.t('dpConfirmLead', { safety: w.safety(safety) })}</span>
      </div>
      <div className={css.msg}>{fix.impact}</div>
      <div className={css.act}>
        <Button variant="outline" size="sm" autoFocus onClick={onCancel}>{w.t('dpConfirmCancel')}</Button>
        {safety === 'destructive'
          ? <DangerButton size="sm" data-safety={safety} aria-label={named} onClick={onRun}>{label}</DangerButton>
          : <Button variant="primary" size="sm" className={css.warnSolid} data-safety={safety} aria-label={named} onClick={onRun}>{label}</Button>}
      </div>
    </div>
  )
}

function RemedyLine({ run, checking, w }: { run: RemedyRun, checking: boolean, w: Words }): ReactNode {
  if (run.state === 'running') return <span className={css.progress}>{w.t('dpRemedyRunning', { step: run.steps[run.step] ?? '', n: run.step + 1, total: run.steps.length })}</span>
  // Done while the node is checked again; after that, its answer speaks for it
  if (run.state === 'done') return checking ? <span className={css.progress}>{w.t('dpRemedyDone')}</span> : null
  if (run.state === 'refused') return <span className={css.refused} role="alert">{w.t('dpRemedyRefused', { message: run.refusal?.message ?? run.refusal?.code ?? '' })}</span>
  return <span className={css.refused} role="alert">{w.t('dpRemedyLost')}</span>
}

// ---------------------------------------------------------------- Home's problems

export function ProblemEntry({ p, w, go }: { p: Problem, w: Words, go(id: string): void }): ReactNode {
  return (
    <div className={css.problem} data-id={p.id}>
      <div className={css.path}>
        {p.path.map((step, i) => (
          <span key={step.id}>
            {i ? <span className={css.sep}> › </span> : null}
            {step.link ? <button type="button" className={css.link} onClick={() => go(step.id)}>{w.kind(step.kind)} {step.label}</button>
              : <span>{w.kind(step.kind)} {step.label}</span>}
          </span>
        ))}
      </div>
      <div className={css.problemLine}>
        <span className={css.msg}>{p.message ?? (p.status === 'not_checked' ? '' : p.check)}</span>
        <StatusWord status={p.status} w={w} />
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- Verify data

/** A Verify's outcome: its layers, its problems with what reaches them, and how many more there are. */
export function VerifyResult({ run, w, compact }: { run: VerifyRun, w: Words, compact?: boolean }): ReactNode {
  if (run.state === 'queued' || run.state === 'running') {
    if (!compact) return null
    return <div className={css.verifyLine}>{verifyingWords(run, w)}</div>
  }
  if (run.state === 'failed') return <div className={clsx(css.verifyLine, css.refused)}>{w.t('dpVerifyFailed', { reason: w.why(run.failure?.reason ?? 'lost') })}</div>
  const a = run.answer
  if (!a) return null
  const more = Math.max(0, a.problems_count - a.problems.length)
  return (
    <div className={clsx(css.verify, compact && css.verifyCompact)}>
      {run.stopped ? <div className={css.verifyLine}>{w.t('dpVerifyCancelled')}</div> : null}
      {a.layers.map((l) => (
        <div key={l.layer} className={css.layer}>
          <Dot status={l.status} />
          <span className={css.rowName}>
            <span className={css.name}>{w.layer(l.layer)}</span>
            {l.status === 'not_checked' ? <span className={css.nc}>{l.reason ? w.t('dpNotChecked', { reason: w.why(l.reason) }) : w.st('not_checked')}</span>
              : l.problems ? <span className={css.facts}>{w.n('dpLayerProblems', l.problems)}</span> : null}
          </span>
          <StatusWord status={l.status} w={w} />
        </div>
      ))}
      {a.problems.map((p, i) => {
        const reached = p.reached_by ?? []
        const extra = Math.max(0, (p.reached_by_count ?? reached.length) - reached.length)
        return (
          <div key={`${p.check}:${p.object ?? i}`} className={css.finding} data-tone="error">
            <div className={css.msg}>{p.message}</div>
            <div className={css.meta}>
              <code>{p.check}</code>
              {p.object ? <code title={w.t('dpObject')}>{p.object}</code> : null}
              <span>
                {reached.length ? <>{w.t('dpReachedBy')} {reached.map((r) => `${r.project} · ${r.branch}`).join(', ')}{extra ? ` ${w.t('dpReachedByMore', { n: extra })}` : ''}</>
                  : w.t('dpNotReached')}
              </span>
            </div>
          </div>
        )
      })}
      {more ? <div className={css.verifyLine}>{w.n('dpProblemsMore', more)}</div> : null}
    </div>
  )
}

export function verifyingWords(run: VerifyRun, w: Words): string {
  const p = run.progress
  if (!p) return w.t('dpVerifyingStart')
  const phase = w.layer(p.phase)
  return p.total ? w.t('dpVerifying', { phase, done: p.done, total: p.total }) : w.t('dpVerifyingNoTotal', { phase, done: p.done })
}

/** The kind of a node's id, for rows that need it. */
export const kindOf = (id: string): Kind | null => parseId(id)?.kind ?? null
