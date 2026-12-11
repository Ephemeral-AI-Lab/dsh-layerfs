/**
 * Home's "Export…" (docs/specs/project-exports.md): a small dialog with the
 * version (Branch, Commit, its message and age), the folder and Export; then
 * the progress, Stop and the outcome in place.
 *
 * - It opens on main's head (read when it opens), so exporting main is one step.
 * - "Choose version…" grows the same dialog into a picker: the project's
 *   History map, where a Commit or a Branch tag selects a version, and a Files
 *   preview of the selected version ("View files"; choosing a Branch there
 *   selects its head). "Use this version" brings the choice back; Back, Cancel
 *   or Escape leave the version as it was.
 * - What: the whole project, or one folder or file of it. A Files view opens
 *   the dialog on the row it was asked from (`initial`), at the version it
 *   shows; "Choose…" opens the Files preview, where a row's Export picks it.
 * - Closing (or "Run in background") leaves a running export to the Home row.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Button, FileTypeIcon, IconChevronLeftOutlineRegular, IconBranchOutlineRegular, IconCloseOutlineRegular, IconFolderCloseRegular, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import { ago, shortId } from '../files/format.ts'
import { ProjectFiles } from '../files/ProjectFiles.tsx'
import { ProjectHistory, type HistorySelection } from '../files/ProjectHistory.tsx'
import { Loading } from '../files/States.tsx'
import type { CommitInfo, Translate } from '../files/types.ts'
import { enc, type LayerfsApi } from '../api.ts'
import { Contained, toneScope } from '../ui/index.tsx'
import { EASE_OPEN, cancelMotion, fade, motionMs } from '../ui/flip.ts'
import { ExportProgress, FolderCard, folderError } from './Export.tsx'
import { dismissExport, lastFolder, leaf, running, startExport, suggestedName, useExport, versionHeader, type ExportTarget } from './model.ts'
import css from './ExportDialog.module.css'

type Mode = 'form' | 'map' | 'files'

const errorText = (e: unknown): string => String((e as { message?: string })?.message ?? e)
const same = (a: HistorySelection | null, b: HistorySelection) => !!a && a.branch === b.branch && a.commit === b.commit && a.head === b.head

/**
 * One version's Commit (its message and time), read once per version shown.
 * `seed` is the head's header that came with the Branch read: showing it costs
 * no second read when the dialog opens.
 */
function useCommit(api: LayerfsApi, project: string, sel: HistorySelection | null, seed: { key: string, item: CommitInfo } | null): CommitInfo | null {
  const [info, setInfo] = useState<{ key: string, item: CommitInfo } | null>(null)
  const key = sel ? `${sel.branch}\u0000${sel.commit}` : ''
  const seedKey = seed?.key
  useEffect(() => {
    if (!sel) return
    if (seed && seed.key === key) { setInfo(seed); return }
    let live = true
    void versionHeader(api, project, sel.branch, sel.commit).then((d) => { if (live && d?.item) setInfo({ key, item: d.item }) }, () => {})
    return () => { live = false }
  }, [api, project, key, seedKey])
  return info?.key === key ? info.item : null
}

export function ExportDialog({ api, t, project, initial, onClose }: { api: LayerfsApi, t: Translate, project: string, initial?: ExportTarget | undefined, onClose: () => void }): ReactNode {
  const name = project.slice(project.indexOf('/') + 1)
  const [mode, setMode] = useState<Mode>('form')
  // the version exported, and the one the picker holds until "Use this version"
  const [chosen, setChosen] = useState<HistorySelection | null>(initial ? { branch: initial.branch, commit: initial.commit, head: initial.head } : null)
  // the one folder or file exported (`/src/app`); null is the whole project
  const [path, setPath] = useState<string | null>(initial?.path || null)
  // a path's kind is known only where it was picked: a folder or a file icon
  const [pathIsDir, setPathIsDir] = useState(initial?.dir ?? true)
  const [pick, setPick] = useState<HistorySelection | null>(null)
  // the version the Files preview opened on (it reports what it shows after)
  const [filesAt, setFilesAt] = useState<HistorySelection | null>(null)
  // where the Files preview's Back returns: the History map, or the form ("Choose…")
  const [filesFrom, setFilesFrom] = useState<'map' | 'form'>('map')
  const [readError, setReadError] = useState<string | null>(null)
  const [folder, setFolder] = useState(lastFolder)
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [jobId, setJobId] = useState<string | null>(null)
  // main's head and its header, from the one read the dialog opens with
  const [head, setHead] = useState<{ key: string, item: CommitInfo } | null>(null)
  const job = useExport(api, jobId)
  const commit = useCommit(api, project, chosen, head)
  const size = mode === 'form' ? 'small' : 'large'

  // The frame (DSH's Modal) takes its new size at once; our body reveals into
  // it, so nothing animates the dialog's width. Not on first open: the Modal
  // has its own entrance.
  const bodyRef = useRef<HTMLDivElement>(null)
  const shownSize = useRef(size)
  useLayoutEffect(() => {
    const el = bodyRef.current
    if (!el || shownSize.current === size) return
    shownSize.current = size
    cancelMotion(el)
    fade(el, 'in', { duration: motionMs('panel'), easing: EASE_OPEN, rise: size === 'large' ? 6 : -6 })
  }, [size])

  useEffect(() => {
    let live = true
    // One round trip: the Branch's head and that Commit's header (`with=commit`).
    // The version list is read only when "Choose version…" opens its picker.
    void api.call<{ commit?: string, item?: CommitInfo }>('GET', `/api/projects/${enc(project)}/branches?branch=main&with=commit`).then(
      (b) => {
        if (!live || typeof b?.commit !== 'string') return
        setChosen((s) => s ?? { branch: 'main', commit: b.commit!, head: true })
        if (b.item) setHead({ key: `main\u0000${b.commit}`, item: b.item })
      },
      (e) => { if (live) setReadError(errorText(e)) },
    )
    return () => { live = false }
  }, [api, project])

  const target = chosen ? suggestedName(project, chosen.branch, chosen.head && chosen.branch === 'main' ? null : chosen.commit, path) : path ? leaf(path) : name
  const problem = tried ? folderError(folder, t) : null
  const submit = async () => {
    setTried(true)
    if (!chosen || folderError(folder, t) || busy) return
    setBusy(true)
    setError(null)
    try {
      const made = await startExport(api, { project, branch: chosen.branch, commit: chosen.commit, ...(path ? { path } : {}), folder: folder.trim(), name: target })
      setJobId(made.id)
    } catch (e) { setError(errorText(e)) } finally { setBusy(false) }
  }

  const openPicker = () => { setPick(chosen); setMode('map') }
  const backToForm = () => setMode('form')
  const usePick = () => { if (pick) setChosen(pick); setMode('form') }
  const choose = (s: HistorySelection) => setPick((old) => (same(old, s) ? old : s))
  const viewFiles = (s: HistorySelection) => { choose(s); setFilesAt(s); setFilesFrom('map'); setMode('files') }
  // "Choose…": the Files preview at the version chosen; a row's Export there brings its path and version back
  const choosePath = () => { if (chosen) { setPick(chosen); setFilesAt(chosen); setFilesFrom('form'); setMode('files') } }
  const usePath = (picked: ExportTarget) => {
    setChosen({ branch: picked.branch, commit: picked.commit, head: picked.head })
    setPath(picked.path || null)
    setPathIsDir(picked.dir ?? true)
    setMode('form')
  }
  // Escape inside the picker goes back to the form; in the form it closes
  const close = () => { if (mode === 'form') onClose(); else backToForm() }

  const form = (
    <>
      <header className={css.head}>
        <h2 className={css.title}>{t('export_title', { name })}</h2>
        <Button variant="ghost" size="sm" className={css.close} icon={<IconCloseOutlineRegular size={16} />} aria-label={t('export_close')} title={t('export_close')} onClick={onClose} />
      </header>
      <div className={css.formBody}>
        <div className={css.section}>
          <span className={css.label}>{t('export_what')}</span>
          <div className={css.what} data-export-path={path ?? '/'}>
            {path ? (
              <span className={css.pathChip} title={path}>
                {pathIsDir ? <IconFolderCloseRegular size={14} /> : <FileTypeIcon path={leaf(path)} size={14} />}
                <code className={css.mono}>{path}</code>
              </span>
            ) : <span className={css.cardTitle}>{t('export_whole')}</span>}
            {!job ? (
              <span className={css.whatActions}>
                {path ? <Button variant="ghost" size="sm" data-export-whole="" onClick={() => setPath(null)}>{t('export_whole')}</Button> : null}
                <Button variant="outline" size="sm" disabled={!chosen} data-export-choose-path="" onClick={choosePath}>{t('export_choosePath')}</Button>
              </span>
            ) : null}
          </div>
        </div>
        <div className={css.section}>
          <span className={css.label}>{t('export_version')}</span>
          <div className={css.card} data-export-version={chosen ? `${chosen.branch}@${chosen.commit}` : ''}>
            <span className={css.cardIcon}><IconBranchOutlineRegular size={18} /></span>
            <span className={css.cardBody}>
              <span className={css.cardTitle}>{chosen?.branch ?? 'main'}{chosen?.head ? <span className={css.muted}> · {t('export_latest')}</span> : null}</span>
              <span className={css.sub} title={commit?.message || undefined}>
                <code className={css.mono}>{chosen ? shortId(chosen.commit) : '…'}</code>
                {commit?.message ? ` · ${commit.message}` : ''}
                {commit?.at ? ` · ${ago(commit.at, Date.now(), t)}` : ''}
              </span>
            </span>
            {!job ? <Button variant="outline" size="sm" disabled={!chosen} data-export-choose="" onClick={openPicker}>{t('export_chooseVersion')}</Button> : null}
          </div>
          {readError ? <p className={css.error} role="alert">{readError}</p> : null}
        </div>
        {job ? (
          <ExportProgress api={api} job={job} t={t} onAgain={() => { setJobId(null); setTried(false) }} onChangeFolder={() => setJobId(null)}
            onClose={() => { void dismissExport(api, job.id); onClose() }} />
        ) : (
          <>
            <FolderCard api={api} t={t} folder={folder} onFolder={setFolder} name={target} error={problem} />
            {error ? <p className={css.error} role="alert">{error}</p> : null}
          </>
        )}
      </div>
      <footer className={css.footer}>
        {!job ? (
          <>
            <Button variant="outline" onClick={onClose}>{t('export_cancel')}</Button>
            <Button variant="primary" disabled={!chosen || busy} aria-busy={busy || undefined} data-export-start="" onClick={() => void submit()}>{t('export_start')}</Button>
          </>
        ) : running(job) ? <Button variant="outline" onClick={onClose}>{t('export_background')}</Button> : null}
      </footer>
    </>
  )

  const picker = (
    <>
      <header className={css.head}>
        <Button variant="ghost" size="sm" icon={<IconChevronLeftOutlineRegular size={16} />} aria-label={t('export_back')} title={t('export_back')}
          data-export-back="" onClick={mode === 'files' && filesFrom === 'map' ? () => setMode('map') : backToForm} />
        <h2 className={css.title}>{mode === 'files' ? t('export_filesAt') : t('export_pickTitle')}</h2>
        {mode === 'map' && pick ? (
          <Button variant="outline" size="sm" className={css.headAction} data-export-view-files="" onClick={() => viewFiles(pick)}>{t('export_viewFiles')}</Button>
        ) : <span className={css.headAction} />}
      </header>
      <div className={css.pane} data-export-mode={mode}>
        {!pick ? <Loading label={t('files_loading')} className={css.center} />
          : mode === 'map' ? (
            <ProjectHistory api={api} project={project} t={t} initialBranch={pick.branch} initialCommit={pick.commit} className={css.fill} exportChip={false}
              onSelectionChange={choose}
              inspectorAction={(s) => <Button variant="outline" size="sm" onClick={() => viewFiles(s)}>{t('export_viewFiles')}</Button>} />
          ) : (
            <ProjectFiles key={`${filesAt?.branch ?? pick.branch}\u0000${filesAt?.commit ?? pick.commit}`} api={api} project={project} t={t} className={css.fill}
              initialBranch={(filesAt ?? pick).branch} initialPin={(filesAt ?? pick).head ? undefined : (filesAt ?? pick).commit}
              initialPath={path && !pathIsDir ? path : undefined}
              onVersionChange={choose} onExport={usePath} />
          )}
      </div>
      <footer className={css.pickBar}>
        <span className={css.picked} data-export-pick={pick ? `${pick.branch}@${pick.commit}` : ''}>
          {t('export_selected')} <b className={css.pickedBranch}>{pick?.branch ?? ''}</b> <code className={css.mono}>@ {pick ? shortId(pick.commit) : '…'}</code>
          {pick?.head ? <span className={css.latest}> {t('export_latest')}</span> : null}
        </span>
        <Button variant="outline" size="sm" onClick={backToForm}>{t('export_cancel')}</Button>
        <Button variant="primary" size="sm" disabled={!pick} data-export-use="" onClick={usePick}>{t('export_useVersion')}</Button>
      </footer>
    </>
  )

  return (
    <Contained>
      <Modal open headless onClose={close} title={t('export_title', { name })} className={`${toneScope} ${css.dialog}`}>
        <div ref={bodyRef} className={css.body} data-export-dialog={project} data-export-size={size}>
          {mode === 'form' ? form : picker}
        </div>
      </Modal>
    </Contained>
  )
}
