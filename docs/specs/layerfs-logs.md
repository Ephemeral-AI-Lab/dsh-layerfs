# LayerFS Logs page and checkpoint binding

> **Status:** Implemented on LayerFS's own call log (`home log` /
> `home clear-log`, [#659](https://github.com/Ephemeral-AI-Lab/layerfs/issues/659)),
> which the pinned CLI must have (it is a required call). The plugin stand-in
> this spec also describes (`<state>/trace/calls.jsonl`, the node wrapper) was
> removed on 2026-11-29; sections that describe it are history. Written
> 2026-11-12 from read-only studies of this repository.

## 1. Outcome

- A **Logs** entry under the LayerFS sidebar group opens a page listing the
  LayerFS calls made on this machine: time, client, the call as a CLI
  command, outcome, duration, the saved version, and, for calls made by a
  project session, which session, turn and checkpoint they belong to.
- **Reset** clears the history after a confirm.
- Every **checkpoint** is bound to the call that saved it, so a checkpoint
  can show its calls and a log line can show its checkpoint.

## 2. The line

The native format of #659 §4, unchanged:

```json
{"v":1,"at":1793000004120,"ms":212,"client":"cli","argv":["workspace","commit","ws-demo-3f1","--message","<31 bytes>"],"outcome":"ok","kind":"Committed","commit":"c0ffee…","caller":"dsh_s-4d2a","tag":"host.checkpoint:a91e…"}
```

This plugin spawns the CLI for every call, including the SDK-style
`ctx.layerfs.lfs.<family>.<call>` path, so every line it causes has
`client: "cli"`. Lines from Connect, a terminal or a Python script on the
same home appear with their own `client` and caller (no `dsh_` caller).

## 3. Source of lines

| Pinned CLI | Read and reset | Written by |
| --- | --- | --- |
| has the `logs` family (#659) | `ctx.layerfs.lfs.logs.list` / `.reset` on `LAYERFS_HOME/trace/calls.jsonl` | LayerFS, for every client of the home |
| does not | the stand-in, `$DSH_HOME/layerfs/trace/calls.jsonl` | this plugin only: `execute()` and the managed `agent-bin/layerfs` wrapper |

- The stand-in uses #659's format, rendering, redaction (§5 there) and
  answer shapes, so the page and ops do not change when the native call
  log arrives. It reads LayerFS's file only through the CLI, never by
  hand.
- Stand-in writing: `execute()` (`src/host/layerfs/cli.ts:169`) appends after
  the call, skipping `discovery` calls; content travels on stdin
  (`cli.ts:310-314`), so the line takes argv and adds `<N bytes>` for it.
  The `managedCli` wrapper (`src/host/layerfs/tracing.ts:155-172`) appends
  the same line for agent shells.
- Native writing: LayerFS writes one line per call itself, timed inside the
  call (`ms` excludes process start), with the tag from `LAYERFS_LOGS_TAG`
  or the SDK's `log_tag` option. The managed `agent-bin/layerfs` only sets
  the tag and keeps the output (§6a); it writes no line.
- Detection: the `logs` family in the pinned CLI's table
  (`layerfs --version --json` capabilities or `help logs`), checked when the
  CLI pin changes.

## 4. Tag and receipts

- **Caller:** every call names who made it (`LAYERFS_CALLER`, LayerFS's
  `caller` on the line): `dsh_<root>`, `dsh_<root>_agent_<sub>` for a
  subagent, `dsh-admin` outside sessions (`src/host/layerfs/caller.ts`). The
  session of a line comes from its caller; `--by dsh_<root>_` reads a
  session tree.
- **Tag:** `<step>:<receiptId>`, ASCII, at most 128 bytes, one new receipt
  id per call, for calls inside a project session's trace context: the step
  is the DSH tool call id for agent tool calls (`origin: tool`) and
  `host.<kind>` (`bind`, `checkpoint`, `fork`, `close`, `view`) for host work
  (`origin: host`). `--tag <toolCallId>:` finds every call of one tool call.
  A tool call id too long to leave room for a receipt id gets no tag.
- **Untagged:** every other non-discovery call the plugin makes through
  `execute()` (Machines and Storage pages, storage jobs, and Store archive
  writes under `withoutTraceContext`) carries no tag and keeps no output; its
  caller is `dsh-admin`. Agent shells outside a session context stay untagged.
- **SDK path:** `traceInvocation` already makes the receipt id before the
  call (`tracing.ts:113`); it passes the tag to `execute`, which sets
  `LAYERFS_LOGS_TAG` in the child's environment (`executeRaw` merges
  `options.env`, `cli.ts:208`) and removes an inherited one when there is
  no context.
- **Agent shells:** `DSH_LAYERFS_CALLER` and `DSH_LAYERFS_TAG` stay per
  shell (`src/host/sessions/index.ts`, the `shellEnv` contributor: a plugin
  may set only `DSH_*` there); the wrapper copies the caller into
  `LAYERFS_CALLER`, makes the receipt id per call and sets
  `LAYERFS_LOGS_TAG=<DSH_LAYERFS_TAG>:<receiptId>` for its child.
- **Receipt** (session sidecar `layerfs.json`, `invocations[]`,
  `Invocation` in `src/host/layerfs/tracing.ts`): self-sufficient, because
  the log and the outputs are per machine and resettable while sessions move
  between machines through the session store. The Logs page renders a call
  from its receipt alone when this machine's log has no line for it (§5a).

  ```ts
  { id, origin: 'tool' | 'host', sessionId, project, turn?, toolCallId?,
    operation, outcome: 'success' | 'refusal' | 'unknown', versions, captureGap?,
    at,        // start, ms since the epoch (the line's `at`)
    ms,        // duration in ms (the line's `ms`)
    argv,      // the line's redacted words, made portable (below)
    caller?,   // the caller LayerFS recorded (dsh_<root>, dsh_<root>_agent_<sub>)
    tag?,      // the LAYERFS_LOGS_TAG it carried, <toolCallId>:<id> or host.<kind>:<id>
    code?,     // the line's outcome when not ok (refusal code, Failed, Unknown)
    kind?,     // the result kind (the line's `kind`)
    execId?,   // workspace exec: its --exec-id
    exit?,     // workspace exec: the command's exit code (null: killed), when known
    imported?, // true: arrived through a store import, never in this machine's log
  }
  ```

  Both writers fill the same fields: `traceInvocation` (SDK path; `at`/`ms`
  are the line's own when `logged()` writes one, `exit` is the result's
  `exit_code`) and `receiptFromLine` (agent shells; `exit` comes from the
  call's stored output, the `exit_code` of its final `{result}` frame, when
  the output is kept and not cut). A line has no `fast_forward`, so for a
  `Merged` line `receiptFromLine` reads it from the stored answer
  (`fastForwardOfOutput`, the head of a cut answer): `false` links the merge
  Commit as `created`, like the SDK path; `true`, a `--text` answer or no
  output links it as `referenced`. Older receipts may lack the call fields or
  hold `arguments`, `startedAt`, `finishedAt`, `source` and `error`; they are
  read as they are and never written.
- **Portable argv** (`portableArgv`): the call log words (already redacted
  by `renderCall`: secrets as `<N bytes>`, values cut at 200 characters),
  then values that name files on the calling machine become `<local path>`:
  `--from`, `--source`, `--dir`, `--path`, `--file`, `--out`, `--output`,
  `--cwd`, `--root` values, the source of `project init|import`, and any
  absolute path under the home or temp folder, `/Users/`, `/home/`,
  `/private/`, `/tmp/`, `/var/folders/`, `/Volumes/`, `/root/`, `~/` or a
  `file://` URL. Project paths (`/src/a.ts`) stay.
- **Bounds:** a receipt's argv keeps at most 32 words (then `<N more>`); past
  1 KiB of JSON its words beyond 40 characters are cut, so one receipt stays
  under about 2 KiB. The count is not capped: one receipt per LayerFS call
  the session made, as before; the sidecar travels whole with the session.
- **Shared bindings and subagents:** the tag carries the caller's own
  session id, not the parent's (receipts already use it,
  `src/host/sessions/index.ts:90`).
- **Read dedup:** one shared read process carries the first caller's tag
  (`cli.ts:342-347`); harmless, reads never bind to checkpoints.

## 5. Checkpoint binding

A checkpoint (`src/host/sessions/state.ts:74-92`) gains `receipt?: string`,
the receipt id of the call that saved or referenced it. A commit id alone
cannot bind: the same commit is named by the source turn, a later restore,
a branch's base and every `UpToDate` save.

| Checkpoint | Call | Binding |
| --- | --- | --- |
| `turn`, `manual`, `idle` | the host `workspace.commit` in `checkpoint()` (`service.ts:764-790`, inside `hostOperation`) | `receipt` from the `record` callback of `hostOperation` (`service.ts:409-419`). `Committed` → saved; `UpToDate` → `changed: 0`, shown as unchanged. A failed save keeps `commit: null`, the line keeps the refusal code. |
| `restore` | `branch.fork` in `forkAt` (`service.ts:821`, `:844`), untraced today | wrap in `hostOperation`; the checkpoint shows as "references" an existing version. |
| child `base` from `branchAt` | `branch.fork` (`service.ts:886`), untraced today | same as restore. |
| unchanged turn | none (`service.ts:775` returns early) | no checkpoint, no line. |

Agent `branch.merge` and `branch.publish` lines map to a receipt but no
checkpoint; they show session and turn only.

**Join for a log line** (host side, in `logs.list`): the line's `caller`
names the session, the tag's last part the receipt id → that session's
sidecar receipt (origin, turn, tool call) → the checkpoint whose `receipt`
matches (kind, turn). A line without a dsh caller gets no session label.

**From a checkpoint:** "Calls" opens the Logs page filtered by
`tag = host.checkpoint:<receipt>`; a session's calls use `by = dsh_<root>_`. An imported session shows its
receipts (§5a); no lines means "reset on this machine", not an error.

## 5a. Receipt fallback and import

- **Import merge:** a store import (`src/host/sessions/store.ts`, the
  sidecar `updateSidecar`) keeps every other sidecar field's semantics
  (stored values replace local ones) but merges `invocations` by id
  (`mergeInvocations`): local receipts stay in order, an incoming receipt
  with a known id updates it field by field, new ones are appended with
  `imported: true`.
- **Fallback:** `logs.list` with a session caller (`by = dsh_<root>`, a
  subagent's caller, or a tree prefix `dsh_<root>_`) reads the active source first; once that has
  no more lines for the filter, the session's `imported` receipts follow,
  newest first, each rendered as a line (`receiptLine`: `at`, `ms`, `argv`,
  `outcome` = `ok` or `code`, `kind`, the first version as `commit`/`layer`,
  `tag`; `client: 'cli'`) with `source: 'receipt'`, passing the same filters
  and labelled by the same §5 join. Receipts whose tag this machine's log
  does hold (a session re-imported where it ran) are skipped. Paging goes on
  with a `receipt:<offset>` cursor. Receipts without `at` give no line.
- Only imported receipts fall back: a session that ran here and whose log was
  Reset stays empty. Their output is never on this machine, so the detail
  shows "No output kept" (`output` is set only when a file exists).

## 6. Host

- **Ops** (`src/host/remote.ts:54-62`), dotted like `runtime.*`:
  - `logs.list {cursor?, limit?, op?, project?, store?, client?, tag?, by?,
    workspace?, outcome?, since?, writes?, background?}` → `{lines, next,
    has_more, partial?, hidden?, skipped, source:
    "layerfs" | "plugin"}`; each line may carry `dsh: {sessionId, turn,
    toolCallId?, origin, checkpoint?: {kind, turn, changed}}` from the
    §5 join (sidecars read once per session per page), and `source: 'receipt'`
    for a line rebuilt from an imported receipt (§5a).
  - `logs.reset {}` → `{removed}`.
- Every filter `home log` has an option for is LayerFS's, gated on the pinned
  CLI's table (`src/host/logs/source.ts` `readCalls`, LayerFS #1143): `--call`,
  `--by`, `--store` (`store`, or a Store search `project: '<store>/'`; matched on
  the line's words, so a removed project's calls are included), `--writes` (the
  write class below, refusals included) and, for `background: false`,
  `--not-by dsh-admin`. Such a read is one native page of `limit` lines
  (LayerFS honours `--limit` up to 1000 within its 1 MiB page budget), so Store
  page Activity, Only writes and one caller's writes are never partial.
- Applied on the host, to native pages of 1000 lines and at most 8 pages a
  request (`FILTER_BUDGET`), are only what LayerFS cannot answer: a project
  substring search (read per matching project with `home log --project`,
  merged newest first; over the whole log when `project list` fails or more
  than 16 projects match), the session reads `background: false` leaves out
  (`isBackground`: a `dsh_…` read untagged or tagged `host.`), and any filter
  an older CLI lacks. A filtered answer cut short by its page budget sets
  `partial`; no view reads it as "no calls".
- **Write class:** a call is a write when the pinned CLI's `help --json` row
  says `form.writes` (calls.json v28 `writes`; `layerfs doctor`, `help` and
  anything outside the table are reads). The host learns it at discovery
  (`setWriteClass`) and marks each line and receipt it hands out (`writes:
  true` on `CallLine` and `TraceOp`), so the pages need no table.
- **Event:** `ctx.layerfs.emit('logs', {at})`, coalesced to one per second:
  after each stand-in append, and in both modes when a call made through DSH
  ends, seen as its output landing in `trace/outputs/` (an SDK record) or
  `trace/outputs/raw/` (an agent shell's `.exit`). Calls from outside DSH
  show on the page's own reloads and on focus.
- **Page refresh:** the page folds events, focus and reconnection into one
  refresh per window (500 ms; 3 s while a filter makes the host scan native
  pages: a project substring search, or one caller's work with background
  reads left out) and none while it is hidden (one
  when it shows again). A scan refresh first reads the log's newest line:
  nothing logged since the last scan means no scan; otherwise it scans only
  lines with `since` = that scan's newest line less 5 s (the host's local
  `since` stops at the first older line) and puts them on top. Whether the
  whole log is empty (Reset, "Show reads") is learned again after each
  refresh or Reset.

## 6a. Outputs

LayerFS's own call log never stores what a call printed; this plugin keeps it
for the calls it makes itself (only calls made through DSH, never other
clients of the home), in both stand-in and native modes.

- **Where:** `$DSH_HOME/layerfs/trace/outputs/` (0700), one file per call
  (0600) named by a SHA-256 of its tag (`<toolCallId>:<receipt>` or `host.<kind>:<receipt>`), holding a
  `CallOutput` (`src/shared/logs.ts`): exit code, stdout, stderr, full byte
  counts, `truncated` flags and, for a refused call (exit 125), the parsed
  `refusal` (code, message, detail). Written after the call ends, before its
  line, best effort: a failed write never changes the call's outcome.
- **Caps:** stdout and stderr each at most `OUTPUT_MAX` (64 KiB): the head of
  stdout, the tail of stderr, cut on UTF-8 boundaries. stdin (file content,
  JSON arguments) is never stored. The store holds at most 2000 files and
  64 MiB; about one write in 50 prunes the oldest first
  (`src/host/layerfs/call-output.ts`).
- **SDK path** (`executeRaw`): the raw stdout/stderr. For `--events` calls
  (`workspace exec`) stdout is the decoded bytes of the exec `stdout` frames
  followed by the final result/refusal frame as its last line (kept whole when
  it fits), and stderr gets the exec `stderr` frames plus the CLI's own stderr.
- **Agent shells, stand-in mode:** the managed wrapper (node) tees its
  child's stdout/stderr into bounded buffers while passing every byte through
  unchanged (backpressure and signal forwarding kept) and writes the file for
  its tag on close. Raw stdout, also for `--events` calls.
- **Agent shells, native mode:** the managed wrapper is a bash script
  (`nativeWrapper` in `src/host/layerfs/tracing.ts`), since starting node for
  each call cost about 45 ms (bash adds about 9 ms over the bare CLI). It
  builds the tag from `DSH_LAYERFS_TAG` as `makeReceipt` does (and writes it
  exactly to `.tag`, since the file name is sanitized),
  runs the CLI with stdin, exit code and INT/TERM/HUP passed through, tees
  stdout and stderr unchanged to `trace/outputs/raw/<tag>.out` and `.err`
  (`:` and other characters outside `[A-Za-z0-9._-]` as `_`) and writes the
  exit code to `.exit` when the call ends. `logs.output` reads those files
  until the host compacts a finished call (its `.exit` older than 5 s) into
  its bounded record (`compactRaw`, at most every 10 s, and at start); raw
  files past 256 MiB are removed oldest first. Untagged shells, usage words
  and `logs` calls run the CLI directly.
- The sandbox policy already lets shells write `<root>/trace`.
- **Ops:** `logs.output {tag}` → `CallOutput | {missing: true}` (`missing`
  when never kept, pruned or reset); the tag must be a non-empty tag of at most
  128 bytes without control characters, else `InvalidInput`. `logs.list` sets
  `output: true` on lines whose tag has a file (one stat per line).
- **Reset** (`logs.reset`) also empties `outputs/`, in both modes.
- **Risk:** stdout can hold what a call reads (`file read` content, listings,
  exec output), so secrets in project files or command output can land here,
  local and owner-only, until pruned or Reset.

## 7. Client

- **Where it lives:** a Center page (`TabId` `logs`, `src/client/storage/tabs.ts`),
  opened from the Logs button in Center's bar (`NavBar` `pages`,
  `src/client/storage/Nav.tsx`) or Jump to; there is no sidebar row or panel
  of its own. `registerLogs(ctx)` only registers the copy; `openLogs(api, request)`
  opens Center on `logs` (`openStorage`).
- **Page** (`LogsPage.tsx`), built like `PresetsPage.tsx`: `Page` /
  `PageHead` / `LoadError` / `Loading` / `Empty` from `src/client/ui`.
  - Filters: project search (`Input` with `IconSearchOutlineRegular`), op
    (`MenuSelect`), client (`SegmentedControl`), outcome, and a **Writes
    only** `Checkbox` (off by default).
  - Table (`Card` + table styles as `src/client/storage/Storage.module.css:274-300`):
    time · client · command (argv as a shell string, monospace) · outcome ·
    ms · saved (`kind` + short commit) · session (session title, turn,
    checkpoint kind; opens the session).
  - Paging: a "More" row appending `next` pages
    (`src/client/files/ProjectHistory.tsx:116-123`).
  - **Reset:** a `Modal` confirm with Cancel autofocused and a danger
    primary. With the native
    log the copy says it clears the history for every client of this
    LayerFS home.
  - A note when `source` is `plugin`: only calls made through DSH appear.
- **Session panel:** removed (no LayerFS side panel, see
  `docs/specs/conversation-views.md` §6). A call's detail still offers
  "Calls of this checkpoint".
- Copy in `src/client/logs/locale.ts` (`NS = 'layerfsLogs'`, `en` and `zh`).
  CSS Modules with `--dsw-alias-*` tokens only.

## 8. Files

| File | Change |
| --- | --- |
| `src/shared/logs.ts` (new) | `CallLine`, `logs.list` args and answer types. |
| `src/host/layerfs/call-log.ts` (new) | Stand-in: render, redact, append (O_APPEND, 0600), rotate at 16 MiB, list, reset. |
| `src/host/layerfs/call-output.ts` (new) | Outputs (§6a): bounded capture, record, write and prune, read, clear. |
| `src/host/logs/index.ts` (new) | `logs.list` / `logs.reset` ops, source detection, §5 join, `logs` event. |
| `src/host/layerfs/cli.ts` | `CliSpec.callLog`; append in `execute()`; `LAYERFS_LOGS_TAG` per call. |
| `src/host/layerfs/tracing.ts` | Tag from the receipt id; wrapper sets the tag and appends; drop `operationArguments`, `firstPositional` / `invocationProject`, the CLI-output parsing in the wrapper once native lines carry `kind`/`commit`. |
| `src/host/service.ts` | Pass `callLog` (`join(root, 'trace', 'calls.jsonl')`). |
| `src/host/sessions/service.ts` | `Checkpoint.receipt`; `forkAt` / `branchAt` in `hostOperation`. |
| `src/host/sessions/state.ts` | `receipt?: string` on `Checkpoint`. |
| `src/host/session-persistence.ts` | Smaller receipt (§4). |
| `src/host/index.ts` | `ctx.plugin(logs)`. |
| `src/client/logs/{index.tsx,LogsPage.tsx,locale.ts,logs.module.css}` (new) | Sidebar entry and page. |
| `src/client/index.tsx` | `registerLogs(ctx, api, group)`. |
| `docs/specs/homes.md` | `trace/calls.jsonl` under `$DSH_HOME/layerfs` (stand-in). |
| `docs/specs/project-sessions.md` §5–§6 | Tag, smaller receipt, checkpoint `receipt`. |
| `AGENTS.md` | The `logs/` area in Layout. |

## 9. Tests

- `test/call-log.test.mjs`: format and redaction match #659 §5; rotation;
  reset; filters, paging, stale cursor; the wrapper and `execute()` write
  one line each with the same tag as their receipt.
- `test/call-output.test.mjs`: caps and truncation, host tags, success and
  refusal outputs, `--events` capture, the wrapper's byte-identical tee,
  pruning, Reset, `logs.output` validation and `missing`, `logs.list` `output`.
- `test/receipt-logs.test.mjs`: receipt fields from both writers (time,
  duration, portable redacted argv, tag, code, kind, exec id and exit),
  argv bounds, the import merge by id, the `logs.list` receipt fallback
  (paging, filters, dedup, no fallback after a local Reset).
- `test/sessions.test.mjs`: a turn-end save's checkpoint carries `receipt`;
  restore and branch checkpoints carry the fork's receipt; `UpToDate` binds
  as unchanged; archive writes are untagged.
- `test/e2e-sessions.mjs`: open the Logs page, see the session's
  `workspace.commit` line labelled with its turn, follow "Calls" from a
  checkpoint, Reset with confirm.

## 10. Open points

- The working tree currently moves Projects out of the LayerFS group
  (uncommitted edits to `src/client/index.tsx` and `src/client/projects/`),
  leaving Storage as its child; Logs joins it.
- Whether the page should default to this machine's DSH calls only
  (`by` prefix `dsh_`) when the native log also holds other clients.
