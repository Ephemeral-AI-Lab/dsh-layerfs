/**
 * One saved file of a project Branch, read-only, in three views: Code (the
 * text, line-numbered and highlighted), Blame (the saved version that last
 * wrote each line) and History (the versions that changed this file, each
 * with its diff). Selecting a version in Blame opens it in History.
 */
import { useCallback, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { LayerfsApi } from '../api.ts'
import { filesApi } from './api.ts'
import { FileBlame } from './FileBlame.tsx'
import { FileHistory } from './FileHistory.tsx'
import type { Translate } from './types.ts'
import { WindowedText, type TextWindow } from './WindowedText.tsx'
import css from './Files.module.css'

export { codeLabels } from './labels.ts'

/** The file views a viewer switches between. */
export type FileMode = 'code' | 'blame' | 'history'

export interface FileViewerProps {
  api: LayerfsApi
  /** The project key, `<store>/<project>`. */
  project: string
  branch: string
  /** Absolute path in the project. */
  path: string
  /** A saved Commit or Layer id; the Branch's saved head when omitted. */
  pin?: string | undefined
  t: Translate
  /** The view shown; the viewer keeps its own when the caller does not. */
  mode?: FileMode | undefined
  onModeChange?: ((mode: FileMode) => void) | undefined
  /** Buttons at the end of the mode bar (Export). */
  actions?: ReactNode
}

export function FileViewer({ api, project, branch, path, pin, t, mode: controlled, onModeChange, actions }: FileViewerProps): ReactNode {
  const [own, setOwn] = useState<FileMode>('code')
  const mode = controlled ?? own
  // The version Blame asked History to open.
  const [focus, setFocus] = useState<string | undefined>(undefined)
  const setMode = (next: FileMode) => { setOwn(next); onModeChange?.(next) }
  const options = [
    { value: 'code' as const, label: t('files_modeCode') },
    { value: 'blame' as const, label: t('files_modeBlame') },
    { value: 'history' as const, label: t('files_modeHistory') },
  ]
  const id = `files-mode-${path.replace(/[^\w-]/g, '_')}`
  const pick = (next: FileMode) => { if (next !== 'history') setFocus(undefined); setMode(next) }
  // one tab stop; arrows, Home and End move the selection (the ARIA tabs pattern)
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const at = options.findIndex((o) => o.value === mode)
    const to = e.key === 'ArrowRight' ? (at + 1) % options.length
      : e.key === 'ArrowLeft' ? (at + options.length - 1) % options.length
        : e.key === 'Home' ? 0 : e.key === 'End' ? options.length - 1 : -1
    if (to < 0) return
    e.preventDefault()
    const next = options[to]!.value
    pick(next)
    e.currentTarget.querySelector<HTMLElement>(`#${CSS.escape(`${id}-${next}`)}`)?.focus()
  }
  return (
    <div className={css.fileView}>
      <div className={css.modeBar} role="tablist" aria-label={t('files_modeLabel')} onKeyDown={onKey}>
        {options.map((o) => {
          const on = o.value === mode
          return (
            <button key={o.value} type="button" role="tab" id={`${id}-${o.value}`} className={css.modeTab}
              aria-selected={on} aria-controls={on ? `${id}-${o.value}-panel` : undefined} tabIndex={on ? 0 : -1}
              onClick={() => pick(o.value)}>{o.label}</button>
          )
        })}
        {actions != null ? <span className={css.modeActions}>{actions}</span> : null}
      </div>
      <div className={css.modeBody} id={`${id}-${mode}-panel`} role="tabpanel" aria-labelledby={`${id}-${mode}`}>
        {mode === 'blame'
          ? <FileBlame api={api} project={project} branch={branch} path={path} pin={pin} t={t} onInspect={(version) => { setFocus(version); setMode('history') }} />
          : mode === 'history'
            ? <FileHistory key={focus ?? ''} api={api} project={project} branch={branch} path={path} pin={pin} t={t} focus={focus} />
            : <FileCode api={api} project={project} branch={branch} path={path} pin={pin} t={t} />}
      </div>
    </div>
  )
}

/** The Code view: the saved file in windows of lines (`file.read` from a line). */
function FileCode({ api, project, branch, path, pin, t }: Omit<FileViewerProps, 'mode' | 'onModeChange' | 'actions'>): ReactNode {
  const read = useCallback((line?: number): Promise<TextWindow<number>> => filesApi.file(api, project, branch, path, pin, line)
    .then((w) => ({ text: w.text, binary: w.binary, size: w.size, next: w.next_line, clipped: w.line_truncated })), [api, project, branch, path, pin])
  return <WindowedText read={read} path={path} t={t} />
}
