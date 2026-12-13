/**
 * Backups as pairs (backups.ts holds the states):
 *
 * - Pair: the Store and its copy with one arrow from the newer side
 *   (= same, → Store newer, ← copy newer, ⇄ both, ? not checked).
 * - StoreBackupsCard: a SQLite Store page's copies, one row each (bucket,
 *   pair, file, date, one button). No banners: a blocked button is disabled
 *   with its reason in the tooltip.
 * - HomeBuckets: Home › Buckets, one row per connected bucket.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { Button, IconArchiveOutlineRegular, IconDatabaseOutlineRegular, IconPlusOutlineRegular, MenuItemButton, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import { enc, type LayerfsApi } from '../api.ts'
import { ago } from '../files/format.ts'
import type { Translate } from '../files/types.ts'
import { BucketProviderGlyph } from './bucket-glyph.tsx'
import { EmptyState } from '../files/States.tsx'
import { ExplainedButton, LinkButton, MoreMenu } from '../ui/index.tsx'
import { StatusDot } from '../ui/StatusDot.tsx'
import type { StorageT } from './locale.ts'
import { restoreWaitsFor, storeWaitsFor } from './model.ts'
import { PAIR, storeCopies, unlisted, type PairState, type StoreCopy } from './backups.ts'
import type { BucketRow, StorageView, StoreRow } from './types.ts'
import css from './Backups.module.css'
import ov from './StoreOverview.module.css'

export const TIP: Record<PairState, Parameters<StorageT>[0]> = {
  current: 'bkTipSame', store_changed: 'bkTipStore', bucket_changed: 'bkTipCopy', both_changed: 'bkTipBoth',
  missing: 'bkTipMissing', unlinked: 'bkTipUnlinked', unknown: 'bkTipUnknown',
}

/** The arrow between the two sides, drawn from the newer one. */
export function Arrow({ dir, width = 28 }: { dir: string, width?: number }): ReactNode {
  return (
    <svg className={css.arrow} width={width} height="12" viewBox="0 0 28 12" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      {dir === 'same' ? <><path d="M6 4h16" /><path d="M6 8h16" /></> : null}
      {dir === 'out' ? <><path d="M3 6h21" /><path d="M20 2l4 4-4 4" /></> : null}
      {dir === 'in' ? <><path d="M4 6h21" /><path d="M8 2L4 6l4 4" /></> : null}
      {dir === 'both' ? <><path d="M4 4h20" /><path d="M21 1l3 3-3 3" /><path d="M4 8h20" /><path d="M7 5L4 8l3 3" /></> : null}
      {dir === 'unknown' ? <path d="M3 6h22" strokeDasharray="2 3" /> : null}
    </svg>
  )
}

/** Store ⇄ copy: the two sides and the arrow; its word is the tooltip. */
export function Pair({ state, t }: { state: PairState, t: StorageT }): ReactNode {
  const { dir } = PAIR[state]
  const tip = t(TIP[state])
  return (
    <Tooltip label={tip} side="top" delayMs={300} portal>
      <span className={css.pair} data-dir={dir} data-state={state} role="img" aria-label={tip} tabIndex={0}>
        <span className={css.side} data-gone={state === 'unlinked' || undefined}><IconDatabaseOutlineRegular size={14} /></span>
        <Arrow dir={dir} />
        <span className={css.side} data-gone={state === 'missing' || undefined}><IconArchiveOutlineRegular size={14} /></span>
      </span>
    </Tooltip>
  )
}

/** One row: name, pair, file, date, button (and a ⋯ for the rest). */
export function CopyRow({ name, state, file, at, now, t, action, menu, data }: {
  name: ReactNode, state: PairState, file: string, at: number | null, now: number, t: StorageT
  action: ReactNode, menu?: ReactNode, data?: Record<string, string>
}): ReactNode {
  return (
    <div className={css.row} {...data}>
      <span className={css.name}>{name}</span>
      <Pair state={state} t={t} />
      <span className={css.file} title={file}>{file}</span>
      <span className={css.when}>{at ? ago(at, now, t as Translate) : '—'}</span>
      <span className={css.act}>{action}</span>
      <span className={css.menu}>{menu}</span>
    </div>
  )
}

/** Lists the named buckets that were never listed, once per mount (one read each); `listed` reads the view again as each answers. */
function useListOnce(api: LayerfsApi, names: readonly string[], buckets: readonly BucketRow[], listed: () => void): void {
  const key = unlisted(names, buckets).join(',')
  useEffect(() => {
    if (!key) return
    for (const b of key.split(',')) void api.call('GET', `/api/buckets/${enc(b)}/files`).catch(() => undefined).finally(listed)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, key])
}

/** The Store page's Backups card (SQLite). */
export function StoreBackupsCard({ s, view, api, t, now, runningJob, mounted = 0, onBackUp, onRestore, onConnect, onKeepBoth, onListed }: {
  s: StoreRow, view: StorageView, api: LayerfsApi, t: StorageT, now: number, runningJob: boolean
  /** Workspaces mounting the Store's projects now: a restore waits until none is. */
  mounted?: number
  /** Both changed: a new file, or the copy as a new Store. */
  onKeepBoth: (bucket: string, file: string) => void
  /** A listing or a backup answered: read the view again. */
  onListed: () => void
  /** The Back up dialog: on a bucket, `fresh` when the link's file can't be written over. */
  onBackUp: (bucket?: string, fresh?: boolean) => void
  /** Confirm, then replace the Store with the copy. */
  onRestore: (bucket: string, file: string) => void
  onConnect: () => void
}): ReactNode {
  const buckets = view.buckets ?? []
  const copies = storeCopies(s, buckets)
  useListOnce(api, copies.map((c) => c.link.bucket), buckets, onListed)
  const [busy, setBusy] = useState<string | null>(null)
  const blocked = storeWaitsFor(s, t, runningJob)
  const run = (bucket: string, p: Promise<unknown>) => { setBusy(bucket); void p.catch(() => undefined).finally(() => { setBusy(null); onListed() }) }
  const backUp = (c: StoreCopy) => run(c.link.bucket, api.call('POST', `/api/stores/${enc(s.name)}/backup`, { bucket: c.link.bucket, file: c.link.file }))
  const check = (c: StoreCopy) => run(c.link.bucket, api.call('GET', `/api/buckets/${enc(c.link.bucket)}/files`))
  const button = (c: StoreCopy): ReactNode => {
    const action = PAIR[c.state].action
    const going = busy === c.link.bucket
    const common = { size: 'sm' as const, variant: 'outline' as const, disabled: blocked !== null || going, disabledReason: blocked ?? undefined, 'aria-busy': going || undefined, icon: going ? <StatusDot state="ongoing" size={12} /> : undefined }
    switch (action) {
      case 'backup': return <ExplainedButton {...common} data-backup-act="backup" onClick={() => backUp(c)}>{t('bkBackUp')}</ExplainedButton>
      case 'backupNew': return <ExplainedButton {...common} data-backup-act="backup-new" onClick={() => onBackUp(c.link.bucket, true)}>{t('bkBackUpNew')}</ExplainedButton>
      case 'keepBoth': return <ExplainedButton {...common} data-backup-act="keep-both" onClick={() => onKeepBoth(c.link.bucket, c.link.file)}>{t('bkKeepBoth')}</ExplainedButton>
      case 'restore': {
        const why = blocked ?? restoreWaitsFor(s, mounted, t)
        return <ExplainedButton {...common} disabled={why !== null || going} disabledReason={why ?? undefined} data-backup-act="restore" onClick={() => onRestore(c.link.bucket, c.link.file)}>{t('bkRestore')}</ExplainedButton>
      }
      case 'check': return <ExplainedButton {...common} disabled={going} disabledReason={undefined} variant="ghost" data-backup-act="check" onClick={() => check(c)}>{t('bkCheck')}</ExplainedButton>
      default: return null
    }
  }
  const menu = (c: StoreCopy): ReactNode => {
    const why = blocked ?? (c.state === 'current' || c.state === 'unknown' ? null : t('bkNotSameReason'))
    return (
      <MoreMenu label={t('bkActions', { name: c.link.bucket })}>
        {(close) => <MenuItemButton disabled={why !== null} disabledReason={why ?? undefined} onSelect={() => { close(); backUp(c) }}>{t('bkBackUpNow')}</MenuItemButton>}
      </MoreMenu>
    )
  }
  return (
    <section className={ov.card} data-store-backups={s.name}>
      <div className={ov.cardHead}>
        <h2>{t('bkBackups')}</h2>
        <span className={ov.cardTools}>
          <Button variant="ghost" size="sm" className={ov.link} icon={<IconPlusOutlineRegular size={12} />} disabled={blocked !== null} title={blocked ?? undefined}
            data-store-backup-to onClick={() => (buckets.length ? onBackUp() : onConnect())}>{t('bkBackUpTo')}</Button>
        </span>
      </div>
      {copies.length ? (
        <div className={css.rows}>
          {copies.map((c) => (
            <CopyRow key={c.link.bucket} state={c.state} file={c.link.file} at={c.at} now={now} t={t} data={{ 'data-copy': c.link.bucket }}
              name={<><BucketProviderGlyph provider={c.bucket?.provider} size={14} /><span>{c.link.bucket}</span></>}
              action={button(c)} menu={menu(c)} />
          ))}
        </div>
      ) : <p className={ov.muted}>{t('bkNone')}</p>}
    </section>
  )
}

/** Home › Buckets: one row per bucket (provider, name, files, linked Stores, last listed, Check, ⋯ Edit key, Disconnect). */
export function HomeBuckets({ view, api, t, now, onConnect, onEdit, onDisconnect, onListed, onOpen }: {
  view: StorageView, api: LayerfsApi, t: StorageT, now: number, onConnect: () => void, onEdit: (name: string) => void, onDisconnect: (name: string) => void, onListed: () => void
  /** The bucket's page. */
  onOpen: (name: string) => void
}): ReactNode {
  const buckets = view.buckets ?? []
  useListOnce(api, buckets.map((b) => b.name), buckets, onListed)
  const [busy, setBusy] = useState<string | null>(null)
  if (!buckets.length) {
    return <EmptyState title={t('bkNoBuckets')} action={<Button variant="primary" size="sm" icon={<IconPlusOutlineRegular size={12} />} onClick={onConnect}>{t('bkConnect')}</Button>} />
  }
  const check = (name: string) => { setBusy(name); void api.call('GET', `/api/buckets/${enc(name)}/files`).catch(() => undefined).finally(() => { setBusy(null); onListed() }) }
  return (
    <div className={css.buckets}>
      {buckets.map((b) => {
        const files = b.files?.length ?? null
        const facts = [
          files === null ? null : files === 1 ? t('bkFilesOne') : t('bkFilesN', { n: files }),
          b.stores.length === 1 ? t('bkStoresOne') : b.stores.length ? t('bkStoresN', { n: b.stores.length }) : null,
          b.listed ? t('bkChecked', { ago: ago(b.listed, now, t as Translate) }) : null,
        ].filter(Boolean).join(' · ')
        const problem = b.error ? t('bkCantList') : b.state && b.state !== 'ready' ? b.state : null
        return (
          <div key={b.name} className={css.bucket} data-bucket-row={b.name}>
            <span className={css.bucketMark}><BucketProviderGlyph provider={b.provider} size={18} /></span>
            <span className={css.bucketMain}>
              <LinkButton className={css.bucketName} onClick={() => onOpen(b.name)}>{b.name}</LinkButton>
              <span className={css.bucketFacts}>
                {problem ? <span className={css.problem} title={b.error?.message ?? b.message ?? undefined}><StatusDot state="error" size={6} />{problem}</span> : null}
                {facts || (b.listed === null && !b.error ? t('bkNotChecked') : null)}
              </span>
            </span>
            <Button variant="ghost" size="sm" disabled={busy === b.name} icon={busy === b.name ? <StatusDot state="ongoing" size={12} /> : undefined}
              data-bucket-check={b.name} onClick={() => check(b.name)}>{t('bkCheck')}</Button>
            <MoreMenu label={t('bkActions', { name: b.name })}>
              {(close) => (
                <>
                  <MenuItemButton onSelect={() => { close(); onEdit(b.name) }} data-bucket-edit-key={b.name}>{t('bkEdit')}</MenuItemButton>
                  <MenuItemButton danger onSelect={() => { close(); onDisconnect(b.name) }} data-bucket-disconnect={b.name}>{t('bkDisconnect')}</MenuItemButton>
                </>
              )}
            </MoreMenu>
          </div>
        )
      })}
    </div>
  )
}
