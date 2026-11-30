/**
 * Right-side summary panel (`SandboxPeek`) for `SandboxList`: receives resolved
 * row data and callbacks from `SandboxList` without issuing its own host
 * reads, and collapses into an in-page right drawer on narrow viewports via
 * `sandbox-list.module.css`.
 */
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import {
  Button, IconCloseOutlineRegular, IconCodeOutlineRegular, IconFolderCloseRegular, IconTrashOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { Translate } from './context.tsx'
import { SandboxGlyph } from './icons.tsx'
import { SandboxState } from './SandboxState.tsx'
import { spaceSize } from './space.ts'
import { builtinSandbox, sandboxProjects, sandboxStores } from './model.ts'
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
  return (
    <div className={css.peekMountsSection}>
      <div className={css.peekMountsHead}>
        <span>{t('secWorkspaces')}</span>
        {count != null && <span className={css.peekMountsCount}>{count}</span>}
      </div>
      {list}
    </div>
  )
}

function renderPeekMounts(r: ResolvedSandboxRow, t: Translate, stale: { note: string, title: string } | undefined): ReactNode {
  const st = r.uiState
  if (st === 'creating' || st === 'deleting') return null

  const overlayBytes = r.spaceCell.overlays
  const staleCode = r.spaceCell.stale?.code
  const workspaces = r.activity && !r.activity.error ? r.activity.workspaces : null

  if (workspaces && workspaces.length > 0) {
    return wrapPeekMounts(t, workspaces.length, (
      <ul className={css.peekMounts}>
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
            <li key={w.ws || w.name || w.branch || String(idx)} title={rowTitle}>
              <span className={css.branchName}>{label}</span>
              {right}
            </li>
          )
        })}
      </ul>
    ))
  }

  if (r.branches && r.branches.length > 0) {
    const single = r.branches.length === 1
    return wrapPeekMounts(t, r.branches.length, (
      <ul className={css.peekMounts}>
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
            <li key={branch} title={rowTitle}>
              <span className={css.branchName}>{branch}</span>
              {right}
            </li>
          )
        })}
      </ul>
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
      <ul className={css.peekMounts}>
        <li title={useOverlay || stale ? stale?.title : undefined}>
          <span className={css.dim}>{t('branchesUnreadable')}</span>
          {right}
        </li>
      </ul>
    ))
  }

  return null
}

export function SandboxPeek({
  row: r,
  doing,
  stale,
  spaceTitle,
  onClose,
  onOpen,
  onOpenMachine,
  onDelete,
  onMove,
  t,
}: SandboxPeekProps): ReactNode {
  const s = r.row.sandbox
  const st = r.uiState
  const machineLabel = r.row.machineTitle ?? s.machine ?? '—'
  const asideRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    asideRef.current?.focus({ preventScroll: true })
  }, [s.name])

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.defaultPrevented) return
    if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
      return
    }
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && onMove) {
      e.preventDefault()
      onMove(e.key === 'ArrowDown' ? 1 : -1)
    }
  }

  const spaceNode: ReactNode = st === 'creating'
    ? '—'
    : r.spaceCell.status === 'ready'
      ? (stale
        ? <><div>{spaceSize(r.spaceCell.bytes)}</div><div className={css.staleMeta} data-stale={r.spaceCell.stale?.code}>{stale.note}</div></>
        : spaceSize(r.spaceCell.bytes))
      : '—'

  const transitioning = st === 'creating' || st === 'deleting' || !!r.row.synthetic

  return (
    <>
      <div className={css.peekBackdrop} data-peek-backdrop onClick={onClose} aria-hidden="true" />
      <aside
        ref={asideRef}
        className={css.peek}
        tabIndex={-1}
        aria-label={s.name}
        data-sandbox-peek={s.name}
        onKeyDown={onKeyDown}
      >
        <div className={css.peekHead}>
          <span className={css.peekIcon} aria-hidden="true">
            <SandboxGlyph size={18} />
          </span>
          <div className={css.peekTitle}>
            <h2>{s.name}</h2>
            <SandboxState state={st} t={t} />
          </div>
          <Button
            variant="ghost"
            size="sm"
            aria-label={t('close')}
            icon={<IconCloseOutlineRegular size={14} />}
            onClick={onClose}
          />
        </div>

        {st === 'stopped' && (
          <p className={css.peekNote} data-tone="danger">
            {t('stoppedLine', { name: s.name })}
          </p>
        )}
        {st === 'machineDown' && (
          <p className={css.peekNote} data-tone="neutral">
            {t('machineDownLine', { machine: machineLabel, name: s.name })}
          </p>
        )}

        <dl className={css.peekFacts}>
          <dt>{t('sbProjects')}</dt>
          <dd>{sandboxProjects(s).join(', ') || t('sbHoldsNothing')}</dd>
          <dt>{t('sbStores')}</dt>
          <dd>{sandboxStores(s).join(', ') || '—'}</dd>
          <dt>{t('colMachine')}</dt>
          <dd>
            {s.machine && onOpenMachine ? (
              <button type="button" className={css.link} onClick={() => onOpenMachine(s.machine!)}>
                {machineLabel}
              </button>
            ) : (
              machineLabel
            )}
          </dd>
          <dt>{t('sbListColDoing')}</dt>
          <dd title={doing.title}>{doing.text}</dd>
          <dt>{t('sbListColSpace')}</dt>
          <dd title={spaceTitle}>{spaceNode}</dd>
        </dl>

        {renderPeekMounts(r, t, stale)}

        {!transitioning && (
          <div className={css.peekActions}>
            {st === 'running' && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  icon={<IconCodeOutlineRegular size={13} />}
                  onClick={() => onOpen(s.name, 'workspace')}
                >
                  {t('actTerminal')}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  icon={<IconFolderCloseRegular size={13} />}
                  onClick={() => onOpen(s.name, 'files')}
                >
                  {t('actFiles')}
                </Button>
              </>
            )}
            {st === 'stopped' && (
              <Button variant="outline" size="sm" onClick={() => onOpen(s.name, 'overview')}>
                {t('actDetails')}
              </Button>
            )}
            {st === 'machineDown' && s.machine && onOpenMachine && (
              <Button variant="outline" size="sm" onClick={() => onOpenMachine(s.machine!)}>
                {t('actOpenMachine')}
              </Button>
            )}
            <span className={css.grow} />
            {st !== 'stopped' && (
              <Button variant="ghost" size="sm" onClick={() => onOpen(s.name, 'overview')}>
                {t('actDetails')}
              </Button>
            )}
            {!builtinSandbox(s.name) && (
              <Button
                variant="ghost"
                size="sm"
                className={css.dangerGhost}
                icon={<IconTrashOutlineRegular size={13} />}
                onClick={() => onDelete(s.name)}
              >
                {t('actDelete')}
              </Button>
            )}
          </div>
        )}
      </aside>
    </>
  )
}
