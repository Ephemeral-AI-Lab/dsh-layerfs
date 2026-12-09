/**
 * The Logs page's "work first" pieces (see `view.ts`): the caller rail, the
 * operation-family chips, a caller's name, and the burst and fold rows.
 */
import type { KeyboardEvent, ReactNode } from 'react'
import clsx from 'clsx'
import { IconTriangleRightFillRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import type { LabeledLine } from '../../shared/logs.ts'
import type { LogsKey, LogsT } from './locale.ts'
import { burstSteps, foldSummary, rootFilter, WHO_ORDER, type CallerEntry, type FamilyCount, type Who } from './view.ts'
import css from './logs.module.css'

const WHO_KEY: Record<Who, LogsKey> = { agent: 'whoAgent', session: 'whoSession', person: 'whoPerson', other: 'whoOther', background: 'whoBackground' }
const FAMILY_KEY: Record<string, LogsKey> = {
  workspace: 'famWorkspace', branch: 'famBranch', commit: 'famCommit', file: 'famFile', project: 'famProject',
  store: 'famStore', sandbox: 'famSandbox', machine: 'famMachine', home: 'famHome',
}

/** A family in words (`workspace` → Workspaces); an unknown family keeps its own word. */
export function familyWords(family: string, t: LogsT): string {
  const key = FAMILY_KEY[family]
  return key ? t(key) : family
}

/**
 * A caller as LayerFS records it (`LAYERFS_CALLER`): the same id in the rail,
 * the table and the filter. A DSH session's title is in the tooltip.
 */
export function CallerId({ id, title }: { id: string, title?: string | undefined }): ReactNode {
  return <span className={css.callerId} title={title ? `${id} · ${title}` : id}>{id}</span>
}

/**
 * Who called, grouped (agents, DSH sessions, people, other, background), most
 * recently active first. A press filters the log to that caller and what nests
 * below it; the selected one, or All callers, clears it.
 */
export function CallerRail({ entries, selected, t, onSelect }: { entries: readonly CallerEntry[], selected: string | undefined, t: LogsT, onSelect: (by: string | undefined) => void }): ReactNode {
  return <nav className={css.rail} aria-label={t('callers')}>
    <button type="button" className={css.railItem} aria-pressed={selected === undefined} data-rail-all="" onClick={() => onSelect(undefined)}>
      <span className={css.railName}>{t('allCallers')}</span>
    </button>
    {WHO_ORDER.map((who) => {
      const group = entries.filter((e) => e.who === who)
      if (!group.length) return null
      return <section key={who} className={css.railGroup} aria-label={t(WHO_KEY[who])}>
        <h3 className={css.railHeading}>{t(WHO_KEY[who])}</h3>
        {group.map((entry) => {
          const by = rootFilter(entry.root)
          const on = selected === entry.root
          return <button key={entry.root} type="button" className={css.railItem} aria-pressed={on} data-rail-caller={entry.root}
            title={t('railTip', { caller: entry.root })} onClick={() => onSelect(on ? undefined : by)}>
            <span className={css.railName}><CallerId id={entry.root} title={entry.title} /></span>
            <span className={css.railCount}>
              {t('railCalls', { n: entry.calls })}{entry.writes ? <span className={css.railWrites}> · {t('railWrites', { n: entry.writes })}</span> : null}
            </span>
          </button>
        })}
      </section>
    })}
  </nav>
}

/** All, then one chip per family with its calls (and writes); a chosen family lists its calls below. */
export function FamilyChips({ families, op, label, t, onChange }: { families: readonly FamilyCount[], op: string, label: string, t: LogsT, onChange: (op: string) => void }): ReactNode {
  const family = op === 'all' ? undefined : op.split('.')[0]
  const chosen = families.find((f) => f.family === family)
  // A chosen family the loaded calls no longer show keeps its chip.
  const list = family && !chosen ? [...families, { family, calls: 0, writes: 0, ops: [] }] : families
  return <div className={css.families}>
    <div className={css.chips} role="group" aria-label={label}>
      <button type="button" className={css.familyChip} aria-pressed={op === 'all'} onClick={() => onChange('all')}>{t('familyAll')}</button>
      {list.map((f) => <button key={f.family} type="button" className={css.familyChip} aria-pressed={f.family === family} data-family={f.family}
        title={f.writes ? t('familyWrites', { n: f.writes }) : undefined}
        onClick={() => onChange(f.family === family && op === f.family ? 'all' : f.family)}>
        {familyWords(f.family, t)}<span className={css.chipCount}>{f.calls}</span>
      </button>)}
    </div>
    {chosen && chosen.ops.length > 1 ? <div className={clsx(css.chips, css.opChips)} role="group" aria-label={t('callsIn', { family: familyWords(chosen.family, t) })}>
      {chosen.ops.map((o) => <button key={o.op} type="button" className={css.opChip} aria-pressed={op === o.op} data-op={o.op}
        onClick={() => onChange(op === o.op ? chosen.family : o.op)}>
        {o.op.slice(chosen.family.length + 1)}<span className={css.chipCount}>{o.calls}</span>
      </button>)}
    </div> : null}
  </div>
}

/**
 * The summary row of a burst (one caller's run of work) or a fold (background
 * reads in one minute). It has the call rows' seven cells, so the table and the
 * phone card place it like a call; Enter, Space or a press shows its calls.
 */
export function GroupRow({ kind, lines, root, title, open, time, t, onToggle, onKeyDown, onCaller }: {
  kind: 'burst' | 'fold'
  lines: readonly LabeledLine[]
  /** The burst's caller root. */
  root?: string
  /** A session's title for the burst's caller. */
  title?: string | undefined
  open: boolean
  time: ReactNode
  t: LogsT
  onToggle: () => void
  onKeyDown: (e: KeyboardEvent<HTMLTableRowElement>) => void
  onCaller: (by: string) => void
}): ReactNode {
  const refused = lines.filter((l) => l.outcome !== 'ok').length
  const toggleLabel = t(open ? 'collapseGroup' : 'expandGroup', { n: lines.length })
  const summary = kind === 'fold' ? foldSummary(lines) : undefined
  return <tr role="row" className={clsx(css.row, css.groupRow, kind === 'fold' && css.foldRow)} tabIndex={0} aria-expanded={open} aria-label={toggleLabel}
    data-group={kind} onClick={(e) => { if (!(e.target as HTMLElement).closest('button')) onToggle() }}
    onKeyDown={(e) => {
      if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onToggle(); return }
      onKeyDown(e)
    }}>
    <td role="cell">{time}</td>
    <td role="cell" className={css.wClient} data-empty="" />
    <td role="cell" className={css.commandCell}>
      <span className={css.groupSummary}>
        <IconTriangleRightFillRegular size={10} className={clsx(css.groupArrow, open && css.groupArrowOpen)} />
        {kind === 'burst'
          ? <>
            <span className={css.groupCount}>{t('burstCalls', { n: lines.length })}</span>
            <span className={css.groupSteps}>{burstSteps(lines).map((s, i) => <span key={i}>{i ? ' → ' : ''}<b>{s.op}</b>{s.times > 1 ? ` ×${s.times}` : ''}</span>)}</span>
          </>
          : <>
            <span className={css.groupCount}>{t('foldReads', { n: lines.length })}</span>
            <span className={css.groupSteps}>{summary!.ops.slice(0, 4).map((o, i) => <span key={o.op}>{i ? ', ' : ''}{o.op} ×{o.calls}</span>)}</span>
          </>}
      </span>
    </td>
    <td role="cell" data-empty={refused ? undefined : ''}>{refused ? <span className={css.refusedCount}>{t('burstRefused', { n: refused })}</span> : null}</td>
    <td role="cell" data-empty="" />
    <td role="cell" className={css.wSaved} data-empty="" />
    <td role="cell" className={css.callerCell}>
      {kind === 'burst' && root
        ? <button type="button" className={css.callerButton} title={t('railTip', { caller: root })} onClick={() => onCaller(rootFilter(root))}><CallerId id={root} title={title} /></button>
        : <span className={clsx(css.muted, css.callerId)} title={summary!.callers.map((c) => c.root).join('\n')}>{summary!.callers.map((c) => c.root).join(', ')}</span>}
    </td>
  </tr>
}
