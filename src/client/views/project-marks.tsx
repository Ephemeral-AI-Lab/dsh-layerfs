/**
 * A LayerFS call's project in the Trajectory (docs/specs/sessions-bind-by-use.md
 * §3.1): a small tag in the project's colour beside the call. The view provides
 * the session's projects; a click makes that project the active one and opens
 * its Files tab.
 */
import { createContext, useContext, type ReactNode } from 'react'
import type { TraceOp } from '../../shared/trace.ts'
import { ProjectTag } from './ProjectPicker.tsx'
import { projectOfArgv, projectHue, type SessionProject } from './session-projects.ts'

export interface ProjectMarks {
  /** The session's projects (bound and mentioned), in first-use order. */
  list: readonly SessionProject[]
  /** Make a project active and open its tab; absent, the tag is not a button. */
  open?: ((project: string) => void) | undefined
}

export const ProjectMarksContext = createContext<ProjectMarks | null>(null)

/** The project a call names, when the session knows it. */
export function opProject(op: Pick<TraceOp, 'argv'>, list: readonly SessionProject[]): string | null {
  const project = projectOfArgv(op.argv)
  return project && list.some((p) => p.project === project) ? project : null
}

/** The call's project tag, or nothing (no provider, no project named, or one the session does not list). */
export function OpProject({ op }: { op: Pick<TraceOp, 'argv'> }): ReactNode {
  const marks = useContext(ProjectMarksContext)
  if (!marks) return null
  const project = opProject(op, marks.list)
  if (!project) return null
  const open = marks.open
  return <ProjectTag project={project} hue={projectHue(marks.list, project)} onOpen={open ? () => open(project) : undefined} />
}
