# Project conversations in DSH's own session store

Status: **implemented**, the owner's call, 2026-12-02 (Option A: conversations
stay portable through LayerFS). It replaces `project-sessions.md` §3 (storage
locations), the persistence part of §10 and `layerfs-folder.md` §2 and §4.

## 1. Decision

Project sessions use DSH's stock session persistence, unchanged. Their logs
live in `$DSH_HOME/sessions` beside normal sessions. The DSH x LayerFS home
(`~/.layerfs/dsh`) keeps only what LayerFS adds: bindings, checkpoints, call
receipts, the project index and scratch folders. Conversations stay portable:
the log is still archived into the project and imported on another machine.

Why:

- The `layerfs-session-persistence` row (`src/host/session-persistence.ts`)
  subclasses DSH's pre-release persistence service and routes every session by
  `owners.json`. It is the plugin's largest dependence on DSH internals
  (DIP-2 in `project-sessions.md` §10). With the stock row it goes away.
- Where a session is listed is not where its log is stored: DSH workspaces
  list the sessions in their account, whatever backend holds the logs. So
  project sessions keep today's listing (§4) and its workarounds; this change
  is about storage only.
- The conversation is DSH's data. Checkpoints and receipts are LayerFS's. Each
  is kept by its owner.

## 2. Picture

```text
 DSH_HOME/sessions/                    ~/.layerfs/dsh/sessions/<id>/
 ┌──────────────────────┐              ┌──────────────────────────────────┐
 │ normal sessions      │              │ binding.json   project, Branch,  │
 │ project sessions  ◄──┼── stock DSH  │                checkpoints       │
 │ (session.v4.jsonl)   │   row, as is │ calls.jsonl    tool call → call  │
 └──────────┬───────────┘              │                → versions        │
            │                          └───────────────┬──────────────────┘
            │  seq / endSeq / toolCallId               │
            └──────────── referenced by ───────────────┘

 Machine 1                                  LayerFS project                   Machine 2
 DSH_HOME/sessions/<id>  ──read (public)──► dsh.session.<id> branch ──import─► DSH_HOME/sessions/<id>
 ~/.layerfs/dsh/sessions/<id> ────────────► ├─ session.jsonl (+ parts) ──────► ~/.layerfs/dsh/sessions/<id>
                                            ├─ layerfs.json  (binding)
                                            └─ invocations.jsonl (calls)
```

## 3. Layout of the DSH x LayerFS home

```text
~/.layerfs/dsh/
├── dsh.json  runtime.json            unchanged; dsh.json `layout` becomes 3
├── bin/  trace/  tmp/                unchanged
├── scratch/                          unchanged: the Scratch workspace, session-<uuid>/ per session
└── sessions/
    ├── state.json                    bindings, pending choices, mounts, checkpoints (unchanged)
    ├── projects.json                 known projects by UUID (unchanged)
    ├── index.json                    { sessions: { <id>: { project } }, deleted: { <id>: { project, at } } }
    └── <session-id>/
        ├── binding.json              as before: project, Branch, title, checkpoints, archive
        └── calls.jsonl               as before: one receipt per line, same budget and compaction
```

- `index.json` replaces `owners.json` and `deleted.json` (`layerfs-folder.md`
  §7 already planned that merge), in the same step that drops the row (§7):
  while the row routes storage by `owners.json`, a second ownership record
  would only drift. Entries keep the project address and UUID identity
  `owners.json` holds today; it does not route storage.
- `binding.json` (including the one checkpoint list, layout 4) and `calls.jsonl` keep their formats. Only their folder
  changes: named by session id, not by the log's location, so no lookup goes
  through DSH's storage layout.
- After migration `sessions/store/`, `owners.json` and `deleted.json` stay in
  place, unread, so a rollback to a layout-2 build still finds them (§7). The
  layout 4 removes them after checking that DSH's own store holds each log; unmatched logs stay and are reported.
- DSH's store compresses logs (`session.v4.jsonl.zstd`); the layout-2 store kept
  them plain. A cold Trajectory first page of a long session therefore parses
  the whole log instead of reading its tail (`trajectory-tail.ts` answers
  undefined for a file that is not plain JSONL and the caller falls back).

## 4. Sessions and workspaces

Unchanged (`project-sessions.md` §1, §2, §7):

- A project session's scratch folder is its own `scratch/session-<uuid>/`
  unless the user picks one. A session waits in the workspace it was opened in
  until its first turn (DSH's reusable-session rule), then is detached from
  DSH workspaces and listed only in the LayerFS view, under its project.
- The Ungrouped-row hiding adapter and the put-back / replace pass for
  unstarted sessions stay.

Per-project scratch workspaces (one DSH workspace per project) were considered
and dropped, 2026-12-02. DSH accepts a session into a workspace only when the
folder in its header (`cwd`, fixed at creation) is exactly the workspace's
folder (`dsh-workspace` `attachSession`). Existing sessions (created in
`scratch/`), sessions placed from a blank New Session row elsewhere, and
imported sessions (another machine's path) could never join one, so it would
add a second membership model instead of replacing the first.

To check when the row goes: DSH's stock `list()` will include project
sessions; anything that listed sessions only through the row's `list()` must
still leave them out where they are hidden today.

## 5. Checkpoints, receipts and the archive

Unchanged in behaviour:

- Turn-end, manual, idle and before-restore saves are `workspace commit` on
  the session's Workspace, recorded as `{kind, turn, seq, endSeq, commit,
  branch, changed, receipt}`. `seq`/`endSeq` come from the live session.
- Restore forks a Branch from the checkpoint commit and remounts it. Branch at
  a turn uses the public `sessionController.fork({ atSeq: endSeq })`.
- Tagged calls (`<toolCallId>:<receipt>` or `host.<kind>:<receipt>`, the session named by the line's `caller`) become receipts in `calls.jsonl`.
- Archive version 3 under `/.dsh/session/` of `dsh.session.<id>`: the same
  manifest, streams, appends and checksum. The host reads the log through the
  public `open(id, 'read')` + `read(offset, length)` instead of from a path.

What moves out of the persistence row into the plugin's own sessions service:
`ownerOf`, `ownedSessionIds`, `assertSessionIdentity`, `catalogProjects`,
`readSidecar`, `readReceipts`, `updateSidecar`, `recordInvocation`,
`aggregateInvocation`, the binding-event calls and `deleteSessions`. The
`sessionPersistence` registry lookups in `src/host/sessions/` for these go
away; only the public `create`/`open`/`stat`/`list` remain.

## 6. Import and open by id

- Import already writes through the public seam (`persistence.create(header)`,
  `handle.append(events)`, `flush`, `close` in `src/host/sessions/store.ts`).
  The stock backend stores events as given, so ids and seqs are preserved.
  It also writes `index.json`, `binding.json` and `calls.jsonl`.
- The imported header keeps its original `cwd` (historical). The session is
  listed in the LayerFS view under its project and executes in a local scratch
  folder, never in the imported path (unchanged).
- There is no import on a local miss: without our row, a DSH `open` of an
  unknown id is simply not found. Store sync and the plugin's "open by id" op
  import first, then open. A DSH link to a not-yet-imported id shows not found
  until a sync.
- Deleted ids in `index.json` are still never imported back implicitly.

## 7. Migration (one time, layout 2 → 3)

On first start with layout 2, for each owned session in `sessions/store/`:

1. `stat` it in the stock store; if absent, `create(header)` + `append(rows)`
   from the old log, `flush`, then read it back and compare event count and a
   checksum of the rows.
2. Copy `layerfs/binding.json` and `layerfs/calls.jsonl` to
   `sessions/<id>/`; write its `index.json` entry from `owners.json` (and
   `deleted.json`).
3. Leave workspace membership as it is (§4).

It runs in the `dsh-layerfs-records` plugin before the `layerfsRecords`
service is provided (`src/host/sessions/layout3.ts`); the sessions service
waits for it. Only after every session verifies does `layout` become 3; a
failed session (say, a log DSH already holds with another history) leaves
layout 2, is logged, and the next start tries again, skipping logs already
copied. The old store, `owners.json` and `deleted.json` are never moved or
removed. Dev and tests run this only against private `.dev*/` homes; running it
on `~/.layerfs` waits for the owner.

Delete is an archive (owner's call, 2026-12-02): DSH has no public session
delete, so `deleteSessions` archives the session through the workspace registry
(a never-started draft with no log cannot be and is skipped), removes its
records folder and owner entry, and writes a deletion record. The log stays in
DSH's store as an archived session; unarchived there it is a plain folder
session.

## 8. Removed

- The `layerfs-session-persistence` row, its `cordis.patch.yml` disable/insert
  pair and `lib/session-persistence.js` (`src/host/session-persistence.ts`).
- Reading `owners.json`, `deleted.json` and `sessions/store/` (kept on disk, §3).
- Import on a local miss: an id DSH does not hold is not found until store sync
  or `sessions.open` imports it.
- DIP-2 (`project-sessions.md` §10): no subclass of DSH's persistence service.

## 9. Order of work

1. **Done.** Sidecar, ownership and identity access goes through
   `SessionRecords` (`src/host/sessions/records.ts`), keyed by session id and
   still backed by today's row (no behaviour change). The only registry reads
   left in `src/host/sessions/` are DSH's log (`localPersistence`, `.local`).
2. **Done.** Archive and import use only the public persistence API: DSH's
   log is read and written through `localPersistence` (`records.ts`), which
   never imports, and `sessions.open` locates and imports a missing session
   itself instead of relying on the row's import-on-miss. A DSH resume of an
   id no op imported still reaches the row until step 3 removes it.
3. **Done on private homes.** Migration (§7, with `index.json`), the records
   service (`record-store.ts`) and the stock row in `cordis.patch.yml`.
   `test/layout3.test.mjs`; both e2e suites pass on side servers whose homes
   were migrated from layout 2.
4. 3080 and the owner's `~/.layerfs`: waits for the owner.

(The first plan's step 2, per-project scratch workspaces, was dropped: §4.)


## 8. Layout 4

Layout 4 deletes each session's `bindings.jsonl`, drops archive mirror `streams.bindings`, moves any `state.json` checkpoint list into that session's `binding.json` (the one durable copy), and removes layout-2 rollback files only after the per-session DSH-log check. `src/host/sessions/layout4.ts` runs at startup under the session-index lock and writes `dsh.json` `layout: 4` last. Receipts and checkpoints are unchanged.
