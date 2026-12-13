# Sandbox

> **Where:** `LayerFS › Home › Machines › <machine> › Workspaces` · **Opens from:** the machine page's **Workspaces** tab (a Sandbox has no page of its own), a Sandbox in Jump to (**Sandboxes** group) or in a Sandbox list (a row or its name), **Open on machine page** in a project's or a conversation's Workspaces tab · **Source:** see the end

A Sandbox is an isolated place on one machine that runs commands: it mounts Workspaces (a
Branch of a project as a folder) and runs commands in them. A Sandbox belongs to no project:
Workspaces of any project can be mounted into it. Sandboxes live on their machine's
**Workspaces** tab: every Sandbox on the machine is a heading in the list on the left with its
Workspaces under it, and the chosen Workspace's terminal, changes and files fill the right. This
is where you mount a Workspace, run commands in it, look at and commit what changed, unmount
it, make a Sandbox and delete one.

## Workspaces

![docker › Workspaces, numbered](img/sandbox-workspaces.png)

| # | Component | What it is |
|---|---|---|
| 1 | **Single** / **Split** | One Workspace at a time, or up to four side by side ([Split](#split)); remembered per machine in this browser. Shows once there are two Workspaces |
| 2 | **+** **Mount a Workspace** | Opens [Mount a Workspace](#mount-a-workspace) with no Sandbox chosen |
| 3 | Sandbox heading | A fold chevron, the Sandbox's glyph with its state as a dot on its corner (the word follows when it is not ready: **Starting…**, **Stopped**, **Broken**, **Failed**), its name, and its ⋯ on hover ([Sandbox menu](#sandbox-menu)) |
| 4 | Workspace row | Its name, its project (when the list spans several), **↗** when its Branch moved since the mount, and its uncommitted changes as an amber number (**!** while a merge waits); a dot and the running program while a command runs. Hover (or focus) shows its card |
| 5 | Pane head | The chosen Workspace's name, project, Branch (its History lane colour, when it is not the name) and the Commit it sits on (amber with **moved** when the Branch moved since the mount), **Commit** (once there are changes) and its ⋯ ([Workspace menu](#workspace-menu)) |
| 6 | **Terminal** · **Changes** · **Files** | The pane's three views; Terminal is shown each time a Workspace is chosen |
| 7 | Transcript | The commands run here (by this app and by agents), each with its time, duration, **exit *n*** / **ok** / **cancelled**, the command and its output |
| 8 | Prompt | **$** **Type a command**, with **Idle** / **Running** and **Keyboard shortcuts** (?) at its end |

**Idle** / **Running** at the prompt's end has what runs, **CPU** and **Memory** as its tooltip.

The list's head reads **Workspaces** *n* (all Workspaces on the machine); past six a **Filter
Workspaces** box matches names, projects and Branches. Each Sandbox heading has its Workspaces
under it, newest mount first, and folds to its heading (with its count). A ready Sandbox with
none sits under the list in **Idle Sandboxes** as a chip, whose **+** mounts a Workspace in it
(its ⋯ on hover). A Sandbox being made shows at once with **Starting…**; one whose create failed
keeps its place with **Failed**, why, **Retry** and **Dismiss**. A Workspace LayerFS still lists
but its Sandbox no longer holds says **Not mounted now** (its Store's daemon there has ended),
with **Retry**, and **Unmount…** to drop it.

A Workspace row's card shows its **Project**, **Branch**, **Commit** (with **Branch head**, or
that the Branch moved since the mount), **Changes**, **Mounted** (when, and by whom) and
**Commands** (who ran them, and when last).

A machine with no Sandbox shows **No Sandboxes yet** with **New Sandbox here**; a Sandbox
link (Jump to, a Sandbox list's row) chooses that Sandbox's newest Workspace and marks its heading.

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| The list | Every Sandbox on the machine and its Workspaces | Click a row, or ↑/↓ (Home/End) → that Workspace; the chevron folds a Sandbox | `sandbox list` (read, the machines view), then `sandbox get` per Sandbox (read, every 15 s and after each change) | **No Workspaces mounted yet.** when no Sandbox holds one; **No Workspace matches** |
| Workspace row | Name, project, **↗**, the changes count, the running program | Hover or focus → its card | `sandbox get` (read); the changes count of a Workspace not yet opened: `workspace status` (read, in the background, once per mount) | **Not mounted now** |
| Pane head | Name, project, Branch (a session Branch from before binding by use by its chat's title), Commit, **n** on the Changes tab | **Commit** → [Commit dialog](#commit-dialog) | `workspace commit` | **Commit** shows once there are changes; off with **The Sandbox can’t be reached, so nothing can be committed.**; after a commit it reads **Committed *id*** (or **Nothing to commit**) for a few seconds |
| Terminal | The transcript and the prompt | Enter runs the line; Shift+Enter a new line; ↑/↓ earlier commands; Ctrl+R searches them; Tab completes a path; Ctrl+C cancels a running command (or clears the line); Ctrl+L clears the view; **Run again** on a command; **Show *n* more lines of output** | `workspace exec`; Ctrl+C: `workspace cancel --exec` | **Run a command; its output appears here** with starter commands when empty; **The Sandbox can't be reached, so commands can't run.** while it does not answer |
| **All** / **Agents** / **Mine** | Whose commands the transcript shows, once agents ran some here | Click → that filter | — | |

The terminal is a transcript, not a live shell: each line runs as one `workspace exec`.
Commands another client started (an agent's CLI call, a conversation) show in the transcript
with who ran them; the status line names them (**Started by another client. It can be
cancelled only where it was started.** on hover).

### Changes

![The Changes view of a Workspace](img/sandbox-changes.png)

**Changes** *n* **since *commit***, with read again (↻): the uncommitted files grouped
Modified, Added and Removed (**Load more** while there are more), and the chosen file's line
diff **Committed → now** (unchanged runs folded as ***n* unchanged lines**). **No uncommitted
changes** when it is clean. When the view is narrow the diff goes under the list.

| Component | Interaction → result | LayerFS call | States |
|---|---|---|---|
| Changed file | Click → its diff | `workspace changes`, `file read --at` (read) | **New file**, **Removed · as committed**, **Not text · *size* → *size***, **Only the first *n* lines are compared** |
| ↻ | Reads the changes again | `workspace changes` (read) | |

### Files

![The Files view of a Workspace](img/sandbox-files.png)

**Files**: one folder of the Workspace as it is now, with its path and `..` to go up; changed
entries carry **A**, **M** or **D** (struck through), and a folder shows how many changes are
below it. The chosen file shows on the right; a modified one can be shown as **Now** or
**Diff**.

| Component | Interaction → result | LayerFS call | States |
|---|---|---|---|
| Entry | A folder → opens it; a file → shows it | `file list --at`, `workspace changes --path`, `file read` (read) | **Empty folder**, **Showing the first *n* entries**, **Pick a file to see it** |
| **Now** / **Diff** | Shows the file as it is now, or against its committed side | `file read --at` (read) | |
| ↻ | Reads the folder again | `file list --at` (read) | |

### Workspace menu

![The Workspace's ⋯](img/sandbox-ws-menu.png)

The pane head's ⋯: **Copy path** (the mount folder; **Path copied**), **Open on machine page**
(only where the pane is not on its machine's page: a project's or a conversation's Workspaces
tab), and **Unmount…**.

| Component | Interaction → result | LayerFS call | States |
|---|---|---|---|
| **Copy path** | Copies the Workspace's folder | — | |
| **Unmount…** | A clean Workspace you mounted, with nothing running: unmounts at once. Otherwise asks first: [Unmount dialog](#unmount-dialog) | `workspace unmount` | Off while the Sandbox can't be reached |

### Unmount dialog

![Unmount a Workspace with changes](img/sandbox-unmount.png)

**Unmount *name*?** lists what goes: ***n* uncommitted changes will be lost.** (or **Uncommitted
changes, if any, will be lost: they could not be counted.**), **The merge waiting here will be
lost.**, **The running command *cmd* will be stopped.**, **Mounted by *who*: they lose it.**
(a Workspace another client or an agent mounted is never taken away unasked).
**Discard and unmount** (with changes) or **Unmount** runs it; **Cancel** closes. The Branch
and its Commits are kept.

| Component | Interaction → result | LayerFS call |
|---|---|---|
| **Discard and unmount** / **Unmount** | Unmounts, dropping uncommitted changes, stopping a running command | `workspace unmount [--discard] [--force]` |
| **Cancel** | Closes | — |

### Commit dialog

![Commit a Workspace](img/sandbox-commit.png)

**Commit *name***: an optional **Commit message** (**What changed (optional)**). **Commit**
captures the Workspace's changes as a new Commit on its Branch; the pane head then says
**Committed *id*** for a few seconds. **Cancel** closes.

| Component | Interaction → result | LayerFS call |
|---|---|---|
| **Commit** (or Enter) | Commits | `workspace commit [--message]` |
| **Cancel** | Closes | — |

### Split

![Two Workspaces side by side](img/sandbox-split.png)

**Split** shows up to four Workspaces side by side; choosing a Workspace in the list adds it
(the oldest goes past four). Each pane has its own head, views and prompt, and a × (**Hide
*name***) that takes the view away; the Workspace stays mounted. **Single** goes back to one.

## Sandbox menu

![A Sandbox's ⋯](img/sandbox-menu.png)

Each Sandbox heading's ⋯: **Mount a Workspace** ([Mount a Workspace](#mount-a-workspace) with
this Sandbox chosen), **Diagnose** (runs this Sandbox's doctor, `sandbox doctor`; its
answer shows in the [doctor bar](health.md#doctor-bar)), **Delete** ([Delete Sandbox](#delete-sandbox)). A Sandbox being made has no menu.

## Mount a Workspace

![Mount a Workspace, a Sandbox chosen](img/sandbox-mount.png)

**Mount a Workspace** opens from the list's **+**, a Sandbox's ⋯ or the **Mount a Workspace**
under an empty Sandbox. First **Sandbox**: the machine's Sandboxes as tiles (a menu past six),
each with its machine and state, and **New Sandbox…**; the Sandbox chosen last here is chosen
again. Once the chosen Sandbox runs, **What to mount** follows: **Project**, **Branch** and
**Workspace name (optional)**.

| Component | Interaction → result | LayerFS call | States |
|---|---|---|---|
| **Sandbox** | Choose a tile; **New Sandbox…** → [New Sandbox](#new-sandbox), and the new Sandbox is chosen once it is made | the machines view (read) | **Waiting for *name* to start…** for a Sandbox still being made; ***name* is gone** / ***name* did not start**, with **Pick another place it runs above, or make a new Sandbox.** |
| **Project** | Any project whose Store this Sandbox's machine can reach (**Choose a project**) | the project catalog (read) | ***n* Stores on other machines can’t be mounted here.**; **No Store is on *machine*: create a Store there first.** |
| **Branch** | The project's Branches (**Recent**, **Your branches**, **Session branches (*n*)**: those of sessions from before binding by use, **main (fork only)**); a Branch to fork asks **Fork from** (**Latest** or a pasted **Commit id**) and a **New Branch name** | `branch list`, `branch get` (read) | **main is never mounted directly: a new Branch is forked from it.**; **The new Branch starts at the head of *branch*.** |
| **Workspace name (optional)** | A name for the Workspace | — | A taken name is marked |
| **Mount** / **Fork and mount** | Mounts it, then chooses it in the list and focuses its prompt | `workspace mount <project> <branch> --sandbox <sandbox> [--name]` (a fork: `branch fork` first) | **Choose a Branch first**; **Mounting…** / **Forking…**; a full Store daemon: **Store *store* holds all the Workspaces it can in this Sandbox** |
| **Cancel** | Closes | — | |

## New Sandbox

<a id="new-sandbox-dialog"></a>

![New Sandbox on docker](img/sandbox-new.png)

**New Sandbox**: one dialog wherever it opens (**New Sandbox…** in Mount a Workspace, **New
Sandbox here** on an empty Workspaces tab, an image's **New Sandbox from this image**,
**Add › New Sandbox**). It asks only where the Sandbox runs; the project
is chosen when a Workspace is mounted in it.

| Component | Interaction → result | LayerFS call | States |
|---|---|---|---|
| **Machine** | The machine it runs on with ***size* free**: fixed when opened from a machine, else a choice of the machines that run Sandboxes | — (the machines view) | **Stopped · Starts when you create the Sandbox**; **Almost full · *size* free** |
| **Image** | The images a Sandbox here starts from at once (**LayerFS default** · **used *n* min ago**, with a line on where it is), and this computer's Docker images LayerFS can copy; greyed rows say why | `machine get`, `machine images --with docker`, `sandbox list` (read) | **Loading images…** beside Create while they are read; on the macOS host machine no image (its Sandboxes use the Mac's own system) |
| **Name** | 1–63 lowercase letters, digits, dots, underscores or hyphens; a free *sandbox-n* is suggested | — | A taken name is refused |
| **Workspaces per Store** | Optional, 1–256 (**16 (optional)**): how many Workspaces of one Store it holds at once | — | Empty uses the machine's setting, else 16 |
| **Create** / **Start and create** / **Free space** | Creates in the background: the dialog closes and the Sandbox shows in the list at once with **Starting…** | `sandbox create <name> --machine <m> [--image] [--workspaces]` (`machine start` first for **Start and create**) | **Free space** when the chosen Docker image does not fit: opens [Free space](machine.md#free-space-dialog) over it |
| **Read Sandbox** | After an uncertain create (**The creation outcome is uncertain. Read the Sandbox before creating another.**) | `sandbox get` (read) | |
| **Cancel** | Closes | — | |

## Delete Sandbox

![Delete Sandbox gj-sb?](img/sandbox-delete.png)

**Delete Sandbox *name*?** says, item by item, what **Will be lost** (uncommitted changes per
Workspace, running commands) or **No uncommitted changes; nothing will be lost**, what is **Not
affected** (committed work, still on its Branches), and the space it frees. **Type *name* to
confirm** is asked only when something would be lost or the changes could not be read; **Also
unmount Workspaces and stop running commands** shows when a command runs (or after LayerFS
refused because of one). See [Confirm dialog](components.md#confirm-dialog).

| Component | Interaction → result | LayerFS call |
|---|---|---|
| **Delete** | Deletes the Sandbox, with its Workspaces' uncommitted changes and its own files | `sandbox remove` (`--force` with the box ticked) |
| **Cancel** | Closes | — |

A conversation's own Sandbox (named `dsh-…`) is closed the way the conversation does: a
checkpoint is saved first (`workspace status`, `workspace commit`), then `sandbox remove
--force`.

## States and signals

<a id="stopped-unexpectedly"></a>

- **Ready** (green dot): commands run. **Starting…**: being made; it shows at once and can be
  chosen in Mount a Workspace, which waits for it.
- **Stopped** / **Broken**: its process ended or LayerFS cannot use it. Its Workspaces' panes
  say **The Sandbox can't be reached, so commands can't run.** and Commit is off; committed work
  is safe on its Branches. Delete it from its ⋯ and mount the Branch in another Sandbox to carry
  on. On a stopped machine the machine page's notice says so, and its Sandboxes wait for it.
- **Failed**: its create failed; **Retry** makes it again with the same input, **Dismiss**
  drops the row.
- **Not mounted now**: LayerFS lists the Workspace but its Sandbox does not hold it; its
  committed work is safe on its Branch.
- **The Sandbox can't be reached, so commands can't run.** in a pane: the prompt is off until
  the Sandbox answers.

## Logs

<a id="log"></a>A Sandbox has no log view of its own here. The machine's log is **View machine
log** in its ⋯ ([Machine › Machine log](machine.md#machine-log)); the host machine's **Logs**
tab shows its Workspaces' daemon log; **Diagnose** in a Sandbox's ⋯ runs its checks.

## Where next

- [Machine](machine.md): the machine page around this tab.
- The project page's History, for Commits made here.
- [Components](components.md): [terminal pane](components.md#terminal-pane),
  [confirm dialog](components.md#confirm-dialog).

## Source

`src/client/storage/MachineWorkspaces.tsx` (the tab); `src/client/views/SandboxView.tsx`
(`MountsView`: the list, Single / Split); `src/client/machines/`: `WorkspacePane.tsx`,
`TerminalPane.tsx`, `terminal.ts`, `WorkspaceChanges.tsx`, `WorkspaceFiles.tsx`,
`MountForProject.tsx`, `SandboxTerminals.tsx` (`NewWorkspace`), `Sandboxes.tsx`
(`NewSandboxDialog`), `DeleteSandbox.tsx`, `SandboxCards.tsx`, `locale.ts`. Host:
`src/host/routes/projects.ts` (`sandbox`, `mount`, `unmount`), `commands.ts`, the router's
workspace commit and unmount (`router.ts`).
