/**
 * What a Sandbox's tab and the machine pages share: reading a Sandbox
 * (sandbox.get), its menu (Delete is sandbox.remove; Force delete is a separate
 * explicit action), and the New Sandbox dialog that creates one on a machine
 * from an eligible project.
 */
import clsx from 'clsx'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Button, IconChevronRightOutlineRegular, IconCloseOutlineRegular, IconRightUpOutlineRegular, IconTrashOutlineRegular, Input, MenuItemButton } from '@deepseek-ai/dsh-client-ui-primitives'
import { enc } from '../api.ts'
import { Card, Field, MenuSelect, MoreMenu, Notice, Refusal, StateChip, StatusDot, touchField, type Choice } from '../ui/index.tsx'
import { DeleteSandboxDialog } from './DeleteSandbox.tsx'
import { useMachinesContext } from './context.tsx'
import type { NewSandbox } from './controller.ts'
import { MachineGlyph } from './icons.tsx'
import { DialogFrame } from '../ui/DialogFrame.tsx'
import { ImageMenu, defaultPick, findPick, imagePlan, useSandboxImages } from './ImageMenu.tsx'
import { FreeSpaceDialog } from './MachineImages.tsx'
import { useMachineStats } from './MachineStats.tsx'
import {
  BUILT_IN_NAMES, SANDBOX_NAME, builtinSandbox, clearingCall, diskSize, gib, opWords, projectRef, sandboxProjects, shortImage, stateLook, supports,
  type MachineInfo, type MachineSandbox, type MachineSandboxSpaceView, type ProjectSummary, type SandboxActivity, type SandboxInfo,
} from './model.ts'
import { hostGlyphOs, machineBlock, osOfView } from './needs.ts'
import { statsAskable } from './stats.ts'
import { isLowSpace, useSpaceOffered } from './SpaceViews.tsx'
import { cachedAnswer, useQuery, type Query } from '../ui/use-query.ts'
import css from './machines.module.css'
import tcss from './terminal.module.css'
import { busyLabel } from './BusyLabel.tsx'
import { CreationList } from './SandboxJobs.tsx'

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
      // stopped (its Stop, from any view): the Sandbox stays as it was, nothing to show
      if ((e as { code?: string } | null)?.code === 'Stopped') return false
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
  // the built-in host environment is never deleted: only its Workspaces unmount
  if (builtinSandbox(name) && !onOpen) return null
  return (
    <>
      <MoreMenu label={t('moreForSandbox', { name })} disabled={busy}>
        {(dismiss) => (
          <>
            {onOpen && <MenuItemButton icon={<IconChevronRightOutlineRegular size={14} />} onSelect={() => { dismiss(); onOpen() }}>{t('open')}</MenuItemButton>}
            {!builtinSandbox(name) && (
              <MenuItemButton danger separatorBefore={!!onOpen} icon={<IconTrashOutlineRegular size={14} />} disabled={busy || (!!op && !op.uncertain)}
                onSelect={() => { dismiss(); if (uncertain) void close(false); else setConfirmOpen(true) }}>
                {uncertain ? t('readSandbox') : t('actDelete')}
              </MenuItemButton>
            )}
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
  /**
   * The machine to start on when none is fixed: the one the page shows (a machine, a Sandbox's
   * machine, a SQLite Store's machine). Not given, the machine the last New Sandbox used.
   */
  prefer?: string | null | undefined
  /** Only these machines are offered (Mount a Workspace of a PostgreSQL project: the machines attached to its Store). */
  within?: readonly string[] | null | undefined
  /** After a create starts (the dialog closes): the page can show where its progress is. */
  onCreated?: ((input: NewSandbox) => void) | undefined
  onClose: () => void
}

/** The machine the last New Sandbox used, in this browser: the next one starts there. */
const LAST_MACHINE_KEY = 'dsh-layerfs:new-sandbox:machine'
const lastMachine = (): string | null => { try { return localStorage.getItem(LAST_MACHINE_KEY) } catch { return null } }
const rememberMachine = (name: string): void => { try { localStorage.setItem(LAST_MACHINE_KEY, name) } catch { /* private mode */ } }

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
  // records layout 4: each Workspace names its project; Continue mounts the first side Branch whose project is known
  const projects = sandboxProjects(info ?? listed ?? {})
  const first = (info?.workspaces ?? []).find((w) => !!w.branch && w.branch !== 'main' && !!(w.project ?? info?.project))
  const project = first?.project ?? info?.project ?? listed?.project ?? (projects.length === 1 ? projects[0]! : null)
  const detailBranches = (info?.workspaces ?? []).map((w) => w.branch).filter((b): b is string => !!b)
  const fallbackBranches = (listed?.branches ?? extraBranches ?? []).filter((b): b is string => !!b)
  const branches = [...new Set(detailBranches.length > 0 ? detailBranches : fallbackBranches)]
  return {
    project,
    branches,
    dialogProps: {
      image: info?.image ?? listed?.image ?? undefined,
      project: project ?? undefined,
      branch: project ? first?.branch ?? branches.find((b) => b !== 'main') : undefined,
      from: name,
    },
  }
}

/**
 * New Sandbox dialog. Records layout 4: a Sandbox is an environment bound to
 * no project, so the dialog asks only where it runs (the machine), its image,
 * its name and, optionally, K (the Workspaces each of its Store daemons holds);
 * Workspaces from any project are mounted into it afterwards. "Continue in a
 * new Sandbox" (`project`, `branch`, `from`) creates it on the machine the
 * project's Sandboxes run on (a SQLite project's: its Store's) and then mounts
 * that Branch into it.
 */
export function NewSandboxDialog({
  machine: initialMachine = null,
  taken: existing,
  image,
  project: initialProject,
  branch: initialBranch,
  from,
  prefer,
  within,
  onCreated,
  onClose,
}: NewSandboxDialogProps): ReactNode {
  const { t, tw, projects: readProjects, createSandbox, readSandbox, refusal, useCreations, useMachines, stopCreation } = useMachinesContext()
  const fleet = useMachines((s) => (s.data?.available ? s.data : null))
  const knownMachines = useMemo(() => fleet?.machines ?? (initialMachine ? [initialMachine] : []), [fleet, initialMachine])
  const usableMachines = useMemo(
    () => knownMachines.filter((m) => machineSupportsNewSandbox(m, fleet)),
    [knownMachines, fleet],
  )
  // Continue mounts this project's Branch once the Sandbox runs
  const continuing = !!(initialProject && initialBranch && initialBranch !== 'main')
  const mount = continuing ? initialBranch! : ''
  const lockedMachine = initialMachine && !continuing ? initialMachine : null
  const creations = useCreations((all) => all)
  // names a create still running (or failed, until dismissed) holds
  const taken = [...existing, ...Object.values(creations).filter((c) => c.phase !== 'done').map((c) => c.input.name)]
  // the continued project's kind and machine (a SQLite project's Sandboxes run on its Store's machine); nothing is read otherwise
  const [projects, setProjects] = useState<{ data: ProjectSummary[] | null, error: unknown, loading: boolean }>({ data: null, error: null, loading: continuing })
  useEffect(() => {
    if (!continuing) return
    readProjects().then((data) => setProjects({ data, error: null, loading: false }), (error) => setProjects({ data: null, error, loading: false }))
  }, [readProjects, continuing])
  const continued = continuing ? (projects.data ?? []).find((p) => p.key === initialProject) ?? null : null

  const [machineName, setMachineName] = useState(() => initialMachine?.name ?? prefer ?? lastMachine() ?? '')
  const [name, setName] = useState(() => suggestSandboxName({ project: initialProject, from, taken }))
  const [k, setK] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [observation, setObservation] = useState('')
  const uncertain = (error as { code?: string } | null)?.code === 'Unknown'

  const pgMachines = useMemo(() => usableMachines.filter((m) => supports(m, 'postgresql_sandbox') === true), [usableMachines])
  // where it may run: the locked machine; a continued SQLite project's Store machine; a continued PostgreSQL project's PostgreSQL machines; else any usable machine
  const choices = useMemo<MachineInfo[]>(() => {
    if (lockedMachine) return [lockedMachine]
    if (continued?.kind === 'sqlite') return usableMachines.filter((m) => m.name === continued.machine)
    if (continued?.kind === 'postgresql') return pgMachines
    if (within) return usableMachines.filter((m) => within.includes(m.name))
    return usableMachines
  }, [lockedMachine, continued, usableMachines, pgMachines, within])
  const targetMachine = useMemo<MachineInfo | null>(() => {
    if (lockedMachine) return lockedMachine
    return choices.find((m) => m.name === machineName)
      ?? choices.find((m) => m.platform === 'host' && m.state === 'ready')
      ?? choices.find((m) => m.state === 'ready')
      ?? choices[0]
      ?? null
  }, [lockedMachine, choices, machineName])

  // the creates running on its machine, each with its bar and Stop (the dialog closes once a create is admitted; the job goes on)
  const running = targetMachine ? Object.values(creations).filter((c) => c.input.machine === targetMachine.name && !['done', 'failed', 'stopped'].includes(c.phase)) : []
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
  const machineOs = (m: MachineInfo) => (fleet && m.platform === 'host' ? hostGlyphOs(osOfView(fleet)) : undefined)

  const valid = SANDBOX_NAME.test(name) && !BUILT_IN_NAMES.has(name) && !taken.includes(name)
  const kValue = k.trim() === '' ? undefined : Number(k.trim())
  const kValid = kValue === undefined || (Number.isSafeInteger(kValue) && kValue >= 1 && kValue <= 256)
  const ready = !busy && !uncertain && valid && kValid && !imagesPending && !!targetMachine && (!continuing || !projects.loading)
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
      const input: NewSandbox = {
        name,
        machine: targetMachine.name,
        ...(kValue !== undefined ? { workspaces: kValue } : {}),
        ...(mount ? { mount } : {}),
        ...(pick ? { image: pick.id } : {}),
        ...(plan.label === 'start' ? { start: true } : {}),
      }
      await createSandbox(continuing ? initialProject! : null, input)
      rememberMachine(targetMachine.name)
      onClose()
      onCreated?.(input)
    } catch (e) { setError(e) } finally { setBusy(false) }
  }
  const fixedMachine = (m: MachineInfo) => (
    <span className={css.fixedMachine} data-new-machine-fixed>
      <MachineGlyph platform={m.platform} os={machineOs(m)} size={14} />
      <span>{m.name}</span>
      {m.state === 'stopped' && (
        <span className={css.fixedState}>
          <StatusDot state="idle" size={6} />
          {t('mStopped')} · {t('newMachineStarts')}
        </span>
      )}
      {freeBytes != null && (
        <span className={lowSpace ? css.fixedWarn : css.muted} data-tone={lowSpace ? 'warning' : undefined}>
          {lowSpace ? t('newMachineLowSpace', { free: diskSize(freeBytes) }) : t('mFree', { free: diskSize(freeBytes) })}
        </span>
      )}
    </span>
  )
  return (
    <DialogFrame onClose={() => { if (!busy) onClose() }} title={t('newTitle')} busy={busy} closeLabel={t('close')} className={css.dialog} bodyClassName={css.dialogContent}
      footer={(
        <>
          {/* why Create waits, beside it */}
          {imagesPending && !busy ? <span className={tcss.footReason} role="status" data-new-why="images">{t('newWhyImages')}</span> : null}
          <Button variant="outline" className={tcss.press} disabled={busy} onClick={onClose}>{t('cancel')}</Button>
          <Button variant="primary" className={tcss.press} disabled={!ready} aria-busy={busy || undefined} onClick={() => void make()}>
            {busyLabel(busy, t(plan.label === 'start' ? 'startAndCreate' : plan.label === 'free' ? 'freeSpace' : 'newCreate'), t('creating'))}
          </Button>
        </>
      )}>
      <form className={css.form} onSubmit={(e) => { e.preventDefault(); void make() }} data-new-sandbox>
        {continuing && (
          <Notice>
            <p data-new-continue>{t('newContinueMount', { project: initialProject!, branch: mount })}{from ? ` ${t('newContinue', { old: from })}` : ''}</p>
          </Notice>
        )}
        <CreationList creations={running} t={t} onStop={stopCreation} />
        {projects.error != null && <Refusal error={projects.error} labels={refusal} className={css.errorText} />}
        {!targetMachine
          ? <p role="status" className={css.muted}>{projects.loading ? t('projectsLoading') : t('noMachineForSandbox')}</p>
          : choices.length > 1 ? (
            <Field label={t('newSbMachine')}>
              <MenuSelect label={t('newSbMachine')} value={targetMachine.name} placeholder={t('chooseMachine')} disabled={busy || uncertain}
                options={choices.map((m) => ({ value: m.name, label: m.name }))}
                onChange={(next) => { setMachineName(next); setChosen(undefined) }} />
            </Field>
          ) : (
            <Field label={t('newSbMachine')} group>
              {fixedMachine(targetMachine)}
            </Field>
          )}
        {targetMachine && !host && (
          <Field label={t('image')} hint={plan.note && !imagesFailed ? tw(plan.note) : undefined}>
            <ImageMenu machine={targetMachine} images={images} value={pick?.id ?? null} disabled={busy || uncertain}
              onChange={(next) => setChosen(next?.id ?? null)} />
          </Field>
        )}
        {imagesFailed && (
          <>
            <Refusal error={images.error} labels={refusal} compact className={css.errorText} />
            <div><Button type="button" size="sm" variant="ghost" onClick={images.reload}>{t('imagesRetry')}</Button></div>
          </>
        )}
        <Field label={t('newName')} error={name && !valid ? t('errSandboxName') : null}>
          <Input className={clsx(touchField, css.monoInput)} value={name} onChange={(e) => setName(e.target.value)} disabled={busy || uncertain} spellCheck={false} maxLength={63} />
        </Field>
        <Field label={t('newWorkspaces')} error={!kValid ? t('errWorkspaces') : null}>
          <Input className={clsx(touchField, css.monoInput, tcss.quietPlaceholder)} value={k} inputMode="numeric" placeholder={t('newWorkspacesPlaceholder')} onChange={(e) => setK(e.target.value)} disabled={busy || uncertain} maxLength={3} data-new-workspaces />
        </Field>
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
    </DialogFrame>
  )
}
