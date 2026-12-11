/**
 * Mount a Workspace (a project's or a conversation's Workspaces tab, a
 * machine's Workspaces tab, a Sandbox's own ⋯ › Mount a Workspace), machine
 * first: "Where it runs" lists the machines as rows, each with its mark,
 * name, state and why it can or cannot take the project (mount-form.ts
 * machineFit). Under the chosen usable machine sit its Sandboxes as tiles and
 * New Sandbox (fixed to that machine); the host machine's row is This Mac,
 * host mode, with no Sandbox to choose. A machine that cannot take the
 * project still shows, in its colours, with the one action that fixes it:
 * Start (the machine card's own power button), Attach (Store › Machines'
 * attach, pg-attach.ts, its failed reach inline), or a line saying why
 * (a SQLite Store on another machine, a broken machine). A PostgreSQL Store
 * attached to no machine says so and offers Attach a machine (the Store's
 * attach picker). Once the chosen target runs, the Sandbox page's Mount form
 * (NewWorkspace) follows, its button naming the target.
 *
 * The usable machines come first; the target chosen last for the project is
 * chosen again while its machine is usable, else the one usable machine (and
 * host mode on it). A machine page's dialog shows that machine's row alone.
 * Never a session's own Sandbox (it closes with its conversation).
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Button, IconPlusOutlineRegular, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import clsx from 'clsx'
import { LayerfsGlyph } from '../overview/glyph.tsx'
import { AttachPicker, ReachResult, StepTrail } from '../storage/PgDialogs.tsx'
import { attachOne, refusedReach } from '../storage/pg-attach.ts'
import { attachFailure } from '../storage/store-rows.ts'
import type { PgReachTest, StorageView } from '../storage/types.ts'
import { Callout, Contained, Loading, MenuSelect, Refusal, StateChip, type Tone } from '../ui/index.tsx'
import { blockedOf, glyphOs } from './Board.tsx'
import { HostGlyph, MachineGlyph, SandboxGlyph } from './icons.tsx'
import { useMachinesContext } from './context.tsx'
import type { NewSandbox } from './controller.ts'
import { downReason, machineState, thingLook, type AvailableView, type MachineInfo, type MachineSandbox, type ProjectSummary, type SandboxInfo } from './model.ts'
import { HOST_TARGET, attachedNowhere, failedCreate, firstPick, machineFit, machineRows, mountBlocker, mountLabel, mountTargets, type MachineFit } from './mount-form.ts'
import { engineStart, hostNameKey, osOfView, stepReasons } from './needs.ts'
import { failureWords } from './images.ts'
import { PowerButton, useMachineRun } from './parts.tsx'
import { NewSandboxDialog, useSandboxRead } from './Sandboxes.tsx'
import { NewWorkspace } from './SandboxTerminals.tsx'
import { MachineEmpty } from './states.tsx'
import css from './terminal.module.css'
import mcss from './machines.module.css'

const NEW = '\u0000new'
/** Up to this many Sandboxes show as tiles under their machine; more fold into a menu. */
const TILES_MAX = 6
/** How often a Sandbox still being made is read again. */
const WAIT_MS = 2000

const LAST_KEY = 'dsh-layerfs:mount-for:'
function lastSandbox(scope: string): string | null {
  try { return localStorage.getItem(LAST_KEY + scope) } catch { return null }
}
function rememberSandbox(scope: string, name: string): void {
  try { localStorage.setItem(LAST_KEY + scope, name) } catch { /* not kept */ }
}

/** A machine's state as a tone (the plugin's tones): running green, stopped or starting a warning, broken red. */
function machineTone(m: MachineInfo, fit: MachineFit): Tone {
  if (fit.kind === 'busy') return 'warning'
  if (m.state === 'ready') return 'success'
  if (m.state === 'stopped') return 'warning'
  if (m.state === 'broken') return 'danger'
  return 'neutral'
}

/** Why a machine can or cannot take the project, as a chip's tone (accent: an action fixes it). */
const FIT_TONE: Record<MachineFit['kind'], Tone | 'accent'> = {
  ready: 'success', busy: 'warning', stopped: 'warning', attach: 'accent', elsewhere: 'info', unsupported: 'warning', blocked: 'warning', broken: 'danger',
}

/** A Sandbox state's dot tone on its tile. */
const tileTone = (b: MachineSandbox): 'ok' | 'bad' | 'wait' => {
  const tone = thingLook('sandbox', b).tone
  return tone === 'success' ? 'ok' : tone === 'danger' ? 'bad' : 'wait'
}

export function MountForProjectDialog({ project, machine: onMachine, sandbox: initialSandbox, branch, onClose, onMounted, branchName }: {
  /** `<store>/<project>`: the project mounted (fixed). Absent: any project the chosen Sandbox's machine can mount. */
  project?: string | undefined
  /** Only this machine (a machine's Workspaces tab). */
  machine?: string | undefined
  /** The Sandbox chosen at first (a Sandbox's own Mount a Workspace). */
  sandbox?: string | undefined
  /** The Branch the new Workspace forks from (the conversation's). */
  branch?: string | undefined
  onClose: () => void
  /** The new Workspace's handle, `<sandbox>:<name>`. */
  onMounted: (ws: string) => void
  /** A session Branch (`dsh.<hex>`) by its chat's title, in the Branch picker. */
  branchName?: ((branch: string) => string | undefined) | undefined
}): ReactNode {
  const { t, projects: readProjects, activate, useMachines, useCreations, useStartups, refusal, api, reload, storageT } = useMachinesContext()
  // the machines view is read while the dialog is open (the machine rows, their Sandboxes, New Sandbox's machines)
  useEffect(() => activate(), [activate])
  const fleet = useMachines((s) => (s.data?.available ? s.data : null))
  const startups = useStartups((all) => all)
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
      const starting = startups[m.name]?.status === 'running'
      return { m, fit: machineFit(m, fixed, pg, { block: block ? (engineStart(m, block, osOfView(fleet)) ? 'engine' : true) : false, starting }) }
    }))
  }, [fleet, onMachine, fixed, pg, startups])
  const fits = useMemo(() => rows.map((r) => r.fit), [rows])
  // the Sandboxes a Workspace can go in (never a session's own nor an earlier build's); host mode is the host machine's own target
  const targets = useMemo(() => mountTargets(fleet?.sandboxes ?? [], null), [fleet])
  const boxesOn = (machine: string) => targets.filter((b) => b.machine === machine && b.name !== HOST_TARGET)

  const scope = project ?? `machine:${onMachine ?? ''}`
  const [picked, setPicked] = useState<string | null>(null)
  const [where, setWhere] = useState(initialSandbox ?? '')
  const [touched, setTouched] = useState(!!initialSandbox)
  const [making, setMaking] = useState(false)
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

  const choose = (machine: string) => {
    setTouched(true)
    if (machine === picked) return
    setPicked(machine)
    setWhere(machine === hostMachine && !boxesOn(machine).length ? HOST_TARGET : '')
  }
  const pickedRow = rows.find((r) => r.m.name === picked && r.fit.usable) ?? null
  // the chosen target lives on the chosen usable machine (a Start or a stop may take it away)
  const target = pickedRow && where ? where : ''
  const created = (input: NewSandbox) => { setTouched(true); setWhere(input.name); setMaking(false) }
  // a Sandbox made here whose create failed: why, not "is gone"
  const creations = useCreations((all) => all)
  const failure = target && target !== HOST_TARGET && !targets.some((b) => b.name === target) ? failedCreate(creations, target) : null
  const nowhere = attachedNowhere(fixed, pg) && !onMachine
  const blocker = mountBlocker(fits, pickedRow?.m.name ?? null, pickedRow ? boxesOn(pickedRow.m.name).length : 0)
  const blockerWords = blocker.key === 'mountWhyNone' ? t('mountWhyNone', { project: project ?? '' }) : t(blocker.key, blocker.values)
  const submitWords = (forking: boolean) => { const w = mountLabel(target, forking, hostName); return t(w.key, w.values) }
  const openAttach = () => {
    void api.call<StorageView>('GET', '/api/storage', undefined, { share: true }).then(setAttaching, () => setAttaching(null))
  }

  return (
    <Modal open onClose={onClose} title={t('sbWorkspaceMount')} closeLabel={t('close')} className={clsx(mcss.dialog, css.mountDialog)} contentClassName={mcss.dialogContent}>
      {project ? (
        <div className={css.mountHead}>
          <span className={css.mountGlyph}><LayerfsGlyph size={18} /></span>
          <span className={css.mountProject}>{project.slice(project.indexOf('/') + 1)}<span className={css.mountStore}>{store}</span></span>
        </div>
      ) : null}
      <section className={css.mountSection} data-mount-for={project ?? onMachine ?? ''} aria-labelledby="lfs-mount-where">
        <h3 id="lfs-mount-where" className={css.mountSectionTitle}>{t('mountWhere')}</h3>
        {nowhere ? (
          <div data-mount-nowhere={store}>
            <Callout tone="info" className={css.mountNowhere} title={t('mountNowhereTitle', { store })}
              actions={storageT ? <Button type="button" variant="primary" size="sm" className={css.press} onClick={openAttach} data-mount-attach-any>{t('mountAttachAny')}</Button> : undefined}>
              <p className={css.mountHint}>{t('mountNowhereBody')}</p>
            </Callout>
          </div>
        ) : null}
        {!fleet || !summary ? <p className={css.mountHint}>{t('sbListLoading')}</p> : (
          <div className={css.machineRows} role="radiogroup" aria-labelledby="lfs-mount-where">
            {rows.map(({ m, fit }) => (
              <MachineRow key={m.name} m={m} fit={fit} view={fleet} store={store} project={fixed} host={m.name === hostMachine} hostMachine={hostMachine} hostName={hostName} selected={m.name === picked && fit.usable}
                onChoose={() => choose(m.name)}>
                {m.name === picked && fit.usable ? (
                  <Targets machine={m} host={m.name === hostMachine} hostName={hostName} boxes={boxesOn(m.name)} where={target} onWhere={(w) => { setTouched(true); setWhere(w) }}
                    onNew={() => setMaking(true)} />
                ) : null}
              </MachineRow>
            ))}
          </div>
        )}
        {summary?.error != null && <Refusal error={summary.error} labels={refusal} compact />}
      </section>
      {target ? (
        <Chosen key={target} name={target} hostMachine={hostMachine} state={targets.find((b) => b.name === target)?.state} failure={failure} project={project} branch={branch} onClose={onClose} branchName={branchName}
          submitWords={submitWords} onMounted={(ws) => { rememberSandbox(scope, target); onMounted(ws) }} />
      ) : (
        <div className={clsx(css.formActions, css.stickyActions)}>
          {fleet && summary ? <span className={clsx(css.footReason, css.mountWhy)} data-mount-why={blocker.key}>{blockerWords}</span> : null}
          <Button type="button" variant="outline" size="sm" className={css.press} onClick={onClose}>{t('cancel')}</Button>
          <Button type="button" variant="primary" size="sm" disabled title={blockerWords} data-mount-submit>{t('termMount')}</Button>
        </div>
      )}
      {making && pickedRow && (
        <NewSandboxDialog machine={pickedRow.m} prefer={pickedRow.m.name} within={[pickedRow.m.name]} taken={(fleet?.sandboxes ?? []).map((b) => b.name)}
          onCreated={created} onClose={() => setMaking(false)} />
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
 * One machine's row: its mark (in its platform's colours), name and kind, its
 * state, why it can or cannot take the project, and the one action that fixes
 * it. A usable row is a choice; under the chosen one, its targets (`children`).
 */
export function MachineRow({ m, fit, view, store, project, host, hostMachine, hostName, selected, onChoose, children }: {
  m: MachineInfo, fit: MachineFit, view: AvailableView, store: string, project: ProjectSummary | null, host: boolean, hostMachine: string | null, hostName: string, selected: boolean
  onChoose: () => void, children: ReactNode
}): ReactNode {
  const { t, tw, kind, stateWord, useStartups } = useMachinesContext()
  const startup = useStartups((all) => all[m.name])
  const { run, pending: localPending, error } = useMachineRun()
  const attach = useAttach(store, m.name)
  const pending = localPending ?? (startup?.status === 'running' ? startup.kind : null)
  const look = machineState(m, view.live[m.name])
  const stateLabel = pending === 'start' || (fit.kind === 'busy' && look.op?.name.endsWith('start')) ? t('starting') : stateWord(look)
  const block = blockedOf(m, view)
  const reason = fitWords(fit, { t, store, project, hostMachine, hostName, why: fit.kind === 'blocked' && block ? stepReasons(block, tw) : downReason(m, view.live[m.name]) ?? stateWord(look) })
  const tone = FIT_TONE[fit.kind]
  const name = host ? hostName : m.name
  const sub = host ? t('mountHostSub', { machine: m.name }) : m.platform ? kind(m.platform) : t('platformUnknown')
  const body = (
    <>
      <span className={css.machineMark} aria-hidden="true"><MachineGlyph platform={m.platform} os={glyphOs(m, view)} size={18} /></span>
      <span className={css.machineText}>
        <span className={css.machineLine}>
          <span className={css.machineName}>{name}</span>
          <StateChip tone={machineTone(m, fit)} dot live={fit.kind === 'busy' || pending === 'start'} label={stateLabel} className={css.machineState} />
        </span>
        <span className={css.machineSub}>
          <span className={css.machineKind}>{sub}</span>
          {reason ? <span className={clsx(css.fitChip, tone === 'accent' && css.fitAccent)} data-tone={tone === 'accent' ? undefined : tone} data-mount-fit={fit.kind} title={reason}>{reason}</span> : null}
        </span>
      </span>
    </>
  )
  return (
    <div className={css.machineRow} data-mount-machine={m.name} data-fit={fit.kind} data-selected={selected || undefined}>
      {fit.usable ? (
        <button type="button" role="radio" aria-checked={selected} className={css.machineMain} onClick={onChoose} data-mount-choose={m.name}>{body}</button>
      ) : (
        <div className={css.machineMain} role="group" aria-label={`${name}: ${reason ?? stateLabel}`}>
          {body}
          <span className={css.machineAction}>
            {fit.action === 'attach' ? (
              <Button type="button" variant="outline" size="sm" className={css.press} disabled={attach.busy} aria-busy={attach.busy || undefined} onClick={attach.run} data-mount-attach={m.name}
                aria-label={t('mountAttachFor', { machine: m.name, store })}>
                {attach.busy ? t('mountAttaching') : t('mountAttach')}
              </Button>
            ) : null}
            {fit.action === 'start' || fit.kind === 'broken' ? (
              <PowerButton m={m} pending={pending} run={run} size="sm" engine={fit.kind === 'blocked'} startLabel={fit.kind === 'blocked' ? undefined : t('mountStart')} />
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

/** Why a machine can or cannot take the project, in words (none for a machine page's row that runs). */
function fitWords(fit: MachineFit, { t, store, project, hostMachine, hostName, why }: {
  t: ReturnType<typeof useMachinesContext>['t'], store: string, project: ProjectSummary | null, hostMachine: string | null, hostName: string, why: string | null
}): string | null {
  switch (fit.kind) {
    case 'ready': return !project ? null : project.kind === 'postgresql' ? t('mountFitAttached', { store }) : t('mountFitStoreHere', { store })
    case 'busy': return t('mountFitWait')
    case 'stopped': return t('mountFitStopped')
    case 'attach': return t('mountFitNotAttached', { store })
    case 'elsewhere': return t('mountFitElsewhere', { machine: fit.storeMachine && fit.storeMachine === hostMachine ? hostName : fit.storeMachine ?? '' })
    case 'unsupported': return t(project?.kind === 'postgresql' ? 'mountFitNoPg' : 'mountFitNoSqlite')
    case 'blocked':
    case 'broken': return why
  }
}

/**
 * Attach on a machine's row (a PostgreSQL Store not attached to it): Store ›
 * Machines' attach (pg-attach.ts: its reach test, then the attach). Once
 * attached the machines view is read again and the row takes the project.
 */
function useAttach(store: string, machine: string): { busy: boolean, failed: PgReachTest | null, run: () => void } {
  const { api, reload } = useMachinesContext()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<PgReachTest | null>(null)
  const run = () => {
    setBusy(true); setFailed(null)
    attachOne(api, store, machine).then((r) => { setFailed(r); if (!r) reload() }, (e) => setFailed(refusedReach(e))).finally(() => setBusy(false))
  }
  return { busy, failed, run }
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
 * The chosen machine's targets: its Sandboxes as tiles and New Sandbox (fixed
 * to it); the host machine's host mode (This Mac), with its own Sandboxes, if
 * any, beside it.
 */
function Targets({ machine, host, hostName, boxes, where, onWhere, onNew }: {
  machine: MachineInfo, host: boolean, hostName: string, boxes: MachineSandbox[], where: string, onWhere: (target: string) => void, onNew: () => void
}): ReactNode {
  const { t, stateWord } = useMachinesContext()
  // host mode with no Sandbox of the host machine's own: the row is the target
  if (host && !boxes.length) return null
  const fresh = where && where !== HOST_TARGET && !boxes.some((b) => b.name === where)
  if (boxes.length > TILES_MAX) {
    const options = [
      ...(host ? [{ value: HOST_TARGET, label: t('mountHostMode') }] : []),
      ...(fresh ? [{ value: where, label: where }] : []),
      ...boxes.map((b) => ({ value: b.name, label: b.name })),
      ...(host ? [] : [{ value: NEW, label: t('mountNewSandboxOption') }]),
    ]
    return (
      <div className={css.machineTargets}>
        <MenuSelect value={where} options={options} label={t('mountSandbox')} placeholder={t('mountWherePick')}
          onChange={(v) => { if (v === NEW) onNew(); else onWhere(v) }} />
      </div>
    )
  }
  return (
    <div className={clsx(css.tiles, css.machineTargets)} role="radiogroup" aria-label={t('mountSandboxOn', { machine: host ? hostName : machine.name })}>
      {host ? (
        <button type="button" role="radio" aria-checked={where === HOST_TARGET} className={css.tile} data-mount-tile={HOST_TARGET} onClick={() => onWhere(HOST_TARGET)}>
          <span className={css.tileGlyph}><HostGlyph size={14} /></span>
          <span className={css.tileText}>
            <span className={css.tileName}>{t('mountHostMode')}</span>
            <span className={css.tileState}><span className={css.tileDot} data-tone="ok" aria-hidden="true" />{hostName}</span>
          </span>
        </button>
      ) : null}
      {boxes.map((b) => (
        <button key={b.name} type="button" role="radio" aria-checked={where === b.name} className={css.tile} data-mount-tile={b.name} onClick={() => onWhere(b.name)}>
          <span className={css.tileGlyph}><SandboxGlyph size={14} /></span>
          <span className={css.tileText}>
            <span className={css.tileName}>{b.name}</span>
            <span className={css.tileState}><span className={css.tileDot} data-tone={tileTone(b)} aria-hidden="true" />{stateWord(thingLook('sandbox', b))}</span>
          </span>
        </button>
      ))}
      {/* a Sandbox just made shows here until the machines view lists it */}
      {fresh ? (
        <button type="button" role="radio" aria-checked className={css.tile} data-mount-tile={where} data-mount-tile-new>
          <span className={css.tileGlyph}><IconPlusOutlineRegular size={14} /></span>
          <span className={css.tileText}>
            <span className={css.tileName}>{where}</span>
            <span className={css.tileState}><span className={css.tileDot} data-tone="wait" aria-hidden="true" />{t('mountStarting')}</span>
          </span>
        </button>
      ) : null}
      {host ? null : (
        <button type="button" className={clsx(css.tile, css.tileNew)} data-mount-new-sandbox={machine.name} onClick={onNew}>
          <span className={css.tileGlyph}><IconPlusOutlineRegular size={14} /></span>
          <span className={css.tileName}>{t('mountNewSandboxOption')}</span>
        </button>
      )}
    </div>
  )
}

/** The chosen target: the Mount form once it runs, else a wait (a Sandbox just made starts in the background). */
function Chosen({ name, hostMachine, state, failure, project, branch, onClose, onMounted, branchName, submitWords }: {
  name: string
  hostMachine: string | null
  state: string | undefined
  /** Its create failed (made from here): why, in place of "is gone". */
  failure: ReturnType<typeof failedCreate>
  project: string | undefined
  branch: string | undefined
  onClose: () => void
  onMounted: (ws: string) => void
  branchName?: ((branch: string) => string | undefined) | undefined
  submitWords: (forking: boolean) => string
}): ReactNode {
  const { t, tw } = useMachinesContext()
  const [tick, setTick] = useState(0)
  const read = useSandboxRead(name, state, null, tick)
  const notFound = (read.error as { code?: string } | null)?.code === 'NotFound'
  // host mode before its first mount: LayerFS makes the host environment on that mount, so nothing lists it yet
  const info = read.data ?? (name === HOST_TARGET && notFound ? hostEnvironment(hostMachine) : null)
  const ready = info?.state === 'ready'
  useEffect(() => {
    if (ready) return
    const timer = setInterval(() => { if (document.visibilityState === 'visible') setTick((n) => n + 1) }, WAIT_MS)
    return () => clearInterval(timer)
  }, [ready])
  // the Sandbox broke, or is gone (its create was cut off, or it was removed): say so, never wait for ever
  // the latest read's NotFound: a failed read keeps the last answer (use-query), so `info` may still hold
  // the Sandbox as it was while it was being made (verification pass 2026-12-11)
  const gone = !failure && name !== HOST_TARGET && notFound
  const broken = !!failure || (!gone && !!info && (info.state === 'broken' || info.state === 'missing'))
  if (gone || broken) {
    const said = failure ? failureWords(failure.error, failure.input.machine) : null
    const why = failure ? (said ? tw(said) : failure.error?.message ?? null) : gone ? null : info?.message ?? info?.reason ?? null
    return (
      <>
        <section className={css.mountSection} data-mount-wait-failed={name}>
          <MachineEmpty compact role="alert" title={gone ? t('mountSandboxGone', { name }) : t('mountSandboxBroken', { name })}
            body={why ? `${why} ${t('mountSandboxPickAnother')}` : t('mountSandboxPickAnother')} />
        </section>
        <div className={clsx(css.formActions, css.stickyActions)}>
          <Button type="button" variant="outline" size="sm" className={css.press} onClick={onClose}>{t('cancel')}</Button>
        </div>
      </>
    )
  }
  if (!info || !ready) {
    return (
      <>
        <section className={css.mountSection}><Loading label={t('mountWaitSandbox', { name })} /></section>
        <div className={clsx(css.formActions, css.stickyActions)}>
          <Button type="button" variant="outline" size="sm" className={css.press} onClick={onClose}>{t('cancel')}</Button>
        </div>
      </>
    )
  }
  return (
    <NewWorkspace info={info} taken={info.workspaces.map((w) => w.name ?? '').filter(Boolean)} project={project} branch={branch}
      hideTitle sectioned branchName={branchName} onCancel={onClose} onMounted={onMounted} submitWords={submitWords} />
  )
}

/** The host environment as `sandbox get host` answers once made: ready, on the host machine, no Workspaces yet. */
const hostEnvironment = (machine: string | null): SandboxInfo => ({ id: HOST_TARGET, name: HOST_TARGET, state: 'ready', image: null, machine, workspaces: [] })
