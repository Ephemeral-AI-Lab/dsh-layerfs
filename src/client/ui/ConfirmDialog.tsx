import { useEffect, useRef, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { Button, Checkbox, Input } from '@deepseek-ai/dsh-client-ui-primitives'
import { Contained, DangerButton, Field, Refusal, StatusDot, type RefusalLabels } from './index.tsx'
import { DialogFrame } from './DialogFrame.tsx'
import css from './ui.module.css'

export interface ConfirmForce {
  label: string
  action: string
}

export interface ConfirmLabels {
  cancel: string
  close: string
  typeToConfirm?: string | undefined
  refusal: RefusalLabels
}

export interface ConfirmDialogProps {
  open?: boolean
  onClose: () => void
  title: string
  body?: string | undefined
  action: string
  name?: string | undefined
  force?: ConfirmForce | undefined
  plain?: boolean | undefined
  steps?: readonly string[] | undefined
  actionFid?: string | undefined
  /**
   * Its work is a host job the dialog only shows (docs/specs/progress-and-stop.md §1):
   * while it runs, Close and ✕ stay enabled, and closing leaves the job running
   * (every view of its subject shows it). Its refusal shows while the dialog is open.
   */
  closable?: boolean | undefined
  labels: ConfirmLabels
  run: (force: boolean) => Promise<unknown>
  children?: ReactNode
}

/** Shared confirmation dialog in its three forms: typed-name, plain, or red without a name. */
export function ConfirmDialog({
  open = true, onClose, title, body, action, name, force, plain, steps, actionFid, closable = false, labels, run, children,
}: ConfirmDialogProps): ReactNode {
  const [typed, setTyped] = useState('')
  const [forced, setForced] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(undefined)
  // closed while its job ran (closable): the end closes nothing and shows nothing here
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const on = !!force && forced
  const valid = !name || typed === name
  const hasBody = !!(body || steps?.length || name || force || children || error !== undefined)

  const go = async () => {
    if (!valid || busy) return
    setBusy(true)
    setError(undefined)
    try {
      await run(on)
      if (alive.current) onClose()
    } catch (e) {
      if (alive.current) setError(e)
    } finally {
      if (alive.current) setBusy(false)
    }
  }

  return (
    <Contained>
      <DialogFrame
        open={open}
        onClose={() => { if (!busy || closable) onClose() }}
        title={title}
        closeLabel={labels.close}
        busy={busy && !closable}
        className={clsx(css.confirmModal, busy && css.confirmModalBusy)}
        bodyClassName={css.confirmContent}
        footer={(
          <div className={css.confirmFooter}>
            <Button variant="outline" disabled={busy && !closable} data-modal-autofocus={!name ? '' : undefined} data-confirm-close={closable ? '' : undefined} onClick={onClose}>
              {busy && closable ? labels.close : labels.cancel}
            </Button>
            {plain ? (
              <Button
                variant="primary"
                disabled={!valid || busy}
                aria-busy={busy || undefined}
                data-fid={actionFid}
                onClick={() => { void go() }}
              >
                <ActionLabel busy={busy} label={on ? force.action : action} />
              </Button>
            ) : (
              <DangerButton
                disabled={!valid || busy}
                aria-busy={busy || undefined}
                data-fid={actionFid}
                onClick={() => { void go() }}
              >
                <ActionLabel busy={busy} label={on ? force.action : action} />
              </DangerButton>
            )}
          </div>
        )}
      >
        {hasBody ? (
          <form className={css.confirmForm} onSubmit={(e) => { e.preventDefault(); void go() }}>
            {body ? <p className={css.confirmBody}>{body}</p> : null}
            {steps?.length ? (
              <ol className={css.confirmSteps} data-steps={steps.length}>
                {steps.map((step, i) => <li key={i}>{step}</li>)}
              </ol>
            ) : null}
            {children}
            {name ? (
              <Field label={labels.typeToConfirm ?? name}>
                <Input
                  className={css.confirmMono}
                  value={typed}
                  placeholder={name}
                  disabled={busy}
                  autoComplete="off"
                  spellCheck={false}
                  aria-label={labels.typeToConfirm ?? name}
                  data-modal-autofocus=""
                  onChange={(e) => setTyped(e.target.value)}
                />
              </Field>
            ) : null}
            {force ? <Checkbox checked={forced} disabled={busy} onChange={setForced} label={force.label} /> : null}
            {error !== undefined ? <Refusal error={error} labels={labels.refusal} /> : null}
            <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
          </form>
        ) : undefined}
      </DialogFrame>
    </Contained>
  )
}

/** The action's words; while it runs a spinner joins them in the same box, so the button never changes width. */
function ActionLabel({ busy, label }: { busy: boolean, label: string }): ReactNode {
  return (
    <span className={css.busyLabel}>
      <span aria-hidden={busy || undefined} data-shown={!busy || undefined}>{label}</span>
      <span aria-hidden={!busy || undefined} data-shown={busy || undefined}><StatusDot state="ongoing" size={12} />{label}</span>
    </span>
  )
}
