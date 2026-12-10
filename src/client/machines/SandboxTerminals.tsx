/**
 * The Sandbox page's Workspaces tab (docs/specs/sandbox-terminals.md) as an
 * IDE: a sidebar of the Sandbox's Workspaces (state dot, name, change count,
 * Branch; ↑↓ moves) with New workspace (+) and the slots used, and the chosen
 * Workspace's terminal filling the rest, under its strip of icon buttons and
 * figure chips (TerminalPane `layout="ide"`). No views to pick. On a phone the
 * sidebar folds into a picker above the terminal.
 *
 * "New workspace" mounts a Branch of any project the Sandbox's machine can
 * reach (records layout 4: a Sandbox is bound to no project; the mount names
 * it, and the first mount from a Store starts that Store's daemon).
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { Button, IconBranchOutlineRegular, IconClockOutlineRegular, IconPlusOutlineRegular, Input, SegmentedControl, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import clsx from 'clsx'
import { enc } from '../api.ts'
import { StatusDot } from '../ui/StatusDot.tsx'
import { Field, MenuSelect, Refusal, touchField, touchSegments } from '../ui/index.tsx'
import { filesApi } from '../files/api.ts'
import { LayerfsGlyph } from '../overview/glyph.tsx'
import type { CommitInfo } from '../files/types.ts'
import { useMachinesContext } from './context.tsx'
import { bytes, fullStoreOf, overlayCount, overlayDirty, workspaceName, workspaceUse, type ProjectSummary, type SandboxInfo, type WorkspaceInfo } from './model.ts'
import { PANE_MIN_HEIGHT, mountedWorkspace, orderWorkspaces } from './terminal.ts'
import { COMMIT_ID, branchGroups, forkName, mountableProjects, readRecents, recentPicks, saveRecent, shortCommit, type MountedPick, type RecentPick, type StoreGroup } from './mount-form.ts'
import { askWorkspaceView, TerminalPane, type WorkspaceView } from './TerminalPane.tsx'
import { recordUsage, type UsageTrack } from './workspace-usage.ts'
import { SandboxGlyph } from './icons.tsx'
import { DialogFrame } from '../ui/DialogFrame.tsx'
import { MachineEmpty } from './states.tsx'
import css from './terminal.module.css'
import mcss from './machines.module.css'
import { workspaceOffer } from './notices.ts'
import { busyLabel } from './BusyLabel.tsx'
import { branchLabel as branchWords } from '../files/labels.ts'

const NAME = /^[a-z0-9][a-z0-9._-]{0,62}$/
/** Space kept under the IDE, in CSS px. */
const BOTTOM_PX = 24
/** The chosen Workspace, per Sandbox, for this browser. */
const PICK_KEY = 'dsh-layerfs:sandbox-workspace:'

/** The Workspace last asked for in `sandbox` (`openWorkspaceAt`), if any. */
export function pickedWorkspace(sandbox: string): string | null { return readPick(sandbox) }
function readPick(sandbox: string): string | null {
  try { return localStorage.getItem(PICK_KEY + sandbox) } catch { return null }
}
function savePick(sandbox: string, ws: string): void {
  try { localStorage.setItem(PICK_KEY + sandbox, ws) } catch { /* a blocked store keeps the first */ }
}

/**
 * Show `ws` on the `view` tab the next time this browser opens the Sandbox's Workspaces tab:
 * call it, then open the Sandbox on 'workspace' (a Peek's Changes button). A Workspace no longer
 * mounted then shows the first one, on its terminal.
 */
export function openWorkspaceAt(sandbox: string, ws: string, view: WorkspaceView = 'terminal'): void {
  savePick(sandbox, ws)
  askWorkspaceView(sandbox, ws, view)
}

/** The IDE's height: from its top to the bottom of the window, measured again when either moves. */
function useFillHeight(): { ref: (el: HTMLDivElement | null) => void, height: number | null } {
  const [el, setEl] = useState<HTMLDivElement | null>(null)
  const [height, setHeight] = useState<number | null>(null)
  useLayoutEffect(() => {
    if (!el) return
    let frame = 0
    const measure = () => {
      frame = 0
      const next = Math.max(PANE_MIN_HEIGHT + 120, Math.floor(window.innerHeight - el.getBoundingClientRect().top - BOTTOM_PX))
      setHeight((h) => (h === next ? h : next))
    }
    const later = () => { if (!frame) frame = requestAnimationFrame(measure) }
    measure()
    const observer = new ResizeObserver(later)
    observer.observe(el)
    window.addEventListener('resize', later)
    return () => { observer.disconnect(); window.removeEventListener('resize', later); cancelAnimationFrame(frame) }
  }, [el])
  return { ref: setEl, height }
}

/** Each Workspace's CPU track, stepped once per sandbox.get answer. */
export function useUsageTracks(workspaces: readonly WorkspaceInfo[]): ReadonlyMap<string, UsageTrack> {
  const [tracks, setTracks] = useState<ReadonlyMap<string, UsageTrack>>(() => new Map())
  useEffect(() => { setTracks(recordUsage(workspaces)) }, [workspaces])
  return tracks
}

/** `focus`: a Workspace to show and focus (its page of terminals too); a new `n` asks again. */
export function SandboxTerminals({ info, uiState, machineTitle, onChanged, focus, onOpenFiles, onViewFiles, onStartMachine }: {
  info: SandboxInfo | null
  uiState?: string | undefined
  machineTitle?: string | undefined
  onChanged: () => void
  focus?: { ws: string, n: number } | null | undefined
  onOpenFiles?: (() => void) | undefined
  onViewFiles?: (() => void) | undefined
  onStartMachine?: ReactNode | undefined
}): ReactNode {
  const { t } = useMachinesContext()
  if (uiState === 'stopped') {
    return (
      <MachineEmpty
        icon={<SandboxGlyph size={22} />}
        title={t('termStoppedEmpty')}
        action={onViewFiles ? <Button variant="primary" size="sm" onClick={onViewFiles}>{t('actViewLeft')}</Button> : undefined}
        data-terminals-state="stopped"
      />
    )
  }
  if (uiState === 'machineDown') {
    return (
      <MachineEmpty
        icon={<SandboxGlyph size={22} />}
        title={t('termMachineDownEmpty', { machine: machineTitle ?? info?.machine ?? '' })}
        action={onStartMachine}
        data-terminals-state="machineDown"
      />
    )
  }
  if (!info) return null
  return <SandboxTerminalsLive info={info} onChanged={onChanged} focus={focus} onOpenFiles={onOpenFiles} />
}

function SandboxTerminalsLive({ info, onChanged, focus, onOpenFiles }: {
  info: SandboxInfo, onChanged: () => void, focus?: { ws: string, n: number } | null | undefined, onOpenFiles?: (() => void) | undefined
}): ReactNode {
  const { t } = useMachinesContext()
  const reachable = info.state === 'ready' && !info.refusal && !info.unread
  const workspaces = useMemo(() => orderWorkspaces(reachable || info.workspaces.length ? info.workspaces : []), [info.workspaces, reachable])
  // "n of N": what sandbox.get says a Sandbox holds, else the constant it had before it said;
  // records layout 4: up to N per Store daemon, so the count stands alone and only all-full stops a mount
  const use = workspaceUse(info, workspaces.length)
  const capacity = use.capacity
  // a Sandbox whose daemon is gone never takes a Workspace: no New workspace; otherwise off with its reason
  const offer = workspaceOffer(info, workspaces.length, use.perStore ? (use.full ? workspaces.length : Infinity) : capacity)
  const canAdd = offer.show && offer.why === null
  const overlays = useMemo(() => {
    const sizes = workspaces.map((w) => w.overlayBytes).filter((n): n is number => typeof n === 'number')
    return sizes.length ? sizes.reduce((a, b) => a + b, 0) : null
  }, [workspaces])
  const tracks = useUsageTracks(workspaces)
  const [pick, setPickState] = useState<string | null>(() => readPick(info.name))
  const setPick = useCallback((ws: string) => { setPickState(ws); savePick(info.name, ws) }, [info.name])
  const [adding, setAdding] = useState(false)
  const [announce, setAnnounce] = useState('')
  // changed-file counts the pane reads when LayerFS's Sandbox read has no dirty figure (same as the chat's Workspace cards)
  const [counts, setCounts] = useState<Record<string, number>>({})
  const fill = useFillHeight()
  // the chosen Workspace while it is mounted, else the first
  const current = workspaces.find((w) => w.ws === pick) ?? workspaces[0] ?? null
  const reportCount = useCallback((n: number) => { const ws = current?.ws; if (ws) setCounts((c) => (c[ws] === n ? c : { ...c, [ws]: n })) }, [current?.ws])
  // a Workspace asked for from elsewhere on the page (Overview's Terminal, Files' "Open terminal")
  useEffect(() => { if (focus) { setAdding(false); setPick(focus.ws) } }, [focus?.ws, focus?.n])
  const say = useCallback((text: string) => setAnnounce(text), [])
  const tabId = (ws: string) => `lfs-ws-${ws.replace(/[^a-zA-Z0-9_-]/g, '_')}`

  const onListKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return
    if (!workspaces.length) return
    e.preventDefault()
    const at = Math.max(0, workspaces.findIndex((w) => w.ws === current?.ws))
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? workspaces.length - 1 : (at + (e.key === 'ArrowDown' ? 1 : -1) + workspaces.length) % workspaces.length
    const ws = workspaces[next]!
    setPick(ws.ws)
    document.getElementById(tabId(ws.ws))?.focus()
  }
  const newWorkspace = offer.show ? (
    <Tooltip label={offer.why ? t(offer.why === 'termFull' && use.perStore ? 'termFullStores' : offer.why, { cap: String(capacity) }) : t('termNewWorkspace')}>
      <Button size="sm" className={css.iconButton} aria-label={t('termNewWorkspace')} aria-pressed={adding || undefined} icon={<IconPlusOutlineRegular size={14} />}
        disabled={!canAdd} data-new-workspace={offer.why ?? 'on'} onClick={() => setAdding(true)} />
    </Tooltip>
  ) : null
  const dialog = adding ? (
    <MountWorkspaceDialog info={info} taken={workspaces.map((w) => w.name).filter((n): n is string => !!n)}
      onClose={() => setAdding(false)} onMounted={(ws) => { setAdding(false); setPick(ws); onChanged() }} />
  ) : null

  return (
    <div className={css.ideWrap}>
    <div ref={fill.ref} className={css.ide} style={fill.height != null ? { height: fill.height } : undefined} data-ws-ide>
      <nav className={css.side} aria-label={t('tabWorkspaces')}>
        <div className={css.sideHead}>
          <span className={css.sideTitle}>{t('tabWorkspaces')}</span>
          <span className={css.sideCount} title={t(use.perStore ? 'sbWorkspaceCountPerStore' : 'sbWorkspaceCount', { n: String(workspaces.length), cap: String(capacity) })} data-ws-count>
            {use.perStore ? workspaces.length : `${workspaces.length}/${capacity}`}
          </span>
          <span className={css.spacer} />
          {newWorkspace}
        </div>
        <div className={css.sideList} role="tablist" aria-orientation="vertical" aria-label={t('tabWorkspaces')} onKeyDown={onListKey}>
          {workspaces.map((ws) => {
            const on = ws.ws === current?.ws
            const runs = (ws.running?.length ?? 0) > 0
            const n = ws.dirty != null ? (overlayDirty(ws.dirty) ? overlayCount(ws.dirty) : 0) : (counts[ws.ws] ?? 0)
            return (
              <button key={ws.ws} id={tabId(ws.ws)} type="button" role="tab" aria-selected={on} tabIndex={on ? 0 : -1}
                aria-controls="lfs-ws-editor" className={css.sideItem} data-ws-item={ws.ws} onClick={() => setPick(ws.ws)}>
                <span className={css.sideDot}><StatusDot state={runs ? 'ongoing' : 'idle'} size={7} /></span>
                <span className={css.sideName}>{workspaceName(ws)}</span>
                {ws.pendingMerge
                  ? <span className={css.sideBadge} data-tone="warning" title={t('wsMergePending')}>!</span>
                  : n > 0 ? <span className={css.sideBadge} data-tone="warning" title={t('wsUncommitted', { n: String(n) })}>{n}</span> : null}
                {ws.branch ? <span className={css.sideBranch} title={ws.branch}><IconBranchOutlineRegular size={11} /><span className={css.sideBranchText}>{ws.branch}</span></span> : null}
              </button>
            )
          })}
          {!workspaces.length && <p className={css.sideEmpty}>{t('termNoWorkspaces')}</p>}
        </div>
        <div className={css.sideFoot}>
          <span className={css.capacity} aria-hidden="true"><span style={{ width: `${(use.share * 100).toFixed(1)}%` }} /></span>
          {overlays != null && <span className={css.sideFootSize} title={t('wsOverlayTotal', { size: bytes(overlays) })} data-ws-overlays>{bytes(overlays)}</span>}
        </div>
      </nav>

      {/* a phone: the sidebar folds into a picker above the terminal */}
      <div className={css.picker}>
        <MenuSelect value={current?.ws ?? ''} label={t('tabWorkspaces')} className={touchField}
          options={workspaces.map((ws) => ({ value: ws.ws, label: `${workspaceName(ws)}${overlayDirty(ws.dirty) ? ` · ${overlayCount(ws.dirty)}` : ''}` }))}
          onChange={(v) => setPick(v)} disabled={!workspaces.length} />
        {newWorkspace}
      </div>

      <div id="lfs-ws-editor" className={css.editor} role="tabpanel" aria-labelledby={current ? tabId(current.ws) : undefined}>
        {current ? (
            <TerminalPane key={current.ws} layout="ide" sandbox={info.name} ws={current} canRun={reachable} maximized={false} active
              onFocus={() => {}} onMaximize={() => {}} onChanged={onChanged} onAnnounce={say} onOpenFiles={onOpenFiles} track={tracks.get(current.ws)} onCount={reportCount} />
          )
          : (
            <MachineEmpty icon={<SandboxGlyph size={22} />} title={t('termNoWorkspaces')}
              action={canAdd ? <Button variant="outline" size="sm" icon={<IconPlusOutlineRegular size={12} />} onClick={() => setAdding(true)}>{t('termNewWorkspace')}</Button> : undefined} />
          )}
      </div>
    </div>
    <div className={clsx(css.srOnly)} aria-live="polite">{announce}</div>
    {dialog}
    </div>
  )
}

/** All of `project`'s Branch names (main included; branchGroups sorts them); null until they are read. */
function useBranches(project: string | null | undefined): { names: string[] | null, error: unknown } {
  const { api } = useMachinesContext()
  // tagged with the project they were read for, so a switch never shows the last project's
  const [read, setRead] = useState<{ project: string, names: string[] | null, error: unknown } | null>(null)
  useEffect(() => {
    if (!project) return
    let live = true
    void (async () => {
      try {
        const all: string[] = []
        for (let pos: string | null = '0', n = 0; pos !== null && n < 20; n++) {
          const listed: { items: { name: string }[], next: string | null } = await api.call('GET', `/api/projects/${enc(project)}/branches?pos=${enc(pos)}`)
          all.push(...listed.items.map((b: { name: string }) => b.name))
          pos = listed.next ?? null
        }
        if (live) setRead({ project, names: all, error: null })
      } catch (e) { if (live) setRead({ project, names: null, error: e }) }
    })()
    return () => { live = false }
  }, [api, project])
  if (!project) return { names: [], error: null }
  return read?.project === project ? { names: read.names, error: read.error } : { names: null, error: null }
}

/** The newest Commits of `branch` (the History tab's read), only while `on`; null until read. */
function useCommits(project: string, branch: string, on: boolean): { items: CommitInfo[] | null, error: unknown } {
  const { api } = useMachinesContext()
  const key = `${project}\u0000${branch}`
  const [read, setRead] = useState<{ key: string, items: CommitInfo[] | null, error: unknown } | null>(null)
  useEffect(() => {
    if (!on || !project || !branch) return
    let live = true
    filesApi.commits(api, project, branch).then(
      (page) => { if (live) setRead({ key, items: page.items.slice(0, 12), error: null }) },
      (e) => { if (live) setRead({ key, items: null, error: e }) })
    return () => { live = false }
  }, [api, project, branch, on, key])
  return read?.key === key ? { items: read.items, error: read.error } : { items: null, error: null }
}

/** The projects of the Stores on the Sandbox's machine, by Store (mount-form.ts); null while read. */
function useMountableProjects(info: SandboxInfo): { groups: StoreGroup[] | null, elsewhere: number, error: unknown } {
  const { projects } = useMachinesContext()
  const [list, setList] = useState<ProjectSummary[] | null>(null)
  const [error, setError] = useState<unknown>(null)
  useEffect(() => {
    let live = true
    projects().then((all) => { if (live) setList(all) }, (e) => { if (live) setError(e) })
    return () => { live = false }
  }, [projects])
  const out = useMemo(() => list ? mountableProjects(list, info.machine) : null, [list, info.machine])
  return { groups: out?.groups ?? null, elsewhere: out?.elsewhere ?? 0, error }
}

/** Mount a Workspace in a dialog (the Workspaces tab's +, the Overview's Mount a Workspace…): the card without its own box. */
export function MountWorkspaceDialog({ info, taken, onClose, onMounted }: { info: SandboxInfo, taken: string[], onClose: () => void, onMounted: (ws: string) => void }): ReactNode {
  const { t } = useMachinesContext()
  return (
    <DialogFrame onClose={onClose} title={t('sbWorkspaceMount')} purpose={t('mountPurposeIn', { sandbox: info.name })} icon={<LayerfsGlyph size={16} />} closeLabel={t('close')} className={mcss.dialog} bodyClassName={mcss.dialogContent}>
      <NewWorkspace info={info} taken={taken} hideTitle onCancel={onClose} onMounted={onMounted} />
    </DialogFrame>
  )
}

/** The Workspaces mounted on `machine` now, newest first; null while read, none when it fails. */
function useMountedOnMachine(machine: string | null | undefined): MountedPick[] | null {
  const { api } = useMachinesContext()
  const [read, setRead] = useState<{ machine: string, items: MountedPick[] } | null>(null)
  useEffect(() => {
    if (!machine) return
    let live = true
    api.call<{ items: MountedPick[] }>('GET', `/api/workspaces?machine=${enc(machine)}`).then(
      (answer) => { if (live) setRead({ machine, items: Array.isArray(answer?.items) ? answer.items : [] }) },
      () => { if (live) setRead({ machine, items: [] }) })
    return () => { live = false }
  }, [api, machine])
  if (!machine) return []
  return read?.machine === machine ? read.items : null
}

const LATEST = ''
const PASTE = '\u0000paste'

/**
 * Mount a Workspace: a project of a Store on this machine (by Store), then one
 * of its Branches, mounted as it is or forked to a new Branch (at its head or
 * at a Commit); main is only forked. The last picks on this machine come back
 * as Recent chips and preselect the card.
 */
export function NewWorkspace({ info, taken, onCancel, onMounted, hideTitle, project: fixed, branch: preferred, sectioned, branchName }: {
  info: SandboxInfo
  taken: string[]
  onCancel: () => void
  onMounted: (ws: string) => void
  hideTitle?: boolean
  /** The project, fixed (a conversation's Workspaces tab mounts its own project): no other is offered. */
  project?: string | undefined
  /** The Branch it starts from, forked to a new Branch (the conversation's Branch). */
  branch?: string | undefined
  /** In Mount a Workspace for a project: the fields as one "What to mount" section under "Where it runs". */
  sectioned?: boolean | undefined
  /** A session Branch (`dsh.<hex>`) by its chat's title; else "Session <id>". */
  branchName?: ((branch: string) => string | undefined) | undefined
}): ReactNode {
  const { t, api, refusal } = useMachinesContext()
  const machine = info.machine
  const projects = useMountableProjects(info)
  const keys = useMemo(() => new Set((projects.groups ?? []).flatMap((g) => g.projects.map((p) => p.key))), [projects.groups])
  const [recents] = useState(() => readRecents(machine))
  const mounted = useMountedOnMachine(machine)
  // records layout 4: a Store whose daemon here already holds its K takes no more
  const use = useMemo(() => workspaceUse(info, info.workspaces?.length ?? 0), [info])
  const shownRecents = useMemo(() => fixed ? [] : recentPicks(recents, mounted ?? [], keys), [recents, mounted, keys, fixed])
  const [project, setProject] = useState(fixed ?? '')
  const [branch, setBranch] = useState(fixed && preferred ? preferred : '')
  const [fork, setFork] = useState(!!(fixed && preferred))
  const [at, setAt] = useState<string>(LATEST)
  const [pasted, setPasted] = useState('')
  const [fresh, setFresh] = useState('')
  const [freshTyped, setFreshTyped] = useState(false)
  const [name, setName] = useState('')
  const [chip, setChip] = useState<number | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  // the newest remembered pick still mountable here, else the first project
  useEffect(() => {
    // waits for the machine's mounted Workspaces (a failed read is none) so the chips and the preselection agree
    if (project || !projects.groups?.length || mounted === null) return
    const r = shownRecents[0]
    if (r) { setProject(r.project); setBranch(r.branch); setFork(r.fork); setAt(r.at ?? LATEST); setChip(0) } else setProject(projects.groups[0]!.projects[0]!.key)
  }, [project, projects.groups, shownRecents, mounted])
  const branches = useBranches(project)
  // none until the chosen project's Branches are read (no project: none, so no default overrides a remembered pick)
  const groups = useMemo(() => project && branches.names ? branchGroups(branches.names) : null, [project, branches.names])
  const known = useMemo(() => groups ? [...(groups.main ? ['main'] : []), ...groups.own, ...groups.session] : [], [groups])
  // a Branch the project has (a remembered one may be gone): the first own Branch, else main
  useEffect(() => {
    if (!groups || (branch && known.includes(branch))) return
    const first = groups.own[0] ?? (groups.main ? 'main' : groups.session[0] ?? '')
    setBranch(first); setFork(first === 'main'); setAt(LATEST); setChip(null)
  }, [groups, branch, known])
  const isMain = branch === 'main'
  const forking = fork || isMain
  const storeFull = fullStoreOf(use, project)
  useEffect(() => { if (!freshTyped && branch) setFresh(forkName(branch, branches.names ?? [])) }, [branch, branches.names, freshTyped])
  const commits = useCommits(project, branch, forking && !!branch)
  const pick = (r: RecentPick, i: number) => { setProject(r.project); setBranch(r.branch); setFork(r.fork); setAt(r.at ?? LATEST); setPasted(''); setFreshTyped(false); setChip(i); setProblem(null) }
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const target = forking ? fresh.trim() : branch
    const commit = at === PASTE ? pasted.trim() : at
    if (!project) { setProblem(t('wsProjectNone')); return }
    if (storeFull) return
    if (!branch || !target) { setProblem(t('termBranchRequired')); return }
    if (forking && (!NAME.test(target) || target === 'main')) { setProblem(t('termNameInvalid')); return }
    if (forking && known.includes(target)) { setProblem(t('mountNameTaken', { name: target })); return }
    if (forking && at === PASTE && !COMMIT_ID.test(commit)) { setProblem(t('errCommitId')); return }
    if (name && !NAME.test(name)) { setProblem(t('termNameInvalid')); return }
    setProblem(null); setBusy(true); setError(null)
    try {
      const made = await api.call<{ workspace?: string, path?: string }>('POST', `/api/sandboxes/${enc(info.name)}/workspaces`, {
        project, branch: target, fork: forking,
        ...(forking ? { from: branch, ...(commit ? { at: commit } : {}) } : {}),
        ...(name ? { name } : {}),
      })
      saveRecent(machine, { project, branch, fork: forking, at: forking && commit ? commit : null })
      onMounted(mountedWorkspace(info.name, made, name, target))
    } catch (err) { setError(err) } finally { setBusy(false) }
  }
  const projectGroups = (projects.groups ?? []).map((g) => ({
    label: t(use.stores.some((r) => r.store === g.store && r.full) ? 'mountStoreGroupFull' : 'mountStoreGroup', { store: g.store, engine: g.kind === 'postgresql' ? 'PostgreSQL' : 'SQLite' }),
    options: g.projects.map((p) => ({ value: p.key, label: p.name, icon: <LayerfsGlyph size={14} /> })),
  }))
  const chosenProject = (projects.groups ?? []).flatMap((g) => g.projects).find((p) => p.key === project)
  // a session Branch by its chat's title (its raw name is the menu's value)
  const words = (b: string) => (b.startsWith('dsh.') ? branchName?.(b) ?? branchWords(b, t as unknown as Parameters<typeof branchWords>[1]) : b)
  const branchOptions = groups ? [
    ...(groups.main ? [{ options: [{ value: 'main', label: t('mountMainOption') }] }] : []),
    { label: t('mountYourBranches'), options: groups.own.map((b) => ({ value: b, label: b })) },
    { fold: t('mountSessionBranches', { count: String(groups.session.length) }), options: groups.session.map((b) => ({ value: b, label: words(b) })) },
  ] : []
  const commitOptions = [
    { value: LATEST, label: commits.items?.[0] ? t('mountLatestAt', { commit: shortCommit(commits.items[0].id) }) : t('mountLatest') },
    ...(commits.items ?? []).slice(1).map((c) => ({ value: c.id, label: `${shortCommit(c.id)} · ${c.message.split('\n')[0]!.slice(0, 60) || t('mountNoMessage')}` })),
    ...(at && at !== PASTE && !(commits.items ?? []).some((c) => c.id === at) ? [{ value: at, label: shortCommit(at) }] : []),
    { value: PASTE, label: t('mountPaste') },
  ]
  const starts = at === PASTE ? t('mountStartsPasted') : at ? t('mountStartsAt', { commit: shortCommit(at), branch: words(branch) }) : t('mountStartsHead', { branch: words(branch) })
  const recentLabel = (r: RecentPick) => {
    const p = r.project.slice(r.project.indexOf('/') + 1)
    return r.fork ? t('mountRecentFork', { project: p, branch: words(r.branch) }) : `${p} · ${words(r.branch)}`
  }
  const empty = projects.groups && !projects.groups.length
  return (
    <form className={clsx(css.newForm, hideTitle && css.newFormBare)} data-mount-form onSubmit={submit} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); onCancel() } }}>
      {!hideTitle && <div className={css.newTitle}>{t('termNewWorkspace')}</div>}
      <Section on={!!sectioned} title={t('mountWhat')}>
      {shownRecents.length > 0 && (
        <Field label={t('mountRecent')}>
          <div className={css.recentChips} data-mount-recents>
            {shownRecents.map((r, i) => (
              <button key={`${r.project}|${r.branch}|${r.fork}|${r.at ?? ''}`} type="button" className={css.recentChip} aria-pressed={chip === i} disabled={busy} onClick={() => pick(r, i)}
                title={r.mounted ? t('mountRecentMounted', { workspace: r.mounted }) : undefined} data-recent={r.mounted ? 'mounted' : 'remembered'}>
                <IconClockOutlineRegular size={12} aria-hidden="true" />{recentLabel(r)}
              </button>
            ))}
          </div>
        </Field>
      )}
      <Field label={t('wsProject')} hint={empty ? t('mountNoStoreHere', { machine: machine ?? '' }) : projects.elsewhere && !fixed ? t('mountElsewhere', { count: String(projects.elsewhere) }) : undefined}>
        <MenuSelect value={project} options={[]} groups={projectGroups} shown={chosenProject ? t('mountProjectShown', { project: chosenProject.name, store: chosenProject.key.slice(0, chosenProject.key.indexOf('/')) }) : fixed} placeholder={projects.groups ? t('chooseProject') : t('projectsLoading')}
          onChange={(v) => { if (v !== project) { setProject(v); setBranch(''); setAt(LATEST); setFreshTyped(false); setChip(null) } setProblem(null) }} label={t('wsProject')} disabled={busy || !!fixed || !projects.groups?.length} />
      </Field>
      <Field label={t('termBranch')}>
        <MenuSelect value={branch} options={[]} groups={branchOptions} placeholder={project && !branches.names ? t('mountBranchesLoading') : ''}
          onChange={(v) => { setBranch(v); setFork(v === 'main'); setAt(LATEST); setFreshTyped(false); setChip(null); setProblem(null) }} label={t('termBranch')} disabled={busy || !project || !branches.names} />
      </Field>
      {branch && (
        <Field label={t('mountUse')} hint={isMain ? t('mountMainForkOnly') : undefined}>
          <SegmentedControl<'mount' | 'fork'> id={`mount-use-${info.name}`} className={touchSegments} value={forking ? 'fork' : 'mount'} label={t('mountUse')} disabled={busy}
            options={[{ value: 'mount', label: t('mountUseMount'), disabled: isMain, ...(isMain ? { title: t('mountMainForkOnly') } : {}) }, { value: 'fork', label: t('mountUseFork') }]}
            onChange={(v) => { setFork(v === 'fork'); setChip(null); setProblem(null) }} />
        </Field>
      )}
      {branch && forking && (
        <>
          <Field label={t('mountNewName')}>
            <Input className={touchField} value={fresh} onChange={(e) => { setFresh(e.target.value); setFreshTyped(true); setProblem(null) }} aria-label={t('mountNewName')} spellCheck={false} disabled={busy} />
          </Field>
          <Field label={t('mountForkFrom')} hint={starts}>
            <MenuSelect value={at} options={commitOptions} label={t('mountForkFrom')} disabled={busy}
              onChange={(v) => { setAt(v); setChip(null); setProblem(null) }} />
            {at === PASTE && (
              <Input className={clsx(touchField, css.commitInput)} value={pasted} onChange={(e) => { setPasted(e.target.value); setProblem(null) }} aria-label={t('mountCommitId')} placeholder="3f9a1c2" spellCheck={false} autoFocus disabled={busy} />
            )}
          </Field>
          {commits.error != null && <p className={css.formError}>{t('mountCommitsFailed')}</p>}
        </>
      )}
      <Field label={t('termWsName')}>
        <Input className={touchField} value={name} onChange={(e) => { setName(e.target.value); setProblem(null) }} aria-label={t('termWsName')} spellCheck={false} disabled={busy}
          placeholder={forking ? fresh : branch} aria-invalid={!!name && taken.includes(name)} />
      </Field>
      </Section>
      {projects.error != null && <Refusal error={projects.error} labels={refusal} compact />}
      {branches.error != null && <p className={css.formError}>{t('termBranchesFailed')}</p>}
      {storeFull && <p className={css.formError} data-store-full={storeFull.store}>{t('mountStoreFull', { store: storeFull.store, n: String(storeFull.max), sandbox: info.name })}</p>}
      {problem && <p className={css.formError}>{problem}</p>}
      {error != null && <Refusal error={error} labels={refusal} compact />}
      <div className={clsx(css.formActions, hideTitle && css.stickyActions)}>
        <Button type="button" variant="outline" size="sm" className={css.press} onClick={onCancel} disabled={busy}>{t('cancel')}</Button>
        <Tooltip label={storeFull ? t('mountWhyFull', { store: storeFull.store }) : !branch ? t('mountWhyBranch') : ''} disabled={!storeFull && !!branch} portal>
          <span className={css.btnWrap}>
            <Button type="submit" variant="primary" size="sm" className={css.press} disabled={busy || !!storeFull} aria-busy={busy || undefined} data-mount-submit>
              {busyLabel(busy, forking ? t('mountForkAndMount') : t('termMount'), forking ? t('mountForking') : t('termMounting'))}
            </Button>
          </span>
        </Tooltip>
      </div>
    </form>
  )
}

/** The Mount form's fields as one titled section on a layer (Mount a Workspace for a project), else as they are. */
function Section({ on, title, children }: { on: boolean, title: string, children: ReactNode }): ReactNode {
  if (!on) return <>{children}</>
  return (
    <section className={css.mountSection} aria-label={title}>
      <h3 className={css.mountSectionTitle}>{title}</h3>
      {children}
    </section>
  )
}
