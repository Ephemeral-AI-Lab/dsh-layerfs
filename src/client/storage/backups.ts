/**
 * A SQLite Store and its copies in buckets, as pairs (Store ⇄ copy).
 *
 * Each link's state comes from its bucket's last listing (LayerFS `backup
 * list --detail`: `behind`, `changed`, `missing`). The pair's arrow points
 * from the newer side, and each state offers one action:
 *
 *   current         Store = copy       none (Back up now in ⋯)
 *   store_changed   Store → copy       Back up
 *   bucket_changed  copy → Store       Restore (replaces the Store)
 *   both_changed    Store ⇄ copy       Keep both… (back up to a new file)
 *   missing         Store → empty      Back up… (a new file: LayerFS won't write over a gone copy)
 *   unlinked        copy → no Store    Restore as… (the bucket page, later)
 *   unknown         Store ? copy       Check (list the bucket)
 */
import type { BackupFile, BucketRow, StoreBackupLink, StoreRow } from './types.ts'

export type PairState = 'current' | 'store_changed' | 'bucket_changed' | 'both_changed' | 'missing' | 'unlinked' | 'unknown'

/** Which way the pair's arrow points: `same` (=), from the Store (`out`), from the copy (`in`), `both` (⇄), or not known (`unknown`). */
export type PairDirection = 'same' | 'out' | 'in' | 'both' | 'unknown'

/** The one action a pair offers. */
export type PairAction = 'backup' | 'backupNew' | 'restore' | 'keepBoth' | 'restoreAs' | 'check' | null

export const PAIR: Record<PairState, { dir: PairDirection, action: PairAction }> = {
  current: { dir: 'same', action: null },
  store_changed: { dir: 'out', action: 'backup' },
  bucket_changed: { dir: 'in', action: 'restore' },
  both_changed: { dir: 'both', action: 'keepBoth' },
  missing: { dir: 'out', action: 'backupNew' },
  unlinked: { dir: 'in', action: 'restoreAs' },
  unknown: { dir: 'unknown', action: 'check' },
}

/** A listed file's state. */
export function pairStateOf(f: Pick<BackupFile, 'store' | 'behind' | 'changed' | 'missing'> | null | undefined): PairState {
  if (!f) return 'unknown'
  if (f.missing) return 'missing'
  if (!f.store) return 'unlinked'
  if (f.behind == null || f.changed == null) return 'unknown'
  return f.behind ? (f.changed ? 'both_changed' : 'store_changed') : f.changed ? 'bucket_changed' : 'current'
}

/** One of a Store's copies: its link, its bucket, the listed file (when listed) and the pair's state. */
export interface StoreCopy {
  link: StoreBackupLink
  bucket: BucketRow | null
  file: BackupFile | null
  state: PairState
  /** The copy's time: the bucket's modified time, else the link's last transfer. */
  at: number | null
  bytes: number | null
}

/** A Store's copies, one per linked bucket, in bucket name order. */
export function storeCopies(s: Pick<StoreRow, 'name' | 'links'>, buckets: readonly BucketRow[]): StoreCopy[] {
  return (s.links ?? []).slice().sort((a, b) => a.bucket.localeCompare(b.bucket)).map((link) => {
    const bucket = buckets.find((b) => b.name === link.bucket) ?? null
    const file = bucket?.files?.find((f) => f.file === link.file && (f.store === s.name || f.missing)) ?? null
    // listed, and the linked file is not in the listing: LayerFS lists it as missing; until then it is not known
    const state = bucket?.files && !bucket.error ? pairStateOf(file) : 'unknown'
    return { link, bucket, file, state, at: file?.modified ?? link.last?.at ?? null, bytes: file?.bytes ?? link.last?.bytes ?? null }
  })
}

/** A file name not yet in the bucket, from `base`: base-2, base-3, … (LayerFS names are lowercase letters, digits, `-_.`). */
export function freshName(base: string, taken: readonly string[]): string {
  const stem = base.replace(/-\d+$/, '')
  for (let n = 2; ; n++) {
    const name = `${stem}-${n}`
    if (!taken.includes(name)) return name
  }
}

/** The buckets whose listing a page needs and has not got (never listed, and not refused). */
export const unlisted = (names: readonly string[], buckets: readonly BucketRow[]): string[] =>
  names.filter((n) => { const b = buckets.find((x) => x.name === n); return !!b && b.listed === null && !b.error })

/** A Store name not yet used, from `base`: base, base-2, … (cut to LayerFS's name length). */
export function freeStoreName(base: string, taken: readonly string[]): string {
  const stem = base.toLowerCase().replace(/[^a-z0-9_.-]+/g, '-').replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '').slice(0, 56) || 'restored'
  if (!taken.includes(stem)) return stem
  for (let n = 2; ; n++) if (!taken.includes(`${stem}-${n}`)) return `${stem}-${n}`
}

// ---------- the bucket page's table ----------

export type BucketFilter = 'all' | 'need' | 'linked' | 'unlinked'

/** A linked file whose pair is out of step: its row has a button that brings the two together. */
export const needsAction = (state: PairState): boolean =>
  state === 'store_changed' || state === 'bucket_changed' || state === 'both_changed' || state === 'missing'

/** 0: needs action, 1: linked, 2: no Store. */
const rank = (state: PairState): number => (needsAction(state) ? 0 : state === 'unlinked' ? 2 : 1)

/** The table's order: needs action, then linked, then no Store; by file name within each. */
export function bucketRows(files: readonly BackupFile[]): { f: BackupFile, state: PairState }[] {
  return files.map((f) => ({ f, state: pairStateOf(f) }))
    .sort((a, b) => rank(a.state) - rank(b.state) || a.f.file.localeCompare(b.f.file))
}

export const inFilter = (filter: BucketFilter, state: PairState): boolean =>
  filter === 'all' || (filter === 'need' ? needsAction(state) : filter === 'linked' ? state !== 'unlinked' : state === 'unlinked')

/** The other files with the same Branch heads (the same history), by name. */
export function sameHistory(f: BackupFile, files: readonly BackupFile[]): string[] {
  if (!f.heads) return []
  return files.filter((x) => x !== f && x.heads === f.heads).map((x) => x.file).sort()
}
