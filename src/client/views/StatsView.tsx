/**
 * Stats conversation view (docs/specs/sessions-bind-by-use.md §3.3): the
 * active project's `ProjectStorage` panel, the same as the Stats tab of the
 * project's page in Storage, titled with the project's name. It re-reads on the
 * session's checkpoints, so a new save shows up while the tab is open. (The
 * session-over-all-projects panel above it was dropped, owner 2026-12-11.)
 */
import type { ReactNode } from 'react'
import { openStorage } from '../projects/navigation.ts'
import { ProjectStorage } from '../storage/ProjectStorage.tsx'
import { ProjectGate, ProjectHead, useNoComposer, useProjectSession, type ViewProps } from './FileViews.tsx'
import type { Translate } from './locale.ts'
import css from './views.module.css'
import pcss from './project.module.css'

export function StatsView(props: ViewProps): ReactNode {
  const { api, t, storageT, sessionId, sessions } = props
  const ps = useProjectSession(api, sessionId, sessions)
  useNoComposer(props.hideComposer, ps.bound)
  return (
    <ProjectGate ps={ps} t={t}>
      {(active) => (
        <div className={css.frame}>
          <ProjectHead ps={ps} t={t} label={t('tabStats')} />
          <div className={css.scroll}>
            <h3 className={pcss.panelTitle} data-project-stats={active.project}>{t('statsProjectTitle', { project: active.project })}</h3>
            <ProjectStorage key={active.project} api={api} t={storageT} project={active.project} tick={ps.contentTick}
              hero={false} onOpenStore={(store) => openStorage(api, `store:${store}`)} />
          </div>
        </div>
      )}
    </ProjectGate>
  )
}
