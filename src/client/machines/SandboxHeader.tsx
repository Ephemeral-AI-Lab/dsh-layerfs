/**
 * Persistent page header for a Sandbox (RD7): rendered above the tabs in
 * SandboxDetail so switching tabs keeps identity, status, metadata, primary
 * action, and secondary menu anchored at the top of the page.
 */
import { useEffect, useState, type ReactNode } from 'react'
import {
  Button, IconCheckOutlineRegular, IconCloseOutlineRegular, IconCopyOutlineRegular, IconInspectOutlineRegular,
  MenuItemButton,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { useStartDoctor } from '../doctor/Doctor.tsx'
import { ConfirmDialog, LinkButton, MoreMenu, Notice, Refusal } from '../ui/index.tsx'
import { dateTime } from '../ui/locale-sync.ts'
import { useMachinesContext } from './context.tsx'
import { SandboxGlyph } from './icons.tsx'
import type { MachineInfo, MachineSandbox, SandboxInfo, SandboxState as SandboxUiState } from './model.ts'
import { PowerButton, useMachineRun } from './parts.tsx'
import { NewSandboxDialog, type useClose } from './Sandboxes.tsx'
import { SandboxState } from './SandboxState.tsx'
import css from './machines.module.css'

export interface SandboxHeaderProps {
  name: string
  machine: string
  machineTitle: string
  parent: MachineInfo | undefined
  info: SandboxInfo | null
  listed: MachineSandbox | undefined
  uiState: SandboxUiState | (string & {})
  closing: ReturnType<typeof useClose>
  onOpenTerminals: () => void
  onMachine: () => void
  onDeleted: () => void
}

export function SandboxHeader({
  name, machine, machineTitle, parent, info, listed, uiState, closing, onOpenTerminals, onMachine, onDeleted,
}: SandboxHeaderProps): ReactNode {
  const { t, api, refusal, useMachines } = useMachinesContext()
  const sandboxes = useMachines((s) => (s.data?.available ? s.data.sandboxes : []))
  const startDoctor = useStartDoctor(api)
  const machineRun = useMachineRun()

  const [continuing, setContinuing] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [forceDelete, setForceDelete] = useState(false)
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
  const project = info?.project ?? listed?.project ?? null
  const detailBranches = (info?.workspaces ?? []).map((w) => w.branch).filter(Boolean)
  const branches = [...new Set(detailBranches.length > 0 ? detailBranches : (listed?.branches ?? []).filter(Boolean))]
  const rawCreated = info?.created
  const created = rawCreated != null ? dateTime(rawCreated < 1e12 ? rawCreated * 1000 : rawCreated) : null

  return (
    <>
      <header className={css.sbHead} data-sandbox-header={name} data-sandbox-state={uiState}>
        <div className={css.sbHeadMain}>
          <div className={css.sbHeadIcon} data-tone={stopped ? 'danger' : undefined} aria-hidden="true">
            <SandboxGlyph size={22} />
          </div>
          <div className={css.sbHeadText}>
            <div className={css.sbHeadTitle}>
              <h1 className={css.sbHeadName}>{name}</h1>
              <SandboxState state={uiState} />
            </div>
            <div className={css.sbHeadMeta} data-sandbox-meta>
              {project && <span className={css.mono}>{project}</span>}
              {project && branches.length > 0 && <span aria-hidden="true">·</span>}
              {branches.length > 0 && <span>{t('onBranch', { branch: branches.join(', ') })}</span>}
              {(project || branches.length > 0) && <span aria-hidden="true">·</span>}
              <LinkButton className={css.sbMetaLink} onClick={onMachine}>{machineTitle}</LinkButton>
              {created && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{t('metaCreated', { date: created })}</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className={css.sbHeadActions}>
          {uiState === 'running' && (
            <Button variant="primary" size="sm" onClick={onOpenTerminals}>{t('actOpenTerminal')}</Button>
          )}
          {stopped && (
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
                  <MenuItemButton icon={<IconInspectOutlineRegular size={14} />} onSelect={() => { dismiss(); void startDoctor('sandbox', name) }}>
                    {t('actDiagnose')}
                  </MenuItemButton>
                  <MenuItemButton icon={copied ? <IconCheckOutlineRegular size={14} /> : <IconCopyOutlineRegular size={14} />} onSelect={() => { copyName(); dismiss() }}>
                    {copied ? t('copied') : t('actCopyName')}
                  </MenuItemButton>
                  <MenuItemButton
                    danger
                    separatorBefore
                    icon={<IconCloseOutlineRegular size={14} />}
                    disabled={closing.busy}
                    onSelect={() => { dismiss(); setForceDelete(false); setConfirmDelete(true) }}
                  >
                    {t('actDelete')}
                  </MenuItemButton>
                </>
              )
            )}
          </MoreMenu>
        </div>
      </header>

      {machineRun.error != null && (
        <Notice tone="warning" className={css.sbNoticeBanner}>
          <Refusal error={machineRun.error} labels={refusal} compact />
        </Notice>
      )}

      {continuing && parent && (
        <NewSandboxDialog
          machine={parent}
          taken={sandboxes.map((b) => b.name)}
          image={info?.image ?? undefined}
          project={project ?? undefined}
          branch={branches.find((b) => b !== 'main')}
          from={name}
          onClose={() => setContinuing(false)}
        />
      )}

      {confirmDelete && (
        <ConfirmDialog
          onClose={() => setConfirmDelete(false)}
          title={t(forceDelete ? 'forceDeleteTitle' : 'deleteTitle', { name })}
          body={t(forceDelete ? 'forceDeleteBody' : 'deleteBody', { name })}
          action={t(forceDelete ? 'forceDeleteAction' : 'deleteAction')}
          labels={{ cancel: t('cancel'), close: t('close'), refusal }}
          run={async () => {
            try {
              const ok = await closing.close(forceDelete, { rethrow: true })
              if (ok) onDeleted()
            } catch (e) {
              if ((e as { code?: string } | null)?.code === 'Unknown') {
                setConfirmDelete(false)
                return
              }
              if (closing.forceAllowed) setForceDelete(true)
              throw e
            }
          }}
        />
      )}
    </>
  )
}
