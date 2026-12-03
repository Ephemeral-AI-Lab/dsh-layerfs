/**
 * A Sandbox's Peek (ui/Peek.tsx) for `SandboxList`, in the page's right dock:
 * receives resolved row data and callbacks from `SandboxList` without issuing
 * its own host reads. Its icon is tinted by its state. Tiles say its activity
 * and space; its Workspaces follow, the ones with changes first, each with
 * what runs in it as a chip (a Changes button when it has some) and under its
 * name the project it was mounted from, its Branch and Commit; what it runs as
 * and its image appear in Details; then Terminal, Files, Delete and Open →.
 */
import type { ReactNode } from 'react'
import {
  Button, IconFolderCloseRegular, IconTrashOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { Peek, PeekChip, PeekFacts, PeekItem, PeekItems, PeekNote, PeekSection, PeekStats, type PeekTone } from '../ui/index.tsx'
import { TerminalGlyph } from '../ui/TerminalGlyph.tsx'
import { openWorkspaceAt } from './SandboxTerminals.tsx'
import type { WorkspaceView } from './TerminalPane.tsx'
import type { MachinesKey } from './locale.ts'
import type { Translate } from './context.tsx'
import { SandboxGlyph } from './icons.tsx'
import { LayerfsGlyph } from '../overview/glyph.tsx'
import { SandboxState } from './SandboxState.tsx'
import { spaceSize } from './space.ts'
import { builtinSandbox, projectRef, shortImage, type WorkspaceActivity } from './model.ts'
import { shortCommit } from './mount-form.ts'
import type { ResolvedSandboxRow, SandboxListTab } from './SandboxList.tsx'
import css from './sandbox-list.module.css'

export interface SandboxPeekProps {
  row: ResolvedSandboxRow
  doing: { text: string, busy: boolean, title?: string | undefined }
  stale: { note: string, title: string } | undefined
  spaceTitle?: string | undefined
  onClose: () => void
  onOpen: (name: string, tab: SandboxListTab) => void
  onOpenMachine?: ((machine: string) => void) | undefined
  /** Show a project (`<store>/<project>`) on Storage. */
  onOpenProject?: ((ref: string) => void) | undefined
  onDelete: (name: string) => void
  onMove?: ((delta: number) => void) | undefined
  t: Translate
}

function wrapOverlayValue(
  text: string,
  stale: { note: string, title: string } | undefined,
  staleCode: string | undefined,
): ReactNode {
  if (!stale) return <span>{text}</span>
  return (
    <div className={css.peekMountVal}>
      <div>{text}</div>
      <div className={css.staleMeta} data-stale={staleCode}>{stale.note}</div>
    </div>
  )
}

function wrapPeekMounts(t: Translate, count: number | null, list: ReactNode): ReactNode {
  return <PeekSection title={t('secWorkspaces')} count={count} data={{ 'data-peek-list': 'workspaces' }}>{list}</PeekSection>
}

/**
 * A Workspace's second line: the project it was mounted from (its own record;
 * a Sandbox is bound to none), its Branch and, room allowing, its Commit.
 */
function wsSub(w: WorkspaceActivity): ReactNode {
  const project = w.project ? projectRef(w.project).name : null
  if (!project && !w.branch && !w.commit) return undefined
  return (
    <>
      {project ? <span className={css.wsSubPart} title={w.project}><LayerfsGlyph size={11} mono />{project}</span> : null}
      {w.branch ? <span className={css.wsSubPart} data-mono="" title={w.branch}>{w.branch}</span> : null}
      {w.commit ? <span className={css.wsSubPart} data-mono="" data-commit="" title={w.commit}>{shortCommit(w.commit)}</span> : null}
    </>
  )
}

function renderPeekMounts(r: ResolvedSandboxRow, t: Translate, stale: { note: string, title: string } | undefined, onOpen?: (ws?: string, view?: WorkspaceView) => void): ReactNode {
  const st = r.uiState
  if (st === 'creating' || st === 'deleting') return null

  const overlayBytes = r.spaceCell.overlays
  const staleCode = r.spaceCell.stale?.code
  const workspaces = r.activity && !r.activity.error ? r.activity.workspaces : null

  if (workspaces && workspaces.length > 0 && st === 'running' && onOpen) {
    // the ones with changes first; a row opens that Workspace on its Terminal, its buttons on Terminal, Files or Changes
    const ordered = [...workspaces].sort((a, b) => (b.changes?.files ?? 0) - (a.changes?.files ?? 0))
    return wrapPeekMounts(t, workspaces.length, (
      <PeekItems>
        {ordered.map((w, idx) => {
          const files = w.changes?.files ?? null
          const program = w.running?.[0]?.program?.trim()
          return (
            <PeekItem key={w.ws || w.name || w.branch || String(idx)} mono name={w.name || w.branch || w.ws || '—'} sub={wsSub(w)} onClick={() => onOpen(w.ws)}
              trailing={w.ws ? (
                <span className={css.wsActs}>
                  {files ? <WsAct label={t('changes')} onClick={() => onOpen(w.ws, 'changes')}><DiffGlyph /></WsAct> : null}
                  <WsAct label={t('actFiles')} onClick={() => onOpen(w.ws, 'files')}><IconFolderCloseRegular size={13} /></WsAct>
                  <WsAct label={t('actTerminal')} onClick={() => onOpen(w.ws, 'terminal')}><TerminalGlyph /></WsAct>
                </span>
              ) : undefined}
              data={{ 'data-peek-workspace': w.name || w.ws || '' }}
              end={(
                <>
                  {program ? <PeekChip tone="accent" icon={<PlayGlyph />} label={program} /> : <PeekChip tone="neutral" label={t('stateIdle')} />}
                </>
              )} />
          )
        })}
      </PeekItems>
    ))
  }

  if (workspaces && workspaces.length > 0) {
    return wrapPeekMounts(t, workspaces.length, (
      <PeekItems>
        {workspaces.map((w, idx) => {
          const label = w.branch || w.name || w.ws || '—'
          let right: ReactNode
          let rowTitle: string | undefined
          if (st === 'machineDown') {
            right = <span className={css.dim}>{t('changesUnknown')}</span>
          } else if (w.changes === null) {
            if (st === 'stopped' && workspaces.length === 1 && overlayBytes != null) {
              if (overlayBytes > 0) {
                right = wrapOverlayValue(t('changesLeftSize', { size: spaceSize(overlayBytes) }), stale, staleCode)
                rowTitle = stale?.title
              } else if (!stale) {
                right = <span className={css.dim}>{t('changesNone')}</span>
              } else {
                right = <span className={css.dim}>—</span>
                rowTitle = stale.title
              }
            } else {
              right = <span className={css.dim}>—</span>
            }
          } else if (w.changes.files === 0) {
            right = <span className={css.dim}>{t('changesNone')}</span>
          } else if (st === 'stopped') {
            right = <span>{w.changes.files === 1 ? t('changesLeftOne') : t('changesLeft', { n: String(w.changes.files) })}</span>
          } else {
            right = <span>{w.changes.files === 1 ? t('changesOne') : t('changesN', { n: String(w.changes.files) })}</span>
          }
          return (
            <PeekItem key={w.ws || w.name || w.branch || String(idx)} title={rowTitle} mono name={w.name || label} sub={wsSub(w)} end={right}
              tone={w.changes && w.changes.files > 0 ? 'warning' : 'neutral'} />
          )
        })}
      </PeekItems>
    ))
  }

  if (r.branches && r.branches.length > 0) {
    const single = r.branches.length === 1
    return wrapPeekMounts(t, r.branches.length, (
      <PeekItems>
        {r.branches.map((branch) => {
          let right: ReactNode
          let rowTitle: string | undefined
          if (st === 'machineDown') {
            right = <span className={css.dim}>{t('changesUnknown')}</span>
          } else if (st === 'stopped') {
            if (overlayBytes === 0 && !stale) {
              right = <span className={css.dim}>{t('changesNone')}</span>
            } else if (single && overlayBytes != null && overlayBytes > 0) {
              right = wrapOverlayValue(t('changesLeftSize', { size: spaceSize(overlayBytes) }), stale, staleCode)
              rowTitle = stale?.title
            } else {
              right = <span className={css.dim}>—</span>
              rowTitle = stale?.title
            }
          } else if (single && overlayBytes != null && overlayBytes > 0) {
            right = wrapOverlayValue(t('changesSize', { size: spaceSize(overlayBytes) }), stale, staleCode)
            rowTitle = stale?.title
          } else {
            right = <span className={css.dim}>—</span>
            rowTitle = stale?.title
          }
          return (
            <PeekItem key={branch} title={rowTitle} mono name={branch} end={right} />
          )
        })}
      </PeekItems>
    ))
  }

  if (r.branches === null && (st === 'stopped' || st === 'machineDown')) {
    const useOverlay = st !== 'machineDown' && overlayBytes != null && overlayBytes > 0
    const right = st === 'machineDown'
      ? <span className={css.dim}>{t('changesUnknown')}</span>
      : useOverlay
        ? wrapOverlayValue(t('changesLeftSize', { size: spaceSize(overlayBytes) }), stale, staleCode)
        : overlayBytes === 0 && !stale
          ? <span className={css.dim}>{t('changesNone')}</span>
          : <span className={css.dim}>—</span>
    return wrapPeekMounts(t, null, (
      <PeekItems>
        <PeekItem title={useOverlay || stale ? stale?.title : undefined} name={<span className={css.dim}>{t('branchesUnreadable')}</span>} end={right} />
      </PeekItems>
    ))
  }

  return null
}

/** The icon tile's tint by state: light blue while it runs, red when it is broken, gray otherwise (never green). */
export const SANDBOX_TILE: Record<string, PeekTone | undefined> = { running: 'accent', broken: 'danger', failed: 'danger' }

/** How a Sandbox runs, by its backend. */
const RUNS_AS: Record<string, MachinesKey> = { docker: 'runsContainers', process: 'runsProcessesNotIsolated', namespaces: 'runsNamespacesCgroup' }

/** A Workspace row's verb: a small icon button, its name on hover and for assistive technology. */
function WsAct({ label, onClick, children }: { label: string, onClick: () => void, children: ReactNode }): ReactNode {
  return <button type="button" className={css.wsAct} aria-label={label} title={label} onClick={onClick}>{children}</button>
}

const DiffGlyph = () => <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" aria-hidden="true"><path d="M4 2.5h5.5L12.5 5.5V13.5H4z" /><path d="M6.5 7.5h3M8 6v3M6.5 11h3" /></svg>
const PlayGlyph = () => <svg width="10" height="10" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M4.5 2.8v10.4L13 8z" /></svg>

export function SandboxPeek({
  row: r,
  doing,
  stale,
  spaceTitle,
  onClose,
  onOpen,
  onOpenMachine,
  onOpenProject,
  onDelete,
  onMove,
  t,
}: SandboxPeekProps): ReactNode {
  const s = r.row.sandbox
  const st = r.uiState
  const machineLabel = r.row.machineTitle ?? s.machine ?? '—'

  const spaceNode: ReactNode = st === 'creating'
    ? '—'
    : r.spaceCell.status === 'ready'
      ? (stale
        ? <><div>{spaceSize(r.spaceCell.bytes)}</div><div className={css.staleMeta} data-stale={r.spaceCell.stale?.code}>{stale.note}</div></>
        : spaceSize(r.spaceCell.bytes))
      : '—'

  const transitioning = st === 'creating' || st === 'deleting' || !!r.row.synthetic

  const workspacesKnown = r.branches !== null && !r.activity?.error
  const emptyWorkspaces = workspacesKnown ? 'sbHoldsNothing' : st === 'running' && !r.activity ? 'stateLoading' : 'branchesUnreadable'
  const image = !s.image || s.image === 'local' ? null : shortImage(s.image)
  const runsAs = s.backend ? (RUNS_AS[s.backend] ? t(RUNS_AS[s.backend]!) : s.backend) : null
  return (
    <Peek label={s.name} title={s.name} icon={<SandboxGlyph size={20} />} iconTone={SANDBOX_TILE[st]} state={<SandboxState state={st} t={t} />}
      sub={s.machine && onOpenMachine
        ? <button type="button" className={css.link} onClick={() => onOpenMachine(s.machine!)}>{machineLabel}</button>
        : machineLabel}
      closeLabel={t('close')} resizeLabel={t('pkResize')} onClose={onClose} onMove={onMove} focusKey={s.name} data={{ 'data-sandbox-peek': s.name }}
      open={transitioning ? undefined : { label: t('actDetails'), onClick: () => onOpen(s.name, 'overview') }}
      actions={transitioning ? undefined : (
        <>
          {st === 'running' && (
            <>
              <Button variant="primary" size="sm" icon={<TerminalGlyph size={14} />} onClick={() => onOpen(s.name, 'workspace')}>
                {t('actTerminal')}
              </Button>
              <Button variant="outline" size="sm" icon={<IconFolderCloseRegular size={14} />} onClick={() => onOpen(s.name, 'files')}>
                {t('actFiles')}
              </Button>
            </>
          )}
          {st === 'machineDown' && s.machine && onOpenMachine && (
            <Button variant="outline" size="sm" onClick={() => onOpenMachine(s.machine!)}>
              {t('actOpenMachine')}
            </Button>
          )}
          {!builtinSandbox(s.name) && (
            <Button variant="outline" size="sm" className={css.dangerGhost} icon={<IconTrashOutlineRegular size={14} />} onClick={() => onDelete(s.name)}>
              {t('actDelete')}
            </Button>
          )}
        </>
      )}>
      {st === 'stopped' && <PeekNote tone="danger">{t('stoppedLine', { name: s.name })}</PeekNote>}
      {st === 'machineDown' && <PeekNote tone="neutral">{t('machineDownLine', { machine: machineLabel, name: s.name })}</PeekNote>}
      <PeekStats items={[
        { label: t('sbListColDoing'), value: <span title={doing.title}>{doing.text}</span> },
        { label: t('sbListColSpace'), value: spaceNode, title: spaceTitle },
        { label: t('secWorkspaces'), value: r.activity?.workspaces?.length ?? s.workspaces ?? '—' },
        { label: t('sbListColChanges'), value: r.activitySummary.files ?? '—' },
      ]} />
      {(s.machine || runsAs || image) && (
        <PeekSection title={t('details')} data={{ 'data-peek-list': 'details' }}>
          <PeekFacts items={[
            s.machine ? { label: t('pkMachine'), value: machineLabel } : null,
            runsAs ? { label: t('ovSandboxesRun'), value: runsAs } : null,
            image ? { label: t('image'), value: image, title: s.image ?? undefined, mono: true } : null,
          ]} />
        </PeekSection>
      )}
      {renderPeekMounts(r, t, stale, transitioning ? undefined : (ws, view = 'terminal') => { if (ws) openWorkspaceAt(s.name, ws, view); onOpen(s.name, 'workspace') }) ?? (transitioning ? null : <PeekSection title={t('secWorkspaces')} count={workspacesKnown ? 0 : null} empty={t(emptyWorkspaces)} data={{ 'data-peek-list': 'workspaces' }} />)}
    </Peek>
  )
}
