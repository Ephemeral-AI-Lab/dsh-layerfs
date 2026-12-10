/**
 * The sidebar's LayerFS project list (docs/specs/layerfs-workspaces.md §4):
 * projects with sessions on this DSH, newest first. A row has the LayerFS mark
 * and the name, no status light (a few words when it can't run), folds its
 * sessions out, and on hover shows ⚙ (the project dialog) and + (new session;
 * Start while its machine is stopped). Also the project data the dialog's
 * picker reads (`useProjectData`, `useRecent`).
 */
import { SkeletonRows } from '../ui/Skeleton.tsx'
import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import clsx from 'clsx'
import { Button, IconChevronDownOutlineRegular, IconChevronRightOutlineRegular, IconChevronUpOutlineRegular, IconCloseOutlineRegular, IconPinFillRegular, IconPinOutlineRegular, IconPlusOutlineRegular, IconSettingsOutlineRegular, IconTriangleRightFillRegular, MenuItemButton } from '@deepseek-ai/dsh-client-ui-primitives'
import type { LayerfsApi } from '../api.ts'
import { LayerfsGlyph } from '../overview/glyph.tsx'
import { listProjects, type ProjectRow } from '../picker/NewProjectForm.tsx'
import { useQuery } from '../files/use-query.ts'
import { ConfirmDialog, copyText, MoreMenu, usePressGuard, type RefusalLabels } from '../ui/index.tsx'
import { useHostEvents } from '../storage/hooks.ts'
import type { StorageView, StoreRow } from '../storage/types.ts'
import { projectAvailability, type ProjectAvailability } from './availability.ts'
import { EVENT_COALESCE_MS, SIDEBAR_POLL_MS, useProjectMachines, useProjectSessions, type ProjectSession } from './hooks.ts'
import type { ListT } from './list-locale.ts'
import css from './list.module.css'
import { openMachineHome, openStorage } from './navigation.ts'
import { projectDialog } from './dialog.ts'
import { ReadDeadlineError, readWithDeadline, steadyRead } from './read-deadline.ts'
import { sidebarStatus } from './readiness.ts'
import { sidebarHidden, sidebarProjects, type RecentProject } from './recent.ts'
import { formatSessionFailure, pgStoreFailure, type LocalizedFailure } from './session-failure.ts'
import { sessionReadiness, type SessionReadiness } from './session-readiness.ts'
import { archivable, deletable, ownsSession, pinnedFirst, visibleProjectSessions } from './session-visibility.ts'
import { ownershipStore, useOwnership } from '../session/ownership.ts'
import { primaryMachine, runsOn } from './setup/model.ts'
import { ago, marksTip, shortAgo, type MarkContext } from './marks.tsx'
import { forkProjectSession, RenameSessionDialog, SessionRowMenu, showSessionCalls, type SessionRowServices } from './session-actions.tsx'

interface SessionSummary { title?: string, blank?: boolean, running?: boolean, updatedAt?: number, cwd?: string }
/** DSH's session summaries (`sessions.list`), for live titles and unused drafts. */
export interface SessionSource { getSnapshot(): { byId: Record<string, SessionSummary> }, subscribe(fn: () => void): () => void }

const EMPTY = { byId: {} as Record<string, SessionSummary> }
const NO_SOURCE: SessionSource = { getSnapshot: () => EMPTY, subscribe: () => () => {} }
const NO_PINS: NonNullable<SessionRowServices['pinSource']> = { getSnapshot: () => ({}), subscribe: () => () => {} }

const enc = encodeURIComponent
const nameOf = (p: ProjectRow) => p.name ?? p.key.split('/')[1] ?? p.key
const storeOf = (p: ProjectRow) => p.store ?? p.key.split('/')[0] ?? ''
const idOf = (p: ProjectRow) => p.projectId ?? p.key
const errorMessage = (error: unknown, t: ListT) => error instanceof ReadDeadlineError ? t('timedOut') : String((error as Error).message ?? error)

/**
 * The row's one leading slot, as in DSH's own Workspaces list: the LayerFS mark at
 * rest, the fold arrow while the row is hovered or focused (right closed, down open).
 */
function LeadingSlot({ open }: { open: boolean }): ReactNode {
  return <span className={css.slot} aria-hidden="true">
    <span className={css.mark}><LayerfsGlyph size={16} mono /></span>
    <span className={css.fold}><IconTriangleRightFillRegular size={12} className={clsx(css.arrow, open && css.arrowOpen)} /></span>
  </span>
}

function useSummaries(sessionSource?: SessionSource) {
  const source = sessionSource ?? NO_SOURCE
  return useSyncExternalStore(source.subscribe.bind(source), source.getSnapshot.bind(source))
}

/**
 * A read kept on screen while a refresh runs, reloaded on `events` (coalesced) and by
 * the slow poll while visible. The sidebar shows it on every page, so each poll costs
 * every open tab a catalog, Store and machine read (Quarry v2 FIX-LOG F22).
 */
function useSteady<T>(api: LayerfsApi, cache: string, load: () => Promise<T>, events: readonly string[]) {
  const last = useRef<{ value: T, failures: number } | null>(null)
  const read = useQuery(() => steadyRead(last, () => readWithDeadline(load())), [api], { cache })
  useHostEvents(api, events, read.reload, { coalesceMs: EVENT_COALESCE_MS })
  useEffect(() => {
    const timer = setInterval(() => { if (document.visibilityState === 'visible') read.reload() }, SIDEBAR_POLL_MS)
    return () => clearInterval(timer)
  }, [read.reload])
  return read
}

/** One project with its Store, where it runs and whether it can run now. */
export interface ProjectItem { row: ProjectRow, store: StoreRow | undefined, runsOn: string[], availability: ProjectAvailability }

/** Catalog, machines and Stores, joined per project (§8: readiness follows the machine it runs on). */
export function useProjectData(api: LayerfsApi) {
  const machines = useProjectMachines(api)
  const catalog = useSteady(api, 'projects.catalog', () => listProjects(api, { share: true }), ['storage', 'layerfs-availability', 'layerfs-workspaces-changed', 'machine-progress', 'connection'])
  const storage = useSteady(api, 'GET /api/storage', () => api.call<StorageView>('GET', '/api/storage', undefined, { share: true }), ['storage', 'storage-job', 'machine-progress', 'connection'])
  const item = (row: ProjectRow): ProjectItem => {
    const store = storage.data?.stores.find((s) => s.name === storeOf(row))
    const machine = primaryMachine(store, storage.data?.machines) ?? row.machine ?? null
    return { row, store, runsOn: store ? runsOn(store) : row.machine ? [row.machine] : [], availability: projectAvailability({ ...row, machine }, machines.data, machines.error) }
  }
  return {
    catalog, item,
    /** A machine's platform (docker, lima, …) for its mark. */
    platformOf: (machine: string) => storage.data?.machines.find((m) => m.name === machine)?.platform ?? machine,
    /** This computer's OS, for the host machine's mark and name. */
    hostOs: storage.data?.computer?.os,
    liveStores: storage.data ? new Set(storage.data.stores.map((x) => x.name)) : undefined,
    reload: () => { catalog.reload(); storage.reload(); machines.reload() },
  }
}

export function useRecent(api: LayerfsApi) {
  return useSteady(api, 'projects.recent', () => api.op<{ projects: RecentProject[] }>('projects.recent'), ['layerfs-session', 'layerfs-workspaces-changed', 'connection'])
}

/** Start a project's machine, or open a session in it. */
function useActions(api: LayerfsApi, onDone: () => void) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ kind: 'open' | 'start', message: string } | null>(null)
  const go = async (kind: 'open' | 'start', work: () => Promise<unknown>) => {
    setBusy(true); setError(null)
    try { await work(); onDone() } catch (e) { setError({ kind, message: String((e as Error).message ?? e) }) } finally { setBusy(false) }
  }
  return {
    busy, error,
    create: (p: ProjectRow) => go('open', () => api.openProjectSession(p.key, undefined, p.projectId)),
    start: (machine: string) => go('start', () => api.call('POST', `/api/machines/${enc(machine)}/start`)),
  }
}

function ActionError({ api, t, error, store, storeRow }: { api: LayerfsApi, t: ListT, error: { kind: 'open' | 'start', message: string } | null, store: string, storeRow?: StoreRow }): ReactNode {
  if (!error) return null
  const localized = error.kind === 'open' ? formatSessionFailure(null, error.message, t, store, storeRow) : null
  return <div className={clsx(css.notice, css.error)}>
    <span role="alert">{localized ? localized.message : t(error.kind === 'start' ? 'startFailed' : 'actionFailed')}</span>
    <div className={css.noticeActions}>
      {localized?.openStore
        ? <Button variant="ghost" size="sm" onClick={() => openStorage(api, `store:${localized.store ?? store}`)}>{t('sfOpenStore')}</Button>
        : <Button variant="ghost" size="sm" onClick={() => openMachineHome(api, null)}>{t('machines')}</Button>}
    </div>
    <details><summary>{t('details')}</summary><div className={css.errorDetails}>{error.message}</div></details>
  </div>
}

/** Deletes one project conversation on this DSH for good (`sessions.delete`). */
export function deleteConversation(api: Pick<LayerfsApi, 'op'>, sessionId: string): Promise<unknown> {
  return api.op('sessions.delete', { sessionId })
}

/** Archives one conversation in DSH (`sessions.archive`): null when archived, else DSH's refusal in its own words. */
export function archiveConversation(api: Pick<LayerfsApi, 'op'>, sessionId: string): Promise<string | null> {
  return api.op('sessions.archive', { sessionId }).then(() => null, (e: unknown) => String((e as Error)?.message ?? e))
}

/**
 * One conversation under a project: its title (a press opens it), the
 * readiness word beside it, its reason under the row, then Archive and
 * Delete (confirmed, for good) where DSH can archive it ({@link archivable}):
 * a running conversation offers neither. Readiness is words only: there is no
 * Open, Start or Open Store button on the row (docs/guide/entry-points.md).
 * A refused Archive reads "Not archived" with DSH's message as the tip and
 * one action, Try again (RV4 FAIL 2: no refusal is dropped).
 *
 * The row stays focusable while it cannot open (opening, or the project
 * cannot run): it is `aria-disabled` and ignores presses instead of
 * `disabled`, so keyboard focus is not dropped mid-open, and it is described
 * by the reason line under it.
 */
export function SessionLine({ session, title, ownTitle, selected, t, failure, readiness, summary, services, revealPath, onOpen, onArchive, onDelete, onFork, onCalls }: {
  session: ProjectSession, title: string, selected: boolean, t: ListT
  /** The session's own title, empty when unnamed: Rename's starting draft (`title` may be the "Untitled" word). */
  ownTitle?: string | undefined
  /** The interrupted session's failure in words (its tip and failure code). */
  failure?: LocalizedFailure | null
  /** The row's readiness word and reason ({@link sessionReadiness}). */
  readiness: SessionReadiness
  /** Opens it; a refusal comes back as a rejected promise and is shown under this row. */
  onOpen: () => void | Promise<unknown>
  /** Archives it: null when done, else the refusal's message. */
  onArchive: () => Promise<string | null>
  /** Deletes it for good once confirmed; a refusal rejects and stays in the dialog. */
  onDelete?: () => Promise<unknown>
  /** DSH's live summary for this row (running/time/scratch cwd). */
  summary?: SessionSummary | undefined
  /** Pin, rename and reveal over DSH's public services. */
  services?: SessionRowServices | undefined
  /** The scratch folder Reveal opens, when this machine has one. */
  revealPath?: string | undefined
  /** Forks through the newest finished checkpoint. */
  onFork?: () => Promise<unknown>
  /** Opens Logs at this session tree's caller filter. */
  onCalls?: () => void
}): ReactNode {
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  // An open can be refused by DSH (a stored-only row, an identity mismatch):
  // that answer belongs beside this row, not only at the project, and one Retry
  // asks again. Keeping it per row leaves the other sessions pressable.
  const [opening, setOpening] = useState(false)
  const [openFailure, setOpenFailure] = useState<{ sessionId: string, code?: string, message: string } | null>(null)
  const row = useRef<HTMLButtonElement>(null)
  const reasonId = useId()
  const unavailable = readiness.key === 'unavailable'
  const pinSource = services?.pinSource ?? NO_PINS
  const pinned = useSyncExternalStore(pinSource.subscribe.bind(pinSource), () => pinSource.getSnapshot().pinnedSessionIds?.includes(session.sessionId) === true)
  const [menuOpen, setMenuOpen] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [note, setNote] = useState<{ kind: 'ok' | 'error', message: string } | null>(null)
  const archive = () => { setBusy(true); setRefusal(null); void onArchive().then(setRefusal).finally(() => setBusy(false)) }
  const act = (work: () => Promise<unknown>) => {
    setNote(null)
    void work().then(
      () => {},
      (e: unknown) => setNote({ kind: 'error', message: String((e as Error)?.message ?? e) }),
    )
  }
  const copyId = () => void copyText(session.sessionId).then((done) => {
    setNote(done === 'copied' ? { kind: 'ok', message: t('copiedSessionId') } : { kind: 'error', message: t('copySessionIdFailed') })
    if (done === 'copied') setTimeout(() => setNote((n) => n?.kind === 'ok' ? null : n), 1200)
  })
  const open = () => {
    if (opening || unavailable) return
    setOpening(true)
    setOpenFailure(null)
    void Promise.resolve().then(onOpen).then(
      () => setOpenFailure(null),
      (e: unknown) => setOpenFailure({ sessionId: session.sessionId, message: String((e as Error)?.message ?? e), ...((e as { code?: unknown })?.code ? { code: String((e as { code?: unknown }).code) } : {}) }),
    ).finally(() => setOpening(false))
  }
  // The row's session list is read again on events and on a slow poll; a read
  // that brings new data for this row replaces a refusal about the old data.
  // `sessions` is rebuilt on every render, so compare the row's contents, not
  // the object (which would drop a fresh refusal on the next render).
  const listed = JSON.stringify([session.local, session.state, session.executionState, session.updatedAt, session.title, session.error])
  useEffect(() => { setOpenFailure(null) }, [listed])
  // The readiness word and its reason (session-readiness.ts).
  const interrupted = readiness.key === 'interrupted'
  const wordTip = interrupted ? failure?.message ?? session.error ?? t('interruptedHint') : readiness.reason
  const reason = readiness.reason
  const activity = summary?.updatedAt ?? session.updatedAt
  const quiet = readiness.key === 'active' || readiness.key === 'notStarted' || readiness.key === 'unknown'
  const rename = services?.rename ? () => setRenaming(true) : undefined
  return <>
    <li className={css.sessionItem} data-menu-open={menuOpen || undefined}>
      <button ref={row} type="button" className={css.session} data-selected={selected || undefined} data-open-session={session.sessionId}
        aria-disabled={opening || unavailable || undefined} aria-busy={opening || undefined}
        aria-describedby={reason ? reasonId : undefined}
        title={unavailable ? reason : rename ? t('renameHint') : undefined} onClick={open}
        onDoubleClick={(e) => { e.preventDefault(); rename?.() }}
        onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setMenuOpen(true) }}>
        <span className={css.slot} aria-hidden="true" />
        <span className={css.title}>{title}</span>
        <span className={css.sessionMeta}>
          {summary?.running || readiness.key === 'starting' ? <span className={css.runningDot} data-session-state={readiness.key} role="status" aria-label={readiness.word ?? t('active')} /> : null}
          {!summary?.running && readiness.word && !quiet && readiness.key !== 'starting' ? <span className={interrupted ? css.interrupted : css.word} data-session-state={readiness.key} title={wordTip}>{readiness.word}</span> : null}
          {(quiet || !readiness.word) && activity ? <span className={css.sessionTime}>{shortAgo(activity, t)}</span> : null}
          {pinned ? <IconPinFillRegular size={12} className={css.pinMark} aria-label={t('pinned')} /> : null}
        </span>
      </button>
      <span className={css.sessionActions}>
        {pinned && services?.unpin ? <Button className={clsx(css.iconButton, css.sessionAction)} variant="ghost" size="sm" icon={<IconPinOutlineRegular size={14} />} disabled={busy}
          aria-label={t('unpinSession')} title={t('unpinSession')} data-unpin-session={session.sessionId}
          onClick={() => act(() => services.unpin!(session.sessionId))} /> : null}
        <SessionRowMenu sessionId={session.sessionId} title={title} pinned={pinned} t={t} open={menuOpen} setOpen={setMenuOpen}
          canPin={!!(pinned ? services?.unpin : services?.pin)} canArchive={archivable(session)} canDelete={!!onDelete && deletable(session, summary)} canReveal={!!revealPath && !!services?.reveal}
          onPin={() => act(() => (pinned ? services?.unpin : services?.pin)!(session.sessionId))}
          onRename={() => rename?.()}
          onFork={() => { if (onFork) act(onFork) }}
          onCopy={copyId}
          onReveal={() => { if (revealPath && services?.reveal) act(() => services.reveal!(revealPath)) }}
          onCalls={() => onCalls?.()}
          onArchive={archive}
          onDelete={() => setDeleting(true)} />
      </span>
    </li>
    {deleting && onDelete ? <ConfirmDialog onClose={() => setDeleting(false)} title={t('deleteTitle', { session: title })} action={t('deleteAction')}
      labels={{ cancel: t('cancel'), close: t('close'), refusal: refusalLabels(t) }} run={onDelete}>
      <p className={css.confirmBody} data-delete-body="">{t('deleteBody')}</p>
    </ConfirmDialog> : null}
    {renaming && services?.rename ? <RenameSessionDialog sessionId={session.sessionId} title={ownTitle ?? title} t={t} rename={services.rename} onClose={() => setRenaming(false)} /> : null}
    {note ? <li className={clsx(css.notice, note.kind === 'error' && css.error)} data-session-action-note={session.sessionId} role={note.kind === 'error' ? 'alert' : 'status'}>{note.message}</li> : null}
    {reason ? <li className={css.sessionReason} id={reasonId} data-session-reason={readiness.key} data-session-failure={interrupted ? failure?.code : undefined}>
      <span>{reason}</span>
    </li> : null}
    {refusal !== null ? <li className={clsx(css.notice, css.error)} data-archive-refused={session.sessionId}>
      <span role="alert" title={refusal}>{t('archiveRefused')}</span>
      <Button variant="ghost" size="sm" disabled={busy} onClick={archive}>{t('archiveAgain')}</Button>
    </li> : null}
    {openFailure !== null ? <li className={clsx(css.notice, css.error)} data-open-refused={openFailure.sessionId}>
      <span role="alert">{openFailure.code === 'session/not-listed' ? t('notListed') : openFailure.message}</span>
      {/* The notice goes when the open starts again: keep focus on the row it is about. */}
      <Button variant="ghost" size="sm" disabled={opening} onClick={() => { row.current?.focus(); open() }}>{t('openAgain')}</Button>
    </li> : null}
  </>
}

export function refusalLabels(t: ListT): RefusalLabels {
  return {
    category: (kind) => kind === 'usage' ? t('refusalUsage') : kind === 'unavailable' ? t('refusalUnavailable') : kind === 'unknown' ? t('refusalUnknown') : t('refusalRefusal'),
    inTheWay: t('inTheWay'),
    kind: (kind) => kind.charAt(0).toUpperCase() + kind.slice(1),
    phase: (phase) => t('phase', { phase }),
    operation: (op) => t('operation', { op }),
    unsaved: t('unsavedIn'),
  }
}

/**
 * Deletes a Removed project's conversations on this DSH (`projects.removeConversations`);
 * the host refuses while LayerFS still has the project.
 */
export function removeProjectConversations(api: Pick<LayerfsApi, 'op'>, project: Pick<ProjectRow, 'key' | 'projectId'>): Promise<unknown> {
  return api.op('projects.removeConversations', { project: project.key, ...(project.projectId ? { projectId: project.projectId } : {}) })
}

/** One sidebar row (§4). */
function SidebarRow({ item, showStore, hideKey, lastActivity, marks, api, titles, t, services, onChanged }: { item: ProjectItem, showStore: boolean, hideKey: string, lastActivity: number, marks: MarkContext, api: LayerfsApi, titles: Record<string, SessionSummary>, t: ListT, services?: SessionRowServices | undefined, onChanged: () => void }): ReactNode {
  const { row: project, availability } = item
  const [open, setOpen] = useState(false)
  // a project LayerFS no longer has offers no New session (its settings hold Delete conversations)
  const gone = project.catalogState === 'removed'
  const actions = useActions(api, onChanged)
  const storeName = storeOf(project)
  // A name two listed projects share carries its Store, on screen and in every accessible name.
  const label = showStore ? `${nameOf(project)} · ${storeName}` : nameOf(project)
  const read = useProjectSessions(api, project.key, open, project.projectId)
  // its Start <machine> behind the press guard, like every power control
  const startGuard = usePressGuard(`start:${availability.machine ?? ''}:${availability.state}`)
  const selected = api.selectedSessionId()
  // Opening one of its sessions (anywhere: Chat, a fork, a search result) unfolds the project.
  const owner = useOwnership(api, selected ?? '')
  useEffect(() => { if (selected) ownershipStore(api).refresh([selected]) }, [api, selected])
  const holdsSelected = !!selected && ownsSession(project, owner)
  useEffect(() => { if (holdsSelected) setOpen(true) }, [holdsSelected, selected])
  // DSH's pin list is one global array; pinned conversations lead their project, as in DSH's list.
  const pinSource = services?.pinSource ?? NO_PINS
  const pins = useSyncExternalStore(pinSource.subscribe.bind(pinSource), () => pinSource.getSnapshot().pinnedSessionIds)
  const sessions = pinnedFirst(visibleProjectSessions(read.sessions, titles, selected), pins)
  const status = sidebarStatus(project, availability)
  const storeFail = formatSessionFailure(pgStoreFailure(item.store), null, t, storeName, item.store)
  const statusWord = !availability.canRun && status.key === 'storeUnavailable' && storeFail ? storeFail.short : t(status.key)
  const reason = storeFail?.message || availability.reason || t(status.key)
  const blockedTip = t('cannotRun', { reason })
  const sessionReason = !availability.canRun ? blockedTip : actions.busy ? t('openingSession') : undefined
  const startReason = actions.busy ? t('starting') : startGuard.settling ? t('reviewStart') : undefined
  // The open is tracked by SessionLine, which shows DSH's refusal at that row;
  // a success reloads the list (the opening state and the refusal live there).
  // The open changes this project's local rows only: reloading the archive here
  // walked the Store again on every click (a second of the click-to-open wait).
  // The workspace matters: DSH announces a session to clients when it is attached
  // to one, and the client's catalog cannot navigate to an id it has not been
  // announced. Without it the open silently left the pane on New Session.
  const resume = (sessionId: string) => api.op('sessions.open', { sessionId, project: project.key, workspaceId: api.selectedWorkspaceId() }).then(() => { read.reloadLocal() })
  const where = item.runsOn.join(', ')
  const archiveFail = read.error ? formatSessionFailure(null, errorMessage(read.error, t), t, storeName, item.store) : null
  const hasInterruptedFailure = sessions.some((s) => s.executionState === 'interrupted' && !!formatSessionFailure(s.failure, s.error, t, storeName, item.store))
  const activeProject = selected !== undefined && sessions.some((s) => s.sessionId === selected)
  return <li data-layerfs-project={idOf(project)} data-ready={availability.canRun || undefined} className={css.projectItem}>
    <div className={clsx(css.projectRow, !availability.canRun && css.inactive)} data-open={open || undefined} data-active={activeProject || undefined} data-actions={availability.canStart || gone ? 2 : 3}>
      <button className={css.projectToggle} type="button"
        title={`${nameOf(project)} · ${storeName}${where ? ` · ${where}` : ''} · ${marksTip(item, marks)}${lastActivity ? ` · ${t('lastSessionTip', { ago: ago(lastActivity, t) })}` : ''}`} aria-expanded={open} aria-label={t('expandProject', { project: label })} onClick={() => setOpen(!open)}>
        <LeadingSlot open={open} />
        <span className={css.title}>{nameOf(project)}{showStore ? <span className={css.store}> · {storeName}</span> : null}</span>
        {gone
          ? <span className={css.tag} title={blockedTip}>{statusWord}</span>
          : !availability.canRun && availability.state !== 'checking'
            ? <span className={clsx(css.why, storeFail && css.whyError)} title={blockedTip}>{statusWord}</span>
            : null}
      </button>
      <span className={css.rowActions}>
        <Button className={css.iconButton} variant="ghost" size="sm" icon={<IconSettingsOutlineRegular size={14} />} aria-label={t('configure', { project: label })} title={t('configure', { project: label })}
          onClick={() => projectDialog.open({ mode: 'configure', project: { key: project.key, projectId: project.projectId, name: nameOf(project), store: storeName } })} />
        {/* Home's row menu, plus Hide from sidebar (only hides the row in this browser: nothing is deleted, a newer session shows it again) */}
        <MoreMenu className={css.iconButton} label={t('projectMore', { project: label })}>
          {(close) => <>
            {gone ? null : <MenuItemButton icon={<IconChevronRightOutlineRegular size={14} />} onSelect={() => { close(); openStorage(api, `project:${project.key}`) }}>{t('openInHome')}</MenuItemButton>}
            <MenuItemButton icon={<IconCloseOutlineRegular size={14} />} onSelect={() => { close(); sidebarHidden.hide(hideKey) }}>{t('hideProject', { project: label })}</MenuItemButton>
          </>}
        </MoreMenu>
        {/* While the new session opens the button stays focusable (aria-disabled, presses ignored): disabling it dropped focus to the page. */}
        {availability.canStart || gone ? null : <Button className={css.iconButton} variant="ghost" size="sm" disabled={!availability.canRun} aria-disabled={actions.busy || undefined} icon={<IconPlusOutlineRegular size={14} />}
          aria-label={t('newSession', { project: label })} aria-description={sessionReason} title={sessionReason ?? t('newSession', { project: label })}
          onClick={() => { if (actions.busy) return; setOpen(true); void actions.create(project) }} />}
        {availability.canStart
          ? <Button className={css.start} variant="ghost" size="sm" disabled={actions.busy || startGuard.settling} aria-disabled={startGuard.settling || undefined} title={startReason} aria-description={startReason} aria-label={t('startMachineFor', { machine: availability.machine ?? '', project: label })} onClick={startGuard(() => void actions.start(availability.machine!))}>{t('startNamed', { machine: availability.machine ?? '' })}</Button>
          : null}
      </span>
    </div>
    <ActionError api={api} t={t} error={actions.error} store={storeName} storeRow={item.store} />
    {open ? <ul className={css.sessions}>
      {read.error ? <li className={css.notice}>
        <span role="alert">{t('archiveFailed', { message: archiveFail ? (hasInterruptedFailure ? archiveFail.short : archiveFail.message) : errorMessage(read.error, t) })}</span>
        <span className={css.noticeActions}>
          {archiveFail?.openStore && !hasInterruptedFailure ? <button type="button" className={css.inlineLink} onClick={() => openStorage(api, `store:${archiveFail.store ?? storeName}`)}>{t('sfOpenStore')}</button> : null}
          <button type="button" className={css.inlineLink} onClick={read.reload}>{t('retry')}</button>
        </span>
      </li> : read.loading && !read.loaded ? <li className={css.notice}>{t('archiveLoading')}</li> : null}
      {sessions.length ? sessions.map((session) => {
        const ownTitle = titles[session.sessionId]?.title || session.title || ''
        const title = ownTitle || t('untitled')
        const readiness = sessionReadiness(session, availability, storeName, t, item.store)
        const sessionFail = readiness.key === 'interrupted' ? formatSessionFailure(session.failure, session.error, t, storeName, item.store) : null
        return <SessionLine key={session.sessionId} session={session} title={title} ownTitle={ownTitle} selected={selected === session.sessionId} t={t}
          readiness={readiness}
          failure={sessionFail}
          summary={titles[session.sessionId]}
          services={services}
          revealPath={titles[session.sessionId]?.cwd}
          onOpen={() => resume(session.sessionId)}
          onArchive={() => archiveConversation(api, session.sessionId).then((refusal) => { if (refusal === null) read.reload(); return refusal })}
          onDelete={() => deleteConversation(api, session.sessionId).then(() => { read.reload(); onChanged() })}
          onFork={() => forkProjectSession(api, session.sessionId).then(() => { read.reload(); onChanged() })}
          onCalls={() => showSessionCalls(api, session.sessionId)} />
      }) : !read.error && !read.loading ? <li className={css.notice}>{t('noSessions')}</li> : null}
    </ul> : null}
  </li>
}

/** The projects with sessions the catalog does not list (sorted keys joined), or '' when there are none. */
export function missingKey(rows: readonly { row: { key: string, catalogState?: unknown } }[], catalog: readonly { key: string }[] | null): string {
  return rows.filter((r) => !r.row.catalogState && !catalog?.some((p) => p.key === r.row.key)).map((r) => r.row.key).sort().join('\n')
}

/** The sidebar's projects with their Store, machine and availability, and the catalog's size. */
export function useSidebarProjects(api: LayerfsApi, sessionSource?: SessionSource) {
  const summaries = useSummaries(sessionSource)
  const hidden = useSyncExternalStore(sidebarHidden.subscribe, sidebarHidden.get)
  const shown = useSyncExternalStore(sidebarHidden.subscribe, sidebarHidden.getShown)
  const data = useProjectData(api)
  const recent = useRecent(api)
  const rows = recent.data ? sidebarProjects(recent.data.projects, data.catalog.data ? data.catalog.data.rows : null, hidden, data.liveStores, shown) : null
  // A project with sessions the catalog doesn't list yet (just created): read the catalog again,
  // once per such set of projects. A catalog read that still lacks them (or was refused) is a
  // result, not a reason to read again on the next sessions poll.
  const missing = missingKey(rows ?? [], data.catalog.data?.rows ?? null)
  const asked = useRef<string | null>(null)
  useEffect(() => { if (missing && asked.current !== missing) { asked.current = missing; data.catalog.reload() } }, [missing])
  return {
    // lastActivity is when its newest session ran; a project added without one has none to show
    items: rows?.map((r) => ({ ...data.item(r.row), showStore: r.showStore, hideKey: r.hideKey, sessionCount: r.sessions, lastActivity: r.sessions ? r.lastActivity : 0 })) ?? null,
    /** A catalog row joined to its Store and machines (the chooser's rows). */
    item: data.item,
    marks: { platformOf: data.platformOf, hostOs: data.hostOs },
    /** Every project LayerFS lists (Projects in sidebar offers them), and when each was last used here. */
    catalog: data.catalog.data?.rows ?? null,
    lastUsed: (key: string, projectId?: string) => Math.max(0, ...(recent.data?.projects ?? []).filter((r) => (projectId && r.projectId === projectId) || r.project === key).map((r) => r.lastActivity)),
    /** How many conversations it has on this DSH. */
    sessionsOf: (key: string, projectId?: string) => (recent.data?.projects ?? []).filter((r) => (projectId && r.projectId === projectId) || r.project === key).reduce((n, r) => n + r.sessionIds.length, 0),
    error: recent.error ?? data.catalog.error,
    titles: summaries.byId,
    /** `projects.recent`, for the header search (every conversation this DSH has, by project). */
    recent: recent.data?.projects ?? null,
    /** A recent row's project name, from the catalog when it lists it. */
    projectName: (r: RecentProject) => { const row = data.catalog.data?.rows.find((p) => (r.projectId && p.projectId === r.projectId) || p.key === r.project); return row ? nameOf(row) : r.project.split('/')[1] ?? r.project },
    /** Opens one of this DSH's project conversations (a search result). */
    open: (sessionId: string, project: string) => api.op('sessions.open', { sessionId, project, workspaceId: api.selectedWorkspaceId() }),
    reload: () => { recent.reload(); data.reload() },
  }
}
export type SidebarData = ReturnType<typeof useSidebarProjects>

/** Rows the sidebar shows before Show N more. */
export const SIDEBAR_FOLD = 8

/** The sidebar's LayerFS list (§4): project rows, folded after SIDEBAR_FOLD (the selected session's project always shows). */
export function SidebarProjects({ api, t, data, services }: { api: LayerfsApi, t: ListT, data: SidebarData, services?: SessionRowServices | undefined }): ReactNode {
  const { items } = data
  const [all, setAll] = useState(false)
  const folding = !!items && items.length > SIDEBAR_FOLD + 1
  const listed = items && folding && !all ? items.slice(0, SIDEBAR_FOLD) : items
  return <div className={css.tree}>
    {data.error ? <div className={css.notice} role="alert">{t('failed', { message: errorMessage(data.error, t) })}<Button variant="ghost" size="sm" onClick={data.reload}>{t('retry')}</Button></div> : null}
    {!items && !data.error && <SkeletonRows rows={3} label={t('loading')} className={css.notice} />}
    {items && (!items.length ? <div className={css.empty}>
      <div className={css.notice}>{t('emptyRecent')}</div>
      <div className={css.emptyActions}>
        <Button variant="outline" size="sm" icon={<IconPlusOutlineRegular size={14} />} onClick={() => projectDialog.open({ mode: 'new' })}>{t('newProject')}</Button>
      </div>
    </div> : <>
      <ul className={css.projects}>{(listed ?? []).map((item) => <SidebarRow key={idOf(item.row)} item={item} showStore={item.showStore} hideKey={item.hideKey} lastActivity={item.lastActivity} marks={{ t, ...data.marks }} api={api} titles={data.titles} t={t} services={services} onChanged={data.reload} />)}</ul>
      {folding ? <button type="button" className={css.foldRow} aria-expanded={all} onClick={() => setAll(!all)}>
        {all ? <IconChevronUpOutlineRegular size={12} /> : <IconChevronDownOutlineRegular size={12} />}
        <span>{all ? t('showFewer') : t('showMore', { n: items.length - SIDEBAR_FOLD })}</span>
      </button> : null}
    </>)}
  </div>
}
