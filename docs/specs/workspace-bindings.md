# Workspace bindings: recording where a session's work runs

Status: **implemented** (2026-11-30), except the Workspace tab itself (a later
step) and the open points in §10. Code: `src/shared/bindings.ts` (event and
target shapes, the folds), `src/host/session-persistence.ts` (`bindings.jsonl`),
`src/host/sessions/service.ts` (host events), `src/host/sessions/index.ts`
(events from agent receipts), `src/host/layerfs/tracing.ts` (receipt `target`),
`src/host/sessions/store.ts` (the `bindings` stream), `src/host/logs/` (project
places) and `src/client/views/model.ts` (`buildSandboxMap`, `workspacesAt`).
Tests: `test/workspace-bindings.test.mjs`, plus `project-persistence`,
`views-model`, `logs-project` and `tracing`. It extends the receipts of
`layerfs-logs.md` §4–§5a and the binding of `project-session-sandbox-mapping.md`
for records layout 4 (`sandbox-list-reads.md`, "Records layout 4"): a Sandbox is
bound to no project, and a Workspace mounts on a Sandbox, on a machine
directly, or on this computer (host mode, `workspace mount --host`). Its first
reader is the conversation's Workspace tab, which replaces the Sandbox tab
(`conversation-views.md` §5).

## 1. Problem

The host records every LayerFS call a project session makes. It does not
record **where** each call ran, and it does not keep a history of the session's
Workspaces:

1. **The binding is one snapshot.** `Binding` (`src/host/sessions/state.ts:21`,
   in `<state>/sessions/state.json`) and the sidecar `layerfs/binding.json`
   hold the session's current project, branch, Sandbox, Workspace and machine.
   A remount, a restore (`.rN`), a close, or a Workspace an agent mounts for
   itself overwrites the snapshot or never reaches it.
2. **A receipt names no target.** `Invocation` (`src/host/layerfs/tracing.ts`)
   keeps `argv`, `outcome` and `versions`. `TraceIdentity.workspace` checks a
   `workspace.commit` target (`tracing.ts:206`, `:413`) and is then dropped.
   Views take the target from `argv`, which is redacted, cut at 32 words, and
   names Workspaces by handle (`<sandbox>:<name>`). A handle is reused once its
   Sandbox is removed (`dsh-<id>:main` is the same text after every remount).
3. **A session's Sandboxes are found by scanning for a project.**
   `logs/source.ts` (around line 226) collects a session's Sandboxes from
   `sandbox create <project> <name>` lines. Under layout 4, `sandbox create`
   names no project, so this misses them. It also knows nothing of host or
   machine mounts.
4. **The Sandbox map guesses.** `buildSandboxMap` (`src/client/views/model.ts:319`)
   rebuilds Sandboxes and Workspaces from the binding plus call lines, and reads
   a project's live Sandbox list for the present moment. A replay of an old
   session cannot tell where a Workspace was mounted once that Sandbox is gone.

## 2. What exists today (kept)

```text
DSH tool call (bash)
  env per tool call (src/host/sessions/index.ts:330):
    DSH_LAYERFS_TRACE_CONTEXT {origin:'tool', sessionId, project, workspace, turn, toolCallId, scope}
    DSH_LAYERFS_WS, DSH_LAYERFS_PROJECT, DSH_LAYERFS_BRANCH
  └─ `layerfs …` → <state>/bin/layerfs (bash wrapper, tracing.ts nativeWrapper)
       LAYERFS_LOGS_TAG = dsh:<sessionId>:<scope>.<random>        one receipt id per call
       stdout/stderr/exit teed to <state>/trace/outputs/raw/<tag>.*
  └─ LayerFS writes its call log line with the tag (home log)
  └─ host receipt: from the answer (SDK path, traceInvocation) or the tagged line (receiptFromLine)
       → <session>/layerfs/calls.jsonl (append-only, O_APPEND, no fsync per line)
Host work (checkpoints, the session's own mount, forks)
  └─ withTraceContext({origin:'host', …}) → the same receipt path
```

`scope = sha256(sessionId, toolCallId)[:8]`, so a receipt id names its tool
call. A checkpoint keeps `receipt` (`layerfs-logs.md` §5). Nothing here
changes: this spec adds two records next to it.

## 3. The model

| Thing | Identity | Recorded as |
|---|---|---|
| Session | DSH session id | the native log; `binding.json` annotations |
| Trace | receipt id (`<scope>.<random>`), one per LayerFS call | a `calls.jsonl` line |
| Workspace | LayerFS Workspace id where an answer gives one; the handle `<sandbox>:<name>` as its label | a `mount` event (§4) |
| Place | `{kind: host \| machine \| sandbox, machine, sandbox?, sandboxId?}` | inside every `mount` event |
| LayerFS op | the call (`family.call`), with its receipt | a receipt, now with `target` (§5) |

Links:

- **session → Workspaces:** N, through `mount` events, over time. The session's
  own Workspace (dsh's checkpoint Workspace) is marked `own: true`.
- **Workspace → place:** 1 per mount. A remount is a new `mount` event.
- **LayerFS op → Workspace and place:** the receipt's `target`, filled when the
  receipt is written and never recomputed.
- **binding event → LayerFS op:** the event's `receipt` (the call that made it).
- **subagent:** events and receipts carry the subagent's own session id (as
  receipts do today). A `shared` binding records `via: <parent>`, so a
  subagent working in its parent's Workspace adds no `mount` of its own.

## 4. Binding events: `layerfs/bindings.jsonl`

A new sidecar file beside `binding.json` and `calls.jsonl`, written only by the
host, append-only, with the same write discipline as `calls.jsonl` (one
`writeSync` per line on an `a+` descriptor, no fsync per line). It holds a
handful of lines per session, so it needs no compaction; a cap of 10 000 lines
drops the oldest behind a marker, as `calls.jsonl` does.

```ts
interface BindingEvent {
  v: 1
  id: string                 // event id; for an event made from a receipt, `r:<receiptId>` (idempotent rebuilds)
  at: number                 // ms since the epoch (the call's start when made from a receipt)
  sessionId: string
  kind: 'bind' | 'mount' | 'unmount' | 'fork' | 'rebind' | 'close'
  by: { origin: 'host' | 'tool' | 'user', turn?: number, toolCallId?: string }
  receipt?: string           // the LayerFS call that made it; absent for host decisions without a call (bind, close)
  outcome?: 'ok' | 'refused' // events record successes; a refused mount is recorded only when it changed the binding (below)
  code?: string
  project?: string           // <store>/<name>
  branch?: string
  base?: string | null       // the Commit (or Layer) a mount started from: the answer's `commit` / `base_layer`
  workspace?: { handle: string, id?: string, name: string, path?: string }   // path only on host and machine mounts
  place?: { kind: 'host' | 'machine' | 'sandbox', machine?: string, sandbox?: string, sandboxId?: string }   // machine absent only when LayerFS no longer knew the Sandbox when the host asked
  from?: { branch: string, commit: string | null }   // fork: what it forked
  reason?: 'idle' | 'user' | 'project-close' | 'restore' | 'remount' | 'failed' | 'sandbox-gone'   // unmount, close
  own?: true                 // dsh's own session Workspace
  via?: string               // a shared binding: the parent session
}
```

**Kinds and their writers.**

| Kind | When | Writer |
|---|---|---|
| `bind` | a session binds to a project and branch (first activation, a new session from a checkpoint, an import) | `SessionService` where `Binding.state` becomes `bound` |
| `mount` | any successful `workspace.mount` made in the session's trace context: the host's own mount (`service.ts` `mount()`, ~line 741), a Mount from the session's own views, or an agent's `layerfs workspace mount` | host: after the call; agent: from the receipt (below) |
| `unmount` | a successful `workspace.unmount`; also the host's remount path (`service.ts` ~line 740) and close | as `mount` |
| `fork` | `branch.fork` in the session (`forkAt`, `branchAt`, or an agent's own fork) | as `mount` |
| `rebind` | a restore moves the session to a new Branch generation (`restores`) | `SessionService` restore |
| `close` | the session closes (idle, user, project close); after its last `unmount` | `SessionService.close()` (~line 1407) |

**Agent calls.** An agent's `workspace mount|unmount` and `branch fork` reach
the host only as tagged call log lines. When `receiptFromLine` (or the SDK
path's `traceInvocation`) writes a successful receipt for one of them, the host
also appends the matching event with `id: r:<receiptId>`. A rebuild from the
log runs the same code, and the id makes it a no-op the second time. The place
and Workspace come from the call's stored answer when kept
(`trace/outputs/raw/<tag>.out`); otherwise from its argv (`--host`,
`--sandbox S`, `--path`), with `workspace.id` left out.

**Place.** `--host` (or a mount into the built-in `host` environment):
`{kind: 'host', machine: <host machine>, sandbox: 'host'}`. `--sandbox S`:
`{kind: 'sandbox', machine: S's machine, sandbox: S}`, where the machine comes
from a kept `sandbox get S --detail` read (`KEPT_READS`) when the event is made;
a Sandbox already gone by then leaves `machine` out. The pinned 2.0 build gives
a Sandbox no id (`sandbox get|list --detail` have no id field), so `sandboxId`
is never written. A mount straight onto a machine: `{kind: 'machine', machine}`
is not written (open point 1).

**Ids.** `workspace.id` is LayerFS's own Workspace id: the `workspace mount
--detail` answer's `id`, the same value as `sandbox get --detail`
`workspaces[].id` (the client's `wsId`; checked on a dev home, 2.0.0-aaf1f5319c68).
An agent's mount without `--detail`, or whose answer was not kept, has none. Readers join on ids when present, and on handle plus time
otherwise (the latest `mount` of that handle at or before the call).

**The snapshot stays.** `Binding` and `binding.json` remain the current view
that the hot paths read (prompt, shell env, checkpoints). They must equal the
fold of the session's events for its own Workspace; a test checks this (§9).
Nothing reads the events to run the session.

**As built.** Host events have ids `h:<random>`. `bind` is written when a
project binding becomes bound (after its first mount; again on a re-activation
after a close or interrupt) and, for a subagent's shared binding, with `via` and
the parent's Workspace handle. The own mount, the remount's `unmount`
(`reason: 'remount'`), the restore and branch `unmount` (`reason: 'restore'`), the
close's `unmount` (the `sandbox remove`, `reason` idle/user/project-close) and
every fork carry the receipt of the traced call that made them; to get one, the
host's own mount, unmount and the close's `sandbox remove` now run in the
session's trace context (they were untraced in restore, branch and close). A
broken or missing Sandbox that is made again first records `unmount` with
`reason: 'sandbox-gone'` while the events still have its Workspace mounted.
Interrupts drop the handles without an event, so the fold equals `Binding`
across the transitions §9 names, not across an interrupt. Agent events are made
in the tool context's `record` (`sessions/index.ts`), which sees both the
receipts rebuilt from tagged lines and SDK receipts, and are written before the
receipt so its target finds the mount. An agent's shell runs under DSH's command
sandbox, which refused `sandbox create` and `workspace mount --host` on the dev
host ("Operation not permitted"); its `branch fork` produced its `r:` event.

**Refusals.** A refused mount or fork changes nothing and is only a receipt.
The exception is a refusal that changes the binding (`state: 'failed'`, e.g.
"Mounting the project files failed", `service.ts` ~line 1200), which adds an
`unmount` with `reason: 'failed'`, `outcome: 'refused'` and the code.

## 5. Receipt target

`Invocation` gains one optional field, written once with the receipt:

```ts
target?: {
  workspace?: string          // handle, as called
  workspaceId?: string
  place?: BindingEvent['place']
  project?: string
  branch?: string
}
```

- **Workspace calls** (`workspace.*`, `file.*` on a Workspace): the handle from
  the call (argv word 3), else `DSH_LAYERFS_WS` from the trace context. The
  rest comes from the session's latest `mount` of that handle at or before the
  call's `at`.
- **Sandbox calls** (`sandbox.*`): `place` only.
- **Project and Branch calls** (`branch.*`, `project.*`): `project` and
  `branch` only.
- **Unknown:** left out, never guessed. Views show "where: not recorded".

As built: the words part is filled in `tracing.ts` (`callTarget`, both writers;
`file.*` and `commit.*` name a project and Branch in 2.0, so they are treated as
Branch calls), and the persistence row completes it when it records the receipt
(`completeTarget`): the Workspace id, place, project and Branch from the latest
mount of the handle at or before `at` (a call log line is dated to the second,
so a second-aligned `at` matches mounts within that second), from the session's
events plus, for a shared binding, its parent's. A `workspace.mount` receipt
never takes an earlier mount's id, only its Sandbox's machine. The host's own
receipts get their Sandbox's machine from the binding being mounted.

The target is part of the receipt's ~2 KiB bound (about 200 bytes) and travels
with it through the session store.

## 6. Readers

| Reader | Today | With this spec |
|---|---|---|
| Workspace tab map (`buildSandboxMap`) | binding + argv + a live Sandbox list | the fold of `bindings.jsonl` at the replay clock; calls attach by `target` |
| "Following" panel | calls on one Sandbox | one Workspace's events and calls, in time order, each with who did it |
| Logs page session filter (`logs/source.ts` `projectCalls`) | `sandbox create <project>` scan | the session's places and handles from its events; without events, the layout-3 `sandbox create <project>` scan plus each scanned layout-4 `workspace mount <project> … --sandbox S\|--host --name N`, counting `S:N` until its `workspace unmount` (never the whole shared Sandbox) |
| Checkpoint "Calls" | tag prefix (unchanged) | unchanged; a checkpoint row also shows its Workspace's place |
| Machines / Sandbox pages, "This chat" marks | the binding's one Sandbox | `mount` events not yet unmounted, so several Workspaces in several places |

As built: the Logs reader is `logs.project` (`projectCalls`, the project's
calls on the project page): it adds the own Sandboxes and every Workspace handle
with its mount window from the events of the project's sessions on this host,
and keeps the `sandbox create <project>` scan for sessions without events. The
map reads `session.state`'s new `bindings` (the root's events and its shared
subagents', oldest first) and each call label's `target`; `buildSandboxMap`
only sets each Workspace's place, Sandbox machine and Workspace id, keeps still
mounted ones on the map, and attaches a call whose words lost its handle by its
`target`. Its layout, travel and animation are unchanged. `workspacesAt(model,
wallMs)` answers each Workspace's place and whether it was mounted at a replay
moment, for the Workspace tab to come.

## 7. Portability and compatibility

- **Session store.** Archive version 3 already keeps the native log, the
  sidecar without receipts, and the receipts as streams
  (`src/host/sessions/store.ts:259`, `streams: { log, invocations }`).
  `bindings.jsonl` becomes a third stream, `bindings`, mirrored and imported
  the same way. An imported session's events keep their ids. Machine-local
  paths in `workspace.path` are replaced with `<local path>` on export
  (`portableArgv` rules).
- **Older sessions** have no `bindings.jsonl` and no `target`. Readers fall back
  to today's argv rules. A one-time backfill is not planned: it would be a guess
  written down as a record.
- **Layout-3 Sandboxes** (an earlier build's, `legacy: true`) record
  `place.kind: 'sandbox'` as usual, plus the project that layout 3 bound them to.
- **Persistence rules.** Additive files only (AGENTS.md): no DSH log is
  rewritten, and `bindings.jsonl` sits beside `calls.jsonl` under
  `<state>/sessions/store/<…>/layerfs/`.

## 8. Coverage

Calls outside the managed entry points stay unrecorded, as today. This spec
narrows the gaps:

1. **SDK path.** Checked: `agent-sdk.ts` tags each call from
   `DSH_LAYERFS_TRACE_CONTEXT` (`log_tag`) and keeps its answer in
   `trace/outputs/`, so an agent's SDK mount reaches the host as a tagged line
   with a kept answer and produces its receipt and event like a CLI call.
2. **Wrapper context.** The trace context already carries `workspace`. The
   wrapper needs no change; `target` is filled on the host.
3. **Direct binary.** An agent that runs the pinned `layerfs` by path bypasses
   the wrapper. The prompt keeps naming `$DSH_LAYERFS_CLI` only. Detection is
   out of scope.
4. **LayerFS (optional).** If LayerFS's call log line carried the resolved
   Workspace id and Sandbox id, a receipt rebuilt from the log would get
   `workspaceId` and `sandboxId` without a kept answer. That is a change to
   `layerfs_v2_0_0` and needs the user's go-ahead (AGENTS.md treats
   `../layerfs` as read-only).

## 9. Tests

- `test/workspace-bindings.test.mjs` (unit):
  - each writer appends the right event;
  - an event made from a receipt is idempotent across a log rebuild;
  - folding the events equals `Binding` for the session's own Workspace through
    bind → mount → remount → restore → close;
  - `target` comes from argv, from the trace context's Workspace, and from the
    latest `mount` before `at`;
  - a refused mount adds no event, except the binding-failing one.
- `test/session-store-*`: the `bindings` stream round-trips through mirror and
  import, with paths made portable.
- The map model (`src/client/views/model.ts` tests): a replay at a time between
  a mount and its unmount draws the Workspace on its place; after the Sandbox
  is gone it still draws it, dashed.
- `test/e2e-sessions.mjs` (fake-llm): a project session plus an agent-mounted
  fork on the host and in a Sandbox; the Workspace tab shows both places. Not
  added: the Workspace tab does not exist yet, and the fake model's bash runs
  under DSH's command sandbox, which refuses an agent's `sandbox create` and
  `--host` mount. The existing e2e covers the host events (bind, mount, restore,
  branch) and receipt targets.

## 10. Open points

1. **A mount straight onto a machine.** Still open. The pinned CLI
   (2.0.0-aaf1f5319c68) has `workspace mount <project> <branch> [--sandbox S]
   [--host] [--path P] [--name N] [--writeback]` and no `--machine`: `--host`
   is this computer (`host:<name>`), anything else needs a Sandbox. No event
   writes `place.kind: 'machine'`; the readers accept it.
2. **Workspace id in the mount answer.** Settled: `workspace mount --detail`
   answers `id` (with `outcome, branch, commit, base_layer, root, namespace`),
   equal to `sandbox get --detail` `workspaces[].id`. The host mounts with
   `--detail` and records it; no extra read. A Sandbox has no id in 2.0, so
   `sandboxId` stays unwritten.
3. **User mounts from the Machines and Sandbox pages.** They are not in a
   session's trace context and add no session events. A Mount started from the
   session's Workspace tab runs in its trace context (`origin: 'user'`) and
   does.
4. **Reads.** Successful reads stay aggregated (`aggregate`). They get no
   `target`, so the tab can't say which Workspace an agent only read.
