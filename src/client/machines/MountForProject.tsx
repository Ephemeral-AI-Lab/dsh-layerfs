/**
 * Mount a Workspace (a project's or a conversation's Workspaces tab, a
 * machine's Workspaces tab): where it runs is a field, the Sandbox, with New
 * Sandbox… in it; once the chosen Sandbox runs, the Sandbox page's Mount form
 * (NewWorkspace) follows, with the project fixed when it was opened from one.
 * A Sandbox made from here continues straight into the mount.
 *
 * Offered: the Sandboxes on the machines the project can run on (a SQLite
 * project's Store machine, a PostgreSQL project's attached machines), or on
 * the machine page's own machine; never a session's own Sandbox (it closes
 * with its conversation). The Sandbox chosen last there is chosen again.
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
import { failedCreate, firstTarget, mountTargets, projectMachines } from './mount-form.ts'
import { failureWords } from './images.ts'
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
function lastSandbox(scope: string): string | null {
  try { return localStorage.getItem(LAST_KEY + scope) } catch { return null }
}
function rememberSandbox(scope: string, name: string): void {
  try { localStorage.setItem(LAST_KEY + scope, name) } catch { /* not kept */ }
}

export function MountForProjectDialog({ project, machine: onMachine, sandbox: initialSandbox, branch, onClose, onMounted, branchName }: {
  /** `<store>/<project>`: the project mounted (fixed). Absent: any project the chosen Sandbox's machine can mount. */
  project?: string | undefined
  /** Only this machine's Sandboxes (a machine's Workspaces tab). */
  machine?: string | undefined
  /** The Sandbox chosen at first (a Sandbox's own Mount a Workspace). */
  sandbox?: string | undefined
  /** The Branch the new Workspace forks from (the conversation's). */
  branch?: string | undefined
  onClose: () => void
  /** The new Workspace's handle, `<sandbox>:<name>`. */
  onMounted: (ws: string) => void
  /** A session Branch (`dsh.<hex>`) by its chat's title, in the Branch picker. */
  branchName?: ((branch: string) => string | undefined) | undefined
}): ReactNode {
  const { t, projects: readProjects, activate, useMachines, useCreations, refusal } = useMachinesContext()
  // the machines view is read while the dialog is open (the Sandbox list, and New Sandbox's machines)
  useEffect(() => activate(), [activate])
  const fleet = useMachines((s) => (s.data?.available ? s.data : null))
  const [summary, setSummary] = useState<{ project: ProjectSummary | null, error: unknown } | null>(project ? null : { project: null, error: null })
  useEffect(() => {
    if (!project) return
    let live = true
    readProjects().then((all) => { if (live) setSummary({ project: all.find((p) => p.key === project) ?? null, error: null }) },
      (error) => { if (live) setSummary({ project: null, error }) })
    return () => { live = false }
  }, [readProjects, project])
  // the machines it can run on: the page's machine, else the project's (null: any)
  const within = useMemo(() => onMachine ? [onMachine] : projectMachines(summary?.project, fleet?.postgresql ?? null), [onMachine, summary, fleet])
  const boxes = useMemo(() => mountTargets(fleet?.sandboxes ?? [], within), [fleet, within])
  // New Sandbox here is fixed to the one machine it can run on (a SQLite project's Store machine, the machine page's);
  // a PostgreSQL project's offers only its attached machines
  const fixedName = onMachine ?? (summary?.project?.kind === 'sqlite' ? summary.project.machine : null)
  const fixedMachine = fixedName ? fleet?.machines.find((m) => m.name === fixedName) ?? null : null
  const scope = project ?? `machine:${onMachine ?? ''}`
  const [where, setWhere] = useState(initialSandbox ?? '')
  const [making, setMaking] = useState(false)
  // the Sandbox chosen last here, else this computer alone
  useEffect(() => {
    if (where || !fleet || !summary) return
    const pick = firstTarget(boxes, lastSandbox(scope))
    if (pick) setWhere(pick)
  }, [where, fleet, summary, boxes, scope])
  const nameOf = (b: { name: string }) => (b.name === 'host' ? t('mountHostMode') : b.name)
  // a project's Sandboxes may sit on several machines: each one names its machine
  const options = [
    ...boxes.map((b) => ({ value: b.name, label: onMachine || !b.machine ? nameOf(b) : `${nameOf(b)} · ${b.machine}` })),
    { value: NEW, label: t('mountNewSandboxOption') },
  ]
  const created = (input: NewSandbox) => { setWhere(input.name); setMaking(false) }
  // a Sandbox made here whose create failed: why, not "is gone"
  const creations = useCreations((all) => all)
  const failure = where && !boxes.some((b) => b.name === where) ? failedCreate(creations, where) : null
  const platformOf = (machineName: string | null) => fleet?.machines.find((m) => m.name === machineName)?.platform ?? 'unknown'
  const tiles = boxes.length <= TILES_MAX
  const none = !!fleet && !!summary && !boxes.length
  const noneWhere = within?.length === 1 ? t('mountWhereNone', { machine: within[0]! }) : t('mountWhereNoneAny')

  return (
    <Modal open onClose={onClose} title={t('sbWorkspaceMount')} closeLabel={t('close')} className={clsx(mcss.dialog, css.mountDialog)} contentClassName={mcss.dialogContent}>
      {project ? (
        <div className={css.mountHead}>
          <span className={css.mountGlyph}><LayerfsGlyph size={18} /></span>
          <span className={css.mountProject}>{project.slice(project.indexOf('/') + 1)}<span className={css.mountStore}>{project.slice(0, project.indexOf('/'))}</span></span>
        </div>
      ) : null}
      <section className={css.mountSection} data-mount-for={project ?? onMachine ?? ''} aria-labelledby="lfs-mount-where">
        <h3 id="lfs-mount-where" className={css.mountSectionTitle}>{t('mountSandbox')}</h3>
        {!fleet || !summary ? <p className={css.mountHint}>{t('sbListLoading')}</p>
          : tiles ? (
            <div className={css.tiles} role="radiogroup" aria-labelledby="lfs-mount-where">
              {boxes.map((b) => (
                <button key={b.name} type="button" role="radio" aria-checked={where === b.name} className={css.tile} data-mount-tile={b.name}
                  onClick={() => setWhere(b.name)}>
                  <span className={css.tileGlyph}><MachineGlyph platform={b.name === 'host' ? 'host' : platformOf(b.machine)} size={14} /></span>
                  <span className={css.tileText}>
                    <span className={css.tileName}>{nameOf(b)}</span>
                    <span className={css.tileState}><span className={css.tileDot} data-tone={tone(b.state)} aria-hidden="true" />{b.machine ?? ''}</span>
                  </span>
                </button>
              ))}
              {/* a Sandbox just made shows here until the machines view lists it */}
              {where && !boxes.some((b) => b.name === where) ? (
                <button type="button" role="radio" aria-checked className={css.tile} data-mount-tile={where} data-mount-tile-new>
                  <span className={css.tileGlyph}><IconPlusOutlineRegular size={14} /></span>
                  <span className={css.tileText}>
                    <span className={css.tileName}>{where}</span>
                    <span className={css.tileState}><span className={css.tileDot} data-tone="wait" aria-hidden="true" />{t('mountStarting')}</span>
                  </span>
                </button>
              ) : null}
              <button type="button" className={clsx(css.tile, css.tileNew)} data-mount-new-sandbox onClick={() => setMaking(true)}>
                <span className={css.tileGlyph}><IconPlusOutlineRegular size={14} /></span>
                <span className={css.tileName}>{t('mountNewSandboxOption')}</span>
              </button>
            </div>
          ) : (
            <MenuSelect value={where} options={where && !boxes.some((b) => b.name === where) ? [{ value: where, label: where }, ...options] : options} label={t('mountSandbox')} placeholder={t('mountWherePick')}
              onChange={(v) => { if (v === NEW) setMaking(true); else setWhere(v) }} />
          )}
        {none && !where ? <p className={css.mountHint} data-mount-where-none>{noneWhere}</p> : null}
        {summary?.error != null && <Refusal error={summary.error} labels={refusal} compact />}
      </section>
      {where ? (
        <Chosen key={where} name={where} state={boxes.find((b) => b.name === where)?.state} failure={failure} project={project} branch={branch} onClose={onClose} branchName={branchName}
          onMounted={(ws) => { rememberSandbox(scope, where); onMounted(ws) }} />
      ) : (
        <div className={clsx(css.formActions, css.stickyActions)}>
          <Button type="button" variant="outline" size="sm" className={css.press} onClick={onClose}>{t('cancel')}</Button>
          <Button type="button" variant="primary" size="sm" disabled title={t('mountPickFirst')}>{t('termMount')}</Button>
        </div>
      )}
      {making && (
        <NewSandboxDialog machine={fixedMachine} prefer={fixedName ?? within?.[0] ?? null} within={within} taken={(fleet?.sandboxes ?? []).map((b) => b.name)}
          onCreated={created} onClose={() => setMaking(false)} />
      )}
    </Modal>
  )
}

/** The chosen Sandbox: the Mount form once it runs, else a wait (a Sandbox just made starts in the background). */
function Chosen({ name, state, failure, project, branch, onClose, onMounted, branchName }: {
  name: string
  state: string | undefined
  /** Its create failed (made from here): why, in place of "is gone". */
  failure: ReturnType<typeof failedCreate>
  project: string | undefined
  branch: string | undefined
  onClose: () => void
  onMounted: (ws: string) => void
  branchName?: ((branch: string) => string | undefined) | undefined
}): ReactNode {
  const { t, tw } = useMachinesContext()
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
  const gone = !failure && (read.error as { code?: string } | null)?.code === 'NotFound'
  const broken = !!failure || (!gone && !!info && (info.state === 'broken' || info.state === 'missing'))
  if (gone || broken) {
    const said = failure ? failureWords(failure.error, failure.input.machine) : null
    const why = failure ? (said ? tw(said) : failure.error?.message ?? null) : gone ? null : info?.message ?? info?.reason ?? null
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
