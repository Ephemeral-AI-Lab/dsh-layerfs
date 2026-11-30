/**
 * The host machine's Overview parts (this computer, Overview.tsx): what runs
 * here, which the Details card no longer lists.
 *
 * - `HostEnvRead` reads the built-in `host` environment (sandbox get host,
 *   with its activity) once LayerFS lists it, and hands the answer to the
 *   page; without the environment the answer is null (nothing mounted yet).
 * - `RunningHereCard`, two halves:
 *   - the host Workspaces: each one's name, project, uncommitted files and
 *     whether its Store daemon runs, a note when a daemon has ended, and
 *     "Open the host Sandbox" (the environment's own page);
 *   - the machines it runs: every machine but the host, with its state, kind,
 *     memory and Sandboxes, then each platform here that creates machines and
 *     has none yet ("Can run here · none created", or what it still needs).
 *   Its head has Mount a Workspace… and New machine.
 */
import { useMemo, useState, type ReactNode } from 'react'
import { Button, IconPlusOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import { Card, LinkButton } from '../ui/index.tsx'
import { useMachinesContext } from './context.tsx'
import { hostEnvironment } from './HostTabs.tsx'
import { MachineGlyph } from './icons.tsx'
import {
  HOST_ENVIRONMENT, VM_KINDS, gib, projectRef, sandboxesOn, workspaceName,
  type AvailableView, type MachineInfo, type SandboxActivity, type SandboxInfo,
} from './model.ts'
import { MachineStateChip } from './parts.tsx'
import { daemonState, wsChangeCount, wsRuns } from './SandboxOverview.tsx'
import { useSandboxActivity, useSandboxRead } from './Sandboxes.tsx'
import { MountWorkspaceDialog } from './SandboxTerminals.tsx'
import { orderWorkspaces } from './terminal.ts'
import css from './machines.module.css'

/** The host environment as the Overview reads it: null while LayerFS lists none (nothing mounted yet). */
export interface HostEnv {
  info: SandboxInfo | null
  activity: SandboxActivity | undefined
  loading: boolean
  reload: () => void
}

const NO_ENV: HostEnv = { info: null, activity: undefined, loading: false, reload: () => {} }

/** Reads the `host` environment while LayerFS lists it, and draws `children` with the answer. */
export function HostEnvRead({ m, view, children }: { m: MachineInfo, view: AvailableView, children: (env: HostEnv) => ReactNode }): ReactNode {
  const env = hostEnvironment(view, m)
  return env ? <EnvRead state={env.state} count={env.workspaces}>{children}</EnvRead> : <>{children(NO_ENV)}</>
}

function EnvRead({ state, count, children }: { state: string | undefined, count: number | null, children: (env: HostEnv) => ReactNode }): ReactNode {
  const read = useSandboxRead(HOST_ENVIRONMENT, state, count)
  const activity = useSandboxActivity(read.data?.workspaces.length ? [HOST_ENVIRONMENT] : [])
  return <>{children({ info: read.data, activity: activity.data?.[HOST_ENVIRONMENT], loading: read.loading && !read.data, reload: read.reload })}</>
}

/** What a host Workspace column and the card count: Workspaces, the busy ones, uncommitted files, daemons. */
export function hostFigures(env: HostEnv) {
  const workspaces = env.info ? orderWorkspaces(env.info.workspaces) : []
  const busy = workspaces.filter((ws) => wsRuns(ws, env.activity).length > 0)
  const changes = workspaces.map((ws) => wsChangeCount(ws, env.activity))
  const known = changes.every((n) => n != null)
  const uncommitted = changes.reduce<number>((sum, n) => sum + (n ?? 0), 0)
  const daemons = env.info?.daemons ?? []
  const running = daemons.filter((d) => daemonState(d) === 'running').length
  return { workspaces, busy, known, uncommitted, daemons, running }
}

export function RunningHereCard({ m, view, env, onNewMachine }: { m: MachineInfo, view: AvailableView, env: HostEnv, onNewMachine: () => void }): ReactNode {
  const { t, kind, go, reload } = useMachinesContext()
  const [mounting, setMounting] = useState(false)
  const { workspaces, daemons } = hostFigures(env)
  const hostMode = view.features?.hostMode === true
  // before LayerFS lists the environment the form mounts into it all the same (`workspace mount … --host` makes it)
  const mountInfo = useMemo<SandboxInfo>(() => env.info ?? ({ id: HOST_ENVIRONMENT, name: HOST_ENVIRONMENT, state: 'ready', image: null, machine: m.name, workspaces: [] }), [env.info, m.name])
  const machines = view.machines.filter((x) => x.name !== m.name && x.platform !== 'host')
  // platforms here that create machines and have none yet
  const idle = view.platforms.filter((p) => (VM_KINDS as readonly string[]).includes(p.platform) && p.how === 'created' && !machines.some((x) => x.platform === p.platform))
  const daemonOf = (store: string | null) => (store ? daemons.find((d) => d.store === store) : undefined)
  const ended = daemons.filter((d) => daemonState(d) === 'ended').map((d) => d.store)
  return (
    <Card className={css.ovUsage} data-running-here={m.name}>
      <header className={css.ovUsageHead}>
        <h3 className={css.columnTitle}>{t('hoRunningHere')}</h3>
        <span className={css.sbovHint}>{t('hoRunningHereHint')}</span>
        <span className={css.columnSpacer} />
        {hostMode && (
          <Button variant="outline" size="sm" icon={<IconPlusOutlineRegular size={13} />} onClick={() => setMounting(true)} data-host-overview-mount>{t('hoMountWorkspace')}</Button>
        )}
        <Button variant="outline" size="sm" icon={<IconPlusOutlineRegular size={13} />} onClick={onNewMachine} data-host-overview-new-machine>{t('newMachine')}</Button>
      </header>
      <div className={css.hoHalves}>
        <section className={css.hoHalf} data-running-workspaces aria-label={t('ovGroupHostWs')}>
          <div className={css.hoHalfHead}>
            <span>{t('ovGroupHostWs')}</span>
            <span className={css.columnCount}>{env.info ? workspaces.length : ''}</span>
            <span className={css.columnSpacer} />
            {env.info && <span data-open-host-sandbox><LinkButton onClick={() => go({ kind: 'sandbox', machine: m.name, name: HOST_ENVIRONMENT })}>{t('hoOpenHostSandbox')}</LinkButton></span>}
          </div>
          {workspaces.length ? workspaces.map((ws) => {
            const ref = ws.project ? projectRef(ws.project) : null
            const d = daemonOf(ref?.store ?? null)
            const state = d ? daemonState(d) : null
            const n = wsChangeCount(ws, env.activity)
            return (
              <div key={ws.ws} className={css.hoRow} data-host-ws={workspaceName(ws)}>
                <span className={css.mono} title={workspaceName(ws)}>{workspaceName(ws)}</span>
                <span className={css.sbovMuted} title={ws.project ?? undefined}>{ref ? ref.name : '—'}</span>
                <span className={css.sbovMuted}>{n == null ? '—' : n > 0 ? t('hoUncommittedN', { n: n.toLocaleString() }) : t('hoClean')}</span>
                <span className={css.sbovDaemonState} data-state={state ?? 'ended'} data-ws-daemon={state ?? 'none'}>
                  <i aria-hidden="true" />{t(state === 'running' ? 'hoDaemonRuns' : state === 'starting' ? 'sbovDaemonStarting' : 'hoNoDaemon')}
                </span>
              </div>
            )
          }) : (
            <p className={css.hoEmpty}>{env.loading ? t('hoReading') : hostMode ? t('hoNoWorkspaces') : t('hwNoHostMode')}</p>
          )}
          {ended.length > 0 && <p className={css.hoNote} data-daemons-ended>{t(ended.length === 1 ? 'hoDaemonEndedOne' : 'hoDaemonEnded', { stores: ended.join(t('tipJoinNames')) })}</p>}
        </section>
        <section className={css.hoHalf} data-running-machines aria-label={t('hoMachinesItRuns')}>
          <div className={css.hoHalfHead}>
            <span>{t('hoMachinesItRuns')}</span>
            <span className={css.columnCount}>{machines.length}</span>
          </div>
          {machines.map((x) => {
            const count = sandboxesOn(view, x).length
            return (
              <div key={x.name} className={css.hoRow} data-host-machine={x.name}>
                <span className={css.hoName}>
                  <MachineGlyph platform={x.platform} size={14} />
                  <LinkButton onClick={() => go({ kind: 'machine', name: x.name })}>{x.name}</LinkButton>
                </span>
                <span><MachineStateChip m={x} live={view.live[x.name]} pending={null} dot /></span>
                <span className={css.sbovMuted}>{[kind(x.platform), x.memory != null ? gib(x.memory) : null].filter(Boolean).join(' · ')}</span>
                <span className={css.sbovMuted}>{t(count === 1 ? 'mSandboxesOne' : 'mSandboxes', { n: String(count) })}</span>
              </div>
            )
          })}
          {idle.map((p) => (
            <div key={p.platform} className={css.hoRow} data-host-platform={p.platform} data-ready={p.ready ? '' : undefined}>
              <span className={css.hoName}><MachineGlyph platform={p.platform} size={14} /><span className={css.sbovMuted}>{kind(p.platform)}</span></span>
              <span className={css.hoSpan} title={p.description}>
                {p.ready && !p.missing.length ? t('hoCanRunNone') : t('canRunNeeds', { list: p.missing.join(', ') || '—' })}
              </span>
            </div>
          ))}
          {!machines.length && !idle.length && <p className={css.hoEmpty}>{t('hmEmptyTitle')}</p>}
        </section>
      </div>
      {mounting && (
        <MountWorkspaceDialog
          info={mountInfo}
          taken={workspaces.map((w) => w.name ?? '').filter(Boolean)}
          onClose={() => setMounting(false)}
          onMounted={() => { setMounting(false); env.reload(); reload() }}
        />
      )}
    </Card>
  )
}
