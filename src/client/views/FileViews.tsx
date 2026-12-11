/**
 * Files and History conversation views (docs/specs/sessions-bind-by-use.md
 * §3): the active project of the root session (the picker's choice, else the
 * first one bound) in the shared file views. Files opens on the session's
 * newest written Branch of that project, else `main`; History shows the
 * session's own Branches by default.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import clsx from 'clsx'

import type { LayerfsApi } from '../api.ts'
import { callerMatches, dshCallerTree } from '../../shared/logs.ts'
import { ErrorState, Loading } from '../files/States.tsx'
import { ProjectFiles } from '../files/ProjectFiles.tsx'
import { ProjectHistory } from '../files/ProjectHistory.tsx'
import { AuthorNames } from '../files/authors.tsx'
import { openStorage } from '../projects/navigation.ts'
import { parseFocus, useRootState, useSessionName, useSessionRoot, type SessionsSource, type SessionStateView, type ViewFocus } from './hooks.ts'
import type { LiveStepsSource } from './live-step.ts'
import type { Translate } from './locale.ts'
import { ProjectPicker } from './ProjectPicker.tsx'
import { hasBound, openingBranch, sessionProjectsStore, useActiveProject, useSessionProjects, type SessionProject } from './session-projects.ts'
import pcss from './project.module.css'
import type { StorageT } from '../storage/locale.ts'
import type { MachinesPageProps } from '../machines/context.tsx'
import css from './views.module.css'

export const FILES_VIEW = 'layerfs-files'
export const HISTORY_VIEW = 'layerfs-history'
export const SANDBOX_VIEW = 'layerfs-sandbox'
export const STATS_VIEW = 'layerfs-stats'

/** What each view's registration injects. */
export interface ViewInjected {
  sessionId: string
  api: LayerfsApi
  t: Translate
  /** The Storage page's copy, for the views that mount its panels (Stats). */
  storageT: StorageT
  /** The Machines face, for the Workspaces tab's Workspace pane and Mount form (the Sandbox page's). */
  machines: MachinesBase
  /** Its live sources: the slot binds them as `useMachines`, `useCreations`… (DSH's inject `hooks` compartment). */
  hooks?: unknown
  sessions: SessionsSource | undefined
  /** The running assistant step's streamed text (client-only; absent without a live session feed). */
  liveStep?: LiveStepsSource
  /** Hides the chat composer until the returned release runs. */
  hideComposer: () => () => void
}

/** LayerFS views have no composer: hide it while the view is mounted. */
export function useNoComposer(hideComposer: () => () => void, hide = true): void {
  useEffect(() => (hide ? hideComposer() : undefined), [hideComposer, hide])
}

/** DSH's owner share of a `conversation.view` entry. */
export interface ViewOwner {
  viewRequest?: { view: string, focus: string } | null
  openView?: (view: string, focus: string) => void
  completeViewRequest?: () => void
}

/** The Machines face without its live hooks (the slot binds those). */
export type MachinesBase = Omit<MachinesPageProps, MachineHook>
type MachineHook = 'useMachines' | 'useStartups' | 'useRuntime' | 'useConnected' | 'useCreations'

export type ViewProps = ViewInjected & ViewOwner & Partial<Pick<MachinesPageProps, MachineHook>>

/** Loading, refusal and "not a project" states the session.state views share (Workspaces). */
export function Gate({ state, t, children }: {
  state: ReturnType<typeof useRootState>
  t: Translate
  children: (view: SessionStateView) => ReactNode
}): ReactNode {
  const { view, error, reload } = state
  if (!view && error) return <div className={css.frame}><ErrorState title={t('readFailed')} error={error} retryLabel={t('retry')} onRetry={reload} /></div>
  if (!view) return <div className={css.frame}><Loading label={t('loading')} /></div>
  return children(view)
}

/** The empty state of a conversation that has not used a LayerFS project. */
export function NoProject({ t }: { t: Translate }): ReactNode {
  return (
    <div className={clsx(css.frame, css.empty)} data-no-project="">
      <p className={css.emptyTitle}>{t('notProjectTitle')}</p>
      <p className={css.emptyBody}>{t('notProjectBody')}</p>
    </div>
  )
}

/**
 * What every project tab reads: the root session, its bound projects
 * (`session.projects`), the active one (the person's pick, else the first
 * bound) and a content tick that follows the root's checkpoints.
 */
export function useProjectSession(api: LayerfsApi, sessionId: string, sessions: SessionsSource | undefined) {
  const root = useSessionRoot(api, sessionId, sessions)
  const entry = useSessionProjects(api, root.root)
  const list = entry.projects ?? NO_PROJECTS
  const [active, setActive] = useActiveProject(root.root, list)
  const activeProject = list.find((p) => p.project === active) ?? null
  const retry = useCallback(() => sessionProjectsStore(api).retry(root.root), [api, root.root])
  return { ...root, entry, list, bound: hasBound(list), active, activeProject, setActive, retry }
}
export type ProjectSession = ReturnType<typeof useProjectSession>
const NO_PROJECTS: readonly SessionProject[] = []

/** Loading, refusal and "no project yet" states of the project tabs; renders `children` with the active project. */
export function ProjectGate({ ps, t, children }: { ps: ProjectSession, t: Translate, children: (active: SessionProject) => ReactNode }): ReactNode {
  const { entry, activeProject, bound } = ps
  if (!entry.projects && entry.state === 'unknown') return <div className={css.frame}><ErrorState title={t('projectsReadFailed')} error={entry.error} retryLabel={t('retry')} onRetry={ps.retry} /></div>
  if (!entry.projects) return <div className={css.frame}><Loading label={t('loading')} /></div>
  if (!bound || !activeProject) return <NoProject t={t} />
  return children(activeProject)
}

/**
 * A project tab's header row: the phone's crumb and the tab's own controls,
 * and a Retry while the last `session.projects` read failed. The project picker
 * is in the Session title row (HeaderProjectPicker below).
 */
export function ProjectHead({ ps, t, label, children }: { ps: ProjectSession, t: Translate, label: string, children?: ReactNode }): ReactNode {
  // Nothing but the phone's crumb (hidden on wider panes): no row, so no empty band and gap under DSH's tabs.
  if (!children && ps.entry.state !== 'unknown') return <ViewCrumb label={label} t={t} />
  return (
    <div className={pcss.head}>
      <ViewCrumb label={label} t={t} />
      {children}
      {ps.entry.state === 'unknown' ? (
        <span className={css.muted} role="status">{t('projectsStale')} <button type="button" className={css.linkButton} onClick={ps.retry}>{t('retry')}</button></span>
      ) : null}
    </div>
  )
}

/**
 * The project picker in the Session title row beside the agent preset (`conversation.session.header.actions`):
 * one for the session, on every tab. It shares the active project with the tabs
 * (the per-root choice in session-projects.ts) and renders nothing while no project is bound.
 */
export function HeaderProjectPicker({ api, sessionId, sessions, t }: { api: LayerfsApi, sessionId: string, sessions: SessionsSource | undefined, t: Translate }): ReactNode {
  const ps = useProjectSession(api, sessionId, sessions)
  return <ProjectPicker list={ps.list} active={ps.active} onPick={ps.setActive} onOpenPage={(project) => openStorage(api, `project:${project}`)} t={t} />
}

/** Take this view's focus request once; a focus naming one of the session's projects makes it the active one. */
export function useFocus(id: string, { viewRequest, completeViewRequest }: ViewOwner, ps?: ProjectSession): [ViewFocus | null, number] {
  const [focus, setFocus] = useState<[ViewFocus | null, number]>([null, 0])
  useEffect(() => {
    if (!viewRequest || viewRequest.view !== id) return
    const next = parseFocus(viewRequest.focus)
    if (next?.project && ps?.list.some((p) => p.project === next.project)) ps.setActive(next.project)
    setFocus(([, n]) => [next, n + 1])
    completeViewRequest?.()
  }, [id, viewRequest, completeViewRequest]) // eslint-disable-line react-hooks/exhaustive-deps
  return focus
}

/** A phone's one-line "Files · this session": the strip collapses the tab into its More menu. */
export function ViewCrumb({ label, t }: { label: string, t: Translate }): ReactNode {
  return (
    <span className={css.viewCrumb}>
      <span className={css.viewCrumbName}>{label}</span>
      <span className={css.crumbSep}>·</span>
      <span>{t('sessionWorkspace')}</span>
    </span>
  )
}

export function FilesView(props: ViewProps): ReactNode {
  const { api, t, sessionId, sessions } = props
  const ps = useProjectSession(api, sessionId, sessions)
  // Hide the composer only once the session is confirmed to use a project:
  // a DSH pane in split view keeps it, as the audit Trajectory does.
  useNoComposer(props.hideComposer, ps.bound)
  const [focus, n] = useFocus(FILES_VIEW, props, ps)
  const name = useSessionName(sessions)
  return (
    <AuthorNames name={name}>
    <ProjectGate ps={ps} t={t}>
      {(active) => {
        // the session's newest written Branch of this project, else main (the picker inside offers the rest)
        const branch = openingBranch(active)
        const pinned = focus && (!focus.project || focus.project === active.project) ? focus : null
        return (
          <div className={css.frame}>
            <ProjectHead ps={ps} t={t} label={t('tabFiles')} />
            <div className={css.fill}>
              {/* keyed by the session's newest Branch too: a new task Branch (or a restore) opens there */}
              <ProjectFiles key={`${active.project}:${n}:${branch}`} api={api} project={active.project} t={t} tick={ps.contentTick}
                initialBranch={pinned?.branch ?? branch} initialPin={pinned?.commit} initialPath={pinned?.path} />
            </div>
          </div>
        )
      }}
    </ProjectGate>
    </AuthorNames>
  )
}

export function HistoryView(props: ViewProps): ReactNode {
  const { api, t, sessionId, sessions, openView } = props
  const ps = useProjectSession(api, sessionId, sessions)
  useNoComposer(props.hideComposer, ps.bound)
  // The Trajectory tab opens a version here: `{project, branch, commit}`.
  const [focus, n] = useFocus(HISTORY_VIEW, props, ps)
  const name = useSessionName(sessions)
  const tree = dshCallerTree(ps.root)
  return (
    <AuthorNames name={name}>
    <ProjectGate ps={ps} t={t}>
      {(active) => {
        const pinned = focus && (!focus.project || focus.project === active.project) ? focus : null
        const mine = new Set(active.branch ? [active.branch] : [])
        return (
          <div className={css.frame}>
            <ProjectHead ps={ps} t={t} label={t('tabHistory')} />
            <div className={css.fill}>
              {/* keyed by the session's newest Branch too, like Files: a new task Branch (or a restore) opens there */}
              <ProjectHistory key={`${active.project}:${n}:${openingBranch(active)}`} api={api} project={active.project} t={t} tick={ps.contentTick}
                initialBranch={pinned?.branch ?? active.branch ?? undefined} initialCommit={pinned?.commit}
                // "by this session", on by default: the Branches the session wrote, or holding a Commit by one of its callers
                sessionFilter={{ label: t('historyBySession'), keep: (branch, commits) => mine.has(branch) || commits.some((c) => callerMatches(c.caller ?? undefined, tree)) }}
                onOpenFile={openView ? (branch, path, pin) => openView(FILES_VIEW, JSON.stringify({ project: active.project, branch, path, commit: pin })) : undefined} />
            </div>
          </div>
        )
      }}
    </ProjectGate>
    </AuthorNames>
  )
}
