/**
 * One project: Files (Branch, tree, saved file), History (Commits and their
 * diffs), Workspaces (where it is mounted) and Stats; its Store, size and saves
 * sit beside the actions (no Sessions tab: page simplification, 2026-12-11).
 */
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { Button, IconRefreshOutlineRegular, MenuItemButton, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import { StatusDot } from '../ui/StatusDot.tsx'
import { enc, type LayerfsApi } from '../api.ts'
import { ProjectFiles } from '../files/ProjectFiles.tsx'
import { ProjectHistory } from '../files/ProjectHistory.tsx'
import { bytes } from '../files/format.ts'
import type { Translate } from '../files/types.ts'
import { useQuery } from '../files/use-query.ts'
import { MoreMenu } from '../ui/index.tsx'
import { TabBar, useTabEnter } from '../ui/TabBar.tsx'
import type { StorageDialog } from './dialogs.tsx'
import type { StorageT } from './locale.ts'
import type { ProjectStorageView, StoreRow } from './types.ts'
import { brokenWords, storeTip } from './model.ts'
import { StoreFixAction } from './StoreCard.tsx'
import { StoreGlyph } from './parts.tsx'
import css from './Storage.module.css'
import { ProjectSandboxes, type ProjectMapShare } from './ProjectSandboxes.tsx'
import { ProjectStorage } from './ProjectStorage.tsx'
import { AuthorNames } from '../files/authors.tsx'
import { useSessionName } from '../views/hooks.ts'

type Tab = 'files' | 'history' | 'workspaces' | 'stats'

export interface ProjectPageProps {
  refreshKey?: number
  api: LayerfsApi
  t: StorageT
  /** The project key, `<store>/<project>`. */
  project: string
  /** Opens a dialog of the Storage page (delete, close a Sandbox). */
  onDialog: (dialog: StorageDialog) => void
  /** The project is gone: back to its Store. */
  onRemoved: () => void
  /** Opens the owning Store's page. */
  onOpenStore: (store: string) => void
  /** What the Sandboxes map needs of the conversation views. */
  map: ProjectMapShare
  /** The project's Store as the Storage page last read it: a broken one (no password saved…) is shown instead of failed reads. */
  store?: StoreRow | undefined
}

/**
 * The project's Store is broken (UI pass 2 F4: a PostgreSQL Store whose
 * password is not saved): its word, LayerFS's sentence as the tip and its fix
 * (connect it again with the password) as the one action, instead of a failed read with a code and Retry.
 */
function StoreBroken({ s, t }: { s: StoreRow, t: StorageT }): ReactNode {
  return (
    <div className={css.storeBroken} role="alert" data-store-broken={s.reason ?? ''}>
      <p className={css.storeBrokenWord} title={storeTip(s, t)}><StatusDot state="error" />{brokenWords(s, t)}</p>
      <StoreFixAction store={s} t={t} />
    </div>
  )
}

export function ProjectPage({ refreshKey = 0, api, t, project, onDialog, onRemoved, onOpenStore, map, store }: ProjectPageProps): ReactNode {
  const name = project.slice(project.indexOf('/') + 1)
  const [tab, setTab] = useState<Tab>('files')
  // One prefix per page: several projects can be open at once.
  const ids = useId()
  const [localTick, setTick] = useState(0)
  const tick = localTick + refreshKey
  const [open, setOpen] = useState<{ branch?: string, pin?: string, path?: string, n: number }>({ n: 0 })
  const panelRef = useRef<HTMLDivElement | null>(null)
  useTabEnter(panelRef, tab)
  // The Files and History panes fill the room the page leaves: the chrome above
  // them is taller on a phone and a tablet than the old 100vh - 156px assumed,
  // so measure the panel's top and give it the rest of the pane. The height is
  // a custom property; CSS keeps a static fallback when JS has not run.
  useLayoutEffect(() => {
    const el = panelRef.current
    if (!el) return
    const fit = (): void => {
      let scroller: HTMLElement | null = el.parentElement
      while (scroller && scroller !== document.body) {
        if (/(auto|scroll)/.test(getComputedStyle(scroller).overflowY) && scroller.clientHeight > 0) break
        scroller = scroller.parentElement
      }
      const inPane = !!scroller && scroller !== document.body
      const top = el.getBoundingClientRect().top - (inPane ? scroller!.getBoundingClientRect().top : 0)
      const room = (inPane ? scroller!.clientHeight : window.innerHeight) - top
      if (room > 0) el.style.setProperty('--lfs-fill-height', `${Math.max(360, Math.floor(room))}px`)
    }
    fit()
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(fit) : null
    if (ro) { ro.observe(el); if (el.parentElement) ro.observe(el.parentElement) }
    window.addEventListener('resize', fit)
    return () => { ro?.disconnect(); window.removeEventListener('resize', fit) }
  }, [tab])
  const tt = t as Translate
  const sessionName = useSessionName(map.sessions)
  const tabs: { value: Tab, label: string }[] = [
    { value: 'files', label: t('tabFiles') },
    { value: 'history', label: t('tabHistory') },
    { value: 'workspaces', label: t('tabWorkspaces') },
    { value: 'stats', label: t('tabStats') },
  ]
  // the project's figures in one line beside the actions, in place of a Stats tab (page simplification, 2026-12-11)
  const storeName = project.slice(0, project.indexOf('/'))
  const storage = useQuery(() => api.call<ProjectStorageView>('GET', `/api/projects/${enc(project)}/storage`), [api, project], { refresh: [tick], cache: `project-storage:${project}` })
  const totals = storage.data?.totals ?? null
  const remove = () => onDialog({
    kind: 'confirm', title: t('removeProjectTitle', { name }), body: t('removeProjectBody'), action: t('deleteAction'), name,
    run: () => api.call('DELETE', `/api/projects/${enc(project)}`).then(onRemoved),
  })
  return (
    <AuthorNames name={sessionName}>
    <div className={css.projectPage}>
      <h1 className={css.srOnly}>{name}</h1>
      {/* the shared tab bar: labels never squeeze; on a phone the tabs scroll with fades at their cut edges and the actions take the next line */}
      <TabBar label={t('projectTabs')} active={tab} onSelect={(key) => setTab(key as Tab)}
        tabs={tabs.map((x) => ({ key: x.value, label: x.label, id: `${ids}-${x.value}`, controls: `${ids}-${x.value}-panel` }))}
        actions={(
          <>
            <span className={css.projectMeta} data-project-meta>
              <button type="button" className={css.projectMetaStore} onClick={() => onOpenStore(storeName)} title={t('openStore', { name: storeName })}>{store ? <StoreGlyph kind={store.kind} size={14} /> : null}{storeName}</button>
              {totals ? <><span aria-hidden="true">·</span><span>{bytes(totals.stored)}</span><span aria-hidden="true">·</span><span>{t(totals.saves === 1 ? 'projectSavesOne' : 'projectSaves', { n: String(totals.saves) })}</span></> : null}
            </span>
            <Tooltip label={t('refreshProject')} side="bottom" portal delayMs={500}>
              <Button variant="ghost" size="sm" className={css.paneIconButton} aria-label={t('refreshProject')} title={t('refreshProject')} icon={<IconRefreshOutlineRegular size={14} />} onClick={() => setTick((n) => n + 1)} />
            </Tooltip>
            <MoreMenu label={t('projectActions', { name })}>{(close) => <MenuItemButton danger onSelect={() => { close(); remove() }}>{t('removeProject')}</MenuItemButton>}</MoreMenu>
          </>
        )} />
      <div ref={panelRef} role="tabpanel" id={`${ids}-${tab}-panel`} aria-labelledby={`${ids}-${tab}`} className={clsx(css.tabPanel, (tab === 'files' || tab === 'history') && css.fillPanel)}>
        {(tab === 'files' || tab === 'history') && store?.state === 'broken' ? (
          <StoreBroken s={store} t={t} />
        ) : tab === 'files' ? (
          <ProjectFiles key={`${open.n}`} api={api} project={project} t={tt} tick={tick} initialBranch={open.branch} initialPin={open.pin} initialPath={open.path} />
        ) : tab === 'history' ? (
          <ProjectHistory api={api} project={project} t={tt} tick={tick}
            onOpenFile={(branch, path, pin) => { setOpen((o) => ({ branch, path, pin, n: o.n + 1 })); setTab('files') }} />
        ) : tab === 'workspaces' ? (
          <ProjectSandboxes key={project} api={api} t={t} share={map} project={project} tick={tick} onDialog={onDialog} />
        ) : (
          <ProjectStorage key={project} api={api} t={t} project={project} tick={tick} onOpenStore={onOpenStore} />
        )}
      </div>
    </div>
    </AuthorNames>
  )
}

