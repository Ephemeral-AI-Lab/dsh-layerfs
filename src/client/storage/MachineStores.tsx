/**
 * A machine page's Stores tab. Two tiles at the top switch between SQLite
 * Stores (an entry list pointing to the Store page: name, project count,
 * size, and Open in Stores) and PostgreSQL Stores (the attach view reversed:
 * docs/specs/store-home-rows.md, each attached Store with its reach and
 * Detach, and `+ Attach Store`). The choice is remembered per viewer and
 * machine.
 */
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { sandboxStores } from '../machines/model.ts'
import clsx from 'clsx'
import { IconPlusOutlineRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import { ago } from '../files/format.ts'
import type { Translate } from '../files/types.ts'
import { useMachinesMaybe } from '../machines/context.tsx'
import { SandboxGlyph } from '../machines/icons.tsx'
import { locales as machineLocales } from '../machines/locale.ts'
import { spaceSize } from '../machines/space.ts'
import { Card, ExplainedButton } from '../ui/index.tsx'
import type { StorageT } from './locale.ts'
import { machineStores, startKind, type StoreKind } from './machine-stores.ts'
import { StoreGlyph } from './parts.tsx'
import { stoppedBlock, type StoreActions } from './StoreCard.tsx'
import { pgAddress, reachStatus } from './store-rows.ts'
import { CopyAddress, ReachWord } from './StoreRows.tsx'
import { readStoreKind, writeStoreKind } from './tabs.ts'
import type { StorageView, StoreRow } from './types.ts'
import rowsCss from './StoreRows.module.css'
import css from './MachineStores.module.css'
import { isHostName } from '../../shared/host-machine.ts'

export interface MachineStoresProps {
  machine: string
  view: StorageView
  t: StorageT
  now: number
  actionsFor: (s: StoreRow) => StoreActions
  /** The Sandboxes the Machines view knows: a PostgreSQL row counts this machine's Sandboxes of the Store. */
  sandboxes?: readonly { machine?: string | null, project?: string | null }[] | undefined
  /** Add Store's SQLite side: push a Store to this machine. */
  onPushHere: (machine: string) => void
  /** + Attach Store: the attach picker listing the PostgreSQL Stores not attached here. */
  onAttachStore: (machine: string) => void
  /** The PostgreSQL Stores with a Sandbox on this machine now (the Machines view knows): listed beside those attached here. */
  busy?: ReadonlySet<string> | undefined
  onOpenStore: (name: string) => void
}

/** What every Store card/list needs; `machine` is the machine page the list is on. */
interface CardProps {
  machine: string
  view: StorageView
  t: StorageT
  now: number
  actionsFor: (s: StoreRow) => StoreActions
  sandboxes?: readonly { machine?: string | null, project?: string | null }[] | undefined
  onOpenStore: (name: string) => void
}

/** A board's two kinds: their Stores, the words around them, and each kind's add button. */
interface BoardProps extends CardProps {
  /** Tile ids and the remembered tile (per machine). */
  scope: string
  sqlite: StoreRow[]
  sqliteBytes: number | null
  postgresql: StoreRow[]
  noSqlite: string | null
  noPostgresql: string | null
  /** Per kind: the tile's small role word, the panel's note, its add button and its empty line. */
  words: Record<StoreKind, { role: string, note: string, add: ReactNode, empty: string }>
}

function StoresBoard(props: BoardProps): ReactNode {
  const { scope, t, words } = props
  const stackRef = useRef<HTMLDivElement | null>(null)
  const [kind, setKindState] = useState<StoreKind>(() => startKind(props, readStoreKind(scope)))
  const setKind = (k: StoreKind) => { setKindState(k); writeStoreKind(scope, k) }
  const tiles: { kind: StoreKind, label: string, figure: string, why: string | null }[] = [
    {
      kind: 'sqlite', label: t('sqlite'),
      figure: props.sqlite.length ? [t(props.sqlite.length === 1 ? 'msStoreOne' : 'msStores', { n: props.sqlite.length }), props.sqliteBytes != null && spaceSize(props.sqliteBytes)].filter(Boolean).join(' · ') : t('msStores', { n: 0 }),
      why: props.sqlite.length ? null : props.noSqlite,
    },
    {
      kind: 'postgresql', label: t('postgresql'),
      figure: t(props.postgresql.length === 1 ? 'msStoreOne' : 'msStores', { n: props.postgresql.length }),
      why: props.postgresql.length ? null : props.noPostgresql,
    },
  ]
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    const next = kind === 'sqlite' ? 'postgresql' : 'sqlite'
    setKind(next)
    document.getElementById(`lfs-ms-${scope}-${next}`)?.focus()
  }
  const sqlite = kind === 'sqlite'
  return (
    <div ref={stackRef} className={css.stack} data-machine-stores={scope}>
      {/* One line: the kind switch (its note and any reason on hover) and the kind's add button. */}
      <div className={css.bar}>
        <div className={css.tiles} role="tablist" aria-label={t('msKindLabel')} onKeyDown={onKey}>
          {tiles.map((tile) => (
            <Tooltip key={tile.kind} label={[tile.figure, words[tile.kind].note, tile.why].filter(Boolean).join(' · ')} side="bottom" delayMs={160} portal>
              <button id={`lfs-ms-${scope}-${tile.kind}`} type="button" role="tab" className={css.tile}
                aria-selected={kind === tile.kind} tabIndex={kind === tile.kind ? 0 : -1} aria-controls={`lfs-ms-${scope}-panel`}
                onClick={() => setKind(tile.kind)} data-store-kind={tile.kind}
                aria-label={`${tile.label}, ${tile.figure}`}>
                <StoreGlyph kind={tile.kind} size={14} />
                <span className={css.tileLabel}>{tile.label}</span>
              </button>
            </Tooltip>
          ))}
        </div>
        <span className={css.barAction}>{words[kind].add}</span>
      </div>
      <section id={`lfs-ms-${scope}-panel`} role="tabpanel" aria-labelledby={`lfs-ms-${scope}-${kind}`} className={css.panel}>
        {sqlite
          ? props.sqlite.length
            ? <SqliteHere key={props.machine} machine={props.machine} view={props.view} t={t} now={props.now} onOpenStore={props.onOpenStore} stores={props.sqlite} containerRef={stackRef} />
            : <Card className={css.emptyCard}><p className={css.empty}>{words.sqlite.empty}</p></Card>
          : props.postgresql.length
            ? <AttachedHere {...props} stores={props.postgresql} />
            : <Card className={css.emptyCard}><p className={css.empty}>{words.postgresql.empty}</p></Card>}
      </section>
    </div>
  )
}

export function MachineStores(props: MachineStoresProps): ReactNode {
  const { machine, view, t } = props
  const stores = machineStores(view, machine, t, props.busy)
  const place = machine
  const plus = <IconPlusOutlineRegular size={12} />
  return (
    <StoresBoard {...props} {...stores} scope={machine} words={{
      sqlite: {
        role: t('msHeldHere'),
        note: isHostName(machine) ? t('msSqliteBodyHome') : t('msSqliteBody', { machine: place }),
        add: <ExplainedButton variant="outline" size="sm" icon={plus} disabled={!!stores.noSqlite} disabledReason={stores.noSqlite ?? undefined}
          onClick={() => props.onPushHere(machine)}>{isHostName(machine) ? t('msAddSqliteHome') : t('msPushHere')}</ExplainedButton>,
        empty: stores.noSqlite ?? (isHostName(machine) ? t('msSqliteEmptyHome') : t('msSqliteEmpty', { machine: place })),
      },
      postgresql: {
        role: t('msRunsHere'),
        note: t('msPgBody', { machine: place }),
        add: <ExplainedButton variant="outline" size="sm" icon={plus} disabled={!!stores.noPostgresql} disabledReason={stores.noPostgresql ?? undefined}
          onClick={() => props.onAttachStore(machine)}>{t('rowAttachStore')}</ExplainedButton>,
        empty: stores.noPostgresql ?? t('msPgEmpty', { machine: place }),
      },
    }} />
  )
}

export type SqliteSortKey = 'name' | 'projects' | 'size'
export type SqliteSortDir = 'asc' | 'desc'

/** Next sort state when clicking a SQLite table heading: flip direction on the active column, else ascending for name and descending for projects/size. */
export function nextSqliteSort(cur: { key: SqliteSortKey, dir: SqliteSortDir }, key: SqliteSortKey): { key: SqliteSortKey, dir: SqliteSortDir } {
  if (cur.key === key) return { key, dir: cur.dir === 'asc' ? 'desc' : 'asc' }
  return { key, dir: key === 'name' ? 'asc' : 'desc' }
}

/** One SQLite Store's entry row: localized project count, formatted size, optional cached-read note, and size tooltip. */
interface SqliteEntry {
  s: StoreRow
  projects: string
  projectsN: number
  sizeBytes: number | null
  size: string | null
  seen: string | null
  sizeTitle: string | undefined
}

const NAME_COLLATOR = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })

function compareNames(a: string, b: string): number {
  return NAME_COLLATOR.compare(a, b) || a.localeCompare(b)
}

/** Order SQLite entries by column and direction; unread sizes (`size == null`) always sort last regardless of direction. */
export function sortSqliteEntries<T extends { s: Pick<StoreRow, 'name'>, projectsN: number, sizeBytes: number | null }>(
  entries: readonly T[],
  key: SqliteSortKey,
  dir: SqliteSortDir,
): T[] {
  const sign = dir === 'asc' ? 1 : -1
  return [...entries].sort((a, b) => {
    if (key === 'name') return sign * compareNames(a.s.name, b.s.name)
    if (key === 'projects') return (sign * (a.projectsN - b.projectsN)) || compareNames(a.s.name, b.s.name)
    if (a.sizeBytes == null && b.sizeBytes == null) return compareNames(a.s.name, b.s.name)
    if (a.sizeBytes == null) return 1
    if (b.sizeBytes == null) return -1
    return (sign * (a.sizeBytes - b.sizeBytes)) || compareNames(a.s.name, b.s.name)
  })
}

function sqliteEntries(stores: StoreRow[], machineState: string | null | undefined, t: StorageT, now: number): SqliteEntry[] {
  const tt = t as Translate
  return stores.map((s) => {
    const projects = s.projectsCount ?? s.projects.length
    const stale = !!s.size?.stale
    const when = stale && s.size?.seen ? ago(s.size.seen, now, tt) : null
    const sizeTitle = stale && s.size
      ? (machineState === 'stopped'
          ? t('msSizeStaleStoppedTitle', { parts: spaceSize(s.size.bytes), when: when ?? '?' })
          : t(stoppedBlock(s) ? 'msSizeStaleStoppedTitle' : 'msSizeStaleTitle', { parts: spaceSize(s.size.bytes), when: when ?? '?' }))
      : s.size ? t('rowStoreSizeTip') : undefined
    return {
      s,
      projects: t(projects === 1 ? 'msProjectOne' : 'msProjectCount', { n: projects }),
      projectsN: projects,
      sizeBytes: s.size ? s.size.bytes : null,
      size: s.size ? spaceSize(s.size.bytes) : null,
      seen: stale ? (when ? t('rowLastRead', { when }) : t('rowLastReadPlain')) : null,
      sizeTitle,
    }
  })
}

const DEFAULT_SORT: { key: SqliteSortKey, dir: SqliteSortDir } = { key: 'name', dir: 'asc' }
/** Matches `@container (max-width: 599px)` on `.stack` in MachineStores.module.css. */
const NARROW_MAX_WIDTH = 599

/**
 * The SQLite Stores on this machine, as a sortable columnar table pointing to
 * the Store page: sortable headers (name, projects, size) and each Store's
 * name, project count, live/cached size, and Open in Stores link.
 */
function SqliteHere({ machine, view, t, now, onOpenStore, stores, containerRef }: {
  machine: string, view: StorageView, t: StorageT, now: number, onOpenStore: (name: string) => void, stores: StoreRow[], containerRef: RefObject<HTMLDivElement | null>
}): ReactNode {
  const mc = useMachinesMaybe()
  const mt = (k: 'storesEntry' | 'actOpenStore') => mc?.t(k) ?? machineLocales.en[k]
  const machineState = view.machines.find((m) => m.name === machine)?.state
  const [sort, setSort] = useState<{ key: SqliteSortKey, dir: SqliteSortDir }>(DEFAULT_SORT)
  const [narrow, setNarrow] = useState(false)
  useEffect(() => {
    const el = containerRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const update = (width: number) => setNarrow(width > 0 && width <= NARROW_MAX_WIDTH)
    update(el.getBoundingClientRect().width)
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0]
      const width = entry?.contentBoxSize?.[0]?.inlineSize ?? entry?.contentRect.width ?? el.getBoundingClientRect().width
      update(width)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [containerRef])
  const activeSort = narrow ? DEFAULT_SORT : sort
  const entries = sortSqliteEntries(sqliteEntries(stores, machineState, t, now), activeSort.key, activeSort.dir)
  const cols: { key: SqliteSortKey, label: 'colName' | 'colProjects' | 'colSize', cls?: string }[] = [
    { key: 'name', label: 'colName', cls: css.hereColName },
    { key: 'projects', label: 'colProjects', cls: css.hereColLeft },
    { key: 'size', label: 'colSize', cls: css.hereColLeft },
  ]
  return (
    <>
      <div className={clsx(rowsCss.list, css.hereTable)} data-sqlite-here={machine} role="table" aria-label={t('sqlite')}>
        <div className={clsx(rowsCss.cols, css.hereCols)} role="row">
          {cols.map((col) => {
            const label = t(col.label)
            const active = activeSort.key === col.key
            return (
              <span key={col.key} role="columnheader" className={col.cls}
                aria-sort={active ? (activeSort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                <button type="button" className={css.sortBtn} data-sort-col={col.key}
                  data-sort-dir={active ? activeSort.dir : undefined}
                  disabled={narrow}
                  title={t('spSortBy', { column: label })}
                  onClick={() => { if (!narrow) setSort((cur) => nextSqliteSort(cur, col.key)) }}>
                  <span>{label}</span>
                </button>
              </span>
            )
          })}
          <span />
        </div>
        <ul className={rowsCss.rows} role="rowgroup">
          {entries.map(({ s, projects, size, seen, sizeTitle }) => (
            <li key={s.name} className={rowsCss.row} data-store={s.name} data-kind="sqlite" role="none">
              <div className={css.hereTableRow} role="row">
                <span role="cell" className={clsx(rowsCss.line1, css.hereName)}>
                  <StoreGlyph kind="sqlite" size={14} />
                  <button type="button" className={clsx(rowsCss.name, rowsCss.linkPlain)} data-flip-open={`store:${s.name}`} title={s.name} onClick={() => onOpenStore(s.name)}>{s.name}</button>
                </span>
                <span role="cell" className={clsx(rowsCss.cell, rowsCss.num, css.hereProjects)}>{projects}</span>
                <span role="cell" className={clsx(rowsCss.cell, css.hereSizeCell)}>
                  {size ? (
                    <span className={css.hereSize} title={sizeTitle}>
                      <span className={rowsCss.num}>{size}</span>
                      {seen ? <span className={css.hereSeen}>{seen}</span> : null}
                    </span>
                  ) : <span className={rowsCss.muted}>{t('msSizeUnknown')}</span>}
                </span>
                <span role="cell" className={css.hereAction}>
                  <button type="button" className={rowsCss.link} onClick={() => onOpenStore(s.name)} title={t('openStore', { name: s.name })}>
                    {mt('actOpenStore')}
                  </button>
                </span>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </>
  )
}

/**
 * The PostgreSQL Stores attached to this machine (or with a Sandbox here):
 * one row each with its address, this machine's last reach and Detach, or,
 * while Sandboxes of the Store run here, their count.
 */
function AttachedHere({ machine, view, t, actionsFor, sandboxes, onOpenStore, stores }: CardProps & { stores: StoreRow[] }): ReactNode {
  const record = view.machines.find((m) => m.name === machine)
  return (
    <ul className={rowsCss.list} data-attached-here={machine}>
      {stores.map((s) => {
        const on = actionsFor(s)
        const attached = (s.attached ?? []).find((a) => a.machine === machine)
        const status = reachStatus(attached?.reach ?? null, { machine: record ? { state: record.state } : null })
        const boxes = (sandboxes ?? []).filter((b) => b.machine === machine && sandboxStores(b).includes(s.name)).length
        const address = pgAddress(s)
        return (
          <li key={s.name} className={rowsCss.row} data-store={s.name}>
            <div className={rowsCss.head} style={{ cursor: 'default' }}>
              <div className={rowsCss.main}>
                <span className={rowsCss.line1}>
                  <StoreGlyph kind="postgresql" size={14} />
                  <button type="button" className={`${rowsCss.name} ${rowsCss.linkPlain}`} data-flip-open={`store:${s.name}`} title={s.name} onClick={() => onOpenStore(s.name)}>{s.name}</button>
                </span>
                {address ? <span className={rowsCss.line2} title={address}><span className={rowsCss.mono}>{address}</span><CopyAddress text={s.postgresql?.url ?? address} t={t} /></span> : null}
              </div>
              <div className={rowsCss.summary}>
                {attached ? <ReachWord status={status} t={t} machine={machine} onEdit={on.editConnection} onStart={() => on.startMachine(machine)} onUpdate={() => on.openMachine(machine)} />
                  : <span className={rowsCss.muted}>{t('rowNotAttached')}</span>}
                {boxes ? (
                  <span className={rowsCss.boxes} title={t('rowDetachBusy', { n: boxes, machine })}><SandboxGlyph size={12} />{boxes}</span>
                ) : attached ? (
                  <button type="button" className={rowsCss.link} onClick={() => on.detach(machine)}>{t('rowDetachShort')}</button>
                ) : null}
              </div>
              <span />
            </div>
          </li>
        )
      })}
    </ul>
  )
}
