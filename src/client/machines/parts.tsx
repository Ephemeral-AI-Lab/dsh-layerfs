/**
 * What a machine's card and its page share: its state chip, Start or Stop,
 * the `…` menu (Open, power, Update settings… for the built-ins, Remove… for
 * VMs, refused while it holds Stores or Sandboxes), the settings and remove
 * dialogs, and the progress of a create, start, stop or remove (a machine job:
 * its bar, step, elapsed time and Stop, then how it ended).
 */
import { useContext, useEffect, useMemo, useState, type ReactNode, type SyntheticEvent } from 'react'
import { Button, IconCheckOutlineRegular, IconChevronRightOutlineRegular, IconSettingsOutlineRegular, IconTrashOutlineRegular, IconWarningOutlineRegular, Input, MenuItemButton } from '@deepseek-ai/dsh-client-ui-primitives'
import { StatusDot } from '../ui/StatusDot.tsx'
import { ConfirmDialog, CopyLine, Field, FixAction, FixContext, MoreMenu, Refusal, StateChip, Contained, touchField, usePressGuard } from '../ui/index.tsx'
import { runnableFix } from '../../shared/doctor.ts'
import { useMachinesContext } from './context.tsx'
import type { MachineAction } from './controller.ts'
import { PowerGlyph } from './icons.tsx'
import { DialogFrame } from '../ui/DialogFrame.tsx'
import type { MachinesKey } from './locale.ts'
import { BUILT_IN, confirmsStart, duration, fixAction, sandboxPlace, fixRemoves, forceStopOf, machineState, opWords, otherBuildOf, powerOf, stageWords, startBuildBody, startBuildWhich, startsReadyWithBuild, unreadableRecord, workerDown, type MachineInfo, type MachineLive, type StartResult } from './model.ts'
import { chipOpWords, machineCallWords } from './notices.ts'
import { CallProgress } from '../ui/CallProgress.tsx'
import { useHostCall } from '../ui/host-call.ts'
import { socketSetting, socketSourceWords, type SocketChoice, type SocketSetting } from './socket.ts'
import css from './machines.module.css'
import { clockTime } from '../ui/locale-sync.ts'
import { ProgressBar } from '../ui/ProgressBar.tsx'
import { StopIcon } from '../storage/StopIcon.tsx'
import { useSecond } from '../storage/JobProgress.tsx'
import { dismissMachineJob, machineJobError, machineJobPercent, machineStopBlocked, stopMachineJob, useMachineJobOf, type MachineJob } from './machine-jobs.ts'
import { jobLine, jobStepWords, jobTitleWords } from './job-words.ts'
import { bytes, startResult } from './model.ts'

/**
 * Runs a machine action, one at a time: `pending` names it; LayerFS's refusal
 * is kept to show where the hook lives, or, with `{ rethrow: true }`, thrown to
 * the caller (a dialog) to show where it was asked.
 */
export type Run = (key: string, action: MachineAction, options?: { rethrow?: boolean }) => Promise<boolean>

export function useMachineRun(): { run: Run, pending: string | null, error: unknown, clear: () => void } {
  const { act } = useMachinesContext()
  const [error, setError] = useState<unknown>(null)
  const [pending, setPending] = useState<string | null>(null)
  const run: Run = async (key, action, options) => {
    setPending(key)
    setError(null)
    try {
      await act(action)
      return true
    } catch (e) {
      if (options?.rethrow) throw e
      setError(e)
      return false
    } finally {
      setPending(null)
    }
  }
  return { run, pending, error, clear: () => setError(null) }
}

/** The machine's state as the SDK gives it, or `Starting…` while a start runs here. */
/**
 * `blocked`: its platform is not ready here (needs.ts blockOf), so it cannot run whatever its record says;
 * `'engine'` when only the Docker Engine is not running, which Start launches (needs.ts engineStart).
 */
export function MachineStateChip({ m, live, pending, blocked, dot }: { m: MachineInfo, live?: MachineLive | undefined, pending: string | null, blocked?: boolean | 'engine' | undefined, dot?: boolean | undefined }): ReactNode {
  const { t, stateWord } = useMachinesContext()
  if (pending === 'start') return <StateChip tone="warning" live dot={dot} label={t('starting')} />
  if (blocked === 'engine') return <StateChip tone="neutral" dashed dot={dot} label={t('stateEngineDown')} />
  if (blocked) return <StateChip tone="warning" dot={dot} label={t('stateUnavailable')} />
  const look = machineState(m, live)
  // the op once: "Stopping" for a busy stop, its phase only when it adds something
  const op = chipOpWords(look)
  const full = opWords(look.op)
  return (
    <StateChip tone={look.tone} live={look.live} dashed={look.dashed} dot={dot} label={stateWord(look)} op={op}
      title={full ? t(look.op?.uncertain ? 'opTitleUncertain' : 'opTitle', { op: full }) : undefined} />
  )
}

/** Builds the machine start action so every start press goes through one typed helper. */
export function startAction(m: Pick<MachineInfo, 'name' | 'platform'>): MachineAction {
  return { kind: 'start', name: m.name, platform: m.platform }
}

/** The power words for a machine; `engine`: its Start launches the Docker Engine first. */
function powerKey(m: MachineInfo, power: 'start' | 'stop', engine = false) {
  if (engine && power === 'start') return 'startEngine'
  return m.platform === 'docker' ? (power === 'stop' ? 'stopWorker' : 'startWorker') : (power === 'stop' ? 'stop' : 'start')
}

/** Start or Stop, when the machine is running or stopped. */
/** `compact`: an icon button (the board's rows) while nothing runs; the words come back for a start, a stop or a worker to restart. */
/** `engine`: the Docker Engine is not running and this Start launches it first (needs.ts engineStart). */
/** `quiet`: a secondary (outline) button even for Start, where another button is the view's one primary (Mount a Workspace's rows). */
export function PowerButton({ m, pending, run, size = 'sm', compact, engine = false, startLabel, stopLabel, quiet = false }: { m: MachineInfo, pending: string | null, run: Run, size?: 'sm' | 'md', compact?: boolean, engine?: boolean, startLabel?: string, stopLabel?: string, quiet?: boolean }): ReactNode {
  const { t, recheck, refusal } = useMachinesContext()
  const fixes = useContext(FixContext)
  const fix = engine ? null : fixAction(m)
  const power = engine || fix?.kind === 'engine' ? 'start' : powerOf(m)
  const elapsed = useElapsed(pending === 'stop')
  // the board's icon Stop asks a second press that names what it stops, like Home's head card (a stray click never stops a machine);
  // armed for this machine's state only, and for a few seconds (not ended on blur: the settle after arming disables, so blurs, the button)
  const armKey = `${m.name}:${m.state}:${power ?? ''}:${pending ?? ''}`
  const [armedFor, setArmedFor] = useState<string | null>(null)
  const armed = armedFor === armKey
  useEffect(() => {
    if (!armed) return
    const timer = setTimeout(() => setArmedFor(null), STOP_ARMED_MS)
    return () => clearTimeout(timer)
  }, [armed])
  // click safety (UI pass 3 F6): a press is keyed to this machine and what the button does now; one that lands
  // while the button has just appeared or changed (a re-render moved it under the pointer, or arming) does nothing
  const guard = usePressGuard(`${m.name}:${m.state}:${m.reason ?? ''}:${fix?.kind ?? power ?? ''}:${pending ?? ''}:${armed ? 'armed' : ''}`)
  const [confirmStop, setConfirmStop] = useState(false)
  const [confirmStart, setConfirmStart] = useState(false)
  const named = (action: string) => t('powerFor', { action, name: m.name })
  // a record with no vm_name: Remove its record (a confirm press), or LayerFS's chain (its Stores, then the record) step by step,
  // where Center runs fixes; else the line stays the tip to copy
  if (fix?.kind === 'remove' || fix?.kind === 'chain') {
    const runnable = fixes && m.fix ? runnableFix(m.fix) : null
    return runnable && fixes ? <span onClick={(e) => e.stopPropagation()}><FixAction line={m.fix!} fix={runnable} runner={fixes} labels={refusal} /></span> : null
  }
  // a broken or unknown machine: its one action, from its `fix` (UI rule: one action; a line the page does not run stays to copy in its detail)
  if (fix && fix.kind !== 'engine' && fix.kind !== 'copy') {
    const busy = pending !== null
    const words = pending === 'start' || pending === 'restart' ? t('starting') : pending === 'stop' ? t('stoppingFor', { s: String(elapsed) }) : fix.kind === 'check' ? t('fixCheck') : t('restartWorker')
    const title = fix.kind === 'check' ? t('fixCheckTitle', { name: m.name }) : fix.kind === 'start' || fix.kind === 'restart' || !m.fix ? t('restartWorkerTitle', { name: m.name }) : t('fixCopyTitle', { fix: m.fix })
    const act = () => {
      if (fix.kind === 'check') { void recheck(); return }
      if (fix.kind === 'restart') void run('restart', { kind: 'restart', name: m.name, platform: m.platform })
      // a worker of another build, not answering or failed: its start closes the Sandboxes on it, so it asks first, naming them
      else if (fix.kind === 'start' && confirmsStart(m)) setConfirmStart(true)
      else if (fix.kind === 'start') void run('start', { kind: 'start', name: m.name, platform: m.platform })
    }
    return (
      <>
        <Button size={size} variant={fix.kind === 'check' || quiet ? 'outline' : 'primary'} disabled={busy || guard.settling} aria-disabled={guard.settling || undefined} icon={<PowerGlyph size={14} />} title={title}
          aria-label={named(words)} data-machine={m.name} onClick={guard((e) => { e.stopPropagation(); act() })}>
          {words}
        </Button>
        {confirmStart && <Contained><StartWithBuildDialog m={m} run={run} onClose={() => setConfirmStart(false)} /></Contained>}
      </>
    )
  }
  if (!power) return null
  if (fix?.kind === 'engine') engine = true
  if (compact && pending === null) {
    const words = t(powerKey(m, power, engine))
    if (power === 'stop' && armed) {
      const confirm = t('powerConfirm', { action: words })
      return (
        <Button size={size} variant="primary" icon={<PowerGlyph size={14} />} aria-label={named(confirm)} data-machine={m.name} data-armed="" disabled={guard.settling} aria-disabled={guard.settling || undefined}
          onClick={guard((e) => { e.stopPropagation(); setArmedFor(null); void run('stop', { kind: 'stop', name: m.name }) })}>
          {confirm}
        </Button>
      )
    }
    return (
      <>
        <Button size={size} variant="ghost" icon={<PowerGlyph size={14} />} aria-label={named(words)} data-machine={m.name} disabled={guard.settling} aria-disabled={guard.settling || undefined}
          title={`${words} · ${t(engine ? 'engineStartTitle' : power === 'stop' ? 'powerRunningTitle' : 'powerStoppedTitle', { name: m.name })}`}
          onClick={guard((e) => { e.stopPropagation(); if (power === 'stop') setArmedFor(armKey); else if (confirmsStart(m)) setConfirmStart(true); else void run(power, { kind: 'start', name: m.name, platform: m.platform }) })} />
        {confirmStart && <Contained><StartWithBuildDialog m={m} run={run} onClose={() => setConfirmStart(false)} /></Contained>}
      </>
    )
  }
  const label = pending === 'start' ? t('starting') : pending === 'stop' ? t('stoppingFor', { s: String(elapsed) }) : power === 'start' && startLabel ? startLabel : power === 'stop' && stopLabel ? stopLabel : t(powerKey(m, power, engine))
  return (
    <>
      <Button size={size} variant={power === 'stop' || quiet ? 'outline' : 'primary'} disabled={pending !== null || guard.settling} aria-disabled={guard.settling || undefined} icon={<PowerGlyph size={14} />}
        title={t(engine ? 'engineStartTitle' : power === 'stop' ? 'powerRunningTitle' : 'powerStoppedTitle', { name: m.name })}
        aria-label={named(label)} data-machine={m.name}
        onClick={guard((e) => { e.stopPropagation(); if (power === 'stop') setConfirmStop(true); else if (confirmsStart(m)) setConfirmStart(true); else void run('start', { kind: 'start', name: m.name, platform: m.platform }) })}>
        {label}
      </Button>
      {confirmStop && <Contained><StopMachineDialog m={m} run={run} onClose={() => setConfirmStop(false)} /></Contained>}
      {confirmStart && <Contained><StartWithBuildDialog m={m} run={run} onClose={() => setConfirmStart(false)} /></Contained>}
    </>
  )
}

/** How long the board's icon Stop waits for its second press. */
export const STOP_ARMED_MS = 4000

/** Seconds since `on` became true. */
function useElapsed(on: boolean): number {
  const [since, setSince] = useState<number | null>(null)
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!on) { setSince(null); return }
    setSince(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [on])
  return since === null ? 0 : Math.max(0, Math.round((now - since) / 1000))
}

/** The `…` menu: Open (on the board), power, Update settings… (docker) and Remove… (VMs). */
export function MachineMenu({ m, pending, run, onOpen, onDialog }: { m: MachineInfo, pending: string | null, run: Run, onOpen?: () => void, onDialog: (d: 'settings' | 'remove' | 'force-stop' | 'start-build') => void }): ReactNode {
  const { t, useMachines } = useMachinesContext()
  const hasSandboxes = useMachines((snapshot) => m.sandboxes.length > 0 || !!(snapshot.data?.available && snapshot.data.sandboxes.some((sandbox) => sandbox.machine === m.name)))
  // only a CLI whose machine.stop takes force offers Force stop
  const features = useMachines((snapshot) => (snapshot.data?.available ? snapshot.data.features : undefined))
  const power = powerOf(m)
  const builtIn = BUILT_IN.has(m.platform)
  const down = workerDown(m)
  const fix = fixAction(m)
  // its power items behind the press guard, like every power control: a press on an item that just changed under the pointer does nothing
  const guard = usePressGuard(`menu:${m.name}:${m.state}:${m.reason ?? ''}:${pending ?? ''}`)
  const guarded = (act: () => void) => () => guard(act)({ stopPropagation: () => {} } as unknown as SyntheticEvent)
  const [confirmStop, setConfirmStop] = useState(false)
  return (
    <>
      <MoreMenu label={t('moreFor', { name: m.name })}>
        {(close) => (
          <>
            {onOpen && <MenuItemButton icon={<IconChevronRightOutlineRegular size={14} />} onSelect={() => { close(); onOpen() }}>{t('open')}</MenuItemButton>}
            {down ? (
              <>
                <MenuItemButton icon={<PowerGlyph size={14} />} disabled={pending !== null || guard.settling} data-start-build={fix?.kind !== 'restart' && confirmsStart(m) ? m.name : undefined}
                  onSelect={guarded(() => { close(); if (fix?.kind === 'restart') void run('restart', { kind: 'restart', name: m.name, platform: m.platform }); else if (confirmsStart(m)) onDialog('start-build'); else void run('start', { kind: 'start', name: m.name, platform: m.platform }) })}>
                  {t('powerFor', { action: t('restartWorker'), name: m.name })}
                </MenuItemButton>
                <MenuItemButton icon={<PowerGlyph size={14} />} disabled={pending !== null || guard.settling}
                  onSelect={guarded(() => { close(); void run('stop', { kind: 'stop', name: m.name }) })}>
                  {t('powerFor', { action: t(m.platform === 'docker' ? 'stopWorker' : 'stopUnreachable'), name: m.name })}
                </MenuItemButton>
              </>
            ) : power && (
              <MenuItemButton icon={<PowerGlyph size={14} />} disabled={pending !== null || guard.settling}
                onSelect={guarded(() => { close(); if (power === 'stop') setConfirmStop(true); else void run('start', { kind: 'start', name: m.name, platform: m.platform }) })}>
                {t('powerFor', { action: t(powerKey(m, power)), name: m.name })}
              </MenuItemButton>
            )}
            {startsReadyWithBuild(m) && (
              <MenuItemButton icon={<PowerGlyph size={14} />} disabled={pending !== null || guard.settling} data-start-build={m.name}
                onSelect={guarded(() => { close(); onDialog('start-build') })}>
                {t('powerFor', { action: t('restartWorker'), name: m.name })}
              </MenuItemButton>
            )}
            {forceStopOf(m, hasSandboxes, features) && (
              <MenuItemButton danger icon={<PowerGlyph size={14} />} disabled={pending !== null}
                onSelect={() => { close(); onDialog('force-stop') }}>
                {t('forceStop')}
              </MenuItemButton>
            )}
            {builtIn && !fixRemoves(m)
              ? (
                <>
                  {hasSettings(m) && <MenuItemButton icon={<IconSettingsOutlineRegular size={14} />} onSelect={() => { close(); onDialog('settings') }}>{t('updateSettings')}</MenuItemButton>}
                  <MenuItemButton separatorBefore disabled disabledReason={t('builtInNoRemove')} icon={<IconTrashOutlineRegular size={14} />} onSelect={close}>{t('remove')}</MenuItemButton>
                </>
              )
              : (
                <>
                  {/* LayerFS decides whether a built-in goes: its fix `machine remove <m>` (a record with no vm_name) offers Remove (U8) */}
                  {builtIn && hasSettings(m) && <MenuItemButton icon={<IconSettingsOutlineRegular size={14} />} onSelect={() => { close(); onDialog('settings') }}>{t('updateSettings')}</MenuItemButton>}
                  {/* a machine that still holds Stores or Sandboxes gets the guided Remove (RemoveDialog) */}
                  {/* LayerFS refuses to remove a machine whose record it cannot read: the Doctor says what is wrong first */}
                  <MenuItemButton separatorBefore danger icon={<IconTrashOutlineRegular size={14} />} disabled={pending !== null || unreadableRecord(m)}
                    disabledReason={unreadableRecord(m) ? t('recordUnreadableNoRemove') : pending !== null ? t('removeWaitPending') : undefined}
                    onSelect={() => { close(); onDialog('remove') }}>
                    {t('remove')}
                  </MenuItemButton>
                </>
              )}
          </>
        )}
      </MoreMenu>
      {confirmStop && <Contained><StopMachineDialog m={m} run={run} onClose={() => setConfirmStop(false)} /></Contained>}
    </>
  )
}

/** Whether a machine has settings to update: the docker machine's socket and WSL distribution. */
export const hasSettings = (m: MachineInfo): boolean => m.platform === 'docker'

/** The menu's dialogs: the docker machine's settings, or removing a VM. */
export function MachineDialogs({ m, dialog, onClose, pending, run, onRemoved }: { m: MachineInfo, dialog: 'settings' | 'remove' | 'force-stop' | 'start-build' | null, onClose: () => void, pending: string | null, run: Run, onRemoved?: () => void }): ReactNode {
  // a press inside the dialog stays there: never the row's toggle or a button under it (UI pass 3 F6)
  if (dialog === 'settings' && hasSettings(m)) return <Contained><SettingsDialog m={m} onClose={onClose} pending={pending} run={run} /></Contained>
  if (dialog === 'force-stop') return <Contained><ForceStopDialog m={m} onClose={onClose} pending={pending} run={run} /></Contained>
  if (dialog === 'start-build') return <Contained><StartWithBuildDialog m={m} onClose={onClose} run={run} /></Contained>
  if (dialog === 'remove') return <Contained><RemoveDialog m={m} onClose={onClose} pending={pending} run={run} onRemoved={onRemoved} /></Contained>
  return null
}

/** Confirm Start with this build (`layerfs machine start`, POST /machines/<m>/start), naming the Sandboxes it closes: on a running machine it replaces a worker of another build (this build's is unchanged); on a broken one ({@link confirmsStart}) it replaces the worker. Also the images page's start on a `WorkerOutdated` read (ImageMenu.tsx useRestartWorker). */
export function StartWithBuildDialog({ m, onClose, run }: { m: MachineInfo, onClose: () => void, run: Run }): ReactNode {
  const { t, tw, refusal, useMachines } = useMachinesContext()
  const body = startBuildBody(m)
  // which build it starts (dsh's CLI, the machines view's `build`) and, when a probe heard it, the build the worker runs now (#92)
  const build = useMachines((snapshot) => (snapshot.data?.available ? snapshot.data.build ?? null : null))
  const live = useMachines((snapshot) => (snapshot.data?.available ? snapshot.data.live[m.name] ?? null : null))
  const which = tw(startBuildWhich(build, otherBuildOf(m, live, build)))
  return (
    <ConfirmDialog
      onClose={onClose}
      title={t('startBuildTitle', { name: m.name })}
      body={`${t(body.key, body.vars)} ${which}`}
      action={t('restartWorker')}
      labels={{ cancel: t('cancel'), close: t('close'), refusal }}
      // closes once the host admitted the start: the machine's row, page and the nav chip show it with its Stop
      run={() => run('start', { kind: 'start', name: m.name, platform: m.platform, background: true }, { rethrow: true })}
    />
  )
}

/** Confirm stopping a running machine (`plain` ConfirmDialog: Sandboxes stop, commands interrupt, uncommitted changes stay on disk). */
export function StopMachineDialog({ m, onClose, run }: { m: MachineInfo, onClose: () => void, run: Run }): ReactNode {
  const { t, refusal } = useMachinesContext()
  return (
    <ConfirmDialog
      plain
      onClose={onClose}
      title={t('mStopTitle', { machine: m.name })}
      body={t('mStopBody')}
      action={t('mStopAction')}
      labels={{ cancel: t('cancel'), close: t('close'), refusal }}
      run={() => run('stop', { kind: 'stop', name: m.name, background: true }, { rethrow: true })}
    />
  )
}

/** Force stop is an explicit escalation; normal Stop keeps its refusal behavior. */
function ForceStopDialog({ m, onClose, run }: { m: MachineInfo, onClose: () => void, pending: string | null, run: Run }): ReactNode {
  const { t, refusal } = useMachinesContext()
  const guard = usePressGuard(`force-stop:${m.name}:${m.state}`)
  return (
    <ConfirmDialog
      onClose={onClose}
      title={t('forceStopTitle', { name: m.name })}
      body={t(m.platform === 'host' ? 'forceStopHostBody' : 'forceStopBody', { name: m.name })}
      action={t('forceStopAction')}
      labels={{ cancel: t('cancel'), close: t('close'), refusal }}
      run={() => {
        let allowed = false
        guard(() => { allowed = true })({ stopPropagation() {} } as unknown as SyntheticEvent)
        if (!allowed) return Promise.resolve(false)
        return run('stop', { kind: 'stop', name: m.name, force: true, background: true }, { rethrow: true })
      }}
    />
  )
}

/**
 * The docker machine's settings (machine.update): its Docker socket and WSL
 * distribution. With a CLI that lists the sockets it found (`candidates`), the
 * socket is chosen from them or left Automatic (`docker: ''` clears a recorded
 * one: LayerFS chooses again at the next start); an older CLI keeps the path
 * field.
 */
function SettingsDialog({ m, onClose, pending, run }: { m: MachineInfo, onClose: () => void, pending: string | null, run: Run }): ReactNode {
  const { t, refusal, useMachines, api } = useMachinesContext()
  const row = useMachines((snapshot) => (snapshot.data?.available ? snapshot.data.platforms.find((p) => p.platform === m.platform) : undefined))
  const setting = useMemo(() => socketSetting(row, m.docker), [row, m.docker])
  // the save (machine.update) can be stopped while it waits its turn (docs/specs/progress-and-stop.md §3C)
  const hc = useHostCall(api)
  const [socket, setSocket] = useState(m.docker ?? '')
  const [choice, setChoice] = useState<string | null>(null)
  const [wsl, setWsl] = useState(m.wsl ?? '')
  const [error, setError] = useState<unknown>(null)
  const chosen = choice ?? setting?.current ?? ''
  const save = async () => {
    if (pending !== null) return
    setError(null)
    // the choice list sends a change only when it moved ('' clears the recorded socket); the path field as before
    const docker = setting ? (chosen !== setting.current ? chosen : undefined) : socket || undefined
    try {
      const ok = await run('update', { kind: 'update', name: m.name, changes: { docker, wsl: wsl || undefined, call: hc.begin() } }, { rethrow: true })
      if (ok) onClose()
    } catch (e) { setError(e) } finally { hc.end() }
  }
  return (
    <DialogFrame onClose={() => { if (pending === null) onClose() }} title={t('settingsTitle', { name: m.name })} busy={pending !== null} closeLabel={t('close')} className={css.dialog}
      footer={(
        <>
          <Button variant="outline" disabled={pending !== null} onClick={onClose}>{t('cancel')}</Button>
          <Button variant="primary" disabled={pending !== null} onClick={() => void save()}>{pending === 'update' ? t('saving') : t('save')}</Button>
        </>
      )}>
      <form className={css.form} onSubmit={(e) => { e.preventDefault(); void save() }}>
        {setting
          ? <SocketChoices setting={setting} value={chosen} onChange={setChoice} disabled={pending !== null} />
          : (
            <Field label={t('dockerSocket')}>
              <Input className={touchField} value={socket} onChange={(e) => setSocket(e.target.value)} placeholder="/var/run/docker.sock" spellCheck={false} />
            </Field>
          )}
        {m.wsl !== undefined && (
          <Field label={t('wslDistribution')}>
            <Input className={touchField} value={wsl} onChange={(e) => setWsl(e.target.value)} placeholder="Ubuntu-24.04" spellCheck={false} />
          </Field>
        )}
        {error != null && <Refusal error={error} labels={refusal} className={css.errorText} />}
        <CallProgress api={api} call={hc} step={t('callSaving')} words={machineCallWords(t, t('callStopSave', { name: m.name }))} />
      </form>
    </DialogFrame>
  )
}

const SOCKET_STATE: Record<string, MachinesKey> = { answering: 'socketAnswering', absent: 'socketAbsent', denied: 'socketDenied', silent: 'socketSilent' }

/**
 * docker's socket: Automatic (naming the socket in use while none is
 * recorded) or one of the sockets LayerFS found; one that is not a local
 * socket is shown, disabled, with why. A socket this user may not open gets
 * the docker group fix.
 */
function SocketChoices({ setting, value, onChange, disabled }: { setting: SocketSetting, value: string, onChange: (value: string) => void, disabled: boolean }): ReactNode {
  const { t, tw } = useMachinesContext()
  const source = (s: string | null | undefined) => { const words = socketSourceWords(s); return words ? tw(words) : null }
  const inUse = setting.inUse
  const stateOf = (path: string | null) => (inUse?.path && path === inUse.path && inUse.state && SOCKET_STATE[inUse.state] ? t(SOCKET_STATE[inUse.state]!) : null)
  const automaticMeta = !setting.recorded && inUse?.path
    ? [t('socketAutomaticUses', { path: inUse.path }), source(inUse.source), stateOf(inUse.path)].filter(Boolean).join(' · ')
    : t('socketAutomaticNext')
  const row = (key: string, c: Pick<SocketChoice, 'value' | 'usable'>, main: ReactNode, meta: string | null) => (
    <button key={key} type="button" role="radio" aria-checked={value === c.value && c.usable} disabled={disabled || !c.usable}
      className={css.socketRow} onClick={() => onChange(c.value)}>
      <span className={css.socketRadio} aria-hidden="true" />
      <span className={css.socketText}>
        {main}
        {meta ? <span className={css.socketMeta}>{meta}</span> : null}
      </span>
    </button>
  )
  return (
    <Field label={t('dockerSocket')} group>
      <div className={css.socketList} role="radiogroup" aria-label={t('dockerSocket')}>
        {row('automatic', { value: '', usable: true }, <span>{t('socketAutomatic')}</span>, automaticMeta)}
        {setting.choices.map((c, i) => row(`${i}:${c.path ?? c.source ?? ''}`, c, <span className={css.socketPath} title={c.path ?? undefined}>{c.path ?? c.host ?? t('socketNotLocal')}</span>,
          [source(c.source), c.usable ? stateOf(c.path) : t('socketNotUsable')].filter(Boolean).join(' · ') || null))}
      </div>
      <div className={css.socketNote}>
        {inUse?.state === 'denied' && (
          <>
            <p>{t('socketDeniedFix', { path: inUse.path ?? '' })}</p>
            <CopyLine text="sudo usermod -aG docker $USER" copyLabel={t('copy')} copiedLabel={t('copied')} />
            <p>{t('socketDeniedThen')}</p>
          </>
        )}
        {setting.recorded && <p className={css.muted}>{t('socketMoveNote')}</p>}
      </div>
    </Field>
  )
}

/**
 * Remove a VM and its disk, and first what it holds (one host job: its Sandboxes,
 * then its Stores, then the machine). The dialog shows the job and never blocks:
 * Close leaves it running on the machine's row and the nav chip. LayerFS's
 * refusal shows in the dialog while it is open.
 */
function RemoveDialog({ m, onClose, run, onRemoved }: { m: MachineInfo, onClose: () => void, pending: string | null, run: Run, onRemoved?: () => void }): ReactNode {
  const { t, refusal, useMachines, notify, api, act } = useMachinesContext()
  const job = useMachineJobOf(api, m.name)
  const removing = job?.kind === 'remove' && !job.ended ? job : undefined
  const data = useMachines((snapshot) => (snapshot.data?.available ? snapshot.data : null))
  // LayerFS's own fix `machine remove <m>` (a record with no vm_name): only the record goes, so nothing it holds is closed first
  const recordOnly = fixAction(m)?.kind === 'remove'
  // What the machine still holds: LayerFS refuses to remove it until they are gone.
  const held = useMemo(() => (recordOnly ? { stores: [], sandboxes: [] } : {
    stores: (data?.stores ?? []).filter((s) => s.machine === m.name || m.stores.includes(s.name)),
    sandboxes: (data?.sandboxes ?? []).filter((s) => s.machine === m.name),
  }), [data, m.name, m.stores, recordOnly])
  const occupied = held.stores.length > 0 || held.sandboxes.length > 0
  return (
    <ConfirmDialog
      closable
      onClose={onClose}
      title={t('removeTitle', { name: m.name })}
      body={recordOnly ? (m.stores.length ? t('removeRecordHeldBody', { name: m.name, stores: m.stores.join(', ') }) : t('removeRecordBody', { name: m.name })) : occupied ? t('removeHeldBody', { name: m.name }) : t('removeBody')}
      action={occupied ? t('removeEverything') : t('removeAction')}
      // a VM goes with its disk: typed name, as a Store's Remove asks (a record-only remove deletes nothing)
      name={occupied || !recordOnly ? m.name : undefined}
      labels={{ cancel: t('cancel'), close: t('close'), typeToConfirm: t('removeTypeName', { name: m.name }), refusal }}
      run={async () => {
        // in order, in one job: the Sandboxes (forced: a dead daemon cannot close cleanly), the Stores, then the machine
        const action = { kind: 'remove' as const, name: m.name, sandboxes: held.sandboxes.map((b) => b.name), stores: held.stores.map((s) => s.name) }
        const ended = await act(action)
        // stopped between two of them: the machine stays (its row and page say so)
        if (!ended || ended.outcome === 'succeeded') { notify?.(t('toastMachineRemoved', { name: m.name })); onRemoved?.() }
      }}
    >
      {removing ? <MachineProgress name={m.name} job={removing} compact /> : null}
      {occupied ? (
        <div className={css.removeHeld}>
          {held.sandboxes.length ? (
            <section>
              <h3 className={css.removeHeldTitle}>{t('removeHeldSandboxes', { n: String(held.sandboxes.length) })}</h3>
              <ul className={css.removeHeldList}>{held.sandboxes.map((b) => <li key={b.name}><code>{b.name}</code>{sandboxPlace(b) ? <span className={css.muted}> · {sandboxPlace(b)}</span> : null}</li>)}</ul>
              <p className={css.muted}>{t('removeHeldSandboxesNote')}</p>
            </section>
          ) : null}
          {held.stores.length ? (
            <section>
              <h3 className={css.removeHeldTitle}>{t('removeHeldStores', { n: String(held.stores.length) })}</h3>
              <ul className={css.removeHeldList}>{held.stores.map((s) => (
                <li key={s.name}><code>{s.name}</code><span className={css.muted}> · {s.names?.length ? s.names.join(', ') : t(s.projects === 1 ? 'removeHeldProjectsOne' : 'removeHeldProjects', { n: String(s.projects) })}</span></li>
              ))}</ul>
              <p className={css.muted}>{t('removeHeldStoresNote')}</p>
            </section>
          ) : null}
        </div>
      ) : null}
    </ConfirmDialog>
  )
}

/** The platform a machine job's words name its steps for: the machine's, else the create's. */
function useJobPlatform(job: MachineJob | undefined): string {
  const { useMachines } = useMachinesContext()
  const known = useMachines((s) => (s.data?.available && job ? s.data.machines.find((m) => m.name === job.name)?.platform : undefined))
  return known ?? (typeof job?.input.platform === 'string' ? job.input.platform : '')
}

/**
 * A machine's create, start, stop or remove (its machine job, machine-jobs.ts),
 * wherever it was started: what it does, the bar, its step among the steps, the
 * elapsed time and its Stop (greyed with the reason past the point of no return,
 * "Stopping…" once asked); once ended, how: done (a start's words), stopped
 * (nothing changed), failed (LayerFS's refusal and its fix) or unknown (inspect).
 * `job`: show this one instead of the machine's newest.
 */
export function MachineProgress({ name, compact, failedAction, job: given, quietError }: { name: string, compact?: boolean, /** Shown under a failed or uncertain end (a link to the worker log). */ failedAction?: ReactNode, job?: MachineJob | undefined, /** The page shows the refusal itself (a stop's InUse panel). */ quietError?: boolean }): ReactNode {
  const { t, tw, refusal, api } = useMachinesContext()
  const newest = useMachineJobOf(api, name)
  const job = given ?? newest
  const running = !!job && !job.ended
  const tick = useSecond(running)
  const platform = useJobPlatform(job)
  const [open, setOpen] = useState(false)
  if (!job) return null
  const status = running ? 'running' : job.outcome === 'succeeded' ? 'success' : job.outcome === 'stopped' ? 'stopped' : job.outcome === 'unknown' ? 'uncertain' : 'failed'
  const title = tw(jobTitleWords(job))
  const { pct, fill } = machineJobPercent(job)
  const blocked = machineStopBlocked(job)
  const p = job.progress
  const sent = running && job.step === 'send' && p?.total ? ` · ${bytes(p.done ?? 0)} / ${bytes(p.total)}` : ''
  // steps done: each reported phase before the current one (all of them once it succeeded), with how long it took
  const done = job.phases.slice(0, status === 'success' ? undefined : -1).map((ph, i) => ({ phase: ph.phase, ms: (job.phases[i + 1]?.at ?? job.ended ?? ph.at) - ph.at }))
  const result = status === 'success' && job.kind === 'start' ? startResult(job.result) : undefined
  return (
    <section className={css.progress} data-compact={compact || undefined} data-status={status} data-machine-job={job.kind} aria-label={t('progressFor', { name })}>
      <div className={css.progressHead}>
        <span className={css.progressTitle} role="status" aria-live="polite">
          {running ? <StatusDot state="ongoing" /> : status === 'success' ? <IconCheckOutlineRegular size={14} /> : status === 'stopped' ? null : <IconWarningOutlineRegular size={14} />}
          <span>{title}</span>
        </span>
        <span className={css.progressEnd}>
          <span className={css.progressElapsed}>{duration((job.ended ?? tick) - job.started)}</span>
          {running
            ? <StopIcon label={t('jobStopOf', { what: title })} blocked={blocked ? t(blocked) : null} stopping={!!job.stopping} stoppingLabel={t('jobStopping')} onStop={() => stopMachineJob(api, job.id)} />
            : <Button variant="ghost" size="sm" onClick={() => dismissMachineJob(api, job)}>{t('dismiss')}</Button>}
        </span>
      </div>
      {running ? <ProgressBar percent={pct} fill={fill} muted={!!job.stopping} label={title} /> : null}
      {running ? <p className={css.progressCurrent}>{jobLine(job, platform, tw)}{sent}</p> : null}
      {result ? <StartReport result={result} /> : null}
      {status === 'uncertain' && <p className={css.progressNote}>{t('progressUncertainNote')}</p>}
      {status === 'failed' && <p className={css.progressNote}>{t('progressFailedNote')}</p>}
      {done.length > 0 && !compact && (
        <>
          <button type="button" className={css.progressToggle} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            <IconChevronRightOutlineRegular size={12} className={css.progressChevron} />
            {t(done.length === 1 ? 'stepsOne' : 'stepsMany', { n: String(done.length) })}
          </button>
          {open && (
            <ul className={css.progressSteps}>
              {done.map((s) => (
                <li key={s.phase}>
                  <IconCheckOutlineRegular size={12} />
                  <span>{tw(jobStepWords(s.phase, platform))}</span>
                  <span className={css.progressElapsed}>{duration(s.ms)}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {(status === 'failed' || status === 'uncertain') && !compact && !quietError && <Refusal error={machineJobError(job)} labels={refusal} compact />}
      {(status === 'failed' || status === 'uncertain') && !compact && failedAction ? <p className={css.progressNote}>{failedAction}</p> : null}
    </section>
  )
}

/**
 * A running machine job in a row's state cell (the Machines board): its bar and
 * Stop on one line, the step in words as the tip. Nothing once it has ended.
 */
export function MachineJobBar({ name }: { name: string }): ReactNode {
  const { t, tw, api } = useMachinesContext()
  const job = useMachineJobOf(api, name)
  const platform = useJobPlatform(job)
  if (!job || job.ended) return null
  const title = tw(jobTitleWords(job))
  const { pct, fill } = machineJobPercent(job)
  const blocked = machineStopBlocked(job)
  return (
    <span className={css.jobInline} data-machine-job={job.kind} title={`${title} · ${jobLine(job, platform, tw)}`}>
      <ProgressBar className={css.jobInlineBar} percent={pct} fill={fill} muted={!!job.stopping} label={title} />
      <StopIcon label={t('jobStopOf', { what: title })} blocked={blocked ? t(blocked) : null} stopping={!!job.stopping} stoppingLabel={t('jobStopping')} onStop={() => stopMachineJob(api, job.id)} />
    </span>
  )
}

/** What a finished `machine start` said (its message, and the Sandboxes it closed), as words to read and copy; never a button. */
export function StartReport({ result }: { result: StartResult }): ReactNode {
  const { t } = useMachinesContext()
  return (
    <p className={css.startReport} role="status" data-start-report="">
      {result.message}
      {result.closed.length ? <>{result.message ? ' ' : null}{t('startClosed', { names: result.closed.join(', ') })}</> : null}
    </p>
  )
}

/** "Observed 14:02: running" after an explicit inspect. */
export function useInspect(name: string): { inspection: string | null, inspect: () => Promise<void> } {
  const { t, inspectMachine } = useMachinesContext()
  const [inspection, setInspection] = useState<string | null>(null)
  const inspect = async () => {
    try {
      const answer = await inspectMachine(name)
      setInspection(t('observedAt', { time: clockTime(Date.now()), state: answer.state ?? t('stateUnknown') }))
    } catch (e) {
      setInspection(e instanceof Error ? e.message : String(e))
    }
  }
  return { inspection, inspect }
}

