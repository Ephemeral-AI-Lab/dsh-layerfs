/**
 * Home › Stores (docs/specs/store-home-rows.md): the SQLite | PostgreSQL
 * switch (remembered per viewer) and that kind's table, with its column
 * headings. A row is one line, as on the Machines board: the Store's icon and
 * name (opens the Store page), the kind's cells, the Store's ⋯ menu; at a
 * narrow width the cells go under the name. Pressing a row opens the Store's
 * page.
 * Glyphs keep their brand colours; a state dot sits on a glyph's corner.
 *
 *   SQLite row      projects · its one machine (or the running operation) ·
 *                   size; the machine's name opens it.
 *   PostgreSQL row  projects · machines (one icon per provider, with a count
 *                   and the worst reach's dot; Attach when none) · address
 *                   (or the host's failure and Edit connection…).
 *
 * The pieces ReachWord, CopyAddress and RunsOnList are shared with the
 * PostgreSQL Store page and the machine page's Stores tab. The numbers come
 * from store-rows.ts.
 */
import { createPortal } from 'react-dom'
import { sandboxStores } from '../machines/model.ts'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Button, IconCloseOutlineRegular, IconCopyOutlineRegular, IconPlusOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import clsx from 'clsx'
import { arrivedClass, useArrived } from '../ui/motion-kit.tsx'
import { StatusDot } from '../ui/StatusDot.tsx'
import { type LayerfsApi } from '../api.ts'
import { ago, bytes } from '../files/format.ts'
import type { Translate } from '../files/types.ts'
import { useMachinesMaybe } from '../machines/context.tsx'
import { MachineGlyph, SandboxGlyph } from '../machines/icons.tsx'
import { useUserFlip } from '../ui/user-flip.ts'
import { JobLine } from './HomeCards.tsx'
import type { StorageT } from './locale.ts'
import { busyOp, busyWords, cardJob, brokenWords, formatChip, formatTip, storeTip } from './model.ts'
import { StateChip } from '../ui/index.tsx'
import { StoreGlyph } from './parts.tsx'
import { StoreMenu, type StoreActions } from './StoreCard.tsx'
import { detachBlocked } from './store-page.ts'
import { capped, dotState, pgAddress, pgSummary, providerBeside, providerGroups, reachStatus, REACH_LABEL, sqliteState, sqliteTone, type GroupMember, type ProviderGroupOf, type ReachStatus } from './store-rows.ts'
import { byActivity, newest } from '../ui/activity-order.ts'
import type { PgCheck, StorageJob, StorageView, StoreRow } from './types.ts'
import css from './StoreRows.module.css'

type Kind = 'sqlite' | 'postgresql'
export type Sandboxes = readonly { machine?: string | null, project?: string | null, state?: string, live?: boolean | null }[]

export interface StoreRowsProps {
  api: LayerfsApi
  view: StorageView
  /** Every Store, in the Overview's order. */
  stores: readonly StoreRow[]
  t: StorageT
  now: number
  jobs: readonly StorageJob[]
  dismissed: ReadonlySet<string>
  sandboxes?: Sandboxes | undefined
  actionsFor: (s: StoreRow) => StoreActions
  /** Where the tab's actions go (the tab bar's right end). */
  actionHost: HTMLSpanElement | null
  onOpenStore: (name: string) => void
  onOpenProject: (key: string) => void
  onNewStore: () => void
  onConnect: () => void
}

export function StoreRows(props: StoreRowsProps): ReactNode {
  const { t } = props
  const shown = byActivity(props.stores, s => newest(s.created, s.op?.started, s.postgresql?.passwordChangedAt,
    s.postgresql?.host?.at,
    ...props.jobs.filter(job => job.store === s.name).map(job => job.ended ?? job.started),
  ), s => s.name)
  // the PostgreSQL Stores being checked now: their rows say `checking`
  const [checking, setChecking] = useState<ReadonlySet<string>>(() => new Set())
  const mark = (names: readonly string[], on: boolean) => setChecking((prev) => { const next = new Set(prev); for (const n of names) { if (on) next.add(n); else next.delete(n) } return next })
  const check = (s: StoreRow): Promise<PgCheck | null> => {
    mark([s.name], true)
    return Promise.resolve(props.actionsFor(s).check()).finally(() => mark([s.name], false))
  }
  // rows move only after the user's add or delete (ui/user-flip.ts): the keys are every Store, so the kind tabs alone never move them
  const panel = useRef<HTMLElement>(null)
  const flip = useUserFlip(panel, props.stores.map((s) => s.name), { attr: 'data-store' })
  const arrived = useArrived(props.stores.map((s) => s.name))
  const actionsFor = (s: StoreRow): StoreActions => {
    const a = props.actionsFor(s)
    return { ...a, remove: () => { flip.expectGone(s.name); a.remove() }, disconnect: () => { flip.expectGone(s.name); a.disconnect() } }
  }
  const plus = <IconPlusOutlineRegular size={12} />
  const actions = (
    <>
      <Button variant="outline" size="sm" icon={plus} onClick={() => { flip.expectNew(); props.onNewStore() }}>{t('newStore')}</Button>
      <Button variant="outline" size="sm" icon={plus} onClick={() => { flip.expectNew(); props.onConnect() }}>{t('connectDatabase')}</Button>
    </>
  )
  return (
    <div className={css.stack} data-store-rows="">
      {props.actionHost ? createPortal(actions, props.actionHost) : <span className={css.barActions}>{actions}</span>}
      <section ref={panel} className={css.panelWrap} aria-label={t('ovStores')}>
        <div className={css.list}>
          <div className={css.cols} data-kind="all" aria-hidden="true">
            {[t('colName'), t('colProjects'), t('colMachine'), t('colSize'), t('pkDetails')].map((label, i) => <span key={label} className={css.col} data-col={i}>{label}</span>)}
            <span />
          </div>
          <ul className={css.rows} aria-label={t('ovStores')}>
            {shown.map(s => s.kind === 'postgresql'
              ? <PgRow key={s.name} {...props} actionsFor={actionsFor} s={s} checking={checking.has(s.name)} onCheck={() => { void check(s) }} arrived={arrived.has(s.name)} />
              : <SqliteRow key={s.name} {...props} actionsFor={actionsFor} s={s} arrived={arrived.has(s.name)} />)}
          </ul>
        </div>
      </section>
    </div>
  )
}

interface RowProps extends StoreRowsProps { s: StoreRow, /** It arrived after the list first drew: it fades in. */ arrived?: boolean }

/**
 * A row's head, one line, as on the Machines board: the Store's icon with its
 * dot and its name (opens the Store page), the kind's cells, then the
 * Store's ⋯ menu. Pressing the head opens the Store's page; a cell's own
 * links and buttons stop there.
 */
function Head({ s, icon, cells, menu, onOpen, t }: {
  s: StoreRow, icon: ReactNode, cells: ReactNode, menu: ReactNode, onOpen: () => void, t: StorageT
}): ReactNode {
  const chip = formatChip(s.format, t)
  return (
    <div className={css.head} data-kind={s.kind} onClick={onOpen} role="row" tabIndex={0}
      title={t('openStore', { name: s.name })}
      onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); onOpen() } }}>
      <span className={css.main}>
        {icon}
        <button type="button" className={clsx(css.linkPlain, css.name)} data-flip-open={`store:${s.name}`} title={t('openStore', { name: s.name })} onClick={(e) => { stop(e); onOpen() }}>{s.name}</button>
        {/* its format (`--with format`, #804): Outdated or Newer format, "Format 2 · latest 3" as the tip */}
        {chip ? <span data-store-format={s.format?.status}><StateChip tone={chip.tone} label={chip.label} dot title={formatTip(s.format, t) ?? undefined} /></span> : null}
        {/* a Store that can't be used names its state where its name is, as a machine's row does (a ready one stays quiet) */}
        {s.state === 'broken' ? <span data-store-state={s.state}><StateChip tone="danger" dot label={brokenWords(s, t)} title={storeTip(s, t)} /></span> : null}
      </span>
      <div className={css.cells}>{cells}</div>
      <span className={css.menuCell} onClick={stop}>{menu}</span>
    </div>
  )
}

/** A Store's icon: its kind's glyph, its status dot on the corner (a spinner while it is checked or busy). */
function StoreIcon({ kind, tone, label, flip }: { kind: Kind, tone: ReachStatus['tone'], label: string, /** The Store's tab, for the row → page move. */ flip?: string }): ReactNode {
  return (
    <span className={css.storeIcon} role="img" aria-label={label} title={label} data-flip-icon={flip}>
      <StoreGlyph kind={kind} size={16} />
      {tone === 'ongoing' ? <span className={css.storeDot}><StatusDot state="ongoing" size={9} /></span> : null}
    </span>
  )
}




/**
 * Members as icons, one per provider: several of one kind share an icon with
 * their count; its dot is the worst member's (none when every member is
 * fine and `quiet`). Each group's tooltip lists its members with their words.
 */
function ProviderIcons({ groups, glyph, label, quiet }: {
  groups: readonly ProviderGroupOf[], glyph: (provider: string) => ReactNode, label: string, quiet?: boolean
}): ReactNode {
  const { shown, more } = capped(groups, 4)
  const hidden = groups.slice(shown.length).flatMap((g) => g.members)
  return (
    <span className={css.groups} role="img" aria-label={label}>
      {shown.map((g) => (
        <span key={g.provider} className={css.group} title={g.members.map((m) => `${m.name} · ${m.words}`).join('\n')}>
          <span className={css.icon}>
            {glyph(g.provider)}
            {quiet && g.tone === 'ok' ? null : <StatusDot className={css.iconDot} state={dotState(g.tone)} size={6} />}
          </span>
          {g.members.length > 1 ? <span className={css.groupCount}>{g.members.length}</span> : null}
        </span>
      ))}
      {more ? <span className={css.more} title={hidden.map((m) => `${m.name} · ${m.words}`).join('\n')}>{`+${more}`}</span> : null}
    </span>
  )
}

/** A count cell: the number under its column heading; with its words when the cells go under the name. */
function CountCell({ n, words }: { n: number, words: string }): ReactNode {
  return (
    <span className={clsx(css.cell, css.cellNum)} data-cell="projects" title={words}>
      <span className={css.wide}>{n}</span>
      <span className={css.narrow}>{words}</span>
    </span>
  )
}

/** Stops a press inside the head from folding the row. */
const stop = (e: React.SyntheticEvent) => e.stopPropagation()

/** A status dot in its fixed slot: `checking` at 10 (with its words), the rest at 8. */
export function Dot({ tone, label, t }: { tone: ReachStatus['tone'], label?: string | undefined, t: StorageT }): ReactNode {
  if (tone === 'ongoing') return <span className={css.dotSlot} title={label ?? t('stChecking')} aria-label={label ?? t('stChecking')} role="img"><StatusDot state="ongoing" size={10} /></span>
  return null
}

/**
 * A check's status: its dot and label; LayerFS's words as the tooltip; its one
 * action (Edit connection…, Start, Update…). `bare`: the label alone (a row
 * whose head dot already says it). `when`: the check's time, in the tooltip.
 */
export function ReachWord({ status, t, machine, onEdit, onStart, onUpdate, compact, bare, when }: {
  status: ReachStatus, t: StorageT, machine?: string | undefined, onEdit?: (() => void) | undefined, onStart?: (() => void) | undefined, onUpdate?: (() => void) | undefined
  compact?: boolean, bare?: boolean, when?: string | null | undefined
}): ReactNode {
  const run = status.fix === 'edit' ? onEdit : status.fix === 'start' ? onStart : status.fix === 'update' ? onUpdate : undefined
  const label = status.fix === 'edit' ? t('pgEditConnectionShort') : status.fix === 'start' ? t('rowStart') : status.fix === 'update' ? t('rowUpdate') : null
  const word = t(REACH_LABEL[status.key])
  const title = [word, when, status.detail].filter(Boolean).join('\n')
  return (
    <span className={css.reach} data-tone={status.tone} title={title}>
      {bare ? null : <Dot tone={status.tone} t={t} />}
      <span className={css.reachText}>{word}</span>
      {!compact && run && label ? <button type="button" className={css.link} aria-label={status.fix === 'start' && machine ? t('startMachine', { machine }) : undefined} onClick={(e) => { stop(e); run() }}>{label}</button> : null}
    </span>
  )
}

/** Copies an address; says Copied for a moment. */
export function CopyAddress({ text, t }: { text: string, t: StorageT }): ReactNode {
  const [done, setDone] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  return (
    <button type="button" className={css.copy} aria-label={done ? t('ovCopied') : t('rowCopyAddress')} title={done ? t('ovCopied') : t('rowCopyAddress')}
      onClick={(e) => {
        stop(e)
        void navigator.clipboard?.writeText(text).then(() => { setDone(true); if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(() => setDone(false), 1500) }, () => {})
      }}>
      <IconCopyOutlineRegular size={12} />
    </button>
  )
}

// ---------- PostgreSQL ----------

function PgRow(props: RowProps & { checking: boolean, onCheck: () => void }): ReactNode {
  const { s, t, view, now } = props
  const on = props.actionsFor(s)
  const mc = useMachinesMaybe()
  const checkingSides = new Set(props.checking ? ['host', ...(s.attached ?? []).map((a) => a.machine)] : [])
  const sum = pgSummary(s, view, checkingSides)
  const hostFailed = sum.host.tone === 'danger'
  const address = pgAddress(s)
  const projects = t(sum.projects === 1 ? 'msProjectOne' : 'msProjectCount', { n: sum.projects })
  const at = s.postgresql?.host?.at
  const hostTip = at ? t('rowHostDot', { status: t(REACH_LABEL[sum.host.key]), when: ago(at, now, t as Translate) }) : t('rowHostDotNever', { status: t(REACH_LABEL[sum.host.key]) })
  const kind = (platform: string) => mc?.kind(platform) ?? platform
  const members: GroupMember[] = sum.machines.map((m) => ({ name: m.machine, provider: m.platform ?? '', tone: m.status.tone, words: t(REACH_LABEL[m.status.key]) }))
  const only = members.length === 1 ? members[0]! : null
  const machines = !members.length ? (
    <button type="button" className={css.link} onClick={(e) => { stop(e); on.attach() }}>{t('rowAttachShort')}</button>
  ) : only ? (
    // one machine: its icon with its reach's dot, and its name (as a SQLite Store's machine)
    <span className={css.machine} role="img" aria-label={`${only.name} (${kind(only.provider)}): ${only.words}`} title={`${only.name} · ${kind(only.provider)} · ${only.words}`}>
      <span className={css.icon}><MachineGlyph platform={only.provider} size={14} /><StatusDot className={css.iconDot} state={dotState(only.tone)} size={6} /></span>
      <span className={css.machineName}>{only.name}</span>
    </span>
  ) : (
    <ProviderIcons groups={providerGroups(members)} glyph={(p) => <MachineGlyph platform={p} size={14} />}
      label={members.map((m) => `${m.name} (${kind(m.provider)}): ${m.words}`).join(', ')} />
  )
  const cells = (
    <>
      <CountCell n={sum.projects} words={projects} />
      <span className={css.cell} data-cell="machine">{machines}</span>
      <span className={css.cell} data-cell="size">{s.size ? bytes(s.size.bytes) : '—'}</span>
      <span className={css.cell} data-cell="address">
        {hostFailed ? (
          <span className={css.hostFailed} title={address ?? undefined}>
            <ReachWord status={sum.host} t={t} bare compact />
            <button type="button" className={css.link} onClick={(e) => { stop(e); on.editConnection() }}>{t('pgEditConnectionShort')}</button>
          </span>
        ) : address ? (
          // the database's name, never a cut address: the address is its tip (design spec 2026-12-11)
          <span className={css.address}>
            <span className={css.dbName} title={address}>{s.postgresql?.database || address}</span>
            <CopyAddress text={s.postgresql?.url ?? address} t={t} />
          </span>
        ) : <span className={css.muted}>{t('rowNoAddress')}</span>}
      </span>
    </>
  )
  return (
    <li className={clsx(css.row, props.arrived && arrivedClass)} data-store={s.name} data-kind="postgresql" data-host={sum.host.key}>
      <Head s={s} t={t} cells={cells} onOpen={() => props.onOpenStore(s.name)}
        icon={<StoreIcon kind="postgresql" tone={sum.host.tone} label={hostTip} flip={`store:${s.name}`} />}
        menu={<StoreMenu store={s} on={on} t={t} onOpen={() => props.onOpenStore(s.name)} />} />
    </li>
  )
}

/**
 * The machines attached to a PostgreSQL Store, one row each: its mark, name,
 * provider, the running Sandboxes' count, its reach, then × (detach; kept
 * disabled with why while Sandboxes of the Store run there). `cap` rows, then
 * `+N →`. On a narrow column the reach goes under the name.
 */
export function RunsOnList({ s, view, t, on, checking, sandboxes, cap, onMore }: {
  s: StoreRow, view: Pick<StorageView, 'machines'>, t: StorageT, on: StoreActions, checking?: ReadonlySet<string> | undefined
  sandboxes?: Sandboxes | undefined, cap?: number | undefined, onMore?: (() => void) | undefined
}): ReactNode {
  const mc = useMachinesMaybe()
  const rows = s.attached ?? []
  if (!rows.length) return <p className={css.none}>{t('rowNoMachinesBody')}</p>
  const { shown, more } = cap ? capped(rows, cap) : { shown: rows, more: 0 }
  return (
    <>
      <ul className={css.items}>
        {shown.map((a) => {
          const record = view.machines.find((m) => m.name === a.machine)
          const status = reachStatus(a.reach, { checking: checking?.has(a.machine), machine: record ? { state: record.state, reason: record.reason ?? null } : null })
          const boxes = (sandboxes ?? []).filter((b) => b.machine === a.machine && sandboxStores(b).includes(s.name)).length
          const provider = mc?.kind(record?.platform ?? '') ?? record?.platform ?? ''
          const beside = providerBeside(a.machine, provider)
          const busy = boxes ? detachBlocked(boxes, a.machine, t) : null
          return (
            <li key={a.machine} className={clsx(css.item, css.machineItem)} data-machine={a.machine}>
              <span className={css.itemMark}><MachineGlyph platform={record?.platform ?? ''} size={14} /></span>
              <button type="button" className={clsx(css.linkPlain, css.itemName)} title={provider ? `${a.machine} · ${provider}` : a.machine} onClick={() => on.openMachine(a.machine)}>{a.machine}</button>
              <span className={css.itemMeta}>{beside}</span>
              <span className={css.itemEnd}>
                {boxes ? <span className={css.boxes} title={busy ?? undefined} aria-label={t(boxes === 1 ? 'pgSandboxOne' : 'pgSandboxes', { n: boxes })}><SandboxGlyph size={12} />{boxes}</span> : null}
                <ReachWord status={status} t={t} machine={a.machine} onEdit={on.editConnection} onStart={() => on.startMachine(a.machine)} onUpdate={() => on.openMachine(a.machine)} />
              </span>
              <button type="button" className={css.detach} disabled={!!busy} aria-label={t('rowDetach', { machine: a.machine })} title={busy ?? t('rowDetach', { machine: a.machine })} onClick={() => on.detach(a.machine)}>
                <IconCloseOutlineRegular size={11} />
              </button>
            </li>
          )
        })}
      </ul>
      {more && onMore ? <button type="button" className={css.link} onClick={onMore}>{t(more === 1 ? 'rowMoreMachinesOne' : 'rowMoreMachines', { n: more })}</button> : null}
    </>
  )
}

// ---------- projects (both kinds) ----------




// ---------- SQLite ----------

function SqliteRow(props: RowProps): ReactNode {
  const { s, t, view, now } = props
  const on = props.actionsFor(s)
  const mc = useMachinesMaybe()
  const job = cardJob(props.jobs, s.name, props.dismissed, now)
  const running = !!job && !job.ended
  const machine = view.machines.find((m) => m.name === s.machine)
  const state = sqliteState(s, machine?.state, job)
  const projects = s.projectsCount ?? s.projects.length
  const tt = t as Translate
  const place = s.machine ?? '?'
  const tone = sqliteTone(state)
  const provider = mc?.kind(machine?.platform ?? '') ?? machine?.platform ?? ''
  // a busy row names what runs ("Backing up", "Restoring"); its tip says what still works
  const opNow = state === 'busy' ? busyOp(s, job) : null
  const stateWord = opNow ? busyWords(opNow, t) : t(state === 'ready' ? 'rowSqliteReady' : state === 'busy' ? 'rowSqliteBusy' : state === 'stopped' ? 'stMachineStopped' : 'rowSqliteAttention')
  const machineCell = (
    <span className={css.machine} title={provider ? `${place} · ${provider}${state === 'stopped' ? ` · ${stateWord}` : ''}` : place}>
      <MachineGlyph platform={machine?.platform ?? ''} size={14} />
      <button type="button" className={clsx(css.linkPlain, css.machineName, state === 'stopped' && css.muted)} aria-label={t('openMachine', { machine: place })}
        onClick={(e) => { stop(e); if (s.machine) on.openMachine(s.machine) }}>{place}</button>
      {state === 'stopped' ? <button type="button" className={css.link} aria-label={t('startMachine', { machine: place })} onClick={(e) => { stop(e); on.start() }}>{t('rowStart')}</button> : null}
    </span>
  )
  const count = <CountCell n={projects} words={t(projects === 1 ? 'msProjectOne' : 'msProjectCount', { n: projects })} />
  const cells = running && job ? (
    <>
      {count}
      <span className={clsx(css.cell, css.job)} data-cell="job" onClick={stop}><JobLine job={job} t={t} onStop={on.stopJob ? () => on.stopJob!(job) : undefined} /></span>
    </>
  ) : (
    <>
      {count}
      <span className={css.cell} data-cell="machine">{machineCell}</span>
      <span className={clsx(css.cell, css.cellNum)} data-cell="size" title={s.size?.stale && s.size.seen ? t('rowLastRead', { when: ago(s.size.seen, now, tt) }) : t('rowStoreSizeTip')}>
        {s.size ? bytes(s.size.bytes) : t('sizeUnavailable')}
      </span>
      <span className={css.cell} data-cell="details" aria-hidden="true" />
    </>
  )
  return (
    <li className={clsx(css.row, props.arrived && arrivedClass)} data-store={s.name} data-kind="sqlite" data-state={state}>
      <Head s={s} t={t} cells={cells} onOpen={() => props.onOpenStore(s.name)}
        icon={<StoreIcon kind="sqlite" tone={tone} label={stateWord} flip={`store:${s.name}`} />}
        menu={<StoreMenu store={s} on={on} t={t} runningJob={running} onOpen={() => props.onOpenStore(s.name)} />} />
    </li>
  )
}
