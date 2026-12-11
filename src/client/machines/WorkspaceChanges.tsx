/**
 * A Workspace's Changes tab (beside Terminal and Files in the Workspaces IDE,
 * TerminalPane.tsx): its uncommitted files as `workspace status` lists them,
 * grouped Modified, Added, Removed, and a line diff of the chosen one, its
 * committed side (`file read --at` the Commit it was mounted at) against the
 * file as it is now (POST /api/workspaces/:ws/change). The list is read page by
 * page (GET /api/workspaces/:ws/changes, LayerFS `workspace changes`): the first
 * page, then one more per Load more; a refresh rereads the pages shown. A LayerFS
 * without that call answers 501, and the list is then `workspace status`'s one
 * bounded read. LayerFS commits a whole
 * Workspace, so there is nothing to pick here: Commit stays in the header.
 * Reads follow the data loading rules: `tick` (a command ended, a commit, the
 * overlay moved) queues one more read and keeps what is shown meanwhile.
 */
import { useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { Button, IconRefreshOutlineRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import { enc, type LayerfsApi } from '../api.ts'
import { shortId } from '../files/format.ts'
import { errorCode, useQuery } from '../files/use-query.ts'
import { Refusal } from '../ui/index.tsx'
import { useMachinesContext } from './context.tsx'
import { foldedDiff, type DiffRow } from './line-diff.ts'
import { bytes, type WorkspaceInfo, type WorkspaceStatus } from './model.ts'
import css from './terminal.module.css'

export type Change = WorkspaceStatus['changes'][number]
export type Kind = Change['change']
const KINDS: readonly Kind[] = ['modified', 'added', 'removed']
export const MARK: Record<Kind, string> = { modified: 'M', added: 'A', removed: 'D' }
const GROUP = { modified: 'wcModified', added: 'wcAdded', removed: 'wcRemoved' } as const

/** The overlay rows one page reads. */
const PAGE = 500
/** Pages read on past one that added nothing (rows that name no change) before the list stops. */
const EMPTY_PAGES = 8

interface ChangesPage { items: Change[], next_cursor: string | null, partial: boolean }
/** What the list shows: its changes (each path once), where the next page starts, and the status's own fields when it came from `workspace status`. */
interface ChangeList { items: Change[], more: string | null, partial: boolean, paged: boolean, total: number | null, commit: string | null }

/** False once the host refused the paged read (a LayerFS without `workspace changes`). */
let pagedHost = true

/** The first `pages` pages of `ws`'s changes, or `workspace status`'s list on a host without paging. */
async function readChanges(api: LayerfsApi, ws: string, pages: number, base: string | null): Promise<ChangeList> {
  if (pagedHost) {
    try {
      // the Commit the Workspace was mounted at, when its record does not say
      const status = base ? null : api.call<WorkspaceStatus>('GET', `/api/workspaces/${enc(ws)}/status`).catch(() => null)
      const items: Change[] = [], seen = new Set<string>()
      let cursor: string | null = null, partial = false, read = 0, fresh = 0, empty = 0
      do {
        const page: ChangesPage = await api.call<ChangesPage>('GET', `/api/workspaces/${enc(ws)}/changes?limit=${PAGE}${cursor ? `&cursor=${enc(cursor)}` : ''}`)
        // a base file changed and then removed can come twice, on two pages: the first is the change
        fresh = 0
        for (const c of page.items) if (!seen.has(c.path)) { seen.add(c.path); items.push(c); fresh++ }
        cursor = page.next_cursor
        partial ||= page.partial
        read++
        // rows that name no change (inodes made here, named by their bindings) read on, so Load more always adds
      } while (cursor && (read < pages || (fresh === 0 && empty++ < EMPTY_PAGES)))
      return { items, more: cursor, partial, paged: true, total: null, commit: (await status)?.commit ?? null }
    } catch (e) {
      if (errorCode(e) !== 'Unsupported') throw e
      pagedHost = false
    }
  }
  const status = await api.call<WorkspaceStatus>('GET', `/api/workspaces/${enc(ws)}/status`)
  const items = status.changes ?? []
  return { items, more: null, partial: status.partial === true, paged: false, total: status.changes_count ?? items.length, commit: status.commit ?? null }
}

export interface ChangeSide { text: string | null, size: number | null, binary: boolean, truncated: boolean }
export interface ChangeView { path: string, change: Kind, before: ChangeSide | null, after: ChangeSide | null }

/** A path as folder (dimmed) and name. */
export function PathParts({ path }: { path: string }): ReactNode {
  const cut = path.lastIndexOf('/')
  const dir = cut > 0 ? path.slice(1, cut + 1) : ''
  return <span className={css.wcPath} title={path}>{dir && <span className={css.wcDir}>{dir}</span>}{path.slice(cut + 1)}</span>
}

export function WorkspaceChanges({ ws, tick }: { ws: WorkspaceInfo, tick: unknown }): ReactNode {
  const { t, api, refusal } = useMachinesContext()
  // pages shown: Load more reads one more, and a refresh rereads them all
  const [pages, setPages] = useState(1)
  const status = useQuery(() => readChanges(api, ws.ws, pages, ws.base ?? null), [api, ws.ws, pages, ws.base], { refresh: [tick], cache: `ws-changes:${ws.ws}:${pages}` })
  const [picked, setPicked] = useState<string | null>(null)
  const changes = status.data?.items ?? []
  const groups = KINDS.map((kind) => ({ kind, items: changes.filter((c) => c.change === kind).sort((a, b) => a.path.localeCompare(b.path)) })).filter((g) => g.items.length > 0)
  const current = changes.find((c) => c.path === picked) ?? groups[0]?.items[0] ?? null
  const base = ws.base ?? status.data?.commit ?? null
  const total = status.data?.total ?? changes.length
  const more = status.data?.more ?? null
  return (
    <aside className={css.wc} aria-label={t('wcTitle')} data-ws-changes-panel={ws.ws}>
      <header className={css.wcHead}>
        {/* the console's Changes segment names the view: here only what it counts and since when */}
        {status.data && <span className={css.wcCount} data-ws-changes-count>{t('wcFilesCount', { n: more ? `${total}+` : String(total) })}</span>}
        <span className={css.spacer} />
        {base && <span className={css.wcSince}>{t('wcSince', { commit: shortId(base) })}</span>}
        <Tooltip label={t('wcRefresh')}>
          <Button size="sm" className={css.iconButton} aria-label={t('wcRefresh')} disabled={status.loading} icon={<IconRefreshOutlineRegular size={14} />} onClick={status.reload} />
        </Tooltip>
      </header>
      {status.error != null && !status.data ? <div className={css.wcNote}><Refusal error={status.error} labels={refusal} compact /></div>
        : !status.data ? <p className={css.wcNote}>{t('wcReading')}</p>
          : changes.length === 0 && !more ? <p className={css.wcNote} data-ws-changes-none>{t('wcNone')}</p>
            : (
              <>
                <div className={css.wcList} role="list" aria-label={t('wcFiles')}>
                  {groups.map((g) => (
                    <div key={g.kind} role="presentation">
                      <p className={css.wcGroup}>{t(GROUP[g.kind])} · {g.items.length}</p>
                      {g.items.map((c) => (
                        <button key={c.path} type="button" role="listitem" className={css.wcFile} aria-current={c === current || undefined}
                          data-ws-change={c.change} onClick={() => setPicked(c.path)}>
                          <span className={css.wcMark} data-op={c.change} aria-hidden="true">{MARK[c.change]}</span>
                          <PathParts path={c.path} />
                        </button>
                      ))}
                    </div>
                  ))}
                  {status.data.partial && (status.data.paged
                    ? <p className={css.wcGroup}>{t('wcUnnamed')}</p>
                    : <p className={css.wcGroup}>{t('wcPartial', { n: String(changes.length), total: String(total) })}</p>)}
                  {more && (
                    <div className={css.wcMore}>
                      <Button size="sm" disabled={status.loading} onClick={() => setPages((n) => n + 1)} data-ws-changes-more>{t('wcMore')}</Button>
                    </div>
                  )}
                </div>
                {current ? <ChangeDiff key={`${current.change}:${current.path}`} ws={ws} change={current} base={base} tick={tick} /> : <p className={css.wcPlaceholder} />}
              </>
            )}
    </aside>
  )
}

function ChangeDiff({ ws, change, base, tick }: { ws: WorkspaceInfo, change: Change, base: string | null, tick: unknown }): ReactNode {
  const { t, api, refusal } = useMachinesContext()
  const folder = change.type === 'dir'
  const read = useQuery(() => api.call<ChangeView>('POST', `/api/workspaces/${enc(ws.ws)}/change`, { path: change.path, change: change.change, project: ws.project ?? null, branch: ws.branch, at: base }),
    [api, ws.ws, change.path, change.change, base], { refresh: [tick], enabled: !folder })
  const view = read.data
  const diff = view && !view.before?.binary && !view.after?.binary ? foldedDiff(view.before?.text, view.after?.text) : null
  const label = change.change === 'added' ? t('wcNewFile') : change.change === 'removed' ? t('wcRemovedFile') : t('wcCompared')
  const size = (s: ChangeSide | null) => (s?.size != null ? bytes(s.size) : '—')
  let body: ReactNode
  if (folder) body = <p className={css.wcNote}>{t('wcFolder')}</p>
  else if (read.error != null && !view) body = <div className={css.wcNote}><Refusal error={read.error} labels={refusal} compact /></div>
  else if (!view) body = <p className={css.wcNote}>{t('wcFileReading')}</p>
  else if (view.before?.binary || view.after?.binary) body = <p className={css.wcNote} data-ws-diff="binary">{t('wcNotText', { before: size(view.before), after: size(view.after) })}</p>
  else if (change.change === 'modified' && !view.before) body = <p className={css.wcNote}>{t('wcNoBase')}</p>
  else if (change.change !== 'removed' && !view.after) body = <p className={css.wcNote}>{t('wcGone')}</p>
  else if (diff && diff.added + diff.removed === 0) body = <p className={css.wcNote}>{t('wcSame')}</p>
  else body = (
    <div className={css.wcRows} role="table" aria-label={change.path} data-ws-diff="lines">
      {diff!.rows.map((row, i) => <Row key={i} row={row} />)}
    </div>
  )
  return (
    <section className={css.wcDiff} aria-label={change.path}>
      <header className={css.wcDiffHead}>
        <span className={css.wcMark} data-op={change.change} aria-hidden="true">{MARK[change.change]}</span>
        <PathParts path={change.path} />
        <span className={css.spacer} />
        {diff && diff.added + diff.removed > 0 && <span className={css.wcCounts}>{diff.added > 0 && <span data-op="added">+{diff.added}</span>}{diff.added > 0 && diff.removed > 0 && ' '}{diff.removed > 0 && <span data-op="removed">−{diff.removed}</span>}</span>}
        {!folder && <span className={css.wcSince}>{label}</span>}
      </header>
      {body}
      {(view?.before?.truncated || view?.after?.truncated) && <p className={css.wcNote}>{t('wcCut', { n: '1000' })}</p>}
    </section>
  )
}

export function Row({ row }: { row: DiffRow }): ReactNode {
  const { t } = useMachinesContext()
  if (row.op === 'skip') return <div className={css.wcSkip} role="row">{t('wcSkip', { n: String(row.count) })}</div>
  return (
    <div className={clsx(css.wcRow)} role="row" data-op={row.op === '+' ? 'added' : row.op === '-' ? 'removed' : undefined}>
      <span className={css.wcNum}>{row.left ?? ''}</span>
      <span className={css.wcNum}>{row.right ?? ''}</span>
      <span className={css.wcOp} aria-hidden="true">{row.op === ' ' ? '' : row.op === '-' ? '−' : '+'}</span>
      <span className={css.wcText}>{row.text}</span>
    </div>
  )
}
