# Every interaction and its LayerFS call

Each row is one thing you can do (or one thing a view reads to draw itself), the host
route or operation it calls, and the LayerFS CLI call(s) behind it. The page guides carry
the same calls in their tables; this is the whole list in one place.

- **Routes** are dsh-layerfs host routes (`GET /api/…`), served through the `http`
  operation. **ops** are named host operations (`session.projects`, `sessions.list`, …).
- **LayerFS calls** are `layerfs <family> <call>`. "(read)" marks reads a view makes to
  draw itself. ↻ means the Storage view is read again afterwards (`project list`,
  `store get` per PostgreSQL Store, `store list`). `—` means no LayerFS call: the answer comes from host memory,
  the host's own logs, or this browser.
- Several calls in a row run in that order. When the first is refused, the rest don't run.
- To see the calls a click actually ran, open [Logs](logs.md): every row there is one call,
  tagged with the session that made it.
- The full route table, generated from the host code, is [cli-routes.md](cli-routes.md).

## Home, nav bar and entry points

Pages: [Home](home.md) · [Entry points](entry-points.md)

| Interaction | Where | Host route or op | LayerFS call(s) |
|---|---|---|---|
| Home draws | `LayerFS › Home` | `GET /api/storage`, `GET /api/projects`, `GET /api/machines` | `project list`, `store list`, `store get` per PostgreSQL Store; `home get`, `machine get`, `machine list`, `sandbox list`, `workspace list --detail` (read) |
| Home checks (once, when the host has no answer yet) | Home › head card | `POST /api/doctor/runs` `{kind: home}` | `home doctor --detail --full --progress` |
| Head card **Refresh** | Home › head card | the Home reads and a doctor run | the reads above, then `home doctor --detail --full --progress` |
| **Settings**, **LayerFS unavailable** | Home › head card; ⋯ **More** elsewhere | ops `setup.status`, `runtime.status` | `home get` (+ `home init` if missing); `--version --json` |
| **Logs** | Home › head card; ⋯ **More** elsewhere | — (opens Logs) | — |
| Needs-you action (**Start**, **Retry**, a fix) | Home › head card | the action's own route | the action's own call |
| Jump to, crumb switcher, Back, Forward, page search | nav bar | — | — |
| **Add › New Store** | nav bar | `POST /api/stores` | `store create` |
| **Add › Connect a database** | nav bar | `POST /api/stores/postgresql` | `store connect` (password on stdin) |
| **Add › New machine** | nav bar | `POST /api/machines` | `home get`, `machine create` |
| **Add › New Sandbox** | nav bar | `POST /api/sandboxes` | `sandbox create` (see New Sandbox below) |
| Project rows (counts, size) | `Home › Projects` | `GET /api/stores/:id/projects`, `GET /api/projects/:key/size` | `branch get`, `project list`, `project stats` (read) |
| A row's **Activity** | `Home › Projects` | op `sessions.list {project}`; Workspaces from `GET /api/machines` | — (the bindings table); `sandbox list`, `workspace list --detail` (read) |
| Open a session line | a project's Sessions tab | op `sessions.open` | none if local; else `branch list`, `project export` |
| **New session** | a project page's header and Sessions tab | DSH's `uiWorkspace.startSession` with a draft (op `sessions.prepareScratch` when no workspace is on screen) | — (nothing is sent or bound until the agent's own call uses the project) |
| **⋯ › Export** | `Home › Projects` | `POST /api/project-exports` | `project export` (at a Commit, to a folder on this computer) |
| **⋯ › Delete project** | `Home › Projects` | `DELETE /api/projects/:key` | `project delete` |
| Store rows; a PostgreSQL row's reach | `Home › Stores` | `GET /api/storage`, `GET /api/stores/:id/stats` | `store get` (read) |
| Machines table | `Home › Machines` | `GET /api/machines`, `GET /api/metrics`, `GET /api/machines/:id/space` | `home get`, `machine get`, `machine list`, `sandbox list`, `store list`; sampler memory; `machine stats` |
| Row power **Start**, **Stop** → **Stop *machine*?** → **Stop** | `Home › Machines` | `POST /api/machines/:id/stop` / `start` | `machine stop` / `machine start` |
| **Diagnose this host** | `Home › Machines`, tab bar | `POST /api/doctor/runs` `{kind: home}` | `home doctor --detail --full --progress` |
| LayerFS sidebar row | DSH sidebar | — | — |
| Project picker (draws, switches) | a bound session's header | op `session.projects` | — (the bindings table) |
| Picker **Open project page** | a bound session's header | — (opens the Project page) | — |
| Project dialog: **Create** / **Import** | project dialog | `POST /api/project-sources/check`, `POST /api/stores`, `POST /api/projects`, `POST /api/machines/:id/stores` | `store create`, `project init`, `store move` |
| Project dialog: PostgreSQL **Connect** | project dialog | `POST /api/stores/postgresql`, then `POST /api/stores/:id/attach` | `store connect`, then `store attach --machine` when the machine picked is not attached |
| Project dialog reads | project dialog | `GET /api/storage`, `GET /api/platforms` | the Storage view; `home get` |
| Set up LayerFS: **Check** / **Check again** | Set up LayerFS | op `setup.status`, `GET /api/machines?fresh=1` | `home get`; `machine get`, `machine list` (read) |
| Runtime: **Use** / **Other build…** | Set up LayerFS › **Change…** | op `runtime.save` (saves the CLI path only) | `--version --json`, `help --json` |

## Stores

Pages: [Store](store.md)

| Interaction | Where | Host route or op | LayerFS call(s) |
|---|---|---|---|
| Open the Store page | `LayerFS › Home › Stores › <store>` | `GET /api/storage` | `project list`, `store list`, `store get` per PostgreSQL Store (read) |
| Head **Size**, **History**, Usage tab | `… › <store>` head, `› Usage` | `GET /api/stores/:id/stats` | `store get --with stats` (read) |
| Head place: Workspaces open | `… › <store>` head | `GET /api/machines` | `sandbox list` (read) |
| Projects tab, Usage's per-project saves | `… › <store> › Projects`, `› Usage` | `GET /api/stores/:id/projects` | `project list`, `project stats`, `branch get` (read) |
| Machine (Machines) tab: machines and their Sandboxes | `… › <store> › Machine` | `GET /api/machines` | `machine list`, `sandbox list` (read) |
| Machine tab **New Sandbox** | `… › <store> › Machine` | `POST /api/sandboxes` | `sandbox create` |
| Machine tab **Delete Sandbox…** | `… › <store> › Machine` | `DELETE /api/sandboxes/:id[?force=1]` | `sandbox remove` ↻ |
| Activity tab | `… › <store> › Activity` | op `logs.list` `{store}` | `home log` (read; writes on `<store>/` only) |
| **All in Logs** | `… › <store> › Activity` | — (opens Logs, filtered) | — |
| **Check integrity** | `… › <store>` head | `POST /api/doctor/runs` `{kind: store}` | `store doctor --detail --full --progress` |
| **Check connection** / **⋯ › Check** | `… › <store>` head | `GET /api/stores/:id/check` | `store doctor`, `store get` |
| **⋯ › Push to** → **Push** | `Home › Stores` row ⋯ (SQLite on this computer) | `POST /api/stores/:id/push` | `store move <s> <m>` (a job) |
| **⋯ › Pull to this computer** | `… › <store> ⋯` | `POST /api/stores/:id/pull` | `store get`, `store move <s> macos-host` |
| **⋯ › Move to…** → **Move** | `… › <store> ⋯` | `POST /api/stores/:id/move`, or `/push` from this computer | `store get`, `store move` (×2 through the host machine for a Store on a machine) |
| **⋯ › Compact** → **Compact** | `… › <store> ⋯` | `POST /api/stores/:id/compact` | `store get`, `store compact` |
| **⋯ › Upgrade** / **Upgrade** → **Upgrade** | `… › <store> ⋯`, the Outdated chip | `POST /api/stores/:id/upgrade` | `store get`, `store upgrade` |
| Upgrade card **Cancel** | the Store page, its machine's Stores tab | `POST /api/storage-jobs/:id/stop` | none (SIGTERM to the running `store upgrade`) |
| Upgrade card **Check** | after an unknown or interrupted upgrade | `POST /api/storage-jobs/:id/inspect` | `store get --with format` |
| **⋯ › Remove** → **Remove** | `… › <store> ⋯` | `DELETE /api/stores/:id?confirm=` | `store remove` ↻ |
| **⋯ › Disconnect** (PostgreSQL) | `… › <store> ⋯` | `POST /api/stores/:id/disconnect` | `store disconnect` ↻ |
| **Detach** | `… › <store> › Machines` | `POST /api/stores/:id/detach` `{machine}` | `store detach --machine` ↻ |
| **⋯ › Edit connection** → **Save and check** | `… › <store>`, a row's failure | `POST /api/stores/:id/connection` | `store connect`, then `store doctor` ↻ |
| **Attach machine** → **Attach and check** | `… › <store> › Machines`, ⋯ | `POST /api/stores/:id/attach` `{machines}` | `store attach --machine` per machine |
| **Attach Store** → **Attach and check** | machine › Stores › PostgreSQL | `POST /api/stores/:id/attach` `{machines: [m]}` per Store | `store attach --machine` |
| A fix line's **Attach** *machine* | `… › <store>`, a project or session refusal | `POST /api/stores/:id/attach` `{machines: [m]}` | `store attach --machine` |
| A fix line's **Edit connection…** | `… › <store>`, a project or session refusal | — (opens Edit connection) | — |
| A failure's **Start** / **Update…** | a Machines row, the attach picker | `POST /api/machines/:id/start`; the machine page | `machine start` |
| **Add project** → **Create project** | `… › <store>` head | `POST /api/projects`, `GET /api/project-inits/:id` | `project init` |
| **New Store** → **Create Store** | `Home › Stores`, nav bar Add | `POST /api/stores` (+ `POST /api/machines/:m/stores`) | `store create` ↻ (then `store get`, `store move` to place it) |
| **Start <machine>** in New Store or Push | dialogs | `POST /api/machines/:id/start` | `machine start` |
| **Connect a database** → **Connect** | `Home › Stores`, nav bar Add | `POST /api/stores/postgresql` | `store connect` ↻ (the check from this computer is the connect itself) |
| **Move a Store here** / **Add Store** → **Move here** | `Machines › <m> › Stores` | `POST /api/machines/:id/stores` | `store get`, `store move` (push, pull, or pull then push) |
| Job **Retry** / **Retry push** | job card | `POST /api/storage-jobs/:id/retry`, or the job's route again | the job's own calls |
| Job **Dismiss** | job card | — | — (this browser) |
| Needs-you **Start <machine>** | Store page notice, a Store row | `POST /api/machines/:id/start` | `machine start` |
| Home › Buckets (each bucket's files, listed once) | `Home › Buckets` | `GET /api/storage`, `GET /api/buckets/:id/files` | `home get --with tree`, `backup list --bucket --detail` |
| **Check** (a bucket) / Backups card **Check** | `Home › Buckets`, `… › <store>` | `GET /api/buckets/:id/files` | `backup list --bucket --detail` |
| **Connect bucket** / Add › **Connect a bucket** → **Connect bucket** | `Home › Buckets`, nav bar | `POST /api/buckets` | `backup connect --key-stdin` |
| Bucket ⋯ › **Disconnect** → **Disconnect** | `Home › Buckets` | `DELETE /api/buckets/:id` | `backup disconnect` |
| Backups card **Back up** / ⋯ › **Back up now** / Back up dialog **Back up to <bucket>** | `… › <store>` | `POST /api/stores/:id/backup` | `backup create --progress` (a job) |
| Backups card **Restore** → **Restore** | `… › <store>` | `POST /api/buckets/:id/restore` | `backup restore --progress` (a job) |
| Bucket page (listed once when never listed) / **Check** | `Home › Buckets › <bucket>` ([bucket.md](bucket.md)) | `GET /api/storage`, `GET /api/buckets/:id/files` | `home get --with tree`, `backup list --bucket --detail` |
| Bucket page **Back up** / a row's ⋯ › **Back up now** | `Home › Buckets › <bucket>` | `POST /api/stores/:id/backup` | `backup create --progress` (a job) |
| A row's ⋯ › **Restore as…** / Keep both › **Restore as a new Store** → **Restore** | `Home › Buckets › <bucket>`, `… › <store>` | `POST /api/buckets/:id/restore` (`{file, store}`, a new name) | `backup restore --progress` (a job) |
| **Keep both…** → **Back up to a new file** → Back up dialog | `Home › Buckets › <bucket>`, `… › <store>` | `POST /api/stores/:id/backup` (`--file <new>`) | `backup create --progress` (a job) |

## Projects

Pages: [Project](project.md)

| Interaction | Where | Host route or op | LayerFS call(s) |
|---|---|---|---|
| Open the project page (Files tab) | `LayerFS › Home › Stores › <store> › <project>` | `GET /api/projects/:id/branches` | `branch list`, `branch get main` (read) |
| Project line (size, commits) | project tab bar | `GET /api/projects/:id/storage`, `GET /api/projects/:id/size` | `project get`, `store get`; the size: `project list`, `branch get`, `project stats` (once per Commit), `store get` (read) |
| Sessions tab rows | `… › <project> › Sessions` | op `sessions.list {project}` | — (the bindings table) |
| A Sessions row | `… › Sessions` | op `sessions.open` | none if local; else `branch list`, `project export` |
| **New session** (header, Sessions tab) | project page | DSH's `uiWorkspace.startSession` with a draft (op `sessions.prepareScratch` when no workspace is on screen) | — (nothing is sent or bound until the agent's own call uses the project) |
| Open a folder | `… › <project> › Files` | `GET /api/projects/:id/fs` | `file list` (read); `branch get` only when no saved id is known yet |
| Open a file (Code), **Show more lines** | `… › Files` | `GET /api/projects/:id/file` | `file stat`, `file read` (read) |
| **Blame** | `… › Files › Blame` | `GET /api/projects/:id/file-query?kind=blame` (+ `kind=revisions`) | `file read`, `file blame`, `file history`, `commit get` per owner not yet named (read) |
| File **History**, **Include other branches**, **Load earlier versions** | `… › Files › History` | `GET /api/projects/:id/file-query?kind=revisions` | `file history`; with other branches also `file history --traversal branch` and `commit get` per version saved elsewhere (read) |
| A version's diff, **Compare with:** | `… › Files › History` | `GET /api/projects/:id/file-query?kind=compare` | `commit diff --path --with patch` (read); a non-text file also `file stat --at` each side (read) |
| Branch picker, **Load more branches** | `… › Files` | `GET /api/projects/:id/branches?pos=` | `branch list` (read) |
| Open the History tab, **Refresh** | `… › History` | `GET /api/projects/:id/history` (Branch list, then pages) | `branch list`, `branch get main`, `commit list` (read) |
| **Load all** (background read) | `… › History` | `GET /api/projects/:id/history?branch=&at=&wide=1` | `commit list` (read) |
| Side-Branch totals | `… › History` | `GET /api/projects/:id/history?…&count=1` | `commit list` wide pages (read; kept per head) |
| **Stop**, zoom, **Whole run**, fold a Branch family | `… › History` | — | — (view state) |
| Select a leaf, Layer or Branch tag | `… › History` | `GET /api/projects/:id/history?branch=&commit=` | `commit get`, `commit diff` paths only (read) |
| **View diff** | `… › History › Changes in <id>` | `…/history?commit=` + `GET /api/projects/:id/file-query?kind=compare` | `commit get`, `commit diff`, `commit diff --path --with patch` (read) |
| **Compare** / **Compare with…** then pick a version or a Branch tag | `… › History › Compare versions` | `GET /api/projects/:id/file-query?kind=branch-diff` then `kind=compare` | `commit diff` (read), `commit diff --path --with patch` (read) |
| **Open at this commit** / click a changed path | History → Files | `GET /api/projects/:id/fs`, `/file` at that version | `file list`, `file stat`, `file read` (read) |
| Branch finder › **Load more branches** | `… › History` | `GET /api/projects/:id/history?pos=` | `branch list` (read) |
| Workspaces tab (list) | `… › <project> › Workspaces` | `GET /api/projects/:id/sandboxes`, `GET /api/sandboxes/:id` | `sandbox list --project`, `workspace list` (read), `sandbox get` (read, host-kept) |
| Workspaces tab (transcripts) | `… › Workspaces` | op `logs.project` | — (the plugin's call log) |
| **+** **Mount a Workspace** → **Mount** / **Fork and mount** | `… › Workspaces` | (`POST /api/sandboxes`), `POST /api/sandboxes/:id/workspaces` | (`sandbox create`), `branch fork`, `workspace mount` |
| A place's **Delete Sandbox…** → **Delete** | `… › Workspaces`, a Sandbox's ⋯ | `DELETE /api/sandboxes/:id[?force=1]` | `sandbox remove` |
| The Workspace pane (terminal, Changes, Files, Commit, Unmount) | `… › Workspaces` | as on a machine's Workspaces tab (below) | as there |
| Stats tab, **Recount** | `… › <project> › Stats` | `GET /api/projects/:id/storage[?refresh=1]`, `GET /api/projects/:id/stats?branch=main` | `project get` (read, kept), `store get`; ledger: `branch list`, `commit list`; main's counts: `branch get`, `project stats` (once per Commit) (read) |
| **View Store usage** | `… › Stats` | — (opens the Store page's Usage tab) | — |
| **Refresh project** | Project tab bar | the shown tab's routes again | as that tab |
| **⋯ › Delete project** → **Delete** | Project tab bar | `DELETE /api/projects/:id` | `project delete` |

## Machines and Sandboxes

Pages: [Machine](machine.md) · [Sandbox](sandbox.md)

| Interaction | Where | Host route or op | LayerFS call(s) |
|---|---|---|---|
| Machine page, Machines board | `Home › Machines`, `… › <machine>` | `GET /api/machines` | `home get`, `machine list`, `machine get --with live`, `sandbox list`, `store list` (read) |
| **Check again** (fix panel) | machine notice, Add machine | `GET /api/machines?fresh=1` | the same reads, with platforms read fresh |
| Head resources, board Memory | machine head, board | `GET /api/metrics` | — (sampler memory; the sampler runs `machine stats` per machine every 15 s) |
| Board Disk, host **Usage** disk split | board, host Overview | `GET /api/machines/:id/space` | `machine stats --with space` (read, kept 1 min) |
| Disk space dialog, **Refresh** | the head's disk figure, host **Where it goes** | `GET /api/machines/:id/space[?fresh=1]` | `machine stats --with space` (read) |
| **⋯ › Diagnose**, **Run diagnostics** | machine ⋯, host Overview | `POST /api/doctor/runs` `{kind: machine}` | `machine doctor --detail --full --progress` |
| **Start** | machine head, board, menu | `POST /api/machines/:id/start` | `machine start` |
| **Stop** → **Stop *machine*?** → **Stop** | machine head, board, menu | `POST /api/machines/:id/stop` | `machine stop` |
| **Start with this build** (fix) | machine ⋯, board menu | `POST /api/machines/:id/restart` | `machine get`, `machine stop`, `machine start` |
| **Start with this build** (another LayerFS build on the machine) | `… › <machine> › Images` foot, machine ⋯ | `POST …/stop` then `POST …/start` | `machine stop`, `machine start` |
| **Force stop** → **Force stop** | machine ⋯ | `POST /api/machines/:id/stop` `{force}` | `machine stop --force` |
| **Update settings** → **Save** | machine ⋯ | `POST /api/machines/:id/update` | `machine update` |
| **View machine log** | machine ⋯ | `GET /api/machines/:id/log` | `machine log` (read) |
| **Remove machine** / **Remove** → **Remove** / **Remove everything** | machine ⋯, board menu | `DELETE /api/sandboxes/:s?force=1` ×n, `DELETE /api/stores/:s` ×n, `DELETE /api/machines/:id` | `sandbox remove --force`, `store remove`, `machine remove` |
| **New machine** → **Create** | `Home › Machines`, Add menu, host Machines tab | `POST /api/machines` | `home get`, `machine create` |
| **Inspect current state** | Add machine, after a failure | `GET /api/machines/:id/inspect` | `machine get` (read) |
| Workspaces tab: Sandboxes and their Workspaces | `… › <machine> › Workspaces` | `GET /api/machines`, `GET /api/sandboxes/:id` | `sandbox list` (read), `sandbox get` per Sandbox (read, every 15 s and after each change) |
| Mount a Workspace: projects, Branches | Mount a Workspace dialog | `GET /api/projects`, `GET /api/projects/:id/branches` | `project list`, `branch list`, `branch get` (read) |
| **Mount** / **Fork and mount** | Mount a Workspace dialog | `POST /api/sandboxes/:id/workspaces` | `workspace mount` (a new Branch: `sandbox get`, `branch fork` first) |
| New Sandbox: image list, Images tab | New Sandbox dialog, `… › Images` | `GET /api/machines/:id/sandbox-images` | `machine get`, `machine images --with docker`, `sandbox list` (read) |
| New Sandbox → **Create** / **Start and create** | New Sandbox dialog | `POST /api/sandboxes` `{background}` | (`machine start`), `sandbox create <name> --machine <m> [--image] [--workspaces]` |
| **Read Sandbox** | New Sandbox dialog, after an uncertain create | `GET /api/sandboxes/:id` | `sandbox get` (read) |
| **Retry** a failed create | a **Failed** Sandbox heading | `POST /api/sandboxes` | `sandbox create` |
| **Dismiss** a failed create | a **Failed** Sandbox heading | `DELETE /api/sandbox-creates/:id` | — (host only) |
| Copy an image to the machine | Add an image dialog | `POST /api/machines/:id/load-image` | `machine load-image` (in the background) |
| **Dismiss** a failed copy | Add an image dialog | `DELETE /api/image-loads/:id` | — (host only) |
| Remove an image / **Remove unused** → **Remove n images** | Images row ⋯, Free space dialog | `POST /api/machines/:id/prune-images` | `machine prune <m> <image>` per image |
| Sandbox ⋯ **Diagnose** | a Sandbox heading's ⋯ | `POST /api/doctor/runs` `{kind: sandbox}` | `sandbox doctor --detail --full --progress` |
| Sandbox ⋯ **Delete** → **Delete** | a Sandbox heading's ⋯, a Store's Machine tab | `GET /api/sandbox-activity?names=<sandbox>`, `GET /api/machines/:id/sandbox-space`, then `DELETE /api/sandboxes/:id[?force=1]` | `sandbox get --detail`, `workspace status --detail`, `machine stats --with space` (read); `sandbox remove` (`--force` with **Also unmount Workspaces and stop running commands**; a conversation's Sandbox: `workspace status`, `workspace commit`, `sandbox remove --force`) |
| Run a command (Enter) | terminal pane | `POST /api/workspaces/:ws/commands` | `workspace exec` |
| Ctrl+C | terminal pane | `POST /api/workspaces/:ws/cancel` | `workspace cancel --exec` |
| Transcript | terminal pane | `GET /api/workspaces/:ws/commands` | — (host only) |
| Pane head: ***n* changed**, status line | terminal pane | `GET /api/workspaces/:ws/status` | `workspace status` (read) |
| **Commit** → **Commit** | terminal pane head | `POST /api/workspaces/:ws/commit` | `workspace commit` |
| **⋯ › Unmount…** → **Unmount** / **Discard and unmount** | terminal pane ⋯ | `DELETE /api/workspaces/:ws[?discard=1&force=1]` | `workspace unmount [--discard] [--force]` |
| **Changes** view | terminal pane › Changes | `GET /api/workspaces/:ws/changes`, `POST /api/workspaces/:ws/change` | `workspace changes` (read); a file's two sides: `file read --at`, `file stat`, `workspace exec` |
| **Files** view | terminal pane › Files | `GET /api/workspaces/:ws/files`, `POST /api/workspaces/:ws/change` | `file list --at`, `workspace changes --path`, `workspace status`, `file read` (read) |
| Mount card's recent Workspaces | Mount a Workspace dialog | `GET /api/workspaces?machine=` | — (host only) |
| Cancel a log read, leave the tab | logs | op `inspect.cancel` | — (host only) |
| Host machine **Logs** tab | `… › macos-host › Logs` | `GET /api/sandboxes/host/log` | `sandbox log host` (read) |
| Host machine **Mount a Workspace** | `… › macos-host › Overview` | `POST /api/sandboxes/host/workspaces` | `workspace mount … --host` |

## Sessions, Doctor and Logs

Pages: [Conversation](conversation.md) · [Doctor](health.md) · [Logs](logs.md)

| Interaction | Where | Host route or op | LayerFS call(s) |
|---|---|---|---|
| LayerFS tabs and the picker appear | any conversation header | op `session.projects` (again on `layerfs-session` events) | — (the bindings table) |
| A session's call binds a project | the session's bash (`"$DSH_LAYERFS_CLI"`, `$DSH_LAYERFS_SDK`) | — (the host reads the call's receipt) | the agent's own call (`branch fork`, `file write`, `file list`, …); a refused one binds nothing |
| A project tag in the Trajectory | Trajectory › a LayerFS call line | — (makes the project active, opens Files) | the Files tab's reads |
| Trajectory tab draws | bound session › Trajectory | op `session.trajectory` | — (the session's log and its LayerFS annotations) |
| Turn and LayerFS-call folds, **Only LayerFS writes**, search, **Show more rows**, timeline click, context messages | Trajectory toolbar and table | — | — (view state) |
| Inspector Payload / Result | Trajectory › a record › inspector | op `session.trajectory.record` | — (the session's log) |
| Version chip, **Open in History** | Trajectory row or inspector | opens the History tab | the History view's reads (`branch list`, `commit list`, `commit diff`) |
| **Fork from here** (per entry) | Trajectory › a checkpoint's inspector | op `checkpoints.branch` | `branch fork` (`<branch>.r<n>` at the entry's head) |
| **Restore to here** (per entry) → **Restore files** | Trajectory › a checkpoint's inspector | op `checkpoints.restore` | `branch fork` (`<branch>.r<n>` at the entry's head; the original Branch never moves) |
| Session state (checkpoints, Workspaces) | Trajectory, Workspaces tabs | op `session.state` | `workspace status --detail`, `project get`, `machine get`, `store get` (read) |
| Files tab | bound session › Files (active project) | `GET /api/projects/:id/fs`, `/file`, … | `file list`, `file read`, `file stat`, `branch get` (read) |
| Stats tab | bound session › Stats (active project) | `GET /api/projects/:id/storage`, `GET /api/projects/:id/stats?branch=main` | `project get`, `store get`; main's counts: `branch get`, `project stats` (once per Commit) (read) |
| Workspaces tab commands | bound session › Workspaces | op `logs.list` `{by: dsh_<session>_}` | `home log --by` (read, 1000 per page) |
| Workspaces tab: what the session mounted | bound session › Workspaces | `GET /api/projects/<key>/sandboxes` per bound project, `GET /api/sandboxes/<name>` | `sandbox list --project` (read), `sandbox get`, `workspace list --detail` (read) |
| Workspaces tab machine marks | bound session › Workspaces | `GET /api/machines` | `home get`, `machine list`, `machine get`, `sandbox list`, `store list` (read) |
| A command's call detail | bound session › Workspaces › Terminal | ops `logs.output`, `session.trajectory.record` | — (kept outputs) |
| A **Diagnose** button, **Check integrity**, **Run diagnostics** | Home, a machine page, a Store page, a Sandbox's ⋯ | `POST /api/doctor/runs` `{kind, name}` | `home doctor` / `machine doctor <m>` / `store doctor <s>` / `sandbox doctor <b>`, each `--detail --full --progress` |
| Doctor bar | under the nav bar | `doctor-run` events | — (no call of its own) |
| Doctor bar **×** | under the nav bar | — | — (local) |
| Logs table, filters, **Refresh**, **Load older calls**, tag chip, **Show all calls** | `LayerFS › Logs` | op `logs.list` | `home log --detail` with `--call` / `--client` / `--tag` / `--by` / `--outcome` / `--cursor` (read) |
| **Reset…** → **Reset** | Logs head | op `logs.reset` | `home clear-log`, and the kept outputs |
| Call detail output, **Retry** | Logs › a row | op `logs.output` | — (re-reads the kept output; does not run the call again) |
| **Copy**, **Open session**, previous / next | Logs › a row | — | — |
| **Calls of this session / checkpoint** | Logs › a row | op `logs.list` `{tag}` / `{by}` | `home log --tag` / `--by` (read) |
