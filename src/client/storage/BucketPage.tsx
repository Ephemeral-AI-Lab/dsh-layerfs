/**
 * A bucket's page (`bucket:<name>`): its head (mark, name, provider · checked;
 * Check · ⋯ Disconnect), four figures (files, size, Stores linked, files that
 * need action), then one table of every file in it. A row leads with the file
 * (what lives in the bucket, behind the Files figure's chip), then its Store
 * (its kind's mark and name), its status as an arrow and a word, its size and
 * when it was saved, the one button its state offers and ⋯ (Open Store, Back
 * up now, Restore as…). Rows that need action come first, then the linked
 * ones, then the files no Store uses; a filter (All · Need action · Linked ·
 * Not linked) narrows the table instead of sections.
 */
import { useEffect, useState, type ReactNode } from 'react'
import {
  Button, IconArchiveOutlineRegular, IconCheckCircleOutlineRegular, IconDatabaseOutlineRegular, IconLinkOutlineRegular,
  IconWarningOutlineRegular, MenuItemButton, SegmentedControl, Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { enc, type LayerfsApi } from '../api.ts'
import { ago, bytes } from '../files/format.ts'
import type { Translate } from '../files/types.ts'
import { ExplainedButton, LinkButton, MoreMenu } from '../ui/index.tsx'
import { StatusDot } from '../ui/StatusDot.tsx'
import { StoreGlyph as StoresGlyph } from '../machines/icons.tsx'
import { StoreGlyph } from './parts.tsx'
import type { StorageT } from './locale.ts'
import { elapsedWords, movedBytes, restoreWaitsFor, storeWaitsFor } from './model.ts'
import { storeMounts } from './StoreSummary.tsx'
import { useProjectMachines } from '../projects/hooks.ts'
import { JobPanel } from './JobProgress.tsx'
import { PAIR, bucketRows, inFilter, needsAction, sameHistory, type BucketFilter, type PairState } from './backups.ts'
import { Arrow, TIP } from './Backups.tsx'
import { BucketProviderGlyph } from './bucket-glyph.tsx'
import type { BackupFile, StorageJob, StorageView, StoreRow } from './types.ts'
import css from './Storage.module.css'
import ov from './StoreOverview.module.css'
import bcss from './Backups.module.css'

export interface BucketActions {
  /** The Back up dialog for a linked Store (`fresh`: a new file name). */
  backUp: (store: StoreRow, fresh: boolean) => void
  /** Confirm, then replace the linked Store with the copy. */
  restore: (store: StoreRow, file: string) => void
  /** Both changed: back up to a new file, or restore as a new Store. */
  keepBoth: (store: StoreRow, file: string) => void
  /** Any file: a new Store on this computer. */
  restoreAs: (file: string) => void
  /** Replace the bucket's key (key id and secret). */
  editKey: () => void
  disconnect: () => void
  openStore: (name: string) => void
  /** A listing or a backup answered: read the view again. */
  listed: () => void
  retry: (job: StorageJob) => void
  dismiss: (job: StorageJob) => void
  /** Stop a running backup or restore. */
  stop?: ((job: StorageJob) => Promise<unknown> | void) | undefined
}

/** A backup's or restore's words on the bucket page, which names the Store (the bucket is the page); a failure keeps the job card's own words. */
function jobLabel(j: StorageJob, t: StorageT): string | undefined {
  if (!j.ended) return t(j.kind === 'backup' ? 'jobBackingUpStore' : 'jobRestoringStore', { store: j.store })
  const moved = movedBytes(j)
  if (j.error || j.outcome && j.outcome !== 'succeeded' || moved === null) return undefined
  return t(j.kind === 'backup' ? 'jobBackedUpStoreIn' : 'jobRestoredStoreIn', { store: j.store, size: bytes(moved), time: elapsedWords(j.ended - j.started) })
}

const WORD: Record<PairState, Parameters<StorageT>[0]> = {
  current: 'bkStCurrent', store_changed: 'bkStStore', bucket_changed: 'bkStCopy', both_changed: 'bkStBoth',
  missing: 'bkStGone', unlinked: 'bkStUnlinked', unknown: 'bkNotChecked',
}

export function BucketPage({ name, view, api, t, now, jobs = [], on }: { name: string, view: StorageView, api: LayerfsApi, t: StorageT, now: number, jobs?: readonly StorageJob[], on: BucketActions }): ReactNode {
  const b = view.buckets?.find((x) => x.name === name)
  const [busy, setBusy] = useState<string | null>(null)
  const [filter, setFilter] = useState<BucketFilter>('all')
  const machines = useProjectMachines(api)
  const list = () => { setBusy('*'); void api.call('GET', `/api/buckets/${enc(name)}/files`).catch(() => undefined).finally(() => { setBusy(null); on.listed() }) }
  const backUpNow = (s: StoreRow, file: string) => {
    setBusy(file)
    void api.call('POST', `/api/stores/${enc(s.name)}/backup`, { bucket: name, file }).catch(() => undefined).finally(() => { setBusy(null); on.listed() })
  }
  // the page lists the bucket once when it was never listed
  const never = !!b && b.listed === null && !b.error
  useEffect(() => { if (never) list() }, [never, name]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!b) return <section className={css.stPage}><p className={ov.muted}>{t('bkGone', { name })}</p></section>

  const files = b.files ?? []
  const rows = bucketRows(files)
  const counts = {
    all: rows.length,
    need: rows.filter((r) => needsAction(r.state)).length,
    linked: rows.filter((r) => r.state !== 'unlinked').length,
    unlinked: rows.filter((r) => r.state === 'unlinked').length,
  }
  const shown = rows.filter((r) => inFilter(filter, r.state))
  const listedYet = b.files !== null
  const total = files.reduce((n, f) => n + (f.bytes ?? 0), 0)
  const linkedStores = new Set(files.map((f) => f.store).filter(Boolean)).size
  const facts = [
    b.provider === 'r2' ? t('bkR2') : b.provider === 'minio' ? t('bkS3') : b.provider,
    b.listed ? t('bkChecked', { ago: ago(b.listed, now, t as Translate) }) : t('bkNotChecked'),
  ].filter(Boolean)

  const storeOf = (f: BackupFile) => (f.store ? view.stores.find((x) => x.name === f.store) : undefined)
  // Workspaces mounting a Store's projects now: its restore waits until none is
  const fleet = machines.data?.available ? machines.data : null
  const mountedOn = (s: StoreRow) => [...storeMounts(s, view.stores, fleet ? fleet.sandboxes : null).values()].reduce((n, list) => n + list.length, 0)
  const button = (f: BackupFile, state: PairState): ReactNode => {
    const s = storeOf(f)
    const action = PAIR[state].action
    const going = busy === f.file
    const blocked = s ? storeWaitsFor(s, t, !!s.job) : null
    const common = { size: 'sm' as const, variant: 'outline' as const, disabled: blocked !== null || busy !== null, disabledReason: blocked ?? undefined, icon: going ? <StatusDot state="ongoing" size={12} /> : undefined }
    if (action === 'check') return <ExplainedButton {...common} variant="ghost" disabled={busy !== null} disabledReason={undefined} data-backup-act="check" onClick={list}>{t('bkCheck')}</ExplainedButton>
    if (!s) return null
    switch (action) {
      case 'backup': return <ExplainedButton {...common} data-backup-act="backup" onClick={() => backUpNow(s, f.file)}>{t('bkBackUp')}</ExplainedButton>
      case 'backupNew': return <ExplainedButton {...common} data-backup-act="backup-new" onClick={() => on.backUp(s, true)}>{t('bkBackUpNew')}</ExplainedButton>
      case 'keepBoth': return <ExplainedButton {...common} data-backup-act="keep-both" onClick={() => on.keepBoth(s, f.file)}>{t('bkKeepBoth')}</ExplainedButton>
      case 'restore': {
        const why = blocked ?? restoreWaitsFor(s, mountedOn(s), t)
        return <ExplainedButton {...common} disabled={why !== null || busy !== null} disabledReason={why ?? undefined} data-backup-act="restore" onClick={() => on.restore(s, f.file)}>{t('bkRestore')}</ExplainedButton>
      }
      default: return null
    }
  }
  const menu = (f: BackupFile, state: PairState): ReactNode => {
    const s = storeOf(f)
    const blocked = s ? storeWaitsFor(s, t, !!s.job) : null
    return (
      <MoreMenu label={t('bkFileActions', { file: f.file })}>
        {(close) => (
          <>
            {f.store ? <MenuItemButton onSelect={() => { close(); on.openStore(f.store!) }} data-bucket-open-store={f.store}>{t('bkOpenStore')}</MenuItemButton> : null}
            {s && state === 'current' ? <MenuItemButton disabled={blocked !== null || busy !== null} onSelect={() => { close(); backUpNow(s, f.file) }} data-backup-now="">{t('bkBackUpNow')}</MenuItemButton> : null}
            {f.missing ? null : <MenuItemButton onSelect={() => { close(); on.restoreAs(f.file) }} data-backup-act="restore-as">{t('bkRestoreAs')}</MenuItemButton>}
          </>
        )}
      </MoreMenu>
    )
  }
  const need = counts.need
  return (
    <section className={css.stPage} data-bucket-page={name}>
      <header className={css.stHead} data-bucket-head="">
        <span className={css.stTile} data-tone="accent" aria-hidden="true"><BucketProviderGlyph provider={b.provider} size={24} /></span>
        <span className={css.stIdent}>
          <span className={css.stNameLine}><h1 className={css.stName}>{name}</h1></span>
          <span className={css.stSub}>{facts.join(' · ')}</span>
        </span>
        <span className={css.stActions}>
          <Button variant="outline" size="sm" disabled={busy !== null} icon={busy === '*' ? <StatusDot state="ongoing" size={12} /> : undefined} onClick={list} data-bucket-check={name}>{t('bkCheck')}</Button>
          <MoreMenu label={t('bkActions', { name })}>
            {(close) => (
              <>
                <MenuItemButton onSelect={() => { close(); on.editKey() }} data-bucket-edit-key={name}>{t('bkEdit')}</MenuItemButton>
                <MenuItemButton danger onSelect={() => { close(); on.disconnect() }} data-bucket-disconnect={name}>{t('bkDisconnect')}</MenuItemButton>
              </>
            )}
          </MoreMenu>
        </span>
      </header>

      {jobs.map((j) => (
        <div key={j.id} data-bucket-job={j.store}>
          <JobPanel job={j} t={t} label={jobLabel(j, t)} onRetry={() => on.retry(j)} onDismiss={() => on.dismiss(j)} onStop={on.stop ? () => on.stop!(j) : undefined} />
        </div>
      ))}

      <div className={ov.tiles} data-bucket-facts={name}>
        <div className={ov.tile} data-bf="files"><span><span className={ov.chip} data-hue="projects" aria-hidden="true"><IconArchiveOutlineRegular size={15} /></span>{t('bkFigFiles')}</span><b>{listedYet ? counts.all.toLocaleString() : '—'}</b></div>
        <div className={ov.tile} data-bf="size"><span><span className={ov.chip} data-hue="size" aria-hidden="true"><IconDatabaseOutlineRegular size={15} /></span>{t('bkFigSize')}</span><b>{listedYet ? bytes(total) : '—'}</b></div>
        <div className={ov.tile} data-bf="stores"><span><span className={ov.chip} data-hue="branches" aria-hidden="true"><IconLinkOutlineRegular size={15} /></span>{t('bkFigStores')}</span><b>{listedYet ? linkedStores.toLocaleString() : '—'}</b></div>
        <div className={ov.tile} data-bf="need">
          <span><span className={ov.chip} data-hue={!listedYet ? 'neutral' : need ? 'warning' : 'success'} aria-hidden="true">{need ? <IconWarningOutlineRegular size={15} /> : <IconCheckCircleOutlineRegular size={15} />}</span>{t('bkFigNeed')}</span>
          <b>{listedYet ? need.toLocaleString() : '—'}</b>
        </div>
      </div>

      <section className={ov.card} data-bucket-files={name}>
        <div className={ov.cardHead}>
          <h2>{t('bkFilesHead')}</h2>
          {rows.length ? (
            <span data-bucket-filter="" className={bcss.bucketFilter}><SegmentedControl<BucketFilter> id={`bucket-filter-${name}`} value={filter} label={t('bkShow')} onChange={setFilter}
              options={[
                { value: 'all', label: t('bkFilterAll', { n: counts.all }) },
                { value: 'need', label: t('bkFilterNeed', { n: counts.need }) },
                { value: 'linked', label: t('bkFilterLinked', { n: counts.linked }) },
                { value: 'unlinked', label: t('bkFilterUnlinked', { n: counts.unlinked }) },
              ]} /></span>
          ) : null}
        </div>
        {b.error ? <p className={bcss.problem} title={b.error.message}><StatusDot state="error" size={6} />{t('bkCantList')} · {b.error.message}</p> : null}
        {rows.length ? (
          <div className={bcss.table} role="table" aria-label={t('bkFilesHead')}>
            <div className={bcss.thead} role="row">
              <span role="columnheader">{t('bkColFile')}</span>
              <span role="columnheader" className={bcss.cStore}>{t('bkColStore')}</span>
              <span role="columnheader">{t('bkColStatus')}</span>
              <span role="columnheader" className={bcss.cNum}>{t('bkColSize')}</span>
              <span role="columnheader" className={bcss.cSaved}>{t('bkColSaved')}</span>
              <span role="columnheader" aria-hidden="true" />
              <span role="columnheader" aria-hidden="true" />
            </div>
            {shown.map(({ f, state }) => {
              const same = sameHistory(f, files)
              const s = storeOf(f)
              return (
                <div key={f.file} className={bcss.tr} role="row" data-bucket-file={f.file} data-state={state}>
                  <span role="cell" className={bcss.cFile}>
                    <span className={ov.chip} data-hue={state === 'missing' ? 'danger' : 'projects'} data-bucket-file-chip="" aria-hidden="true"><IconArchiveOutlineRegular size={15} /></span>
                    <span className={bcss.fileText}>
                      <span className={bcss.fileName} title={f.file}>{f.file}</span>
                      {same.length ? <span className={bcss.fileNote} title={same.join('\n')}>{same.length === 1 ? t('bkSameAs', { file: same[0] }) : t('bkSameAsMore', { file: same[0], n: same.length - 1 })}</span> : null}
                    </span>
                  </span>
                  <span role="cell" className={bcss.cStore}>
                    {f.store ? (
                      <LinkButton className={bcss.storeLink} title={f.store} onClick={() => on.openStore(f.store!)}>
                        <span className={bcss.storeMark} data-bucket-store-mark={s?.kind ?? ''} aria-hidden="true">{s ? <StoreGlyph kind={s.kind} size={14} /> : <StoresGlyph size={14} />}</span>
                        <span className={bcss.storeName}>{f.store}</span>
                      </LinkButton>
                    ) : <span className={bcss.none}>—</span>}
                  </span>
                  <span role="cell">
                    <Tooltip label={t(TIP[state])} side="top" delayMs={300} portal>
                      <span className={bcss.status} data-dir={PAIR[state].dir} data-state={state} tabIndex={0}>
                        <Arrow dir={PAIR[state].dir} width={20} />
                        <span>{t(WORD[state])}</span>
                      </span>
                    </Tooltip>
                  </span>
                  <span role="cell" className={bcss.cNum}>{f.bytes !== null ? bytes(f.bytes) : '—'}</span>
                  <span role="cell" className={bcss.cSaved} title={f.modified ? new Date(f.modified).toLocaleString() : undefined}>{f.modified ? ago(f.modified, now, t as Translate) : '—'}</span>
                  <span role="cell" className={bcss.cAct}>{button(f, state)}</span>
                  <span role="cell" className={bcss.cMenu}>{menu(f, state)}</span>
                </div>
              )
            })}
            {shown.length ? null : <p className={bcss.emptyFilter}>{t('bkNoneHere')}</p>}
          </div>
        ) : listedYet ? <p className={ov.muted}>{t('bkNoFiles')}</p> : null}
      </section>
    </section>
  )
}
