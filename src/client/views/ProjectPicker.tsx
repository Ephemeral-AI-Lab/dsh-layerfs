/**
 * The project picker (docs/specs/sessions-bind-by-use.md §3.2): a compact
 * menu naming the project Files, History and Stats show. DSH's tab row has no
 * seam for content at its right end (`conversation.session.header.views.actions`
 * only adds rows to its More menu), so the picker sits in the Session title
 * row's actions right after the agent preset (`conversation.session.header.actions`, views/index.tsx):
 * one picker for the session, the LayerFS mark before the project's name
 * (owner 2026-12-11).
 *
 * The menu lists the session's projects, newest call first (dot, name, the
 * Branch it last wrote, a check on the active one; a removed one greyed with
 * why), and **Open project page** at the bottom.
 */
import { useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { Button, IconChevronDownOutlineRegular, Menu, type MenuEntry } from '@deepseek-ai/dsh-client-ui-primitives'
import { LayerfsGlyph } from '../overview/glyph.tsx'
import type { Translate } from './locale.ts'
import { positionOf, projectHue, type SessionProject } from './session-projects.ts'
import css from './project.module.css'

const OPEN_PAGE = '\u0000open-page'

/** A project's colour dot: its place in the session's list picks one of six hues. */
export function ProjectDot({ hue, className }: { hue: number | null, className?: string }): ReactNode {
  return <span className={clsx(css.dot, className)} data-hue={hue ?? 'none'} aria-hidden="true" />
}

/** A call's project as a small tag in its colour; a button when `onOpen` is given. */
export function ProjectTag({ project, hue, onOpen, title }: { project: string, hue: number | null, onOpen?: (() => void) | undefined, title?: string }): ReactNode {
  const body = <><ProjectDot hue={hue} /><span className={css.tagName}>{project}</span></>
  return onOpen
    ? <button type="button" className={clsx(css.tag, css.tagButton)} title={title ?? project} data-project-tag={project}
      onClick={(e) => { e.stopPropagation(); onOpen() }}>{body}</button>
    : <span className={css.tag} title={title ?? project} data-project-tag={project}>{body}</span>
}

/** Why a row is greyed: removed (renamed or gone), else unreachable; undefined when it is neither. */
export function rowNote(p: SessionProject, t: Translate): string | undefined {
  if (p.state === 'removed') return t(p.reason === 'renamed' ? 'pickerRenamed' : 'pickerGone')
  return p.unreachable ? t('pickerUnreachable', { reason: p.unreachable }) : undefined
}

function Row({ p, hue, t }: { p: SessionProject, hue: number | null, t: Translate }): ReactNode {
  const note = rowNote(p, t)
  return (
    <span className={clsx(css.row, note && css.unreachable)} title={note ? `${p.project}\n${note}` : p.project}>
      <ProjectDot hue={hue} />
      <span className={css.rowText}>
        <span className={css.rowName}>{p.project}</span>
        {note
          ? <span className={css.rowNote}>{note}</span>
          : p.branch ? <span className={css.rowNote}>{p.branch}</span> : null}
      </span>
    </span>
  )
}

/** The menu's rows: the session's projects, newest call first. Pure, for tests. */
export function pickerEntries(list: readonly SessionProject[], t: Translate): MenuEntry[] {
  return list.map((p): MenuEntry => ({ id: p.project, label: <Row p={p} hue={projectHue(list, p.project)} t={t} /> }))
}

export function ProjectPicker({ list, active, onPick, onOpenPage, t }: {
  list: readonly SessionProject[]
  active: string | null
  onPick: (project: string) => void
  onOpenPage: (project: string) => void
  t: Translate
}): ReactNode {
  const [open, setOpen] = useState(false)
  if (!list.length || !active) return null
  const at = positionOf(list, active)
  const current = list.find((p) => p.project === active)
  const note = current ? rowNote(current, t) : undefined
  const label = t('pickerLabel', { project: active })
  return (
    <Menu open={open} onClose={() => setOpen(false)} portal align="end" dense autoFocus selectedId={active}
      items={pickerEntries(list, t)} footer={[{ id: OPEN_PAGE, label: t('pickerOpenPage') }]}
      className={css.anchor}
      onSelect={(id) => {
        setOpen(false)
        if (id === OPEN_PAGE) onOpenPage(active)
        else onPick(id)
      }}
      anchor={(
        <Button variant="ghost" size="sm" className={clsx(css.button, note && css.unreachable)} aria-haspopup="menu" aria-expanded={open}
          aria-label={label} title={note ? `${active}\n${note}` : active} data-project-picker={active} data-project-state={current?.state}
          onClick={() => setOpen((v) => !v)}>
          <LayerfsGlyph size={14} />
          <span className={css.buttonName}>{active}</span>
          {at ? <span className={css.position}>{t('pickerPosition', { at: at.at, of: at.of })}</span> : null}
          <IconChevronDownOutlineRegular size={12} className={css.chevron} />
        </Button>
      )} />
  )
}
