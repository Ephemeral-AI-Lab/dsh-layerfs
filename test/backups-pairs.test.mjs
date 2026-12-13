// Backups as Store ⇄ copy pairs (owner 2026-12-12: the relationship made clear,
// one action per state, no pile of notices): the model (src/client/storage/backups.ts)
// and where the pages use it (Backups.tsx, BucketDialogs.tsx, the Store page, Home › Buckets).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import * as B from '../src/client/storage/backups.ts'

const root = fileURLToPath(new URL('..', import.meta.url))
const src = (p) => readFileSync(join(root, p), 'utf8')
const file = (over = {}) => ({ file: 's1', store: 's1', bytes: 10, modified: 5, behind: false, changed: false, missing: false, message: null, ...over })

test('a listed file\'s state: missing, unlinked, unknown, then behind × changed', () => {
  assert.equal(B.pairStateOf(null), 'unknown')
  assert.equal(B.pairStateOf(file({ missing: true })), 'missing')
  assert.equal(B.pairStateOf(file({ store: null })), 'unlinked')
  assert.equal(B.pairStateOf(file({ behind: null })), 'unknown')
  assert.equal(B.pairStateOf(file()), 'current')
  assert.equal(B.pairStateOf(file({ behind: true })), 'store_changed')
  assert.equal(B.pairStateOf(file({ changed: true })), 'bucket_changed')
  assert.equal(B.pairStateOf(file({ behind: true, changed: true })), 'both_changed')
})

test('each state has one arrow (from the newer side) and one action', () => {
  assert.deepEqual(B.PAIR.current, { dir: 'same', action: null })
  assert.deepEqual(B.PAIR.store_changed, { dir: 'out', action: 'backup' })
  assert.deepEqual(B.PAIR.bucket_changed, { dir: 'in', action: 'restore' })
  assert.deepEqual(B.PAIR.both_changed, { dir: 'both', action: 'keepBoth' })
  assert.deepEqual(B.PAIR.missing, { dir: 'out', action: 'backupNew' })
  assert.deepEqual(B.PAIR.unlinked, { dir: 'in', action: 'restoreAs' })
  assert.deepEqual(B.PAIR.unknown, { dir: 'unknown', action: 'check' })
})

test('a Store\'s copies: one per link, its state from the bucket\'s last listing, unknown until listed or when the listing failed', () => {
  const s = { name: 's1', links: [{ bucket: 'r2b', file: 's1', last: { op: 'create', at: 3, bytes: 9 } }, { bucket: 'a', file: 'old', last: null }, { bucket: 'm', file: 's1', last: null }] }
  const buckets = [
    { name: 'a', provider: 'minio', listed: null, files: null, error: null, stores: ['s1'] },
    { name: 'm', provider: 'minio', listed: 1, files: null, error: { code: 'lost', message: 'x' }, stores: ['s1'] },
    { name: 'r2b', provider: 'r2', listed: 1, files: [file({ behind: true, modified: 7 }), file({ file: 'other', store: null })], error: null, stores: ['s1'] },
  ]
  const copies = B.storeCopies(s, buckets)
  assert.deepEqual(copies.map((c) => [c.link.bucket, c.state]), [['a', 'unknown'], ['m', 'unknown'], ['r2b', 'store_changed']])
  assert.equal(copies[2].at, 7, 'the bucket\'s modified time')
  assert.equal(copies[0].at, null)
  // listed, and the linked file is not there: LayerFS lists it as missing; without that row it is not known
  assert.equal(B.storeCopies({ name: 's1', links: [{ bucket: 'r2b', file: 'gone', last: null }] }, buckets)[0].state, 'unknown')
  assert.equal(B.storeCopies({ name: 's1', links: [{ bucket: 'r2b', file: 'gone', last: null }] }, [{ ...buckets[2], files: [file({ file: 'gone', missing: true })] }])[0].state, 'missing')
  assert.deepEqual(B.storeCopies({ name: 's1' }, buckets), [], 'no links: no copies')
})

test('a fresh file name skips the bucket\'s names; the pages list a bucket only when it was never listed and not refused', () => {
  assert.equal(B.freshName('s1', ['s1']), 's1-2')
  assert.equal(B.freshName('s1-2', ['s1', 's1-2', 's1-3']), 's1-4')
  const buckets = [{ name: 'a', listed: null, error: null }, { name: 'b', listed: 5, error: null }, { name: 'c', listed: null, error: { code: 'x' } }]
  assert.deepEqual(B.unlisted(['a', 'b', 'c', 'gone'], buckets), ['a'])
})

test('the pages: Home › Buckets is the fourth tab, the Store page has a Backups card for SQLite, the Store menu and the Add menu offer backups', () => {
  const home = src('src/client/storage/HomeOverview.tsx')
  assert.match(home, /machinesTab,\n\s*bucketsTab,/)
  assert.match(home, /<HomeBuckets view=\{view\}/)
  const page = src('src/client/storage/StorePage.tsx')
  assert.match(page, /s\.kind === 'sqlite' && on\?\.backupTo && on\.restore \? \(\n\s*<StoreBackupsCard/)
  assert.match(src('src/client/storage/StoreCard.tsx'), /data-store-menu-backup>\{t\('bkBackUpTo'\)\}/)
  const storage = src('src/client/storage/StoragePage.tsx')
  assert.match(storage, /\{ id: 'bucket', label: t\('bkConnectRow'\)/)
  // a PostgreSQL Store gets no backup actions (LayerFS refuses: its server's own tools back it up)
  assert.match(storage, /\.\.\.\(s\.kind === 'sqlite' \? \{\n\s*backupTo:/)
})

test('one button per row, blocked buttons disabled with the reason, no notices; the secret goes to the host once and nowhere else', () => {
  const ui = src('src/client/storage/Backups.tsx')
  for (const act of ['backup', 'backup-new', 'keep-both', 'restore', 'check']) assert.match(ui, new RegExp(`data-backup-act="${act}"`))
  assert.match(ui, /disabledReason: blocked \?\? undefined/)
  assert.doesNotMatch(ui, /<Notice\b/)
  const dialogs = src('src/client/storage/BucketDialogs.tsx')
  assert.equal((dialogs.match(/secretKey: val\('secretKey'\)/g) ?? []).length, 1)
  assert.doesNotMatch(dialogs, /localStorage|sessionStorage/)
})

test('every bk word is in both dictionaries', () => {
  const text = src('src/client/storage/locale.ts')
  const keys = [...new Set([...text.matchAll(/^\s+(bk\w+|ovBuckets|jobBackingUp|jobBackedUp|jobRestoring|jobRestored|kindBackup|kindRestore|stepHash|stepUpload|stepDownload):/gm)].map((m) => m[1]))]
  assert.ok(keys.length > 60, `${keys.length} keys`)
  for (const k of keys) assert.equal(text.match(new RegExp(`^\\s+${k}:`, 'gm')).length, 2, `${k} in en and zh`)
})

test('phase 2: a bucket page lists every file, unlinked ones offer Restore as…; Keep both… is a choice of a new file or a new Store', () => {
  const page = src('src/client/storage/BucketPage.tsx')
  assert.match(page, /data-backup-act="restore-as"/)
  const storage = src('src/client/storage/StoragePage.tsx')
  assert.match(storage, /if \(id\.startsWith\('bucket:'\)\) return \[root, sectionCrumb\('buckets', t\('ovBuckets'\)\)/)
  assert.match(storage, /group: t\('jumpBuckets'\)/)
  assert.match(src('src/client/storage/Backups.tsx'), /onClick=\{\(\) => onOpen\(b\.name\)\}/)
  const dialogs = src('src/client/storage/dialogs.tsx')
  assert.match(dialogs, /case 'keep-both': return <KeepBothDialog/)
  assert.match(dialogs, /onNewFile=\{\(\) => onDialog\?\.\(\{ kind: 'backup', store: dialog\.store, bucket: dialog\.bucket, fresh: true \}\)\}/)
  assert.match(dialogs, /onNewStore=\{\(\) => onDialog\?\.\(\{ kind: 'restore-as', bucket: dialog\.bucket, file: dialog\.file \}\)\}/)
})

test('Restore as… names a free Store from the file', () => {
  const { freeStoreName } = B
  assert.equal(freeStoreName('v2move-hh', []), 'v2move-hh')
  assert.equal(freeStoreName('v2move-hh', ['v2move-hh']), 'v2move-hh-2')
  assert.equal(freeStoreName('My File!', []), 'my-file')
})

test('bucket page: one table, rows that need action first, then linked, then no Store', () => {
  const f = (file, store, behind = false, changed = false, heads = null) => ({ file, store, bytes: 1, modified: 1, behind: store ? behind : null, changed: store ? changed : null, missing: false, message: null, heads })
  const files = [f('z-free', null), f('a-current', 's1'), f('m-behind', 's2', true), f('b-free', null), f('c-newer', 's3', false, true)]
  assert.deepEqual(B.bucketRows(files).map((r) => r.f.file), ['c-newer', 'm-behind', 'a-current', 'b-free', 'z-free'])
  const states = B.bucketRows(files).map((r) => r.state)
  assert.deepEqual(states.filter((s) => B.inFilter('need', s)), ['bucket_changed', 'store_changed'])
  assert.equal(states.filter((s) => B.inFilter('linked', s)).length, 3)
  assert.equal(states.filter((s) => B.inFilter('unlinked', s)).length, 2)
  assert.equal(states.filter((s) => B.inFilter('all', s)).length, 5)
  // the same Branch heads: the same history; no hash, no note
  const same = [f('a', null, false, false, 'h1'), f('b', 's', false, false, 'h1'), f('c', null, false, false, 'h2'), f('d', null)]
  assert.deepEqual(B.sameHistory(same[0], same), ['b'])
  assert.deepEqual(B.sameHistory(same[2], same), [])
  assert.deepEqual(B.sameHistory(same[3], same), [])
})

test('bucket page: Restore as… lives in each row’s ⋯, not a button per row', () => {
  const page = src('src/client/storage/BucketPage.tsx')
  assert.match(page, /data-backup-act="restore-as">\{t\('bkRestoreAs'\)\}<\/MenuItemButton>/)
  assert.doesNotMatch(page, /<ExplainedButton[^>]*data-backup-act="restore-as"/)
  assert.match(page, /<SegmentedControl<BucketFilter>/)
  assert.doesNotMatch(page, /CopyRow/, 'the bucket page has its own table, not the Store card rows')
})

test('bucket page: a row leads with the file chip and shows its Store kind mark', () => {
  const page = src('src/client/storage/BucketPage.tsx')
  assert.match(page, /<span className=\{ov\.chip\} data-hue=\{state === 'missing' \? 'danger' : 'projects'\} data-bucket-file-chip="" aria-hidden="true"><IconArchiveOutlineRegular size=\{15\} \/><\/span>/)
  assert.match(page, /\{s \? <StoreGlyph kind=\{s\.kind\} size=\{14\} \/> : <StoresGlyph size=\{14\} \/>\}/)
  const css = src('src/client/storage/Backups.module.css')
  assert.match(css, /\.storeLink \{[^}]*display: inline-flex;/)
})
