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

## Records layout 4: Sandboxes bound to no project

Status (2026-11-30): implemented against LayerFS `layerfs_v2_0_0` b09f95fb51.
A Sandbox is an environment on a machine; `workspace mount <project> <branch>
--sandbox S` names the project, and the first mount from a Store starts that
Store's daemon in it (one daemon per Store). The host reads it as follows (the
call shape is picked by `cliFeatures().sandboxEnvironments`: `workspace mount`
takes `sandbox` and `sandbox create` names no project; an earlier CLI keeps the
old calls).

| Field | Where | From |
|---|---|---|
| `stores: string[]` | `sandboxOf`, `sandboxInfo` (list and get) | `sandbox list`/`get` `stores`: the Stores its daemons serve |
| `projects: string[]` | `sandboxOf`, `sandboxInfo` | the Workspaces' projects: one `workspace list --detail` (kept 5 s, `KEPT_READS`), read only when a row lists a Workspace; list and get rows name none |
| `workspaces[].project` | `sandboxInfo` (`GET /api/sandboxes/:name`) | `workspace list --sandbox S --detail` |
| `daemons[]` | `sandboxInfo` (get only) | `sandbox get --detail` `daemons`: `{ store, workspaces (K), started, mounted, ended, message }` |
| `legacy: true` | `sandboxOf`, `sandboxInfo` | an earlier build's Sandbox (records layout 3, below) |
| `project` | both | only a layout-3 Sandbox's one project; null otherwise |

**Layout-3 Sandboxes.** LayerFS never runs or migrates a Sandbox an earlier
build recorded. `sandbox list` and `sandbox get` still answer it as `ready`,
with `stores: []` and `daemons: []`, while its Workspace records remain; every
call that would run it (mount, exec, status, commit) is refused `Unsupported`
("created by an earlier build", fix `layerfs sandbox remove <name>`), and
`sandbox remove` forgets its records (a daemon it left is not signalled). A
layout-4 Sandbox with a Workspace always records the daemon serving it, so the
host marks a row `legacy` when it lists Workspaces (or has Workspace records)
and serves no Store, or when a refusal says so (`legacySandbox`,
`src/host/layerfs/sandbox-records.ts`); never from its name. The Sandbox page
shows "From an earlier LayerFS" with Remove as its one fix, the list row tags
it, a project session refuses to run in it (nothing removes it unasked), and
closing a session's layout-3 Sandbox falls through to removing its records
since nothing can be saved from it.

**Who is affected by `--project`.** `sandbox list --project P` lists every
Sandbox running a daemon of P's Store, other projects' included. A project's
Sandboxes tab shows those rows with their Stores and projects; removing a
project's session Sandboxes (`closeProject`) removes only `dsh-` Sandboxes
whose Workspaces all come from that project.

**Creates.** `POST /api/sandboxes { name, machine?, image?, workspaces?, start?,
background? }` makes an environment (K, `workspaces`, 1 to 256, default the
machine's, else 16). A project's `POST /api/projects/:key/sandboxes { …, mount }`
("Continue in a new Sandbox") places it on the machine the project's Sandboxes
run on (a SQLite Store's machine; a PostgreSQL one's by placement), creates it,
then mounts `mount` from the project (job phase `mount`). `POST
/api/sandboxes/:name/workspaces { project, branch, fork?, name? }` names the
project.

### Host mode: the built-in `host` environment

LayerFS b09f95fb51 also mounts a Workspace straight on this host, with no
Sandbox: `workspace mount <project> <branch> --host [--path P]`, handle
`host:<name>`, at `<home>/sandbox/host/workspaces/<name>` unless `--path` names
an empty folder. `features.hostMode` is true when `workspace mount` takes `host`.

- `POST /api/sandboxes/host/workspaces` `{ project, branch, fork?, name?, path? }`
  (the ordinary mount route, Sandbox name `host`) sends `--host [--path P]`,
  never `--sandbox host`. `path` is absolute; `fork` forks the Branch from main
  first. Without `hostMode` it is refused 501 `Unsupported` and nothing runs.
  The answer is the CLI's `{ workspace: 'host:<name>', path }`.
- `sandbox list` names `host` once it holds a Workspace (its `stores`, its
  Workspaces; `--detail` rows name `machine`). Rows and `GET /api/sandboxes/host`
  carry `builtin: true` and the host machine (`sandbox get host` names no
  machine); its stats name no daemon, so no daemon is judged ended.
- It is never removed: `DELETE /api/sandboxes/host` is refused 400 (LayerFS
  refuses too) and the client offers no Delete for it; its Workspaces unmount.

## Client

| View | Read | Key / refresh |
|---|---|---|
| Sandbox list rows, Peek (**Activity**, uncommitted) | `GET /api/sandbox-activity?names=…&rid=` for the rows on screen (running ones only, at most 50) | `useQuery(..., [names], { cache: 'sandbox-activity:'+key, refresh: [tick] })`; a changed row set cancels the old `rid` |
| Sandbox list **Space**, machine strip | `GET /api/machines/:id/sandbox-space` per machine shown | `useQuery(..., [machine, state], { cache: 'sandbox-space:'+machine, refresh: [tick] })` |
| Peek and Delete Sandbox branches, Sandbox Overview | `branches` from `GET /api/machines` | the machines view |
| Machine strip and Overview space bar | `live.totalDisk`, `live.freeDisk` | the machines view |

Source: `src/host/routes/projects.ts` (`sandboxActivity`), `src/host/routes/machines.ts`
(`sandboxSpace`, `sandboxOf`, `machineLive`, `withLive`), `src/host/routes/router.ts`,
`src/host/layerfs/cli.ts` (`KEPT_READS`, `ABORTABLE_READS`), `src/host/layerfs/sandbox-records.ts`, `src/client/machines/Sandboxes.tsx`,
`SandboxList.tsx`, `SandboxPeek.tsx`, `MachineStrip.tsx`.
