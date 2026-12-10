/**
 * The Logs page's "work first" pieces (see `view.ts`): the caller rail, the
 * operation-family chips and a caller's id.
 */
import type { ReactNode } from 'react'
import clsx from 'clsx'
import type { LogsKey, LogsT } from './locale.ts'
import { rootFilter, shortCaller, WHO_ORDER, type CallerEntry, type FamilyCount, type Who } from './view.ts'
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
 * A caller as its short id (`shortCaller`), the same in the rail and the table;
 * the full id as LayerFS records it (`LAYERFS_CALLER`) and a DSH session's title
 * are in the tooltip.
 */
export function CallerId({ id, title }: { id: string, title?: string | undefined }): ReactNode {
  return <span className={css.callerId} title={title ? `${id} · ${title}` : id}>{shortCaller(id)}</span>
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
              {entry.calls === 1 ? t('railCall') : t('railCalls', { n: entry.calls })}{entry.writes ? <span className={css.railWrites}> · {entry.writes === 1 ? t('railWrite') : t('railWrites', { n: entry.writes })}</span> : null}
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
