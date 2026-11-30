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
import { Button, IconPlusOutlineRegular, Input, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import clsx from 'clsx'
import { enc } from '../api.ts'
import { StatusDot } from '../ui/StatusDot.tsx'
import { Field, MenuSelect, Refusal, touchField } from '../ui/index.tsx'
import { useMachinesContext } from './context.tsx'
import { bytes, overlayCount, overlayDirty, projectRef, sandboxProjects, sandboxStores, workspaceCapacity, workspaceName, type ProjectSummary, type SandboxInfo, type WorkspaceInfo } from './model.ts'
import { PANE_MIN_HEIGHT, mountedWorkspace, orderWorkspaces } from './terminal.ts'
import { TerminalPane } from './TerminalPane.tsx'
import { recordUsage, type UsageTrack } from './workspace-usage.ts'
import { SandboxGlyph } from './icons.tsx'
import { MachineEmpty } from './states.tsx'
import css from './terminal.module.css'
import { workspaceOffer } from './notices.ts'

const NAME = /^[a-z0-9][a-z0-9._-]{0,62}$/
const NEW_BRANCH = '\u0000new'
/** Space kept under the IDE, in CSS px. */
const BOTTOM_PX = 24
/** The chosen Workspace, per Sandbox, for this browser. */
const PICK_KEY = 'dsh-layerfs:sandbox-workspace:'

function readPick(sandbox: string): string | null {
  try { return localStorage.getItem(PICK_KEY + sandbox) } catch { return null }
}
function savePick(sandbox: string, ws: string): void {
  try { localStorage.setItem(PICK_KEY + sandbox, ws) } catch { /* a blocked store keeps the first */ }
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
function useUsageTracks(workspaces: readonly WorkspaceInfo[]): ReadonlyMap<string, UsageTrack> {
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
  // "n of N": what sandbox.get says a Sandbox holds, else the constant it had before it said
  const capacity = workspaceCapacity(info)
  // a Sandbox whose daemon is gone never takes a Workspace: no New workspace; otherwise off with its reason
  const offer = workspaceOffer(info, workspaces.length, capacity)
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
  const fill = useFillHeight()
  // the chosen Workspace while it is mounted, else the first
  const current = workspaces.find((w) => w.ws === pick) ?? workspaces[0] ?? null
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
    setAdding(false); setPick(ws.ws)
    document.getElementById(tabId(ws.ws))?.focus()
  }
  const newWorkspace = offer.show ? (
    <Tooltip label={offer.why ? t(offer.why, { cap: String(capacity) }) : t('termNewWorkspace')}>
      <Button size="sm" className={css.iconButton} aria-label={t('termNewWorkspace')} aria-pressed={adding || undefined} icon={<IconPlusOutlineRegular size={14} />}
        disabled={!canAdd} data-new-workspace={offer.why ?? 'on'} onClick={() => setAdding(true)} />
    </Tooltip>
  ) : null
  const form = (
    <div className={css.ideForm}>
      <NewWorkspace key="adding" info={info} taken={workspaces.map((w) => w.name).filter((n): n is string => !!n)}
        onCancel={() => setAdding(false)} onMounted={(ws) => { setAdding(false); setPick(ws); onChanged() }} />
    </div>
  )

  return (
    <div className={css.ideWrap}>
    <div ref={fill.ref} className={css.ide} style={fill.height != null ? { height: fill.height } : undefined} data-ws-ide>
      <nav className={css.side} aria-label={t('tabWorkspaces')}>
        <div className={css.sideHead}>
          <span className={css.sideTitle}>{t('tabWorkspaces')}</span>
          <span className={css.sideCount} title={t('sbWorkspaceCount', { n: String(workspaces.length), cap: String(capacity) })} data-ws-count>
            {workspaces.length}/{capacity}
          </span>
          <span className={css.spacer} />
          {newWorkspace}
        </div>
        <div className={css.sideList} role="tablist" aria-orientation="vertical" aria-label={t('tabWorkspaces')} onKeyDown={onListKey}>
          {workspaces.map((ws) => {
            const on = !adding && ws.ws === current?.ws
            const runs = (ws.running?.length ?? 0) > 0
            const dirty = overlayDirty(ws.dirty)
            return (
              <button key={ws.ws} id={tabId(ws.ws)} type="button" role="tab" aria-selected={on} tabIndex={on || (adding && ws === workspaces[0]) ? 0 : -1}
                aria-controls="lfs-ws-editor" className={css.sideItem} data-ws-item={ws.ws} onClick={() => { setAdding(false); setPick(ws.ws) }}>
                <StatusDot state={runs ? 'ongoing' : 'idle'} size={7} />
                <span className={css.sideName}>{workspaceName(ws)}</span>
                {ws.pendingMerge
                  ? <span className={css.sideBadge} data-tone="warning" title={t('wsMergePending')}>!</span>
                  : dirty ? <span className={css.sideBadge} data-tone="warning" title={t('wsUncommitted', { n: String(overlayCount(ws.dirty)) })}>{overlayCount(ws.dirty)}</span> : null}
                {ws.branch && <span className={css.sideBranch} title={ws.branch}>{ws.branch}</span>}
              </button>
            )
          })}
          {!workspaces.length && !adding && <p className={css.sideEmpty}>{t('termNoWorkspaces')}</p>}
        </div>
        <div className={css.sideFoot}>
          <span className={css.capacity} aria-hidden="true"><span style={{ width: `${Math.min(100, (workspaces.length / Math.max(1, capacity)) * 100).toFixed(1)}%` }} /></span>
          {overlays != null && <span className={css.sideFootSize} title={t('wsOverlayTotal', { size: bytes(overlays) })} data-ws-overlays>{bytes(overlays)}</span>}
        </div>
      </nav>

      {/* a phone: the sidebar folds into a picker above the terminal */}
      <div className={css.picker}>
        <MenuSelect value={adding ? '' : current?.ws ?? ''} label={t('tabWorkspaces')} className={touchField}
          options={workspaces.map((ws) => ({ value: ws.ws, label: `${workspaceName(ws)}${overlayDirty(ws.dirty) ? ` · ${overlayCount(ws.dirty)}` : ''}` }))}
          onChange={(v) => { setAdding(false); setPick(v) }} disabled={!workspaces.length} />
        {newWorkspace}
      </div>

      <div id="lfs-ws-editor" className={css.editor} role="tabpanel" aria-labelledby={current && !adding ? tabId(current.ws) : undefined}>
        {adding ? form
          : current ? (
            <TerminalPane key={current.ws} layout="ide" sandbox={info.name} ws={current} canRun={reachable} maximized={false} active
              onFocus={() => {}} onMaximize={() => {}} onChanged={onChanged} onAnnounce={say} onOpenFiles={onOpenFiles} track={tracks.get(current.ws)} />
          )
          : (
            <MachineEmpty icon={<SandboxGlyph size={22} />} title={t('termNoWorkspaces')}
              action={canAdd ? <Button variant="outline" size="sm" icon={<IconPlusOutlineRegular size={12} />} onClick={() => setAdding(true)}>{t('termNewWorkspace')}</Button> : undefined} />
          )}
      </div>
    </div>
    <div className={clsx(css.srOnly)} aria-live="polite">{announce}</div>
    </div>
  )
}

/** The Branches a Workspace can mount: the project's, without main (LayerFS refuses to mount it); null until `project`'s are read. */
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
        if (live) setRead({ project, names: all.filter((b) => b !== 'main'), error: null })
      } catch (e) { if (live) setRead({ project, names: null, error: e }) }
    })()
    return () => { live = false }
  }, [api, project])
  if (!project) return { names: [], error: null }
  return read?.project === project ? { names: read.names, error: read.error } : { names: null, error: null }
}

/**
 * The projects a Workspace of `info` can come from: a SQLite project whose
 * Store is on the Sandbox's machine, or any PostgreSQL project (LayerFS refuses
 * a machine it cannot reach the database from). The Sandbox's own projects and
 * Stores first; null while they are read.
 */
function useMountableProjects(info: SandboxInfo): { list: ProjectSummary[] | null, error: unknown } {
  const { projects } = useMachinesContext()
  const [list, setList] = useState<ProjectSummary[] | null>(null)
  const [error, setError] = useState<unknown>(null)
  useEffect(() => {
    let live = true
    projects().then((all) => { if (live) setList(all) }, (e) => { if (live) setError(e) })
    return () => { live = false }
  }, [projects])
  const sorted = useMemo(() => {
    if (!list) return null
    const own = new Set(sandboxProjects(info)), stores = new Set(sandboxStores(info))
    const rank = (p: ProjectSummary) => (own.has(p.key) ? 0 : stores.has(projectRef(p.key).store ?? '') ? 1 : 2)
    return list
      .filter((p) => p.kind === 'postgresql' || !info.machine || !p.machine || p.machine === info.machine)
      .sort((a, b) => rank(a) - rank(b) || a.key.localeCompare(b.key))
  }, [list, info])
  return { list: sorted, error }
}

export function NewWorkspace({ info, taken, onCancel, onMounted, hideTitle }: { info: SandboxInfo, taken: string[], onCancel: () => void, onMounted: (ws: string) => void, hideTitle?: boolean }): ReactNode {
  const { t, api, refusal } = useMachinesContext()
  const projects = useMountableProjects(info)
  const [project, setProject] = useState<string>('')
  useEffect(() => { if (!project && projects.list?.length) setProject(projects.list[0]!.key) }, [project, projects.list])
  const branches = useBranches(project)
  const [branch, setBranch] = useState<string>('')
  const [fresh, setFresh] = useState('')
  const [name, setName] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  useEffect(() => { if (!branch && project && branches.names) setBranch(branches.names[0] ?? NEW_BRANCH) }, [branch, project, branches.names])
  const isNew = branch === NEW_BRANCH
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const target = isNew ? fresh.trim() : branch
    if (!project) { setProblem(t('wsProjectNone')); return }
    if (!target) { setProblem(t('termBranchRequired')); return }
    if (isNew && (!NAME.test(target) || target === 'main')) { setProblem(t('termNameInvalid')); return }
    if (name && !NAME.test(name)) { setProblem(t('termNameInvalid')); return }
    setProblem(null); setBusy(true); setError(null)
    try {
      const made = await api.call<{ workspace?: string, path?: string }>('POST', `/api/sandboxes/${enc(info.name)}/workspaces`, { project, branch: target, fork: isNew, ...(name ? { name } : {}) })
      onMounted(mountedWorkspace(info.name, made, name, target))
    } catch (err) { setError(err) } finally { setBusy(false) }
  }
  const options = [...(branches.names ?? []).map((b) => ({ value: b, label: b })), { value: NEW_BRANCH, label: t('termBranchNew') }]
  return (
    <form className={css.newForm} onSubmit={submit} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); onCancel() } }}>
      {!hideTitle && <div className={css.newTitle}>{t('termNewWorkspace')}</div>}
      <Field label={t('wsProject')} hint={projects.list && !projects.list.length ? t('wsProjectNone') : undefined}>
        <MenuSelect value={project} options={(projects.list ?? []).map((p) => ({ value: p.key, label: p.key }))} placeholder={projects.list ? t('chooseProject') : t('projectsLoading')}
          onChange={(v) => { if (v !== project) { setProject(v); setBranch(''); setFresh('') } setProblem(null) }} label={t('wsProject')} disabled={busy || !projects.list?.length} />
      </Field>
      <Field label={t('termBranch')}>
        <MenuSelect value={branch} options={options} onChange={(v) => { setBranch(v); setProblem(null) }} label={t('termBranch')} disabled={busy || !project || !branches.names} />
      </Field>
      {isNew && (
        <Field label={t('termBranchName')}>
          <Input className={touchField} value={fresh} onChange={(e) => { setFresh(e.target.value); setProblem(null) }} aria-label={t('termBranchName')} spellCheck={false} autoFocus disabled={busy} />
        </Field>
      )}
      <Field label={t('termWsName')}>
        <Input className={touchField} value={name} onChange={(e) => { setName(e.target.value); setProblem(null) }} aria-label={t('termWsName')} spellCheck={false} disabled={busy}
          aria-invalid={!!name && taken.includes(name)} />
      </Field>
      {projects.error != null && <Refusal error={projects.error} labels={refusal} compact />}
      {branches.error != null && <p className={css.formError}>{t('termBranchesFailed')}</p>}
      {problem && <p className={css.formError}>{problem}</p>}
      {error != null && <Refusal error={error} labels={refusal} compact />}
      <div className={css.formActions}>
        <Button type="button" variant="outline" size="sm" onClick={onCancel} disabled={busy}>{t('cancel')}</Button>
        <Button type="submit" variant="primary" size="sm" disabled={busy}>{busy ? t('termMounting') : t('termMount')}</Button>
      </div>
    </form>
  )
}
