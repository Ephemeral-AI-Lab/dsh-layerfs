/**
 * What a Sandbox's tab and the machine pages share: reading a Sandbox
 * (sandbox.get), its menu (Delete is sandbox.remove; Force delete is a separate
 * explicit action), and the New Sandbox dialog that creates one on a machine
 * from an eligible project.
 */
import clsx from 'clsx'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Button, IconChevronRightOutlineRegular, IconCloseOutlineRegular, IconRightUpOutlineRegular, IconTrashOutlineRegular, Input, MenuItemButton, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import { enc } from '../api.ts'
import { Card, Field, MenuSelect, MoreMenu, Notice, Refusal, StateChip, StatusDot, touchField, type Choice } from '../ui/index.tsx'
import { DeleteSandboxDialog } from './DeleteSandbox.tsx'
import { useMachinesContext } from './context.tsx'
import { MachineGlyph, SandboxGlyph } from './icons.tsx'
import { ImageMenu, defaultPick, findPick, imagePlan, useSandboxImages } from './ImageMenu.tsx'
import { FreeSpaceDialog } from './MachineImages.tsx'
import { useMachineStats } from './MachineStats.tsx'
import {
  BUILT_IN_NAMES, SANDBOX_NAME, clearingCall, gib, opWords, projectRef, shortImage, stateLook, supports,
  type MachineInfo, type MachineSandbox, type MachineSandboxSpaceView, type ProjectSummary, type SandboxActivity, type SandboxInfo,
} from './model.ts'
import { hostGlyphOs, machineBlock, osOfView } from './needs.ts'
import { statsAskable } from './stats.ts'
import { isLowSpace, useSpaceOffered } from './SpaceViews.tsx'
import { cachedAnswer, useQuery, type Query } from '../ui/use-query.ts'
import css from './machines.module.css'

const POLL_MS = 15_000
const SPACE_POLL_MS = 60_000
/** While LayerFS says a command runs in one of its Workspaces. */
const RUNNING_POLL_MS = 5_000
/** How long after a command's start its record is read. */
const STARTED_MS = 800
/** Coalesce burst `sandbox-command` events before rereading visible activity. */
const ACTIVITY_SETTLE_MS = 500
let activityReqSeq = 0

/**
 * Per-machine Sandbox space (`GET /api/machines/:id/sandbox-space`) for a Sandbox list.
 * Non-ready machines return `{ machine, unread }` locally without calling the host.
 */
export function useMachineSandboxSpace(m: Pick<MachineInfo, 'name' | 'state'> | null): Query<MachineSandboxSpaceView | null> {
  const { sandboxSpace } = useMachinesContext()
  const offered = useSpaceOffered()
  const askable = !!m && offered && statsAskable(m)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!askable) return undefined
    const id = setInterval(() => { if (document.visibilityState === 'visible') setTick((n) => n + 1) }, SPACE_POLL_MS)
    return () => clearInterval(id)
  }, [askable])
  return useQuery<MachineSandboxSpaceView | null>(async () => {
    if (!m) return null
    if (!offered) return { machine: m.name, unread: 'unsupported' }
    if (!statsAskable(m)) return { machine: m.name, unread: m.state === 'stopped' ? 'machine_stopped' : `machine_${m.state}` }
    return sandboxSpace(m.name)
  }, [sandboxSpace, m?.name, m?.state, offered], { refresh: [tick], cache: m ? `sandbox-space:${m.name}` : undefined })
}

/**
 * On-demand live activity (`running` commands + uncommitted file count) for the
 * Sandbox names currently on screen. Cancels queued host reads via `rid` when the
 * visible set changes or the caller unmounts, keeps the previous answer during refreshes,
 * and polls every 15 s while visible.
 */
export function useSandboxActivity(names: readonly string[], refreshKey = 0): Query<Record<string, SandboxActivity>> {
  const { sandboxActivity, cancelInspect, api } = useMachinesContext()
  const key = [...new Set(names.map((n) => n.trim()).filter(Boolean))].sort().join(',')
  const [tick, setTick] = useState(0)
  const flight = useRef<string | null>(null)
  useEffect(() => () => {
    if (flight.current) { cancelInspect(flight.current); flight.current = null }
  }, [cancelInspect, key])
  const query = useQuery<Record<string, SandboxActivity>>(async () => {
    if (!key) return {}
    const rid = `sb-act-${Date.now().toString(36)}-${++activityReqSeq}`
    flight.current = rid
    try {
      const rows = await sandboxActivity(key.split(','), { rid })
      return Object.fromEntries(rows.map((r) => [r.name, r]))
    } finally {
      if (flight.current === rid) flight.current = null
    }
  }, [sandboxActivity, key], { refresh: [tick, refreshKey], cache: key ? `sandbox-activity:${key}` : undefined })
  const { reload } = query
  useEffect(() => {
    if (!key) return undefined
    const shown = new Set(key.split(','))
    let timer: ReturnType<typeof setTimeout> | undefined
    const off = api.onEvent('sandbox-command', (event) => {
      const data = event.data as { sandbox?: string } | undefined
      if (!data?.sandbox || !shown.has(data.sandbox) || document.visibilityState !== 'visible') return
      clearTimeout(timer)
      timer = setTimeout(() => void reload(), ACTIVITY_SETTLE_MS)
    })
    return () => { clearTimeout(timer); off() }
  }, [api, key, reload])
  useEffect(() => {
    if (!key) return undefined
    const timer = setInterval(() => { if (document.visibilityState === 'visible') setTick((n) => n + 1) }, POLL_MS)
    return () => clearInterval(timer)
  }, [key])
  return query
}

/**
 * sandbox.get at mount, after its state or count changes, on this host's
 * `sandbox-command` events for it, and while it runs and the window is
 * visible every 15 s, or every 5 s only while a command runs in one of its
 * Workspaces (sandbox.get dials the daemon: layerfs-project#179 B.2).
 */
export function useSandboxRead(name: string, state: string | undefined, count: number | null | undefined, refreshKey = 0): { data: SandboxInfo | null, error: unknown, loading: boolean, reload: () => void } {
  const { readSandbox, api } = useMachinesContext()
  const query = useQuery(() => readSandbox(name), [api, name], { cache: `sandbox:${name}`, refresh: [state, count, refreshKey] })
  const { data, reload: read } = query
  // a command of this host started or ended here: what runs has changed
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const off = api.onEvent('sandbox-command', (event) => {
      const data = event.data as { sandbox?: string, state?: string } | undefined
      if (data?.sandbox !== name || document.visibilityState !== 'visible') return
      clearTimeout(timer)
      // a start is read a moment later, once LayerFS has written the command's record
      timer = setTimeout(() => void read(), data.state === 'ready' ? STARTED_MS : 500)
    })
    return () => { clearTimeout(timer); off() }
  }, [api, name, read])
  const busy = !!data?.workspaces.some((w) => (w.running?.length ?? 0) > 0)
  useEffect(() => {
    if (state !== 'ready') return
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void read() }, busy ? RUNNING_POLL_MS : POLL_MS)
    return () => clearInterval(timer)
  }, [read, state, busy])
  return { ...query, data: data ?? null }
}

/** Normal close reconciles unknown results; explicit force bypasses worker reads. */
export function useClose(name: string): { busy: boolean, error: unknown, unknown: string[] | null, close: (force: boolean, opts?: { rethrow?: boolean }) => Promise<boolean>, forceAllowed: boolean, uncertain: boolean } {
  const { closeSandbox, readSandbox } = useMachinesContext()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [unknown, setUnknown] = useState<string[] | null>(null)
  const refusal = error as { code?: string, detail?: { running?: unknown[] } } | null
  const close = async (force: boolean, opts?: { rethrow?: boolean }): Promise<boolean> => {
    setBusy(true)
    try {
      if (!force && refusal?.code === 'Unknown') { await readSandbox(name); setError(null); return false }
      setError(null)
      setUnknown(await closeSandbox(name, force))
      return true
    } catch (e) {
      setError(e)
      if (opts?.rethrow) throw e
      return false
    } finally {
      setBusy(false)
    }
  }
  const forceAllowed = refusal?.code === 'InUse' || (refusal?.code === 'Busy' && !!refusal.detail?.running?.length)
  return { busy, error, unknown, close, forceAllowed, uncertain: refusal?.code === 'Unknown' }
}

/** Normal Delete (unified consequence confirmation) and Read after uncertainty. */
export function SandboxMenu({ name, op, closing, onOpen, onDeleted }: { name: string, op: MachineSandbox['op'], closing: ReturnType<typeof useClose>, onOpen?: () => void, onDeleted?: () => void }): ReactNode {
  const { t } = useMachinesContext()
  const { busy, close, uncertain } = closing
  const [confirmOpen, setConfirmOpen] = useState(false)
  return (
    <>
      <MoreMenu label={t('moreForSandbox', { name })} disabled={busy}>
        {(dismiss) => (
          <>
            {onOpen && <MenuItemButton icon={<IconChevronRightOutlineRegular size={14} />} onSelect={() => { dismiss(); onOpen() }}>{t('open')}</MenuItemButton>}
            <MenuItemButton danger separatorBefore={!!onOpen} icon={<IconTrashOutlineRegular size={14} />} disabled={busy || (!!op && !op.uncertain)}
              onSelect={() => { dismiss(); if (uncertain) void close(false); else setConfirmOpen(true) }}>
              {uncertain ? t('readSandbox') : t('actDelete')}
            </MenuItemButton>
          </>
        )}
      </MoreMenu>
      {confirmOpen && (
        <DeleteSandboxDialog name={name} closing={closing} onClose={() => setConfirmOpen(false)} onDeleted={onDeleted} />
      )}
    </>
  )
}

/** Suggest a non-colliding Sandbox name from the previous Sandbox (`from`) or project. */
export function suggestSandboxName(opts: {
  project?: string | null | undefined
  projectName?: string | null | undefined
  from?: string | null | undefined
  taken: readonly string[]
}): string {
  const trimmed = opts.from?.trim() ?? ''
  const match = trimmed ? /^(.*)-(\d+)$/.exec(trimmed) : null
  const rawStem = trimmed
    ? (match ? match[1]! : trimmed)
    : (opts.projectName ?? opts.project?.split('/').pop() ?? 'sandbox')
  const baseStem = rawStem.toLowerCase().replace(/[^a-z0-9_.-]+/g, '-').replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '') || 'sandbox'
  let n = trimmed ? (match ? BigInt(match[2]!) + 1n : 2n) : 1n
  let wrapped = false
  const takenSet = new Set(opts.taken)
  for (; ; n += 1n) {
    let suffix = n.toString()
    if (suffix.length > 61) {
      if (wrapped) break
      wrapped = true
      n = 1n
      suffix = '1'
    }
    const stem = baseStem.slice(0, Math.min(50, 62 - suffix.length))
    const candidate = `${stem}-${suffix}`
    if (!takenSet.has(candidate) && !BUILT_IN_NAMES.has(candidate) && SANDBOX_NAME.test(candidate)) return candidate
  }
  return 'sandbox-1'
}

/** Whether `project` can run on `machine`. */
export function projectSupportsMachine(
  p: Pick<ProjectSummary, 'kind' | 'machine'>,
  m: Pick<MachineInfo, 'name' | 'supports'>,
): boolean {
  return p.kind === 'sqlite'
    ? p.machine === m.name && supports(m, 'sqlite') !== false
    : p.kind === 'postgresql' && supports(m, 'postgresql_sandbox') === true
}

/** Whether `machine` is ready (or stopped and startable without a platform block) for creating a Sandbox. */
export function machineSupportsNewSandbox(
  m: Pick<MachineInfo, 'state' | 'platform'>,
  view: Parameters<typeof machineBlock>[1] | null,
): boolean {
  return (m.state === 'ready' || m.state === 'stopped') && (!view || !machineBlock(m, view))
}

function useProjectBranches(project: string): { names: string[], loading: boolean, error: unknown } {
  const { api } = useMachinesContext()
  const key = project ? `project-branches:${project}` : undefined
  const query = useQuery<{ project: string, names: string[] }>(async () => {
    if (!project || typeof api?.call !== 'function') return { project, names: [] }
    const all: string[] = []
    const seen = new Set<string>()
    for (let pos: string | null = '0'; pos !== null;) {
      if (seen.has(pos)) break
      seen.add(pos)
      const listed: { items?: { name: string }[], next?: string | null } = await api.call('GET', `/api/projects/${enc(project)}/branches?pos=${enc(pos)}`)
      all.push(...(listed?.items ?? []).map((b) => b.name).filter((b) => b && b !== 'main'))
      pos = listed?.next ?? null
    }
    return { project, names: [...new Set(all)] }
  }, [api, project], { cache: key })

  if (!project || typeof api?.call !== 'function') return { names: [], loading: false, error: null }
  const cached = query.data?.project === project ? query.data : cachedAnswer<{ project: string, names: string[] }>(key)
  if (cached?.project !== project) return { names: [], loading: query.loading, error: query.loading ? null : query.error }
  return { names: cached.names, loading: query.loading, error: query.error }
}

export interface NewSandboxDialogProps {
  /** Target machine (fixed when opened from a machine page; initial value when continuing/prefilling). */
  machine?: MachineInfo | null | undefined
  taken: string[]
  /** An image Id to preselect (the Images tab's New Sandbox on a stored image, or Continue). */
  image?: string | undefined
  /** Prefilled project key (`<store>/<project>`). */
  project?: string | undefined
  /** Prefilled side Branch name to mount on create (`--mount`). */
  branch?: string | undefined
  /** Stopped Sandbox name when opened from "Continue in a new Sandbox". */
  from?: string | undefined
  onClose: () => void
}

/**
 * Shared project, deduplicated Branch list, and prefill props for every
 * "Continue in a new Sandbox" trigger (SandboxHeader and SandboxStopped).
 */
export function sandboxContinueState({
  name,
  info,
  listed,
  branches: extraBranches,
}: {
  name: string
  info: SandboxInfo | null
  listed?: MachineSandbox | undefined
  branches?: readonly string[] | null | undefined
}): {
  project: string | null
  branches: string[]
  dialogProps: Pick<NewSandboxDialogProps, 'image' | 'project' | 'branch' | 'from'>
} {
  const project = info?.project ?? listed?.project ?? null
  const detailBranches = (info?.workspaces ?? []).map((w) => w.branch).filter((b): b is string => !!b)
  const fallbackBranches = (listed?.branches ?? extraBranches ?? []).filter((b): b is string => !!b)
  const branches = [...new Set(detailBranches.length > 0 ? detailBranches : fallbackBranches)]
  return {
    project,
    branches,
    dialogProps: {
      image: info?.image ?? listed?.image ?? undefined,
      project: project ?? undefined,
      branch: branches.find((b) => b !== 'main'),
      from: name,
    },
  }
}

/**
 * New Sandbox dialog: supports prefilled project, branch (`--mount`),
 * machine, and "Continue in a new Sandbox" banner (`from`). SQLite projects
 * stay pinned to the machine holding their Store (with free space shown);
 * changing the project clears the branch selection.
 */
export function NewSandboxDialog({
  machine: initialMachine = null,
  taken: existing,
  image,
  project: initialProject,
  branch: initialBranch,
  from,
  onClose,
}: NewSandboxDialogProps): ReactNode {
  const { t, tw, projects: readProjects, createSandbox, readSandbox, refusal, openStorageTab, useCreations, useMachines } = useMachinesContext()
  const fleet = useMachines((s) => (s.data?.available ? s.data : null))
  const knownMachines = useMemo(() => fleet?.machines ?? (initialMachine ? [initialMachine] : []), [fleet, initialMachine])
  const usableMachines = useMemo(
    () => knownMachines.filter((m) => machineSupportsNewSandbox(m, fleet)),
    [knownMachines, fleet],
  )
  const lockedMachine = initialMachine && initialProject === undefined && from === undefined ? initialMachine : null
  const creations = useCreations((all) => all)
  // names a create still running (or failed, until dismissed) holds
  const taken = [...existing, ...Object.values(creations).filter((c) => c.phase !== 'done').map((c) => c.input.name)]
  const [projects, setProjects] = useState<{ data: ProjectSummary[] | null, error: unknown, loading: boolean }>({ data: null, error: null, loading: true })
  const loadProjects = useCallback(() => {
    setProjects({ data: null, error: null, loading: true })
    readProjects().then((data) => setProjects({ data, error: null, loading: false }), (error) => setProjects({ data: null, error, loading: false }))
  }, [readProjects])
  useEffect(() => { loadProjects() }, [loadProjects])

  const eligible = useMemo(() => {
    const all = projects.data ?? []
    if (lockedMachine) return all.filter((p) => projectSupportsMachine(p, lockedMachine))
    if (fleet || initialMachine) return all.filter((p) => usableMachines.some((m) => projectSupportsMachine(p, m)))
    return all
  }, [projects.data, lockedMachine, fleet, initialMachine, usableMachines])

  const initialMount = initialBranch && initialBranch !== 'main' ? initialBranch : ''
  const [project, setProject] = useState(initialProject ?? '')
  const [branch, setBranch] = useState(initialMount)
  const [machineName, setMachineName] = useState(initialMachine?.name ?? '')
  const [name, setName] = useState(() => (initialProject || from ? suggestSandboxName({ project: initialProject, from, taken }) : ''))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [observation, setObservation] = useState('')
  const uncertain = (error as { code?: string } | null)?.code === 'Unknown'

  const selectedProj = eligible.find((p) => p.key === project) ?? (projects.data ?? []).find((p) => p.key === project) ?? null
  const pgMachines = useMemo(() => usableMachines.filter((m) => supports(m, 'postgresql_sandbox') === true), [usableMachines])
  const targetMachine = useMemo<MachineInfo | null>(() => {
    if (lockedMachine) return lockedMachine
    if (selectedProj?.kind === 'sqlite') {
      return usableMachines.find((m) => m.name === selectedProj.machine) ?? null
    }
    if (selectedProj?.kind === 'postgresql') {
      return pgMachines.find((m) => m.name === machineName) ?? pgMachines[0] ?? null
    }
    return usableMachines.find((m) => m.name === machineName) ?? null
  }, [lockedMachine, selectedProj, usableMachines, pgMachines, machineName])

  const images = useSandboxImages(targetMachine)
  const answer = images.data ?? null
  // macOS host machine runs Sandboxes on the Mac itself (`process` backend): no Image row (its backend says so before the answer does)
  const host = targetMachine ? (answer ? answer.mode === 'host' : targetMachine.backend === 'process') : false
  // undefined: not chosen, the default (D7) follows the answer; null: LayerFS's default
  const [chosen, setChosen] = useState<string | null | undefined>(image)
  const pick = !targetMachine || host ? null : chosen === undefined ? defaultPick(answer) : chosen === null ? null : findPick(answer, chosen) ?? defaultPick(answer)
  const plan = imagePlan(answer, pick, targetMachine?.state ?? null)
  const imagesPending = !!targetMachine && !host && !answer && images.loading
  const imagesFailed = !!targetMachine && !host && !answer && !images.loading && images.error != null

  const machineStats = useMachineStats(targetMachine ?? { name: '', state: 'unknown' })
  const freeBytes = targetMachine ? (machineStats.read?.stats?.resources?.diskFree ?? fleet?.live[targetMachine.name]?.freeDisk ?? null) : null
  const totalBytes = targetMachine ? (machineStats.read?.stats?.resources?.diskTotal ?? targetMachine.disk ?? fleet?.live[targetMachine.name]?.totalDisk ?? null) : null
  const lowSpace = targetMachine?.state === 'ready' && isLowSpace(freeBytes, totalBytes)
  const machineTitle = targetMachine ? targetMachine.name : ''
  const machineOs = targetMachine && fleet && targetMachine.platform === 'host' ? hostGlyphOs(osOfView(fleet)) : undefined

  const branches = useProjectBranches(project)
  const branchChoices = useMemo<Choice<string>[]>(() => {
    const names = [...branches.names]
    if (branch && !names.includes(branch)) names.unshift(branch)
    return [{ value: '', label: t('newBranchNone') }, ...names.map((b) => ({ value: b, label: b }))]
  }, [branches.names, branch, t])

  const choose = (key: string) => {
    if (key !== project) setBranch('')
    setProject(key)
    const pickedProj = eligible.find((p) => p.key === key)
    setName(suggestSandboxName({ project: key, projectName: pickedProj?.name, taken }))
    if (!lockedMachine && pickedProj) {
      if (pickedProj.kind === 'sqlite' && pickedProj.machine) {
        if (pickedProj.machine !== machineName) setChosen(undefined)
        setMachineName(pickedProj.machine)
      } else if (pickedProj.kind === 'postgresql' && !pgMachines.some((m) => m.name === machineName)) {
        const next = pgMachines[0]?.name ?? ''
        if (next !== machineName) setChosen(undefined)
        setMachineName(next)
      }
    }
    setError(null)
  }
  const valid = SANDBOX_NAME.test(name) && !BUILT_IN_NAMES.has(name) && !taken.includes(name)
  const ready = !busy && !uncertain && valid && !imagesPending && !!targetMachine && eligible.some((p) => p.key === project)
  // Free space (a Docker pick whose copy does not fit): a dialog on top of this one, so the form is kept (D14)
  const [freeing, setFreeing] = useState(false)
  const need = pick?.from === 'docker' && answer?.docker?.available ? answer.docker.images.find((r) => r.id === pick.id)?.need ?? null : null
  const make = async () => {
    if (!ready || !targetMachine) return
    if (plan.label === 'free') { setFreeing(true); return }
    setBusy(true)
    setError(null)
    try {
      // always the picked row's id; none when the images could not be read (LayerFS's default)
      await createSandbox(project, {
        name,
        machine: targetMachine.name,
        ...(branch ? { mount: branch } : {}),
        ...(pick ? { image: pick.id } : {}),
        ...(plan.label === 'start' ? { start: true } : {}),
      })
      onClose()
    } catch (e) { setError(e) } finally { setBusy(false) }
  }
  const showContinueNote = !!(from && initialMount && branch === initialMount && (!initialProject || project === initialProject))
  const canPickPgMachine = !lockedMachine && selectedProj?.kind === 'postgresql' && pgMachines.length > 1
  return (
    <Modal open onClose={() => { if (!busy) onClose() }} title={t('newTitle')} closeLabel={t('close')} className={css.dialog} contentClassName={css.dialogContent}
      footer={(
        <>
          <Button variant="outline" disabled={busy} onClick={onClose}>{t('cancel')}</Button>
          <Button variant="primary" disabled={!ready} onClick={() => void make()}>
            {busy ? t('creating') : t(plan.label === 'start' ? 'startAndCreate' : plan.label === 'free' ? 'freeSpace' : 'newCreate')}
          </Button>
        </>
      )}>
      <form className={css.form} onSubmit={(e) => { e.preventDefault(); void make() }}>
        {projects.error != null
          ? (
            <>
              <Refusal error={projects.error} labels={refusal} className={css.errorText} />
              <div><Button type="button" size="sm" variant="outline" onClick={loadProjects}>{t('retryProjects')}</Button></div>
            </>
          )
          : projects.loading
            ? <p role="status" className={css.muted}>{t('projectsLoading')}</p>
            : eligible.length === 0
              ? (
                <>
                  <p role="status" className={css.muted}>{t('projectsNone', { machine: (lockedMachine ?? targetMachine)?.name ?? '' })}</p>
                  <div><Button type="button" size="sm" variant="outline" icon={<IconRightUpOutlineRegular size={13} />} onClick={() => { onClose(); openStorageTab('overview') }}>{t('openStorage')}</Button></div>
                </>
              )
              : (
                <>
                  <Field label={t('newProject')}>
                    <MenuSelect label={t('newProject')} value={project} placeholder={t('chooseProject')} disabled={busy || uncertain}
                      options={eligible.map((p) => ({ value: p.key, label: p.key }))} onChange={choose} />
                  </Field>
                  <Field label={t('newBranch')} hint={branches.error != null ? t('branchesFailed') : showContinueNote ? t('newContinue', { old: from! }) : !branches.loading && project && branches.names.length === 0 ? t('branchesNone') : undefined}>
                    <MenuSelect label={t('newBranch')} value={branch}
                      placeholder={branches.loading ? t('branchesLoading') : t('newBranchNone')}
                      disabled={busy || uncertain || !project}
                      options={branchChoices} onChange={setBranch} />
                  </Field>
                  {canPickPgMachine ? (
                    <Field label={t('newSbMachine')}>
                      <MenuSelect label={t('newSbMachine')} value={targetMachine?.name ?? ''} placeholder={t('chooseMachine')} disabled={busy || uncertain}
                        options={pgMachines.map((m) => ({ value: m.name, label: m.name }))}
                        onChange={(next) => { setMachineName(next); setChosen(undefined) }} />
                    </Field>
                  ) : targetMachine && (
                    <Field label={t('newSbMachine')} hint={selectedProj?.kind === 'sqlite' ? t('newMachineFixed') : undefined} group>
                      <span className={css.fixedMachine} data-new-machine-fixed>
                        <MachineGlyph platform={targetMachine.platform} os={machineOs} size={14} />
                        <span>{machineTitle}</span>
                        {targetMachine.state === 'stopped' && (
                          <span className={css.fixedState}>
                            <StatusDot state="idle" size={6} />
                            {t('mStopped')} · {t('newMachineStarts')}
                          </span>
                        )}
                        {freeBytes != null && (
                          <span className={lowSpace ? css.fixedWarn : css.muted} data-tone={lowSpace ? 'warning' : undefined}>
                            {lowSpace ? t('newMachineLowSpace', { free: gib(freeBytes) }) : t('mFree', { free: gib(freeBytes) })}
                          </span>
                        )}
                      </span>
                    </Field>
                  )}
                  {targetMachine && (host
                    ? <p className={css.muted}>{t('hostOwnSystem')}</p>
                    : (
                      <Field label={t('image')} hint={plan.note && !imagesFailed ? tw(plan.note) : undefined}>
                        <ImageMenu machine={targetMachine} images={images} value={pick?.id ?? null} disabled={busy || uncertain}
                          onChange={(next) => setChosen(next?.id ?? null)} />
                      </Field>
                    ))}
                  {imagesFailed && (
                    <>
                      <Refusal error={images.error} labels={refusal} compact className={css.errorText} />
                      <div><Button type="button" size="sm" variant="ghost" onClick={images.reload}>{t('imagesRetry')}</Button></div>
                    </>
                  )}
                  <Field label={t('newName')} hint={t('sandboxNameHint')} error={name && !valid ? t('errSandboxName') : null}>
                    <Input className={clsx(touchField, css.monoInput)} value={name} onChange={(e) => setName(e.target.value)} disabled={busy || uncertain} spellCheck={false} maxLength={63} />
                  </Field>
                </>
              )}
        {error != null && <Refusal error={error} labels={refusal} className={css.errorText} />}
        {uncertain && (
          <Notice>
            <p>{t('createUncertain')}</p>
            <div>
              <Button type="button" size="sm" variant="outline" disabled={busy} onClick={async () => {
                setBusy(true)
                try { const current = await readSandbox(name); setObservation(t('sandboxStateIs', { state: current.state ?? t('stateUnknown') })) } catch (e) { setObservation(e instanceof Error ? e.message : String(e)) } finally { setBusy(false) }
              }}>{t('readSandbox')}</Button>
            </div>
            {observation && <p role="status">{observation}</p>}
          </Notice>
        )}
      </form>
      {freeing && targetMachine && <FreeSpaceDialog machine={targetMachine} need={need} onClose={(freed) => { setFreeing(false); if (freed) images.reload() }} />}
    </Modal>
  )
}
