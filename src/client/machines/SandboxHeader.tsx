/**
 * A Sandbox's head: identity, status, metadata, primary action and ⋯ menu.
 * Given `bar` (SandboxDetail), the state, primary action and ⋯ menu go to the
 * tab bar's right end on every tab, and the head itself (icon, name, metadata)
 * shows only where `showHead` says (the Overview tab), so the other tabs keep
 * the whole page. Without `bar` it is one header with its actions, as before.
 */
import { useEffect, useState, type ReactNode } from 'react'
import {
  Button, IconCheckOutlineRegular, IconCloseOutlineRegular, IconCopyOutlineRegular, IconInspectOutlineRegular,
  MenuItemButton,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { useStartDoctor } from '../doctor/Doctor.tsx'
import { LinkButton, MoreMenu, Notice, PageHead, Refusal } from '../ui/index.tsx'
import { dateTime } from '../ui/locale-sync.ts'
import { useMachinesContext } from './context.tsx'
import { DeleteSandboxDialog } from './DeleteSandbox.tsx'
import { SandboxGlyph } from './icons.tsx'
import { builtinSandbox, sandboxPlace, type MachineInfo, type MachineSandbox, type SandboxInfo, type SandboxState as SandboxUiState } from './model.ts'
import { PowerButton, useMachineRun } from './parts.tsx'
import { NewSandboxDialog, sandboxContinueState, type useClose } from './Sandboxes.tsx'
import { SandboxState } from './SandboxState.tsx'
import { RUNS_AS } from './Spec.tsx'
import { upTime, unitsOf } from './metrics.ts'
import css from './machines.module.css'

export interface SandboxHeaderProps {
  name: string
  machine: string
  machineTitle: string
  parent: MachineInfo | undefined
  info: SandboxInfo | null
  listed: MachineSandbox | undefined
  uiState: SandboxUiState | (string & {})
  hideContinue?: boolean | undefined
  /** Open terminal leads to the Workspaces tab: off while it is on screen. */
  hideTerminal?: boolean | undefined
  closing: ReturnType<typeof useClose>
  onOpenTerminals: () => void
  onMachine: () => void
  onDeleted: () => void
  /** Draws the tab bar with the Sandbox's controls (state, primary action, ⋯) at its right end. */
  bar?: ((controls: ReactNode) => ReactNode) | undefined
  /** With `bar`: whether the head (icon, name, metadata) shows; else only an accessible title. */
  showHead?: boolean | undefined
}

export function SandboxHeader({
  name, machine, machineTitle, parent, info, listed, uiState, hideContinue = false, hideTerminal = false, closing, onOpenTerminals, onMachine, onDeleted, bar, showHead = true,
}: SandboxHeaderProps): ReactNode {
  const { t, api, refusal, useMachines } = useMachinesContext()
  const sandboxes = useMachines((s) => (s.data?.available ? s.data.sandboxes : []))
  const startDoctor = useStartDoctor(api)
  const machineRun = useMachineRun()

  const [continuing, setContinuing] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(timer)
  }, [copied])

  const copyName = () => {
    void navigator.clipboard?.writeText(name).then(() => setCopied(true), () => {})
  }

  const stopped = uiState === 'stopped'
  const transitioning = uiState === 'creating' || uiState === 'deleting'
  const { dialogProps } = sandboxContinueState({ name, info, listed })
  // records layout 4: what it holds (its Workspaces' projects, else the Stores its daemons serve)
  const place = sandboxPlace(info ?? listed ?? {})
  const rawCreated = info?.created
  const created = rawCreated != null ? dateTime(rawCreated < 1e12 ? rawCreated * 1000 : rawCreated) : null
  // one line: where and how it runs, what it holds, how long it has been up (the Machine page's head)
  const runsAs = info?.backend ? (RUNS_AS[info.backend] ? t(RUNS_AS[info.backend]!) : info.backend) : null
  const wsCount = info ? info.workspaces.length : listed?.workspaces ?? null
  const daemonCount = info?.daemons ? info.daemons.length : null
  const upSince = uiState === 'running' ? info?.daemon?.startedAt ?? null : null

  const actions = (
    <>
      {uiState === 'running' && !hideTerminal && (
        <Button variant="primary" size="sm" onClick={onOpenTerminals}>{t('actOpenTerminal')}</Button>
      )}
      {stopped && !hideContinue && (
        <Button variant="outline" size="sm" disabled={!parent} onClick={() => setContinuing(true)}>{t('actContinue')}</Button>
      )}
      {uiState === 'machineDown' && (
        <PowerButton
          m={parent?.state === 'stopped' ? parent : { ...(parent ?? { name: machine, platform: 'lima', backend: 'lima', cpus: null, memory: null, disk: null, stores: [], sandboxes: [] }), state: 'stopped' }}
          pending={machineRun.pending}
          run={machineRun.run}
          startLabel={t('actStartMachine')}
        />
      )}
      <MoreMenu label={t('sbActionsMenu')} disabled={closing.busy}>
        {(dismiss) => (
          transitioning ? (
            <MenuItemButton icon={copied ? <IconCheckOutlineRegular size={14} /> : <IconCopyOutlineRegular size={14} />} onSelect={() => { copyName(); dismiss() }}>
              {copied ? t('copied') : t('actCopyName')}
            </MenuItemButton>
          ) : (
            <>
              <MenuItemButton icon={<IconInspectOutlineRegular size={14} />} onSelect={() => { dismiss(); startDoctor('sandbox', name).catch(() => {}) }}>
                {t('actDiagnose')}
              </MenuItemButton>
              <MenuItemButton icon={copied ? <IconCheckOutlineRegular size={14} /> : <IconCopyOutlineRegular size={14} />} onSelect={() => { copyName(); dismiss() }}>
                {copied ? t('copied') : t('actCopyName')}
              </MenuItemButton>
              {!builtinSandbox(name) && (
                <MenuItemButton
                  danger={!closing.uncertain}
                  separatorBefore
                  icon={<IconCloseOutlineRegular size={14} />}
                  disabled={closing.busy}
                  onSelect={() => { dismiss(); if (closing.uncertain) void closing.close(false); else setConfirmDelete(true) }}
                >
                  {closing.uncertain ? t('readSandbox') : t('actDelete')}
                </MenuItemButton>
              )}
            </>
          )
        )}
      </MoreMenu>
    </>
  )
  const head = (
    <PageHead
      icon={<SandboxGlyph size={22} />}
      iconTone={stopped ? 'danger' : undefined}
      title={name}
      badge={bar ? undefined : <SandboxState state={uiState} />}
      headerProps={{ 'data-sandbox-header': name, 'data-sandbox-state': uiState }}
      intro={(
        <span className={css.metaClip}>
          <span className={css.mHeadMeta} data-sandbox-meta>
            <span><LinkButton className={css.sbMetaLink} onClick={onMachine}>{machineTitle}</LinkButton></span>
            {runsAs && <span>{runsAs}</span>}
            {wsCount != null && <span data-sandbox-place={place ?? undefined} title={place ?? undefined}>{wsCount === 1 ? t('sbovHeadWorkspacesOne') : t('sbovHeadWorkspaces', { n: String(wsCount) })}</span>}
            {daemonCount != null && <span>{daemonCount === 1 ? t('sbovHeadDaemonsOne') : t('sbovHeadDaemons', { n: String(daemonCount) })}</span>}
            {upSince != null ? <span title={created ?? undefined}>{t('mxUpFor', { time: upTime(upSince, Date.now(), unitsOf(t)) })}</span>
              : created && <span>{t('metaCreated', { date: created })}</span>}
          </span>
        </span>
      )}
      actions={bar ? undefined : actions}
    />
  )

  return (
    <>
      {bar ? bar(
        <span className={css.sandboxControls} data-sandbox-controls={name}>
          <SandboxState state={uiState} />
          <span className={css.sandboxActions}>{actions}</span>
        </span>
      ) : null}
      {!bar ? head : showHead ? <div className={css.ovHead}>{head}</div> : <h1 className={css.srOnly}>{name}</h1>}

      {machineRun.error != null && (
        <Notice tone="warning" className={css.sbNoticeBanner}>
          <Refusal error={machineRun.error} labels={refusal} compact />
        </Notice>
      )}

      {continuing && parent && (
        <NewSandboxDialog
          machine={parent}
          taken={sandboxes.map((b) => b.name)}
          {...dialogProps}
          onClose={() => setContinuing(false)}
        />
      )}

      {confirmDelete && (
        <DeleteSandboxDialog
          name={name}
          sandbox={listed}
          info={info ?? undefined}
          closing={closing}
          onClose={() => setConfirmDelete(false)}
          onDeleted={onDeleted}
        />
      )}
    </>
  )
}
