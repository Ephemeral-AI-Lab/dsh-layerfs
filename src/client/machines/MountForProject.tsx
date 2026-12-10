/**
 * Mount a Workspace of one project (a conversation's Workspaces tab, its +):
 * the Sandbox page's Mount form (NewWorkspace) with the project fixed, after
 * choosing where it runs. Offered: the Sandboxes on the machine that holds the
 * project's Store (any machine's for a project whose Store has none), never a
 * session's own Sandbox (it closes with its conversation), and New Sandbox.
 * The Sandbox chosen last for the project is chosen again.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Button, IconPlusOutlineRegular, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import clsx from 'clsx'
import { LayerfsGlyph } from '../overview/glyph.tsx'
import { Loading, MenuSelect, Refusal } from '../ui/index.tsx'
import { MachineGlyph } from './icons.tsx'
import { useMachinesContext } from './context.tsx'
import type { NewSandbox } from './controller.ts'
import type { ProjectSummary } from './model.ts'
import { firstTarget, mountTargets } from './mount-form.ts'
import { NewSandboxDialog, useSandboxRead } from './Sandboxes.tsx'
import { NewWorkspace } from './SandboxTerminals.tsx'
import { MachineEmpty } from './states.tsx'
import css from './terminal.module.css'
import mcss from './machines.module.css'

const NEW = '\u0000new'
/** Up to this many Sandboxes show as tiles; more fold into a menu. */
const TILES_MAX = 6
/** A Sandbox state's dot tone. */
const tone = (state: string | undefined): 'ok' | 'bad' | 'wait' => !state || state === 'ready' || state === 'running' ? 'ok' : ['broken', 'lost', 'gone', 'blocked'].includes(state) ? 'bad' : 'wait'
/** How often a Sandbox still being made is read again. */
const WAIT_MS = 2000

const LAST_KEY = 'dsh-layerfs:mount-for:'
function lastSandbox(project: string): string | null {
  try { return localStorage.getItem(LAST_KEY + project) } catch { return null }
}
function rememberSandbox(project: string, name: string): void {
  try { localStorage.setItem(LAST_KEY + project, name) } catch { /* not kept */ }
}

export function MountForProjectDialog({ project, branch, onClose, onMounted, branchName }: {
  /** `<store>/<project>`. */
  project: string
  /** The Branch the new Workspace forks from (the conversation's). */
  branch?: string | undefined
  onClose: () => void
  /** The new Workspace's handle, `<sandbox>:<name>`. */
  onMounted: (ws: string) => void
  /** A session Branch (`dsh.<hex>`) by its chat's title, in the Branch picker. */
  branchName?: ((branch: string) => string | undefined) | undefined
}): ReactNode {
  const { t, projects: readProjects, activate, useMachines, refusal } = useMachinesContext()
  // the machines view is read while the dialog is open (the Sandbox list, and New Sandbox's machines)
  useEffect(() => activate(), [activate])
  const fleet = useMachines((s) => (s.data?.available ? s.data : null))
  const [summary, setSummary] = useState<{ project: ProjectSummary | null, error: unknown } | null>(null)
  useEffect(() => {
    let live = true
    readProjects().then((all) => { if (live) setSummary({ project: all.find((p) => p.key === project) ?? null, error: null }) },
      (error) => { if (live) setSummary({ project: null, error }) })
    return () => { live = false }
  }, [readProjects, project])
  const machine = summary?.project?.machine ?? null
  const boxes = useMemo(() => mountTargets(fleet?.sandboxes ?? [], machine), [fleet, machine])
  // a SQLite project is mounted only by a Sandbox on its Store's machine: New Sandbox here is fixed there
  // (it offered every machine, and a Sandbox made on another, stopped one could never mount it; 2026-12-11)
  const storeMachine = summary?.project?.kind === 'sqlite' && machine ? fleet?.machines.find((m) => m.name === machine) ?? null : null
  const [where, setWhere] = useState('')
  const [making, setMaking] = useState(false)
  // the Sandbox chosen last for this project, else the only one there
  useEffect(() => {
    if (where || !fleet || !summary) return
    const pick = firstTarget(boxes, lastSandbox(project))
    if (pick) setWhere(pick)
  }, [where, fleet, summary, boxes, project])
  const options = [
    ...boxes.map((b) => ({ value: b.name, label: b.name === 'host' ? t('mountHostMode') : b.name })),
    { value: NEW, label: t('mountNewSandboxOption') },
  ]
  const created = (input: NewSandbox) => { setWhere(input.name); setMaking(false) }
  const platformOf = (machineName: string | null) => fleet?.machines.find((m) => m.name === machineName)?.platform ?? 'unknown'
  const tiles = boxes.length <= TILES_MAX
  const hint = fleet && summary && !boxes.length && machine ? t('mountWhereNone', { machine }) : machine ? t('mountWhereHint', { machine }) : t('mountWhereAny')

  return (
    <Modal open onClose={onClose} title={t('sbWorkspaceMount')} closeLabel={t('close')} className={clsx(mcss.dialog, css.mountDialog)} contentClassName={mcss.dialogContent}>
      <div className={css.mountHead}>
        <span className={css.mountGlyph}><LayerfsGlyph size={18} /></span>
        <span className={css.mountHeadText}>
          <span className={css.mountProject}>{project.slice(project.indexOf('/') + 1)}<span className={css.mountStore}>{project.slice(0, project.indexOf('/'))}</span></span>
          <span className={css.mountPurpose}>{t('mountPurpose')}</span>
        </span>
      </div>
      <section className={css.mountSection} data-mount-for={project} aria-labelledby="lfs-mount-where">
        <h3 id="lfs-mount-where" className={css.mountSectionTitle}>{t('mountWhere')}</h3>
        {!fleet || !summary ? <p className={css.mountHint}>{t('sbListLoading')}</p>
          : tiles ? (
            <div className={css.tiles} role="radiogroup" aria-labelledby="lfs-mount-where">
              {boxes.map((b) => (
                <button key={b.name} type="button" role="radio" aria-checked={where === b.name} className={css.tile} data-mount-tile={b.name}
                  onClick={() => setWhere(b.name)}>
                  <span className={css.tileGlyph}><MachineGlyph platform={b.name === 'host' ? 'host' : platformOf(b.machine)} size={14} /></span>
                  <span className={css.tileText}>
                    <span className={css.tileName}>{b.name === 'host' ? t('mountHostMode') : b.name}</span>
                    <span className={css.tileState}><span className={css.tileDot} data-tone={tone(b.state)} aria-hidden="true" />{b.machine ?? ''}</span>
                  </span>
                </button>
              ))}
              <button type="button" className={clsx(css.tile, css.tileNew)} data-mount-new-sandbox onClick={() => setMaking(true)}>
                <span className={css.tileGlyph}><IconPlusOutlineRegular size={14} /></span>
                <span className={css.tileName}>{t('mountNewSandboxOption')}</span>
              </button>
            </div>
          ) : (
            <MenuSelect value={where} options={options} label={t('mountWhere')} placeholder={t('mountWherePick')}
              onChange={(v) => { if (v === NEW) setMaking(true); else setWhere(v) }} />
          )}
        <p className={css.mountHint}>{hint}</p>
        {summary?.error != null && <Refusal error={summary.error} labels={refusal} compact />}
      </section>
      {where ? (
        <Chosen key={where} name={where} state={boxes.find((b) => b.name === where)?.state} project={project} branch={branch} onClose={onClose} branchName={branchName}
          onMounted={(ws) => { rememberSandbox(project, where); onMounted(ws) }} />
      ) : (
        <div className={clsx(css.formActions, css.stickyActions)}>
          <Button type="button" variant="outline" size="sm" className={css.press} onClick={onClose}>{t('cancel')}</Button>
          <Button type="button" variant="primary" size="sm" disabled title={t('mountPickFirst')}>{t('termMount')}</Button>
        </div>
      )}
      {making && (
        <NewSandboxDialog machine={storeMachine} prefer={machine} taken={(fleet?.sandboxes ?? []).map((b) => b.name)}
          onCreated={created} onClose={() => setMaking(false)} />
      )}
    </Modal>
  )
}

/** The chosen Sandbox: the Mount form once it runs, else a wait (a Sandbox just made starts in the background). */
function Chosen({ name, state, project, branch, onClose, onMounted, branchName }: {
  name: string
  state: string | undefined
  project: string
  branch: string | undefined
  onClose: () => void
  onMounted: (ws: string) => void
  branchName?: ((branch: string) => string | undefined) | undefined
}): ReactNode {
  const { t } = useMachinesContext()
  const [tick, setTick] = useState(0)
  const read = useSandboxRead(name, state, null, tick)
  const info = read.data
  const ready = info?.state === 'ready'
  useEffect(() => {
    if (ready) return
    const timer = setInterval(() => { if (document.visibilityState === 'visible') setTick((n) => n + 1) }, WAIT_MS)
    return () => clearInterval(timer)
  }, [ready])
  // the Sandbox broke, or is gone (its create was cut off, or it was removed): say so, never wait for ever
  // the latest read's NotFound: a failed read keeps the last answer (use-query), so `info` may still hold
  // the Sandbox as it was while it was being made (verification pass 2026-12-11)
  const gone = (read.error as { code?: string } | null)?.code === 'NotFound'
  const broken = !gone && !!info && (info.state === 'broken' || info.state === 'missing')
  if (gone || broken) {
    const why = gone ? null : info?.message ?? info?.reason ?? null
    return (
      <>
        <section className={css.mountSection} data-mount-wait-failed={name}>
          <MachineEmpty compact role="alert" title={gone ? t('mountSandboxGone', { name }) : t('mountSandboxBroken', { name })}
            body={why ? `${why} ${t('mountSandboxPickAnother')}` : t('mountSandboxPickAnother')} />
        </section>
        <div className={clsx(css.formActions, css.stickyActions)}>
          <Button type="button" variant="outline" size="sm" className={css.press} onClick={onClose}>{t('cancel')}</Button>
        </div>
      </>
    )
  }
  if (!info || !ready) {
    return (
      <>
        <section className={css.mountSection}><Loading label={t('mountWaitSandbox', { name })} /></section>
        <div className={clsx(css.formActions, css.stickyActions)}>
          <Button type="button" variant="outline" size="sm" className={css.press} onClick={onClose}>{t('cancel')}</Button>
        </div>
      </>
    )
  }
  return (
    <NewWorkspace info={info} taken={info.workspaces.map((w) => w.name ?? '').filter(Boolean)} project={project} branch={branch}
      hideTitle sectioned branchName={branchName} onCancel={onClose} onMounted={onMounted} />
  )
}
