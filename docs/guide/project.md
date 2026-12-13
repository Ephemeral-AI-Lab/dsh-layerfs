# Project

> **Where:** `LayerFS › Home › Stores › <store> › <project>` · **Opens from:** a project's name on Home › Projects or on a Store's Projects tab, Jump to, a Store card · **Source:** see the end

One LayerFS project: its saved files on every Branch, the history of every Branch as one
tree, the Workspaces that mount it right now (and what ran in them), the sessions that used
it, and how many bytes it takes in its Store. Come here to read what a project holds, follow
how it changed, work in one of its Workspaces, or start a session on it.

![Project page, numbered](img/project-overview.png)

| # | Component | What it is | LayerFS call |
|---|---|---|---|
| 1 | Nav bar | [Components › Nav bar](components.md#nav-bar): the path `Home › Stores › <store> › <project>`, Jump to, Add | — |
| 2 | Tab bar | **Files** · **History** · **Workspaces** · **Sessions** · **Stats**; the page opens on Files | — |
| 3 | Project line | the Store's mark and name (a button: opens the Store, tip **Open `<store>`**), the size of main's files (tip *Raw size of the files on main*; `+` while it is not fully counted) and **`<n>` commits** (**1 commit**, **No commits**) | the same count the Stats tab reads (`project stats`, `commit list`; read) |
| 4 | **New session** | an ordinary DSH session with a draft naming this project ([Sessions](#sessions)) | — |
| 5 | **Refresh project** | reads the shown tab and the project line again in the background, keeping what is on screen | the shown tab's reads |
| 6 | **⋯** (`<project> actions`) | the project's menu: **Delete project** ([menu](img/project-menu.png)) | — |
| 7 | Tab body | the chosen tab; Files, History and Workspaces fill the page | — |

## Layout

No header card: the project's name is the last crumb of the nav bar. Under it one tab bar
carries the five tabs on the left and the project line with the page's actions
(**New session**, **Refresh project**, **⋯**) on the right; on a phone the tabs scroll sideways and the
project line with the actions takes the next line. The body is the chosen tab. Files and
History are the shared file views, the same views a session bound to the project shows as
its tabs (see [Components › File views](components.md#file-views) and [History
views](components.md#history-views)); this page explains them in full. Workspaces is the
same list and pane as a conversation's [Workspaces tab](conversation.md#workspaces), for
the whole project, whoever mounted it.

![Project on a phone: the tab strip scrolls and the project line takes the next line](img/project-phone.png)

The tab is not remembered: opening the page again starts on Files. The History tab keeps
its zoom, selection and last read per project while DSH stays open, so coming back draws
the last tree at once and rereads behind it. A Commit to this project (from a Workspace,
a session or another client) refreshes the project line by itself.

## Files

![Files tab, numbered](img/project-files.png)

The project's saved files, read-only, at the newest save of one Branch (or at a saved id
you opened from History). Files are read from LayerFS, never from a Workspace: what an
agent has not committed yet is not here.

| # | Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|---|
| 1 | Branch picker ([open](img/project-branch-picker.png)) | the Branch shown; `main` under **Published**, the rest under **Branches**, each with its head's id | pick a Branch → the tree starts over at that Branch's head, the open files close their reads and reopen there | `branch list`, `branch get main` (read; the Branch list is kept a few seconds on the host) | an agent's task Branch reads as its name; the `dsh.<id>` Branch of a session from before binding by use reads **Session `<id>`**; the plugin's own bookkeeping Branches (`dsh.project.*`, `dsh.session.*`) are never listed |
| | | | **Load more branches** (under the picker, past 100 Branches) → the next page joins the picker | `branch list` (read) | |
| 2 | Saved line | **Saved `<id>`** (tip *Latest saved version*): the exact saved version the tree and files are read at | **Show latest** (after **Open at this commit**) → back to the Branch's head | — (view state) | |
| 3 | **Find in opened folders** | a filter over the entries already read | type → rows that match stay; **Escape** clears it | — (filters what is on screen; folders are not read for it) | **No file in the opened folders matches.** |
| 4 | Folder tree | folders first, then files, by name; folders are read as you open them | click a folder → it opens (read once, then kept); click a file → it opens as a tab | `file list` at the saved id (read; 1000 entries a page) | **Reading**, **Empty folder**, **This folder could not be read**; **Show more entries** reads the next page. Keyboard: arrows, Home/End, type-ahead, Enter |
| 5 | Open files | one tab per open file; README opens by itself on a first visit | click a tab → shows it; **×** (`Close <path>`) → closes it | — | while none is open: **Read-only files** in the strip and **Open a file from the tree** below it |
| 6 | **Code · Blame · History** | the file view; the choice stays as you switch files | switch → the same file in that view (below) | see each view | |
| 7 | Code | the file, line-numbered and highlighted, under its language and path (DSH's code block: **Wrap lines**, **Copy**) | **Show more lines** → the next 1000 lines | `file stat`, `file read` (read; 1000 lines a window) | **Showing lines 1–N.**, **Binary file · `<size>`**, **This path is absent at the selected saved version.**, **A long line was clipped.** |

**Blame** shows who last wrote each line:

![Blame view](img/project-blame.png)

Lines that one saved version wrote form a group, labelled once with that version's
message, id, author (the session or subagent that saved it, by its title) and age; the
newest version on screen has a coloured edge, and a version saved on another Branch says
**from `<branch>`**. Selecting a group switches to **History** with that version selected
(`See what <id> changed in this file`). **Show more lines** reads the next 1000; while
it reads: **Reading who wrote each line**. A blame LayerFS could only partly work out says
**Part of this answer is approximate**. Calls: `file read` and `file blame` for the same
window, `file history` for the versions' times, and `commit get` once per owner to name
the Branch it was saved on (all reads).

**History** (the file's) lists the saved versions that changed this file:

![File history view, numbered](img/project-file-history.png)

| # | Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|---|
| 1 | Version list | newest first: message (**Layer on main** for a publication), id, author, the Branch the version was saved on (when not this one), age; **Added** / **Removed** tags | click → its change on the right, headed `<from id> → <to id>`: removed lines `-`, added `+`, kept lines plain | `file history` (read; 50 a page), and with **Include other branches** `file history --traversal provenance` plus `commit get` once per version saved elsewhere, to name its Branch (read) | **Reading versions of this file**; **Load earlier versions**; **The search stopped early, so earlier versions may be missing.** |
| 2 | **Include other branches** | on: versions saved before a fork or merged in from other Branches too | toggle → the list is read again | `file history` with or without provenance (read) | **No saved versions of this file** |
| 3 | **Compare with: …** | the left side of the diff, **Previous version** by default | pick another listed version → the diff is between those two | `commit diff --path --with patch` (read) | **This version added the file.**, **No content changes**, **Only metadata changed**, **Binary comparison · …** |

## History

![History tab, numbered](img/project-history.png)

The whole saved history of the project as one tree: main's Layers along the bottom in the
accent colour, every other Branch on its own lane above, one leaf per checkpoint in the
order it was saved. It answers "what happened on this project, on which Branch, and what
reached main".

| # | Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|---|
| 1 | History tree | the time axis (`#n · time`), main's Layers (`L1`, `L2`…), Branch lanes (main and the selected Branch in the accent colour, every other family of Branches in one of six muted colours), leaves (checkpoints), rings (merges), dashed lines (publishes to main), a hollow Branch tag (never reached main) | hover → a tip (Branch, `#n`, time, id, message); click a leaf or Layer → selects it and opens its details; drag → pan; scroll → zoom; arrow keys walk the selected Branch, **+** **−** **0** zoom | `branch list`, then `commit list` per Branch (read, below) | a selected Branch and its ancestry stay lit, the rest dims |
| 2 | Branch name tag | the Branch's name at its newest save | click → opens that Branch: its newest save selected (an empty Branch through its fork point); while **Compare with** waits, it completes the pick at that Branch's newest save | `commit list` if not read yet (read) | |
| 3 | Zoom controls (`Zoom history`) | **Zoom out**, `<n> in view`, **Zoom in**, **Whole run** | zoom the axis only (lanes keep their height); **Whole run** fits everything | — (view state) | |
| 4 | **Compare** | compares two versions | → [Compare versions](#modals-opened-here) with main on the left and the selected version (or another Branch) on the right | `commit diff` (read) | disabled with no Branches |
| 5 | Branches (`<n> Branches, main included`) | the Branch count beside a Branch mark | → the Branch finder (below) | — | `<n>+` while more pages are unread |
| 6 | **Refresh** | | reads the Branch list and every Branch whose head moved again | `branch list`, `commit list` (read) | a spinner while a read runs |
| 7 | Legend (`History legend`) | **`<b>` Branches · `<c>` checkpoints · `<l>` Layers** (singular for one), then **Layer on main**, **Checkpoint**, **Merge**, **Publish**, **Never reached main** | — | — | while loading: **Loading checkpoints · `<n>` so far** or **Loading checkpoints · `<n>` of `<total>`** |

**How it loads.** The tree is drawn progressively, most useful first, and never empties
on a refresh:

![History on a first visit, while it loads and draws](img/project-history-loading.png)

1. **Reading history** while the Branch list is read (`branch list`, 100 a page).
2. The lanes come from the Branch list at once; main's and the opened Branch's first
   pages of Commits are read first, the other Branches four at a time (`commit list`,
   20 a page). A Branch whose head has not moved keeps the pages it already has.
3. Every Branch is then read to its fork point in the background, one Branch at a time
   and only while the page is visible (`commit list`, wide pages). The tree waits until
   that is done (or at most 8 seconds), then grows in whole from left to right; the
   count reads **Loading checkpoints · `<n>` so far** meanwhile, and **Stop** holds the
   read where it is.
4. Past 20,000 checkpoints the background read stops by itself; **Load all** (tip:
   *Checkpoints load in the background, newest first. Load all reads the rest of every
   Branch.*) reads the rest. When the read is held, each side Branch's whole count is
   read so the legend can say **`<n>` of `<total>` checkpoints loaded**.

The host keeps every page read at a named Commit (it never changes) and each Branch's
count per head, so a refresh reads only what is new.

![Zoomed in on the tree](img/project-history-zoomed.png)

Zoomed in, each checkpoint is a leaf on its Branch's line; the axis labels every step.

**Commit details.** Selecting a leaf, a Layer or a Branch tag opens a card on the right;
the selected Branch's lane turns to the accent colour:

![Commit details, numbered](img/project-commit.png)

| # | Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|---|
| 1 | Details card (`Commit details`) | **Checkpoint**, **Layer on main**, **Merge** or **Branch head**; the message; **Branch**, **ID** (with copy; **Forked from** for a Branch with nothing saved yet), **Author** (the session or subagent by its title, else the caller), **When**; **Never reached main**; **Base layer**, **Source branch**, **Source commit**, **Merge parent** when they apply | **×** (**Close commit details**) or **Escape** → closes it | `commit get` (read) | **Earlier parent is not loaded: `<id>`** |
| 2 | **Changed paths** | each path with **Added**, **Removed** or **Modified** | click a path → the Files tab opens that file at this commit | `commit diff` against its parent, paths only (read; 100 a page) | **Reading changed paths**, **This commit changed no paths.**, **Initial import.**, **Load more changes** |
| 3 | **View diff** | | → [Changes in `<id>`](#modals-opened-here) | `commit diff --path --with patch` per path (read) | |
| 4 | **Compare with** | | a bar asks **Select another version or a Branch in the graph to compare with `<id>`.**; click a leaf or Layer in the tree, or a Branch name tag (its newest save) → [Compare versions](#modals-opened-here); **Cancel** ends it | — until the second side is picked | |
| 5 | **Export latest `<branch>`** (at a Branch's head) or **Export this version** | copies the files of that version to a new folder on this computer | press → the card shows the export form: **Folder** (**Choose**, or type an absolute path), **Export**; then the progress (**Reading the version**, **Copying files** `<done> / <total>`, **Finishing**) with **Stop**, and **Exported · `<n>` files · `<size>`** | `project stats` for the size, then `project export --branch --at` (read; writes only the new folder) | **Stopped. No files were left behind.**; **Almost done, so it can no longer be stopped.** |

![Compare with waiting for its second side](img/project-compare-pick.png)

**Branch finder.** The Branches button opens a search over every Branch:

![Branch finder](img/project-branch-finder.png)

Type in **Find a branch** to filter; click a Branch to open it in the tree (its newest
save selected). A Branch that others were forked from shows a chevron and its number of
children: click it to fold that family (`Collapse the <name> family`: its descendants
leave the tree, except the selected Branch's own line) or to unfold it again. **Load
more branches** reads the next 100. Folding is view state (no call); opening an unread
Branch reads its first page (`commit list`).

## Workspaces

![Workspaces tab, numbered](img/project-workspaces.png)

What mounts this project right now, and what ran there: the conversation [Workspaces
tab](conversation.md#workspaces) for the whole project. On the left every place that
mounts it, **This computer** (direct host mounts) and each Sandbox, with the project's
Workspaces under it; on the right the chosen Workspace in the same pane a machine's
[Workspaces tab](machine.md#workspaces) shows (see [Sandbox](sandbox.md#workspaces)):
its terminal with the commands every conversation (and its subagents) and other clients
ran there, its changes and its files. There is no replay.

| # | Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|---|
| 1 | Workspace list (**Workspaces** *n*) | how many Workspaces mount the project; with two or more, **Single** / **Split** (tip *Show up to 4 Workspaces side by side: choose them in the list*) | **Split** → choose up to four Workspaces in the list, each in its own pane | `sandbox list --project` (read), then `sandbox get` for each Sandbox (read, kept by the host) | **Nothing mounts `<project>` now**, with **Mount a Workspace** |
| 2 | **+** (`Mount a Workspace`) | mount a Workspace of this project | → [Mount a Workspace](#modals-opened-here) | `sandbox create` for a new Sandbox; `workspace mount` (write) | |
| 3 | Place | **This computer** or a Sandbox: the Sandbox's square with its state dot, name, its machine in grey (a session's own Sandbox by its chat's title, with a small **Session** tag: *This Sandbox belongs to one conversation and is removed when it closes.*), **Ready** or the state word of the machine pages (**Lost**, **Broken**…); its **⋯** (`More for <sandbox>`, shown on hover) holds **Delete Sandbox…** | **Delete Sandbox…** → the [Delete Sandbox dialog](sandbox.md#delete-sandbox) **Delete Sandbox `<name>`?** → deleted, list reread | Delete: `sandbox remove` | **⋯** off while the Sandbox is being removed or gone |
| | Workspace row | name, **↗** when its Branch moved since the mount, and its uncommitted changes as an amber number | click → it opens on the right; hover → its card (Branch, Commit, changes, when and by whom it was mounted, who ran commands) | `workspace status` (read, in the background) for a count not yet known | **Not mounted now** |
| 4 | Workspace pane | name, Branch (a session Branch from before binding by use by its chat's title) and the Commit it sits on; **Commit** once there are changes (tip *Commit `<n>` changed files to the Branch*) | **Commit** → the Commit dialog | `workspace commit` (write) | Commit off with *The Sandbox can’t be reached, so nothing can be committed.* |
| 5 | **⋯** (`More for <workspace>`, [menu](img/project-workspace-menu.png)) | **Copy path**, **Open on machine page**, **Unmount…** | **Unmount…** → **Unmount `<name>`?**, listing what is lost (uncommitted changes, a waiting merge, a running command, another user's mount), then **Unmount** or **Discard and unmount** | `workspace unmount` (write) | |
| 6 | **Terminal** · **Changes** · **Files** | the commands run there since the mount, oldest first (who ran each: a conversation, **You**, **Other clients**), with **All** / **Agents** / **Mine** once agents ran commands; the uncommitted changes (with a count); the Workspace's files | click a tab → that view; **Run again** and **Copy** on a command | `logs.project` (the plugin's call log, host only); `workspace status`, `workspace changes` (read) | **Output not kept for this call.**, **No output.** |
| 7 | Command box | the Workspace folder and a prompt; **Idle** or the running command under it, the Workspace's path on the right | type a command and press Enter → it runs in the Workspace folder; **Keyboard shortcuts** shows the keys | `workspace exec` (write) | |

When more calls exist than the newest 500 shown, a note says **The newest `<n>` calls on
this project and its sandboxes; older ones are on the Logs page**; an older host says
**Restart DeepSeek Harness to see this project’s calls here.**

The list is read again on **Refresh project**, after a Sandbox is deleted, every 15 seconds while the
page is visible, and when a new call creates, removes, mounts or unmounts something. The
calls are reread at most every 3 seconds while new log lines arrive and the page is
visible.

## Sessions

![Sessions tab, numbered](img/project-sessions.png)

The sessions whose own LayerFS calls used this project: a session is listed once its agent
(or one of its subagents) made a call on the project that LayerFS did not refuse. Naming the
project in a message lists nothing. The **Activity** count on the project's Home row counts
the same sessions and opens this page.

| # | Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|---|
| 1 | **New session** (page header) | | Press → an ordinary DSH session opens with the draft *Work on LayerFS project `<store>/<project>`:*; nothing is sent or bound until you send it and the agent's own call uses the project ([Entry points › New session from a project](entry-points.md#new-session-from-a-project)) | — (no LayerFS call) | off while the Store cannot open (**Sessions are unavailable while this Store cannot open**) |
| 2 | **Sessions** *n* · **New session** | the count, and the same **New session** (shown once there is a session) | as above | — | |
| 3 | Session rows | **Session** (the title, **Untitled session** without one), **State**: **Active** while DSH runs a turn in it, else **Idle**, **Interrupted** or **In Store**; **Branch**: the Branch it last wrote in this project (tip *The Branch this session last wrote in this project*; **—** for read-only use); **Latest call** (tip *When this session last called LayerFS on this project*). Running sessions first, then the latest call, newest first | Press a row → the conversation opens in DSH | `sessions.list {project}` (the bindings table, no LayerFS call); `sessions.open` (none when its log is here) | **Interrupted** has its error as the tip |

Empty: **No session has used this project yet** · *A session is listed here once its own LayerFS
call uses this project.* with **New session**. A failed read: **Could not read the sessions**
with **Retry**.

A session listed here may have used other projects too; deleting it (DSH's delete) removes it
from this list and keeps the project and its Branches. When the project is removed, or its
name is made again for a new project, the new project lists none of the old project's sessions.

## Stats

![Stats tab](img/project-stats.png)

How many bytes this project takes in its Store, counted from each save's own counters.

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| The funnel (no title) | **Saved snapshots** (every save's tree, raw) → **New unique** (content first written here) → **Packed** (incl. metadata packs), with the **dedupe** and **compression** ratios between them | — | (from the counts below) | **no repeated content** when nothing deduplicated |
| **Share of `<store>`’s packed data** | the Store's packed total, a bar of this project's share, then **`<project>`’s saves `<bytes>` · `<pct>`%** and the rest (**`<project>`’s Init and publications, `<n>` other projects `<bytes>`**) | **View Store usage** → the Store page's Usage tab | `store get` with stats (read) | **The Store’s totals are unavailable.** |
| Facts | **main, latest** (bytes; tip: files and directories), **Saves** (tip: merges, Branches with saves), **Imported by Init** (raw), **Publications to main** (tip: raw bytes) | — | `project stats` (read) | **main’s tree could not be read** |
| **Packed bytes over history** | a line from the **first save** to now, **`<bytes>` after `<n>` saves** | — | — | **No saves on this project’s branches yet.** |
| **What each save added** | the newest 30 saves as bars (**save** or **merge**), **average**, **largest** | hover a bar → its Branch, message, time and **`<bytes>` packed** | — | |
| Footer | **Counted from each save’s own counters · updated `<ago>`** | **Recount** → counts every save again | `branch list`, `commit list --detail` per Branch (read) | **Counting** while a count runs, with a progress bar above: **Counting this project’s saves for the first time** (or **Counting new saves**), **Branch `<b>` of `<n>` · `<s>` saves read** |

The first visit counts the whole history on the host and the page polls every 1.5 s,
drawing the totals so far. Later visits count only the saves added since, from the
host's kept ledger. A project with no saves yet shows **No saves yet** with its main,
Init, publications and Store size facts: what Init imported belongs to the Store, not to
a save.

## Variants

- **Files and History on a broken Store.** When the project's Store is broken (a
  PostgreSQL Store whose connection needs changing, a Store blocked by a broken machine),
  those two tabs show the Store's word (for example **Broken · connection needs changing**
  or **Blocked · `<machine>` broken**), LayerFS's sentence as its tip, and its one fix
  (see [Fix buttons](components.md#fix-buttons)) instead of failed reads.
- **SQLite or PostgreSQL, the host machine or another machine.** The page is the same; the
  reads go to wherever the Store lives, so a Store on a stopped machine fails its reads
  until the machine runs (see [Needs-you notices](components.md#needs-you-notices)).
- **Agents' Branches.** Agents fork and name their own task Branches; a restore forks
  `<branch>.r<n>`. Sessions from before binding by use have Branches named `dsh.<id>`; the
  views show them as **Session `<id>`** (and **Session `<id>` · restore `<n>`** after a
  restore). The plugin's identity and archive Branches are hidden everywhere. The sessions
  that worked here also show by their titles as the authors of their saves (Blame, file
  History, Commit details) and as the callers in the Workspaces terminal.
- **The same views in a conversation.** A bound session's
  [Files](conversation.md#files) and [History](conversation.md#history) tabs are these
  views, opened on the Branch the session last wrote, while this project is active in its
  picker; its [Workspaces](conversation.md#workspaces) tab lists only its own Workspaces.

## Modals opened here

The shell sets these dialogs' width and margin; only the content inside is ours. On a
coarse pointer every control is a 44 px target, a footer clears the home indicator, and a
long body scrolls between a fixed head and footer (see [Components ›
Dialogs](components.md#dialogs)).

| Modal | Opened by | What it does | LayerFS call | Undo |
|---|---|---|---|---|
| [Confirm dialog](components.md#confirm-dialog) **Delete `<project>`?** | **⋯ › Delete project** | *The project and all its history are deleted from its Store. This cannot be undone.* Type the name (**Type `<project>` to confirm**), then **Delete**; the page closes and its Store opens | `project delete` | none |
| **Changes in `<id>`** | **View diff** in commit details | the commit's changed paths on the left (**`<n>` changed**), the selected path's diff on the right; **Open at this commit** opens the file in Files at that commit | `commit get`, `commit diff` (paths), `commit diff --path --with patch` (read) | — |
| **Compare versions** | **Compare** in the dock, or **Compare with** then a point in the tree | **From** and **To** each a Branch picker at a saved id (`@ <id>`, **Show latest** to go back to its head); **Swap**; **Changed paths** with **`<n>` files changed** (or **Both sides have the same files**), the selected file's diff, **Open at this commit**. (**Only owner changes**, files whose unchanged lines changed owner, shows only when LayerFS reports line owners across a diff; 2.0 does not, so it is hidden) | `commit diff` under `/` (read; 100 a page, **Load more changes**), then `commit diff --path --with patch` per file (read) | — |
| **Mount a Workspace** | **+** on the Workspaces tab, or **Mount a Workspace** when nothing mounts the project | the project fixed at the top; **Sandbox**: the Sandboxes on the machines the project can run on (the Store's machine for SQLite, the attached machines for PostgreSQL; a conversation's own Sandbox is not offered), or **New Sandbox…**; once a running Sandbox is chosen, the Mount form follows (Branch, or fork a new one); **Cancel**, **Mount** (off with **Choose where it runs first**) | `sandbox create` for a new Sandbox; `workspace mount` (write) | **Unmount…** in the Workspace's ⋯ |
| [Delete Sandbox dialog](sandbox.md#delete-sandbox) **Delete Sandbox `<name>`?** | **⋯ › Delete Sandbox…** on a Sandbox (Workspaces tab) | the same dialog as the Store and machine pages: what **Will be lost** (uncommitted changes per Workspace, running commands) or **No uncommitted changes; nothing will be lost**, what is **Not affected** (committed work, still on its Branches) and **Frees *size* of disk space**; **Type `<name>` to confirm** only when something would be lost; **Also unmount Workspaces and stop running commands** when a command runs; **Delete** | `sandbox remove` (`--force` with the box ticked) | none |
| **Unmount `<name>`?** | **⋯ › Unmount…** in the Workspace pane | lists what is lost, then **Unmount** (**Discard and unmount** when it has uncommitted changes) | `workspace unmount` | none |

![Delete project](img/project-delete-confirm.png)

![Changes in a commit, numbered](img/project-diff.png)

![Compare versions, numbered](img/project-compare.png)

![Mount a Workspace](img/project-mount.png)

## States and signals

- **Saved `<id>` · Show latest**: you are reading an older saved version (opened from
  History); the tree and files are frozen there until you go back.
- A dimmed lane in History: not on the selected Branch's line. A hollow Branch tag:
  **Never reached main**. A short dashed stub before a Branch's first leaf: its earlier
  checkpoints are still loading (**Earlier checkpoints are still loading** in its tip).
  A Branch with nothing saved since its fork shows **Started from `<branch>` · `<id>`**
  with **No changes since the fork.**
- **Loading checkpoints · …** with **Stop**: the background read of every Branch; Stop
  holds it, **Load all** resumes it.
- A red line with **Retry** at the top of History: a Branch could not be read; the rest
  of the tree stays. **Couldn’t read project history** with **Retry** when nothing could.
- **Could not read `<what>`** with **Retry** (or a fix): a read was refused; its tip has
  LayerFS's words and code.
- **`<n>` changed** on a Workspace row or pane: uncommitted changes; **Merge waiting**: a
  merge waits to be committed.
- Muted counts and links pass WCAG AA in both themes, and a Branch tag's label picks the
  light or dark ink that reads on its lane colour (see [Components › Text
  contrast](components.md#text-contrast)).

## Where next

- [Store](store.md): the project's Store (the **<store>** crumb, the project line's Store
  button, **View Store usage**).
- [Home › Projects](home.md#projects): every project of this home.
- [Machine › Workspaces](machine.md#workspaces) and [Sandbox](sandbox.md): a Workspace's
  machine (**Open on machine page**).
- [Entry points › New session from a project](entry-points.md#new-session-from-a-project):
  start a conversation on this project.
- [Conversation](conversation.md): a session that used this project (a Sessions row).
- [Logs](logs.md): every call these reads made, tagged with their session.

## Source

- `src/client/storage/ProjectPage.tsx` (page, tabs, project line, delete),
  `ProjectSessions.tsx`, `project-sessions.ts` (Sessions tab, New session),
  `ProjectSandboxes.tsx` (Workspaces tab), `ProjectStorage.tsx` (Stats), `StoragePage.tsx`
  (where it is mounted), `ProjectTable.tsx` (the project rows that open it), `locale.ts`
- `src/client/files/ProjectFiles.tsx`, `BranchPicker.tsx`, `FileTree.tsx`,
  `FileViewer.tsx`, `WindowedText.tsx`, `FileBlame.tsx`, `FileHistory.tsx`,
  `ProjectHistory.tsx`, `HistoryGraph.tsx`, `CommitDiff.tsx`, `BranchCompare.tsx`,
  `api.ts`, `locale.ts`; `src/client/exports/Export.tsx` (Export in commit details)
- `src/client/views/SandboxView.tsx` (the Workspaces list),
  `src/client/machines/WorkspacePane.tsx`, `TerminalPane.tsx` (the Workspace pane),
  `MountForProject.tsx` (Mount a Workspace)
- `src/host/routes/projects.ts` (`history`, `branches`, `listDir`, `file`, `fileQuery`,
  `sandboxes`, `closeSandbox`, `remove`), `project-storage.ts`, `project-exports.ts`,
  `src/host/logs/index.ts` (`logs.project`)
- Shots: `tools/guide/shots/project.mjs`
