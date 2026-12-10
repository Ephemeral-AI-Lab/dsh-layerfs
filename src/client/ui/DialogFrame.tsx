/**
 * The plugin's one dialog layout, composed around DSH's Modal in its headless
 * form (DSH keeps the mask, card, Escape, focus trap and return focus):
 *
 *   head    an icon tile, the title and one line of purpose, the close button
 *   body    scrolls between head and foot; long forms group their fields in
 *           DialogSection blocks on a quiet layer
 *   foot    always in view, above a hairline; hint or refusal on the left,
 *           Cancel and the action on the right
 *
 * FormModal (storage/parts.tsx), ConfirmDialog and Set up LayerFS use it, so
 * every dialog reads the same.
 */
import type { ReactNode } from 'react'
import clsx from 'clsx'
import { IconCloseOutlineRegular, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import tones from './tones.module.css'
import css from './dialog.module.css'

export type DialogTone = 'brand' | 'neutral' | 'danger' | 'warning' | 'success'

export interface DialogFrameProps {
  open?: boolean
  onClose: () => void
  title: string
  /** One line under the title: what the dialog is for. */
  purpose?: ReactNode
  /** The head's icon tile (16 px glyph). */
  icon?: ReactNode
  tone?: DialogTone
  closeLabel: string
  /** While true the close button reads as unavailable (onClose should ignore it too). */
  busy?: boolean
  footer?: ReactNode
  children?: ReactNode
  className?: string
  bodyClassName?: string
  /** A wider card for dialogs with lists or two columns. */
  wide?: boolean
}

export function DialogFrame({ open = true, onClose, title, purpose, icon, tone = 'brand', closeLabel, busy, footer, children, className, bodyClassName, wide }: DialogFrameProps): ReactNode {
  return (
    <Modal open={open} onClose={onClose} title={title} headless className={clsx(tones.lfTone, css.frame, wide && css.wide, busy && css.busy, className)}>
      <div className={css.head}>
        {icon ? <span className={css.icon} data-tone={tone} aria-hidden="true">{icon}</span> : null}
        <div className={css.titles}>
          <h2 className={css.title}>{title}</h2>
          {purpose ? <p className={css.purpose}>{purpose}</p> : null}
        </div>
        <button type="button" className={css.close} aria-label={closeLabel} title={closeLabel} disabled={busy} onClick={onClose}>
          <IconCloseOutlineRegular size={14} />
        </button>
      </div>
      {children !== undefined && children !== null && children !== false ? <div className={clsx(css.body, bodyClassName)}>{children}</div> : <div className={css.bodyEmpty} />}
      {footer ? <div className={css.foot}>{footer}</div> : null}
    </Modal>
  )
}

/** A group of fields on a quiet layer, with an optional small heading. */
export function DialogSection({ title, children, className }: { title?: string, children: ReactNode, className?: string }): ReactNode {
  return (
    <section className={clsx(css.section, className)} aria-label={title}>
      {title ? <h3 className={css.sectionTitle}>{title}</h3> : null}
      <div className={css.sectionBody}>{children}</div>
    </section>
  )
}
