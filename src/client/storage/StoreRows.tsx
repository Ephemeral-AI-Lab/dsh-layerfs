/**
 * Home › Stores (docs/specs/store-home-rows.md): the SQLite | PostgreSQL
 * switch (remembered per viewer) and that kind's table, with its column
 * headings. A row is one line, as on the Machines board: the Store's icon and
 * name (opens the Store page), the kind's cells, the Store's ⋯ menu; at a
 * narrow width the cells go under the name. Pressing a row opens the Store's
 * Peek in the page's right dock (ui/Peek.tsx), one at a time.
 * Glyphs keep their brand colours; a state dot sits on a glyph's corner.
 *
 *   SQLite row      projects · its one machine (or the running operation) ·
 *                   size · backups (one icon per bucket provider, with a
 *                   count and the worst result's dot; the newest backup, or
 *                   failures); the machine's name opens it. Its Peek: Projects,
 *                   Size, Lives on, Last backup; Projects (Add) and Backups
 *                   (Add bucket; Back up per bucket); Back up, Add project.
 *   PostgreSQL row  projects · machines (one icon per provider, with a count
 *                   and the worst reach's dot; Attach when none) · address
 *                   (or the host's failure and Edit connection…). Its Peek:
 *                   Projects, Machines, Address, host reach; Projects (Add)
 *                   and Machines (reach, detach ×); Check, Attach machine.
 *
 * The pieces ReachWord, CopyAddress and RunsOnList are shared with the
 * PostgreSQL Store page and the machine page's Stores tab. The numbers come
 * from store-rows.ts.
 */
import { createPortal } from 'react-dom'
import { sandboxProjects, sandboxStores } from '../machines/model.ts'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Button, IconArchiveOutlineRegular, IconCloseOutlineRegular, IconCopyOutlineRegular, IconPlusOutlineRegular, IconRefreshOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import clsx from 'clsx'
import { StatusDot } from '../ui/StatusDot.tsx'
import { enc, type LayerfsApi } from '../api.ts'
import { ago, bytes, when } from '../files/format.ts'
import type { Translate } from '../files/types.ts'
import { useMachinesMaybe } from '../machines/context.tsx'
import { MachineGlyph, SandboxGlyph } from '../machines/icons.tsx'
import mcss from '../machines/machines.module.css'
import { LayerfsGlyph } from '../overview/glyph.tsx'
import { useQuery } from '../ui/use-query.ts'
import { resolvePeek, usePeekMemory } from '../ui/peek-memory.ts'
import { useUserFlip } from '../ui/user-flip.ts'
import { BucketMark, providerWords } from './BucketPage.tsx'
import { JobLine } from './HomeCards.tsx'
import type { StorageT } from './locale.ts'
import { canAddProject, canUpgrade, cardJob, compactWaitsFor, formatChip, formatTip, formatWords, storeWaitsFor } from './model.ts'
import { Peek, PeekChip, PeekFacts, PeekItem, PeekItems, PeekLink, PeekNote, PeekSection, PeekStats, StateChip, type PeekFact, type PeekTone } from '../ui/index.tsx'
import { sandboxRuns } from '../machines/stats.ts'
import { dateOnly } from '../ui/locale-sync.ts'
import { StoreGlyph } from './parts.tsx'
import { StoreMenu, type StoreActions } from './StoreCard.tsx'
import { runningByProject, type StoreProjectsView } from './store-page.ts'
import {
  backupSummary, capped, dotState, LIST_ROWS, linkFailed, pgAddress, pgSummary, providerBeside, providerGroups, reachStatus,
  REACH_LABEL, sqliteState, sqliteTone, type GroupMember, type ProviderGroupOf, type ReachStatus,
} from './store-rows.ts'
import { HOME_SCOPE, readStoreKind, writeStoreKind } from './tabs.ts'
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
  onOpenBucket?: ((name: string) => void) | undefined
  onNewStore: () => void
  onConnect: () => void
}

export function StoreRows(props: StoreRowsProps): ReactNode {
  const { t } = props
  const sqlite = props.stores.filter((s) => s.kind === 'sqlite')
  const pg = props.stores.filter((s) => s.kind === 'postgresql')
  const [kind, setKindState] = useState<Kind>(() => readStoreKind(HOME_SCOPE) ?? (sqlite.length || !pg.length ? 'sqlite' : 'postgresql'))
  const setKind = (k: Kind) => { setKindState(k); writeStoreKind(HOME_SCOPE, k) }
  // the Store in the page's Peek (one at a time, of the kind shown)
  const shown = kind === 'sqlite' ? sqlite : pg
  const mem = usePeekMemory('home/stores')
  const peek = resolvePeek(mem, shown.map((s) => s.name))
  const setPeek = mem.set
  const toggle = (name: string) => setPeek(peek === name ? null : name)
  const peeked = peek === null ? undefined : shown.find((s) => s.name === peek)
  const move = (delta: number) => {
    const at = shown.findIndex((s) => s.name === peek)
    const next = shown[(at + delta + shown.length) % shown.length]
    if (next) setPeek(next.name)
  }
  // the PostgreSQL Stores being checked now: their rows say `checking`
  const [checking, setChecking] = useState<ReadonlySet<string>>(() => new Set())
  const mark = (names: readonly string[], on: boolean) => setChecking((prev) => { const next = new Set(prev); for (const n of names) { if (on) next.add(n); else next.delete(n) } return next })
  const check = (s: StoreRow): Promise<PgCheck | null> => {
    mark([s.name], true)
    return Promise.resolve(props.actionsFor(s).check()).finally(() => mark([s.name], false))
  }
  const [checkingAll, setCheckingAll] = useState(false)
  const checkAll = () => {
    if (checkingAll || !pg.length) return
    setCheckingAll(true)
    void Promise.all(pg.map((s) => check(s).then((c) => (c ? { store: s.name, host: c.host } : null), () => null))).then((checks) => {
      // the first Store whose host check just failed opens in the Peek
      const failed = checks.find((c): c is { store: string, host: PgCheck['host'] } => !!c && !!c.host && !c.host.ok)
      if (failed) setPeek(failed.store)
    }).finally(() => setCheckingAll(false))
  }
  // rows move only after the user's add or delete (ui/user-flip.ts): the keys are every Store, so the kind tabs alone never move them
  const panel = useRef<HTMLElement>(null)
  const flip = useUserFlip(panel, props.stores.map((s) => s.name), { attr: 'data-store' })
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
  const tiles: { kind: Kind, count: number }[] = [{ kind: 'sqlite', count: sqlite.length }, { kind: 'postgresql', count: pg.length }]
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    const next = kind === 'sqlite' ? 'postgresql' : 'sqlite'
    setKind(next)
    document.getElementById(`lfs-rows-${next}`)?.focus()
  }
  return (
    <div className={css.stack} data-store-rows={kind}>
      {props.actionHost ? createPortal(actions, props.actionHost) : <span className={css.barActions}>{actions}</span>}
      <div className={css.kindBar}>
        <div className={css.tiles} role="tablist" aria-label={t('msKindLabel')} onKeyDown={onKey}>
          {tiles.map((tile) => (
            <button key={tile.kind} id={`lfs-rows-${tile.kind}`} type="button" role="tab" className={css.tile} aria-selected={kind === tile.kind}
              tabIndex={kind === tile.kind ? 0 : -1} aria-controls="lfs-rows-panel" onClick={() => setKind(tile.kind)} data-store-kind={tile.kind}>
              <StoreGlyph kind={tile.kind} size={14} />
              <span>{t(tile.kind)}</span>
              <span className={css.count}>{tile.count}</span>
            </button>
          ))}
        </div>
        {kind === 'postgresql' && pg.length ? (
          <span className={css.kindAside}>
            <button type="button" className={css.link} disabled={checkingAll} onClick={checkAll}>
              {checkingAll ? <StatusDot state="ongoing" size={11} /> : <IconRefreshOutlineRegular size={12} />}{t('rowsCheckAll')}
            </button>
          </span>
        ) : null}
      </div>
      <section ref={panel} id="lfs-rows-panel" className={css.panelWrap} role="tabpanel" aria-labelledby={`lfs-rows-${kind}`}>
        {kind === 'sqlite' ? (
          <KindTable kind="sqlite" t={t} count={sqlite.length} empty={t('hsSqliteEmpty')}
            columns={[t('colName'), t('colProjects'), t('colMachine'), t('colSize'), t('colBackups')]}>
            {sqlite.map((s) => <SqliteRow key={s.name} {...props} actionsFor={actionsFor} s={s} open={peek === s.name} onToggle={() => toggle(s.name)} />)}
          </KindTable>
        ) : (
          <KindTable kind="postgresql" t={t} count={pg.length} empty={t('hsPgEmpty')}
            columns={[t('colName'), t('colProjects'), t('colMachine'), t('colAddress')]}>
            {pg.map((s) => <PgRow key={s.name} {...props} actionsFor={actionsFor} s={s} open={peek === s.name} onToggle={() => toggle(s.name)} checking={checking.has(s.name)} onCheck={() => { void check(s) }} />)}
          </KindTable>
        )}
      </section>
      {peeked ? (
        <StorePeek key={peeked.name} {...props} actionsFor={actionsFor} s={peeked} checking={checking.has(peeked.name)} onCheck={() => { void check(peeked) }}
          onClose={() => setPeek(null)} onMove={shown.length > 1 ? move : undefined} />
      ) : null}
    </div>
  )
}

/** One kind's table: the column headings and the rows, or a line saying there are none. */
function KindTable({ kind, t, count, empty, columns, children }: {
  kind: Kind, t: StorageT, count: number, empty: string, columns: string[], children: ReactNode
}): ReactNode {
  if (!count) return <p className={css.empty}>{empty}</p>
  return (
    <div className={css.list} data-kind={kind}>
      <div className={css.cols} data-kind={kind} aria-hidden="true">
        {columns.map((c, i) => <span key={c} className={css.col} data-col={i}>{c}</span>)}
        <span />
      </div>
      <ul className={css.rows} aria-label={t(kind)}>{children}</ul>
    </div>
  )
}

/** `open`: its Peek is open; `onToggle` opens or closes it. */
interface RowProps extends StoreRowsProps { s: StoreRow, open: boolean, onToggle: () => void }

/**
 * A row's head, one line, as on the Machines board: the Store's icon with its
 * dot and its name (opens the Store page), the kind's cells, then the
 * Store's ⋯ menu. Pressing the head opens the Store's Peek; a cell's own
 * links and buttons stop there.
 */
function Head({ s, open, onToggle, icon, cells, menu, onOpen, t }: {
  s: StoreRow, open: boolean, onToggle: () => void, icon: ReactNode, cells: ReactNode, menu: ReactNode, onOpen: () => void, t: StorageT
}): ReactNode {
  const chip = formatChip(s.format, t)
  return (
    <div className={css.head} data-kind={s.kind} onClick={onToggle} data-peeked={open || undefined} aria-selected={open} role="row" tabIndex={0}
      title={t('pkShow', { name: s.name })}
      onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); onToggle() } }}>
      <span className={css.main}>
        {icon}
        <button type="button" className={clsx(css.linkPlain, css.name)} data-flip-open={`store:${s.name}`} title={t('openStore', { name: s.name })} onClick={(e) => { stop(e); onOpen() }}>{s.name}</button>
        {/* its format (`--with format`, #804): Outdated or Newer format, "Format 2 · latest 3" as the tip */}
        {chip ? <span data-store-format={s.format?.status}><StateChip tone={chip.tone} label={chip.label} dot title={formatTip(s.format, t) ?? undefined} /></span> : null}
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
      <span className={css.storeDot}>{tone === 'ongoing' ? <StatusDot state="ongoing" size={9} /> : <StatusDot state={dotState(tone)} size={7} />}</span>
    </span>
  )
}

/** A line's glyph, with its state's dot on the corner (none when `quiet` and fine). */
function LineGlyph({ glyph, tone, quiet }: { glyph: ReactNode, tone: ReachStatus['tone'], quiet?: boolean }): ReactNode {
  return (
    <span className={clsx(mcss.lineIcon, css.lineGlyph)} aria-hidden="true">
      {glyph}
      {quiet && (tone === 'ok' || tone === 'idle') ? null : tone === 'ongoing' ? <StatusDot className={css.iconDot} state="ongoing" size={8} /> : <StatusDot className={css.iconDot} state={dotState(tone)} size={6} />}
    </span>
  )
}

/** An unfolded row's section head, as on the Machines board: title, count (and `meta`), then its actions at the end. */
function PaneHead({ title, count, meta, children }: { title: string, count?: number | undefined, meta?: string | null | undefined, children?: ReactNode }): ReactNode {
  return (
    <header className={mcss.columnHead}>
      <h3 className={mcss.columnTitle}>{title}</h3>
      {count !== undefined ? <span className={mcss.columnCount}>{count}</span> : null}
      {meta ? <span className={mcss.columnCount}>{meta}</span> : null}
      <span className={mcss.columnSpacer} />
      {children}
    </header>
  )
}

const plusSmall = <IconPlusOutlineRegular size={11} />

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
  return <span className={css.dotSlot}><StatusDot state={dotState(tone)} size={8} label={label} /></span>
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
  const { s, t, view, open, onToggle, now } = props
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
      <span className={css.cell} data-cell="address">
        {hostFailed ? (
          <span className={css.hostFailed} title={address ?? undefined}>
            <ReachWord status={sum.host} t={t} bare compact />
            <button type="button" className={css.link} onClick={(e) => { stop(e); on.editConnection() }}>{t('pgEditConnectionShort')}</button>
          </span>
        ) : address ? (
          <span className={css.address}>
            <span className={css.mono} title={address}>{address}</span>
            <CopyAddress text={s.postgresql?.url ?? address} t={t} />
          </span>
        ) : <span className={css.muted}>{t('rowNoAddress')}</span>}
      </span>
    </>
  )
  return (
    <li className={css.row} data-store={s.name} data-kind="postgresql" data-host={sum.host.key}>
      <Head s={s} open={open} onToggle={onToggle} t={t} cells={cells} onOpen={() => props.onOpenStore(s.name)}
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
          const busy = boxes ? t('rowDetachBusy', { n: boxes, machine: a.machine }) : null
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
      {more && onMore ? <button type="button" className={css.link} onClick={onMore}>{t('rowMoreMachines', { n: more })}</button> : null}
    </>
  )
}

// ---------- projects (both kinds) ----------

/**
 * A Store's projects in its Peek: the name (opens the project), the
 * Sandboxes running it, and its packed size ("no commits yet", or "No
 * commits since Init" for a project holding only its Init), largest first.
 * LIST_ROWS lines, then "+N more" (the Store page). `stale`: the host cannot
 * reach the database, so the list is greyed and a note says when LayerFS
 * last read the Store (`observed_at`).
 */
function PeekProjects({ api, s, t, now, sandboxes, onOpenProject, onOpenStore, stale, action }: {
  api: LayerfsApi, s: StoreRow, t: StorageT, now: number, sandboxes?: Sandboxes | undefined
  onOpenProject: (key: string) => void, onOpenStore: (name: string) => void, stale?: boolean, action?: ReactNode
}): ReactNode {
  const q = useQuery(() => api.call<StoreProjectsView>('GET', `/api/stores/${enc(s.name)}/projects`), [api, s.name],
    { refresh: [s.projects.length, s.size?.bytes], cache: `store-projects:${s.name}` })
  const running = runningByProject(s.name, (sandboxes ?? []).flatMap((b) => sandboxProjects(b).map((project) => ({ project, state: b.state, live: b.live }))))
  const rows = (q.data?.projects ?? s.projects.map((name) => ({ name, totals: null, last: null }) as never)).map((p: StoreProjectsView['projects'][number]) => ({
    name: p.name, bytes: p.totals ? p.totals.stored : null,
    // no commit at all; a project with its Init publication only says so
    empty: !!p.totals && !p.last && !p.totals.publications, initOnly: !!p.totals && !p.last && !!p.totals.publications,
    boxes: running.get(p.name) ?? 0,
  })).sort((a, b) => (b.bytes ?? -1) - (a.bytes ?? -1) || a.name.localeCompare(b.name))
  const { shown, more } = capped(rows, LIST_ROWS)
  const tt = t as Translate
  return (
    <PeekSection title={t('tabProjects')} count={s.projectsCount ?? rows.length} action={action} data={{ 'data-peek-list': 'projects', 'data-stale': stale ? '' : undefined }}
      empty={q.error && !q.data ? t('rowProjectsUnread') : action ? t('rowProjectsEmpty') : t('msNoProjects')}
      more={more ? <PeekLink onClick={() => onOpenStore(s.name)}>{t('pkMore', { n: more })}</PeekLink> : null}>
      {stale ? <PeekNote tone="neutral">{s.observedAt ? t('rowLastRead', { when: ago(s.observedAt, now, tt) }) : t('rowLastReadPlain')}</PeekNote> : null}
      {shown.length ? (
        <PeekItems>
          {shown.map((r) => (
            <PeekItem key={r.name} icon={<LayerfsGlyph size={14} />} name={r.name} title={r.name} onClick={() => onOpenProject(`${s.name}/${r.name}`)}
              end={(
                <>
                  {r.boxes ? <span className={css.boxes} title={t(r.boxes === 1 ? 'pgSandboxOne' : 'pgSandboxes', { n: r.boxes })}><SandboxGlyph size={12} />{r.boxes}</span> : null}
                  <span>{r.bytes === null ? (q.loading || !q.data ? '…' : '—') : r.empty ? t('rowNoCommits') : r.initOnly ? t('spNoCommits') : bytes(r.bytes)}</span>
                </>
              )} />
          ))}
        </PeekItems>
      ) : null}
    </PeekSection>
  )
}

/** A status tone as a Peek tone. */
const peekTone = (tone: ReachStatus['tone']): PeekTone => (tone === 'ok' ? 'success' : tone === 'ongoing' ? 'accent' : tone === 'idle' ? 'neutral' : tone)
const upper = (w: string) => w.charAt(0).toUpperCase() + w.slice(1)

/**
 * A Store's Peek (ui/Peek.tsx). SQLite: Projects, Size, Lives on and Last
 * backup as tiles; its Projects (Add) and Backups (Add bucket; Back up per
 * bucket); Back up, Add project, Open →. PostgreSQL: Projects, Machines,
 * Address and the host's reach; its Projects (Add) and Machines (reach and
 * its fix, detach ×); Check, Attach machine, Open →.
 */
export function StorePeek(props: StoreRowsProps & { s: StoreRow, checking: boolean, onCheck: () => void, onClose: () => void, onMove?: ((delta: number) => void) | undefined }): ReactNode {
  const { s, t, view, now } = props
  const on = props.actionsFor(s)
  const mc = useMachinesMaybe()
  const tt = t as Translate
  const job = cardJob(props.jobs, s.name, props.dismissed, now)
  const running = !!job && !job.ended
  const projects = s.projectsCount ?? s.projects.length
  const chip = formatChip(s.format, t)
  const add = (enabled: boolean) => (enabled ? <PeekLink icon={plusSmall} onClick={on.addProject}>{t('pkAdd')}</PeekLink> : null)
  const openStore = { label: t('ovOpen'), onClick: () => props.onOpenStore(s.name) }
  const common = {
    label: s.name, title: s.name, mono: true, closeLabel: t('close'), resizeLabel: t('pkResize'), onClose: props.onClose, onMove: props.onMove, focusKey: s.name,
    data: { 'data-store-peek': s.name } as Record<`data-${string}`, string>, open: openStore,
  }
  const users = (props.sandboxes ?? []).filter((b) => sandboxStores(b).includes(s.name))
  const usersRunning = users.filter(sandboxRuns).length
  const format = formatWords(s.format, t)
  const created: PeekFact | null = s.created
    ? { label: t('factCreated'), value: dateOnly(s.created, { year: 'numeric', month: 'short', day: 'numeric' }), aside: ago(s.created, now, tt), title: when(s.created) }
    : null
  // Upgrade… goes with the Store's format (#804): offered only when its format or fix names store upgrade, never while a job holds it
  const upgradable = !!on.upgrade && canUpgrade(s, { upgrade: true })
  const upgradeBlocked = running || s.job ? t('storeNeedsOpFinish') : null
  const formatFact: PeekFact | null = format ? {
    label: t('factFormat'), value: format, title: formatTip(s.format, t) ?? undefined,
    aside: upgradable ? <button type="button" className={css.link} disabled={upgradeBlocked !== null} title={upgradeBlocked ?? undefined} onClick={on.upgrade} data-store-upgrade-fact={s.name}>{t('upgradeStore')}</button> : undefined,
  } : null
  const upgradeButton = upgradable
    ? <Button variant="outline" size="sm" disabled={upgradeBlocked !== null} title={upgradeBlocked ?? undefined} onClick={on.upgrade} data-store-upgrade={s.name}>{t('upgradeStore')}</Button>
    : null
  const usedBy: PeekFact = {
    label: t('ptSandboxes'), value: users.length ? t('pkUsedBy', { n: users.length }) : t('pkUsedByNone'),
    aside: usersRunning ? t('spRunningN', { n: String(usersRunning) }) : undefined,
  }
  // Compact… (it confirms first): LayerFS compacts the Store where it lives; the button says why it waits
  const compactBlocked = compactWaitsFor(s, t, running)
  const compactButton = (
    <Button variant="outline" size="sm" icon={<IconArchiveOutlineRegular size={13} />} disabled={compactBlocked !== null} title={compactBlocked ?? t('compactTip')}
      onClick={on.compact} data-store-compact={s.name}>{t('compactStore')}</Button>
  )
  const formatChipNode = chip ? <span data-store-format={s.format?.status}><StateChip tone={chip.tone} label={chip.label} dot title={formatTip(s.format, t) ?? undefined} /></span> : null
  if (s.kind === 'postgresql') {
    const checkingSides = new Set(props.checking ? ['host', ...(s.attached ?? []).map((a) => a.machine)] : [])
    const sum = pgSummary(s, view, checkingSides)
    const hostFailed = sum.host.tone === 'danger'
    const address = pgAddress(s)
    const rows = s.attached ?? []
    const pg = s.postgresql ?? null
    return (
      <Peek {...common} icon={<StoreGlyph kind="postgresql" size={20} />} iconTone={hostFailed ? 'danger' : upgradable ? 'warning' : 'accent'}
        state={<><PeekChip tone={peekTone(sum.host.tone)} label={upper(t(REACH_LABEL[sum.host.key]))} dot title={sum.host.detail ?? undefined} />{formatChipNode}</>}
        sub={address ? <span className={css.mono} title={address}>{address}</span> : t('rowNoAddress')}
        actions={(
          <>
            <Button variant="primary" size="sm" icon={props.checking ? <StatusDot state="ongoing" size={11} /> : <IconRefreshOutlineRegular size={13} />} disabled={props.checking} onClick={props.onCheck}>
              {props.checking ? t('stChecking') : t('pgCheck')}
            </Button>
            <Button variant="outline" size="sm" icon={<IconPlusOutlineRegular size={13} />} onClick={on.attach}>{t('rowAttachMachine')}</Button>
            {upgradeButton}
            {compactButton}
            {address ? <CopyAddress text={s.postgresql?.url ?? address} t={t} /> : null}
          </>
        )}>
        {hostFailed ? (
          <PeekNote tone="danger">
            <ReachWord status={sum.host} t={t} bare compact />
            {' · '}<button type="button" className={css.link} onClick={on.editConnection}>{t('pgEditConnectionShort')}</button>
          </PeekNote>
        ) : null}
        <PeekStats items={[
          { label: t('tabProjects'), value: projects.toLocaleString() },
          { label: t('ovMachines'), value: rows.length.toLocaleString() },
          { label: t('ptSandboxes'), value: users.length.toLocaleString() },
          { label: t('pkChecked'), value: pg?.host?.at ? ago(pg.host.at, now, tt) : t('pkNever'), title: pg?.host?.at ? when(pg.host.at) : undefined, tone: pg?.host?.at ? undefined : 'neutral' },
        ]} />
        <PeekSection title={t('pkDetails')} data={{ 'data-peek-list': 'details' }}>
          <PeekFacts items={[
            pg?.server ? { label: t('factServer'), value: pg.server, mono: true, title: pg.host?.version ?? undefined, aside: pg.host?.latencyMs != null && pg.host.latencyMs >= 1 ? `${Math.round(pg.host.latencyMs)} ms` : undefined } : null,
            pg?.database ? { label: t('pgDatabase'), value: pg.database, mono: true } : null,
            pg?.user ? { label: t('pgUser'), value: pg.user, mono: true } : null,
            pg && pg.passwordSaved !== null ? {
              label: t('pgPasswordValue'), value: upper(pg.passwordSaved ? t('pgPasswordSaved') : t('pgPasswordNotSaved')),
              aside: pg.passwordChangedAt ? t('pgPasswordChanged', { when: ago(pg.passwordChangedAt, now, tt) }) : undefined,
            } : null,
            pg ? { label: t('pkCommitMode'), value: pg.synchronousCommit ? `synchronous_commit = ${pg.synchronousCommit}` : t('pkCommitDefault'), mono: !!pg.synchronousCommit } : null,
            formatFact,
            created,
          ]} />
        </PeekSection>
        <PeekProjects {...props} stale={hostFailed} action={add(canAddProject(s))} />
        <PeekSection title={t('ovMachines')} count={rows.length} data={{ 'data-peek-list': 'machines' }}
          action={<PeekLink icon={plusSmall} onClick={on.attach}>{t('pkAttach')}</PeekLink>} empty={t('rowNoMachinesBody')}>
          {rows.length ? (
            <PeekItems>
              {rows.map((a) => {
                const record = view.machines.find((m) => m.name === a.machine)
                const status = reachStatus(a.reach, { checking: checkingSides.has(a.machine), machine: record ? { state: record.state, reason: record.reason ?? null } : null })
                const boxes = (props.sandboxes ?? []).filter((b) => b.machine === a.machine && sandboxStores(b).includes(s.name)).length
                const provider = mc?.kind(record?.platform ?? '') ?? record?.platform ?? ''
                const busy = boxes ? t('rowDetachBusy', { n: boxes, machine: a.machine }) : null
                return (
                  <PeekItem key={a.machine} icon={<MachineGlyph platform={record?.platform ?? ''} size={14} />} name={a.machine} meta={providerBeside(a.machine, provider)}
                    title={provider ? `${a.machine} · ${provider}` : a.machine} onClick={() => on.openMachine(a.machine)} data={{ 'data-machine': a.machine }}
                    end={(
                      <>
                        {boxes ? <span className={css.boxes} title={busy ?? undefined}><SandboxGlyph size={12} />{boxes}</span> : null}
                        <ReachWord status={status} t={t} machine={a.machine} compact />
                      </>
                    )}
                    trailing={(
                      <button type="button" className={css.detach} disabled={!!busy} aria-label={t('rowDetach', { machine: a.machine })} title={busy ?? t('rowDetach', { machine: a.machine })} onClick={() => on.detach(a.machine)}>
                        <IconCloseOutlineRegular size={11} />
                      </button>
                    )} />
                )
              })}
            </PeekItems>
          ) : null}
        </PeekSection>
      </Peek>
    )
  }
  const machine = view.machines.find((m) => m.name === s.machine)
  const state = sqliteState(s, machine?.state, job)
  const stateWord = t(state === 'ready' ? 'rowSqliteReady' : state === 'busy' ? 'rowSqliteBusy' : state === 'stopped' ? 'stMachineStopped' : 'rowSqliteAttention')
  const backups = backupSummary(s, view.buckets)
  const moveReason = storeWaitsFor(s, t, running)
  const buckets = [...new Set(s.links.map((l) => l.bucket))]
  return (
    <Peek {...common} icon={<StoreGlyph kind="sqlite" size={20} />} iconTone={state === 'attention' ? 'danger' : upgradable ? 'warning' : state === 'stopped' ? undefined : 'accent'}
      state={<><PeekChip tone={peekTone(sqliteTone(state))} label={upper(stateWord)} dot />{formatChipNode}</>}
      sub={<><MachineGlyph platform={machine?.platform ?? ''} size={12} /><span>{s.machine ?? '?'}</span><span>· {t('sqlite')}</span></>}
      actions={(
        <>
          <Button variant="primary" size="sm" icon={<IconPlusOutlineRegular size={13} />} onClick={on.backup}>{t('addBucket')}</Button>
          {canAddProject(s) && !running ? <Button variant="outline" size="sm" icon={<IconPlusOutlineRegular size={13} />} onClick={on.addProject}>{t('addProject')}</Button> : null}
          {upgradeButton}
          {compactButton}
        </>
      )}>
      {running && job ? <div className={css.peekJob}><JobLine job={job} t={t} /></div> : null}
      {state === 'stopped' && s.machine ? (
        <PeekNote tone="warning">
          {upper(stateWord)}{' · '}<button type="button" className={css.link} aria-label={t('startMachine', { machine: s.machine })} onClick={on.start}>{t('rowStart')}</button>
        </PeekNote>
      ) : null}
      <PeekStats items={[
        { label: t('tabProjects'), value: projects.toLocaleString() },
        { label: t('colSize'), value: s.size ? bytes(s.size.bytes) : t('sizeUnavailable'), title: s.size?.stale && s.size.seen ? t('rowLastRead', { when: ago(s.size.seen, now, tt) }) : t('rowStoreSizeTip') },
        { label: t('pkLivesOn'), value: s.machine ?? '—' },
        backups.failed
          ? { label: t('pkLastBackup'), value: t('rowBackupsFailed', { n: backups.failed }), tone: 'danger' }
          : { label: t('pkLastBackup'), value: backups.last ? ago(backups.last, now, tt) : t('pkNever'), tone: backups.last ? undefined : 'neutral' },
      ]} />
      <PeekSection title={t('pkDetails')} data={{ 'data-peek-list': 'details' }}>
        <PeekFacts items={[
          s.machine ? {
            label: t('ptMachine'), icon: <MachineGlyph platform={machine?.platform ?? ''} size={13} />, value: s.machine, onClick: () => on.openMachine(s.machine!),
            aside: mc?.kind(machine?.platform ?? '') ?? machine?.platform ?? undefined,
          } : null,
          formatFact,
          {
            label: t('pkBackedUpTo'), value: buckets[0] ?? t('pkNowhere'), title: buckets.join(', ') || undefined,
            icon: buckets[0] ? <BucketMark provider={view.buckets.find((b) => b.name === buckets[0])?.provider ?? null} size={13} /> : undefined,
            onClick: buckets[0] ? () => props.onOpenBucket?.(buckets[0]!) : undefined,
            aside: buckets.length > 1 ? `+${buckets.length - 1}` : undefined,
          },
          usedBy,
          created,
        ]} />
      </PeekSection>
      <PeekProjects {...props} action={add(canAddProject(s) && !running)} />
      <PeekSection title={t('backupsSection')} count={s.links.length} data={{ 'data-peek-list': 'backups' }}
        action={<PeekLink icon={plusSmall} onClick={on.backup}>{t('addBucket')}</PeekLink>} empty={t('rowNoBuckets')}>
        {s.links.length ? (
          <PeekItems>
            {s.links.map((l) => {
              const bucket = view.buckets.find((b) => b.name === l.bucket)
              const failed = linkFailed(l)
              const when = failed ? t('rowAttemptFailed') : l.last?.at ? ago(l.last.at, now, tt) : t('rowNeverBackedUp')
              return (
                <PeekItem key={`${l.bucket}/${l.file}`} icon={<BucketMark provider={bucket?.provider ?? null} size={14} />} name={l.bucket}
                  title={`${l.bucket}/${l.file}`} meta={<span className={css.lineState} data-tone={failed ? 'danger' : undefined}>{when}</span>}
                  trailing={<button type="button" className={css.link} disabled={!!moveReason} title={moveReason ?? undefined} onClick={() => on.backupTo(l)}>{t('rowBackUp')}</button>} />
              )
            })}
          </PeekItems>
        ) : null}
      </PeekSection>
    </Peek>
  )
}

// ---------- SQLite ----------

function SqliteRow(props: RowProps): ReactNode {
  const { s, t, view, now, open, onToggle } = props
  const on = props.actionsFor(s)
  const mc = useMachinesMaybe()
  const job = cardJob(props.jobs, s.name, props.dismissed, now)
  const running = !!job && !job.ended
  const machine = view.machines.find((m) => m.name === s.machine)
  const state = sqliteState(s, machine?.state, job)
  const backups = backupSummary(s, view.buckets)
  const projects = s.projectsCount ?? s.projects.length
  const tt = t as Translate
  const place = s.machine ?? '?'
  const tone = sqliteTone(state)
  const provider = mc?.kind(machine?.platform ?? '') ?? machine?.platform ?? ''
  const stateWord = t(state === 'ready' ? 'rowSqliteReady' : state === 'busy' ? 'rowSqliteBusy' : state === 'stopped' ? 'stMachineStopped' : 'rowSqliteAttention')
  const machineCell = (
    <span className={css.machine} title={provider ? `${place} · ${provider}${state === 'stopped' ? ` · ${stateWord}` : ''}` : place}>
      <MachineGlyph platform={machine?.platform ?? ''} size={14} />
      <button type="button" className={clsx(css.linkPlain, css.machineName, state === 'stopped' && css.muted)} aria-label={t('openMachine', { machine: place })}
        onClick={(e) => { stop(e); if (s.machine) on.openMachine(s.machine) }}>{place}</button>
      {state === 'stopped' ? <button type="button" className={css.link} aria-label={t('startMachine', { machine: place })} onClick={(e) => { stop(e); on.start() }}>{t('rowStart')}</button> : null}
    </span>
  )
  // each linked bucket: its provider, and whether its last backup failed, worked or never ran
  const members: GroupMember[] = s.links.map((l) => {
    const failed = linkFailed(l)
    return {
      name: l.bucket, provider: view.buckets.find((b) => b.name === l.bucket)?.provider ?? '',
      tone: failed ? 'danger' : l.last?.at ? 'ok' : 'idle',
      words: failed ? t('rowAttemptFailed') : l.last?.at ? ago(l.last.at, now, tt) : t('rowNeverBackedUp'),
    }
  })
  const backupCell = backups.buckets ? (
    <span className={css.backups}>
      <ProviderIcons groups={providerGroups(members)} glyph={(p) => <BucketMark provider={p || null} size={13} />}
        label={members.map((m) => `${m.name} (${providerWords(m.provider || null, t)}): ${m.words}`).join(', ')} />
      {backups.failed ? <span className={css.word} data-tone="danger">{t('rowBackupsFailed', { n: backups.failed })}</span>
        : <span className={css.when} title={backups.last ? t('rowLastBackup', { when: ago(backups.last, now, tt) }) : undefined}>{backups.last ? ago(backups.last, now, tt) : t('rowNeverBackedUp')}</span>}
    </span>
  ) : <span className={css.muted}>{t('rowNotBackedUp')}</span>
  const count = <CountCell n={projects} words={t(projects === 1 ? 'msProjectOne' : 'msProjectCount', { n: projects })} />
  const cells = running && job ? (
    <>
      {count}
      <span className={clsx(css.cell, css.job)} data-cell="job" onClick={stop}><JobLine job={job} t={t} /></span>
    </>
  ) : (
    <>
      {count}
      <span className={css.cell} data-cell="machine">{machineCell}</span>
      <span className={clsx(css.cell, css.cellNum)} data-cell="size" title={s.size?.stale && s.size.seen ? t('rowLastRead', { when: ago(s.size.seen, now, tt) }) : t('rowStoreSizeTip')}>
        {s.size ? bytes(s.size.bytes) : t('sizeUnavailable')}
      </span>
      <span className={css.cell} data-cell="backups">{backupCell}</span>
    </>
  )
  return (
    <li className={css.row} data-store={s.name} data-kind="sqlite" data-state={state}>
      <Head s={s} open={open} onToggle={onToggle} t={t} cells={cells} onOpen={() => props.onOpenStore(s.name)}
        icon={<StoreIcon kind="sqlite" tone={tone} label={stateWord} flip={`store:${s.name}`} />}
        menu={<StoreMenu store={s} on={on} t={t} runningJob={running} onOpen={() => props.onOpenStore(s.name)} withRestore />} />
    </li>
  )
}
