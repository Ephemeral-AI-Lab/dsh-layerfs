/**
 * The one DeepSeek Harness attribution presentation: the LayerFS brand line,
 * call-origin chips, session/turn/tool-call context, Commit attribution and
 * the offline note. Views pass a {@link HarnessBrandContext} built by the
 * shared adapters; this file never reads a raw caller or infers a session.
 */
import { useEffect, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { LayerfsGlyph } from '../overview/glyph.tsx'
import { compactSessionId } from '../../shared/session-branch.ts'
import type { HarnessAttribution, HarnessBrandContext, HarnessCallOrigin } from '../../shared/harness-brand.ts'
import { Notice, StateChip, type Tone } from './index.tsx'
import { StatusDot } from './StatusDot.tsx'
import type { HarnessBrandKey } from './harness-brand-locale.ts'
import css from './harness-brand.module.css'

/** The brand dictionary is spread into every LayerFS area's locale. */
export type BrandT = (key: HarnessBrandKey, params?: Record<string, string | number>) => string

const ATTRIBUTION: Record<HarnessAttribution, { label: HarnessBrandKey, tip: HarnessBrandKey, tone: Tone, dashed?: boolean }> = {
  direct: { label: 'brandDirect', tip: 'brandDirectTip', tone: 'success' },
  reconciled: { label: 'brandReconciled', tip: 'brandReconciledTip', tone: 'warning' },
  imported: { label: 'brandImported', tip: 'brandImportedTip', tone: 'info' },
  manual: { label: 'brandManual', tip: 'brandManualTip', tone: 'neutral' },
  unknown: { label: 'brandUnknown', tip: 'brandUnknownTip', tone: 'neutral', dashed: true },
}

const ORIGIN: Record<HarnessCallOrigin, { label: HarnessBrandKey, tip: HarnessBrandKey, tone: Tone, dashed?: boolean }> = {
  agent: { label: 'brandAgentCall', tip: 'brandAgentCallTip', tone: 'info' },
  host: { label: 'brandHostCall', tip: 'brandHostCallTip', tone: 'neutral' },
  background: { label: 'brandBackgroundCall', tip: 'brandBackgroundCallTip', tone: 'neutral', dashed: true },
  other: { label: 'brandOtherClient', tip: 'brandOtherClientTip', tone: 'neutral' },
  unknown: { label: 'brandUnknownCall', tip: 'brandUnknownCallTip', tone: 'neutral', dashed: true },
}

const shortSession = (id: string): string => compactSessionId(id).slice(0, 8) || id
const shortId = (id: string): string => id.length > 10 ? id.slice(0, 8) : id

/** The LayerFS product line: "LayerFS powered by DeepSeek Harness". */
export function BrandLine({ t, className, children }: { t: BrandT, className?: string, children?: ReactNode }): ReactNode {
  const label = t('brandPoweredBy')
  return (
    <span className={clsx(css.brandLine, className)} data-harness-brand="powered-by" title={label}>
      <LayerfsGlyph size={14} mono />
      <span>{label}</span>
      {children}
    </span>
  )
}

/** The attribution word, tone and tooltip, always with a text label. */
export function AttributionChip({ attribution, t, className }: { attribution: HarnessAttribution, t: BrandT, className?: string }): ReactNode {
  const word = ATTRIBUTION[attribution]
  return (
    <StateChip tone={word.tone} dot={attribution !== 'unknown'} dashed={word.dashed} label={t(word.label)}
      title={t(word.tip)} className={clsx(css.attribution, className)} data-attribution={attribution} data-harness-attribution="" />
  )
}

function OriginChip({ origin, t }: { origin: HarnessCallOrigin, t: BrandT }): ReactNode {
  const word = ORIGIN[origin]
  return (
    <StateChip tone={word.tone} dot={origin === 'agent' || origin === 'host'} dashed={word.dashed}
      label={t(word.label)} title={t(word.tip)} className={css.origin} data-call-origin={origin} />
  )
}

function SessionChip({ brand, t }: { brand: HarnessBrandContext, t: BrandT }): ReactNode {
  if (!brand.sessionId) return null
  const name = brand.sessionTitle?.trim() || shortSession(brand.sessionId)
  return (
    <span className={css.sessionChip} data-harness-session={brand.sessionId}>
      <span className={css.muted}>{t('brandSession')}</span>
      <span className={css.sessionName} title={brand.sessionId}>{name}</span>
    </span>
  )
}

function ToolCallChip({ id, t }: { id: string, t: BrandT }): ReactNode {
  return (
    <span className={css.toolCallChip} data-harness-tool-call={id} title={id}>
      <span className={css.muted}>{t('brandToolCall')}</span>
      <code className={css.code}>{shortId(id)}</code>
    </span>
  )
}

function CommitChip({ brand, t, compact }: { brand: HarnessBrandContext, t: BrandT, compact: boolean }): ReactNode {
  const commit = brand.commit
  if (!commit) return null
  const created = commit.createdBySession
  const label = created ? t('brandCommitCreated') : t('brandCommitNotCreated')
  return (
    <span className={clsx(css.commitChip, compact && css.commitCompact)} data-harness-commit={commit.id ?? ''}
      data-commit-created={created || undefined} title={`${label}${commit.id ? `\n${commit.id}` : ''}`}>
      {!compact || created
        ? <span className={css.commitWord}>{compact ? t('brandCommitCreated') : label}</span>
        : <span className={css.commitWord}>{t('brandCommit')}</span>}
      {commit.id ? <code className={css.code} title={commit.id}>{shortId(commit.id)}</code> : null}
    </span>
  )
}

/** A call/Commit's full attribution context. Compact is for dense table rows. */
export function HarnessCallContext({ brand, t, compact = false, showCommit = true, className }: {
  brand: HarnessBrandContext
  t: BrandT
  compact?: boolean
  showCommit?: boolean
  className?: string
}): ReactNode {
  const calledBy = brand.fromHarness ? t('brandCalledBy')
    : brand.callOrigin === 'other' ? t('brandOtherClient') : t('brandUnknownCall')
  return (
    <span className={clsx(css.context, compact && css.compact, className)} data-harness-context=""
      data-call-origin={brand.callOrigin} data-attribution={brand.attribution}
      aria-label={brand.fromHarness ? t('brandCallFrom') : calledBy}>
      {brand.fromHarness ? <span className={css.brandWord}>{calledBy}</span> : null}
      <OriginChip origin={brand.callOrigin} t={t} />
      {brand.sessionId ? <SessionChip brand={brand} t={t} /> : null}
      {brand.turn !== undefined ? <span className={css.meta} data-harness-turn={brand.turn}>{t('brandTurn', { n: brand.turn })}</span> : null}
      {brand.toolCallId ? <ToolCallChip id={brand.toolCallId} t={t} /> : null}
      {showCommit ? <CommitChip brand={brand} t={t} compact={compact} /> : null}
      <AttributionChip attribution={brand.attribution} t={t} />
    </span>
  )
}

/** A Commit detail's attribution block: always states whether this session created it. */
export function HarnessCommitContext({ brand, t, className }: { brand: HarnessBrandContext, t: BrandT, className?: string }): ReactNode {
  if (!brand.fromHarness && !brand.commit && !brand.sessionId) return null
  return <HarnessCallContext brand={brand} t={t} className={clsx(css.commitContext, className)} />
}

/** A session row's quiet Harness label and its direct/imported/unknown attribution. */
export function HarnessSessionLabel({ brand, t, className }: { brand: HarnessBrandContext, t: BrandT, className?: string }): ReactNode {
  if (!brand.sessionId) return null
  const name = brand.sessionTitle?.trim() || shortSession(brand.sessionId)
  return (
    <span className={clsx(css.sessionLabel, className)} data-harness-session={brand.sessionId} data-attribution={brand.attribution}>
      <span className={css.muted}>{t('brandSession')}</span>
      <span className={css.sessionName} title={brand.sessionId}>{name}</span>
      <AttributionChip attribution={brand.attribution} t={t} />
    </span>
  )
}

/** The brand's loading state (used beside a page's own Loading). */
export function HarnessBrandLoading({ t, label }: { t: BrandT, label?: string }): ReactNode {
  return <span className={css.state} role="status"><StatusDot state="ongoing" size={11} />{label ?? t('brandLoading')}</span>
}

/** The brand's empty state. */
export function HarnessBrandEmpty({ t }: { t: BrandT }): ReactNode {
  return <span className={css.state} data-harness-empty="">{t('brandEmpty')}</span>
}

/** Offline is data freshness, not an error: keep the last data and say it may be stale. */
export function HarnessOfflineNote({ api, t, className }: {
  api?: { connected?: () => boolean, onEvent?: (type: string, listener: (event: any) => void) => () => void } | undefined
  t: BrandT
  className?: string
}): ReactNode {
  const [online, setOnline] = useState(() => api?.connected?.() ?? true)
  useEffect(() => {
    if (!api?.onEvent) return undefined
    const off = api.onEvent('connection', (event) => setOnline(event?.data?.connected === true))
    return off
  }, [api])
  if (online) return null
  return <Notice tone="warning" role="status" className={clsx(css.offline, className)} data-harness-offline="">{t('brandOffline')}</Notice>
}
