# Project conversations in DSH's own session store

Status: **planned**, the owner's call, 2026-12-02 (Option A: conversations stay
portable through LayerFS). Not built yet. Once built, it replaces
`project-sessions.md` §3 (storage locations), the persistence part of §10
and `layerfs-folder.md` §2 and §4. Until then those specs describe the code.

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
- So do the workarounds that keep project sessions out of DSH workspaces:
  detaching materialized sessions from the registry, hiding their fallback
  Ungrouped rows, keeping an unstarted session listed so its composer stays
  open, and replacing a session that cannot be put back.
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
├── scratch/<project-uuid>/           one scratch folder per project, its DSH workspace
└── sessions/
    ├── state.json                    bindings, pending choices, mounts, checkpoints (unchanged)
    ├── projects.json                 known projects by UUID (unchanged)
    ├── index.json                    { sessions: { <id>: { project } }, deleted: { <id>: { project, at } } }
    └── <session-id>/
        ├── binding.json              as today: project, Branch, title, checkpoints, archive
        └── calls.jsonl               as today: one receipt per line, same budget and compaction
```

- `index.json` replaces `owners.json` and `deleted.json` (`layerfs-folder.md`
  §7 already planned that merge). It is the plugin's own record of which
  project owns a session; it does not route storage.
- `binding.json` and `calls.jsonl` keep their formats. Only their folder
  changes: named by session id, not by the log's location, so no lookup goes
  through DSH's storage layout.
- `sessions/store/` is gone after migration (§6).

## 4. Sessions and workspaces

- A project session's folder (its `cwd`) is the project's scratch folder
  `scratch/<project-uuid>/`, registered as a DSH workspace named after the
  project. A project's sessions are that workspace's sessions, so DSH's own
  listing, composer, archive and search work for them as they are.
- The LayerFS sidebar view keeps listing projects and their sessions, read from
  `index.json` plus `stat` through the public persistence service.
- Scratch is shared by the project's sessions on this machine. It is never
  cleared automatically (unchanged rule).
- Picking another local folder as scratch moves the session into that
  folder's workspace list. The project still owns it (`index.json`), and the
  LayerFS view still lists it under the project. This replaces the old rule
  that a picked folder never changes where the session is listed.

## 5. Checkpoints, receipts and the archive

Unchanged in behaviour:

- Turn-end, manual, idle and before-restore saves are `workspace commit` on
  the session's Workspace, recorded as `{kind, turn, seq, endSeq, commit,
  branch, changed, receipt}`. `seq`/`endSeq` come from the live session.
- Restore forks a Branch from the checkpoint commit and remounts it. Branch at
  a turn uses the public `sessionController.fork({ atSeq: endSeq })`.
- Tagged calls (`dsh:<session>:<receipt>`) become receipts in `calls.jsonl`.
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
  It now also writes `index.json`, `binding.json`, `calls.jsonl` and registers
  the project's scratch workspace.
- The imported header keeps its original `cwd` (historical). The session is
  listed under the local project's scratch workspace through the workspace
  registry, never by executing in the imported path.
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
   `sessions/<id>/`; write its `index.json` entry.
3. Register the project's scratch workspace and move the session into it.

Only after every session verifies does `layout` become 3. The old
`sessions/store/` is kept as `sessions/store.layout2/` until the owner removes
it; a failed session leaves layout 2 in place and is reported. Dev and tests
run this only against private `.dev*/` homes; running it on `~/.layerfs` waits
for the owner.

## 8. Removed

- The `layerfs-session-persistence` row, its `cordis.patch.yml` disable/insert
  pair and `lib/session-persistence.js`.
- `owners.json`, `deleted.json`, `sessions/store/`.
- The registry detach, the Ungrouped-row hiding adapter, the "put back /
  replace" pass for unstarted sessions (`project-sessions.md` §1, §2, §10).
- DIP-2 (`project-sessions.md` §10): no subclass of DSH's persistence service.

## 9. Order of work

1. **Done.** Sidecar, ownership and identity access goes through
   `SessionRecords` (`src/host/sessions/records.ts`), keyed by session id and
   still backed by today's row (no behaviour change). The only registry reads
   left in `src/host/sessions/` are DSH's log (`localPersistence`, `.local`).
2. Add `index.json` and per-project scratch workspaces.
3. Archive and import through the public persistence API only.
4. Migration (§7) on private homes, then drop the row from `cordis.patch.yml`.
5. `e2e-sessions.mjs` and `e2e-store-import.mjs` pass on a side server, then 3080.
