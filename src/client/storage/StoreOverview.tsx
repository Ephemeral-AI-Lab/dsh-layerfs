/**
 * The Store page as one page (owner 2026-12-12: "a compact page of one", no
 * tabs, no activity): four figure tiles, then two cards of one height (where
 * the Store runs; its usage), then its projects. Every block is the same card
 * with the same title row, on one grid.
 *
 * Where it runs, by kind:
 * - PostgreSQL: the saved connection (address, password reference, Edit and
 *   Check), then the attached machines, problems first, at most
 *   {@link MACHINES_SHOWN} healthy ones before "n more, all fine";
 * - SQLite: the one machine its file lives on, Move to… (and Pull to this
 *   computer when it is elsewhere).
 */
import { useState, type ReactNode } from 'react'
import { Button, IconBranchOutlineRegular, IconDatabaseOutlineRegular, IconPlusOutlineRegular, IconSearchOutlineRegular, IconShieldOutlineRegular, Input, MenuItemButton } from '@deepseek-ai/dsh-client-ui-primitives'
import { bytes } from '../files/format.ts'
import { MachineGlyph } from '../machines/icons.tsx'
import { LayerfsGlyph } from '../overview/glyph.tsx'
import { sandboxStores, type AvailableView } from '../machines/model.ts'
import { NewSandboxDialog } from '../machines/Sandboxes.tsx'
import { MoreMenu } from '../ui/index.tsx'
import { StatusDot } from '../ui/StatusDot.tsx'
import type { StorageT } from './locale.ts'
import { canMove, formatChip, formatWords, inHome, storeStateWords, storeWaitsFor } from './model.ts'
import { hostStatus, reachStatus } from './store-rows.ts'
import { ReachWord } from './StoreRows.tsx'
import type { StoreActions } from './StoreCard.tsx'
import { StoreProjectRows, StoreUsage } from './StoreSummary.tsx'
import type { ProjectMount } from './HomeCards.tsx'
import { detachBlocked, storeHistory, storeUsage, type StoreProject, type StoreStats } from './store-page.ts'
import type { TabId } from './tabs.ts'
import type { StorageView, StoreRow } from './types.ts'
import css from './StoreOverview.module.css'

/** Healthy attached machines listed before the rest fold into "n more, all fine". */
export const MACHINES_SHOWN = 4
/** Projects listed before "Show all n"; more than this also offers Filter. */
export const PROJECTS_SHOWN = 8
/** The words of a Store's file parts (StoreSummary's PART). */
const PART = { stored: 'suPartContent', metadata: 'spPartMetadata', free: 'spPartFree', wal: 'suPartWal' } as const

/** Projects named in the Usage legend before "n others". */
const USAGE_NAMED = 3

const dotOfState = (state: string | undefined): 'done' | 'warning' | 'idle' | 'error' | 'ongoing' =>
  state === 'ready' || state === 'running' ? 'done' : state === 'stopped' || !state ? 'idle' : state === 'broken' ? 'error' : state === 'starting' || state === 'stopping' ? 'ongoing' : 'warning'

function CardHead({ title, children }: { title: string, children?: ReactNode }): ReactNode {
  return <div className={css.cardHead}><h2>{title}</h2>{children ? <span className={css.cardTools}>{children}</span> : null}</div>
}

/** A figure's coloured icon square (owner 2026-12-12: option A, the tiles stay grey). */
function Chip({ hue, children }: { hue: string, children: ReactNode }): ReactNode {
  return <span className={css.chip} data-hue={hue} aria-hidden="true">{children}</span>
}

/** Size, Projects, Branches, Health: the page's four figures. */
export function StoreTiles({ s, stats, unread, projects, t, onCheck }: {
  s: StoreRow, stats: StoreStats | undefined, unread: boolean, projects: readonly StoreProject[] | undefined, t: StorageT, onCheck: () => void
}): ReactNode {
  const size = typeof stats?.size === 'number' ? bytes(stats.size) : unread ? t('ssNotRead') : '—'
  const history = storeHistory(projects)
  const b = history?.branches
  const branches = b && b.state !== 'unknown' && b.n !== null ? `${b.n.toLocaleString()}${b.state === 'counting' ? '+' : ''}` : '—'
  const fw = formatWords(s.format, t)
  // the Health chip follows the format: green when current, the format chip's tone when not
  const health = formatChip(s.format, t)?.tone ?? (s.format?.status === 'current' ? 'success' : 'neutral')
  return (
    <div className={css.tiles} data-store-facts={s.name}>
      <div className={css.tile} data-ss="size"><span><Chip hue="size"><IconDatabaseOutlineRegular size={15} /></Chip>{t('ssSize')}</span><b data-store-size>{size}</b></div>
      <div className={css.tile} data-ss="projects"><span><Chip hue="projects"><LayerfsGlyph size={15} mono /></Chip>{t('tabProjects')}</span><b>{(s.projectsCount ?? s.projects.length).toLocaleString()}</b></div>
      <div className={css.tile} data-ss="branches" title={b?.state === 'unknown' && b.why ? b.why : undefined}><span><Chip hue="branches"><IconBranchOutlineRegular size={15} /></Chip>{t('soBranches')}</span><b>{branches}</b></div>
      <div className={css.tile} data-ss="health">
        <span><Chip hue={health}><IconShieldOutlineRegular size={15} /></Chip>{t('spHealthTitle')}</span>
        <b>{fw ? `${t('factFormat')} ${fw}` : '—'}</b>
        <button type="button" className={css.link} onClick={onCheck} data-store-check>{t('ssCheckIntegrity')}</button>
      </div>
    </div>
  )
}

/** One attached machine's line: dot, name, then its problem (with the fix) or its Sandboxes; ⋯ for the rest. */
function MachineLine({ name, s, view, fleet, t, on, checking, onCreate, extra }: {
  name: string, s: StoreRow, view: StorageView, fleet: AvailableView | null, t: StorageT, on: StoreActions, checking: boolean, onCreate: (machine: string) => void
  /** Words before its Sandboxes (a SQLite Store's free disk). */
  extra?: string | null
}): ReactNode {
  const pg = s.kind === 'postgresql'
  const record = view.machines.find((m) => m.name === name)
  const live = fleet?.machines.find((m) => m.name === name) ?? null
  const state = record?.state ?? live?.state
  const boxes = (fleet?.sandboxes ?? []).filter((b) => b.machine === name && sandboxStores(b).includes(s.name) && b.state !== 'gone')
  const a = pg ? (s.attached ?? []).find((x) => x.machine === name) : undefined
  const status = a ? reachStatus(a.reach, { checking, machine: record ? { state: record.state, reason: record.reason ?? null } : null }) : null
  const problem = status && status.key !== 'reachable' ? status : null
  const busy = pg ? detachBlocked(boxes.length, name, t) : null
  return (
    <li className={css.line} data-store-machine={name} data-problem={problem ? problem.key : undefined}>
      <StatusDot state={problem ? (problem.key === 'checking' ? 'ongoing' : state === 'stopped' ? 'idle' : 'error') : dotOfState(state)} size={8} />
      <span className={css.lineMark} aria-hidden="true"><MachineGlyph platform={record?.platform ?? live?.platform ?? ''} size={14} /></span>
      <button type="button" className={css.lineName} onClick={() => on.openMachine(name)}>{name}</button>
      <span className={css.lineEnd}>
        {problem
          ? <ReachWord status={problem} t={t} machine={name} onEdit={on.editConnection} onStart={() => on.startMachine(name)} onUpdate={() => on.openMachine(name)} />
          : <span className={css.muted}>{[extra, fleet ? t(boxes.length === 1 ? 'soSandboxesOne' : 'soSandboxesN', { n: String(boxes.length) }) : storeStateWords(state ?? 'unknown', t)].filter(Boolean).join(' · ')}</span>}
      </span>
      <MoreMenu label={t('soMachineActions', { name })}>
        {(close) => (
          <>
            <MenuItemButton onSelect={() => { close(); on.openMachine(name) }}>{t('soOpenMachine')}</MenuItemButton>
            <MenuItemButton disabled={!live} onSelect={() => { close(); onCreate(name) }} data-store-new-sandbox={name}>{t('newSandbox')}</MenuItemButton>
            {pg ? <MenuItemButton separatorBefore disabled={!!busy} disabledReason={busy ?? undefined} onSelect={() => { close(); on.detach(name) }} data-store-detach={name}>{t('rowDetachShort')}</MenuItemButton> : null}
          </>
        )}
      </MoreMenu>
    </li>
  )
}

/** Where the Store runs: a PostgreSQL Store's connection and machines, a SQLite Store's one machine. */
export function StoreWhere({ s, view, fleet, t, on, checking, onCheck, runningJob }: {
  s: StoreRow, view: StorageView, fleet: AvailableView | null, t: StorageT, on: StoreActions, checking: boolean, onCheck: () => void, runningJob: boolean
}): ReactNode {
  const [creating, setCreating] = useState<string | null>(null)
  const [all, setAll] = useState(false)
  const pg = s.kind === 'postgresql'
  const dialog = creating ? (
    <NewSandboxDialog machine={fleet?.machines.find((m) => m.name === creating) ?? null} taken={(fleet?.sandboxes ?? []).map((b) => b.name)}
      onCreated={() => undefined} onClose={() => setCreating(null)} />
  ) : null
  if (!pg) {
    const name = s.machine ?? ''
    const blocked = storeWaitsFor(s, t, runningJob)
    const free = name ? fleet?.live?.[name]?.freeDisk ?? null : null
    return (
      <section className={css.card} data-store-where="sqlite">
        <CardHead title={t('soWhereLives')} />
        <ul className={css.lines}>
          {name ? <MachineLine name={name} s={s} view={view} fleet={fleet} t={t} on={on} checking={false} onCreate={setCreating} extra={free != null ? t('ssFree', { size: bytes(free) }) : null} /> : null}
        </ul>
        <p className={css.muted}>{t('soLivesHint')}</p>
        <div className={css.buttons}>
          {!inHome(s) ? <Button variant="outline" size="sm" disabled={!!blocked} title={blocked ?? undefined} onClick={on.pull} data-store-pull>{t('pullHome')}</Button> : null}
          <Button variant="outline" size="sm" disabled={!canMove(s) || runningJob || !!s.adding} title={blocked ?? undefined} onClick={on.move} data-store-move>{t('ssMoveTo')}</Button>
        </div>
        {dialog}
      </section>
    )
  }
  const names = (s.attached ?? []).map((a) => a.machine)
  const problemOf = (name: string) => {
    const a = (s.attached ?? []).find((x) => x.machine === name)
    const record = view.machines.find((m) => m.name === name)
    return reachStatus(a?.reach, { checking, machine: record ? { state: record.state, reason: record.reason ?? null } : null }).key !== 'reachable'
  }
  const bad = names.filter(problemOf)
  const fine = names.filter((n) => !problemOf(n))
  const shown = all ? fine : fine.slice(0, MACHINES_SHOWN)
  const hidden = fine.length - shown.length
  const p = s.postgresql
  const host = hostStatus(s, checking)
  return (
    <section className={css.card} data-store-where="postgresql">
      <CardHead title={t('soWhereRuns')}>
        <button type="button" className={css.link} onClick={on.attach} data-store-attach><IconPlusOutlineRegular size={10} /> {t('soAttach')}</button>
      </CardHead>
      <div className={css.conn} data-store-connection>
        <span className={css.mono} title={p?.url ?? p?.target ?? undefined}>{p?.target ?? p?.server ?? '—'}</span>
        <span className={css.connLine}>
          <span className={css.muted}>{p?.user ? `${p.user} · ` : ''}{p?.passwordSaved === true ? t('pgPasswordSaved') : p?.passwordSaved === false ? t('pgPasswordNotSaved') : ''}</span>
          <span className={css.connTools}>
            {host.key !== 'reachable' ? <ReachWord status={host} t={t} compact onEdit={on.editConnection} /> : null}
            <button type="button" className={css.link} onClick={on.editConnection} data-store-edit-connection>{t('pgEditShort')}</button>
            <button type="button" className={css.link} disabled={checking} aria-busy={checking || undefined} onClick={onCheck} data-store-check-connection>{checking ? t('stChecking') : t('pgCheck')}</button>
          </span>
        </span>
      </div>
      {names.length ? (
        <ul className={css.lines} aria-label={t('soAttached')}>
          {[...bad, ...shown].map((name) => <MachineLine key={name} name={name} s={s} view={view} fleet={fleet} t={t} on={on} checking={checking} onCreate={setCreating} />)}
          {hidden > 0 || all ? (
            <li className={css.line}>
              <button type="button" className={css.link} onClick={() => setAll(!all)} data-store-machines-more>{all ? t('soShowFewer') : t('soMoreFine', { n: String(hidden) })}</button>
            </li>
          ) : null}
        </ul>
      ) : <p className={css.muted}>{t('rowNoMachinesBody')}</p>}
      {dialog}
    </section>
  )
}

/** Usage: one bar of the packed data by project (top three, then the rest), Details for the full breakdown. */
export function StoreUsageCard({ s, stats, unread, projects, t }: { s: StoreRow, stats: StoreStats | undefined, unread: boolean, projects: readonly StoreProject[] | undefined, t: StorageT }): ReactNode {
  const [details, setDetails] = useState(false)
  const u = stats ? storeUsage(stats, projects ?? null) : null
  const total = u ? u.size ?? u.packed : null
  // what fills the Store, in parts that add up to its Size: the biggest projects' saves, the
  // other projects' saves, Init imports and publications (packed data no save counts), then
  // the file's metadata and free pages (never a project's file size: that is the Projects card's)
  const counted = u ? u.projects.filter((p) => p.bytes !== null && p.bytes > 0) : []
  const named = counted.slice(0, USAGE_NAMED)
  const othersN = counted.length - named.length
  const othersBytes = counted.slice(USAGE_NAMED).reduce((a, p) => a + (p.bytes ?? 0), 0)
  const saves = counted.reduce((a, p) => a + (p.bytes ?? 0), 0)
  const imports = u?.rest ?? null
  const rest = total != null ? Math.max(0, total - saves - (imports ?? 0)) : null
  type Line = { key: string, hue: string, label: string, bytes: number }
  const lines: Line[] = [
    ...named.map((p, i) => ({ key: `p:${p.name}`, hue: String(i + 1), label: t('suSavesOf', { name: p.name }), bytes: p.bytes ?? 0 })),
    ...(othersN > 0 ? [{ key: 'others', hue: 'others', label: t(othersN === 1 ? 'soOthersOne' : 'soOthersN', { n: String(othersN) }), bytes: othersBytes }] : []),
    ...(imports ? [{ key: 'imports', hue: 'imports', label: t('suRest'), bytes: imports }] : []),
    ...(rest ? [{ key: 'rest', hue: 'rest', label: t('soRest'), bytes: rest }] : []),
  ]
  const share = (b: number) => (total ? Math.max(b / total, 0.01) : 0)
  return (
    <section className={css.card} data-store-usage-card={s.name}>
      <CardHead title={t('ssTabUsage')}>
        {u ? <button type="button" className={css.link} aria-expanded={details} onClick={() => setDetails(!details)} data-store-usage-details>{details ? t('soLess') : t('soDetails')}</button> : null}
      </CardHead>
      {!u ? <p className={css.muted}>{unread ? t('ssNotRead') : '…'}</p>
        : details ? <StoreUsage s={s} stats={stats} unread={unread} projects={projects} t={t} />
          : (
            <>
              <span className={css.bar} aria-hidden="true">
                {lines.map((l) => <i key={l.key} data-hue={l.hue} style={{ flexGrow: share(l.bytes) }} />)}
              </span>
              <ul className={css.lines}>
                {lines.map((l) => (
                  <li key={l.key} className={css.line} data-usage-line={l.key}><i className={css.swatch} data-hue={l.hue} aria-hidden="true" />
                    <span className={css.lineName}>{l.label}</span>
                    <span className={css.lineEnd}><span className={css.muted}>{bytes(l.bytes)}</span></span></li>
                ))}
              </ul>
              {u.parts.length ? (
                <p className={`${css.muted} ${css.foot}`} data-usage-parts>
                  {u.parts.map((p) => `${t(PART[p.key])} ${bytes(p.bytes)}`).join(' · ')}
                </p>
              ) : null}
            </>
          )}
    </section>
  )
}

/** Projects: the table, the first {@link PROJECTS_SHOWN} then Show all; Filter past that many. */
export function StoreProjectsCard({ s, projects, mounts, t, now, onOpen, adding = [] }: {
  s: StoreRow, projects: readonly StoreProject[] | undefined, mounts: Map<string, ProjectMount[]>, t: StorageT, now: number, onOpen: (id: TabId) => void
  /** Projects an Add project is making now: a dim "Adding…" row each until it ends. */
  adding?: readonly string[]
}): ReactNode {
  const [filter, setFilter] = useState('')
  const [all, setAll] = useState(false)
  const many = s.projects.length > PROJECTS_SHOWN
  const q = filter.trim().toLowerCase()
  const packed = (n: string) => { const p = projects?.find((x) => x.name === n); return p?.totals && !p.partial ? p.totals.stored : -1 }
  const ordered = [...s.projects].sort((a, b) => packed(b) - packed(a) || a.localeCompare(b))
  const matched = q ? ordered.filter((n) => n.toLowerCase().includes(q)) : ordered
  const names = all || q ? matched : matched.slice(0, PROJECTS_SHOWN)
  return (
    <section className={css.card} data-store-projects-card={s.name}>
      <CardHead title={t('tabProjects')}>
        {many ? <Input className={css.filter} icon={<IconSearchOutlineRegular size={13} />} placeholder={t('soFilter')} aria-label={t('soFilter')} value={filter} onChange={(e) => setFilter(e.target.value)} /> : null}
      </CardHead>
      {adding.filter((n) => !s.projects.includes(n)).map((n) => (
        <div key={n} className={css.addingRow} data-store-adding={n}>
          <StatusDot state="ongoing" size={10} /><span className={css.addingName}>{n}</span><span className={css.muted}>{t('initRowAdding')}</span>
        </div>
      ))}
      {!s.projects.length ? (adding.length ? null : <p className={css.muted}>{t('noProjects')}</p>)
        : !names.length ? <p className={css.muted}>{t('soNoMatch')}</p>
          : <StoreProjectRows s={s} names={names} projects={projects} mounts={mounts} t={t} now={now} onOpen={onOpen} />}
      {many && !q ? <button type="button" className={`${css.link} ${css.more}`} onClick={() => setAll(!all)} data-store-projects-more>{all ? t('soShowFewer') : t('soShowAll', { n: String(s.projects.length) })}</button> : null}
    </section>
  )
}
