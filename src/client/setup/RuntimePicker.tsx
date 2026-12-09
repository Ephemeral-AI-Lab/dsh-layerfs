/**
 * The runtime picker (docs/specs/layerfs-setup.md §4.2), shared by the setup
 * modal and Settings' Change…: the legacy runtime folders in the LayerFS home
 * (`runtime.installed`; each is a build folder), each with its version, commit
 * and what is wrong with it, and Use; Other build… reveals the CLI field (the
 * `layerfs` CLI or its build folder; the host daemon and the Linux bundle are
 * the ones beside it) and the machine image cache, saved through `runtime.save`
 * into dsh's own config. The host refuses a build folder whose pieces are from
 * different builds (`MixedBuild`) unless development allows it.
 */
import { useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { Button, Input } from '@deepseek-ai/dsh-client-ui-primitives'
import type { LayerfsApi } from '../api.ts'
import { Field } from '../ui/index.tsx'
import type { SetupModalT } from './locale.ts'
import { useInstalled, type InstalledRuntime } from './store.ts'
import css from './setup.module.css'
import { dateOnly } from '../ui/locale-sync.ts'

const isAbsolute = (p: string) => p.startsWith('/') || /^[A-Za-z]:[\\/]/.test(p)
const messageOf = (e: unknown): string => String((e as { message?: string } | null)?.message ?? e)

/** What is wrong with an installed runtime, in words; none: one build. */
export function problems(r: InstalledRuntime, t: SetupModalT): string[] {
  if (r.error) return [t('rowBroken', { message: r.error })]
  const out: string[] = []
  const b = r.pieces.bundle, d = r.pieces.daemon
  if (b?.verdict === 'other') out.push(t('rowBundleOther'))
  else if (!b || b.verdict === 'missing') out.push(t('rowBundleMissing'))
  if (d?.verdict === 'other') out.push(t('rowDaemonOther'))
  else if (d && d.verdict === 'missing') out.push(t('rowDaemonMissing'))
  return out
}

/** Whether a runtime may be used as it is (no piece from another build). */
export const oneBuild = (r: InstalledRuntime): boolean => !r.error && r.pieces.bundle?.verdict !== 'other' && r.pieces.daemon?.verdict !== 'other'

export function RuntimePicker({ api, t, other, onOther, onDone, cancellable, current }: {
  api: LayerfsApi, t: SetupModalT
  /** The path fields are shown. */
  other: boolean
  onOther: () => void
  /** After a save, or Cancel. */
  onDone: () => void
  cancellable: boolean
  /** The pin to prefill Other build… with. */
  current?: { cli: string | null, cacheHome?: string | null, cacheHomeSource?: string | null, source?: string } | undefined
}): ReactNode {
  const read = useInstalled(api)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<unknown>(null)
  const save = async (key: string, pin: Record<string, unknown>) => {
    setBusy(key); setError(null)
    try { await api.op('runtime.save', pin); read.check(); onDone() } catch (e) { setError(e) } finally { setBusy(null) }
  }
  const runtimes = read.data?.runtimes ?? []
  return (
    <div className={css.picker} data-runtime-picker="">
      {!read.data && !read.error ? <p className={css.note}>{t('pickerReading')}</p> : null}
      {read.error && !read.data ? <p className={css.errorText} role="alert">{messageOf(read.error)}</p> : null}
      {read.data && runtimes.length === 0 ? <p className={css.note}>{t('pickerEmpty')}</p> : null}
      {runtimes.length ? (
        <ul className={css.runtimes}>
          {runtimes.map((r) => {
            const wrong = problems(r, t)
            const blocking = !oneBuild(r)
            return (
              <li key={r.id} className={clsx(css.runtime, r.active && css.runtimeActive)} data-runtime={r.id}>
                <span className={css.lineText}>
                  <span className={css.lineTitle}>{r.version ?? r.id}<span className={css.commit}>{r.commit ? r.commit.slice(0, 8) : '—'}</span>{r.dirty ? <span className={css.commit}>{t('dirtyTree')}</span> : null}</span>
                  <span className={css.lineSub} data-blocked={blocking || undefined}>{[...wrong, dateOnly(r.at)].join(' · ')}</span>
                </span>
                <span className={css.lineActions}>
                  {r.active
                    ? <span className={css.tag}>{t('inUse')}</span>
                    : <Button variant="outline" size="sm" disabled={!!busy || !!r.error} onClick={() => void save(r.id, { cli: r.cli, runtime: r.id })}>{busy === r.id ? t('using') : t('use')}</Button>}
                </span>
              </li>
            )
          })}
        </ul>
      ) : null}
      {other ? <OtherBuild t={t} current={current} busy={busy === 'other'} onSave={(pin) => void save('other', pin)} /> : null}
      {error != null ? <p className={css.errorText} role="alert">{messageOf(error)}</p> : null}
      <div className={css.pickerFoot}>
        {other ? null : <Button variant="ghost" size="sm" onClick={onOther}>{t('otherBuild')}</Button>}
        {current?.source === 'settings' ? <Button variant="ghost" size="sm" disabled={!!busy} title={t('resetTitle')} onClick={() => void save('reset', { cli: null })}>{t('reset')}</Button> : null}
        <span className={css.spacer} />
        {cancellable ? <Button variant="ghost" size="sm" disabled={!!busy} onClick={onDone}>{t('hideChange')}</Button> : null}
      </div>
    </div>
  )
}

function OtherBuild({ t, current, busy, onSave }: { t: SetupModalT, current: Parameters<typeof RuntimePicker>[0]['current'], busy: boolean, onSave: (pin: Record<string, unknown>) => void }): ReactNode {
  const [cli, setCli] = useState(current?.cli ?? '')
  const [cache, setCache] = useState(current?.cacheHomeSource === 'settings' ? current?.cacheHome ?? '' : '')
  const bad = (v: string) => v.trim() !== '' && !isAbsolute(v.trim())
  const invalid = bad(cli) || bad(cache)
  const submit = () => { if (cli.trim() && !invalid) onSave({ cli: cli.trim(), cacheHome: cache.trim() || null }) }
  return (
    <form className={css.other} onSubmit={(e) => { e.preventDefault(); submit() }} aria-label={t('otherTitle')}>
      <span className={css.lineTitle}>{t('otherTitle')}</span>
      <Field label={t('fieldCli')} error={bad(cli) ? t('errAbsolute') : null}>
        <Input value={cli} onChange={(e) => setCli(e.target.value)} placeholder="/path/to/build/bin/layerfs" spellCheck={false} disabled={busy} />
      </Field>
      <p className={css.note}>{t('besideCli')}</p>
      <Field label={t('fieldImages')} error={bad(cache) ? t('errAbsolute') : null}>
        <Input value={cache} onChange={(e) => setCache(e.target.value)} placeholder={current?.cacheHome ?? '/path/to/cache'} spellCheck={false} disabled={busy} />
      </Field>
      <div className={css.pickerFoot}>
        <span className={css.spacer} />
        <Button type="submit" variant="primary" size="sm" disabled={busy || !cli.trim() || invalid}>{busy ? t('saving') : t('save')}</Button>
      </div>
    </form>
  )
}
