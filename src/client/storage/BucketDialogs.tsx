/**
 * The bucket dialogs: Connect a bucket (Cloudflare R2 or S3-compatible), Edit
 * a connected bucket's key, and Back up a SQLite Store to one. The secret key is typed here and goes to
 * LayerFS on stdin through the host, which never keeps or answers it.
 */
import { useState, type ReactNode } from 'react'
import { enc, type LayerfsApi } from '../api.ts'
import { BucketProviderGlyph } from './bucket-glyph.tsx'
import { Field, MenuSelect } from '../ui/index.tsx'
import type { StorageT } from './locale.ts'
import { FormModal, TextField, TileChoice, callWords } from './parts.tsx'
import { CallProgress } from '../ui/CallProgress.tsx'
import { useHostCall } from '../ui/host-call.ts'
import { freeStoreName, freshName, storeCopies } from './backups.ts'
import type { BucketRow, StorageView, StoreRow } from './types.ts'
import css from './Storage.module.css'
import bcss from './Backups.module.css'

const NAME = /^[a-z0-9](?:[a-z0-9_.-]{0,61}[a-z0-9])?$/
const ACCOUNT = /^[0-9a-f]{32}$/

/** `POST /api/buckets`'s `outcome`: `rotated` when the name was already connected at this URL (its key replaced, its links kept). */
const outcomeOf = (answer: unknown): string | null => (answer && typeof answer === 'object' && typeof (answer as { outcome?: unknown }).outcome === 'string' ? (answer as { outcome: string }).outcome : null)

export function ConnectBucketDialog({ api, t, onClose, done, onConnected }: {
  api: LayerfsApi, t: StorageT, onClose: () => void, done: () => void
  /** The bucket connected: a dialog that opened this one goes on with it. */
  onConnected?: ((name: string) => void) | undefined
}): ReactNode {
  const [provider, setProvider] = useState<'r2' | 'minio'>('r2')
  const [v, setV] = useState<Record<string, string>>({})
  const [rotated, setRotated] = useState(false)
  // the connect can be stopped while it waits its turn (§3C)
  const hc = useHostCall(api)
  const set = (k: string) => (value: string) => setV((x) => ({ ...x, [k]: value }))
  const val = (k: string) => (v[k] ?? '').trim()
  const nameError = val('name') && !NAME.test(val('name')) ? t('bkNameHint') : null
  const endpointError = provider === 'minio' && val('endpoint') && !/^https?:\/\//.test(val('endpoint')) ? t('bkEndpointBad') : null
  const accountError = provider === 'r2' && val('account') && !ACCOUNT.test(val('account').toLowerCase()) ? t('bkAccountBad') : null
  const accessError = /\s/.test(val('accessKey')) ? t('bkKeysSpaces') : null
  const secretError = /\s/.test(val('secretKey')) ? t('bkKeysSpaces') : null
  const fieldError = nameError || endpointError || accountError || accessError || secretError
  const missing = [
    !val('name') && t('bkName'),
    !val('bucket') && t('bkBucket'),
    provider === 'minio' && !val('endpoint') && t('bkEndpoint'),
    provider === 'r2' && !val('account') && t('bkAccount'),
    !val('accessKey') && t('bkAccessKey'),
    !val('secretKey') && t('bkSecretKey'),
  ].filter(Boolean) as string[]
  const prefix = val('prefix').replace(/^\/+|\/+$/g, '')
  return (
    <FormModal open onClose={onClose} t={t} title={t('bkConnectTitle')} keepOpen hideCancel={rotated}
      action={rotated ? t('close') : t('bkConnect')} valid={rotated || (!missing.length && !fieldError)}
      hint={!rotated && missing.length ? t('bkStill', { what: missing.join(', ') }) : undefined}
      submit={async () => {
        if (rotated) { onClose(); return }
        const name = val('name')
        const answer = await api.call('POST', '/api/buckets', {
          name, provider, bucket: val('bucket'), ...(prefix ? { prefix } : {}),
          ...(provider === 'minio' ? { endpoint: val('endpoint') } : { account: val('account').toLowerCase(), ...(v.jurisdiction ? { jurisdiction: v.jurisdiction } : {}) }),
          accessKey: val('accessKey'), secretKey: val('secretKey'), call: hc.begin(),
        }).finally(hc.end)
        // list it at once, so its files and their links show
        void api.call('GET', `/api/buckets/${enc(name)}/files`).then(done, done)
        done()
        if (outcomeOf(answer) === 'rotated') { setRotated(true); return }
        onClose()
        onConnected?.(name)
      }}>
      {rotated ? <p className={css.formNote} role="status" data-rotated>{t('bkRotated')}</p> : (
        <>
          <TileChoice label={t('bkProvider')} value={provider} onChange={setProvider}
            options={[
              { value: 'r2', label: t('bkR2'), icon: <BucketProviderGlyph provider="r2" size={18} /> },
              { value: 'minio', label: t('bkS3'), icon: <BucketProviderGlyph provider="minio" size={18} /> },
            ]} />
          <div className={bcss.fieldRow}>
            <TextField label={t('bkName')} value={v.name ?? ''} onChange={set('name')} mono autoFocus placeholder="backups" error={nameError} />
            <TextField label={t('bkBucket')} value={v.bucket ?? ''} onChange={set('bucket')} mono placeholder="layerfs-backups" />
          </div>
          {provider === 'minio'
            ? <TextField label={t('bkEndpoint')} value={v.endpoint ?? ''} onChange={set('endpoint')} mono placeholder="http://localhost:9000" error={endpointError} />
            : (
              <div className={bcss.fieldRow}>
                <TextField label={t('bkAccount')} value={v.account ?? ''} onChange={set('account')} mono error={accountError} />
                <Field label={t('bkJurisdiction')}>
                  <MenuSelect value={v.jurisdiction ?? ''} label={t('bkJurisdiction')} onChange={set('jurisdiction')}
                    options={[{ value: '', label: t('bkJurisdictionNone') }, { value: 'eu', label: 'EU' }, { value: 'fedramp', label: 'FedRAMP' }]} />
                </Field>
              </div>
            )}
          <TextField label={t('bkPrefix')} value={v.prefix ?? ''} onChange={set('prefix')} mono hint={t('bkPrefixHint')} />
          <div className={bcss.fieldRow}>
            <TextField label={t('bkAccessKey')} value={v.accessKey ?? ''} onChange={set('accessKey')} mono error={accessError} />
            <TextField label={t('bkSecretKey')} value={v.secretKey ?? ''} onChange={set('secretKey')} mono type="password" error={secretError} />
          </div>
          <p className={css.formNote}>{t('bkKeysNote')}</p>
          <CallProgress api={api} call={hc} step={t('callConnectingBucket')} words={callWords(t, t('callStopBucket', { name: val('name') }))} />
        </>
      )}
    </FormModal>
  )
}

/** A bucket URL's parts, to show what a key belongs to: r2://<account>/<bucket>/<prefix>[?jurisdiction=j], or http(s)://<host>/<bucket>/<prefix>. */
export function bucketUrlParts(url: string | null | undefined): { account?: string, jurisdiction?: string, endpoint?: string, bucket: string, prefix: string } | null {
  if (!url) return null
  const r2 = /^r2:\/\/([^/?]+)\/([^/?]+)\/?([^?]*)(?:\?jurisdiction=([a-z]+))?$/.exec(url)
  if (r2) return { account: r2[1]!, bucket: r2[2]!, prefix: r2[3]!.replace(/\/+$/, ''), ...(r2[4] ? { jurisdiction: r2[4] } : {}) }
  try {
    const u = new URL(url)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
    const [bucket, ...rest] = u.pathname.split('/').filter(Boolean)
    return bucket ? { endpoint: u.origin, bucket, prefix: rest.join('/') } : null
  } catch { return null }
}

/**
 * Edit a connected bucket's key: everything but the key id and secret is
 * kept, so the bucket is connected again at its own URL and LayerFS replaces
 * the key (`rotated`, spec v21), keeping every Store's link. LayerFS lists
 * the bucket with the new key first: a key it can't list with changes nothing.
 * A new place (bucket, account, folder) is a new connection, not an edit.
 */
export function EditBucketKeyDialog({ api, t, bucket: b, onClose, done }: {
  api: LayerfsApi, t: StorageT, bucket: BucketRow, onClose: () => void, done: () => void
}): ReactNode {
  const [accessKey, setAccessKey] = useState(b.accessKey ?? '')
  const [secretKey, setSecretKey] = useState('')
  const parts = bucketUrlParts(b.url)
  const accessError = /\s/.test(accessKey.trim()) ? t('bkKeysSpaces') : null
  const secretError = /\s/.test(secretKey.trim()) ? t('bkKeysSpaces') : null
  const missing = [!accessKey.trim() && t('bkAccessKey'), !secretKey.trim() && t('bkSecretKey')].filter(Boolean) as string[]
  const r2 = b.provider === 'r2' || !!parts?.account
  const none = () => {}
  return (
    <FormModal open onClose={onClose} t={t} title={t('bkEditTitle', { name: b.name })} action={t('bkEditSave')}
      valid={!!b.url && !missing.length && !accessError && !secretError}
      hint={!b.url ? t('bkEditNoUrl') : missing.length ? t('bkStill', { what: missing.join(', ') }) : undefined}
      submit={async () => {
        await api.call('POST', '/api/buckets', { name: b.name, url: b.url, accessKey: accessKey.trim(), secretKey: secretKey.trim() })
        // list it at once with the new key, so the row's state is the new key's
        void api.call('GET', `/api/buckets/${enc(b.name)}/files`).then(done, done)
        done()
      }}>
      <div className={bcss.fieldRow} data-bucket-edit={b.name}>
        <TextField label={t('bkProvider')} value={r2 ? t('bkR2') : t('bkS3')} onChange={none} disabled />
        <TextField label={t('bkName')} value={b.name} onChange={none} mono disabled />
      </div>
      {parts ? (
        <>
          <div className={bcss.fieldRow}>
            <TextField label={t('bkBucket')} value={parts.bucket} onChange={none} mono disabled />
            <TextField label={t('bkPrefix')} value={parts.prefix} onChange={none} mono disabled />
          </div>
          {parts.account
            ? <TextField label={t('bkAccount')} value={parts.account + (parts.jurisdiction ? ` (${parts.jurisdiction})` : '')} onChange={none} mono disabled />
            : <TextField label={t('bkEndpoint')} value={parts.endpoint ?? ''} onChange={none} mono disabled />}
        </>
      ) : b.url ? <TextField label="URL" value={b.url} onChange={none} mono disabled /> : null}
      <div className={bcss.fieldRow}>
        <TextField label={t('bkAccessKey')} value={accessKey} onChange={setAccessKey} mono error={accessError} />
        <TextField label={t('bkSecretKey')} value={secretKey} onChange={setSecretKey} mono type="password" autoFocus placeholder={t('bkEditSecretPlaceholder')} error={secretError} />
      </div>
      <p className={css.formNote}>{t('bkEditNote')}</p>
    </FormModal>
  )
}

/**
 * Back up a SQLite Store: pick a bucket (its link's file kept), or connect
 * one first. `fresh`: the link's file can't be written over (missing, or both
 * changed), so the file starts on a new name and must change.
 */
export function BackUpDialog({ api, t, view, store: s, bucket: start, fresh, onClose, done, onConnect }: {
  api: LayerfsApi, t: StorageT, view: StorageView | undefined, store: StoreRow, bucket?: string | undefined, fresh?: boolean | undefined
  onClose: () => void, done: () => void
  /** Connect a bucket first (the dialog comes back on it). */
  onConnect?: (() => void) | undefined
}): ReactNode {
  const buckets = view?.buckets ?? []
  const copies = storeCopies(s, buckets)
  const [picked, setPicked] = useState<string | null>(start ?? null)
  const chosen = picked ?? buckets[0]?.name ?? null
  const link = copies.find((c) => c.link.bucket === chosen)?.link ?? null
  const taken = (buckets.find((b) => b.name === chosen)?.files ?? []).map((f) => f.file)
  const mustRename = !!fresh && !!link && chosen === start
  const [file, setFile] = useState<string | null>(null)
  const shown = file ?? (mustRename && link ? freshName(link.file, taken) : link?.file ?? s.name)
  const typed = shown.trim()
  const fileError = !typed ? t('bkStill', { what: t('bkFile') }) : !NAME.test(typed) ? t('bkNameHint') : mustRename && typed === link?.file ? t('bkFileSame', { file: link.file }) : null
  return (
    <FormModal open onClose={onClose} t={t} title={t('bkBackUpTitle', { store: s.name })} wide
      action={chosen ? t('bkBackUpAction', { bucket: chosen }) : t('bkBackUp')} valid={!!chosen && !fileError}
      submit={() => api.call('POST', `/api/stores/${enc(s.name)}/backup`, { bucket: chosen, file: typed }).then(done)}>
      <div className={css.choiceList} role="radiogroup" aria-label={t('bkBucket')}>
        {buckets.map((b) => {
          const copy = copies.find((c) => c.link.bucket === b.name)
          return (
            <button key={b.name} type="button" role="radio" aria-checked={chosen === b.name} className={css.choiceRow} data-bucket={b.name}
              data-checked={chosen === b.name || undefined} onClick={() => { setPicked(b.name); setFile(null) }}>
              <span className={css.radio} aria-hidden="true" />
              <BucketProviderGlyph provider={b.provider} size={14} />
              <span className={css.choiceMain}>{b.name}</span>
              <span className={css.choiceMeta}>{copy ? copy.link.file : null}</span>
            </button>
          )
        })}
        {onConnect ? (
          <button type="button" className={css.choiceRow} data-connect-bucket onClick={onConnect}>
            <span className={css.choiceMain}>{t('bkAddBucket')}</span>
          </button>
        ) : null}
      </div>
      <TextField label={t('bkFile')} value={shown} onChange={setFile} mono error={fileError}
        hint={mustRename ? t('bkFileNew') : t('bkFileHint')} />
    </FormModal>
  )
}

/** A bucket's file as a new SQLite Store on this computer (`backup restore`; the copy and any linked Store stay). */
export function RestoreAsDialog({ api, t, view, bucket, file, onClose, done }: {
  api: LayerfsApi, t: StorageT, view: StorageView | undefined, bucket: string, file: string, onClose: () => void, done: () => void
}): ReactNode {
  const taken = (view?.stores ?? []).map((s) => s.name)
  const [name, setName] = useState(() => freeStoreName(file, taken))
  const typed = name.trim()
  const error = !typed ? t('bkStill', { what: t('bkStoreName') }) : !NAME.test(typed) ? t('bkNameHint') : taken.includes(typed) ? t('bkStoreTaken', { name: typed }) : null
  return (
    <FormModal open onClose={onClose} t={t} title={t('bkRestoreAsTitle', { file })} action={t('bkRestore')} valid={!error}
      submit={() => api.call('POST', `/api/buckets/${enc(bucket)}/restore`, { store: typed, file }).then(done)}>
      <TextField label={t('bkStoreName')} value={name} onChange={setName} mono autoFocus error={error} hint={t('bkRestoreAsHint')} />
    </FormModal>
  )
}

/** Both sides changed: keep the copy and the Store, as a new file in the bucket or as a new Store here. */
export function KeepBothDialog({ t, store, file, onClose, onNewFile, onNewStore }: {
  t: StorageT, store: string, file: string, onClose: () => void, onNewFile: () => void, onNewStore: () => void
}): ReactNode {
  const [way, setWay] = useState<'file' | 'store'>('file')
  return (
    <FormModal open onClose={onClose} t={t} title={t('bkKeepBothTitle', { store })} action={t('bkContinue')} valid keepOpen
      submit={async () => { onClose(); if (way === 'file') onNewFile(); else onNewStore() }}>
      <TileChoice label={t('bkKeepBoth')} value={way} onChange={setWay}
        options={[
          { value: 'file', label: t('bkKeepNewFile'), body: t('bkKeepNewFileBody') },
          { value: 'store', label: t('bkKeepNewStore'), body: t('bkKeepNewStoreBody', { file }) },
        ]} />
    </FormModal>
  )
}
