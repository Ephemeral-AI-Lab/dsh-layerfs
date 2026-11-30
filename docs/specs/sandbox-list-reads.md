# Sandbox list reads: activity and space

Status (2026-11-29): implemented. Two host reads behind the shared Sandbox list
(`SandboxList`, on Home's Sandboxes tab and a machine's Sandboxes tab), its Peek
panel and the machine strip, plus three additive fields on existing answers.
Nothing here starts a machine or writes to LayerFS, and no existing field changed.

## What the list needs that `GET /api/machines` does not have

`GET /api/machines` lists each Sandbox from `sandbox list` and each machine's free
disk from `machine get --with live`. The list also shows, per row, what is running
in each Workspace, how many files are uncommitted, and how much disk the Sandbox
takes. Those come from per-Sandbox reads (`sandbox get --detail`,
`workspace status --detail`) and the per-machine space read
(`machine stats --with space`), so they are separate routes the page asks for only
the rows on screen.

## Routes

### `GET /api/sandbox-activity?names=a,b[&rid=]`

Each named Sandbox's running commands and, while it runs, each Workspace's
uncommitted file count.

- **Names.** `?names=a,b` or `?sandboxes=a,b` (comma lists), or repeated
  `?sandbox=a&sandbox=b` / `?name=a`; all forms combine. Names are trimmed and
  deduplicated. No name answers `[]` with no CLI call. More than 50
  (`ACTIVITY_LIMIT`) is refused `400 InvalidInput` (`at most 50 Sandboxes at once`):
  the page asks for the rows it can see.
- **Calls.** One `sandbox get <name> --detail` per Sandbox. When its `state` is
  `ready`, one `workspace status <sandbox>:<ws> --detail` per Workspace. Every call
  goes through one host-wide queue of 4 CLI processes (`ACTIVITY_CONCURRENCY`),
  shared by all requests, so a page full of rows cannot crowd out agent work.
  Both reads are in `KEPT_READS` for 2 s.
- **Cancel.** `rid` names the request like the inspect reads (`machines.reads`):
  a new request with the same `rid`, the `inspect.cancel { rid }` op, or the HTTP
  request closing aborts it. Queued calls are dropped at once, and running ones
  are killed (`sandbox.get` and `workspace.status` take the SDK `signal`, as
  inspect calls do). An aborted request is refused `Cancelled` (`The read was
  dropped: nobody waits for its answer`).
- **Answer.** One entry per name, in the order asked:

  ```
  [{
    name: string,
    state?: string | null,             // sandbox get's state; absent when the read was refused
    workspaces: null | [{              // null: stopped, unreadable, or LayerFS listed none
      name: string,                    // the Workspace name (the part after `<sandbox>:`)
      ws?: string,                     // the full handle `<sandbox>:<ws>`
      branch?: string,
      running: null | [{ program: string | null, started: number }],   // oldest first; null when LayerFS listed neither `commands` nor `running`
      changes: null | { files: number },  // workspace status's `changes_count` (else `changes.length`); null when not ready or not read
    }],
    error?: { code, message, detail?, fix? },   // this Sandbox's refusal; the others still answer
  }]
  ```

  A refused `sandbox get` answers that entry with `workspaces: null` and its
  `error`; a refused `workspace status` leaves that Workspace's `changes` null.
  Neither fails the request.

### `GET /api/machines/:id/sandbox-space[?fresh=1]`

Each Sandbox's disk bytes and overlay count on one machine.

- **Source.** The same `machine stats --with space` read as
  `GET /api/machines/:id/space`, and its answer kept a minute per machine
  (`SPACE_KEEP_MS`); `?fresh=1` reads now. Refused `501 Unsupported` while the
  pinned CLI has no space section.
- **Only ready machines are asked.** The state comes from the kept
  `GET /api/machines` view while it is fresh, else from `machine list --detail`.
  An unknown machine is `404 NotFound`. A machine that is not `ready` is never
  asked and answers `unread` instead of zeros.
- **Answer.**

  ```
  { machine, observedAt: number | null,
    sandboxes: [{ name, bytes: number | null, overlays: number | null, reason?: string }],
    stale?: false | { at: number | null, code: string, message: string } }   // a refusal after an earlier answer
  | { machine, unread: string,                                               // nothing to show
      stale?: { at, code, message } }
  ```

  `unread` is `machine_stopped`, or `machine_<state>` for another non-ready state;
  when the read itself was refused with no earlier answer, it names the refusal
  (`unavailable`, `busy`, `timeout`, else the code in snake case).

## Fields added to existing answers

- **`sandboxOf`** (each Sandbox in `GET /api/machines`'s `sandboxes`)
  gains `branches: string[] | null`: the distinct Branches of its Workspaces,
  sorted; null when LayerFS listed no Workspaces. `workspaces` stays the count.
- **`machineLive`** (each machine's entry in the view's `live`) gains
  `totalDisk` (bytes, from `machine get --with live`'s `disk_total_bytes`), present
  only when LayerFS answered it. For a `ready` machine the view fills a missing
  `totalDisk` or `freeDisk` from the kept space answer or the sampler's newest
  `machine stats`, so the strip can draw the space bar without its own read.
- **Sandbox create** takes `mount` (see
  [sandbox-images.md › Sandbox create](sandbox-images.md#sandbox-create)).

## Client

| View | Read | Key / refresh |
|---|---|---|
| Sandbox list rows, Peek (**Activity**, uncommitted) | `GET /api/sandbox-activity?names=…&rid=` for the rows on screen (running ones only, at most 50) | `useQuery(..., [names], { cache: 'sandbox-activity:'+key, refresh: [tick] })`; a changed row set cancels the old `rid` |
| Sandbox list **Space**, machine strip | `GET /api/machines/:id/sandbox-space` per machine shown | `useQuery(..., [machine, state], { cache: 'sandbox-space:'+machine, refresh: [tick] })` |
| Peek and Delete Sandbox branches, Sandbox Overview | `branches` from `GET /api/machines` | the machines view |
| Machine strip and Overview space bar | `live.totalDisk`, `live.freeDisk` | the machines view |

Source: `src/host/routes/projects.ts` (`sandboxActivity`), `src/host/routes/machines.ts`
(`sandboxSpace`, `sandboxOf`, `machineLive`, `withLive`), `src/host/routes/router.ts`,
`src/host/layerfs/cli.ts` (`KEPT_READS`, `ABORTABLE_READS`), `src/client/machines/Sandboxes.tsx`,
`SandboxList.tsx`, `SandboxPeek.tsx`, `MachineStrip.tsx`.
