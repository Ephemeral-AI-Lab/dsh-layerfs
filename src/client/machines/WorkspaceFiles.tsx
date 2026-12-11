/**
 * A Workspace's Files tab (beside Terminal and Changes in the Workspaces IDE,
 * TerminalPane.tsx): one folder of the Workspace as it is now (GET /api/workspaces/:ws/files: the committed folder
 * with the Workspace's changes laid over it), each changed entry marked, a
 * folder with changes below it showing how many, and the chosen file below:
 * as it is now, or as a diff with its committed side when it was modified
 * (POST /api/workspaces/:ws/change, the Changes panel's read). Reads follow
 * the data loading rules: `tick` (a command ended, a commit) rereads the
 * folder and the file in the background and keeps what is shown meanwhile.
 */
import { useState, type ReactNode } from 'react'
import { Button, FileTypeIcon, IconCloseOutlineRegular, IconFolderCloseRegular, IconRefreshOutlineRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import { enc } from '../api.ts'
import { shortId } from '../files/format.ts'
import { useQuery } from '../files/use-query.ts'
import { Refusal } from '../ui/index.tsx'
import { useMachinesContext } from './context.tsx'
import { foldedDiff } from './line-diff.ts'
import { bytes, type WorkspaceInfo } from './model.ts'
import { MARK, PathParts, Row, type ChangeSide, type ChangeView, type Kind } from './WorkspaceChanges.tsx'
import css from './terminal.module.css'

interface FolderEntry { name: string, path: string, type: 'file' | 'dir', change: Kind | null, inside: number }
interface WorkspaceFolder { path: string, items: FolderEntry[], at: string | null, cut: boolean, partial: boolean }

const parentOf = (path: string) => (path.lastIndexOf('/') > 0 ? path.slice(0, path.lastIndexOf('/')) : '/')

export function WorkspaceFiles({ ws, tick }: { ws: WorkspaceInfo, tick: unknown }): ReactNode {
  const { t, api, refusal } = useMachinesContext()
  const [dir, setDir] = useState('/')
  const [picked, setPicked] = useState<FolderEntry | null>(null)
  const project = ws.project ?? null
  const folder = useQuery(
    () => api.call<WorkspaceFolder>('GET', `/api/workspaces/${enc(ws.ws)}/files?path=${enc(dir)}&project=${enc(project ?? '')}&branch=${enc(ws.branch)}${ws.base ? `&at=${enc(ws.base)}` : ''}`),
    [api, ws.ws, dir, project, ws.branch, ws.base], { refresh: [tick], cache: `ws-files:${ws.ws}:${dir}`, enabled: project !== null },
  )
  const view = folder.data?.path === dir ? folder.data : undefined
  const at = view?.at ?? ws.base ?? null
  const crumbs = dir === '/' ? [] : dir.slice(1).split('/')
  const open = (entry: FolderEntry) => {
    if (entry.type === 'dir' && entry.change !== 'removed') { setDir(entry.path); setPicked(null) } else setPicked(entry)
  }
  let list: ReactNode
  if (project === null) list = <p className={css.wcNote}>{t('wfNoProject')}</p>
  else if (folder.error != null && !view) list = <div className={css.wcNote}><Refusal error={folder.error} labels={refusal} compact /></div>
  else if (!view) list = <p className={css.wcNote}>{t('wfReading')}</p>
  else list = (
    <div className={css.wcList} role="list" aria-label={dir} data-ws-files-list={dir}>
      {dir !== '/' && (
        <button type="button" role="listitem" className={css.wcFile} onClick={() => { setDir(parentOf(dir)); setPicked(null) }} data-ws-files-up>
          <span className={css.wcMark} aria-hidden="true" />
          <span className={css.wcPath}>..</span>
        </button>
      )}
      {view.items.length === 0 && <p className={css.wcGroup}>{t('wfEmpty')}</p>}
      {view.items.map((entry) => (
        <button key={entry.path} type="button" role="listitem" className={css.wcFile} aria-current={picked?.path === entry.path || undefined}
          data-ws-file={entry.type} data-ws-change={entry.change ?? undefined} data-removed={entry.change === 'removed' || undefined} onClick={() => open(entry)}>
          <span className={css.wcMark} data-op={entry.change ?? undefined} aria-hidden="true">{entry.change ? MARK[entry.change] : ''}</span>
          {entry.type === 'dir' ? <span className={css.wfIcon}><IconFolderCloseRegular size={14} /></span> : <span className={css.wfIcon}><FileTypeIcon path={entry.name} size={14} /></span>}
          <span className={css.wcPath} title={entry.path}>{entry.name}</span>
          {entry.inside > 0 && <span className={css.wcSince} title={t(entry.inside === 1 ? 'wfInsideOne' : 'wfInside', { n: String(entry.inside) })}>{entry.inside}</span>}
        </button>
      ))}
      {view.cut && <p className={css.wcGroup}>{t('wfCut', { n: String(view.items.length) })}</p>}
      {view.partial && <p className={css.wcGroup}>{t('wcUnnamed')}</p>}
    </div>
  )
  return (
    <aside className={css.wc} aria-label={t('wfTitle')} data-ws-files-panel={ws.ws}>
      <header className={css.wcHead}>
        <span className={css.wcTitle}>{t('wfTitle')}</span>
        <nav className={css.wfCrumbs} aria-label={t('wfWhere')}>
          <button type="button" className={css.wfCrumb} onClick={() => { setDir('/'); setPicked(null) }} aria-current={dir === '/' || undefined}>/</button>
          {crumbs.map((name, i) => {
            const path = '/' + crumbs.slice(0, i + 1).join('/')
            return <button key={path} type="button" className={css.wfCrumb} onClick={() => { setDir(path); setPicked(null) }} aria-current={path === dir || undefined}>{name}</button>
          })}
        </nav>
        <span className={css.spacer} />
        {at && <span className={css.wcSince}>{t('wfSince', { commit: shortId(at) })}</span>}
        <Tooltip label={t('wfRefresh')}>
          <Button size="sm" className={css.iconButton} aria-label={t('wfRefresh')} disabled={folder.loading} icon={<IconRefreshOutlineRegular size={14} />} onClick={folder.reload} />
        </Tooltip>
      </header>
      {list}
      {picked
        ? <FilePreview key={picked.path} ws={ws} entry={picked} at={at} tick={tick} />
        : view && <p className={css.wcPlaceholder}>{view.items.length > 0 ? t('wfPick') : ''}</p>}
    </aside>
  )
}

/** `onClose`: a close button in its header (a machine's Files tab, where the preview is the whole file pane). */
export function FilePreview({ ws, entry, at, tick, onClose }: { ws: WorkspaceInfo, entry: FolderEntry, at: string | null, tick: unknown, onClose?: (() => void) | undefined }): ReactNode {
  const { t, api, refusal } = useMachinesContext()
  const folder = entry.type === 'dir'
  // an entry as committed is read as modified: both sides, the same text
  const change: Kind = entry.change ?? 'modified'
  const read = useQuery(() => api.call<ChangeView>('POST', `/api/workspaces/${enc(ws.ws)}/change`, { path: entry.path, change, project: ws.project ?? null, branch: ws.branch, at }),
    [api, ws.ws, entry.path, change, at], { refresh: [tick], enabled: !folder })
  const [mode, setMode] = useState<'now' | 'diff'>(entry.change === 'modified' ? 'diff' : 'now')
  const view = read.data
  const side: ChangeSide | null = view ? (entry.change === 'removed' ? view.before : view.after) : null
  const canDiff = entry.change === 'modified'
  const diff = canDiff && view && !view.before?.binary && !view.after?.binary ? foldedDiff(view.before?.text, view.after?.text) : null
  const size = (s: ChangeSide | null | undefined) => (s?.size != null ? bytes(s.size) : '—')
  let body: ReactNode
  if (folder) body = <p className={css.wcNote}>{t('wcFolder')}</p>
  else if (read.error != null && !view) body = <div className={css.wcNote}><Refusal error={read.error} labels={refusal} compact /></div>
  else if (!view) body = <p className={css.wcNote}>{t('wcFileReading')}</p>
  else if (side?.binary || (mode === 'diff' && (view.before?.binary || view.after?.binary))) body = <p className={css.wcNote} data-ws-diff="binary">{t('wcNotText', { before: size(view.before), after: size(view.after) })}</p>
  else if (mode === 'diff' && diff) body = diff.added + diff.removed === 0
    ? <p className={css.wcNote}>{t('wcSame')}</p>
    : <div className={css.wcRows} role="table" aria-label={entry.path} data-ws-diff="lines">{diff.rows.map((row, i) => <Row key={i} row={row} />)}</div>
  else if (!side) body = <p className={css.wcNote}>{t('wcGone')}</p>
  else body = (
    <div className={css.wcRows} role="table" aria-label={entry.path} data-ws-file-text>
      {(side.text ?? '').replace(/\n$/, '').split('\n').map((text, i) => (
        <div key={i} className={css.wfLine} role="row"><span className={css.wcNum}>{i + 1}</span><span className={css.wcText}>{text}</span></div>
      ))}
    </div>
  )
  return (
    <section className={css.wcDiff} aria-label={entry.path} data-ws-file-preview={entry.path}>
      <header className={css.wcDiffHead}>
        <span className={css.wcMark} data-op={entry.change ?? undefined} aria-hidden="true">{entry.change ? MARK[entry.change] : ''}</span>
        <PathParts path={entry.path} />
        <span className={css.spacer} />
        {entry.change === 'removed' && <span className={css.wcSince}>{t('wcRemovedFile')}</span>}
        {canDiff && (
          <span className={css.wfModes} role="group" aria-label={t('wfShowAs')}>
            <button type="button" className={css.chip} aria-pressed={mode === 'now'} onClick={() => setMode('now')} data-ws-file-mode="now">{t('wfNow')}</button>
            <button type="button" className={css.chip} aria-pressed={mode === 'diff'} onClick={() => setMode('diff')} data-ws-file-mode="diff">{t('wfDiff')}</button>
          </span>
        )}
        {onClose && <Button size="sm" className={css.iconButton} aria-label={t('wfCloseFile', { name: entry.path })} icon={<IconCloseOutlineRegular size={12} />} onClick={onClose} data-ws-file-close />}
      </header>
      {body}
      {side?.truncated && <p className={css.wcNote}>{t('wcCut', { n: '1000' })}</p>}
    </section>
  )
}
