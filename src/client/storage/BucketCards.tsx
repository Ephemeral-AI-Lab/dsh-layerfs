/**
 * Home › Buckets: one table of buckets, a row each (those that could not be
 * read first, then by provider and name), with a provider switch above it
 * when there are several.
 *
 *   row    the provider's mark (with a dot when it could not be read), the
 *          bucket's name (opens it) over its provider · how many Store files
 *          and their size · how many are from this home · when it was listed
 *          (or "Listing…", "Not listed", the failure's words) · ⋯ (List
 *          files, Open bucket); a running backup or restore under the row
 *   Peek   pressing a row opens its Peek (ui/Peek.tsx): Store files, Size,
 *          From this home and Listed as tiles; why it could not be read with
 *          Connect again… / List again; its Store files (name → its Backup
 *          file page, then the Store of this home it backs up with its date,
 *          or Restore…, marked when its last restore failed), five then
 *          "+N more"; List files and Open
 *
 * A bucket lists only LayerFS Store files (`<prefix>/<file>/store.sqlite`):
 * LayerFS's backup.list skips every other object, so nothing is filtered here.
 */
import type { MouseEvent, ReactNode } from 'react'
import { Button, IconPlusOutlineRegular, IconRefreshOutlineRegular, MenuItemButton } from '@deepseek-ai/dsh-client-ui-primitives'
import { StatusDot } from '../ui/StatusDot.tsx'
import { ago, bytes, when } from '../files/format.ts'
import type { Translate } from '../files/types.ts'
import { MoreMenu, Peek, PeekChip, PeekFacts, PeekItem, PeekItems, PeekLink, PeekNote, PeekSection, PeekStats } from '../ui/index.tsx'
import { BucketMark, providerWords } from './BucketPage.tsx'
import { JobLine } from './HomeCards.tsx'
import type { StorageT } from './locale.ts'
import { backupChip, bucketFiles, doingWords, listStatusWords, reconnectOf, type Reconnect } from './model.ts'
import { BucketGlyph } from './parts.tsx'
import { Signal } from './Signal.tsx'
import { healthOf } from './store-backups.ts'
import type { TabId } from './tabs.ts'
import type { BucketRow, StorageJob, StorageView } from './types.ts'
import css from './BucketCards.module.css'
import { dateOnly } from '../ui/locale-sync.ts'
import { resolvePeek, usePeekMemory } from '../ui/peek-memory.ts'

/** File rows a bucket's Peek shows; more show as "+N more". */
const ROWS = 5

/** Providers in the order the switch shows them; any other provider follows. */
const PROVIDER_ORDER = ['minio', 'r2']
const providerRank = (p: string | null) => { const i = PROVIDER_ORDER.indexOf(p ?? ''); return i < 0 ? PROVIDER_ORDER.length : i }

const shortDate = (at: number) => dateOnly(at, { month: 'short', day: 'numeric' })

/** Where a bucket is: its provider (2.0's home tree names a bucket and its provider, not its address). */
function whereOf(b: BucketRow, t: StorageT): string {
  return providerWords(b.provider, t)
}

/** The props the table and a bucket's Peek share. */
interface BucketProps {
  view: StorageView, t: StorageT, now: number
  /** The home's jobs: running ones show on their bucket; an ended failed restore marks its file. */
  jobs: readonly StorageJob[]
  /** Failed jobs the user dismissed: their file is no longer marked. */
  dismissed?: ReadonlySet<string> | undefined
  onOpen: (id: TabId) => void
  /** Lists a bucket's files again. */
  onList: (bucket: string) => void
  /** Connect again… (a refused key, or a record with no key): the Connect dialog with its name and URL. */
  onReconnect: (again: Reconnect) => void
  /** Restores a bucket file as a new Store. */
  onRestore: (bucket: string, file: string) => void
}

export function BucketCards({ view, t, now, jobs, dismissed, listingBuckets, listingAll, onOpen, onAddBucket, onList, onReconnect, onRestore }: BucketProps & {
  listingBuckets?: ReadonlySet<string> | undefined
  listingAll?: boolean | undefined
  onAddBucket: () => void
}): ReactNode {
  // the bucket in the page's Peek (one at a time)
  const mem = usePeekMemory('home/buckets')
  // A bucket that could not be read first, then by provider and name.
  const all = [...view.buckets].sort((a, b) => Number(!!b.error || b.state === 'broken') - Number(!!a.error || a.state === 'broken') || providerRank(a.provider) - providerRank(b.provider)
    || (a.provider ?? '').localeCompare(b.provider ?? '') || a.name.localeCompare(b.name))
  const shown = all
  const peek = resolvePeek(mem, shown.map((b) => b.name))
  const setPeek = mem.set
  const peeked = peek === null ? undefined : shown.find((b) => b.name === peek)
  if (view.buckets.length === 0) {
    return (
      <div className={css.stack}>
        <div className={css.emptyCard}>
          <span className={css.emptyIcon}><BucketGlyph size={16} /></span>
          <span className={css.emptyText}>
            <span className={css.emptyTitle}>{t('ovNoBuckets')}</span>
            <span className={css.emptyBody}>{t('ovNoBucketsBody')}</span>
          </span>
          <Button variant="outline" size="sm" icon={<IconPlusOutlineRegular size={12} />} onClick={onAddBucket}>{t('ovAddBucket')}</Button>
        </div>
      </div>
    )
  }
  const move = (delta: number) => {
    const at = shown.findIndex((b) => b.name === peek)
    const next = shown[(at + delta + shown.length) % shown.length]
    if (next) setPeek(next.name)
  }
  const listing = (b: BucketRow) => !!listingAll || !!listingBuckets?.has(b.name)
  const shared = { view, t, now, jobs, dismissed, onOpen, onList, onReconnect, onRestore }
  return (
    <div className={css.stack}>
      <div className={css.table} role="table" aria-label={t('ovBuckets')}>
        <div className={css.cols} role="row">
          <span role="columnheader">{t('bcColBucket')}</span>
          <span role="columnheader" className={css.num}>{t('bcColFiles')}</span>
          <span role="columnheader" className={css.num} data-col="home">{t('bcColFromHome')}</span>
          <span role="columnheader" className={css.num}>{t('bcColListed')}</span>
          <span role="columnheader" aria-hidden="true" />
        </div>
        {shown.map((b) => (
          <BucketRowView key={b.name} b={b} {...shared} listing={listing(b)} peeked={b.name === peek}
            onPeek={() => setPeek(peek === b.name ? null : b.name)} />
        ))}
      </div>
      {peeked ? (
        <BucketPeek key={peeked.name} b={peeked} {...shared} listing={listing(peeked)}
          onClose={() => setPeek(null)} onMove={shown.length > 1 ? move : undefined} />
      ) : null}
    </div>
  )
}

/** What a bucket's row and Peek both work out: whether it could be read, its files, what runs on it. */
function bucketFacts(b: BucketRow, view: StorageView, jobs: readonly StorageJob[], t: StorageT) {
  const failed = b.error ? listStatusWords(b.error.code, t) : b.state === 'broken' ? t('bucketRecordBroken') : null
  const tip = b.error?.message ?? b.message ?? b.fix ?? undefined
  const again = failed ? reconnectOf(b) : null
  const listed = b.files !== null
  const files = failed && !listed ? [] : [...bucketFiles(b, view.stores)].sort((x, y) => Number(x.state === 'unlinked') - Number(y.state === 'unlinked') || x.file.localeCompare(y.file))
  const fromHome = files.filter((f) => f.state !== 'unlinked').length
  const size = files.reduce((n, f) => n + (f.bytes ?? 0), 0)
  const running = jobs.filter((j) => !j.ended && (j.kind === 'backup' || j.kind === 'restore') && j.target === b.name)
  return { failed, tip, again, listed, unlisted: !listed && !failed, files, fromHome, size, running }
}

/** Whether a click on the row came from one of its own controls (or a menu portalled out of it). */
function fromControl(e: MouseEvent<HTMLElement>): boolean {
  const target = e.target as Element
  if (!e.currentTarget.contains(target)) return true
  return target.closest('button, a, input, select, [role="menu"], [role="menuitem"], [data-signal]') !== null
}

/** One bucket's row: mark, name over provider, files, from this home, when listed, ⋯; a running job under it. */
function BucketRowView({ b, view, t, now, jobs, listing, peeked, onPeek, onOpen, onList }: BucketProps & {
  b: BucketRow, listing: boolean, peeked: boolean, onPeek: () => void
}): ReactNode {
  const tt = t as Translate
  const { failed, tip, listed, unlisted, files, fromHome, size, running } = bucketFacts(b, view, jobs, t)
  const open = () => onOpen(`bucket:${b.name}`)
  const down = !!failed && !listing
  return (
    <div className={css.group} data-bucket={b.name} data-state={down ? 'error' : undefined} data-peeked={peeked || undefined} role="rowgroup" aria-label={b.name}>
      <div className={css.tr} role="row" aria-selected={peeked} tabIndex={0} title={t('pkShow', { name: b.name })}
        onClick={(e) => { if (!fromControl(e)) onPeek() }}
        onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); onPeek() } }}>
        <span className={css.identity} role="cell">
          <span className={css.mark} data-flip-icon={`bucket:${b.name}`}>
            <BucketMark provider={b.provider} size={16} />
            {down ? <span className={css.markDot} aria-hidden="true" /> : null}
          </span>
          <span className={css.names}>
            <button type="button" className={css.name} data-flip-open={`bucket:${b.name}`} title={b.name} onClick={open}>{b.name}</button>
            <span className={css.sub}>{whereOf(b, t)}</span>
          </span>
        </span>
        <span role="cell" className={css.num}>
          {listed ? <><span>{files.length.toLocaleString()}</span>{size ? <span className={css.sub}>{bytes(size)}</span> : null}</> : <span className={css.muted}>—</span>}
        </span>
        <span role="cell" className={css.num} data-col="home">{listed ? fromHome.toLocaleString() : <span className={css.muted}>—</span>}</span>
        <span role="cell" className={css.num}>
          {listing ? <span className={css.listing}><StatusDot state="ongoing" size={10} />{t('bucketListing')}</span>
            : down ? <span data-signal><Signal state="error" title={failed} detail={tip} /></span>
              : unlisted ? <span className={css.muted}>{t('bucketNotListed')}</span>
                : b.listed ? <span title={when(b.listed)}>{ago(b.listed, now, tt)}</span> : <span className={css.muted}>—</span>}
        </span>
        <span role="cell" className={css.menu}>
          <MoreMenu label={t('bcMore', { bucket: b.name })}>
            {(close) => (
              <>
                <MenuItemButton disabled={listing} onSelect={() => { close(); onList(b.name) }}>{listed ? t('listAgain') : t('ovListFiles')}</MenuItemButton>
                <MenuItemButton onSelect={() => { close(); open() }}>{t('bcOpenBucket')}</MenuItemButton>
              </>
            )}
          </MoreMenu>
        </span>
      </div>
      {running.map((j) => <div key={j.id} className={css.job}><JobLine job={j} t={t} label={`${j.store} · ${doingWords(j, t)}`} /></div>)}
    </div>
  )
}

/** A bucket's Peek (ui/Peek.tsx): its figures, why it could not be read, its Store files, List files and Open. */
export function BucketPeek({ b, view, t, now, jobs, dismissed, listing, onOpen, onList, onReconnect, onRestore, onClose, onMove }: BucketProps & {
  b: BucketRow, listing: boolean, onClose: () => void, onMove?: ((delta: number) => void) | undefined
}): ReactNode {
  const tt = t as Translate
  const { failed, tip, again, listed, unlisted, files, fromHome, size, running } = bucketFacts(b, view, jobs, t)
  const down = !!failed && !listing
  // a file's last restore from this bucket, when it failed and was not dismissed: the line says so, with LayerFS's reason on hover
  const restoreFailed = (file: string): StorageJob | null => {
    const last = jobs.filter((j) => j.kind === 'restore' && j.target === b.name && j.file === file && j.ended)
      .reduce<StorageJob | null>((a, j) => (!a || (j.ended ?? 0) > (a.ended ?? 0) ? j : a), null)
    return last?.outcome === 'failed' && !dismissed?.has(last.id) ? last : null
  }
  // not listed yet: the prompt to list, not a guess at its files
  const rows = unlisted ? [] : files.slice(0, ROWS)
  const open = () => onOpen(`bucket:${b.name}`)
  const covers = b.stores ?? []
  const fix = again
    ? <button type="button" className={css.inline} data-reconnect={b.name} onClick={() => onReconnect(again)}>{t('connectAgain')}</button>
    : <button type="button" className={css.inline} onClick={() => onList(b.name)}>{t('listAgain')}</button>
  return (
    <Peek label={b.name} title={b.name} mono icon={<BucketMark provider={b.provider} size={20} />} iconDot={down ? 'danger' : undefined} sub={whereOf(b, t)}
      state={listing ? <PeekChip tone="accent" label={t('bucketListing')} dot /> : down ? <PeekChip tone="danger" label={failed!} dot title={tip} /> : null}
      closeLabel={t('close')} resizeLabel={t('pkResize')} onClose={onClose} onMove={onMove} focusKey={b.name} data={{ 'data-bucket-peek': b.name }}
      actions={(
        <Button variant="primary" size="sm" icon={listing ? <StatusDot state="ongoing" size={11} /> : <IconRefreshOutlineRegular size={13} />} disabled={listing} onClick={() => onList(b.name)}>
          {listed ? t('listAgain') : t('ovListFiles')}
        </Button>
      )}
      open={{ label: t('ovOpen'), onClick: open }}>
      {down ? <PeekNote tone="danger"><span title={tip}>{failed}</span>{' · '}{fix}</PeekNote> : null}
      <PeekStats items={[
        { label: t('bcColFiles'), value: listed ? files.length.toLocaleString() : '—' },
        { label: t('spColSize'), value: listed && size ? bytes(size) : '—' },
        { label: t('bcColFromHome'), value: listed ? fromHome.toLocaleString() : '—' },
        { label: t('bcColListed'), value: listing ? t('bucketListing') : b.listed ? ago(b.listed, now, tt) : t('bucketNotListed'), title: b.listed ? when(b.listed) : undefined, tone: b.listed || listing ? undefined : 'neutral' },
      ]} />
      {running.map((j) => <div key={j.id} className={css.job}><JobLine job={j} t={t} label={`${j.store} · ${doingWords(j, t)}`} /></div>)}
      <PeekSection title={t('pkDetails')} data={{ 'data-peek-list': 'details' }}>
        <PeekFacts items={[
          { label: t('provider'), icon: <BucketMark provider={b.provider} size={13} />, value: providerWords(b.provider, t), aside: t('pkS3') },
          b.url ? { label: t('pkAddress'), value: b.url, mono: true, title: b.url } : null,
          {
            label: t('pkBacksUp'), value: covers[0] ?? t('pkBacksUpNone'), title: covers.join(', ') || undefined,
            onClick: covers[0] ? () => onOpen(`store:${covers[0]}`) : undefined,
            aside: covers.length > 1 ? `+${covers.length - 1}` : undefined,
          },
          listed && files.length > fromHome ? { label: t('pkNotFromHome'), value: t('pkFilesN', { n: files.length - fromHome }), aside: t('pkRestorable') } : null,
          b.listed ? { label: t('pkLastListed'), value: when(b.listed) ?? '', aside: ago(b.listed, now, tt) } : null,
        ]} />
      </PeekSection>
      <PeekSection title={t('bcColFiles')} count={listed ? files.length : null} data={{ 'data-peek-list': 'files' }}
        empty={listing && !listed ? t('bucketListing') : down && files.length === 0 ? t('bcFilesUnknown') : unlisted ? t('bcUnlistedPrompt') : t('bcNoFiles')}
        action={unlisted && !listing ? <PeekLink icon={<IconRefreshOutlineRegular size={11} />} onClick={() => onList(b.name)}>{t('ovListFiles')}</PeekLink> : null}
        more={!unlisted && files.length > rows.length ? <PeekLink onClick={open}>{t('pkMore', { n: files.length - rows.length })}</PeekLink> : null}>
        {rows.length ? (
          <PeekItems>
            {rows.map((f) => {
              const chip = backupChip(f.state, t)
              const health = healthOf(f.state)
              const lost = f.state === 'unlinked' ? restoreFailed(f.file) : null
              return (
                <PeekItem key={`${f.file}:${f.storeName ?? ''}`} name={f.file} mono title={f.reason ?? f.file} onClick={() => onOpen(`backup:${b.name}/${f.file}`)}
                  meta={f.bytes != null ? bytes(f.bytes) : undefined}
                  trailing={f.state === 'unlinked' ? (
                    <span className={css.store} data-restore-failed={lost ? f.file : undefined}>
                      {lost ? <Signal state="error" title={t('bcRestoreFailed')} detail={lost.error?.message ?? undefined} /> : null}
                      <button type="button" className={css.restore} onClick={() => onRestore(b.name, f.file)}>{t('ovRestore')}</button>
                    </span>
                  ) : (
                    <span className={css.store} title={[chip.label, f.modified ? when(f.modified) : null, f.reason].filter(Boolean).join(' · ')}>
                      <span className={css.dot} data-health={health} aria-hidden="true" />
                      {f.storeName && f.store
                        ? <button type="button" className={css.storeName} data-flip-open={`store:${f.storeName}`} onClick={() => onOpen(`store:${f.storeName}`)}>{f.storeName}</button>
                        : <span className={css.storeName}>{f.storeName ?? '—'}</span>}
                      <span className={css.when} data-tone={health === 'problem' ? 'danger' : undefined}>· {health === 'problem' || !f.modified ? chip.label : shortDate(f.modified)}</span>
                    </span>
                  )} />
              )
            })}
          </PeekItems>
        ) : null}
      </PeekSection>
    </Peek>
  )
}
