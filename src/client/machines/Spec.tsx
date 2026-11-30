/**
 * The Overview's Details card and danger zone (Overview.tsx): what LayerFS
 * says about one machine — platform, readiness, tool version and what is on
 * it; how its Sandboxes run and reach their files, the worker, PostgreSQL
 * support; where Store calls run, the LayerFS version and the connection —
 * in a grid of groups, then, for a created VM, Remove. The host machine
 * (this computer) shows how its host Workspaces run instead of Sandboxes
 * (Sandboxes too where they are isolated, on Linux) and the machines it can
 * run (`home get --with platforms`). Reads only;
 * nothing here changes the machine except the buttons.
 */
import type { ReactNode } from 'react'
import { IconTrashOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import { Card, DangerButton } from '../ui/index.tsx'
import { useMachinesContext } from './context.tsx'
import type { MachinesKey } from './locale.ts'
import { BUILT_IN, fixAction, fixRemoves, heldWords, inUse, machineState, opWords, supports, unreadableRecord, vmGone, type AvailableView, type MachineInfo, type MachineLive } from './model.ts'
import { pgStoresHere, pgSupportKey } from './notices.ts'
import { useMachineStats } from './MachineStats.tsx'
import { upTime, unitsOf } from './metrics.ts'
import css from './machines.module.css'

export const RUNS_AS: Record<string, MachinesKey> = { docker: 'runsContainers', process: 'runsProcessesNotIsolated', namespaces: 'runsNamespacesCgroup' }
export const KERNEL: Record<string, MachinesKey> = { nfs: 'kernelNfs', fuse: 'kernelFuse' }
const CALLS: Record<string, MachinesKey> = { in_process: 'callsInProcess', worker: 'callsWorker' }
const HOW: Record<string, MachinesKey> = { built_in: 'howBuiltIn', created: 'howCreated' }

/** One fact of the Details grid: a small label above its value. An empty value is a dash. */
/** One label and value of a Details card (— when there is nothing to say). */
export function Item({ label, children, mono, tone, title }: { label: string, children?: ReactNode, mono?: boolean, tone?: 'danger' | 'success' | 'muted' | undefined, title?: string | undefined }): ReactNode {
  const none = children === null || children === undefined || children === '' || children === false
  return (
    <div className={css.dtItem} data-tone={none ? 'muted' : tone}>
      <dt>{label}</dt>
      <dd className={mono && !none ? css.mono : undefined} title={title}>{none ? '—' : children}</dd>
    </div>
  )
}

/** One group of the Details grid, titled. */
/** A titled column of Items in a Details card. */
export function Group({ title, children }: { title: string, children: ReactNode }): ReactNode {
  return (
    <section className={css.dtGroup} aria-label={title}>
      <h4 className={css.dtGroupTitle}>{title}</h4>
      <dl className={css.dtList}>{children}</dl>
    </section>
  )
}

/**
 * The Details card: the machine's facts in three groups (the machine, its
 * Sandboxes, where Store calls run and how it is reached), side by side when
 * there is room. `actions` (Run diagnostics, settings) sit in its head;
 * `onTab` makes the contents line open the Sandboxes and Stores tabs.
 */
export function MachineDetailsCard({ m, live, view, actions }: { m: MachineInfo, live: MachineLive | undefined, view: AvailableView, actions?: ReactNode }): ReactNode {
  const { t, kind, stateWord } = useMachinesContext()
  const p = view.platforms.find((x) => x.platform === m.platform)
  const state = machineState(m, live)
  const worker = useMachineStats(m).read?.stats?.worker ?? null
  const missing = p?.missing ?? []
  // the PostgreSQL Stores that run here, counted as the Stores tab lists them
  const postgresql = pgStoresHere(view, m).length
  const unreadable = unreadableRecord(m)
  const pick = (map: Record<string, MachinesKey>, key: string | null | undefined) => (key ? (map[key] ? t(map[key]) : key) : null)
  // the host (this computer): how its own Workspaces run and Sandboxes only where they are isolated (Linux namespaces);
  // the machines it runs and the platforms it can run are its Overview's Running here card (HostOverview.tsx)
  const host = m.platform === 'host'
  const isolated = m.backend === 'namespaces'
  // the host: one line when SQLite and PostgreSQL calls run in the same place (its own process)
  const sameCalls = host && !!p?.sqlite && p.sqlite === p.postgresql.store_calls
  return (
    <Card className={css.ovDetails} data-machine-details={m.name}>
      <header className={css.columnHead}>
        <h3 className={css.columnTitle}>{t('details')}</h3>
        <span className={css.columnSpacer} />
        {actions}
      </header>
      <div className={css.dtGrid}>
        <Group title={t(host ? 'ovGroupThisComputer' : 'ovGroupMachine')}>
          <Item label={t('platform')} title={p?.description ?? undefined}>{[kind(m.platform), p?.how ? pick(HOW, p.how) : null].filter(Boolean).join(' · ')}</Item>
          {/* an unreadable record names no platform: its readiness is not known, not "not offered" */}
          <Item label={t('readiness')} tone={missing.length || vmGone(m) ? 'danger' : p ? 'success' : undefined} title={unreadable ? m.message ?? undefined : undefined}>
            {unreadable ? t('readinessRecordUnreadable') : vmGone(m) ? t('readinessVmGone') : !p ? t('notListed') : missing.length ? t('missingList', { list: missing.join(', ') }) : t('readyHere')}
          </Item>
          {/* only a tool this platform names (Docker, Lima, WSL); the host has none */}
          {(live?.toolVersion ?? p?.version) ? <Item label={t('tool')} mono>{live?.toolVersion ?? p?.version}</Item> : null}
          {/* why it is down: the state's word, LayerFS's message as its tip; the head's fix is its one action (no prose here) */}
          {unreadable
            ? <Item label={t('downBecause')} tone="danger" title={m.message ?? undefined}>{t('stateUnreadable')}</Item>
            : m.message && m.state !== 'ready' && m.state !== 'stopped' && <Item label={t('downBecause')} tone="danger" title={m.message}>{stateWord(state)}</Item>}
          {/* a live read that failed on a machine that is not down is not a reason it is down (never "Down because: Running", F9) */}
          {!m.message && !unreadable && live?.error && m.state !== 'ready' && m.state !== 'stopped' && <Item label={t('downBecause')} tone="danger" title={live.error.message}>{stateWord(state)}</Item>}
          {state.op && <Item label={t('operation')} mono>{opWords(state.op)}</Item>}
          {/* a fix the page runs is the head's one action; only a line it cannot run stays here to copy */}
          {m.fix && !unreadable && fixAction(m)?.kind === 'copy' && <Item label={t('fix')} mono>{m.fix}</Item>}
        </Group>
        {host && (
          <Group title={t('ovGroupHostWs')}>
            <Item label={t('hwRunAs')}>{t('hwRunAsYou')}</Item>
            {p?.route && <Item label={t('filesOver')}>{p.route === 'fuse' ? t('hwFuse') : pick(KERNEL, p.route)}</Item>}
            {/* idle end and writeback on one line: both say how a Workspace's daemon behaves */}
            <Item label={t('hwIdle')}>
              {p?.route ? t('hwIdleAndWriteback', { idle: t('hwIdleValue'), writeback: t(p.route === 'nfs' ? 'hwWritebackNoShort' : 'hwWritebackOptInShort') }) : t('hwIdleValue')}
            </Item>
          </Group>
        )}
        {(!host || isolated) && (
          <Group title={t('sandboxes')}>
            <Item label={t('ovSandboxesRun')}>{pick(RUNS_AS, m.backend) ?? t('runsUnknown')}</Item>
            {p?.route && <Item label={t('filesOver')}>{pick(KERNEL, p.route)}</Item>}
            {worker && (
              <Item label={t('worker')}>
                {[worker.version ? t('workerVersion', { version: worker.version }) : null, worker.startedAt != null ? t('mxUpFor', { time: upTime(worker.startedAt, Date.now(), unitsOf(t)) }) : null].filter(Boolean).join(' · ') || null}
              </Item>
            )}
            <Item label={t('pgSandboxes')} tone={supports(m, 'postgresql_sandbox') === false ? 'muted' : undefined}>
              {supports(m, 'postgresql_sandbox')
                ? t(pgSupportKey(postgresql), { n: String(postgresql) })
                : supports(m, 'postgresql_sandbox') === false ? t('no') : t('notSaid')}
            </Item>
          </Group>
        )}
        <Group title={t(host ? 'ovGroupStoreCalls' : 'ovGroupCalls')}>
          {sameCalls ? <Item label={t('storeCallsIn')}>{pick(CALLS, p!.sqlite)}</Item> : (
            <>
              {p?.sqlite && <Item label={t('sqliteCallsIn')}>{pick(CALLS, p.sqlite)}</Item>}
              {p?.postgresql.store_calls && <Item label={t('pgCallsIn')}>{pick(CALLS, p.postgresql.store_calls)}</Item>}
            </>
          )}
          <Item label={t('layerfs')} mono>{view.layerfs}</Item>
          {m.docker && <Item label={t('dockerSocket')} mono>{m.docker}</Item>}
          {m.wsl && <Item label={t('wslDistribution')}>{m.wsl}</Item>}
        </Group>
      </div>
    </Card>
  )
}

/** A created VM's Remove, refused while something holds the machine; a built-in has one only when LayerFS's fix removes its record. */
export function DangerZone({ m, pending, onRemove }: { m: MachineInfo, pending: string | null, onRemove: () => void }): ReactNode {
  const { t, tw } = useMachinesContext()
  // a built-in has none, unless LayerFS's own fix removes its record (`machine remove <m>`: LayerFS decides, U8)
  // (or LayerFS's chain: its Stores, then its record; the guided Remove removes them in that order)
  const recordOnly = fixRemoves(m)
  if (BUILT_IN.has(m.platform) && !recordOnly) return null
  const held = recordOnly ? null : inUse(m)
  // LayerFS refuses to remove a machine whose record it cannot read (Failed): off, with the reason the list row's menu gives
  const unreadable = unreadableRecord(m)
  const why = unreadable ? t('recordUnreadableNoRemove') : held ? tw(heldWords(held)) : null
  return (
    <Card tone="danger" className={css.zone}>
      <span className={css.zoneText}>
        <span className={css.zoneTitle}>{t('dangerZone')}</span>
        {why && <span className={css.muted} data-remove-off={unreadable ? 'unreadable' : 'held'}>{why}</span>}
      </span>
      <DangerButton appearance="outline" size="sm" icon={<IconTrashOutlineRegular size={13} />} disabled={!!why || pending !== null}
        title={why ?? undefined} onClick={onRemove}>
        {t('removeNamed', { name: m.name })}
      </DangerButton>
    </Card>
  )
}
