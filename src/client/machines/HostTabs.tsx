/**
 * The host machine's own tabs (this computer, MachineDetail.tsx): its
 * Workspaces (host mode: the built-in `host` environment, whose Workspaces
 * are mounted straight on this computer and run as you), its Logs (the host
 * daemons' log, `sandbox log host`, once that environment exists) and its
 * Machines (the VMs and containers it runs: the machines table without the
 * host). The host worker's own log (`<home>/log/worker.log`) has no LayerFS
 * call: `machine log` refuses the host, and `machine files` refuses a log.
 */
import { useMemo, useState, type ReactNode } from 'react'
import { Button, IconPlusOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import { Board } from './Board.tsx'
import { useMachinesContext } from './context.tsx'
import type { View } from './context.tsx'
import { MachinesGlyph, MountGlyph } from './icons.tsx'
import { LogPane } from './LogPane.tsx'
import { HOST_ENVIRONMENT, type AvailableView, type MachineInfo, type SandboxInfo } from './model.ts'
import { useSandboxRead } from './Sandboxes.tsx'
import { NewWorkspace, SandboxTerminals } from './SandboxTerminals.tsx'
import { MachineEmpty } from './states.tsx'
import css from './machines.module.css'

/** The host's built-in environment as the Sandbox list has it, once LayerFS lists it (records layout 4), else undefined. */
export function hostEnvironment(view: AvailableView, m: MachineInfo) {
  return view.sandboxes.find((b) => b.name === HOST_ENVIRONMENT && (b.machine == null || b.machine === m.name))
}

/** The Workspaces tab: the `host` environment's Workspaces in the Workspaces IDE, or what to do while there are none. */
export function HostWorkspaces({ m, view, host, onOpenFiles }: { m: MachineInfo, view: AvailableView, host: string, onOpenFiles?: (() => void) | undefined }): ReactNode {
  const env = hostEnvironment(view, m)
  if (env) return <HostEnvironment workspaces={env.workspaces} state={env.state} onOpenFiles={onOpenFiles} />
  return <HostWorkspacesEmpty m={m} host={host} hostMode={view.features?.hostMode === true} />
}

/** No host Workspace yet: Mount here opens the New workspace form for the `host` environment (`workspace mount … --host`), which LayerFS makes on the first mount. */
function HostWorkspacesEmpty({ m, host, hostMode }: { m: MachineInfo, host: string, hostMode: boolean }): ReactNode {
  const { t, reload } = useMachinesContext()
  const [mounting, setMounting] = useState(false)
  // the environment as the form needs it before LayerFS lists it: this machine, nothing mounted yet
  const info = useMemo<SandboxInfo>(() => ({ id: HOST_ENVIRONMENT, name: HOST_ENVIRONMENT, state: 'ready', image: null, machine: m.name, workspaces: [] }), [m.name])
  if (hostMode && mounting) {
    return (
      <div className={css.hostMount} data-host-workspaces="mount">
        <NewWorkspace info={info} taken={[]} onCancel={() => setMounting(false)} onMounted={() => { setMounting(false); reload() }} />
      </div>
    )
  }
  return (
    <MachineEmpty icon={<MountGlyph size={22} />} title={t('hwEmptyTitle', { host })}
      body={hostMode ? t('hwEmptyBody') : t('hwNoHostMode')} data-host-workspaces={hostMode ? 'empty' : 'no-host-mode'}
      action={hostMode ? <Button variant="primary" size="sm" icon={<IconPlusOutlineRegular size={13} />} onClick={() => setMounting(true)} data-host-mount>{t('hwMountHere')}</Button> : undefined} />
  )
}

function HostEnvironment({ workspaces, state, onOpenFiles }: { workspaces: number | null, state: string | undefined, onOpenFiles?: (() => void) | undefined }): ReactNode {
  const detail = useSandboxRead(HOST_ENVIRONMENT, state, workspaces)
  return <div data-host-workspaces="environment"><SandboxTerminals info={detail.data} onChanged={detail.reload} onOpenFiles={onOpenFiles} /></div>
}

/** The Logs tab (shown while the `host` environment exists): its daemons' log. */
export function HostLogs({ m }: { m: MachineInfo }): ReactNode {
  const { t } = useMachinesContext()
  return <LogPane kind="sandbox" name={HOST_ENVIRONMENT} label={t('hostDaemonLogOf', { name: m.name })} />
}

/** The Machines tab: every machine but the host, as the machines table draws them. */
export function HostMachines({ m, go, onAddStore, newMachine }: { m: MachineInfo, go: (view: View) => void, onAddStore?: ((machine: string) => void) | undefined, newMachine?: ReactNode }): ReactNode {
  const { t } = useMachinesContext()
  const only = useMemo(() => (x: MachineInfo) => x.name !== m.name && x.platform !== 'host', [m.name])
  return (
    <Board go={go} onAddStore={onAddStore} only={only}
      empty={<MachineEmpty icon={<MachinesGlyph size={22} />} title={t('hmEmptyTitle')} body={t('hmEmptyBody')} action={newMachine} data-host-machines="empty" />} />
  )
}
