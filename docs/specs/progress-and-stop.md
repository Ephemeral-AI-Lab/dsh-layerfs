# A progress bar and Stop for every long operation

Status: built on Branch `progress-stop` (2026-12-13), base `restore-0.3.0`.
The tables in §3 say what LayerFS documents and, where it differs, what the
pinned CLI (LayerFS `75615173`) does: see §5 item 0.

Nine long operations already show a progress bar with a Stop beside it:
push, pull and move of a Store, back up, restore, compact, upgrade, Add project
and export. This spec gives the other eleven the same treatment, built the
same way. Nothing here is a new pattern: every rule below is one the nine
already follow (`src/host/routes/jobs.ts`, `src/host/routes/projects.ts`
Init jobs, `src/host/routes/project-exports.ts`, `src/client/storage/StopIcon.tsx`,
`src/client/storage/JobProgress.tsx`, `src/client/storage/InitProgress.tsx`,
`src/client/exports/Export.tsx`, `test/stop-everywhere.test.mjs`).

Why: creating a Lima machine sat on "启动系统" (boot) for two minutes with a
spinner, a greyed Cancel and "keep this dialog open". It was working, but
nothing said so, and nothing could stop it.

## 1. The rule

Every operation that can run longer than about two seconds shows, wherever it
is started and wherever its subject is listed:

1. **One progress bar**: 4 px; the measured share when LayerFS reports bytes
   or the steps are known; a sweep (the sliding band) while nothing is
   measurable; muted while stopping.
2. **The step in words**, the elapsed time, and for bytes the speed and time
   left (`useRate`, `useSecond` in `JobProgress.tsx`).
3. **A Stop beside the bar** (`StopIcon`): ready while LayerFS can still stop
   the call; greyed with the reason as its tip past the point of no return;
   "Stopping…" once asked, until the job ends.
4. **The outcome**: done, stopped ("Stopped. Nothing changed."), failed (the
   refusal and its fix), or unknown (inspect the state). Ended jobs stay listed
   as Add project's do (`ENDED_SHOW_MS`, stopped and failed until dismissed).
5. **The job belongs to the host**, not to the page or dialog: closing a dialog
   never stops or loses a job, and every view of its subject shows the same job.
   A Stop from any view stops it for all of them.

The nav chip (`Nav.tsx`) lists every running job with its bar and Stop, as it
does now for Store jobs, Add project and exports.

## 2. The pattern to reuse

### Host

A job table per kind, like Init jobs (`Projects.inits`) and Sandbox creations
(`sandbox-creates.ts`):

| Field | Meaning |
|---|---|
| `id`, `kind`, subject (`name`, `machine`, …), `input` | what runs; `input` re-sent is Retry |
| `step` (`queued`, then LayerFS's phases, then `done`/`stopped`/`failed`) | where it is |
| `phases: { phase, at }[]` | step times and the bar's weights |
| `progress: { phase, done, total }` | bytes, only in phases that report them |
| `waiting: JobWait \| null` | queued behind its lane or its Store (`on_wait`) |
| `stopping` | a Stop was asked |
| `rev` | update counter; a page keeps the higher copy |
| `outcome: succeeded \| stopped \| failed \| unknown`, `error` | the end |

Each job runs its CLI call with the existing hooks
(`JobHooks { on_spawn, on_wait, wait_signal }`, `on_progress`): `on_spawn`
records the pid; `on_wait` sets `waiting`; a phase change is an event at once,
byte updates at most every 500 ms (`INIT_EVERY_MS`, `BYTES_EVERY_MS`).

**Stop** (`POST /api/<jobs>/:id/stop`), exactly as `stopInit`:

- ended: `409 Conflict`; past the point of no return: `409 Busy` with the
  reason (a `NO_STOP` list per kind, as `jobs.ts` `NO_STOP` and `INIT_NO_STOP`);
- still queued: abort `wait_signal`, so no process starts; it ends `stopped`;
- running: **one** SIGTERM to the CLI's process group; never a second (a second
  signal makes LayerFS exit 3, outcome unknown);
- spawned after the Stop was asked: `on_spawn` sends the SIGTERM.

**Outcome.** LayerFS's clean stop is exit 130 with `Stopped`,
`detail.committed: false`, `transport: refusal`: `stopped`, no error. `Unknown`
or a lost reply: `unknown` (the view reads the machine or Sandbox again). Any
other refusal: `failed`.

### Client

- **One bar component.** There are two copies now: `Export.tsx` `Bar` and
  the `.bar` rules `JobProgress`/`InitProgress` use (`Storage.module.css`, the
  sweep at line ~313). Step 1 of the work moves them into
  `src/client/ui/ProgressBar.tsx` (`percent: number | null`, `muted`,
  `label`) with no visible change, and the nine existing views use it. Every new
  view uses only that.
- `StopIcon` unchanged, for every new Stop. Rows keep `stopPropagation`.
- A job store per kind like `inits.ts` (list read once, then events move a
  job in place; dismissals in `localStorage`).
- Step weights: like `initPercent`, a phase with bytes fills its measured
  share; a phase without sweeps inside its share; the known step list gives
  "step 2 of 4" when nothing else is measurable.

## 3. The eleven operations

Phases and stop windows are LayerFS's (2.0 docs:
`docs/architecture/api/sdk/machine.md`, `sandbox.md`,
`docs/architecture/api/calls/errors-and-events.md` `Stopped`). The stoppable
calls LayerFS lists are `machine.create`, `machine.start`, `machine.stop`,
`machine.remove`, `machine.load_image`, `sandbox.create`, `sandbox.remove`.
Check each window against the pinned CLI before relying on it (see §5).

### A. LayerFS reports steps and stops cooperatively

| Operation | Phases (`--progress`) | Bytes | Stop works in | After a Stop |
|---|---|---|---|---|
| Create a machine (`machine.create`) | `bundle`, `boot` (heartbeats), `worker` | no | `queued`, `bundle` (pinned CLI: `queued` only) | nothing left: LayerFS removes the machine folder |
| Start a machine (`machine.start`) | (`engine`, the host launching Docker), `bundle`, `image`, `boot` (heartbeats), `worker` | no | `queued`, `engine`, `bundle`, `image` (pinned CLI: `queued`, `engine`) | the machine stays stopped |
| Stop a machine (`machine.stop`) | `check`, `stop` (heartbeats) | no | `queued`, `check` (pinned CLI: `queued`) | the machine keeps running |
| Remove a machine (`machine.remove`) | `check`, `delete` (heartbeats) | no | `queued`, `check` (pinned CLI: `queued`) | the machine stays; LayerFS records `last_op` stopped |
| Copy an image to a machine (`machine.load_image`) | `inspect`, `lock`, `export`, `send`, `unpack` | `send` | `queued` to `send` (pinned CLI: `queued`) | nothing copied; the next copy sweeps leftovers |
| Create a Sandbox (`sandbox.create`, the job in `sandbox-creates.ts`) | `queued`, `machine`, with an image `inspect`, `lock`, `export`, `send`, `unpack`; then `start`, `mount` | `send` (and `export`, `unpack` when reported) | until `start`, `unpack` included (LayerFS checks before `start`) (pinned CLI: `queued`, `machine`) | a record with `last_op` stopped; Retry re-sends `input` (LayerFS takes it over), Remove removes it |
| Remove a Sandbox (`sandbox.remove`) | with `--force` `cancel`; then `stop`, `delete` | no | `queued`, `cancel` (LayerFS: before `stop`) (pinned CLI: `queued`) | the Sandbox stays as it was |

As built: a running job is signalled only when the pinned CLI's call table
declares the call stoppable (`stoppable: true` on the entry or its `form`;
`signalStop` in `util.ts` CliFeatures). Otherwise its Stop works while the job
waits its turn (no process starts) and, once the CLI runs, is greyed: "This
LayerFS build can't stop it once it runs; it ends on its own." A Stop asked
in `machine` (a Sandbox create's machine start, itself a start job with its
own Stop) keeps `sandbox.create` from running. Sandbox remove is a job in
`sandbox-creates.ts` (`/api/sandbox-removes`, `sandbox-remove` events).

Words for the greyed Stop, one per case, for example:

- create or start in `boot`: "The VM is booting. LayerFS can't stop a boot;
  when it ends you can stop or remove the machine."
- `worker`: "Almost done: the worker is starting."
- remove in `delete`, stop in `stop`, load_image in `unpack`: "Past the point
  where it can stop."

Machine create, start, stop and remove become host jobs: a new
`src/host/routes/machine-jobs.ts` modelled on Init jobs, with
`GET /api/machine-jobs`, `POST /api/machine-jobs { kind, name, input }` (202 with
the job), `GET /api/machine-jobs/:id`, `POST /api/machine-jobs/:id/stop`,
`DELETE /api/machine-jobs/:id`, and `machine-job { job }` events. The current
synchronous routes in `machines.ts` (`create`, `start`, `stop`, `remove`) and
their `machine-progress` events stay until every caller uses the jobs, then go
(no compatibility code is kept after the move). `useStartups` and
`MachineProgress` read the job store instead of `machine-progress`.
`load_image` runs as the same kind of job (kind `load-image`). Sandbox create
keeps `sandbox-creates.ts` and gains the stop fields and route
(`POST /api/sandbox-creates/:id/stop`); Sandbox remove becomes a job there too
(or in `machine-jobs.ts`; one place, the implementer's choice, stated in the PR).

Where they show:

- **Add machine dialog**: the bar and Stop replace the spinner block; Cancel
  becomes **Close** and is never disabled; "keep this dialog open" goes. A
  closed dialog leaves the job in the machine list and the nav chip.
- **Machines list row and machine page header** (`Board.tsx`, `MachineDetail`):
  a running create, start, stop or remove shows its bar and Stop in the row's
  state cell and the header.
- **Images** (`MachineImages.tsx`): a copy's card shows its bar, bytes and Stop.
- **Sandbox lists** (`SandboxCards`, `SandboxList`, `HomeSandboxes`) and the
  New Sandbox dialog: the creation's row shows its bar and Stop; a removing
  row its bar and Stop.
- **Nav chip**: every running machine and Sandbox job.

### B. The host runs several calls in a row

| Operation | How it runs | Bar | Stop |
|---|---|---|---|
| Clean up a machine's images (`machine.prune` per image, `prune-images`) | the host calls `machine prune` once per image | images done of images chosen | between images: no further call starts; the one running finishes; the answer lists what went and what was kept |
| Clean up all unused (`machine prune --unused`) | one call | sweep | ready only while queued; else greyed: "One call that LayerFS can't stop; it ends on its own." |

### C. LayerFS reports nothing and cannot stop

`machine.update` (a built-in's settings), `store.connect`, `store.attach`,
`store.detach`, `backup.connect`.

- After one second still busy: the sweep bar, the step in words ("Checking the
  connection…", "Attaching…") and the elapsed time, in the dialog or row that
  started it.
- Stop: ready while the call waits in its lane (no process starts: abort
  `wait_signal`); once running, greyed with "LayerFS can't stop this check; it
  ends on its own." Never SIGTERM a call LayerFS does not list as stoppable.
- These calls stay synchronous requests; the waiting and abort use the hooks
  that already exist in `cli.ts`.

## 4. Tests

Follow `test/stop-everywhere.test.mjs` and `test/parallel-jobs.test.mjs`:

- Host, with the fake CLI: for each kind in §3A, a Stop in each stoppable phase
  ends `stopped` with no error; a Stop past it is `409 Busy` and the job ends
  `succeeded`; a Stop while queued never spawns a process; at most one SIGTERM
  per job; exit 3 ends `unknown`.
- Host: prune stops between images; the running one's answer is kept.
- Client: extend "every progress bar has its Stop" to the new views (Add
  machine dialog, machine row, machine header, Images card, Sandbox row, nav
  chip). `ProgressBar` is the only bar element (`role="progressbar"`) in
  `src/client`.
- Client: the Add machine dialog's Close is never disabled; closing it keeps the
  job.
- Live, on this computer: create a throwaway Lima machine (`stop-probe-<n>`),
  Stop in `bundle`, and check `layerfs machine list` has no record and
  `limactl list` no VM; create one again and check the Stop is greyed in `boot`;
  remove it after. Same for one Sandbox create on `docker`, stopped in `send`
  with an image, then Retry and Remove. Record what LayerFS left in the PR.

## 5. Open items for the owner

0. **The CLI does not stop these calls on a signal** (found in the live check,
   2026-12-13). LayerFS's `errors-and-events.md` lists all seven calls of §3A
   as stopped by the CLI's first SIGINT/SIGTERM, and the library has their
   checkpoints, but the CLI installs its signal handler only for the calls in
   `STOPPABLE` (`api/crates/layerfs-api/src/dispatch/run/call.rs`: store.move,
   store.compact, store.upgrade, backup.create, backup.restore, project.init,
   project.export) and the doctors, verifies and `backup.test_write`. A SIGTERM
   to `layerfs machine create stop-probe-1 lima --progress` 0.1 s into
   `bundle` ended the process by the signal: no answer, no call-log line; it
   left no machine record, folder or VM (`layerfs machine list`,
   `limactl list`). Same on LayerFS `main` today. The fix is a LayerFS change:
   add the seven calls to `STOPPABLE` and declare it in the call table
   (`stoppable: true`), so a client can tell; this plugin then signals them
   with no change of its own.

1. **Boot cannot be stopped.** LayerFS stops `machine.create` and
   `machine.start` only before `boot`, and boot is the slow step (two minutes
   for a first Lima boot). Making boot stoppable (stop the VM; for create,
   delete it) is a LayerFS change: an issue on `Ephemeral-AI-Lab/layerfs`, not
   part of this work.
2. **Windows to confirm** against a CLI that stops these calls (item 0):
   whether `sandbox.create` stops in `unpack` (the docs: a checkpoint before
   `start`; kept in `CREATE_STOP_WINDOWS`, `src/shared/sandbox-jobs.ts`), and
   that `sandbox.remove` stops in `cancel` and before `stop`. With the
   pinned CLI no running call can be signalled, so the live check could not
   settle them.
3. **Class C calls and prune** (§3B, §3C) are built as host calls
   (`src/host/routes/host-calls.ts`, `/api/host-calls`, `host-call` events):
   the client names the call (`call: 'c-…'`) in its request; Stop aborts the
   wait, never signals. Every caller sends its id (Branch `host-calls-wiring`,
   2026-12-13): a refusal's fix button runs `machine prune --unused` and
   `store attach` as host calls, its bar and Stop under the button
   (`FixRunner.callOf`, `fixCall(api, fix, call)`); the setup dialog's attach
   step shows them on its line. The setup flow had no detach step; its unused
   `attachMachines` and `detachMachine` helpers, which bypassed host calls,
   are gone. A refused attach from the fix button is now the fix's refusal
   (it read "done" before).
