/**
 * The Store pieces the explorer and the Store page share: where a Store is,
 * the Store menu, the words under its name and why it needs you now.
 */
import { useContext, type ReactNode } from 'react'
import { Button, MenuItemButton } from '@deepseek-ai/dsh-client-ui-primitives'
import { ago, bytes } from '../files/format.ts'
import type { Translate } from '../files/types.ts'
import { FixAction, FixContext, LinkButton, MoreMenu, resolveFix, usePressGuard } from '../ui/index.tsx'
import type { StorageT } from './locale.ts'
import { blockedWords, brokenBlock, brokenWords, canMove, canUpgrade, compactWaitsFor, inHome, stoppedBlock, storeMachineStopped, storeStateWords, storeTip, storeWaitsFor } from './model.ts'
export { brokenBlock, stoppedBlock }
import { useMachinesMaybe } from '../machines/context.tsx'
import type { MachineInfo } from '../machines/model.ts'
import { refusalLabels } from './parts.tsx'
import type { PgCheck, StorageJob, StoreRow } from './types.ts'
import css from './Storage.module.css'

export interface StoreActions {
  push: () => void
  pull: () => void
  move: () => void
  /** Confirm, then compact the Store. */
  compact: () => void
  /** The Upgrade dialog (old and new formats, one Upgrade button); absent when the runtime has no store.upgrade (#804). The menu offers it only for a Store whose format names it. */
  upgrade?: (() => void) | undefined
  /** Cancel a running upgrade; its CLI's reply decides how it ends. */
  stopJob?: ((job: StorageJob) => Promise<unknown>) | undefined
  /** Check an upgrade whose outcome is unknown: the Store's format, read fresh. */
  checkJob?: ((job: StorageJob) => Promise<unknown>) | undefined
  remove: () => void
  disconnect: () => void
  start: () => void
  addProject: () => void
  retry: (job: StorageJob) => void
  dismiss: (job: StorageJob) => void
  openMachine: (name: string) => void
  /** Starts a machine (a stopped machine attached to a PostgreSQL Store). */
  startMachine: (name: string) => void
  /** PostgreSQL: edit the Store's saved connection (address, user, password). */
  editConnection: () => void
  /** PostgreSQL: check from the host, then every attached machine; LayerFS records what it saw. Null when it was refused (the page shows why). */
  check: () => Promise<PgCheck | null>
  /** PostgreSQL: the attach picker (machines not attached yet, by provider). */
  attach: () => void
  /** PostgreSQL: detach a machine (refused while a Sandbox of the Store runs there). */
  detach: (machine: string) => void
  /** SQLite: the Back up dialog (on a bucket; `fresh` when the link's file can't be written over), or Connect a bucket first when none is. */
  backupTo?: ((bucket?: string, fresh?: boolean) => void) | undefined
  /** SQLite: confirm, then replace the Store with a bucket's copy. */
  restore?: ((bucket: string, file: string) => void) | undefined
  /** SQLite, both sides changed: a new file in the bucket, or the copy as a new Store. */
  keepBoth?: ((bucket: string, file: string) => void) | undefined
  /** Connect a bucket, then back up to it. */
  connectBucket?: (() => void) | undefined
  /** Read the storage view again (a bucket listing answered). */
  reload?: (() => void) | undefined
}

/** Where a Store is: its machine (the host machine too; opens it on Machines), or its PostgreSQL server. */
export function Location({ store: s, t, onMachine }: { store: StoreRow, t: StorageT, onMachine: (name: string) => void }): ReactNode {
  if (s.kind === 'postgresql') return <span className={css.mono} title={s.postgresql?.target ?? undefined}>{s.postgresql?.target ?? t('postgresql')}</span>
  return <LinkButton onClick={() => s.machine && onMachine(s.machine)}>{s.machine ?? '?'}</LinkButton>
}

/**
 * A Store's ⋯ menu: every Store-wide action. A PostgreSQL Store's: Check
 * (the host, then its attached machines), Edit connection…, Attach a
 * machine…, and Disconnect.
 */
export function StoreMenu({ store: s, on, t, runningJob, onOpen, withMove }: {
  store: StoreRow, on: StoreActions, t: StorageT, machine?: string | undefined, runningJob?: boolean | undefined
  /** Home › Stores rows: Open (the Store page) first. */
  onOpen?: (() => void) | undefined
  /** The Store page: Move to… (once a button of its head) first. */
  withMove?: boolean | undefined
}): ReactNode {
  const pg = s.kind === 'postgresql'
  const storeBlocked = storeWaitsFor(s, t, !!runningJob)
  // LayerFS compacts a Store where it lives (a machine's sqlite Store on its worker); the 2.0 state alone decides
  const compactBlocked = compactWaitsFor(s, t, !!runningJob)
  return (
    <MoreMenu label={t('storeActions', { name: s.name })}>
      {(close) => {
        const run = (fn: () => void) => () => { close(); fn() }
        const compact = <MenuItemButton disabled={compactBlocked !== null} disabledReason={compactBlocked ?? undefined} onSelect={run(on.compact)}>{t('compactStore')}</MenuItemButton>
        // an older-format Store (#804): offered when its format or fix names store upgrade, never while a job holds it
        const upgradeBlocked = runningJob || s.job ? t('storeNeedsOpFinish') : s.adding ? t('storeAddingWait', { name: s.adding }) : null
        // removing waits for the Store's job, or the project being added, to end
        const removeBlocked = upgradeBlocked
        const upgrade = on.upgrade && canUpgrade(s, { upgrade: true }) ? <MenuItemButton disabled={upgradeBlocked !== null} disabledReason={upgradeBlocked ?? undefined} onSelect={run(on.upgrade)}>{t('upgradeStore')}</MenuItemButton> : null
        const open = onOpen ? <MenuItemButton onSelect={run(onOpen)}>{t('openStore', { name: s.name })}</MenuItemButton> : null
        return pg ? (
          <>
            {open}
            <MenuItemButton onSelect={run(() => { void on.check() })}>{t('pgCheck')}</MenuItemButton>
            <MenuItemButton onSelect={run(on.editConnection)}>{t('pgEditConnectionShort')}</MenuItemButton>
            <MenuItemButton onSelect={run(on.attach)}>{t('rowAttachMachineMenu')}</MenuItemButton>
            {upgrade}
            {compact}
            <MenuItemButton danger separatorBefore disabled={removeBlocked !== null} disabledReason={removeBlocked ?? undefined} onSelect={run(on.disconnect)}>{t('disconnect')}</MenuItemButton>
          </>
        ) : (
          <>
            {open}
            {/* on this computer: Move to… on the Store page, Push to elsewhere; the same move, offered once */}
            {inHome(s)
              ? withMove
                ? <MenuItemButton disabled={!canMove(s) || !!runningJob || !!s.adding} disabledReason={storeBlocked ?? undefined} onSelect={run(on.move)} data-store-move>{t('ssMoveTo')}</MenuItemButton>
                : <MenuItemButton disabled={storeBlocked !== null} disabledReason={storeBlocked ?? undefined} onSelect={run(on.push)}>{t('pushTo')}</MenuItemButton>
              : (
                <>
                  <MenuItemButton disabled={storeBlocked !== null} disabledReason={storeBlocked ?? undefined} onSelect={run(on.pull)}>{t('pullHome')}</MenuItemButton>
                  <MenuItemButton disabled={storeBlocked !== null} disabledReason={storeBlocked ?? undefined} onSelect={run(on.move)}>{t('moveTo')}</MenuItemButton>
                </>
              )}
            {on.backupTo ? <MenuItemButton disabled={storeBlocked !== null} disabledReason={storeBlocked ?? undefined} onSelect={run(() => on.backupTo!())} data-store-menu-backup>{t('bkBackUpTo')}</MenuItemButton> : null}
            {upgrade}
            {compact}
            <MenuItemButton danger separatorBefore disabled={removeBlocked !== null} disabledReason={removeBlocked ?? undefined} onSelect={run(on.remove)}>{t('remove')}</MenuItemButton>
          </>
        )
      }}
    </MoreMenu>
  )
}

/** The words under a Store's name: family · place · size. */
export function StoreSub({ store: s, t, now, onMachine }: { store: StoreRow, t: StorageT, now: number, onMachine: (name: string) => void }): ReactNode {
  const pg = s.kind === 'postgresql'
  return (
    <span className={css.cardSub}>
      <span>{pg ? t('postgresql') : t('sqlite')}</span>
      <span className={css.dotSep} aria-hidden="true">·</span>
      <Location store={s} t={t} onMachine={onMachine} />
      {!pg ? (
        <>
          <span className={css.dotSep} aria-hidden="true">·</span>
          <span>{s.size ? (s.size.stale && s.size.seen ? `${bytes(s.size.bytes)} (${t('rowLastRead', { when: ago(s.size.seen, now, t as Translate) })})` : bytes(s.size.bytes)) : t('sizeUnavailable')}</span>
        </>
      ) : null}
    </span>
  )
}

/** Why a Store needs you now (compact, for Store cards): its state word and reason (the fix is the one action beside it). */
export function storeNotice(s: StoreRow, machineState: string | null | undefined, t: StorageT): string | null {
  if (s.state === 'broken') return brokenWords(s, t)
  if (stoppedBlock(s) && s.blockedBy?.machine) return t('cardMachineStopped', { machine: s.blockedBy.machine })
  if (s.state === 'blocked' && s.blockedBy?.machine) return blockedWords(s.blockedBy, t)
  if (s.state === 'broken' || s.state === 'blocked' || s.state === 'unknown') return storeStateWords(s.state, t, s.reason ?? s.blockedBy?.reason)
  if (s.kind === 'sqlite' && machineState === 'stopped') return t('cardMachineStopped', { machine: s.machine ?? '?' })
  return null
}

/** Store page banner copy: gives a clear sentence when the machine is stopped, otherwise the standard notice. */
export function storePageNotice(s: StoreRow, machineState: string | null | undefined, t: StorageT): string | null {
  if (storeMachineStopped(s, machineState)) {
    return t('storeStoppedNotice', { machine: s.blockedBy?.machine ?? s.machine ?? '?' })
  }
  return storeNotice(s, machineState, t)
}

/**
 * A broken Store's one action: its `fix` line where Center can run it
 * ({@link FixContext}): Compact for an unknown outcome, Edit connection… for
 * a PostgreSQL Store whose connection needs changing, and so on. Null when
 * the line stays a tip.
 */
export function StoreFixAction({ store: s, t }: { store: Pick<StoreRow, 'state' | 'fix'>, t: StorageT }): ReactNode {
  const fixes = useContext(FixContext)
  // a broken Store's fix, or a blocked one's (`layerfs machine start M` for a stopped machine: R2-2)
  const resolved = fixes && (s.state === 'broken' || s.state === 'blocked') ? resolveFix(fixes, s.fix) : null
  return resolved?.fix && fixes ? <FixAction line={resolved.line} fix={resolved.fix} runner={fixes} labels={refusalLabels(t)} /> : null
}

/** That machine's record from the Machines read, where the page has one. */
function useBlockingMachine(s: Pick<StoreRow, 'state' | 'blockedBy'>): MachineInfo | null {
  const mc = useMachinesMaybe()
  const name = brokenBlock(s)
  // the context is there or not for the whole life of a page part, so the hook is called the same way each render
  const m = mc ? mc.useMachines((snapshot) => (snapshot.data?.available && name ? snapshot.data.machines.find((x) => x.name === name) ?? null : null)) : null
  return m ?? null
}

/** A Store's status tip: LayerFS's sentence for the Store; for one blocked by a broken machine, that machine's sentence (else its reason). */
export function useStoreTip(s: StoreRow, t: StorageT): string | undefined {
  const m = useBlockingMachine(s)
  if (stoppedBlock(s) && s.blockedBy?.machine && !s.message) return t('waitingOnMachineTip', { machine: s.blockedBy.machine, store: s.name })
  if (!brokenBlock(s)) return storeTip(s, t)
  return m?.message ?? m?.fix ?? s.blockedBy?.reason ?? undefined
}

/**
 * A Store's one action on its status line: a broken Store's own fix; a Store
 * blocked by a broken machine, that machine's fix where Center runs it
 * (Remove record, Run doctor…), else Repair <m>, which opens the machine.
 * Never the raw reason.
 */
export function StoreAction({ store: s, t, onStart, machineState }: { store: StoreRow, t: StorageT, /** The Store's own Start <machine> (its card's actions). */ onStart?: (() => void) | undefined, machineState?: string | null | undefined }): ReactNode {
  const m = useBlockingMachine(s)
  const machine = brokenBlock(s)
  if (s.state === 'broken') return <StoreFixAction store={s} t={t} />
  if (machine) return <MachineRepair machine={machine} record={m} t={t} />
  // waiting on a stopped machine with no fix from LayerFS: Start <m>, the machines page's own guarded start (K FAIL 1)
  if (storeMachineStopped(s, machineState) && !s.fix && (s.blockedBy?.machine ?? s.machine) && onStart) {
    return <MachineStartAction machine={s.blockedBy?.machine ?? s.machine ?? ''} t={t} onStart={onStart} />
  }
  return s.state === 'blocked' ? <StoreFixAction store={s} t={t} /> : null
}

/**
 * Start <m> for a Store waiting on it: the Store's own start (StoreActions.start,
 * the Store page's existing "Start <machine>"), named by its machine, behind the
 * press guard (the same settle as the power controls): a stray click on a
 * control that just appeared starts nothing.
 */
export function MachineStartAction({ machine, t, onStart }: { machine: string, t: StorageT, onStart: () => void }): ReactNode {
  const guard = usePressGuard(`start:${machine}`)
  return (
    <Button size="sm" variant="outline" disabled={guard.settling} aria-disabled={guard.settling || undefined} aria-label={t('startMachineNamed', { machine })} data-start-machine={machine}
      onClick={guard((e) => { e.stopPropagation(); onStart() })}>
      {t('startMachineNamed', { machine })}
    </Button>
  )
}

/** A broken machine's one action for what waits on it: its fix, else Repair <m> (its page). */
export function MachineRepair({ machine, record, t }: { machine: string, record: Pick<MachineInfo, 'fix' | 'message'> | null | undefined, t: StorageT }): ReactNode {
  const fixes = useContext(FixContext)
  const mc = useMachinesMaybe()
  const resolved = resolveFix(fixes, record?.fix)
  if (resolved?.fix && fixes) return <FixAction line={resolved.line} fix={resolved.fix} runner={fixes} labels={refusalLabels(t)} />
  return mc ? (
    <Button size="sm" variant="outline" title={record?.message ?? record?.fix ?? undefined} data-repair={machine}
      onClick={(e) => { e.stopPropagation(); mc.openStorageTab(`machine:${machine}`) }}>
      {t('repairMachine', { machine })}
    </Button>
  ) : null
}
