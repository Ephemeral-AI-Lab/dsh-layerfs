/**
 * Storage's dialogs: one small form per action. A PostgreSQL password is
 * typed here and goes to LayerFS on stdin through the host, which never
 * keeps or answers it. PostgreSQL's own dialogs (Connect,
 * Edit connection, the attach picker) are in PgDialogs.tsx.
 */
import { sandboxStores, type SandboxMount } from '../machines/model.ts'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { StatusDot } from '../ui/StatusDot.tsx'
import { enc, type LayerfsApi } from '../api.ts'
import { bytes } from '../files/format.ts'
import { useQuery } from '../files/use-query.ts'
import { ConfirmDialog as SharedConfirmDialog, Contained, Field, Notice, Refusal } from '../ui/index.tsx'
import type { StorageT } from './locale.ts'
import { canMove, diskFit, storeStateWords, storeWaitsFor } from './model.ts'
import { LocationPicker, StartFirst } from '../projects/setup/MachineTiles.tsx'
import { defaultMachine, machinesFor, stoppedOf } from '../projects/setup/model.ts'
import { placeStore, startMachine } from '../projects/setup/run.ts'
import { FormModal, locationWords, refusalLabels, StoreGlyph, TextField, TileChoice } from './parts.tsx'
import { Button, IconCheckOutlineRegular, IconFolderOpenOutlineRegular, IconPlusOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import { DeleteSandboxDialog } from '../machines/DeleteSandbox.tsx'
import type { MachinesView, ProjectInitJob, StorageView, StoreRow } from './types.ts'
import { AttachPicker, ConnectDialog, EditConnectionDialog } from './PgDialogs.tsx'
import css from './Storage.module.css'
import { isHostName } from '../../shared/host-machine.ts'

const NAME = /^[a-z0-9](?:[a-z0-9_.-]{0,61}[a-z0-9])?$/

/** Which dialog is open, and on what. */
export type StorageDialog =
  | { kind: 'new-store', machine?: string | undefined }
  /** Connect a database: a new PostgreSQL Store (PgDialogs.tsx). */
  | { kind: 'connect' }
  /** Edit a PostgreSQL Store's saved connection. */
  | { kind: 'pg-edit', store: string }
  /** The attach picker: machines for a Store (`store`), or Stores for a machine (`machine`). */
  | { kind: 'attach', store?: string, machine?: string }
  | { kind: 'add-project', store: string }
  | { kind: 'push', store: StoreRow }
  | { kind: 'to-machine', machine: string }
  | { kind: 'move', store: StoreRow }
  /** `plain`: the action removes nothing, so its button is not the danger one (Compact). */
  /** `steps`: what the confirm runs, listed in order (a fix chain); `cancelled`: it was closed without confirming. */
  | { kind: 'confirm', title: string, body: string, action: string, name?: string, force?: ConfirmForce, plain?: boolean, steps?: string[], cancelled?: () => void, run: (force: boolean) => Promise<unknown> }

/** An optional Force checkbox on a confirm: checked, the action runs with force and reads `action`. */
export interface ConfirmForce { label: string, action: string }

interface DialogsProps {
  api: LayerfsApi
  t: StorageT
  dialog: StorageDialog | null
  view: StorageView | undefined
  onClose: () => void
  /** The view changed: read it again. */
  done: () => void
  /** Swaps this dialog for another (Add Store's New Store and Connect a database). */
  onDialog?: (dialog: StorageDialog) => void
  /** New Store made a Store: the page opens it, so the new Store is in view. */
  onStoreMade?: (store: string, moved: boolean) => void
  /** A PostgreSQL Store connected: open its page and say so (verification pass 2026-12-11). */
  onStoreConnected?: ((store: string) => void) | undefined
}

/** The open dialog, if any. */
export function StorageDialogs(props: DialogsProps): ReactNode {
  // a press inside the dialog stays there: it never reaches the page row or card under it through the portal (UI pass 3 F6)
  return props.dialog ? <Contained><OpenDialog {...props} /></Contained> : null
}

function OpenDialog({ api, t, dialog, view, onClose, done, onDialog, onStoreMade, onStoreConnected }: DialogsProps): ReactNode {
  if (!dialog) return null
  const after = <T,>(p: Promise<T>) => p.then((v) => { done(); return v })
  switch (dialog.kind) {
    case 'new-store': return <NewStoreDialog api={api} t={t} view={view} opened={dialog.machine} onClose={onClose} done={done} onDialog={onDialog} onMade={onStoreMade} />
    case 'connect': return <ConnectDialog api={api} t={t} view={view} onClose={onClose} done={done} onConnected={onStoreConnected} />
    case 'pg-edit': return <EditConnectionDialog api={api} t={t} view={view} store={dialog.store} onClose={onClose} done={done} />
    case 'attach': return (
      <AttachPicker api={api} t={t} view={view} store={dialog.store} machine={dialog.machine} onClose={onClose} done={done} />
    )
    case 'add-project': return <NewProjectDialog api={api} t={t} store={dialog.store} onClose={onClose} done={done} />
    case 'push':
    case 'move': return <PlaceDialog api={api} t={t} kind={dialog.kind} store={dialog.store} onClose={onClose} done={done} />
    case 'to-machine': return <ToMachineDialog api={api} t={t} view={view} machine={dialog.machine} onClose={onClose} done={done} onDialog={onDialog} />
    case 'confirm': return <ConfirmDialog t={t} title={dialog.title} body={dialog.body} action={dialog.action} name={dialog.name} force={dialog.force} plain={dialog.plain} steps={dialog.steps}
      onClose={() => { dialog.cancelled?.(); onClose() }} run={(force) => after(dialog.run(force))} />
  }
}

// ---------- New Store ----------

/** A new, empty SQLite Store. PostgreSQL goes on to Connect a database. */
function NewStoreDialog({ api, t, view, opened, onClose, done, onDialog, onMade }: {
  api: LayerfsApi, t: StorageT, view: StorageView | undefined, onClose: () => void, done: () => void
  /** The machine whose page opened the dialog: the default place when it runs and is not broken. */
  opened?: string | undefined
  onDialog?: ((dialog: StorageDialog) => void) | undefined
  onMade?: ((store: string, moved: boolean) => void) | undefined
}): ReactNode {
  const [name, setName] = useState('')
  // Where the new Store lives. LayerFS makes it in the home; another machine is a move after.
  const machines = machinesFor(view, 'sqlite')
  // never a broken machine or one Create would start: such a machine is the person's pick, its start named (StartFirst)
  const fallback = defaultMachine(machines, undefined, opened)
  const [placeChoice, setPlace] = useState<string | null>(null)
  const place = placeChoice ?? fallback
  const words = locationWords(t, view)
  const where = place
  /** A Store this dialog made whose move failed: a retry only finishes that. */
  const [made, setMade] = useState<string | null>(null)
  const [stage, setStage] = useState<string | undefined>(undefined)
  // the busy word is fixed when the press starts: the create-then-move turns moveOnly on midway (verification pass 2026-12-11)
  const [startedAsMove, setStartedAsMove] = useState(false)
  const taken = !!name.trim() && name.trim() !== made && !!view?.stores.some((s) => s.name === name.trim())
  const nameOk = NAME.test(name.trim()) && !taken
  const missing = [!name.trim() && t('name')].filter(Boolean) as string[]
  /** Make the Store in the home, then (another machine) move the Store there; a stopped machine is started first by its own Start, never here. */
  const submit = async () => {
    const store = name.trim()
    if (made !== store) {
      setStage(t('nsCreating', { store }))
      await api.call('POST', '/api/stores', { name: store })
      if (isHostName(place)) return
      setMade(store)
      done()
    }
    setStage(t('nsPlacing', { store, machine: where }))
    await placeStore(api, store, place, true)
    setMade(null)
  }
  const moveOnly = made !== null && made === name.trim() && !isHostName(place)
  // the machine the Store goes to, when it is not running: started only by its own Start below
  const stopped = stoppedOf([place], view)
  // The name's rule shows only once a typed name breaks it.
  const nameError = taken ? t('nameTaken') : name.trim() && !NAME.test(name.trim()) ? t('storeNameHint') : null
  return (
    <FormModal open onClose={onClose} t={t} title={t('newStore')} description={t('dlgNewStorePurpose')} icon={<StoreGlyph kind="sqlite" size={16} mono />}
      action={moveOnly ? t('nsMoveTo', { machine: where }) : t('createStore')} busyAction={startedAsMove ? t('busyMoving') : t('busyCreating')}
      valid={!missing.length && nameOk && stopped.length === 0} hint={missing.length ? t('stillNeeded', { what: missing.join(', ') }) : undefined}
      busyHint={stage}
      submit={() => { setStartedAsMove(moveOnly); return submit().then(() => { done(); onMade?.(name.trim(), moveOnly) }) }}>
      {/* a PostgreSQL Store is connected, not made: its tile opens Connect a database */}
      {onDialog ? (
        <TileChoice label={t('kindOfStore')} value="sqlite" onChange={(v) => { if (v === 'postgresql') { onClose(); onDialog({ kind: 'connect' }) } }}
          options={[{ value: 'sqlite', label: t('sqlite'), icon: <StoreGlyph kind="sqlite" /> }, { value: 'postgresql', label: t('postgresql'), icon: <StoreGlyph kind="postgresql" /> }]} />
      ) : null}
      <TextField label={t('name')} value={name} onChange={setName} mono autoFocus placeholder="work" error={nameError} />
      <Field label={t('nsLocation')} group>
        <LocationPicker machines={machines} value={place} onChange={setPlace} words={words} label={t('nsLocation')} fallback={fallback} compact />
      </Field>
      {/* creating starts no machine: a stopped one has its own Start here */}
      <StartFirst names={stopped} start={(m) => startMachine(api, m)} onStarted={done}
        words={{ stopped: (machine) => t('nsStoppedFirst', { machine }), start: (machine) => t('startMachine', { machine }), refused: (machine) => t('nsStartRefused', { machine }) }} />
      {moveOnly ? <p className={css.formNote}>{t('nsMade', { store: made, machine: where })}</p> : null}
    </FormModal>
  )
}

// ---------- PostgreSQL: edit a connection, choose where it runs ----------

// ---------- Add project ----------

function NewProjectDialog({ api, t, store, onClose, done }: { api: LayerfsApi, t: StorageT, store: string, onClose: () => void, done: () => void }): ReactNode {
  const [name, setName] = useState('')
  const [source, setSource] = useState('')
  const [job, setJob] = useState<ProjectInitJob | null>(null)
  const sourceError = source.trim() && !source.trim().startsWith('/') ? t('sourceInvalid') : null
  const submit = async () => {
    let current = job && !job.ended ? await api.call<ProjectInitJob>('GET', `/api/project-inits/${enc(job.id)}`)
      : await api.call<ProjectInitJob>('POST', '/api/projects', { name: name.trim(), store, ...(source.trim() ? { source: source.trim() } : {}) })
    setJob(current)
    const deadline = Date.now() + 120_000
    while (!current.ended) {
      if (Date.now() > deadline) throw new Error(t('creationRunning'))
      await new Promise((r) => setTimeout(r, 500))
      current = await api.call<ProjectInitJob>('GET', `/api/project-inits/${enc(current.id)}`)
      setJob(current)
    }
    done()
    if (current.error) throw Object.assign(new Error(current.error.message), current.error)
  }
  const running = job && !job.ended
  return (
    <FormModal open onClose={onClose} t={t} title={t('addProjectTitle', { store })} description={t('dlgAddProjectPurpose')} icon={<IconFolderOpenOutlineRegular size={16} />}
      action={running ? t('checkCreation') : t('createProject')} busyAction={t('busyCreating')} valid={!!running || (NAME.test(name.trim()) && !sourceError)} submit={submit}
      hint={running ? undefined : !name.trim() ? t('stillNeeded', { what: t('projectName') }) : !NAME.test(name.trim()) ? t('projectNameHint') : sourceError ?? undefined}>
      {/* the name's rule turns into the error once a typed name breaks it, as New Store's does */}
      <TextField label={t('projectName')} value={name} onChange={setName} mono autoFocus placeholder="my-project"
        {...(name.trim() && !NAME.test(name.trim()) ? { error: t('projectNameHint') } : { hint: t('projectNameHint') })} />
      <TextField label={t('sourceFolder')} value={source} onChange={setSource} mono placeholder="/Users/me/code/my-project" error={sourceError} />
      {job && !job.ended ? (
        <p className={css.progressLine} role="status">
          <StatusDot state="ongoing" size={13} />
          {t('creating', { name: job.name, step: job.step })}
          {job.progress?.files != null ? ` · ${t('creatingCounts', { files: job.progress.files, bytes: bytes(job.progress.bytes ?? null) })}` : ''}
        </p>
      ) : null}
    </FormModal>
  )
}

// ---------- Push / Move ----------

/**
 * Move or Push a SQLite Store (Store page design, 2026-12-11): three numbered
 * steps. 1 Free the Store: every Sandbox holding it, each with its Workspaces
 * of the Store's projects and Delete Sandbox… (the Sandbox delete dialog, which
 * commits or discards a Workspace's changes first). 2 Choose where it goes:
 * one card per machine, a card that cannot take it says why. 3 What happens.
 * Steps 2 and 3 stay dim until the step before is done; the machines are read
 * again while a Sandbox holds the Store, and when the last one closes the
 * focus moves to the machine cards. The primary button names the destination.
 */
function PlaceDialog({ api, t, kind, store: s, onClose, done }: { api: LayerfsApi, t: StorageT, kind: 'push' | 'move', store: StoreRow, onClose: () => void, done: () => void }): ReactNode {
  const [poll, setPoll] = useState(0)
  const machines = useQuery(() => api.call<MachinesView>('GET', '/api/machines'), [api], { refresh: [poll] })
  const [target, setTarget] = useState('')
  const [closing, setClosing] = useState<string | null>(null)
  const view = machines.data?.available ? machines.data : null
  const targets = (view?.machines ?? []).filter((m) => !isHostName(m.name) && m.name !== s.machine && (!m.supports || m.supports.includes('sqlite')))
  const size = s.size?.bytes ?? null
  const whyNot = (m: (typeof targets)[number]): string | null => {
    if (m.state === 'stopped') return null // the Start notice under the grid offers to start it
    if (m.state !== 'ready') return t('pushHintMachineNotReady', { machine: m.name, state: storeStateWords(m.state ?? 'unknown', t) })
    return diskFit(view?.live?.[m.name]?.freeDisk ?? null, size)?.state === 'full' ? t('pushHintNoSpace', { machine: m.name }) : null
  }
  const chosen = targets.find((m) => m.name === target)
  const free = chosen ? view?.live?.[chosen.name]?.freeDisk ?? null : null
  const fit = chosen ? diskFit(free, size) : null
  const holders = (view?.sandboxes ?? []).filter((b) => sandboxStores(b).includes(s.name) && b.state !== 'gone')
  const push = kind === 'push'
  const stopped = chosen?.state === 'stopped' ? [chosen.name] : []
  const targetNotReady = !!chosen && chosen.state !== 'ready'
  const held = holders.length > 0
  const tooLarge = fit?.state === 'full'
  const valid = !!chosen && !targetNotReady && !tooLarge && !held
  // read again while something holds it, so step 1 turns as the last holder closes
  useEffect(() => {
    if (!held) return
    const id = setInterval(() => setPoll((n) => n + 1), 3000)
    return () => clearInterval(id)
  }, [held])
  const cards = useRef<HTMLDivElement | null>(null)
  const wasHeld = useRef(held)
  useEffect(() => {
    if (wasHeld.current && !held) cards.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
    wasHeld.current = held
  }, [held])
  const hint = held ? t(holders.length === 1 ? 'mvHintCloseOne' : 'mvHintCloseN', { n: String(holders.length) })
    : !chosen ? t('mvHintChoose')
      : stopped.length ? t('compactNeedsMachine', { machine: chosen.name })
        : targetNotReady ? t('pushHintMachineNotReady', { machine: chosen.name, state: storeStateWords(chosen.state, t) })
          : tooLarge ? t('pushHintNoSpace', { machine: chosen.name })
            : undefined
  const from = s.machine && !isHostName(s.machine) ? s.machine : t('mvThisMac')
  const step = (n: number, done: boolean, title: string, chip: ReactNode, body: ReactNode, dim = false) => (
    <section className={css.mvStep} data-step={n} data-dim={dim || undefined} aria-disabled={dim || undefined}>
      <span className={css.mvNum} data-done={done || undefined} aria-hidden="true">{done ? <IconCheckOutlineRegular size={12} /> : n}</span>
      <div className={css.mvBody}>
        <div className={css.mvHead}><h3 className={css.mvTitle}>{title}</h3>{chip}</div>
        {body}
      </div>
    </section>
  )
  const mountsOf = (b: (typeof holders)[number]) => ((b as { mounts?: SandboxMount[] | null }).mounts ?? []).filter((m) => m.project?.startsWith(`${s.name}/`) || (m.project && s.projects.includes(m.project)))
  return (
    <>
      <FormModal open onClose={onClose} t={t} title={push ? t('pushTitle', { store: s.name }) : t('moveTitle', { store: s.name })}
        description={[push ? t('mvSubPush') : t('mvSubMove', { from }), size != null ? bytes(size) : null].filter(Boolean).join(' · ')}
        action={chosen ? t(push ? 'mvPushTo' : 'mvMoveTo', { machine: chosen.name }) : push ? t('push') : t('move')} busyAction={push ? t('busyPushing') : t('busyMoving')} valid={valid} hint={hint} wide
        submit={() => api.call('POST', `/api/stores/${enc(s.name)}/${kind}`, { machine: target }).then(done)}>
        <div className={css.mvSteps}>
          {step(1, !held, t('mvFreeTitle'),
            view ? <span className={css.mvChip} data-tone={held ? 'warning' : 'success'}>{held ? t('mvToClose', { n: String(holders.length) }) : t('mvFree')}</span> : null,
            held ? (
              <>
                <p className={css.mvText}>{t('mvFreeBody')}</p>
                <ul className={css.mvHolders}>
                  {holders.map((b) => (
                    <li key={b.name} className={css.mvHolder} data-holder={b.name}>
                      <span className={css.mvHolderMain}>
                        <strong>{b.name}</strong>
                        <span className={css.mvMuted}>{[b.machine, ...mountsOf(b).map((m) => m.branch ? t('mvWsOn', { ws: m.name, branch: m.branch }) : m.name)].filter(Boolean).join(' · ')}</span>
                      </span>
                      <Button variant="outline" size="sm" onClick={() => setClosing(b.name)} data-close-holder={b.name}>{t('mvCloseSandbox')}</Button>
                    </li>
                  ))}
                </ul>
              </>
            ) : <p className={css.mvText}>{view ? t('mvNothingHolds', { store: s.name }) : t('readingMachines')}</p>)}
          {step(2, !!chosen && !held, t('mvWhereTitle'), null, (
            <>
              <div ref={cards} className={css.mvCards} role="radiogroup" aria-label={t('machine')}>
                {targets.length ? targets.map((m) => {
                  const why = whyNot(m)
                  const mfree = view?.live?.[m.name]?.freeDisk ?? null
                  return (
                    <button key={m.name} type="button" role="radio" aria-checked={target === m.name} disabled={held || !!why} className={css.mvCard}
                      data-checked={target === m.name || undefined} onClick={() => setTarget(m.name)} title={why ?? undefined} data-target={m.name}>
                      <strong>{m.name}</strong>
                      <span className={css.mvMuted}>{why ?? [m.platform, storeStateWords(m.state ?? 'unknown', t), mfree != null ? t('ssFree', { size: bytes(mfree) }) : null].filter(Boolean).join(' · ')}</span>
                    </button>
                  )
                }) : <p className={css.mvText}>{machines.loading && !view ? t('readingMachines') : t('noTargets')}</p>}
              </div>
              {machines.error ? <Refusal error={machines.error} labels={refusalLabels(t)} compact /> : null}
              {chosen && fit?.state === 'full' ? (
                <Notice tone="danger" role="alert">
                  <strong>{t('diskNotEnoughTitle', { machine: chosen.name })}</strong>
                  <span>{t('diskNotEnoughBody', { free: bytes(fit.free), store: s.name, size: bytes(fit.need), short: bytes(fit.shortBy) })}</span>
                </Notice>
              ) : chosen && fit?.state === 'tight' ? (
                <Notice tone="warning">
                  <strong>{t('diskTightTitle', { machine: chosen.name })}</strong>
                  <span>{t('diskTightBody', { free: bytes(fit.free), size: bytes(fit.need) })}</span>
                </Notice>
              ) : null}
              {stopped.length ? (
                <StartFirst names={stopped} start={(m) => startMachine(api, m)} onStarted={() => { machines.reload(); done() }}
                  words={{ stopped: (machine) => t('nsStoppedFirst', { machine }), start: (machine) => t('startMachine', { machine }), refused: (machine) => t('nsStartRefused', { machine }) }} />
              ) : targetNotReady ? (
                <Notice tone="danger" role="alert">{t('notRunning', { machine: chosen!.name, state: storeStateWords(chosen!.state, t) })}</Notice>
              ) : null}
            </>
          ), held)}
          {step(3, false, t('mvWhatTitle'), null, (
            <>
              <p className={css.mvText}>{push || !s.machine || isHostName(s.machine) ? t('mvPathPush', { machine: chosen?.name ?? '…' }) : t('mvPathMove', { machine: chosen?.name ?? '…' })}</p>
              <p className={css.mvMuted}>{t('mvSafe')}</p>
            </>
          ), held || !chosen)}
        </div>
      </FormModal>
      {closing ? (
        <DeleteSandboxDialog name={closing} onClose={() => setClosing(null)}
          onDeleted={() => { setClosing(null); setPoll((n) => n + 1) }} />
      ) : null}
    </>
  )
}

// ---------- Add a Store to a machine ----------

/**
 * A machine's Add Store. A SQLite Store lives on one machine, so adding one
 * here moves it from where it is (the host's place: push, pull or move, as a
 * drop on the machine does); the home also offers a new one. A PostgreSQL
 * Store is on no machine: its tile goes on to Connect a database, where one
 * is connected, or one already connected is set to run here.
 */
function ToMachineDialog({ api, t, view, machine, onClose, done, onDialog }: {
  api: LayerfsApi, t: StorageT, view: StorageView | undefined, machine: string
  onClose: () => void, done: () => void, onDialog?: ((dialog: StorageDialog) => void) | undefined
}): ReactNode {
  const machines = useQuery(() => api.call<MachinesView>('GET', '/api/machines'), [api])
  const liveView = machines.data?.available ? machines.data : null
  const liveMachine = liveView?.machines.find((x) => x.name === machine)
  const viewMachine = view?.machines.find((x) => x.name === machine)
  const m = liveMachine ?? viewMachine
  const supports = (cap: string) =>
    (!viewMachine?.supports || viewMachine.supports.includes(cap)) &&
    (!liveMachine?.supports || liveMachine.supports.includes(cap))
  const noSqlite = !supports('sqlite') ? t('msNoSqlite') : null
  const noPg = !supports('postgresql_sandbox') ? t('msNoPostgresql') : null
  const [chosen, setChosen] = useState('')
  if (!view) return null
  const placeName = (name: string | null) => name ?? ''
  const rows = view.stores
    .filter((s) => s.kind === 'sqlite' && s.machine !== machine)
    .map((s) => ({ s, why: noSqlite ?? (canMove(s) ? null : (storeWaitsFor(s, t) ?? t('storeBusyNow'))) }))
    .sort((a, b) => Number(!!a.why) - Number(!!b.why) || a.s.name.localeCompare(b.s.name))
  const pick = rows.find((r) => r.s.name === chosen && !r.why)
  const free = liveView?.live[machine]?.freeDisk ?? null
  const fit = pick ? diskFit(free, pick.s.size?.bytes ?? null) : null
  const sandboxes = pick ? (liveView?.sandboxes ?? []).filter((b) => sandboxStores(b).includes(pick.s.name) && b.state !== 'gone') : []
  const mState = m?.state ?? 'ready'
  const stopped = !isHostName(machine) && mState === 'stopped' ? [machine] : []
  const targetNotReady = !isHostName(machine) && mState !== 'ready'
  const held = sandboxes.length > 0
  const tooLarge = fit?.state === 'full'
  const crossMachine = !!pick && !isHostName(pick.s.machine) && !isHostName(machine)
  const valid = !!pick && !targetNotReady && !tooLarge && !held
  const hint = held ? t('pushHintHeld')
    : stopped.length ? t('compactNeedsMachine', { machine: placeName(machine) })
      : targetNotReady ? t('pushHintMachineNotReady', { machine: placeName(machine), state: storeStateWords(mState, t) })
        : tooLarge ? t('pushHintNoSpace', { machine: placeName(machine) })
          : noSqlite ?? undefined
  const swap = (next: StorageDialog) => { onClose(); onDialog?.(next) }
  return (
    <FormModal open onClose={onClose} t={t} title={t('addStoreTitle', { machine: placeName(machine) })} icon={<IconPlusOutlineRegular size={16} />}
      description={t('addSqliteBody')} action={t('moveHere')} busyAction={t('busyMoving')} valid={valid} hint={hint}
      busyHint={pick ? t('movingFrom', { store: pick.s.name, from: placeName(pick.s.machine) }) : undefined}
      submit={async () => {
        if (!pick) return
        await api.call('POST', `/api/machines/${enc(machine)}/stores`, { store: pick.s.name })
        done()
      }}>
      {onDialog ? (
        <TileChoice label={t('kindOfStore')} value="sqlite" onChange={(v) => { if (v === 'postgresql') swap({ kind: 'attach', machine }) }}
          options={[
            { value: 'sqlite', label: t('sqlite'), body: t('addSqliteTile'), icon: <StoreGlyph kind="sqlite" />, disabled: noSqlite },
            { value: 'postgresql', label: t('postgresql'), body: t('addPgTile'), icon: <StoreGlyph kind="postgresql" />, disabled: noPg },
          ]} />
      ) : null}
      <div className={css.choiceList} role="radiogroup" aria-label={t('sqlite')}>
        {rows.length ? rows.map(({ s, why }) => (
          <button key={s.name} type="button" role="radio" aria-checked={chosen === s.name} disabled={!!why} className={css.choiceRow}
            data-checked={chosen === s.name || undefined} onClick={() => setChosen(s.name)} title={why ?? undefined}>
            <span className={css.radio} aria-hidden="true" />
            <span className={css.choiceMain}>{s.name}</span>
            <span className={css.choiceMeta}>
              {why ?? [s.size ? bytes(s.size.bytes) : null, t('fromPlace', { place: placeName(s.machine) })].filter(Boolean).join(' · ')}
            </span>
          </button>
        )) : <p className={css.choiceEmpty}>{t('addSqliteNone', { machine: placeName(machine) })}</p>}
      </div>
      {machines.error ? <Refusal error={machines.error} labels={refusalLabels(t)} compact /> : null}
      {pick && fit?.state === 'full' ? (
        <Notice tone="danger" role="alert">
          <strong>{t('diskNotEnoughTitle', { machine: placeName(machine) })}</strong>
          <span>{t('diskNotEnoughBody', { free: bytes(fit.free), store: pick.s.name, size: bytes(fit.need), short: bytes(fit.shortBy) })}</span>
        </Notice>
      ) : pick && fit?.state === 'tight' ? (
        <Notice tone="warning">
          <strong>{t('diskTightTitle', { machine: placeName(machine) })}</strong>
          <span>{t('diskTightBody', { free: bytes(fit.free), size: bytes(fit.need) })}</span>
        </Notice>
      ) : pick && free !== null ? (
        <p className={css.formNote}>{t('freeDisk', { free: bytes(free), machine: placeName(machine), size: bytes(pick.s.size?.bytes ?? null) })}</p>
      ) : pick && !isHostName(machine) && !stopped.length && machines.data ? (
        <p className={css.formNote}>{t('freeUnknown', { machine: placeName(machine) })}</p>
      ) : null}
      {crossMachine ? <p className={css.formNote}>{t('moveBody')}</p> : null}
      {stopped.length ? (
        <StartFirst names={stopped} start={(name) => startMachine(api, name)} onStarted={() => { machines.reload(); done() }}
          words={{ stopped: (name) => t('nsStoppedFirst', { machine: name }), start: (name) => t('startMachine', { machine: name }), refused: (name) => t('nsStartRefused', { machine: name }) }} />
      ) : targetNotReady ? (
        <Notice tone="danger" role="alert">{t('notRunning', { machine: placeName(machine), state: storeStateWords(mState, t) })}</Notice>
      ) : null}
      {held ? (
        <Notice tone="warning">
          <strong>{t('heldNow')}</strong>
          <span>{sandboxes.map((b) => t('heldSandbox', { name: b.name })).join(' · ')}</span>
        </Notice>
      ) : null}
      {onDialog && isHostName(machine) ? (
        <p className={css.formNote}>
          {t('addStoreOrNew')}{' '}
          <button type="button" className={css.textLink} onClick={() => swap({ kind: 'new-store', machine })}>{t('newStore')}</button>
        </p>
      ) : null}
    </FormModal>
  )
}

// ---------- Confirm ----------

/** A destructive confirmation; with `name`, the name is typed to confirm. */
function ConfirmDialog({ t, title, body, action, name, force, plain, steps, onClose, run }: {
  t: StorageT, title: string, body: string, action: string, name?: string | undefined, force?: ConfirmForce | undefined, plain?: boolean | undefined, steps?: string[] | undefined, onClose: () => void, run: (force: boolean) => Promise<unknown>
}): ReactNode {
  return (
    <SharedConfirmDialog
      onClose={onClose}
      title={title}
      body={body}
      action={action}
      name={name}
      force={force}
      plain={plain}
      steps={steps}
      labels={{ cancel: t('cancel'), close: t('close'), typeToConfirm: name ? t('typeToConfirm', { name }) : undefined, refusal: refusalLabels(t) }}
      run={run}
    />
  )
}

