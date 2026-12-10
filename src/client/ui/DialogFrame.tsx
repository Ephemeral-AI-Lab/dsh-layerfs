/**
 * The plugin's one dialog layout, composed around DSH's Modal in its headless
 * form (DSH keeps the mask, card, Escape, focus trap and return focus):
 *
 *   head    the title (18/600) and the close button: no icon tile, no purpose line
 *   body    scrolls between head and foot; long forms group their fields in
 *           DialogSection blocks, set apart by space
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
  /** Not drawn: the head is the title alone (design spec 1.6). Kept so callers compile while they drop it. */
  purpose?: ReactNode
  /** Not drawn: the head has no icon tile (design spec 1.6). Kept so callers compile while they drop it. */
  icon?: ReactNode
  /** Not drawn (it coloured the icon tile). */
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

export function DialogFrame({ open = true, onClose, title, closeLabel, busy, footer, children, className, bodyClassName, wide }: DialogFrameProps): ReactNode {
  return (
    <Modal open={open} onClose={onClose} title={title} headless className={clsx(tones.lfTone, css.frame, wide && css.wide, busy && css.busy, className)}>
      <div className={css.head}>
        <h2 className={css.title}>{title}</h2>
        <button type="button" className={css.close} aria-label={closeLabel} title={closeLabel} disabled={busy} onClick={onClose}>
          <IconCloseOutlineRegular size={14} />
        </button>
      </div>
      {children !== undefined && children !== null && children !== false ? <div className={clsx(css.body, bodyClassName)}>{children}</div> : <div className={css.bodyEmpty} />}
      {footer ? <div className={css.foot}>{footer}</div> : null}
    </Modal>
  )
}

/** A group of fields, set apart by space alone: no frame, and its name only for assistive tech (design spec 1). */
export function DialogSection({ title, children, className }: { title?: string, children: ReactNode, className?: string }): ReactNode {
  return (
    <section className={clsx(css.section, className)} aria-label={title}>
      <div className={css.sectionBody}>{children}</div>
    </section>
  )
}
