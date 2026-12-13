/**
 * Add a machine: one row per platform LayerFS knows on this computer
 * (home get --with platforms, ssh and Firecracker left out by the host), each at its
 * step of the readiness ladder (needs.ts). Ready: a built-in (host, docker)
 * shows "Built in" with its machine's state, a VM shows Create and opens its
 * form in its row. Not ready: the step's tag and one button (Install, Set up,
 * Start, Get runtime) that opens what to do for this OS, commands to copy,
 * and Check again, which probes anew. Platforms this computer can never run
 * fold under "Not available on this computer" with the reason; when nothing
 * else is left (Windows today) the dialog says so plainly. The host row is
 * this computer, named for its OS. Create runs as a host job (machine-jobs.ts):
 * its bar and Stop show in the form, and Close is never disabled: a closed
 * dialog leaves the job running in the machine list and the nav chip.
 *
 * A VM's form (docs/specs/layerfs-setup.md §4.4) starts from LayerFS's
 * defaults (`options[].default`), says how much room this computer has
 * (the host machine's `machine stats`) beside what the other VMs are set to, warns (never
 * refuses) when the new one asks for more, and keeps "Use stock image" under
 * More (`os_image: 'stock'`, only when the platform declares it). A missing
 * Linux bundle is fixed in the Set up LayerFS modal ("Fix in setup").
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { Button, Checkbox, IconChevronDownOutlineRegular, IconChevronRightOutlineRegular, Input } from '@deepseek-ai/dsh-client-ui-primitives'
import { setupDialog, useSetupStatus } from '../setup/store.ts'
import { CopyLine, Field, Refusal, touchField } from '../ui/index.tsx'
import { useMachinesContext } from './context.tsx'
import { MachineGlyph } from './icons.tsx'
import { DialogFrame } from '../ui/DialogFrame.tsx'
import {
  blurbKey, declares, emptyVm, freeMachineName, gib, diskSize, parseSize, roomOf, vmErrors, VM_KINDS,
  type AvailableView, type FormErrors, type MachinePlatformInfo, type VmForm,
} from './model.ts'
import { useMachineStats } from './MachineStats.tsx'
import { STEP_WORDS, hostGlyphOs, hostNameKey, osOfView, readinessOf, setupOf, shortVersion, type HostOs, type Readiness } from './needs.ts'
import { FixPanel } from './Readiness.tsx'
import { MachineProgress, MachineStateChip, useInspect } from './parts.tsx'
import css from './machines.module.css'
import { hostNameFor, hostOf } from '../../shared/host-machine.ts'

/** `onMade` runs before `onClose` when a machine is made, so a caller can tell the two apart. */
export function AddMachineDialog({ view, platforms, onClose, onMade }: { view: AvailableView, platforms: MachinePlatformInfo[], onClose: () => void, onMade: (name: string) => void }): ReactNode {
  const { t, tw, api } = useMachinesContext()
  const [form, setForm] = useState<string | null>(null)
  const [help, setHelp] = useState<string | null>(null)
  const [away, setAway] = useState(false)
  const [busy, setBusy] = useState(false)
  const os = osOfView(view)
  // where LayerFS looks for its Linux bundle, for a `bundle:` need that names no folder (older CLIs)
  const bundleDir = useSetupStatus(api).data?.pieces.bundle?.path ?? null
  const rows = platforms.map((p) => ({ p, r: readinessOf(p, os, view.layerfs, { bundleDir }) }))
  const here = rows.filter((x) => x.r.step !== 'unsupported')
  const elsewhere = rows.filter((x) => x.r.step === 'unsupported')
  const row = ({ p, r }: { p: MachinePlatformInfo, r: Readiness }) => (
    <PlatformRow key={p.platform} p={p} r={r} os={os} view={view} busy={busy}
      form={form === p.platform} onForm={(open) => setForm(open ? p.platform : null)}
      help={help === p.platform} onHelp={(open) => setHelp(open ? p.platform : null)}
      onLeave={onClose} onBusy={setBusy} onMade={(name) => { setBusy(false); onMade(name); onClose() }} />
  )
  return (
    <DialogFrame wide onClose={onClose} title={t('addTitle')} closeLabel={t('close')} className={css.wideDialog} bodyClassName={css.dialogContent}>
      {platforms.length === 0
        ? <p className={css.muted}>{t('addNone')}</p>
        : here.length === 0
          ? <NoneHere os={os} />
          : <div className={css.platforms}>{here.map(row)}</div>}
      {elsewhere.length > 0 && (
        <div className={css.elsewhere}>
          <button type="button" className={css.elsewhereToggle} aria-expanded={away} onClick={() => setAway(!away)}>
            {away ? <IconChevronDownOutlineRegular size={12} /> : <IconChevronRightOutlineRegular size={12} />}
            {t('unavailableHere', { n: String(elsewhere.length) })}
          </button>
          {away && (
            <div className={css.elsewhereList}>
              {elsewhere.map(({ p, r }) => (
                <div key={p.platform} className={css.platformRow} data-platform={p.platform}>
                  <span className={css.kindTile} aria-hidden="true"><MachineGlyph platform={p.platform} os={p.platform === 'host' ? hostGlyphOs(os) : undefined} size={16} mono /></span>
                  <div className={css.platformText}>
                    <span className={css.platformName}><PlatformName platform={p.platform} os={os} /></span>
                    <span className={css.platformSub}>{r.fixes[0] ? tw(r.fixes[0].why) : null}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </DialogFrame>
  )
}

/** A platform's name: the host machine is this computer (This Mac, This computer, This PC). */
function PlatformName({ platform, os }: { platform: string, os: HostOs }): ReactNode {
  const { t, kind } = useMachinesContext()
  return <>{platform === 'host' ? t(hostNameKey(os)) : kind(platform)}</>
}

/** The host machine's line: the OS release, its architecture, and how its Sandboxes run. */
function hostLine(view: AvailableView, os: HostOs, t: ReturnType<typeof useMachinesContext>['t']): string {
  const c = view.computer
  return [c?.name, c?.arch, t(os === 'linux' ? 'hostSandboxed' : 'hostUnisolated')].filter(Boolean).join(' · ')
}

function PlatformRow({ p, r, os, view, busy, form, onForm, help, onHelp, onLeave, onBusy, onMade }: {
  p: MachinePlatformInfo, r: Readiness, os: HostOs, view: AvailableView, busy: boolean
  form: boolean, onForm: (open: boolean) => void, help: boolean, onHelp: (open: boolean) => void
  /** Closes the dialog before a fix opens another place (the setup modal, docker's socket setting). */
  onLeave: () => void
  onBusy: (busy: boolean) => void, onMade: (name: string) => void
}): ReactNode {
  const { t, tw, kind } = useMachinesContext()
  const blurb = blurbKey(p.platform)
  const ready = r.step === 'ready'
  const builtIn = ready && p.how !== 'created'
  const machine = builtIn ? view.machines.find(m => m.platform === p.platform) : undefined
  const step = r.step === 'ready' || r.step === 'unsupported' ? null : STEP_WORDS[r.step]
  // a missing Linux bundle: Fix in setup opens the Set up LayerFS modal at its runtime
  const setup = setupOf(r)
  const sub = !ready
    ? r.fixes.filter((f) => f.step === r.step).map((f) => tw(f.why)).join(' · ')
    : p.platform === 'host'
      ? hostLine(view, os, t)
      : [blurb ? t(blurb) : p.description || null, shortVersion(p.version) ?? t('ready')].filter(Boolean).join(' · ')
  return (
    <div className={css.platform} data-open={form || help || undefined} data-platform={p.platform} data-step={r.step}>
      <div className={css.platformRow}>
        <span className={css.kindTile} aria-hidden="true"><MachineGlyph platform={p.platform} os={p.platform === 'host' ? hostGlyphOs(os) : undefined} size={16} /></span>
        <div className={css.platformText}>
          <div className={css.platformHeading}>
            <span className={css.platformName}><PlatformName platform={p.platform} os={os} /></span>
            {builtIn && <span className={css.builtInLabel}>{t('howBuiltIn')}</span>}
          </div>
          <span className={css.platformSub} title={ready ? p.version ?? p.description ?? undefined : undefined}>{sub}</span>
        </div>
        {builtIn
          ? machine && <MachineStateChip m={machine} live={view.live[machine.name]} pending={null} dot />
          : ready
            ? <Button size="sm" variant={form ? 'ghost' : 'outline'} disabled={busy} aria-expanded={form} aria-label={t('createPlatformNamed', { platform: kind(p.platform) })} onClick={() => onForm(!form)}>{t('create')}</Button>
            : step && (
              <span className={css.platformMark}>
                <span className={css.tag}>{t(step.tag)}</span>
                {setup
                  ? <Button size="sm" variant="outline" disabled={busy} onClick={() => { onLeave(); setupDialog.open(setup) }}>{t(step.button)}</Button>
                  : (
                    <Button size="sm" variant="outline" aria-expanded={help} onClick={() => onHelp(!help)}>
                      {t(step.button)}<IconChevronDownOutlineRegular size={12} className={help ? css.flip : undefined} />
                    </Button>
                  )}
              </span>
            )}
      </div>
      {help && !ready && !setup && <FixPanel fixes={r.fixes} onLeave={onLeave} />}
      {form && ready && (VM_KINDS as readonly string[]).includes(p.platform) && (
        <VmForm kind={p.platform} platform={p} view={view} os={os} onBusy={onBusy} onCancel={() => onForm(false)} onClose={onLeave} onDone={onMade} />
      )}
    </div>
  )
}

/** Nothing can run on this computer (Windows today): say so, and where LayerFS does run. */
function NoneHere({ os }: { os: HostOs }): ReactNode {
  const { t } = useMachinesContext()
  const windows = os === 'windows'
  return (
    <div className={css.noneHere} role="status">
      <p className={css.platformName}>{t(windows ? 'noneHereTitle' : 'noneHereOtherTitle')}</p>
      <p>{t(windows ? 'noneHereBody' : 'noneHereOtherBody')}</p>
      {windows && <CopyLine text="wsl --install -d Ubuntu" copyLabel={t('copy')} copiedLabel={t('copied')} />}
      {windows && <a href="https://learn.microsoft.com/windows/wsl/install" target="_blank" rel="noreferrer" className={css.fixLink}>{t('wslGuide')}</a>}
    </div>
  )
}

/** The errors said while typing: a name another machine has, or a built-in one's (the rest wait for Create). */
export const liveErrors = (errors: FormErrors): FormErrors => (errors.name?.key === 'errNameTaken' || errors.name?.key === 'errNameBuiltIn' ? { name: errors.name } : {})

const say = (tw: (w: NonNullable<FormErrors[keyof VmForm]>) => string, errors: FormErrors, key: keyof VmForm): string | null => (errors[key] ? tw(errors[key]!) : null)

function VmForm({ kind, platform, view, os, onBusy, onCancel, onClose, onDone }: {
  kind: string, platform: MachinePlatformInfo, view: AvailableView, os: HostOs
  /** `onClose` closes the dialog; the create goes on as a host job. */
  onBusy: (busy: boolean) => void, onCancel: () => void, onClose: () => void, onDone: (name: string) => void
}): ReactNode {
  const { t, tw, act, refusal, kind: kindLabel } = useMachinesContext()
  const first = useRef<HTMLInputElement>(null)
  useEffect(() => { first.current?.focus() }, [])
  const has = (option: string) => declares(view.platforms, kind, option)
  const suggested = freeMachineName(kind, view.machines)
  // LayerFS's defaults for this platform when it reports them (options[].default), else the ones this page knew
  const [f, setF] = useState<VmForm>(() => ({ ...emptyVm(platform), name: suggested }))
  const [more, setMore] = useState(false)
  const [stock, setStock] = useState(false)
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [submitted, setSubmitted] = useState<string | null>(null)
  const { inspection, inspect } = useInspect(submitted ?? f.name.trim())
  // the machine being made is in the list while it is made: not a clash with itself, not one of "the other VMs"
  const others = submitted ? view.machines.filter((m) => m.name !== submitted) : view.machines
  const errors = vmErrors(f, others)
  // a taken name is said as it is typed (tutorial issue 28), the rest once Create is pressed
  const shown: FormErrors = tried ? errors : liveErrors(errors)
  const set = (key: keyof VmForm) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [key]: e.target.value })

  const submit = async () => {
    setTried(true)
    if (busy || Object.keys(errors).length) return
    // Checked once: while it is made, the machine list holds its name, which is not a clash.
    setTried(false)
    const name = f.name.trim()
    setBusy(true); onBusy(true); setSubmitted(name); setError(null)
    const size = { ...(has('cpus') ? { cpus: Number(f.cpus) } : {}), ...(has('memory') ? { memory: parseSize(f.memory)! } : {}), ...(has('disk') ? { disk: parseSize(f.disk)! } : {}) }
    // left out, LayerFS uses the prepared OS image when there is one; `stock` asks for the provider's own
    const image = stock && has('os_image') ? { os_image: 'stock' } : {}
    try {
      const job = await act({ kind: 'create', input: { platform: kind, name, ...size, ...image } })
      // stopped: the form stays, saying nothing was created (Create again is the retry)
      if (first.current?.isConnected && (!job || job.outcome === 'succeeded')) onDone(name)
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false); onBusy(false)
    }
  }
  const code = (error as { code?: string, detail?: { vm_exists?: boolean } } | null)
  return (
    <form noValidate className={css.vmForm} onSubmit={(e) => { e.preventDefault(); void submit() }} aria-label={t('newKindMachine', { kind: kindLabel(kind) })}>
      <fieldset disabled={busy} className={css.fieldset}>
        <div className={css.vmGrid}>
          <Field label={t('name')} error={say(tw, shown, 'name')} className={css.vmName}>
            <Input className={touchField} ref={first} value={f.name} onChange={set('name')} placeholder={suggested} autoComplete="off" spellCheck={false} />
          </Field>
          {has('cpus') && <Field label={t('cpus')} error={say(tw, shown, 'cpus')}><Input className={touchField} value={f.cpus} onChange={set('cpus')} inputMode="numeric" /></Field>}
          {has('memory') && <Field label={t('memory')} error={say(tw, shown, 'memory')}><Input className={touchField} value={f.memory} onChange={set('memory')} /></Field>}
          {has('disk') && <Field label={t('disk')} error={say(tw, shown, 'disk')}><Input className={touchField} value={f.disk} onChange={set('disk')} /></Field>}
        </div>
        <RoomLine view={view} machines={others} os={os} form={f} />
        {has('os_image') && (
          <div className={css.vmMore}>
            <button type="button" className={css.elsewhereToggle} aria-expanded={more} onClick={() => setMore(!more)}>
              {more ? <IconChevronDownOutlineRegular size={12} /> : <IconChevronRightOutlineRegular size={12} />}
              {t('vmMore')}
            </button>
            {more && (
              <div className={css.vmMoreBody}>
                <Checkbox checked={stock} onChange={setStock} label={t('useStockImage')} />
                <p className={css.muted}>{t('useStockImageHint')}</p>
              </div>
            )}
          </div>
        )}
      </fieldset>
      {submitted && <MachineProgress name={submitted} compact />}
      {error !== null && (
        <div className={css.formActions}>
          <Button type="button" size="sm" variant="outline" onClick={() => void inspect()}>{t('inspectState')}</Button>
          {(code?.code === 'Unknown' || code?.detail?.vm_exists === true) && (
            <Button type="button" size="sm" variant="outline" onClick={() => { onCancel(); onDone(submitted ?? f.name.trim()) }}>{t('viewMachineRemoval')}</Button>
          )}
          {inspection && <p role="status" className={css.muted}>{inspection}</p>}
        </div>
      )}
      {/* stays in view at the bottom of the dialog's scroll (verification pass 2026-12-11) */}
      <div className={clsx(css.formActions, css.vmActions)}>
        <Button type="submit" size="sm" variant="primary" disabled={busy || !!liveErrors(errors).name}>{busy ? t('creating') : t('create')}</Button>
        {/* never disabled: closing leaves a running create to the machine list and the nav chip */}
        <Button type="button" size="sm" variant="ghost" data-add-machine-close="" onClick={busy ? onClose : onCancel}>{busy ? t('close') : t('cancel')}</Button>
        {tried && Object.keys(errors).length > 0 && error === null && <span className={css.errorText}>{t('checkFields')}</span>}
      </div>
      {error !== null && <Refusal error={error} labels={refusal} className={css.errorText} />}
    </form>
  )
}

/**
 * How much room this computer has for the new VM: its CPUs, memory and the
 * free space on the LayerFS folder's disk (the host machine's `machine stats`), and what
 * the other VMs are set to. Asking for more is a warning, never a refusal.
 * Nothing when the pinned CLI has no machine.stats or it has not answered yet.
 */
function RoomLine({ view, machines, os, form }: { view: AvailableView, machines: AvailableView['machines'], os: HostOs, form: VmForm }): ReactNode {
  const { t } = useMachinesContext()
  const hostMachine = hostOf(view.machines) ?? { name: hostNameFor(os) ?? '', state: 'ready' }
  const observed = useMachineStats(hostMachine)
  const r = observed.read?.stats?.resources
  if (!r || (r.cpus == null && r.memoryTotal == null && r.diskFree == null)) return null
  const cpus = Number(form.cpus)
  const room = roomOf({ cpus: r.cpus, memory: r.memoryTotal, diskFree: r.diskFree }, machines, {
    cpus: Number.isInteger(cpus) && cpus > 0 ? cpus : null, memory: parseSize(form.memory), disk: parseSize(form.disk),
  })
  const host = t(hostNameKey(os))
  const count = (n: number) => t(n === 1 ? 'roomCpusOne' : 'roomCpus', { n: String(n) })
  const parts = [
    r.cpus != null && r.memoryTotal != null ? t('roomHost', { host, cpus: count(r.cpus), memory: gib(r.memoryTotal) })
      : r.cpus != null ? t('roomHostCpus', { host, cpus: count(r.cpus) })
        : r.memoryTotal != null ? t('roomHostMemory', { host, memory: gib(r.memoryTotal) }) : null,
    r.diskFree != null ? t('roomDisk', { free: diskSize(r.diskFree) }) : null,
  ].filter(Boolean).join(t('roomSep'))
  const others = room.others.count > 0 ? t('roomOthers', { cpus: count(room.others.cpus), memory: gib(room.others.memory) }) : null
  const over = room.over.map((x) => t(x === 'cpus' ? 'roomOverCpus' : x === 'memory' ? 'roomOverMemory' : 'roomOverDisk'))
  return (
    <div className={css.roomLine} data-room={room.over.length ? 'over' : 'ok'}>
      <p className={css.muted}>{others ? t('roomWithOthers', { host: parts, others }) : t('roomAlone', { host: parts })}</p>
      {over.length > 0 && <p className={css.roomWarn} role="status">{over.join(' ')}</p>}
    </div>
  )
}
