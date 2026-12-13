# Bucket

> **Where:** `LayerFS › Home › Buckets › <bucket>` · **Opens from:** a bucket's name on [Home › Buckets](home.md#buckets), the nav bar's crumb switcher, Jump to (**Buckets** group) · **Source:** see the end

A bucket is where SQLite Stores are backed up: a Cloudflare R2 or S3-compatible bucket (MinIO)
connected to this home. Each backup is one file in it, a whole Store as one object. The bucket's
page answers "what is in it, which Store each file belongs to, and what needs doing". It lists
every file, including those no Store on this computer uses, which a Store's own
[Backups card](store.md#backups) never shows.

![The bucket page of minio, numbered](img/bucket-page.png)

| # | Component | What it is |
|---|---|---|
| 1 | Head | The provider's mark, the name, **S3-compatible** or **Cloudflare R2**, and **checked *ago*** |
| 2 | **Check** | Lists the bucket again; ⋯ beside it holds **Disconnect** |
| 3 | Figures | **Files**, **Size** (all files together), **Stores linked**, **Need action** |
| 4 | Filter | **All** · **Need action** · **Linked** · **Not linked**, each with its count |
| 5 | Row | One file: its name, its Store, its status, size and when it was saved |
| 6 | Button | The one action the row's status offers |
| 7 | A file no Store uses | **—** for the Store and **Not linked**; **Restore as…** is in its ⋯ |

Above the head is the [nav bar](components.md#nav-bar): `Home › Buckets › minio`, whose last
crumb switches to another bucket.

## Layout

The head, the four figures, then one **Files** card holding every file as a table. Rows that need
action come first, then the files linked to a Store, then the files no Store uses; by file name
within each. The filter narrows the table to one of those groups; it is not kept when you leave
the page.

The page reads the Storage view (`GET /api/storage`) and the bucket's files
(`GET /api/buckets/<bucket>/files`: `backup list --bucket <bucket> --detail`). A bucket that was
never listed is listed once when its page first shows; after that only **Check**, a backup or a
restore lists it again. The listing is the only request the page makes to the bucket: the size,
the status and the history note all come from it.

## Head and figures

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Name | The provider's mark, the name, the provider, **checked *ago*** | — | `home get --with tree` (read) | **Not checked** before its first listing |
| **Check** | | Press → the bucket is listed again | `backup list --bucket --detail` | a spinning dot while it lists; off while a row's backup runs |
| ⋯ | **Actions for *name*** | **Disconnect** → **Disconnect *name*?** (its files stay in the bucket; linked Stores lose the link) → **Disconnect**, then Home › Buckets | `backup disconnect` | — |
| **Files** | How many files the bucket holds | — | the listing (read) | **—** until listed |
| **Size** | All its files together | — | the listing's `size` per file | **—** until listed |
| **Stores linked** | How many Stores on this computer back up to it | — | the listing's `store` per file | **—** until listed |
| **Need action** | Linked files whose Store and copy are out of step | — | the listing's `behind`, `changed`, `missing` | the chip is amber with a warning mark when above 0, green with a check at 0 |
| Can't list | **Can't list** · LayerFS's sentence, above the table | — | — | only after a listing failed; the last files stay |

## Files

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Filter | **All *n*** · **Need action *n*** · **Linked *n*** · **Not linked *n*** | Press → the table shows only that group | — | **No files here** when the group is empty |
| File | The file's name; **Same history as *file*** under it when another file in the bucket has the same Branch heads (**and *n* more** for several; all of them in the tip) | — | the listing's `heads_sha256` | — |
| Store | The Store it is linked to, as a link | Press → the Store's page | — | **—** for a file no Store uses |
| Status | An arrow and a word; what it means is the tip | — | the listing (see [Statuses](#statuses)) | — |
| Size | The file's size | — | the listing's `size` | **—** when LayerFS did not say |
| Saved | When the file was written to the bucket (the date is the tip) | — | the listing's `modified_at` | — |
| Button | The status's one action | See [Statuses](#statuses) | as there | off, with the reason as its tip, while the Store is busy or another row's backup runs |
| ⋯ | **Actions for *file*** | **Open Store** (a linked file), **Back up now** (an up-to-date one), **Restore as…** (any file that is there) | `backup create`, `backup restore` | — |

## Statuses

| Status | Means | Button | LayerFS call |
|---|---|---|---|
| **=** **Up to date** (green) | the copy matches its Store | none; ⋯ › **Back up now** | `backup create <store> <bucket> --file <file>` (a job) |
| **→** **Store changed** (blue) | the Store changed since the copy | **Back up** | `backup create <store> <bucket> --file <file>` (a job) |
| **←** **Copy is newer** (amber) | the copy is newer than its Store | **Restore** → **Restore *store*?** → the Store becomes the copy | `backup restore <bucket> <file> <store>` (a job) |
| **⇄** **Both changed** (red) | both changed since the last backup | **Keep both…** → [Keep both](#modals-opened-here) | `backup create … --file <new>` or `backup restore … <new store>` |
| **→** **Copy gone** (red) | the Store's linked file is gone from the bucket | **Back up…** → a new file name | `backup create … --file <new>` |
| **←** **Not linked** (grey) | no Store on this computer uses the file | none; ⋯ › **Restore as…** | `backup restore <bucket> <file> <new store>` (a job) |
| **- - -** **Not checked** (grey) | LayerFS could not tell (the Store's side was not read) | **Check** | `backup list --bucket --detail` |

## Modals opened here

![Restore as…](img/bucket-restore-as.png)

| Modal | Opened by | What it asks | LayerFS call | Undo |
|---|---|---|---|---|
| Restore *file* as a new Store | a row's ⋯ › **Restore as…**, Keep both's **Restore as a new Store** | **Store name** (from the file's name, made free: *file*-2, …; a name in use is refused: **A Store named *name* exists**). "A SQLite Store on this computer. The copy stays in the bucket." **Restore** starts a job | `backup restore <bucket> <file> <store>` | remove the new Store |
| Keep both *store* and its copy | **Keep both…** | Two choices: **Back up to a new file** (the copy stays; the Store is saved beside it) → [Back up *store*](store.md#modals-opened-here) on a new file name; **Restore as a new Store** (the Store stays; the copy becomes a new Store here) → Restore as…. **Continue** opens the next dialog | — (the next dialog's) | — |
| Restore *store*? | **Restore** | Confirm: "The Store becomes the copy *file* in *bucket*." **Restore** starts a job | `backup restore <bucket> <file> <store>` | — |
| Back up *store* | **Back up…** | See [Store › Modals](store.md#modals-opened-here) | `backup create` | — |
| Disconnect *name*? | ⋯ › **Disconnect** | Its files stay in the bucket; Stores linked to it lose the link | `backup disconnect` | connect it again |

![A file's ⋯ menu](img/bucket-file-menu.png)

## Where next

- [Home › Buckets](home.md#buckets): every bucket, Connect bucket.
- [Store › Backups](store.md#backups): one Store's copies, in every bucket.
- [Components](components.md): [nav bar](components.md#nav-bar), [job card](components.md#job-card).

## Source

`src/client/storage/`: `BucketPage.tsx`, `backups.ts` (`PAIR`, `bucketRows`, `inFilter`,
`sameHistory`), `Backups.tsx` (`Arrow`), `BucketDialogs.tsx` (`RestoreAsDialog`,
`KeepBothDialog`, `BackUpDialog`), `bucket-glyph.tsx`, `Backups.module.css`, `dialogs.tsx`,
`StoragePage.tsx` (`bucket:` pages), `tabs.ts`, `locale.ts`. Host: `src/host/routes/storage.ts`
(`listBucket`, `backup`, `restore`), `router.ts` (`/api/buckets…`). Shots:
`tools/guide/shots/bucket.mjs`.
