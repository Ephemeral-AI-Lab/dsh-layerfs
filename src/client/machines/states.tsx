/**
 * Shared empty, skeleton loading, and error states for the Machines area.
 * Store views keep ../ui/index.tsx.
 */
import type { ReactNode } from 'react'
import clsx from 'clsx'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
import { refusalOf } from '../ui/index.tsx'
import { useMachinesContext } from './context.tsx'
import type { MachinesKey } from './locale.ts'
import css from './machines.module.css'

const ERROR_KEYS: Record<string, MachinesKey> = {
  Busy: 'stateErrorBusy',
  Locked: 'stateErrorBusy',
  Unavailable: 'stateErrorUnavailable',
  CliUnavailable: 'stateErrorCliUnavailable',
  Timeout: 'stateErrorTimeout',
  NotFound: 'stateErrorNotFound',
  NoSuchMachine: 'stateErrorNotFound',
  NoSuchSandbox: 'stateErrorNotFound',
  NoSuchPath: 'stateErrorNotFound',
  Unsupported: 'stateErrorUnsupported',
  CliIncompatible: 'stateErrorUnsupported',
  Cancelled: 'stateErrorCancelled',
  PermissionDenied: 'stateErrorPermission',
  Unauthorized: 'stateErrorPermission',
}

/** Map a LayerFS refusal code (and transport) to its localized human-readable copy key. */
export function errorMessageKey(code: string, transport?: string): MachinesKey {
  if (code in ERROR_KEYS) return ERROR_KEYS[code]!
  if (transport === 'unavailable') return 'stateErrorUnavailable'
  if (transport === 'usage-incompatible') return 'stateErrorUnsupported'
  return 'stateLoadErrorBody'
}

export interface MachineEmptyProps {
  icon?: ReactNode
  title: string
  body?: ReactNode
  action?: ReactNode
  compact?: boolean
  className?: string
  role?: string
  [key: `data-${string}`]: string | boolean | undefined
}

/**
 * Centered empty state on the page (design spec, 2026-12-11): the title and
 * its action, no frame and no icon (`icon` is accepted and not drawn); `body`
 * only for a fact the reader needs (why it is unavailable), never to explain.
 */
export function MachineEmpty({ title, body, action, compact, className, role, ...rest }: MachineEmptyProps): ReactNode {
  return (
    <div {...rest} className={clsx(css.stateBox, compact && css.stateBoxCompact, className)} role={role}>
      <p className={css.stateTitle}>{title}</p>
      {body != null && <p className={css.stateBody}>{body}</p>}
      {action && <div className={css.stateAction}>{action}</div>}
    </div>
  )
}

/** A single pulsing skeleton block (1.4s ease-in-out, static under prefers-reduced-motion). */
export function SkeletonBlock({ className, width, height }: { className?: string, width?: number | string, height?: number | string }): ReactNode {
  const style = width !== undefined || height !== undefined ? { width, height } : undefined
  return <span className={clsx(css.skBlock, className)} style={style} aria-hidden="true" />
}

/** Pure renderer for a layout-shaped loading skeleton (safe inside callback props such as `FileTree.pending`). */
export function renderMachineSkeleton({ t, label, children, className }: { t: ReturnType<typeof useMachinesContext>['t'], label?: string, children: ReactNode, className?: string }): ReactNode {
  return (
    <div className={clsx(css.skeleton, className)} role="status" aria-label={label ?? t('stateLoading')}>
      {children}
    </div>
  )
}

/** Layout-shaped loading skeleton wrapper with localized accessible status label. */
export function MachineSkeleton(props: { label?: string, children: ReactNode, className?: string }): ReactNode {
  const { t } = useMachinesContext()
  return renderMachineSkeleton({ ...props, t })
}

export interface MachineErrorProps {
  error: unknown
  title?: string
  body?: string
  detailsLabel?: string
  retryLabel?: string
  retryDisabled?: boolean
  onRetry?: () => void
  compact?: boolean
  className?: string
  [key: `data-${string}`]: string | boolean | undefined
}

/** Pure renderer for `MachineError` (safe inside callback props such as `FileTree.failed`). */
export function renderMachineError({
  t, error, title, body, detailsLabel, retryLabel, retryDisabled, onRetry, compact, className, ...rest
}: MachineErrorProps & { t: ReturnType<typeof useMachinesContext>['t'] }): ReactNode {
  const r = refusalOf(error)
  const humanBody = body ?? t(errorMessageKey(r.code, r.transport))
  const raw = r.code && r.message && r.code !== r.message ? `${r.code}: ${r.message}` : (r.message || r.code)
  return (
    <div {...rest} className={clsx(css.stateBox, compact && css.stateBoxCompact, className)} role="alert">
      <p className={css.stateTitle}>{title ?? t('stateLoadError')}</p>
      <p className={css.stateBody}>{humanBody}</p>
      <details className={css.raw}>
        <summary>{detailsLabel ?? t('stateRawDetails')}</summary>
        <code>{raw}</code>
      </details>
      {onRetry && (
        <div className={css.stateAction}>
          <Button variant="outline" size="sm" disabled={retryDisabled} onClick={onRetry}>
            {retryLabel ?? t('stateRetry')}
          </Button>
        </div>
      )}
    </div>
  )
}

/**
 * Error state on the page: localized human-readable message by error code,
 * raw error preserved inside a collapsed `<details>` fold, and Retry.
 */
export function MachineError(props: MachineErrorProps): ReactNode {
  const { t } = useMachinesContext()
  return renderMachineError({ ...props, t })
}
