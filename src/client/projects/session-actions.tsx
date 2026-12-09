/**
 * Project session row actions (dsh-layerfs#83): the same set DSH's session
 * rows offer, with Fork routed through the LayerFS checkpoint fork so the
 * child's files start at that finished turn.
 */
import { useEffect, useState, type ReactNode } from 'react'
import {
  Button, IconArchiveOutlineRegular, IconBranchOutlineRegular, IconCopyOutlineRegular,
  IconEditOutlineRegular, IconEllipsisOutlineRegular, IconFolderOpenOutlineRegular,
  IconPinFillRegular, IconPinOutlineRegular, IconTrashOutlineRegular, Input, Menu,
  MenuItemButton, Modal,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { LayerfsApi } from '../api.ts'
import { dshCallerTree } from '../../shared/logs.ts'
import { openLogs } from '../logs/request.ts'
import type { ListT } from './list-locale.ts'
import css from './list.module.css'

/** The LayerFS caller whose rows are this root session and its subagents (D0). */
export function sessionCallerFilter(sessionId: string): string {
  return dshCallerTree(sessionId)
}

/** One checkpoint as `session.state` answers it (only the fork choice reads these fields). */
export interface ForkCheckpoint {
  kind: string
  turn: number
  commit: string | null
  endSeq?: number | undefined
  error?: unknown
}

/** The newest finished turn checkpoint a fork can use; an unfinished or failed turn never wins. */
export function lastFinishedForkTarget(checkpoints: readonly ForkCheckpoint[] | undefined): { turn: number, commit: string } | null {
  for (const checkpoint of [...(checkpoints ?? [])].reverse()) {
    if (checkpoint.kind !== 'turn' || checkpoint.endSeq === undefined || checkpoint.error) continue
    if (typeof checkpoint.commit === 'string' && checkpoint.commit) return { turn: checkpoint.turn, commit: checkpoint.commit }
  }
  return null
}

/**
 * Fork at the newest finished turn through the host's `sessions.branchAt`
 * (exposed as `checkpoints.branch`): the DSH conversation is cut at that
 * turn's end and the child binds a Branch forked at the same checkpoint.
 */
export async function forkProjectSession(api: Pick<LayerfsApi, 'op'>, sessionId: string): Promise<{ sessionId: string }> {
  const state = await api.op<{ checkpoints?: ForkCheckpoint[] }>('session.state', { sessionId, observe: true })
  const target = lastFinishedForkTarget(state.checkpoints)
  if (!target) throw Object.assign(new Error('This conversation has no finished turn to fork yet'), { code: 'session/no-finished-turn' })
  return await api.op<{ sessionId: string }>('checkpoints.branch', { sessionId, commit: target.commit, turn: target.turn })
}

/** DSH services the row actions use; every piece is optional so a smaller test or profile simply hides that action. */
export interface SessionRowServices {
  pinSource?: {
    /** DSH's workspace list: its global pin array and archive set. */
    getSnapshot(): { pinnedSessionIds?: readonly string[], archivedSessionIds?: readonly string[] }
    subscribe(listener: () => void): () => void
  }
  pin?(sessionId: string): Promise<void>
  unpin?(sessionId: string): Promise<void>
  unarchive?(sessionId: string): Promise<void>
  rename?(sessionId: string, title: string): Promise<void>
  reveal?(path: string): Promise<void>
}

/** Build the row services over DSH's public client services. */
export function sessionRowServices(scope: any): SessionRowServices {
  const get = (name: string): any => {
    try { return scope.get?.(name) } catch { return undefined }
  }
  const uiWorkspace = get('uiWorkspace')
  const workspaces = get('workspaces')
  const sessions = get('sessions')
  const remoteSession = get('remote.session')
  return {
    ...(workspaces?.list ? { pinSource: workspaces.list } : {}),
    ...(uiWorkspace?.pinSession ? { pin: (id) => uiWorkspace.pinSession(id) } : {}),
    ...(uiWorkspace?.unpinSession ? { unpin: (id) => uiWorkspace.unpinSession(id) } : {}),
    ...(uiWorkspace?.unarchiveSession ? { unarchive: (id) => uiWorkspace.unarchiveSession(id) } : {}),
    ...(sessions?.using ? {
      rename: async (id, title) => {
        const result = await sessions.using(id, { source: 'workspaceOperation' }, (reference: any) => reference.binding.session.rename(title))
        if (result && typeof result === 'object' && 'ok' in result && result.ok === false) throw new Error(String(result.error?.message ?? 'The session could not be renamed'))
      },
    } : {}),
    ...(remoteSession?.openWorkspacePath ? {
      reveal: async (path) => {
        const result = await remoteSession.openWorkspacePath({ path, action: 'reveal' })
        if (!result?.ok) throw new Error(String(result?.error?.message ?? 'The folder could not be revealed'))
      },
    } : {}),
  }
}

/** Open Logs at this session tree's caller filter. */
export function showSessionCalls(api: LayerfsApi, sessionId: string): void {
  openLogs(api, { by: sessionCallerFilter(sessionId) })
}

/**
 * The rename dialog shared by the menu item and double-click, with DSH's rules:
 * an unnamed session starts from an empty draft, an empty draft cannot be
 * saved, and an unchanged title can (it keeps the automatic title as chosen).
 */
export function RenameSessionDialog({ sessionId, title, t, rename, onClose }: {
  sessionId: string
  /** The session's own title; empty when it has none (not the row's "Untitled" word). */
  title: string
  t: ListT
  rename: (sessionId: string, title: string) => Promise<void>
  onClose(): void
}): ReactNode {
  const [draft, setDraft] = useState(title)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const trimmed = draft.trim()
  const submit = async () => {
    if (!trimmed || busy) return
    setBusy(true)
    setError(null)
    try {
      await rename(sessionId, trimmed)
      onClose()
    } catch (e) {
      setError(String((e as Error)?.message ?? e))
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    const input = globalThis.document?.querySelector<HTMLInputElement>('[data-layerfs-rename-input]')
    input?.focus()
    input?.select()
  }, [])
  return <Modal open onClose={() => { if (!busy) onClose() }} title={t('renameTitle')} closeLabel={t('close')}
    className={css.renameDialog}
    footer={<>
      <Button variant="outline" disabled={busy} onClick={onClose}>{t('cancel')}</Button>
      <Button variant="primary" disabled={!trimmed || busy} aria-busy={busy || undefined} onClick={() => void submit()}>{t('renameAction')}</Button>
    </>}>
    <form onSubmit={(e) => { e.preventDefault(); void submit() }}>
      <Input value={draft} disabled={busy} aria-label={t('renameTitle')} data-layerfs-rename-input=""
        onChange={(e) => setDraft(e.target.value)} />
      {error ? <div className={css.rowNotice} role="alert">{error}</div> : null}
      <button type="submit" hidden tabIndex={-1} />
    </form>
  </Modal>
}

/** The session row's More menu, also opened by right-clicking the row. */
export function SessionRowMenu({ sessionId, title, pinned, canPin, canArchive, canDelete, canReveal, t, open, setOpen, onPin, onRename, onFork, onCopy, onReveal, onCalls, onArchive, onDelete }: {
  sessionId: string
  title: string
  pinned: boolean
  canPin: boolean
  canArchive: boolean
  canDelete: boolean
  canReveal: boolean
  t: ListT
  open: boolean
  setOpen(open: boolean): void
  onPin(): void
  onRename(): void
  onFork(): void
  onCopy(): void
  onReveal(): void
  onCalls(): void
  onArchive(): void
  onDelete(): void
}): ReactNode {
  const close = () => setOpen(false)
  const choose = (run: () => void) => () => { close(); run() }
  return <Menu open={open} onClose={close} align="end" portal autoFocus dense listClassName={css.sessionMenu}
    anchor={<Button variant="ghost" size="sm" className={css.sessionMore} aria-label={t('sessionMore', { session: title })} title={t('sessionMore', { session: title })}
      aria-haspopup="menu" aria-expanded={open} data-session-menu-button={sessionId}
      icon={<IconEllipsisOutlineRegular size={16} />} onClick={(e) => { e.stopPropagation(); setOpen(!open) }} />}>
    {canPin ? <MenuItemButton icon={pinned ? <IconPinFillRegular size={14} /> : <IconPinOutlineRegular size={14} />} onSelect={choose(onPin)}>
      {t(pinned ? 'unpinSession' : 'pinSession')}
    </MenuItemButton> : null}
    <MenuItemButton icon={<IconEditOutlineRegular size={14} />} onSelect={choose(onRename)}>{t('renameSession')}</MenuItemButton>
    <MenuItemButton icon={<IconBranchOutlineRegular size={14} />} onSelect={choose(onFork)}>{t('forkSession')}</MenuItemButton>
    <MenuItemButton separatorBefore icon={<IconCopyOutlineRegular size={14} />} onSelect={choose(onCopy)}>{t('copySessionId')}</MenuItemButton>
    {canReveal ? <MenuItemButton icon={<IconFolderOpenOutlineRegular size={14} />} onSelect={choose(onReveal)}>{t('revealScratch')}</MenuItemButton> : null}
    <MenuItemButton icon={<IconBranchOutlineRegular size={14} />} onSelect={choose(onCalls)}>{t('showLayerfsCalls')}</MenuItemButton>
    {canArchive ? <MenuItemButton separatorBefore icon={<IconArchiveOutlineRegular size={14} />} onSelect={choose(onArchive)}>{t('archiveSessionMenu')}</MenuItemButton> : null}
    {canDelete ? <MenuItemButton separatorBefore={!canArchive} danger icon={<IconTrashOutlineRegular size={14} />} onSelect={choose(onDelete)}>{t('deleteSessionMenu')}</MenuItemButton> : null}
  </Menu>
}
