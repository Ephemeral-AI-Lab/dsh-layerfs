/**
 * A mounted Workspace as the Sandbox page draws it (TerminalPane, ide layout):
 * its Terminal (the agents' commands beside the ones typed there), Changes,
 * Files and Commit, read as the machine page reads it (its Sandbox's
 * `sandbox get`). Shared by the project page's Workspaces tab and a
 * conversation's (MountsView's `renderPane`).
 */
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { Button, MenuItemButton } from '@deepseek-ai/dsh-client-ui-primitives'
import { enc, type LayerfsApi } from '../api.ts'
import { openStorage } from '../projects/navigation.ts'
import { ConfirmDialog, LoadError, Loading, uiCss } from '../ui/index.tsx'
import { parseDshCaller } from '../../shared/logs.ts'
import { ownMount } from '../views/mount-choice.ts'
import type { MountedWorkspace, MountPlace } from '../views/model.ts'
import { useMachinesContext } from './context.tsx'
import type { WorkspaceInfo } from './model.ts'
import { useSandboxRead } from './Sandboxes.tsx'
import { openWorkspaceAt, useUsageTracks } from './SandboxTerminals.tsx'
import { TerminalPane } from './TerminalPane.tsx'
import { MachineEmpty } from './states.tsx'
import css from './terminal.module.css'

const NO_WORKSPACES: readonly WorkspaceInfo[] = []
const READY = new Set(['ready', 'running', 'active'])

/**
 * What the Workspaces list shares with its pane (MountsView provides it): a
 * session Branch's name in words (its chat's title), and where the pane hands
 * back the Sandbox read it already made, so the list shows each Workspace's
 * uncommitted count without reading anything more.
 */
export interface PaneShare {
  branchName?: ((branch: string) => string | undefined) | undefined
  report?: ((sandbox: string, workspaces: readonly WorkspaceInfo[]) => void) | undefined
  /** The pane's uncommitted count for a Workspace whose Sandbox read does not report one. */
  reportCount?: ((ws: string, n: number) => void) | undefined
  /** In a split: take this Workspace's view away (it stays mounted). */
  hide?: (() => void) | undefined
  /** The pane unmounted Workspace `ws`: the list chooses the next one (the person's own, or none). */
  unmounted?: ((ws: string) => void) | undefined
  /** This conversation's agents (session ids): Workspaces they mounted are the person's own, as the app's are. */
  mine?: ReadonlySet<string> | undefined
}
export const PaneShareContext = createContext<PaneShare>({})

/**
 * The chosen Workspace in the Workspace terminal, read as the machine page
 * reads it (its Sandbox's `sandbox get`, kept fresh the same way).
 */
export function WorkspacePane({ api, ws, place, agentName, onChanged, onMachinePage }: {
  api: LayerfsApi
  ws: MountedWorkspace
  place: MountPlace
  agentName: (id: string) => string
  onChanged: () => void
  /** The page is already the Workspace's machine page: no "Open on machine page" (it only chose the same Workspace again). */
  onMachinePage?: boolean
}): ReactNode {
  const { t, refusal } = useMachinesContext()
  const share = useContext(PaneShareContext)
  const detail = useSandboxRead(place.sandbox, READY.has(place.state) ? 'ready' : place.state, place.workspaces.length)
  const info = detail.data
  const found = info?.workspaces.find((w) => w.ws === ws.id)
  const tracks = useUsageTracks(info?.workspaces ?? NO_WORKSPACES)
  const [announce, setAnnounce] = useState('')
  const [forgetting, setForgetting] = useState(false)
  const changed = useCallback(() => { detail.reload(); onChanged() }, [detail, onChanged])
  const report = share.report
  const reportCount = share.reportCount
  const onCount = useCallback((n: number) => reportCount?.(ws.id, n), [reportCount, ws.id])
  const unmounted = share.unmounted
  const onUnmounted = useCallback(() => unmounted?.(ws.id), [unmounted, ws.id])
  useEffect(() => { if (info && report) report(info.name, info.workspaces) }, [info, report])
  // the Workspace on its machine's Workspaces tab (a Sandbox has no page of its own now): its Sandbox marked, it chosen
  const canOpenThere = !!place.machine && !onMachinePage
  const openThere = () => {
    if (!place.machine) return
    openWorkspaceAt(place.sandbox, ws.id)
    openStorage(api, `sandbox:${place.machine}/${place.sandbox}`)
  }
  if (!info) return detail.error ? <LoadError title={t('termLoadFailed')} error={detail.error} labels={refusal} retryLabel={t('retry')} onRetry={detail.reload} /> : <div className={css.paneWait}><Loading label={t('termLoadingOutput')} /></div>
  // LayerFS's records list the Workspace, but its Sandbox's read does not hold it: the process serving its
  // Store there has ended. It was "Loading" for ever (verification pass 2026-12-11); say so, with what to do.
  // a read still under way (a Workspace mounted a moment ago) waits for it before saying it is gone
  if (!found && detail.loading) return <div className={css.paneWait}><Loading label={t('termLoadingOutput')} /></div>
  if (!found) {
    return (
      <>
      <MachineEmpty className={css.paneWait} data-ws-not-held={ws.id} title={t('wsNotHeldTitle')}
        body={ws.branch ? t('wsNotHeldBody', { sandbox: info.name, branch: ws.branch }) : t('wsNotHeldBodyNoBranch', { sandbox: info.name })}
        action={(
          <span className={css.paneWaitActions}>
            <Button size="sm" variant="outline" onClick={detail.reload}>{t('retry')}</Button>
            {canOpenThere ? <Button size="sm" variant="ghost" onClick={openThere}>{t('termOpenOnMachine')}</Button> : null}
            {/* nothing can be read from it now: Unmount asks, then discards and forces (its changes cannot be counted) */}
            <Button size="sm" variant="ghost" onClick={() => setForgetting(true)} data-ws-not-held-unmount={ws.id}>{t('termUnmount')}</Button>
          </span>
        )} />
        {forgetting ? (
          <ConfirmDialog onClose={() => setForgetting(false)} title={t('unmountTitle', { name: ws.name })} action={t('unmountDiscardAction')}
            body={t('unmountLoseUnknown')} labels={{ cancel: t('cancel'), close: t('close'), refusal }}
            run={async () => { await api.call('DELETE', `/api/workspaces/${enc(ws.id)}?discard=1&force=1`); setAnnounce(t('unmountDone', { name: ws.name })); onUnmounted(); changed() }} />
        ) : null}
      </>
    )
  }
  const reachable = info.state === 'ready' && !info.refusal && !info.unread
  // someone else's Workspace (an agent's, another client's, or a caller LayerFS did not name): Unmount asks first
  const caller = found.caller ?? ws.caller ?? null
  const by = parseDshCaller(caller)
  const mountedBy = ownMount({ caller: caller ?? undefined }, share.mine) ? null
    : by ? agentName(by.sessionId) : caller ?? t('alsoByOther')
  return (
    <>
      <TerminalPane layout="ide" sandbox={info.name} ws={found} canRun={reachable} maximized={false} active={false}
        onFocus={() => {}} onMaximize={() => {}} onChanged={changed} onAnnounce={setAnnounce} track={tracks.get(found.ws)}
        mountedAt={ws.mountedAt} agentName={agentName} branchName={share.branchName} onCount={onCount} onHide={share.hide} onUnmounted={onUnmounted} mountedBy={mountedBy}
        moreItems={canOpenThere ? (dismiss) => (
          <MenuItemButton onSelect={() => { dismiss(); openThere() }}>{t('termOpenOnMachine')}</MenuItemButton>
        ) : undefined} />
      <div className={uiCss.srOnly} aria-live="polite">{announce}</div>
    </>
  )
}
