/**
 * Mount a Workspace (a project's or a conversation's Workspaces tab, a
 * machine's Workspaces tab, a Sandbox's own ⋯ › Mount a Workspace), as one
 * flat form (layout A, owner 2026-12-11):
 *
 *   head     "Mount journal" and the Store, quiet, after it (no project head)
 *   fields   the Mount form (NewWorkspace, compact): the Project only when no
 *            project is fixed, the Branch and Use it on one row, the fork's
 *            fields under them when it forks
 *   list     "Where it runs": one hairline list, no cards. A machine is a
 *            header row (its glyph, name, state dot, one short coloured tag
 *            saying why it can or cannot take the project, mount-form.ts
 *            machineFit, and its one action: Start, the machine card's own
 *            power button, or Attach, Store › Machines' attach, pg-attach.ts).
 *            Under a usable machine its Sandboxes are radio rows and "+ New
 *            Sandbox on <machine>" (fixed to it); the host machine's header is
 *            itself the choice: This Mac, host mode. A PostgreSQL Store
 *            attached to no machine says so in one line, with Attach a machine.
 *   footer   why Mount waits, Cancel, and Mount naming its target.
 *
 * The usable machines come first; the target chosen last for the project is
 * chosen again while its machine is usable, else the one usable machine (and
 * host mode on it). A machine page's dialog shows that machine alone. Never a
 * session's own Sandbox (it closes with its conversation).
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Button, IconCloseOutlineRegular, IconPlusOutlineRegular, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import clsx from 'clsx'
import { AttachPicker, ReachResult, StepTrail } from '../storage/PgDialogs.tsx'
import { attachOne, refusedReach } from '../storage/pg-attach.ts'
import { attachFailure } from '../storage/store-rows.ts'
import type { PgReachTest, StorageView } from '../storage/types.ts'
import { Contained, Refusal, type Tone } from '../ui/index.tsx'
import { useQuery } from '../ui/use-query.ts'
import tones from '../ui/tones.module.css'
import dcss from '../ui/dialog.module.css'
import { blockedOf, glyphOs } from './Board.tsx'
import { MachineGlyph } from './icons.tsx'
import { useMachinesContext } from './context.tsx'
import { useMachineJobOf, useMachineJobs } from './machine-jobs.ts'
import type { NewSandbox } from './controller.ts'
import { downReason, machineState, thingLook, type AvailableView, type MachineInfo, type MachineSandbox, type ProjectSummary, type SandboxInfo } from './model.ts'
import { HOST_TARGET, attachedNowhere, failedCreate, firstPick, foldRows, machineFit, machineRows, mountBlocker, mountLabel, mountTargets, type MachineFit } from './mount-form.ts'
import { engineStart, hostNameKey, osOfView, stepReasons } from './needs.ts'
import { failureWords } from './images.ts'
import { PowerButton, useMachineRun, type Run } from './parts.tsx'
import { NewSandboxDialog } from './Sandboxes.tsx'
import { NewWorkspace } from './SandboxTerminals.tsx'
import css from './terminal.module.css'

/** How often a Sandbox still being made is read again. */
const WAIT_MS = 2000

const LAST_KEY = 'dsh-layerfs:mount-for:'
function lastSandbox(scope: string): string | null {
  try { return localStorage.getItem(LAST_KEY + scope) } catch { return null }
}
function rememberSandbox(scope: string, name: string): void {
  try { localStorage.setItem(LAST_KEY + scope, name) } catch { /* not kept */ }
}

/** A machine's state as a dot's tone (the plugin's tones): running green, stopped or starting a warning, broken red. */
function machineTone(m: MachineInfo, fit: MachineFit): Tone {
  if (fit.kind === 'busy') return 'warning'
  if (m.state === 'ready') return 'success'
  if (m.state === 'stopped') return 'warning'
  if (m.state === 'broken') return 'danger'
  return 'neutral'
}

/** Why a machine can or cannot take the project, as its tag's tone (accent: an action fixes it). */
const FIT_TONE: Record<MachineFit['kind'], Tone | 'accent'> = {
  ready: 'success', busy: 'warning', stopped: 'warning', attach: 'accent', elsewhere: 'info', unsupported: 'warning', blocked: 'warning', broken: 'danger',
}

/** A Sandbox state's dot tone on its row. */
const boxTone = (b: MachineSandbox): Tone => {
  const tone = thingLook('sandbox', b).tone
  return tone === 'success' ? 'success' : tone === 'danger' ? 'danger' : 'warning'
}

/** The chosen target's state: what the Mount form mounts in, once it runs. */
type TargetState =
  | { kind: 'none' | 'wait', info: SandboxInfo | null }
  | { kind: 'ready', info: SandboxInfo }
  | { kind: 'gone' | 'broken', info: SandboxInfo | null, why: string | null }

export function MountForProjectDialog({ project, machine: onMachine, sandbox: initialSandbox, branch, session, onClose, onMounted, branchName }: {
  /** `<store>/<project>`: the project mounted (fixed). Absent: any project the chosen Sandbox's machine can mount. */
  project?: string | undefined
  /** Only this machine (a machine's Workspaces tab). */
  machine?: string | undefined
  /** The Sandbox chosen at first (a Sandbox's own Mount a Workspace). */
  sandbox?: string | undefined
  /** The Branch the new Workspace forks from (the conversation's). */
  branch?: string | undefined
  /** Mounted for this conversation's agent (its Workspaces tab): LayerFS records the conversation as its caller. Absent: the app mounts it. */
  session?: string | undefined
  onClose: () => void
  /** The new Workspace's handle, `<sandbox>:<name>`. */
  onMounted: (ws: string) => void
  /** A session Branch (`dsh.<hex>`) by its chat's title, in the Branch picker. */
  branchName?: ((branch: string) => string | undefined) | undefined
}): ReactNode {
  const { t, projects: readProjects, activate, useMachines, useCreations, refusal, api, reload, storageT } = useMachinesContext()
  // the machines view is read while the dialog is open (the machine rows, their Sandboxes, New Sandbox's machines)
  useEffect(() => activate(), [activate])
  const fleet = useMachines((s) => (s.data?.available ? s.data : null))
  const jobs = useMachineJobs(api)
  const [summary, setSummary] = useState<{ project: ProjectSummary | null, error: unknown } | null>(project ? null : { project: null, error: null })
  useEffect(() => {
    if (!project) return
    let live = true
    readProjects().then((all) => { if (live) setSummary({ project: all.find((p) => p.key === project) ?? null, error: null }) },
      (error) => { if (live) setSummary({ project: null, error }) })
    return () => { live = false }
  }, [readProjects, project])
  const fixed = summary?.project ?? null
  const pg = fleet?.postgresql ?? null
  const hostMachine = fleet?.machines.find((m) => m.platform === 'host')?.name ?? null
  const hostName = fleet ? t(hostNameKey(osOfView(fleet))) : t('hostMac')
  const store = project ? project.slice(0, project.indexOf('/')) : ''

  // every machine (a machine page: its own), each with its fit for the project, usable first
  const rows = useMemo(() => {
    if (!fleet) return []
    const shown = fleet.machines.filter((m) => !onMachine || m.name === onMachine)
    return machineRows(shown.map((m) => {
      const block = blockedOf(m, fleet)
      const starting = jobs.some((j) => j.name === m.name && !j.ended && j.kind !== 'load-image')
      return { m, fit: machineFit(m, fixed, pg, { block: block ? (engineStart(m, block, osOfView(fleet)) ? 'engine' : true) : false, starting }) }
    }))
  }, [fleet, onMachine, fixed, pg, jobs])
  const fits = useMemo(() => rows.map((r) => r.fit), [rows])
  // the long tail (stopped machines the Store is not attached to; many that can never take it) behind one row
  const fold = useMemo(() => foldRows(rows), [rows])
  const [more, setMore] = useState(false)
  // the Sandboxes a Workspace can go in (never a session's own nor an earlier build's); host mode is the host machine's own target
  const targets = useMemo(() => mountTargets(fleet?.sandboxes ?? [], null), [fleet])
  const boxesOn = (machine: string) => targets.filter((b) => b.machine === machine && b.name !== HOST_TARGET)

  const scope = project ?? `machine:${onMachine ?? ''}`
  const [picked, setPicked] = useState<string | null>(null)
  const [where, setWhere] = useState(initialSandbox ?? '')
  const [touched, setTouched] = useState(!!initialSandbox)
  /** New Sandbox open, fixed to this machine. */
  const [making, setMaking] = useState<string | null>(null)
  const [attaching, setAttaching] = useState<StorageView | null>(null)
  // the Sandbox the dialog was opened on: its machine
  useEffect(() => {
    if (!initialSandbox || picked || !fleet) return
    const machine = initialSandbox === HOST_TARGET ? hostMachine : targets.find((b) => b.name === initialSandbox)?.machine ?? onMachine ?? null
    if (machine) setPicked(machine)
  }, [initialSandbox, picked, fleet, targets, hostMachine, onMachine])
  // until the person picks: the target chosen last here, else the one usable machine (a Start or an Attach may make one)
  useEffect(() => {
    if (touched || picked || !fleet || !summary) return
    const pick = firstPick(fits, targets, lastSandbox(scope), hostMachine)
    if (!pick.machine) return
    setPicked(pick.machine)
    // host mode is the host machine's one target while it holds no Sandbox of its own
    const target = pick.target ?? (pick.machine === hostMachine && !boxesOn(pick.machine).length ? HOST_TARGET : null)
    if (target) setWhere(target)
  }, [touched, picked, fleet, summary, fits, targets, scope, hostMachine]) // eslint-disable-line react-hooks/exhaustive-deps

  /** A target on a machine: a Sandbox, or host mode (the host machine's header). */
  const choose = (machine: string, target: string) => { setTouched(true); setPicked(machine); setWhere(target) }
  const pickedRow = rows.find((r) => r.m.name === picked && r.fit.usable) ?? null
  // the chosen target lives on the chosen usable machine (a Start or a stop may take it away)
  const target = pickedRow && where ? where : ''
  const created = (machine: string) => (input: NewSandbox) => { choose(machine, input.name); setMaking(null) }
  // a Sandbox made here whose create failed: why, not "is gone"
  const creations = useCreations((all) => all)
  const failure = target && target !== HOST_TARGET && !targets.some((b) => b.name === target) ? failedCreate(creations, target) : null
  const chosen = useTarget(target, targets.find((b) => b.name === target)?.state, hostMachine, failure)
  const nowhere = attachedNowhere(fixed, pg) && !onMachine
  const blocker = mountBlocker(fits, pickedRow?.m.name ?? null, pickedRow ? boxesOn(pickedRow.m.name).length : 0)
  const blockerWords = blocker.key === 'mountWhyNone' ? t('mountWhyNone', { project: project ?? '' }) : t(blocker.key, blocker.values)
  // the Mount button names its target; with none yet it is plain Mount (or Fork and mount)
  const submitWords = (forking: boolean) => {
    if (!target) return forking ? t('mountForkAndMount') : t('termMount')
    const w = mountLabel(target, forking, hostName)
    return t(w.key, w.values)
  }
  const openAttach = () => {
    void api.call<StorageView>('GET', '/api/storage', undefined, { share: true }).then(setAttaching, () => setAttaching(null))
  }
  const loaded = !!fleet && !!summary
  // why Mount waits: nothing read yet, no target, or the target does not run yet
  const waiting = !loaded ? { why: 'loading', words: t('sbListLoading') }
    : !target ? { why: blocker.key, words: blockerWords }
      : chosen.kind === 'ready' ? null
        : chosen.kind === 'gone' ? { why: 'gone', words: t('mountSandboxGone', { name: target }) }
          : chosen.kind === 'broken' ? { why: 'broken', words: t('mountSandboxBroken', { name: target }) }
            : { why: 'wait', words: t('mountWaitSandbox', { name: target }) }
  // the form mounts in the running target; until then it stands on the chosen machine (its projects, its Recent chips)
  const formMachine = pickedRow?.m.name ?? onMachine ?? null
  const standIn = useMemo<SandboxInfo>(() => ({ id: '', name: target, state: 'missing', image: null, machine: formMachine, workspaces: [] }), [target, formMachine])
  const info = chosen.kind === 'ready' ? chosen.info : standIn
  // under the chosen Sandbox when it broke or is gone: why, and pick another
  const problem = chosen.kind === 'gone' || chosen.kind === 'broken'
    ? <p className={css.boxProblem} role="alert" data-mount-wait-failed={target}>{chosen.why ? `${chosen.why} ${t('mountSandboxPickAnother')}` : t('mountSandboxPickAnother')}</p>
    : null

  const list = (
    <section className={css.where} data-mount-for={project ?? onMachine ?? ''} aria-labelledby="lfs-mount-where">
      <h3 id="lfs-mount-where" className={css.whereTitle}>{t('mountWhere')}</h3>
      {nowhere ? (
        <p className={css.whereNotice} data-mount-nowhere={store}>
          <span>{t('mountNowhereLine', { store })}</span>
          {storageT ? <>{' · '}<button type="button" className={css.whereLink} onClick={openAttach} data-mount-attach-any>{t('mountAttachAny')}</button></> : null}
        </p>
      ) : null}
      {!loaded ? <p className={css.whereHint}>{t('sbListLoading')}</p> : (
        <div className={css.whereList} role="radiogroup" aria-labelledby="lfs-mount-where">
          {rows.filter((r) => more || !fold.folded.includes(r)).map(({ m, fit }) => {
            const host = m.name === hostMachine
            return (
              <MachineRow key={m.name} m={m} fit={fit} view={fleet!} store={store} project={fixed} host={host} hostMachine={hostMachine} hostName={hostName}
                selected={host && picked === m.name && where === HOST_TARGET} onChoose={() => choose(m.name, HOST_TARGET)}>
                {fit.usable ? (
                  <Targets machine={m} host={host} hostName={hostName} boxes={boxesOn(m.name)} where={picked === m.name ? target : ''}
                    problem={picked === m.name ? problem : null} onWhere={(w) => choose(m.name, w)} onNew={() => setMaking(m.name)} />
                ) : null}
              </MachineRow>
            )
          })}
          {!more && fold.folded.length ? (
            <button type="button" className={css.moreRow} onClick={() => setMore(true)} data-mount-more={fold.folded.length}>
              {t('mountShowMore', { count: String(fold.folded.length) })}
            </button>
          ) : null}
        </div>
      )}
      {summary?.error != null && <Refusal error={summary.error} labels={refusal} compact />}
    </section>
  )
  const makingRow = making ? rows.find((r) => r.m.name === making) ?? null : null
  const title = project ? t('mountTitle', { project: project.slice(project.indexOf('/') + 1) }) : t('sbWorkspaceMount')

  return (
    <Modal open onClose={onClose} title={title} headless className={clsx(tones.lfTone, dcss.frame, css.mountDialog)}>
      <div className={dcss.head}>
        <h2 className={dcss.title}>{title}{store ? <span className={css.titleStore}>{store}</span> : null}</h2>
        <button type="button" className={dcss.close} aria-label={t('close')} title={t('close')} onClick={onClose}>
          <IconCloseOutlineRegular size={14} />
        </button>
      </div>
      {/* the project alone mounts anywhere; else the form follows the chosen machine (its projects) */}
      <NewWorkspace key={project ? 'project' : formMachine ?? ''} info={info} taken={info.workspaces.map((w) => w.name ?? '').filter(Boolean)} project={project} branch={branch}
        hideTitle branchName={branchName} session={session} onCancel={onClose} where={list} waiting={waiting}
        submitWords={submitWords} onMounted={(ws) => { rememberSandbox(scope, target); onMounted(ws) }} />
      {makingRow && (
        <NewSandboxDialog machine={makingRow.m} prefer={makingRow.m.name} within={[makingRow.m.name]} taken={(fleet?.sandboxes ?? []).map((b) => b.name)}
          onCreated={created(makingRow.m.name)} onClose={() => setMaking(null)} />
      )}
      {attaching && storageT && (
        <Contained>
          <AttachPicker api={api} t={storageT} view={attaching} store={store} onClose={() => setAttaching(null)} done={() => reload()} />
        </Contained>
      )}
    </Modal>
  )
}

/**
 * The chosen target, read until it runs (a Sandbox just made starts in the
 * background): ready, still starting, broken, or gone. Each answer carries the
 * name it was read for, so a change of target never shows the last one's.
 */
function useTarget(name: string, state: string | undefined, hostMachine: string | null, failure: ReturnType<typeof failedCreate>): TargetState {
  const { readSandbox, tw } = useMachinesContext()
  const [tick, setTick] = useState(0)
  // a failed read keeps the last answer for that name (only its latest NotFound says it is gone)
  const last = useRef<{ name: string, info: SandboxInfo } | null>(null)
  const read = useQuery(() => readSandbox(name).then(
    (info) => { last.current = { name, info }; return { name, info: info as SandboxInfo | null, error: null as unknown } },
    (error: unknown) => ({ name, info: last.current?.name === name ? last.current.info : null, error })), [readSandbox, name], { enabled: !!name, refresh: [state, tick] })
  const answer = read.data?.name === name ? read.data : null
  const notFound = (answer?.error as { code?: string } | null)?.code === 'NotFound'
  // host mode before its first mount: LayerFS makes the host environment on that mount, so nothing lists it yet
  const info = useMemo(() => answer?.info ?? (name === HOST_TARGET && notFound ? hostEnvironment(hostMachine) : null), [answer, name, notFound, hostMachine])
  const ready = info?.state === 'ready'
  useEffect(() => {
    if (!name || ready) return
    const timer = setInterval(() => { if (document.visibilityState === 'visible') setTick((n) => n + 1) }, WAIT_MS)
    return () => clearInterval(timer)
  }, [name, ready])
  if (!name) return { kind: 'none', info: null }
  // the Sandbox broke, or is gone (its create was cut off, or it was removed): say so, never wait for ever
  const gone = !failure && name !== HOST_TARGET && notFound
  if (gone) return { kind: 'gone', info, why: null }
  if (failure || (info && (info.state === 'broken' || info.state === 'missing'))) {
    const said = failure ? failureWords(failure.error, failure.input.machine) : null
    const why = failure ? (said ? tw(said) : failure.error?.message ?? null) : info?.message ?? info?.reason ?? null
    return { kind: 'broken', info, why }
  }
  return info && ready ? { kind: 'ready', info } : { kind: 'wait', info }
}

/**
 * One machine's header row: its glyph (in its platform's colours), name, state
 * dot, one short tag saying why it can or cannot take the project, and the one
 * action that fixes it. The host machine's row, when usable, is itself the
 * choice (host mode). Under a usable machine, its Sandboxes (`children`).
 */
export function MachineRow({ m, fit, view, store, project, host, hostMachine, hostName, selected, onChoose, children }: {
  m: MachineInfo, fit: MachineFit, view: AvailableView, store: string, project: ProjectSummary | null, host: boolean, hostMachine: string | null, hostName: string, selected: boolean
  onChoose: () => void, children: ReactNode
}): ReactNode {
  const { t, tw, kind, stateWord, api } = useMachinesContext()
  const job = useMachineJobOf(api, m.name)
  const { run, pending: localPending, error } = useMachineRun()
  const attach = useAttach(store, m, run)
  const pending = localPending ?? (job && !job.ended ? job.kind : null)
  const look = machineState(m, view.live[m.name])
  const stateLabel = pending === 'start' || (fit.kind === 'busy' && look.op?.name.endsWith('start')) ? t('starting') : stateWord(look)
  const block = blockedOf(m, view)
  const tag = fitTag(fit, { t, project, hostMachine, hostName, why: fit.kind === 'blocked' && block ? stepReasons(block, tw) : downReason(m, view.live[m.name]) ?? stateWord(look) })
  const tone = FIT_TONE[fit.kind]
  const name = host ? hostName : m.name
  const what = host ? t('mountHostMode') : m.platform ? kind(m.platform) : t('platformUnknown')
  const pick = host && fit.usable
  const body = (
    <>
      {pick ? <span className={css.radio} aria-hidden="true" /> : null}
      <span className={css.machineGlyph} aria-hidden="true"><MachineGlyph platform={m.platform} os={glyphOs(m, view)} size={16} /></span>
      <span className={css.machineName} title={what}>{name}</span>
      {host ? <span className={css.machineQuiet}>{t('mountHostMode')}</span> : null}
      <span className={css.dot} data-tone={machineTone(m, fit)} data-live={fit.kind === 'busy' || pending === 'start' || undefined} title={stateLabel} aria-hidden="true" />
      {tag ? <span className={clsx(css.tag, tone === 'accent' && css.tagAccent)} data-tone={tone === 'accent' ? undefined : tone} data-mount-fit={fit.kind} title={tag}>{tag}</span> : null}
      {/* not attached and stopped: its Attach starts it first */}
      {fit.kind === 'attach' && m.state === 'stopped' && pending !== 'start' ? <span className={css.machineQuiet}>{t('mountTagStopped')}</span> : null}
    </>
  )
  const label = `${name}: ${stateLabel}${tag ? `, ${tag}` : ''}`
  return (
    <div className={css.machine} data-mount-machine={m.name} data-fit={fit.kind} data-selected={selected || undefined}>
      {pick ? (
        <button type="button" role="radio" aria-checked={selected} aria-label={label} className={clsx(css.machineHead, css.machinePick)} onClick={onChoose} data-mount-choose={m.name}>{body}</button>
      ) : (
        <div className={css.machineHead} role="group" aria-label={label}>
          {body}
          <span className={css.machineAction}>
            {/* stays through its own start (the row reads as starting meanwhile) */}
            {fit.action === 'attach' || attach.busy ? (
              <Button type="button" variant="outline" size="sm" className={css.press} disabled={!!attach.busy} aria-busy={!!attach.busy || undefined} onClick={attach.run} data-mount-attach={m.name}
                aria-label={t('mountAttachFor', { machine: m.name, store })}>
                {attach.busy === 'start' ? t('starting') : attach.busy ? t('mountAttaching') : t('mountAttach')}
              </Button>
            ) : null}
            {fit.action === 'start' || fit.kind === 'broken' ? (
              <PowerButton m={m} pending={pending} run={run} size="sm" quiet engine={fit.kind === 'blocked'} startLabel={fit.kind === 'blocked' ? undefined : t('mountStart')} />
            ) : null}
          </span>
        </div>
      )}
      {error != null ? <p className={css.machineError} role="alert">{(error as { message?: string })?.message ?? String(error)}</p> : null}
      {fit.action === 'attach' && attach.failed ? <AttachFailed machine={m.name} failed={attach.failed} /> : null}
      {children}
    </div>
  )
}

/** Why a machine can or cannot take the project, as a short tag (none for a machine page's row that runs). */
function fitTag(fit: MachineFit, { t, project, hostMachine, hostName, why }: {
  t: ReturnType<typeof useMachinesContext>['t'], project: ProjectSummary | null, hostMachine: string | null, hostName: string, why: string | null
}): string | null {
  switch (fit.kind) {
    case 'ready': return !project ? null : project.kind === 'postgresql' ? t('mountTagAttached') : t('mountTagHolds')
    case 'busy': return t('mountTagStarting')
    case 'stopped': return t('mountTagStopped')
    case 'attach': return t('mountTagNotAttached')
    case 'elsewhere': return t('mountTagElsewhere', { machine: fit.storeMachine && fit.storeMachine === hostMachine ? hostName : fit.storeMachine ?? '' })
    case 'unsupported': return t(project?.kind === 'postgresql' ? 'mountTagNoPg' : 'mountTagNoSqlite')
    case 'blocked':
    case 'broken': return why
  }
}

/**
 * Attach on a machine's row (a PostgreSQL Store not attached to it): Store ›
 * Machines' attach (pg-attach.ts: its reach test, then the attach). A stopped
 * machine is started first, with the machine card's own start call (`run`,
 * useMachineRun: a refusal shows under the row); the button names the step.
 * Once attached the machines view is read again and the row takes the project.
 */
function useAttach(store: string, m: MachineInfo, run: Run): { busy: 'start' | 'attach' | null, failed: PgReachTest | null, run: () => void } {
  const { api, reload } = useMachinesContext()
  const [busy, setBusy] = useState<'start' | 'attach' | null>(null)
  const [failed, setFailed] = useState<PgReachTest | null>(null)
  const go = async () => {
    setFailed(null)
    if (m.state === 'stopped') {
      setBusy('start')
      // the press names the machine: its aria-label is "Attach <machine> to <store>"
      if (!await run('start', { kind: 'start', name: m.name, platform: m.platform })) { setBusy(null); return }
    }
    setBusy('attach')
    try {
      const r = await attachOne(api, store, m.name)
      setFailed(r)
      if (!r) reload()
    } catch (e) { setFailed(refusedReach(e)) } finally { setBusy(null) }
  }
  return { busy, failed, run: () => { void go() } }
}

/** A failed reach under its row, as the attach picker shows it: the step it stopped at (which opens the steps), LayerFS's words as the title. */
function AttachFailed({ machine, failed }: { machine: string, failed: PgReachTest }): ReactNode {
  const { storageT } = useMachinesContext()
  const [open, setOpen] = useState(false)
  const step = failed.error ? attachFailure(failed.error).step : null
  return (
    <div className={css.attachFailed} data-mount-attach-failed={machine} role="alert">
      {storageT ? <ReachResult result={failed} busy={false} t={storageT} open={open} onToggle={() => setOpen((o) => !o)} />
        : <span title={failed.error?.message}>{failed.error?.message}</span>}
      {storageT && step && open ? <StepTrail step={step} message={failed.error?.message ?? ''} t={storageT} /> : null}
    </div>
  )
}

/**
 * A usable machine's Sandboxes as radio rows (its state word only when it
 * does not run), a Sandbox just made until the machines view lists it, and
 * "+ New Sandbox on <machine>" (fixed to it; never on the host machine, whose
 * header is host mode).
 */
function Targets({ machine, host, hostName, boxes, where, problem, onWhere, onNew }: {
  machine: MachineInfo, host: boolean, hostName: string, boxes: MachineSandbox[], where: string, problem: ReactNode, onWhere: (target: string) => void, onNew: () => void
}): ReactNode {
  const { t, stateWord } = useMachinesContext()
  if (host && !boxes.length) return null
  const fresh = where && where !== HOST_TARGET && !boxes.some((b) => b.name === where)
  return (
    <div className={css.boxes} role="radiogroup" aria-label={t('mountSandboxOn', { machine: host ? hostName : machine.name })}>
      {boxes.map((b) => {
        const tone = boxTone(b)
        return (
          <div key={b.name} className={css.boxWrap}>
            <button type="button" role="radio" aria-checked={where === b.name} className={css.box} data-mount-sandbox={b.name} onClick={() => onWhere(b.name)}>
              <span className={css.radio} aria-hidden="true" />
              <span className={css.boxName}>{b.name}</span>
              {tone === 'success' ? null : <span className={css.boxState} data-tone={tone}>{stateWord(thingLook('sandbox', b))}</span>}
              <span className={css.dot} data-tone={tone} aria-hidden="true" />
            </button>
            {where === b.name ? problem : null}
          </div>
        )
      })}
      {fresh ? (
        <div className={css.boxWrap}>
          <button type="button" role="radio" aria-checked className={css.box} data-mount-sandbox={where} data-mount-sandbox-new>
            <span className={css.radio} aria-hidden="true" />
            <span className={css.boxName}>{where}</span>
            <span className={css.boxState} data-tone="warning">{t('mountStarting')}</span>
            <span className={css.dot} data-tone="warning" aria-hidden="true" />
          </button>
          {problem}
        </div>
      ) : null}
      {host ? null : (
        <button type="button" className={css.newLink} data-mount-new-sandbox={machine.name} onClick={onNew}>
          <IconPlusOutlineRegular size={12} aria-hidden="true" />{t('mountNewSandboxOn', { machine: machine.name })}
        </button>
      )}
    </div>
  )
}

/** The host environment as `sandbox get host` answers once made: ready, on the host machine, no Workspaces yet. */
const hostEnvironment = (machine: string | null): SandboxInfo => ({ id: HOST_TARGET, name: HOST_TARGET, state: 'ready', image: null, machine, workspaces: [] })
