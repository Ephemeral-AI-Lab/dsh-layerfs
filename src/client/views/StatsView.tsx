/**
 * Stats conversation view (docs/specs/sessions-bind-by-use.md §3.3): two
 * levels, because a session and a project are different questions.
 *
 * 1. This session, all projects: its saves (the sum of its writes), the
 *    projects it wrote, and one row per bound project with its Branches
 *    (`session.projects`). The host gives no packed bytes per session, so none
 *    are shown.
 * 2. The active project: the same `ProjectStorage` panel as the Stats tab of
 *    the project's page in Storage, titled with the project's name. It re-reads
 *    on the session's checkpoints, so a new save shows up while the tab is open.
 */
import type { ReactNode } from 'react'
import { openStorage } from '../projects/navigation.ts'
import { ProjectStorage } from '../storage/ProjectStorage.tsx'
import { ProjectGate, ProjectHead, useNoComposer, useProjectSession, type ViewProps } from './FileViews.tsx'
import type { Translate } from './locale.ts'
import { ProjectDot } from './ProjectPicker.tsx'
import { projectHue, sessionTotals, type SessionProject } from './session-projects.ts'
import css from './views.module.css'
import pcss from './project.module.css'

/** The first level: this session over every bound project. */
export function SessionTotalsPanel({ list, t, onPick }: { list: readonly SessionProject[], t: Translate, onPick?: (project: string) => void }): ReactNode {
  const totals = sessionTotals(list)
  return (
    <section className={pcss.totals} data-session-totals="">
      <h3 className={pcss.totalsTitle}>{t('statsSessionTitle')}</h3>
      <dl className={pcss.figures}>
        <div className={pcss.figure}><dt>{t('statsSaves')}</dt><dd data-session-saves={totals.saves}>{totals.saves.toLocaleString()}</dd></div>
        <div className={pcss.figure}><dt>{t('statsWritten')}</dt><dd data-session-written={totals.written}>{totals.written.toLocaleString()}</dd></div>
      </dl>
      <ul className={pcss.projectRows}>
        {totals.rows.map((row) => (
          <li key={row.project} className={pcss.projectRow} data-session-project={row.project}>
            <span className={pcss.projectRowName}>
              <ProjectDot hue={projectHue(list, row.project)} />
              {onPick ? <button type="button" className={css.linkButton} onClick={() => onPick(row.project)}>{row.project}</button> : <span>{row.project}</span>}
            </span>
            <span className={pcss.projectRowWrites}>{t(row.writes === 1 ? 'statsWritesOne' : 'statsWrites', { n: row.writes.toLocaleString() })}</span>
            <span className={pcss.projectRowBranches}>
              {row.unreachable ? t('pickerUnreachable', { reason: row.unreachable }) : row.branches.length ? row.branches.join(' · ') : t('statsNoBranches')}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function StatsView(props: ViewProps): ReactNode {
  const { api, t, storageT, sessionId, sessions } = props
  const ps = useProjectSession(api, sessionId, sessions)
  useNoComposer(props.hideComposer, ps.bound)
  return (
    <ProjectGate ps={ps} t={t}>
      {(active) => (
        <div className={css.frame}>
          <ProjectHead ps={ps} api={api} t={t} label={t('tabStats')} />
          <div className={css.scroll}>
            <SessionTotalsPanel list={ps.list} t={t} onPick={ps.setActive} />
            <h3 className={pcss.panelTitle} data-project-stats={active.project}>{t('statsProjectTitle', { project: active.project })}</h3>
            <ProjectStorage key={active.project} api={api} t={storageT} project={active.project} tick={ps.contentTick}
              hero={false} onOpenStore={(store) => openStorage(api, `store:${store}`)} />
          </div>
        </div>
      )}
    </ProjectGate>
  )
}
