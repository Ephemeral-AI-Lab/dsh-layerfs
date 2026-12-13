/** Small pieces Storage's views share: refusal words, the Store glyph, and a form in a DSH modal. */
import { useState, type CSSProperties, type ReactNode } from 'react'
import clsx from 'clsx'
import { Button, Input } from '@deepseek-ai/dsh-client-ui-primitives'
import { DialogFrame } from '../ui/DialogFrame.tsx'
import { StatusDot } from '../ui/StatusDot.tsx'
import { StoreKindGlyph } from '../machines/icons.tsx'
import { DangerButton, Field, Refusal, type RefusalLabels } from '../ui/index.tsx'
import type { LocationWords } from '../projects/setup/MachineTiles.tsx'
import type { StorageT } from './locale.ts'
import { storeStateWords } from './model.ts'
import type { StorageView } from './types.ts'
import type { CallWords } from '../ui/CallProgress.tsx'
import css from './Storage.module.css'

/** A host call's words (CallProgress) from Storage's dictionary; `stop` names what its Stop stops. */
export const callWords = (t: StorageT, stop: string): CallWords => ({
  waiting: t('callWaiting'), stop, stopping: t('callStopping'), cantStop: t('callCantStop'), elapsed: (time) => t('callElapsed', { time }),
})

/** The words a LayerFS refusal needs, from Storage's dictionary. */
export function refusalLabels(t: StorageT): RefusalLabels {
  return {
    category: (kind) => kind === 'usage' ? t('refusalUsage') : kind === 'unavailable' ? t('refusalUnavailable') : kind === 'unknown' ? t('refusalUnknown') : t('refusalRefusal'),
    inTheWay: t('inTheWay'),
    kind: (kind) => kind.charAt(0).toUpperCase() + kind.slice(1),
    phase: (phase) => t('phase', { phase }),
    operation: (op) => t('operation', { op }),
    unsaved: t('unsavedIn'),
  }
}

/**
 * The quiet **Session** tag on a Sandbox card: this Sandbox belongs to one
 * conversation today and is removed when that conversation closes. Nothing
 * else about the Sandbox changes; a Sandbox with no owner draws no tag.
 */
export function SessionTag({ sessionId, t }: { sessionId?: string | null, t: StorageT }): ReactNode {
  if (!sessionId) return null
  return <span className={css.sessionTag} title={t('sessionOwnedTitle')} data-session-owned={sessionId}>{t('sessionOwned')}</span>
}

/** A Store's glyph: its kind's mark, the SQLite feather or the PostgreSQL elephant (`mono` draws it in the text color). */
export function StoreGlyph({ kind, size = 18, mono }: { kind: 'sqlite' | 'postgresql' | string, size?: number, mono?: boolean }): ReactNode {
  return <StoreKindGlyph kind={kind} size={size} mono={mono} />
}

export interface FormModalProps {
  open: boolean
  onClose: () => void
  title: string
  /** The submit button's words. */
  action: string
  /** Whether the form can be submitted. */
  valid: boolean
  /** Runs the action; a refusal stays under the form. Resolves to close. */
  submit: () => Promise<unknown>
  /** Why the action is not ready yet. */
  hint?: string | undefined
  /** What the footer says while the action runs. */
  busyHint?: string | undefined
  /** The action's words while it runs ("Creating…"); the button keeps its width. */
  busyAction?: string | undefined
  t: StorageT
  danger?: boolean
  /** The action leads on to another step (it does not close the form). */
  keepOpen?: boolean | undefined
  /** Hide the secondary Cancel button when the modal only reports a completed result. */
  hideCancel?: boolean | undefined
  /** A wider card (a list of choices). */
  wide?: boolean | undefined
  /**
   * Draws a refusal as one line in the footer's hint slot instead of the
   * refusal block under the form (LayerFS's words go in its `title`).
   */
  renderError?: ((error: unknown) => { line: string, detail: string }) | undefined
  /** Told of each refusal (and `undefined` when the form is sent again), so fields can mark themselves. */
  onError?: ((error: unknown) => void) | undefined
  children: ReactNode
}

/**
 * A form in the shared dialog frame (ui/DialogFrame.tsx): its title; its fields; a foot that stays in view with the hint or refusal on
 * the left and one submit, whose refusal shows under the fields.
 */
export function FormModal({ open, onClose, title, action, valid, submit, hint, busyHint, busyAction, t, danger, keepOpen, hideCancel, wide, renderError, onError, children }: FormModalProps): ReactNode {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(undefined)
  const go = async () => {
    if (!valid || busy) return
    setBusy(true)
    setError(undefined)
    onError?.(undefined)
    try {
      await submit()
      if (!keepOpen) onClose()
    } catch (e) {
      setError(e)
      onError?.(e)
    } finally {
      setBusy(false)
    }
  }
  const press = () => { void go() }
  const label = <BusyLabel busy={busy} idle={action} running={busyAction} />
  return (
    <DialogFrame open={open} onClose={() => { if (!busy) onClose() }} title={title}
      closeLabel={t('close')} busy={busy} wide={wide} className={css.modal} bodyClassName={css.modalContent}
      footer={(
        <div className={css.modalFooter}>
          {busy && busyHint ? <span className={css.modalHint} role="status">{busyHint}</span>
            : error !== undefined && renderError ? (() => { const e = renderError(error); return <span className={css.modalError} role="alert" title={e.detail}>{e.line}</span> })()
              : hint ? <span className={css.modalHint} title={hint}>{hint}</span> : <span />}
          <div className={css.modalActions}>
            {hideCancel ? null : <Button variant="outline" onClick={onClose} disabled={busy}>{t('cancel')}</Button>}
            {danger ? (
              <DangerButton disabled={!valid || busy} aria-busy={busy} title={!valid && !busy && hint ? hint : undefined} onClick={press}>{label}</DangerButton>
            ) : (
              <Button variant="primary" disabled={!valid || busy} aria-busy={busy} title={!valid && !busy && hint ? hint : undefined} onClick={press}>{label}</Button>
            )}
          </div>
        </div>
      )}>
      <form className={css.form} onSubmit={(e) => { e.preventDefault(); void go() }}>
        {children}
        {error !== undefined && !renderError ? <Refusal error={error} labels={refusalLabels(t)} /> : null}
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </DialogFrame>
  )
}

/**
 * A button's words that keep the button's width while it runs: the idle
 * label and the spinner with the running label share one grid cell, the
 * hidden one still holding its space, so nothing jumps.
 */
export function BusyLabel({ busy, idle, running }: { busy: boolean, idle: string, running?: string | undefined }): ReactNode {
  return (
    <span className={css.busyLabel}>
      <span aria-hidden={busy || undefined} data-shown={!busy || undefined}>{idle}</span>
      <span aria-hidden={!busy || undefined} data-shown={busy || undefined}><StatusDot state="ongoing" size={12} />{running ?? idle}</span>
    </span>
  )
}

/** A labelled text input. */
export function TextField({ label, value, onChange, hint, error, invalid, placeholder, mono, autoFocus, type, disabled }: {
  label: string
  value: string
  onChange: (v: string) => void
  hint?: string | undefined
  error?: string | null | undefined
  /** Marked as refused without words (a refused form says why once, in its footer). */
  invalid?: boolean | undefined
  placeholder?: string | undefined
  mono?: boolean
  autoFocus?: boolean
  type?: string
  disabled?: boolean | undefined
}): ReactNode {
  return (
    <Field label={label} hint={hint} error={error} invalid={invalid}>
      <Input className={clsx(css.fieldInput, mono && css.monoInput)} aria-invalid={error || invalid ? true : undefined} value={value} placeholder={placeholder} type={type} disabled={disabled} autoComplete="off" spellCheck={false} aria-label={label}
        data-modal-autofocus={autoFocus ? '' : undefined} onChange={(e) => onChange(e.target.value)} />
    </Field>
  )
}

/** Two to three exclusive options as tiles (a kind of Store, a provider). */
export function TileChoice<V extends string>({ label, value, onChange, options }: {
  label: string
  value: V
  onChange: (v: V) => void
  options: readonly { value: V, label: string, body?: string | undefined, icon?: ReactNode, disabled?: string | null | undefined }[]
}): ReactNode {
  return (
    <div role="radiogroup" aria-label={label} className={css.tiles} style={{ '--tile-count': options.length } as CSSProperties}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} aria-disabled={!!o.disabled || undefined}
          className={css.tile} data-checked={value === o.value || undefined} onClick={() => { if (!o.disabled) onChange(o.value) }}>
          {o.icon ? <span className={css.tileIcon}>{o.icon}</span> : null}
          <span className={css.tileText}>
            <span className={css.tileLabel}>{o.label}</span>
            {o.disabled || o.body ? <span className={css.tileBody}>{o.disabled ?? o.body}</span> : null}
          </span>
        </button>
      ))}
    </div>
  )
}

/** Push: an arrow up out of a tray (a Store leaves for a machine). */
export function PushGlyph({ size = 13 }: { size?: number }): ReactNode {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M8 10.5V2.5M5 5.5l3-3 3 3" />
      <path d="M2.75 10v2.25c0 .7.55 1.25 1.25 1.25h8c.7 0 1.25-.55 1.25-1.25V10" />
    </svg>
  )
}

/** Pull: an arrow down into a tray (a Store comes home). */
export function PullGlyph({ size = 13 }: { size?: number }): ReactNode {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M8 2.5v8M5 7.5l3 3 3-3" />
      <path d="M2.75 10v2.25c0 .7.55 1.25 1.25 1.25h8c.7 0 1.25-.55 1.25-1.25V10" />
    </svg>
  )
}

/** Detach: a broken link. */
export function UnlinkGlyph({ size = 13 }: { size?: number }): ReactNode {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" aria-hidden="true">
      <path d="M6.5 4.5 7.75 3.25a2.47 2.47 0 0 1 3.5 3.5L10 8" />
      <path d="M9.5 11.5 8.25 12.75a2.47 2.47 0 0 1-3.5-3.5L6 8" />
      <path d="M2.5 2.5l1.5 1.5M12 12l1.5 1.5" />
    </svg>
  )
}

/** A machine picker's words (projects/setup MachineTiles), for this computer's OS. */
export function locationWords(t: StorageT, view: Pick<StorageView, 'computer'> | undefined): LocationWords {
  const os = view?.computer?.os
  return {
    thisMac: t(os === 'linux' ? 'nsThisLinux' : os === 'windows' ? 'nsThisPc' : 'nsThisMac'),
    running: t('nsRunning'), stopped: t('nsStopped'), default: t('nsDefault'), here: t('nsHere'),
    hostOs: os === 'linux' ? 'linux' : os === 'windows' || os === 'other' ? 'pc' : 'mac',
    state: (s) => storeStateWords(s, t),
  }
}
