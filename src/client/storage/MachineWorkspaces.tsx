/**
 * A machine's Workspaces tab (page simplification, 2026-12-11): the same IDE
 * as a project's Workspaces tab, for every Sandbox on the machine. Each
 * Sandbox is a group heading (its ⋯ holds Mount a Workspace, Diagnose,
 * Delete), its Workspaces of any project sit under it, and the chosen one's
 * terminal fills the right. A Sandbox being made shows as its heading at once
 * (Starting…). The list's + is Mount a Workspace, its Sandbox a field with
 * New Sandbox… in it. A machine with no Sandbox yet shows the Sandbox list's
 * own empty state (and the ones being made).
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Button, IconPlusOutlineRegular, MenuItemButton, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import { enc, type LayerfsApi } from '../api.ts'
import { useStartDoctor } from '../doctor/Doctor.tsx'
import { useMachinesContext } from '../machines/context.tsx'
import { DeleteSandboxDialog } from '../machines/DeleteSandbox.tsx'
import type { AvailableView, Creation, MachineInfo, SandboxInfo, WorkspaceInfo } from '../machines/model.ts'
import { creationKept, sandboxesOn } from '../machines/model.ts'
import { creatingOn, failureWords } from '../machines/images.ts'
import { MountForProjectDialog } from '../machines/MountForProject.tsx'
import { SandboxesTab } from '../machines/SandboxCards.tsx'
import { WorkspacePane } from '../machines/WorkspacePane.tsx'
import { MoreMenu, Refusal, uiCss } from '../ui/index.tsx'
import { useQuery } from '../ui/use-query.ts'
import { sessionBranchName } from '../views/branch-label.ts'
import { useSessionRows } from '../views/hooks.ts'
import { isSessionWorkspace, type MountedWorkspace, type MountPlace, type MountWorkspaceRow } from '../views/model.ts'
import { MountsView, usePoll, type ProjectMounts } from '../views/SandboxView.tsx'
import { agentWords, withCreating } from '../views/mount-choice.ts'
import { pickedWorkspace } from '../machines/SandboxTerminals.tsx'
import { CreationProgress } from '../machines/SandboxJobs.tsx'
import type { ProjectMapShare } from './ProjectSandboxes.tsx'
import css from './Storage.module.css'
import mcss from '../machines/machines.module.css'

/** The Sandbox a link asked for (a Sandbox has no page now): the machine's Workspaces tab chooses it once it shows. */
let picked: string | null = null
const pickListeners = new Set<() => void>()
export function pickSandbox(name: string): void { picked = name; for (const listener of pickListeners) listener() }

type SandboxAnswer = Omit<SandboxInfo, 'workspaces'> & {
  machine?: string | null
  workspaces?: MountWorkspaceRow[]
  /** In LayerFS's records, not held by the Sandbox now (host routes/projects.ts `sandbox`). */
  unheld?: { ws: string, name: string, branch: string | null, mountedAt: number | null, caller: string | null }[]
}

/** Every Workspace on `names` (each Sandbox read once), by Sandbox, newest mount first; a Sandbox with none is kept. */
function useMachineMounts(api: LayerfsApi, machine: string, names: readonly string[], refresh: readonly unknown[]): ProjectMounts & { infos: Readonly<Record<string, SandboxAnswer>> } {
  const key = names.join('|')
  const read = useQuery(() => Promise.all(names.map((name) => api.call<SandboxAnswer>('GET', `/api/sandboxes/${enc(name)}`).then((r) => [name, r] as const, () => [name, null] as const)))
    .then((pairs) => Object.fromEntries(pairs.filter((p): p is readonly [string, SandboxAnswer] => !!p[1]))),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [api, key], { refresh, cache: `machine-mounts:${machine}:${key}`, enabled: names.length > 0 })
  const infos = read.data ?? {}
  const places = useMemo<MountPlace[] | null>(() => !read.data ? null : names.flatMap((name) => {
    const info = read.data![name]
    if (!info || info.state === 'gone') return []
    const workspaces = (info.workspaces ?? []).map((w): MountedWorkspace => ({
      id: w.ws,
      name: w.name || w.ws.slice(w.ws.indexOf(':') + 1),
      ...(w.branch ? { branch: w.branch } : {}),
      ...(w.project ? { project: w.project } : {}),
      session: isSessionWorkspace(w.ws),
      ...(w.mountedAt != null ? { mountedAt: w.mountedAt } : {}),
      ...(w.caller ? { caller: w.caller } : {}),
      running: (w.running ?? []).map((r) => ({ execId: r.execId, started: r.started, ...(r.tag ? { tag: r.tag } : {}), ...(r.caller ? { caller: r.caller } : {}), ...(r.program ? { program: r.program } : {}) })),
    }))
    // mounted in LayerFS's records, not held by the Sandbox now: still listed (they vanished when its daemon ended, 2026-12-11)
    for (const w of info.unheld ?? []) {
      workspaces.push({ id: w.ws, name: w.name, ...(w.branch ? { branch: w.branch } : {}), session: isSessionWorkspace(w.ws),
        ...(w.mountedAt != null ? { mountedAt: w.mountedAt } : {}), ...(w.caller ? { caller: w.caller } : {}), running: [], unheld: true })
    }
    workspaces.sort((a, b) => (b.mountedAt ?? 0) - (a.mountedAt ?? 0) || a.name.localeCompare(b.name))
    return [{ sandbox: name, machine, host: false, state: info.state, workspaces }]
  }), [read.data, names, machine])
  return { places, sandboxes: undefined, error: read.data ? null : read.error, reload: read.reload, infos }
}

export function MachineWorkspaces({ api, map, m, view, canCreate, onCreate }: {
  api: LayerfsApi
  map: ProjectMapShare
  m: MachineInfo
  view: AvailableView
  canCreate: boolean
  onCreate: () => void
}): ReactNode {
  const { t: tm, useCreations, stopCreation } = useMachinesContext()
  const t = map.t
  const startDoctor = useStartDoctor(api)
  const records = useMemo(() => sandboxesOn(view, m), [view, m])
  const names = useMemo(() => records.map((b) => b.name), [records])
  const [tick, setTick] = useState(0)
  const poll = usePoll(15_000)
  const read = useMachineMounts(api, m.name, names, [tick, poll, view])
  // the Sandboxes being made here, at once (their heading says Starting…)
  const creations = useCreations((all) => all)
  const creates = useMemo(() => creatingOn(creations, m.name, records), [creations, m.name, records])
  const creating = useMemo(() => creates.filter((c) => !creationKept(c)).map((c) => c.input.name), [creates])
  // a create that failed or was stopped keeps its place, with why, Retry and Dismiss (it vanished from this page)
  const failed = useMemo(() => new Map(creates.filter((c) => c.phase === 'failed' || c.phase === 'stopped').map((c) => [c.input.name, c])), [creates])
  // one still running shows its bar and Stop in its place (docs/specs/progress-and-stop.md §3A)
  const running = useMemo(() => new Map(creates.filter((c) => c.phase !== 'failed' && c.phase !== 'stopped' && c.phase !== 'done').map((c) => [c.input.name, c])), [creates])
  const places = useMemo(() => (read.places ? withCreating(withCreating(read.places, creating, m.name), [...failed.keys()], m.name, 'broken') : read.places), [read.places, creating, failed, m.name])
  const mounts = { ...read, places }
  // Mount a Workspace: the + (no Sandbox chosen), or a Sandbox's own (that one chosen)
  const [mounting, setMounting] = useState<{ sandbox?: string } | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const [focus, setFocus] = useState<string | null>(null)
  const [sandboxFocus, setSandboxFocus] = useState<{ name: string, n: number } | null>(null)
  const reload = useCallback(() => setTick((n) => n + 1), [])
  // a session Branch by its chat's title, in the list, the pane and the Mount form (it read "Session ee46ee0" here)
  const { byId, title, label } = useSessionRows(map.sessions)
  const branchName = useCallback((branch: string) => sessionBranchName(branch, Object.keys(byId), (id) => label(id) ?? title(id)), [byId, label, title])
  // who ran a command: this app's as "You", other clients' as such, a session by its title (never "#other" or a bare id)
  const agentName = useCallback((id: string) => agentWords(id, (s) => label(s) ?? title(s),
    { host: t('hostAgent'), other: t('otherClients'), session: (short) => tm('alsoBySession', { name: short }) }), [label, title, t, tm])
  // a Sandbox link (Jump to, Open on Sandbox page): its newest Workspace (or the one the link named) chosen, its group
  // marked and scrolled into view; asked again while this tab already shows
  const [asked, setAsked] = useState(0)
  useEffect(() => { const listener = () => setAsked((n) => n + 1); pickListeners.add(listener); return () => { pickListeners.delete(listener) } }, [])
  useEffect(() => {
    const want = picked
    if (!want || !mounts.places) return
    const place = mounts.places.find((p) => p.sandbox === want)
    if (!place) return
    picked = null
    const named = pickedWorkspace(want)
    const ws = place.workspaces.find((w) => w.id === named) ?? place.workspaces[0]
    if (ws) setFocus(ws.id)
    setSandboxFocus((f) => ({ name: want, n: (f?.n ?? 0) + 1 }))
    requestAnimationFrame(() => document.querySelector(`[data-place="${CSS.escape(want)}"]`)?.scrollIntoView({ block: 'nearest' }))
  }, [mounts.places, asked])

  const busy = new Set([...creating, ...failed.keys()])
  const placeState = useCallback((box: string) => (failed.has(box) ? { text: tm('createFailedState'), bad: true } : busy.has(box) ? { text: tm('mountStarting') } : undefined), [creating, failed, tm]) // eslint-disable-line react-hooks/exhaustive-deps
  const placeActions = useCallback((box: string) => (busy.has(box) ? null : (
    <MoreMenu label={tm('sbListMoreFor', { name: box })}>
      {(dismiss) => (
        <>
          <MenuItemButton onSelect={() => { dismiss(); setMounting({ sandbox: box }) }} disabled={!mounts.infos[box]}>{tm('sbWorkspaceMount')}</MenuItemButton>
          <MenuItemButton onSelect={() => { dismiss(); startDoctor('sandbox', box).catch(() => {}) }}>{tm('actDiagnose')}</MenuItemButton>
          <MenuItemButton onSelect={() => { dismiss(); setDeleting(box) }}>{tm('actDelete')}</MenuItemButton>
        </>
      )}
    </MoreMenu>
  )), [tm, mounts.infos, startDoctor, creating, failed]) // eslint-disable-line react-hooks/exhaustive-deps
  const placeEmpty = useCallback((box: string) => (failed.has(box) ? <FailedCreate c={failed.get(box)!} />
    : running.has(box) ? <div className={css.placeCreating}><CreationProgress c={running.get(box)!} t={tm} onStop={stopCreation} stacked /></div>
      : busy.has(box) ? null : (
    <button type="button" className={css.placeMount} onClick={() => setMounting({ sandbox: box })} disabled={!mounts.infos[box]} data-place-mount={box}>
      <span className={mcss.mountRowLabel}><IconPlusOutlineRegular size={12} aria-hidden="true" />{tm('sbWorkspaceMount')}</span>
    </button>
  )), [tm, mounts.infos, creating, failed, running, stopCreation]) // eslint-disable-line react-hooks/exhaustive-deps

  // the hover card's Commit and changes for a Workspace the pane has not read: this tab's own Sandbox reads
  const infoFor = useCallback((box: string, ws: string) => (mounts.infos[box]?.workspaces as unknown as WorkspaceInfo[] | undefined)?.find((w) => w.ws === ws), [mounts.infos])

  // the list's +: Mount a Workspace, its Sandbox a field (New Sandbox… inside it)
  const sideAdd = (
    <Tooltip label={tm('sbWorkspaceMount')}>
      <Button variant="ghost" size="sm" className={uiCss.iconButton} aria-label={tm('sbWorkspaceMount')} icon={<IconPlusOutlineRegular size={14} />}
        onClick={() => setMounting({})} data-mount-open={m.name} />
    </Tooltip>
  )

  // no Sandbox here yet: the Sandbox list's own empty state and the ones being made
  if (names.length === 0 && creating.length === 0) return <SandboxesTab m={m} view={view} canCreate={canCreate} onCreate={onCreate} />
  return (
    <div className={css.machineIde} data-machine-workspaces={m.name}>
      <MountsView api={api} t={t} project="" mounts={mounts} events={[]} agentName={agentName} keepEmpty layoutKey={`machine:${m.name}`} sideAdd={sideAdd} flush oneMachine
        placeState={placeState} placeActions={placeActions} placeEmpty={placeEmpty} focus={focus} focusPlace={sandboxFocus} branchName={branchName}
        onPlaceMount={(box) => setMounting({ sandbox: box })} infoFor={infoFor}
        emptyPane={<p className={css.machineIdeEmpty}>{tm('sbNoWorkspacesBody')}</p>}
        renderPane={({ ws, place }) => <WorkspacePane key={ws.id} api={api} ws={ws} place={place} agentName={agentName} onChanged={reload} onMachinePage />} />
      {mounting && (
        <MountForProjectDialog machine={m.name} sandbox={mounting.sandbox} branchName={branchName}
          onClose={() => setMounting(null)} onMounted={(ws) => { setMounting(null); setFocus(ws); reload() }} />
      )}
      {deleting && (
        <DeleteSandboxDialog name={deleting} info={(mounts.infos[deleting] ?? null) as SandboxInfo | null} onClose={() => setDeleting(null)} onDeleted={() => { setDeleting(null); reload() }} />
      )}
    </div>
  )
}

/** A create that failed or was stopped, under its Sandbox's heading: why, Retry (the same input again), Remove (a record a stopped one left) and Dismiss. */
function FailedCreate({ c }: { c: Creation }): ReactNode {
  const { t, tw, retryCreation, dismissCreation, removeCreation, refusal } = useMachinesContext()
  const stopped = c.phase === 'stopped'
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const act = async (run: () => Promise<unknown>) => {
    setBusy(true); setError(null)
    try { await run() } catch (e) { setError(e) } finally { setBusy(false) }
  }
  return (
    <div className={css.placeFailed} data-create-failed={c.input.name}>
      <p className={css.placeFailedWhy} role={stopped ? 'status' : 'alert'}>{stopped ? t(c.spawned ? 'sbCreateStoppedLeft' : 'sbCreateStopped') : failureWhy(c, tw)}</p>
      {error != null ? <Refusal error={error} labels={refusal} compact /> : null}
      <span className={css.placeFailedActions}>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void act(() => retryCreation(c))}>{t('retryCreate')}</Button>
        {stopped && c.spawned ? <Button size="sm" variant="outline" disabled={busy} title={t('sbCreateRemoveTip', { name: c.input.name })} onClick={() => void act(() => removeCreation(c))}>{t('sbCreateRemove')}</Button> : null}
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => void act(() => dismissCreation(c.id))}>{t('dismiss')}</Button>
      </span>
    </div>
  )
}

/** Why a create failed, in words (LayerFS's message when no plain words are known). */
function failureWhy(c: Creation, tw: ReturnType<typeof useMachinesContext>['tw']): string {
  const words = failureWords(c.error, c.input.machine)
  return words ? tw(words) : c.error?.message || c.error?.code || ''
}
