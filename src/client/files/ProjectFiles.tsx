/**
 * A project's saved files: a Branch selector, the folder tree (folders read as
 * they open), the open files as tabs, and the selected file read-only. Shared
 * by Storage's project page and the per-session LayerFS panel.
 */
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { Button, FileTypeIcon, IconCloseOutlineRegular, IconDownloadOutlineRegular, IconFlatListOutlineRegular, IconSearchOutlineRegular, Input } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ExportTarget } from '../exports/model.ts'
import type { LayerfsApi } from '../api.ts'
import { removesMachine } from '../../shared/doctor.ts'
import { filesApi } from './api.ts'
import { BranchPicker } from './BranchPicker.tsx'
import { FileTree, treeLabels, useFolders } from './FileTree.tsx'
import { FileViewer, type FileMode } from './FileViewer.tsx'
import { shortId } from './format.ts'
import { EmptyState, ErrorState, Loading } from './States.tsx'
import type { BranchInfo, FsEntry, Translate } from './types.ts'
import { useQuery } from './use-query.ts'
import css from './Files.module.css'

export interface ProjectFilesProps {
  api: LayerfsApi
  /** The project key, `<store>/<project>`. */
  project: string
  t: Translate
  /** The Branch to open on (default main). */
  initialBranch?: string | undefined
  /** A saved id to browse instead of the Branch's head. */
  initialPin?: string | undefined
  /** A file to open first. */
  initialPath?: string | undefined
  /** Changes when the project may have changed: open folders and files read again. */
  tick?: number | undefined
  /** Tells the caller which Branch is shown. */
  onBranchChange?: ((branch: string) => void) | undefined
  /** Tells the caller the version shown: the Branch, the saved id read (a pin, else the Branch's head) and whether it is the head. */
  onVersionChange?: ((version: { branch: string, commit: string, head: boolean }) => void) | undefined
  /** Offers Export on each row and on the open file: that path at the version shown. */
  onExport?: ((target: ExportTarget) => void) | undefined
  className?: string | undefined
}

export function ProjectFiles(props: ProjectFilesProps): ReactNode {
  const { api, project, t } = props
  const [pos, setPos] = useState<number | string>(0)
  const [branches, setBranches] = useState<BranchInfo[]>([])
  const query = useQuery(() => filesApi.branches(api, project, pos), [api, project, pos], { refresh: [props.tick], cache: `branches:${project}:${pos}` })
  useEffect(() => {
    if (query.data) setBranches((all) => [...new Map([...(pos ? all : []), ...query.data!.items].map((b) => [b.name, b])).values()])
  }, [query.data, pos])
  if (query.error && !query.data) {
    // a refusal is a word, LayerFS's message as its tip, and its fix (a chain step by step) or Repair as the one action (UI pass 3 R FAIL 3);
    // a Store blocked by a broken machine reads `Blocked · <m> broken`, whether LayerFS answers Failed with the machine's fix or a blocked refusal
    return <ErrorState title={t('files_readFailed', { what: project })} error={query.error} retryLabel={t('files_retry')} onRetry={query.reload}
      fixWord={(fix) => (fix.kind === 'connection' ? t('files_noSavedLogin') : removesMachine(fix) ? t('files_blockedMachine', { machine: removesMachine(fix)! }) : null)}
      blockedWord={(b) => (b?.machine ? t('files_blockedMachine', { machine: b.machine }) : b ? t('files_blocked') : null)}
      fixLabel={t('files_fix')} inTheWay={t('files_inTheWay')} />
  }
  // Progressive: with a Branch to open, its folder tree loads at once (at its tip) while the
  // Branch list is still on its way; the list fills the picker when it arrives.
  if (!query.data && !props.initialBranch) return <Loading label={t('files_readingFiles')} className={css.pad} />
  const shown = branchesShown(query.data ? branches : null, props.initialBranch)
  if (!shown.length) return <EmptyState title={t('files_noBranches')} />
  return (
    <FilesFrame key={project} {...props} branches={shown}
      more={query.data?.next != null ? () => setPos(query.data!.next!) : undefined} />
  )
}

/** A Branch known only by name until the Branch list arrives (read at its tip). */
const provisional = (name: string): BranchInfo => ({ name, head: null, parent: null, forkedFrom: null, state: 'open', commits: null })

/**
 * The Branches the picker offers: the list read so far (null: none yet), with the
 * Branch the view opens on added by name while the list lacks it (before it
 * arrives, or a session Branch a restore just made that a kept list predates),
 * so the view opens there instead of falling back to main.
 */
export function branchesShown(listed: readonly BranchInfo[] | null, initialBranch: string | undefined): BranchInfo[] {
  if (!listed) return initialBranch ? [provisional(initialBranch)] : []
  if (!initialBranch || !listed.length || listed.some((b) => b.name === initialBranch)) return [...listed]
  return [...listed, provisional(initialBranch)]
}

/** Browse one exact saved version without exposing internal branch controls. */
export function SavedProjectFiles(props: Pick<ProjectFilesProps, 'api' | 'project' | 't'> & { version: string }): ReactNode {
  const branches: BranchInfo[] = [{ name: 'main', head: props.version, parent: null, forkedFrom: null, state: 'open', commits: null }]
  return <FilesFrame key={`${props.project}:${props.version}`} {...props} initialBranch="main" initialPin={props.version} branches={branches} more={undefined} savedOnly />
}

/** The project view's row order: folders first, then by name. */
const byKind = (a: FsEntry, b: FsEntry) => Number(b.kind === 'dir') - Number(a.kind === 'dir') || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)

/**
 * Where focus goes when the reader opens or closes the tree drawer: into the
 * drawer (the open file's row, else the first row, else the find field) when it
 * opens, back to the toggle when it closes. Only a change the reader asked for
 * moves focus; nothing moves when the drawer is not shown (a wide Files frame).
 */
export function drawerFocusTarget(open: boolean, side: HTMLElement | null, toggle: HTMLElement | null): HTMLElement | null {
  if (!open) return toggle
  return side?.querySelector<HTMLElement>('[data-active]')
    ?? side?.querySelector<HTMLElement>('[data-tree-key], [role="tree"] button')
    ?? side?.querySelector<HTMLElement>('input')
    ?? null
}

export function FilesFrame({ api, project, t, branches, initialBranch, initialPin, initialPath, tick = 0, onBranchChange, onVersionChange, onExport, className, more, savedOnly = false }: ProjectFilesProps & { branches: BranchInfo[], more: (() => void) | undefined, savedOnly?: boolean }) {
  // an open that names its Branch keeps it, on the loaded page of Branches or not (the list is paged): a save
  // opened from History stayed pinned while the page fell back to main, and History of main at a save that is
  // not in main's history was refused, "Could not read …" (verification pass 2026-12-11)
  const [ref, setRef] = useState(() => (initialBranch && (branches.some((b) => b.name === initialBranch) || initialPin || more) ? initialBranch : branches.find((b) => b.name === 'main')?.name ?? branches[0]!.name))
  const [pin, setPin] = useState<string | undefined>(initialPin)
  const head = branches.find((b) => b.name === ref)?.head ?? undefined
  const at = pin ?? head
  const read = useCallback((path: string, pos?: string) => filesApi.list(api, project, ref, path, at, pos), [api, project, ref, at])
  const { dirs, nexts, load, reset } = useFolders<FsEntry, string>(read)
  const [open, setOpen] = useState<Set<string>>(() => new Set(initialPath ? parentsOf(initialPath) : []))
  const [tabs, setTabs] = useState<string[]>(initialPath ? [initialPath] : [])
  const [active, setActive] = useState<string | undefined>(initialPath)
  const [query, setQuery] = useState('')
  // At tablet and phone widths the folder tree is a drawer over the file, so the
  // open file keeps the width; it opens on the row of the file in view.
  const [treeOpen, setTreeOpenState] = useState(false)
  const treeId = useId()
  const treeScroll = useRef<HTMLDivElement>(null)
  const side = useRef<HTMLElement>(null)
  const treeToggle = useRef<HTMLButtonElement>(null)
  // Set when the reader opens or closes the drawer; the effect below then moves focus.
  const askedFocus = useRef(false)
  const setTreeOpen = (next: boolean) => {
    if (next === treeOpen) return
    askedFocus.current = true
    setTreeOpenState(next)
  }
  // Code, Blame or History stays chosen across files.
  const [mode, setMode] = useState<FileMode>('code')
  const openRef = useRef(open)
  openRef.current = open
  useEffect(() => { if (at) onVersionChange?.({ branch: ref, commit: at, head: !pin || pin === head }) }, [ref, at, head, pin])

  // Another Branch or pinned version starts the tree over. The Branch's head moving (new
  // saves) or a refresh rereads the open folders in place, keeping what is on screen.
  const shown = useRef<string | null>(null)
  useEffect(() => {
    const same = shown.current === `${ref}\u0000${pin ?? ''}`
    shown.current = `${ref}\u0000${pin ?? ''}`
    reset(!same)
    for (const path of ['/', ...openRef.current]) load(path, null, same)
    return () => reset(false)
  }, [load])
  const firstTick = useRef(tick)
  useEffect(() => {
    if (tick === firstTick.current) return
    for (const path of ['/', ...openRef.current]) load(path, null, true)
  }, [tick])

  const root = dirs.get('/')
  const greeted = useRef(false)
  useEffect(() => {
    if (greeted.current || !Array.isArray(root)) return
    greeted.current = true
    const readme = root.find((e) => e.kind === 'file' && /^readme(\.md|\.txt)?$/i.test(e.name))
    if (readme && tabs.length === 0) { setTabs([readme.path]); setActive(readme.path) }
  }, [root, tabs.length])

  const toggle = (path: string) => {
    const next = new Set(open)
    if (next.has(path)) next.delete(path)
    else { next.add(path); if (!Array.isArray(dirs.get(path))) load(path) }
    setOpen(next)
  }
  const openFile = (entry: FsEntry) => {
    setTabs((all) => (all.includes(entry.path) ? all : [...all, entry.path]))
    setActive(entry.path)
    setTreeOpen(false)
  }
  const closeFile = (path: string) => {
    const next = tabs.filter((p) => p !== path)
    setTabs(next)
    if (active === path) setActive(next.at(-1))
  }
  const choose = (name: string) => { setRef(name); setPin(undefined); onBranchChange?.(name) }
  // Export: the row's path at the version on screen (its saved id, so a Branch that moves changes nothing)
  const exportButton = (path: string, dir: boolean, size: number) => {
    if (!onExport || !at) return undefined
    const label = t('export_this', { name: path.split('/').pop() || path })
    return (
      <button type="button" className={css.rowAction} aria-label={label} title={label} data-files-export={path}
        onClick={(e) => { e.stopPropagation(); onExport({ branch: ref, commit: at, head: !pin || pin === head, path, dir }) }}>
        <IconDownloadOutlineRegular size={size} />
      </button>
    )
  }
  const exportRow = onExport && at ? (entry: FsEntry) => ({ trailing: exportButton(entry.path, entry.kind === 'dir', 14) }) : undefined
  // Focus follows the drawer: in when it opens, back to its toggle when it closes
  // (Esc, its close button, a file opened from it). A wide frame shows no drawer
  // and no toggle; a hidden element takes no focus, so nothing moves there.
  useEffect(() => {
    if (!askedFocus.current) return
    askedFocus.current = false
    const target = drawerFocusTarget(treeOpen, side.current, treeToggle.current)
    if (target && target.offsetParent !== null) target.focus({ preventScroll: true })
  }, [treeOpen])
  // A drawer opened elsewhere in the tree comes back to the file on screen:
  // the row is scrolled into the drawer, never the page.
  useEffect(() => {
    if (!treeOpen) return
    const box = treeScroll.current
    const row = box?.querySelector<HTMLElement>('[data-active]')
    if (!box || !row) return
    const r = row.getBoundingClientRect()
    const b = box.getBoundingClientRect()
    if (r.top < b.top || r.bottom > b.bottom) box.scrollTop += r.top - b.top - 8
  }, [treeOpen, active, ref, at])

  return (
    <div className={clsx(css.frameWrap, className)}><div className={css.frame}>
      <aside ref={side} id={treeId} className={css.side} data-open={treeOpen || undefined} aria-label={t('files_tree')}
        onKeyDown={(e) => { if (e.key === 'Escape' && treeOpen) { e.stopPropagation(); setTreeOpen(false) } }}>
        <div className={css.sideHead}>
          <div className={css.sideTop}>
            {!savedOnly ? <BranchPicker branches={branches} value={ref} onChange={choose} t={t} /> : null}
            <button type="button" className={css.drawerClose} aria-label={t('files_close', { name: t('files_tree') })} onClick={() => setTreeOpen(false)}>
              <IconCloseOutlineRegular size={16} />
            </button>
          </div>
          {more ? <button type="button" className={css.linkButton} onClick={more}>{t('files_moreBranches')}</button> : null}
          <p className={css.savedAt} title={at}>
            {/* a Branch not on the loaded page has no head id here: its tip, not "Saved —" */}
            {at ? t('files_saved', { id: shortId(at) }) : t('files_savedTip')}
            {!savedOnly && pin && pin !== head ? <> · <button type="button" className={css.inlineLink} onClick={() => setPin(undefined)}>{t('files_latest')}</button></> : null}
          </p>
          <Input className={css.find} icon={<IconSearchOutlineRegular size={14} />} placeholder={t('files_findPlaceholder')} aria-label={t('files_findPlaceholder')}
            value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape' && query) { e.preventDefault(); setQuery('') } }} />
        </div>
        <div className={css.treeScroll} ref={treeScroll}>
          <FileTree dirs={dirs} open={open} nexts={nexts} selected={active} order={byKind} filter={query} row={exportRow}
            onToggle={toggle} onOpen={openFile} onMore={load} labels={treeLabels(t)} />
        </div>
      </aside>
      <section className={css.main}>
        <div className={css.tabsRow}>
          <button ref={treeToggle} type="button" className={css.treeToggle} aria-label={t('files_tree')} title={t('files_tree')}
            aria-expanded={treeOpen} aria-controls={treeId} onClick={() => setTreeOpen(!treeOpen)}>
            <IconFlatListOutlineRegular size={16} />
          </button>
          <div className={css.tabs} role="tablist" aria-label={t('files_openFiles')}>
          {tabs.map((p) => {
            const name = p.split('/').pop() || p
            const on = p === active
            return (
              <div key={p} role="tab" aria-selected={on} className={css.tab} data-active={on || undefined}>
                <button type="button" className={css.tabOpen} title={p} onClick={() => setActive(p)}>
                  <FileTypeIcon path={name} size={14} />
                  <span>{name}</span>
                </button>
                <button type="button" className={css.tabClose} aria-label={t('files_close', { name: p })} onClick={() => closeFile(p)}>
                  <IconCloseOutlineRegular size={12} />
                </button>
              </div>
            )
          })}
          {tabs.length === 0 ? <span className={css.tabsNote}>{t('files_readOnly')}</span> : null}
          </div>
        </div>
        <div className={css.viewer}>
          {active
            ? <FileViewer key={`${ref}:${active}:${at}`} api={api} project={project} branch={ref} path={active} pin={at} t={t} mode={mode} onModeChange={setMode}
              actions={exportButton(active, false, 16)} />
            : <EmptyState title={t('files_openFromTree')}
              actionClassName={css.treeShow}
              action={<Button variant="outline" size="sm" icon={<IconFlatListOutlineRegular size={14} />}
                aria-controls={treeId} onClick={() => setTreeOpen(true)}>{t('files_showTree')}</Button>} />}
        </div>
      </section>
    </div></div>
  )
}

const parentsOf = (path: string): string[] => {
  const parts = path.split('/').filter(Boolean)
  return parts.slice(0, -1).map((_, i) => `/${parts.slice(0, i + 1).join('/')}`)
}
