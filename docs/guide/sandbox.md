# Sandbox

> **Where:** `LayerFS › Home › Sandboxes › <sandbox>` · **Opens from:** a row or its Peek in a [Sandbox list](components.md#sandbox-list) (Home's Sandboxes tab, a machine's Sandboxes tab), the Machines board, a project's Sandboxes tab, Jump to (**Sandboxes** group), the Disk space dialog's **Largest Sandboxes** · **Source:** see the end

A Sandbox is a running environment for one project on one machine: a daemon that mounts
Workspaces (a Branch of the project as a folder) and runs commands in them. Its page answers
"is it alive, what does it use, what is mounted", and is where you mount a Workspace, run
commands in it, commit what changed, and delete the Sandbox.

![The Sandbox page of guide-box, numbered](img/sandbox-overview.png)

| # | Component | What it is |
|---|---|---|
| 1 | Tab bar | **Overview** · **Workspaces** · **Files** · **Log** (the last two only when offered). At its right end on every tab: the Sandbox's state, its main action (**Open terminal**, **Continue in a new Sandbox** or **Start machine**, by state) and **Sandbox actions** (⋯) |
| 2 | Head | Box glyph, name, and one line: the machine (a link), how it runs, its Workspaces and Store daemons, and how long it has been up (or when it was created). Only on the Overview |
| 3 | Usage | Its Workspaces (busy or idle, of how many it holds), uncommitted files, and the space it takes, as the machine page's Usage card |
| 4 | Store daemons | One row per Store its Workspaces come from, and the Sandbox's control process with its slots |
| 5 | Details | Always open: machine, how it runs, image, created; the mounted Workspaces; files route, Stores and id |

Above the head is the [nav bar](components.md#nav-bar): `Home › Sandboxes › guide-box`. The
last crumb switches to any other Sandbox, with its machine and project beside its name.

## Layout

The tab bar comes first, as on the machine page, and its right end keeps the Sandbox's state,
main action and ⋯ menu in reach on every tab. The head opens the Overview only, so Workspaces,
Files and Log get the whole page. The head and tabs draw at once from the
machines view's Sandbox list, so the page never waits on one slow read; the Workspaces wait
for `sandbox get`, behind a skeleton the first time and keeping what is on screen after that.
A red notice under the bar says when the Workspaces cannot be read (**Workspaces
unavailable:** *reason*, with **Open log**), a refusal, or a Sandbox in an unresolved state
with the call that clears it. The page remembers the tab per Sandbox.

What the page shows follows the Sandbox's state:

- **Running**: the Overview below.
- **Stopped unexpectedly** (its process ended while its machine runs): the
  [stopped page](#stopped-unexpectedly).
- **Machine stopped** (its machine is stopped): the Overview says ***machine* is stopped** —
  **Workspaces, uncommitted changes, and space are read from the machine and require it to be
  running.** — with **Open machine**, and the head offers **Start machine**.

## Overview

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Head | Name, the machine, how it runs (**Processes, not isolated**, **Containers**, **Linux namespaces and a cgroup**), ***n* Workspaces**, ***n* Store daemons**, and **up *time*** while it runs (else **Created *date***) | The machine → the machine page; hover the Workspaces count → their projects | `sandbox list` (read, from the machines view), then `sandbox get` (read: every 15 s while it runs, every 5 s while a command runs, and after each command) | **Running**, **Stopped unexpectedly**, **Machine stopped**, **Creating**, **Deleting** |
| **Open terminal** | While it runs | Press → the Workspaces tab | — | |
| ⋯ **Sandbox actions** | **Diagnose**, **Copy name**, **Delete…** (only **Copy name** while it is created or deleted) | **Diagnose** → the Doctor page runs this Sandbox's checks; **Delete…** → see [Modals](#modals-opened-here) | `sandbox doctor` (on the Doctor page); `sandbox remove` | **Delete…** off while an operation runs |
| Usage | Three rows, as on the machine page (label, figure, bar, context). **Workspaces**: **Idle**, **All idle** or ***n* running commands**, a bar of how full it is with ***n* · up to *k* per Store** under it, and the running program (or **No program running**). **Uncommitted**: ***n* files** (amber when any), and which Workspaces have them (or **Every Workspace is clean**). **Space**: total, a bar with **Changes & write layer**, **Its own files**, **Runtime and logs** under it, and **Memory** · **CPU** now | — | `sandbox get`, `workspace status --detail` per Workspace (read); `machine stats --with space` on its machine (read, kept a minute); the sampler's `machine stats` | **Reading disk use…**; space not read, with why; before the first `sandbox get`: a skeleton, or why it could not be read with **Try again** |
| Store daemons | One row per Store its Workspaces come from: **Store**, **State** (**Running**, **Starting**, **Ended**), **Workspaces** (***n* mounted**; none for an ended one), **Note** (its Workspaces, or LayerFS's message). Under them, **Control process**: **pid *n***, **started *time* · up *time***, **Slots** ***n* of *m* in use**, and **no refused calls** or ***n* refused calls kept** | A Store → its page; **Open log** → the Logs tab | `sandbox get` (read: `daemons`, `daemon`, `daemon_capacity` from `--with stats`) | only while it runs; **No Store daemon runs. Mounting a Workspace starts one for its Store.** |
| Details | Always open, label and value on one line, two groups (the head already names the machine, how it runs and when it was made; Store daemons lists its Stores). **Sandbox**: **Image** (its name, **LayerFS default** for the bundle's image, else a short id), **Files reach them over**, **Id** (only when it is not the name). **Workspaces**: each mounted Workspace with its project and Branch (four, then **+*n* more in the Workspaces tab**) | **Mount a Workspace…** → the [New workspace form](#new-workspace-form) | `sandbox get` (read); the image's name from `machine images` (read) | **Mount a Workspace…** off with **All 16 Workspace slots are mounted.**; only while it runs |

## Workspaces

An IDE: the Workspaces down the left, the chosen one's terminal on the right. The choice is
remembered per Sandbox in this browser. In a slim window or on a phone the sidebar folds into
a Workspace picker above the terminal.

![guide-box › Workspaces, numbered](img/sandbox-workspaces.png)

| # | Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|---|
| 1 | Sidebar head | **Workspaces** and ***n*/16** (tip: ***n* of 16 Workspaces**) | — | `sandbox get` (read) | |
| 2 | **+** New workspace | An icon button | Opens the [New workspace form](#new-workspace-form) on the right | — | Off with **A Sandbox holds at most 16 Workspaces.** or **The Sandbox can’t be reached, so no Workspace can be mounted.**; hidden on a stopped Sandbox |
| 3 | Workspace row | Activity dot, name, a count badge for uncommitted files (**!** while a merge is pending), its Branch | Click or ↑/↓/Home/End → that Workspace | `sandbox get` (read) | **No Workspaces yet** when none |
| 4 | Sidebar foot | The slots used as a bar, and the write layers' total size | — | `sandbox get` (read) | |
| 5 | Strip | Name, Branch, mount folder (`workspaces/1`); **Commit…**, Files, Copy path and × Close as icon buttons | **Commit…** → [Commit dialog](#commit-dialog); Files → the Files tab; × unmounts at once, no confirmation (uncommitted changes dropped, running commands cancelled) | `workspace commit`; × `workspace unmount --discard --force` | **Commit…** is an icon only in a slim window |
| 6 | Tabs and chips | The tabs **Terminal**, **Changes** (with the uncommitted count, **!** while a merge is pending) and **Files**; then chips: the running command (one another client started, such as an agent's CLI call, shows its program, age and who started it; hover lists them all) or **Idle**, **Write layer** *size*, **CPU**, **Memory** (what the programs hold; the file cache the Workspace is charged for is in the tooltip) | Click or ←/→/Home/End → that tab; Terminal is shown each time a Workspace is chosen | `sandbox get` (read) | A figure LayerFS did not report has no chip |
| 7 | Terminal | The commands this app ran here, their output and **[exit *n* · *time*]**; the prompt *name*:*folder* **$** | Enter runs the line; ↑/↓ history; Ctrl+C cancels a running command (or clears the line); Ctrl+L clears the view | `workspace exec`; Ctrl+C: `workspace cancel --exec` | |

The terminal keeps running behind the other two tabs. **Changes** lists the uncommitted
files grouped Modified, Added and Removed (**Load more** while there are more), and the chosen
file's line diff against its committed side (`workspace changes`, `file read --at`). **Files**
shows one folder of the Workspace as it is now, with a breadcrumb and `..`: changed entries carry
**A**, **M** or **D** (struck through), a folder shows how many changes are below it, and the chosen
file shows as it is now or, when modified, as **Now** / **Diff** (`file list --at`, `workspace changes --path`).
Both put the file under the list when the view is narrow.

**Open terminal** in the tab bar leads here, so it is not shown on this tab.

### New workspace form

![New workspace form](img/sandbox-new-workspace.png)

Mounts a Branch of the Sandbox's own project. `main` is never offered (LayerFS mounts only
side Branches).

| Component | Interaction → result | LayerFS call | States |
|---|---|---|---|
| **Branch** | Pick one of the project's Branches, or **New branch from main…** | `branch list`, `branch get` (read) | **Branches could not be read.** |
| **New branch name** | Shows for a new Branch | — | **Use lowercase letters, digits, dots, underscores or hyphens, starting with a letter or digit.** |
| **Workspace name (optional)** | A name for the Workspace | — | A taken name is marked |
| **Mount** | Mounts it, then shows and focuses its terminal (named or not) | `workspace mount <sandbox> <branch> [--name]` (a new Branch: `sandbox get`, then `branch fork <project> <branch> main` first) | **Mounting…**; a refusal stays in the form |
| **Cancel** / Escape | Closes the form | — | |

### Commit dialog

![Commit guide-ws](img/sandbox-commit.png)

**Commit *name***: an optional **Commit message**. **Commit** captures the Workspace's changes
as a new Commit on its Branch (`workspace commit [--message]`); the pane then says
**Committed *id*** or **Nothing to commit**. **Cancel** closes.

## Files

Only when the pinned CLI can list a Sandbox's files. Read-only.

![guide-box › Files, numbered](img/sandbox-files.png)

| # | Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|---|
| 1 | View | **Workspaces** (each mounted Workspace as a folder of its saved files), **Sandbox folders** (home, log), **Whole filesystem (/)** when offered | Click → that view | **Workspaces**: `branch get`, `file list` (read, through the project at the Workspace's base Commit; on a fork with no Commit of its own, its base Layer); others: `sandbox files <sandbox>` (read) | **No Workspaces are mounted.** |
| 2 | Path | The path shown, editable | **Go to path** → opens it | `sandbox files <sandbox> <path>` (read) | |
| 3 | **Filter loaded entries** | | Filters what was read | — | |
| 4 | Workspace row | **Workspace** *name* with its Branch and changes | Click → its saved files at that base (here `guide-ws` on a fresh fork of main: main's files) | `file list --at` (read) | |
| 5 | A file | Its text, a window at a time | Click → opens it | `file read`, `file stat` (read; Sandbox folders: `sandbox files --byte-offset --byte-length`) | The Sandbox's log offers **Read in the Log tab** |

**Refresh** reads the open folders again; a long read shows its seconds and **Cancel**. The
tree is the same as the machine's [Files tab](machine.md#files).

## Log

Only when the pinned CLI has `sandbox log`.

![guide-box › Log](img/sandbox-log.png)

The Sandbox's log, followed live: the [log pane](components.md#log-pane), reading
`sandbox log` (with `--cursor` / `--limit` for new and earlier lines). On a Sandbox that is
gone, a refused read stops polling (**Stopped reading**); on one that stopped unexpectedly the
last line is followed by **End of log: the process ended after this**.

## Stopped unexpectedly

![A Sandbox that stopped unexpectedly](img/sandbox-stopped.png)

A Sandbox whose process ended while its machine still runs (nobody stopped or deleted it).
LayerFS cannot restart one yet, so the page says what is left and how to carry on.

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Title | ***name* stopped unexpectedly** and **Its process on *machine* ended unexpectedly *ago*; nobody deleted or stopped it. Running commands were interrupted, and it can no longer run commands or commit.** | — | `sandbox list`, `sandbox get` (read) | |
| **Is my work safe?** | **Everything committed is safe on branch *b*; it does not depend on this Sandbox.**, and **Uncommitted changes (*n* files, *size*) are still on disk. You can view them but not commit them. Deleting this Sandbox deletes them too.** | — | `GET /api/sandbox-activity`, `GET /api/machines/:id/sandbox-space` (read) | |
| **What next** | Three steps: look through the files left behind; **Create a new Sandbox with branch *b* as its Workspace and carry on.**; **When you are done, delete *name* to free *size*.** Then **LayerFS cannot restart or recover a Sandbox yet, so carrying on means a new Sandbox on the same branch.** | **View the files left behind** → the Files tab (**Read only: the files *name* left on disk when it stopped.**); **Continue in a new Sandbox** → the [New Sandbox dialog](machine.md#new-sandbox-dialog) with its project and Branches; **Why it stopped: open the log** → the Log tab; **Delete…** → the Delete Sandbox dialog | `sandbox create [--mount]`; `sandbox remove` | |

On the Workspaces tab a stopped Sandbox says **This Sandbox has stopped, so terminals aren’t
available for its Workspaces. Files left behind are in the Files tab.**, and the Files tab's
Workspaces view points to **Sandbox folders**. A Sandbox on a stopped machine says
***machine* is stopped, so terminals can’t open until it starts.**

## Variants

- **A project conversation's Sandbox** (named `dsh-…`, on `macos-host` for `handbook`): its
  Workspace is the conversation's. **Delete Sandbox…** closes it the way the conversation
  does: a checkpoint is saved first (`workspace status`, `workspace commit`), then
  `sandbox remove --force`. It is session-owned today: its card on the project's
  Sandboxes tab carries a quiet **Session** tag (hover: *This Sandbox belongs to one
  conversation and is removed when it closes.*), and it is removed when the conversation
  closes. A project-owned Sandbox (one per project) was considered and is not planned.
- **macos-host** Sandboxes run as host processes (the host machine is a machine like any other): the
  Image fact reads **None · host
  processes**, and the Space section shows the whole machine, muted, with why.
- **Stopped unexpectedly** and **Machine stopped**: see [Layout](#layout) and
  [Stopped unexpectedly](#stopped-unexpectedly).
- **Files** and **Log** show only when the pinned CLI has `sandbox files` and
  `sandbox log`.

## Modals opened here

| Modal | Opened by | What it does | LayerFS call | Undo |
|---|---|---|---|---|
| **Delete Sandbox *name*?** | ⋯ › **Delete…**, **Delete…** on the stopped page, in a [Sandbox list](components.md#sandbox-list) row or its Peek | **Will be lost** and **Not affected**, item by item; the name is asked for only when something would be lost or changes could not be read; **Also unmount Workspaces and stop running commands** when a command runs (or after a refusal). See [Confirm dialog](components.md#confirm-dialog) | `sandbox remove` / `sandbox remove --force` | None: create a new Sandbox |
| [Commit *name*](#commit-dialog) | Pane ⋯ › **Commit…** | Commits the Workspace | `workspace commit` | None: the Commit stays in the Branch's history |

![Delete Sandbox guide-box?](img/sandbox-delete.png)

![The Sandbox menu](img/sandbox-menu.png)

A delete refused because Workspaces are mounted or a command runs stays under the form in the [confirm dialog](components.md#confirm-dialog) and reveals **Also unmount Workspaces and stop running commands**; after an
uncertain answer the menu offers **Read Sandbox** instead of a second delete. After a delete
the page returns to where you came from.

## States and signals

- **Running** (green dot): commands run. **Stopped unexpectedly** (red dot): its process
  ended; committed work is safe, uncommitted changes can only be viewed. **Machine stopped**
  (grey dot): nothing is broken, it can be used once its machine starts.
- **The Sandbox can't be reached, so commands can't run.** in a pane: the prompt is off until
  the daemon answers.
- **Also running:** *program* · *age* · *who* in a pane: a command another client (a session,
  this app elsewhere, a tagged run) started. It can be cancelled only where it was started.
- **Head moved**: the Workspace's Branch got new Commits since it was mounted.
- **outcome unknown: this host stopped while it ran**: the host restarted during a command.

## Where next

- [Machine](machine.md): the machine it runs on.
- The project page's History, for Commits made here.
- [Components](components.md): [terminal pane](components.md#terminal-pane),
  [log pane](components.md#log-pane), [Sandbox list](components.md#sandbox-list).

## Source

`src/client/machines/`: `SandboxDetail.tsx`, `SandboxHeader.tsx`, `SandboxOverview.tsx`,
`SandboxStopped.tsx`, `SandboxState.tsx`, `DeleteSandbox.tsx`, `SandboxTerminals.tsx`,
`TerminalPane.tsx`, `terminal.ts`, `Sandboxes.tsx`, `InspectFiles.tsx`,
`LogPane.tsx`, `notices.ts`, `locale.ts`. Host: `src/host/routes/projects.ts` (`sandbox`,
`closeSandbox`, `mount`, `unmount`), `commands.ts`, the router's inline workspace commit and
unmount (`router.ts`), `machines.ts` (`sandboxLog`, `sandboxFiles`).
