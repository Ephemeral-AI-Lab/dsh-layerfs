/**
 * A machine's Workspaces tab (page simplification, 2026-12-11): the same IDE
 * as a project's Workspaces tab, for every Sandbox on the machine. Each
 * Sandbox is a group heading (its ⋯ holds Mount a Workspace, Diagnose,
 * Delete), its Workspaces of any project sit under it, and the chosen one's
 * terminal fills the right. A machine with no Sandbox yet shows the Sandbox
 * list's own empty state (and the ones being made).
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { IconPlusOutlineRegular, MenuItemButton } from '@deepseek-ai/dsh-client-ui-primitives'
import { enc, type LayerfsApi } from '../api.ts'
import { useStartDoctor } from '../doctor/Doctor.tsx'
import { useMachinesContext } from '../machines/context.tsx'
import { DeleteSandboxDialog } from '../machines/DeleteSandbox.tsx'
import type { AvailableView, MachineInfo, SandboxInfo } from '../machines/model.ts'
import { sandboxesOn } from '../machines/model.ts'
import { SandboxesTab } from '../machines/SandboxCards.tsx'
import { MountWorkspaceDialog } from '../machines/SandboxTerminals.tsx'
import { WorkspacePane } from '../machines/WorkspacePane.tsx'
import { MoreMenu } from '../ui/index.tsx'
import { useQuery } from '../ui/use-query.ts'
import { isSessionWorkspace, type MountedWorkspace, type MountPlace, type MountWorkspaceRow } from '../views/model.ts'
import { MountsView, usePoll, type ProjectMounts } from '../views/SandboxView.tsx'
import { pickedWorkspace } from '../machines/SandboxTerminals.tsx'
import type { ProjectMapShare } from './ProjectSandboxes.tsx'
import css from './Storage.module.css'
import mcss from '../machines/machines.module.css'

/** The Sandbox a link asked for (a Sandbox has no page now): the machine's Workspaces tab chooses it once it shows. */
let picked: string | null = null
export function pickSandbox(name: string): void { picked = name }

type SandboxAnswer = Omit<SandboxInfo, 'workspaces'> & { machine?: string | null, workspaces?: MountWorkspaceRow[] }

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
      session: isSessionWorkspace(w.ws),
      ...(w.mountedAt != null ? { mountedAt: w.mountedAt } : {}),
      ...(w.caller ? { caller: w.caller } : {}),
      running: (w.running ?? []).map((r) => ({ execId: r.execId, started: r.started, ...(r.tag ? { tag: r.tag } : {}), ...(r.caller ? { caller: r.caller } : {}), ...(r.program ? { program: r.program } : {}) })),
    })).sort((a, b) => (b.mountedAt ?? 0) - (a.mountedAt ?? 0) || a.name.localeCompare(b.name))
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
  const { t: tm } = useMachinesContext()
  const t = map.t
  const startDoctor = useStartDoctor(api)
  const names = useMemo(() => sandboxesOn(view, m).map((b) => b.name), [view, m])
  const [tick, setTick] = useState(0)
  const poll = usePoll(15_000)
  const mounts = useMachineMounts(api, m.name, names, [tick, poll, view])
  const [mounting, setMounting] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const [focus, setFocus] = useState<string | null>(null)
  const reload = useCallback(() => setTick((n) => n + 1), [])
  const agentName = useCallback((id: string) => id, [])
  // a Sandbox link: its newest Workspace chosen, and its group scrolled into view
  useEffect(() => {
    const want = picked
    if (!want || !mounts.places) return
    const place = mounts.places.find((p) => p.sandbox === want)
    picked = null
    if (!place) return
    // the Workspace the link named (a peek's Workspace row), else the newest
    const named = pickedWorkspace(want)
    const ws = place.workspaces.find((w) => w.id === named) ?? place.workspaces[0]
    if (ws) setFocus(ws.id)
    requestAnimationFrame(() => document.querySelector(`[data-place="${CSS.escape(want)}"]`)?.scrollIntoView({ block: 'nearest' }))
  }, [mounts.places])

  const placeActions = useCallback((box: string) => (
    <MoreMenu label={tm('sbListMore')}>
      {(dismiss) => (
        <>
          <MenuItemButton onSelect={() => { dismiss(); setMounting(box) }} disabled={!mounts.infos[box]}>{tm('sbWorkspaceMount')}</MenuItemButton>
          <MenuItemButton onSelect={() => { dismiss(); startDoctor('sandbox', box).catch(() => {}) }}>{tm('actDiagnose')}</MenuItemButton>
          <MenuItemButton onSelect={() => { dismiss(); setDeleting(box) }}>{tm('actDelete')}</MenuItemButton>
        </>
      )}
    </MoreMenu>
  ), [tm, mounts.infos, startDoctor])
  const placeEmpty = useCallback((box: string) => (
    <button type="button" className={css.placeMount} onClick={() => setMounting(box)} disabled={!mounts.infos[box]} data-place-mount={box}>
      <span className={mcss.mountRowLabel}><IconPlusOutlineRegular size={12} aria-hidden="true" />{tm('sbWorkspaceMount')}</span>
    </button>
  ), [tm, mounts.infos])

  // the list's +: mount a Workspace in a Sandbox here, or make a new Sandbox (New Sandbox lives in this tab, not the page head)
  const readable = names.filter((box) => mounts.infos[box])
  const sideAdd = (
    <MoreMenu label={tm('wsAdd')} icon={<IconPlusOutlineRegular size={14} />}>
      {(dismiss) => (
        <>
          {readable.slice(0, 8).map((box) => (
            <MenuItemButton key={box} onSelect={() => { dismiss(); setMounting(box) }} data-mount-in={box}>{tm('wsMountIn', { sandbox: box })}</MenuItemButton>
          ))}
          <MenuItemButton separatorBefore={readable.length > 0} icon={<IconPlusOutlineRegular size={14} />} disabled={!canCreate}
            disabledReason={canCreate ? undefined : tm('sandboxAfterPower')} onSelect={() => { dismiss(); onCreate() }} data-new-sandbox-here={m.name}>
            {tm('wsNewSandbox')}
          </MenuItemButton>
        </>
      )}
    </MoreMenu>
  )

  // no Sandbox here yet: the Sandbox list's own empty state and the ones being made
  if (names.length === 0) return <SandboxesTab m={m} view={view} canCreate={canCreate} onCreate={onCreate} />
  const info = mounting ? mounts.infos[mounting] : undefined
  return (
    <div className={css.machineIde} data-machine-workspaces={m.name}>
      <MountsView api={api} t={t} project="" mounts={mounts} events={[]} agentName={agentName} keepEmpty layoutKey={`machine:${m.name}`} sideAdd={sideAdd} flush placeGlyph="sandbox"
        placeActions={placeActions} placeEmpty={placeEmpty} focus={focus}
        emptyPane={<p className={css.machineIdeEmpty}>{tm('sbNoWorkspacesBody')}</p>}
        renderPane={({ ws, place }) => <WorkspacePane key={ws.id} api={api} ws={ws} place={place} agentName={agentName} onChanged={reload} />} />
      {info && (
        <MountWorkspaceDialog info={info as unknown as SandboxInfo} taken={(info.workspaces ?? []).map((w) => w.name || w.ws.slice(w.ws.indexOf(':') + 1))}
          onClose={() => setMounting(null)} onMounted={(ws) => { setMounting(null); setFocus(ws); reload() }} />
      )}
      {deleting && (
        <DeleteSandboxDialog name={deleting} info={(mounts.infos[deleting] ?? null) as SandboxInfo | null} onClose={() => setDeleting(null)} onDeleted={() => { setDeleting(null); reload() }} />
      )}
    </div>
  )
}
