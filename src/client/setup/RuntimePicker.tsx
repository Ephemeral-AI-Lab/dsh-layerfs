/**
 * The runtime picker (docs/specs/layerfs-setup.md §4.2), shared by the setup
 * modal and Settings' Change…: the CLI field (the `layerfs` CLI or its build
 * folder; the host daemon and the Linux bundle are the ones beside it) and the
 * machine image cache, saved through `runtime.save` into dsh's own config.
 * Nothing is listed or picked on its own: the saved CLI is the runtime, and
 * with none saved dsh says so. The host refuses a CLI not in a build folder's
 * `bin/` and a build folder whose pieces are from different
 * builds (`MixedBuild`) unless development allows it.
 */
import { useState, type ReactNode } from 'react'
import { Button, Input } from '@deepseek-ai/dsh-client-ui-primitives'
import type { LayerfsApi } from '../api.ts'
import { Field } from '../ui/index.tsx'
import type { SetupModalT } from './locale.ts'
import css from './setup.module.css'

const isAbsolute = (p: string) => p.startsWith('/') || /^[A-Za-z]:[\\/]/.test(p)
const messageOf = (e: unknown): string => String((e as { message?: string } | null)?.message ?? e)

export function RuntimePicker({ api, t, onDone, cancellable, current }: {
  api: LayerfsApi, t: SetupModalT
  /** Kept for callers; the CLI field is always shown. */
  other?: boolean
  onOther?: () => void
  /** After a save, or Cancel. */
  onDone: () => void
  cancellable: boolean
  /** The saved runtime (`setup.status` `runtime`): its CLI prefills the field, and its cache when it was saved in Settings. */
  current?: { cli: string | null, cacheHome?: string | null, cacheHomeSource?: string | null, source?: string } | undefined
}): ReactNode {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<unknown>(null)
  const save = async (key: string, pin: Record<string, unknown>) => {
    setBusy(key); setError(null)
    try { await api.op('runtime.save', pin); onDone() } catch (e) { setError(e) } finally { setBusy(null) }
  }
  return (
    <div className={css.picker} data-runtime-picker="">
      <OtherBuild t={t} current={current} busy={busy === 'other'} onSave={(pin) => void save('other', pin)} />
      {error != null ? <p className={css.errorText} role="alert">{messageOf(error)}</p> : null}
      <div className={css.pickerFoot}>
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
