# Machine

> **Where:** `LayerFS › Home › Machines › <machine>` · **Opens from:** a machine's name on Home › Machines, the nav bar's crumb switcher, Jump to (**Machines** group), a Store's place link, a Sandbox's **Machine** fact · **Source:** see the end

A machine is where Sandboxes run and where SQLite Stores live: **`macos-host`** (Sandboxes run
directly on this computer's OS; not the LayerFS home, which is this computer's control data), the built-in **docker** machine (LayerFS in a Docker
container) or a VM you create (Lima, Apple Container). Its page answers "is it running, how
full is it, what is on it", and holds every machine action: start, stop, restart to update,
force stop, settings and remove.

![The machine page of docker, numbered](img/machine-overview.png)

| # | Component | What it is |
|---|---|---|
| 1 | Tab bar | **Overview** · **Sandboxes** *n* · **Images** · **Files** · **Log** · **Stores** *n* (Images, Files and Log only when offered, see [Variants](#variants)). At its right end on every tab: the machine's state, its power button (**Start** / **Stop…**) and **Machine actions** (⋯); on Sandboxes, **New Sandbox here** before them |
| 2 | Head | Overview only: the machine's glyph, name (`macos-host` like any machine) and one line: kind (**Docker · Linux namespaces**), ***size* free of *size***, ***n* Sandboxes** |
| 3 | Chips | **Healthy** while nothing needs you, the platform's tool and version (**Docker 29.5.2**), and **LayerFS** on the machine with its worker's uptime |
| 4 | Usage | One row each for processor, memory and data disk: the figure, a bar, its context at the end; **Where it goes** for the disk |
| 5 | Details | The machine's facts in three groups of one-line rows, with **Run diagnostics** and **Update settings…** |

The Overview holds the machine's technical details only, nothing folded. What lives on it, and
how many, is on the Sandboxes and Stores tabs (their counts are in the tab bar).

Above the head is the [nav bar](components.md#nav-bar): `Home › Machines › docker`, whose last
crumb switches to another machine.

## Layout

The tab bar comes first, and its right end keeps the machine's state, its power button and its
⋯ menu in reach on every tab. The head (glyph, name, kind, free space, Sandbox count) opens the
Overview only, so the Sandboxes, Stores, images, files and log get the whole page. Notices about the machine (a start in progress, a platform that is not ready, a
refused action, why it is down) show on every tab, under the bar. A stopped machine says what
that means for what it holds: ***machine* is stopped. Its *n* Sandboxes can’t be used until it
starts; their files are still on disk.** (or **Start it to create Sandboxes or browse its
files.** when it holds none). A machine with less than 8 % of its disk free says ***machine*
has only *size* free. Creating Sandboxes or copying images may fail; delete Sandboxes or
remove images you don’t need to free space.** The page remembers the tab per machine; a link
elsewhere (a Sandbox's **Machine details**, **Open machine log**) can switch it.

### Notices (every tab)

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Startup progress | **Starting machine** / **Creating machine**, the stage now, the elapsed time, and **n steps** done (unfolds) | **n steps** → the completed stages with their times | — (`machine-progress` events of the running `machine start` / `machine create`) | **Startup completed**, **Startup needs attention** (with LayerFS's refusal and **Open machine log**), **Outcome needs inspection** |
| Not ready here | **docker can’t run here now:** *reason*, and **Start opens Docker and waits for its Engine before starting this machine.** when only the Engine is off | The fix steps with commands to **Copy**, **Fix in setup** (a missing Linux bundle), **Choose another socket…** (docker's socket does not answer), **Check again** | **Check again**: `home get`, `machine list`, `machine get`, `sandbox list`, `store list` (read, platforms read fresh) | The power button becomes **Start Docker and machine**, or is hidden |
| Down notice | The state's word (LayerFS's message on hover) and, off the Overview, the fix button | Fix → as the power button | as the power button | **LayerFS can’t read this machine’s record. Run diagnostics to see what is wrong.** for an unreadable record |
| In use | **Close its Sandbox first** / **Close its *n* Sandboxes first** and their names, after a stop LayerFS refused | **Open Sandboxes** → the Sandboxes tab | — | Goes away once those Sandboxes are gone |
| Refusal | LayerFS's code and words for the last action | — | — | |
| **Open machine log** | Under a failed start or a down machine with no fix the page runs | → the Log tab | — | Only with a Log tab |

## Overview

How the machine is doing and how it works, nothing folded; what is on it is on the other tabs.

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Head | Glyph, name, state, kind · ***size* free of *size*** · ***n* Sandboxes**, above the tab bar | — | `home get`, `machine list`, `machine get --with live`, `sandbox list`, `store list` (read: the machines view, polled while the page shows) | **Running**, **Stopped**, **Starting…**, **Stopping… *n*s**, **Needs repair**, **Docker not running**, **Unavailable** |
| Power button | See the key table (1) | **Stop…** → **Stop *machine*?** (**Its running Sandboxes stop with it and running commands are interrupted. Uncommitted changes stay on disk and are there when it starts again.**) → **Stop** | `machine stop` | Off while another power action runs; a press right after the button changed does nothing |
| | | **Start** → starts it, with startup progress | `machine start` | |
| | | **Start Docker and machine** → opens Docker Desktop, waits for its Engine, then starts | `machine start` (Docker Desktop is launched by the host first) | macOS docker with the Engine down |
| | | **Start with this build** (a broken machine: a worker of another build, not answering or failed) → **Start *machine* with this build?** (names the Sandboxes it closes, and the build it starts: **It starts the worker from dsh's LayerFS CLI: commit *c* · bundle *b*.**, with **Its worker runs build *w* now** for a worker of another build) → **Start with this build** | `machine start` (replaces the worker, closes the Sandboxes on it) | A fix `machine stop && machine start` runs as a restart only with no Sandbox on the machine. A worker of another build also shows **Worker *w*, dsh's CLI *b*** under the state (here, on the Machines list row and in its Peek) and on Home (**machine runs another LayerFS build than dsh's CLI**, **Start *machine* with this build…** behind the same confirm) |
| | | **Check** (an unknown or unresolved state) → reads the machines again | `machine list`, `machine get` (read) | |
| ⋯ **Machine actions** | **Diagnose**, **Force stop…**, **Update settings…** (docker), **Remove machine…** | See [Machine menu](#machine-menu) | | **Remove machine…** off on a built-in machine |
| Chips | **Healthy** (green), the tool (**Docker 29.5.2**, only where the platform names one), **LayerFS 2.0.0 · up 20 min** (the worker's version and uptime; the home's LayerFS on the host) | — | the machines view; the worker from the sampler | **Healthy** only while nothing needs you |
| Usage card | Rows: **Processor** (a share in %, ***n* processors**), **Memory** (used **of** total, **% used** · **Sandboxes use** *size*), **Data disk** (free **free of** total, a bar split into **LayerFS** and **not LayerFS** with its key under it; the filesystem and **inodes free** in the label's tip) | **Where it goes** → Disk space dialog | — (the host's metrics sampler: it reads `machine stats` once per machine every 15 s; the page asks the sampler's memory) and `machine stats --with space` for the disk split (read, kept a minute) | a value LayerFS did not read says **Not read** and why; **Needs a second sample** for the processor at first; no Processor row on macOS (LayerFS cannot read it) |
| Fact row | Without `machine stats`: **Free disk**, **CPU and memory** as the record was created (**allocated**), the tool version and LayerFS on the machine | — | the machines view (read) | Older CLIs only |
| Details card · Machine | **Platform** (**Docker · Built in**), **Readiness** only when it is not ready (missing pieces, **Its VM is gone from this computer**), **Down because**, **Operation**, **Fix** (a line to copy) | — | the machines view (read) | |
| Details card · Sandboxes | **Sandboxes run as**, **Files reach them over** (FUSE, loopback NFS), **PostgreSQL Sandboxes** | — | the machines view | |
| Details card · Store calls and connection | **SQLite calls run in** (**LayerFS service on the machine**), **PostgreSQL calls run in**, **Docker socket** (docker; the full path in its tip) or WSL distribution | — | the machines view (read) | |
| **Run diagnostics** | | Press → the Doctor page runs this machine's checks | `machine doctor` (on the Doctor page) | Off while it starts |
| **Update settings…** | docker only | Press → [Settings dialog](#settings-dialog) | — | |
| Danger zone | Under Details, a created VM only: **Remove *name*…** | Press → [Remove dialog](#remove-dialog) | — | Off with why while it holds Stores or Sandboxes, or while its record is unreadable |

### Host machine Overview

The host machine (**This Mac**, `macos-host`; `linux-host` on Linux) shows what runs on this
computer in place of its free disk and the platforms it could run.

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Head | `macos-host` · **runs Workspaces as your processes** (on Linux **…, Sandboxes isolated** and ***n* Sandboxes**) · **hosts *n* machines** · **LayerFS** *version* | — | the machines view (read) | |
| Usage · **Host Workspaces** | The first row, where macOS has no Processor: ***n* of *capacity* mounted** over a bar; busy or idle (**All idle**, ***n* running commands**) · uncommitted files (**all clean**); ***n* of *m* Store daemons running** | — | `sandbox get host` with the Workspaces' activity (read) | **None mounted** before the first mount |
| **Running here** · Host Workspaces | One row per host Workspace: name, project, uncommitted files (**Clean**), **Daemon runs** / **No daemon** (its Store's daemon); a line when a Store's daemon has ended | **Open the host Sandbox ›** → the host Sandbox's page, with its Store daemons | `sandbox get host` (read) | **Nothing mounted here yet…** before the first mount |
| **Running here** · Machines it runs | Every other machine: name, state, kind and memory, ***n* Sandboxes**; then each platform that creates machines and has none: **Can run here · none created**, or **Needs** *pieces* | Click a name → that machine's page | the machines view, `home get --with platforms` (read) | |
| **Mount a Workspace…** | In Running here's head, with host mode | Press → the Mount a Workspace dialog on this computer | `workspace mount … --host` | |
| **New machine** | In Running here's head | Press → [Add machine dialog](#add-machine-dialog) | — | |
| Details | **This computer** (**Platform**, **Readiness**), **Host Workspaces** (**Run as**, **Files reach them over**, **Idle daemons end after** with writeback: **60 s · no writeback over NFS**), **Store calls** (**SQLite and PostgreSQL calls run in** when both match) | **Run diagnostics** | the machines view (read) | |

### Disk space dialog

![Where the disk of docker goes](img/machine-space.png)

**Where the disk of *machine* goes**: free of total, one bar split by part, LayerFS's parts
(**Stores**, **Workspace write layer**, **Sandbox files**, **Sandbox runtime**, **Image cache**,
**Logs and records**), each with what frees it; **Not LayerFS** with the command that shows it
(`docker system df`, with **Copy**); **Free** with when the warning starts (**The machine warns
below 15 % or 5 GiB free, and calls it almost full below 5 % or 2 GiB.**); then **Largest
Stores** and **Largest Sandboxes**, linking to their tabs (a gone Sandbox's folder is marked).
Nothing here removes anything.

| Component | Interaction → result | LayerFS call |
|---|---|---|
| The dialog | Opens → reads where the disk goes; again every minute while open | `machine stats --with space` (read, the host keeps an answer a minute) |
| **Refresh** | Reads now, past the host's minute | `machine stats --with space` (read, `?fresh=1`) |
| **Stores tab** / **Sandboxes tab** | Closes the dialog on that tab | — |
| A Sandbox row | Opens that Sandbox's page | — |

A stopped machine is not asked (**Not read: the machine is not running.**); a refused read keeps the last
answer with its time and LayerFS's code.

## Sandboxes

![docker › Sandboxes, numbered](img/machine-sandboxes.png)

Every Sandbox on the machine, in the [Sandbox list](components.md#sandbox-list) without its
Machine column: what each one is doing, what is uncommitted, and how much disk it takes.
Pressing a row opens its Peek.

| # | Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|---|
| 1 | Search, filter and **Sort** | **All** *n*, **Running** *n*, **Needs attention** *n*; **Recent activity**, **Name** | As in the [Sandbox list](components.md#sandbox-list) | — (view state) | |
| 2 | **New Sandbox here** | | Press → [New Sandbox dialog](#new-sandbox-dialog) with this machine chosen | — | Off with **Wait until the machine finishes starting or stopping** |
| 3 | Rows | **Sandbox**, **Activity**, **Uncommitted**, ⋯ | Press → the Peek; ⋯ → **Terminal**, **Files**, **View details**, **Copy name**, **Delete…** | `sandbox list` (read); `GET /api/sandbox-activity` and `GET /api/machines/:id/sandbox-space` (read) | **Stopped unexpectedly** rows first, under **Needs attention** |
| | Creating row | A Sandbox being created: its phase in words and a bar while the image copies | Failed: **Retry**, **Free space** (no room), LayerFS's fix, or dismiss | **Retry**: `sandbox create`; dismiss: — (host only) | |
| | Empty | **No Sandboxes yet** with **New Sandbox here**, or **No matching Sandboxes** with **Clear filters** | | | |

A Sandbox on a stopped machine shows **Machine stopped** and **Waiting for its machine**; the
tab carries no warning for it, because the machine's own notice already says so.

### New Sandbox dialog

![New Sandbox on docker](img/machine-new-sandbox.png)

**New Sandbox**: one dialog wherever it opens (this tab, the Machines board, an image card,
Home's Sandboxes tab, **Add › New Sandbox**, **Continue in a new Sandbox** on a stopped
Sandbox). A Sandbox belongs to no project: it asks only where it runs, and the project is
chosen later, when a Workspace is mounted in it. **Continue in a new Sandbox** is the
exception: it carries a project and a Branch over and mounts that Branch once the Sandbox runs.

Which machine it starts on: the machine of the page it opened from (this machine; a
Sandbox's machine; the machine of a SQLite Store, from its Store or project page), else the
machine the last New Sandbox used in this browser, else the host machine.

| Component | Interaction → result | LayerFS call | States |
|---|---|---|---|
| **Machine** | The machine it runs on, with ***size* free**: fixed when opened from a machine page or an image card, else a choice of the machines that run Sandboxes. **Workspaces from any project can be mounted into it later.** | — (the machines view) | **Starts when you create the Sandbox** for a stopped machine; **Almost full · *size* free**. Continuing a SQLite project: fixed to its Store's machine (**A SQLite project’s Sandbox runs on the machine that holds its Store.**) |
| **Image** | The images a Sandbox here starts from at once, and this computer's Docker images LayerFS can copy (**From Docker on this Mac**); greyed rows say why | `machine get`, `machine images --with docker`, `sandbox list` (read) | **Loading images from *machine*** while the chosen machine's are read (another machine's answer is never shown for it). On the macOS host machine (host processes, `backend: process`): **Sandboxes on this Mac use its own system.** instead; the Linux host machine uses images |
| **Name** | 1–63 lowercase letters, digits, dots, underscores or hyphens; a free *sandbox-n* (or *project-n* when continuing) is suggested | — | A taken name is refused |
| **Workspaces per Store** | Optional, 1–256: how many Workspaces of one Store this Sandbox can hold at once | — | Empty uses the machine's setting, else 16 |
| **Create** / **Start and create** / **Free space** | Creates in the background: the dialog closes and the create shows as a row at the top of Home's Sandboxes list. Opened from **Add** on any other page, Center opens that list (a machine page shows the row in its own list) | `sandbox create [--mount <branch>]` (`machine start` first for **Start and create**) | **Free space** when the chosen Docker image does not fit: opens [Free space](#free-space-dialog) over the dialog |
| **Read Sandbox** | After an uncertain create: reads the Sandbox before creating another | `sandbox get` (read) | |
| **Cancel** | Closes | — | |

Opened from a stopped Sandbox, it says **Uncommitted changes in *old* won’t carry over.**

## Stores

The Stores on this one machine, as a list that leads to each Store's own page. Pick the kind
(**SQLite** *n* **Store · *size*** / **PostgreSQL** *n* **Stores**); each Store is then one
row: **Name**, **Projects**, **Size** and **Open in Stores**. A note says **A Store’s contents
and actions live on the Stores page; this lists the Stores on this machine.** **Push a Store
here** (SQLite) and **+ Attach Store** (PostgreSQL) stay on the tab. Details:
[Store › Machine › Stores tab](store.md#machine--stores-tab) (screenshot
`store-machine-board.png`).

## Images

Only on a machine that starts its Sandboxes from an image it keeps a copy of: docker, created
VMs, and the Linux host machine, whose Sandboxes run in Linux namespaces. The macOS host machine has no
**Images** tab, because its Sandboxes use the Mac's own system.

![docker › Images, numbered](img/machine-images.png)

| # | Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|---|
| 1 | Image space | **Image space on *machine***: the images' size of the disk, a bar per image, **everything else**, free, and how many more images this Mac's Docker has | — | `machine stats` (the sampler) and the images read below | |
| 2 | Image card | Badge, name and tags, where it came from (**bundled with LayerFS**, **copied from Docker**, **built into this machine**), **default**, **On disk**, **Sandboxes**, **Last used** | — | `machine get`, `machine images --with docker`, `sandbox list` (read; again after a create, a start, a copy and on window focus) | **Copying** / **Partly copied** with LayerFS's fix on hover |
| 3 | **New Sandbox** | On a usable image | Press → New Sandbox with that image chosen | — | |
| | **Remove** | On a copied image no Sandbox uses | Press → removes it from the machine (Docker keeps its copy) | `machine prune <machine> <image>` | Refused images say **Not removed**, with **Open Sandboxes** when a Sandbox holds one |
| | **Free space…** | Shows when an image can be removed | Press → [Free space dialog](#free-space-dialog) | — | |
| 4 | Note | **Images are copied here from Docker once. Removing one never touches Docker.** or **Start *machine* to remove images.** | — | — | |
| | **Restart to update** | **LayerFS on docker is out of date. Restart it to use images.** | Press → stops and starts the machine, then reads the images again | `machine stop`, then `machine start` | |
| 5 | Search | **Search Docker images** (more than six) | Type → filters the list | — | |
| 6 | **Refresh** | | Reads the images again | `machine images --with docker` (read) | |
| 7 | **Copy** | Per Docker image: its size and **needs *size* free** (**not enough** in amber) | Press → copies it to the machine in the background: a bar and a percentage | `machine load-image` | A failed copy shows its reason and **Dismiss** (host only); **Start *machine* to copy images to it.** while stopped; images that cannot run here are dimmed with why |
| | Build hint | **Build your own with `docker build -t my-image .` then press Refresh…** | **Copy command** | — | |

### Free space dialog

**Free space on *machine***: **Remove images no Sandbox uses. Docker keeps its copies.** One
checkbox per removable image, the unused ones ticked, those in use off (**In use by *n***), and
what the choice frees (against what a create needs, when opened from one).

| Component | Interaction → result | LayerFS call |
|---|---|---|
| Image checkboxes | Tick or untick | — |
| **Remove 1 image** / **Remove *n* images** | Removes the ticked images; refused ones stay with **Not removed** | `machine prune <machine> <image>` per image |
| **Cancel** | Closes | — |

## Files

Only when the pinned CLI can list a machine's files. Read-only: nothing here changes a file.

![docker › Files, numbered](img/machine-files.png)

| # | Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|---|
| 1 | View | **LayerFS folders** (LayerFS's own folders by role: **Data disk** with free space, **Stores**, **Sandbox records**, **Sandbox run folders**, **Sandbox images**, **Logs**, **LayerFS state**, **LayerFS bundle**) and **Whole filesystem (/)** when offered | Click → that view; each keeps its own place | `machine files <machine>` (read: its roots) | |
| 2 | Path | The path shown, editable (**Paste or type a path, such as /etc/hosts**) | Type a path | — | **A path here starts with /.**; a path that cannot be opened falls back to the root: ***path* could not be opened (…). Showing *root* instead.** |
| 3 | **Go to path** | | Opens that folder as the tree's top (a breadcrumb leads back) or that file | `machine files <machine> <path>` (read) | |
| 4 | **Refresh** | | Reads the open folders again; nothing polls | `machine files` (read) | |
| 5 | **Filter loaded entries** | | Type → filters what was read | — | |
| | Mounted Workspaces | Above the tree, at the top: each Workspace mounted on this machine (name, Sandbox · Branch, its changes) under **In *folder***, the folder the LayerFS folders are named from (**store** *Stores*, **sandbox** *Sandbox records*, …) | Click → opens the folders down to it in the tree; **Open in Workspaces** → that Workspace's Files tab | `sandbox get` (read) | Where it is mounted it is tinted, and each folder leading to it counts the Workspaces below |
| 6 | Folder row | A folder, its size or free space | Click → opens it, one page at a time (**More entries**) | `machine files <machine> <path> --depth --limit --cursor` (read) | A read longer than 1 s shows its seconds and **Cancel** (host only); restricted, unreadable, system, mount and link rows cannot be opened, except a mounted Workspace: it opens as it is now, each changed entry marked **A**, **M** or **D** (struck through) and a folder showing how many changes are below it (`workspace changes --path`, `file list --at`) |
| | File view | The file's text, a window at a time | Scroll → the next window | `machine files <machine> <path> --byte-offset --byte-length` (read) | Binary and empty files say so; a log file offers **Read in the Log tab** ; a mounted Workspace's file shows as it is now, or modified as **Now** / **Diff** |

## Log

Only when the pinned CLI has the call and LayerFS says this machine has a log.

![docker › Log, numbered](img/machine-log.png)

The machine's log, followed live. Every part is the [log pane](components.md#log-pane).

| # | Component | Interaction → result | LayerFS call |
|---|---|---|---|
| 1 | **Find in loaded lines** | Type → matches highlighted, **n of m**, ↑/↓ or Enter/Shift+Enter | — |
| 2 | Status | **Following · *n* lines loaded**, **Not reading** (machine stopped), **Stopped reading** | — |
| 3 | **Wrap** | Toggles line wrap (remembered) | — |
| 4 | **Copy** | Copies the selection, or every loaded line | — |
| 5 | **Read again** | Reads now | `machine log` (read) |
| 6 | Lines | Follows while at the bottom; **↓ *n* new lines** otherwise; **Earlier lines** at the top | `machine log --cursor --limit` (read, every 2–10 s while the tab shows) |

A stopped machine shows **Unavailable · The machine is stopped, so its log can’t be read.
Lines read earlier stay below.** with the Start button.

## Machine menu

![The machine menu of docker](img/machine-menu.png)

On this page the head's ⋯ is **Machine actions**: **Diagnose** (the Doctor page runs this
machine's checks), **Force stop…**, **Update settings…** (docker) and **Remove machine…**
(off on a built-in machine). Power is the head's own button. The Machines board's row menu is
[Components › Machine menu](components.md#machine-menu).

### Stop dialog

![Stop docker?](img/machine-stop.png)

**Stop *machine*?** **Its running Sandboxes stop with it and running commands are interrupted. Uncommitted changes stay on disk and are there when it starts again.** **Stop** runs `machine stop`; **Cancel** closes.

### Force stop dialog

![Force stop docker?](img/machine-force-stop.png)

**Force stop *machine*?** **Running commands and Sandboxes on *machine* will stop. Uncommitted
Workspace changes may be lost. The machine, Stores and committed project history are kept.**
(host machine: **Stop LayerFS-managed Sandboxes and running commands on this computer, and
stop its host machine until it is started again. The computer itself stays running…**). **Force stop** runs `machine stop --force`; **Cancel**
closes.

### Settings dialog

![Update settings of docker](img/machine-settings.png)

**Update settings** for docker: the **Docker socket** LayerFS uses. **Automatic** (LayerFS
chooses at the next start: `DOCKER_HOST`, the current Docker context, else
`/var/run/docker.sock`) or one of the sockets LayerFS found, each with its source and
whether it answers; one this user may not open gets the docker-group fix to copy. A note says
the docker machine starts afresh on another socket. **Save** runs `machine update docker
--docker <socket>` (an empty value clears it back to Automatic); the WSL distribution field
shows on Windows hosts only.

### Remove dialog

For a created VM (or a built-in whose record LayerFS says to remove).
**Remove *name* and its disk?** When the machine still holds Sandboxes or Stores, the dialog
lists them (**Sandboxes to close (*n*)**, **Stores to delete (*n*)**), asks **Type *name* to
confirm**, and **Remove everything** runs, in order: `sandbox remove --force` per Sandbox,
`store remove` per Store, then `machine remove`. A failure says **Stopped at:** *step*.
Otherwise **Remove** runs `machine remove` alone. It cannot be undone.

## Machines board

`LayerFS › Home › Machines`: every machine in one table, those that need you first. A row
opens (▸) to show what the machine holds; its name opens the machine page.

![Home › Machines with docker open, numbered](img/machine-board.png)

| # | Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|---|
| 1 | ▸ / ▾ | | Click (or click the row) → shows or hides what it holds; remembered in this browser | — | Open by default when the machine needs you, is starting, or is the only one |
| 2 | Name | Glyph, name (`macos-host` like any machine) and **kind · runtime** (**Host · Host processes**) | Click → the machine page | `home get`, `machine list`, `machine get --with live`, `sandbox list`, `store list` (read) | |
| 3 | **State** | The state chip | — | as above | **Running**, **Stopped**, **Needs repair**, **Docker not running**, **Unavailable**, … |
| 4 | **Memory** | A bar and **% of total** (used of total on hover) | — | — (the sampler's `machine stats`) | Amber past 75 %, red past 90 %; the allocated memory, muted, when not read |
| 5 | **Disk** | A bar and **LayerFS *size* · *size* free** | — | `machine stats --with space` (read, kept a minute) | Amber below 8 % free; a blocked machine shows why here instead |
| 6 | **Holds** | ***n* Stores** / ***n* Sandboxes** (those being created count) | — | — | **No Stores**, **No Sandboxes** |
| 7 | Power | An icon button: **Start** / **Stop** | Press → as on the machine page (**Stop** asks **Stop *machine*?** first) | `machine stop` / `machine start` | — |
| 8 | ⋯ | [Machine menu](components.md#machine-menu) with **Open** first | | | |
| 9 | **Add Store** | In the open row's Stores column | Press → Storage's Add a Store to *machine* | see [store.md](store.md#machine--stores-tab) | Hidden on a blocked machine |
| 10 | **New Sandbox** | In the Sandboxes column | Press → [New Sandbox dialog](#new-sandbox-dialog) | — | Off while a start or stop runs |
| 11 | Sandbox row | Name, **n/16 Workspaces**, state (**Running**, **Stopped unexpectedly**, **Machine stopped**, …) | Click → the Sandbox page; its ⋯ → **Open**, **Delete Sandbox…**, **Force delete Sandbox…** | `sandbox remove` (`--force`) | **Stopped unexpectedly** first, red |
| | Store row | Name, size or **PostgreSQL** | Click → the Store page; its ⋯ → the [Store menu](components.md#store-menu) | | |
| 12 | **New machine** | On the tab bar, always; off with the reason as its tip while no platform can create one | Press → [Add machine dialog](#add-machine-dialog) | — | |
| | **Diagnose this host** | The **</>** button at the right end of the tab bar, beside **New machine** | → the Doctor page runs the host's checks | `home doctor` (on the Doctor page) | |

An open row also shows why a machine is blocked (with its fix steps), why it is down with
**Run diagnostics**, a refused action, and a start in progress.

### Add machine dialog

![Add a machine, with the Lima form open](img/machine-add.png)

**Add a machine** — **The machines this computer can run: the built-ins are detected, a VM is
created.** One row per platform at its step of readiness.

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Built-in row | **This Mac** (OS, arch, **runs unisolated**), **Docker** (version): **Built in** and the machine's state | — | `home get --with platforms` (read, with the machines view) | |
| VM row | **Apple Container**, **Lima** with what it is and its version | **Create** → opens its form in the row | — | |
| Not-ready row | A tag (**Needs install**, **Needs setup**, **Not running**, **Needs runtime**) and one button (**Install**, **Set up**, **Start**, **Fix in setup**) | The button → what to do, commands to copy, **Check again** (or the Set up LayerFS dialog) | **Check again**: the machines view read with fresh platforms | |
| **Not available on this computer (*n*)** | Platforms this computer can never run, with why | Click → unfolds | — | |
| VM form | **Name** (a free one suggested), **CPUs**, **Memory**, **Disk** (**Holds its Stores**), from LayerFS's defaults; a line with this computer's room and what other VMs use (a warning, never a refusal, when it asks for more) | **More** › **Use stock image** | the sampler's `machine stats macos-host` for the room line | |
| **Create** | | Creates the VM, with startup progress; the dialog stays open (**Keep this dialog open while the machine is being created.**), then the new machine's page opens | `home get` (its declared options), then `machine create <name> <platform> --cpus --memory --disk [--os-image stock]` | A failure offers **Inspect current state** (`machine get`) and **View machine and removal options** |
| **Cancel** | | Closes the form | — | Off while creating |

## Variants

- **`macos-host`** / **`linux-host`** ([screenshot](img/machine-host.png)): the host machine, this
  computer itself. **Start** / **Stop** like any machine (stopping it stops its Sandboxes
  until it is started again; the computer keeps running), no Processor column on macOS, no **Log**, no **Update
  settings…**, and **Remove machine…** off with **Built in · can’t be removed**. Its **Images** tab
  depends on how its Sandboxes run: the macOS host machine runs them on the Mac's own system and
  has none, a Linux one runs them in namespaces and has it. **Force stop…** shows while it has
  Sandboxes, with the host machine's wording. Its Overview shows what runs here: see
  [Host machine Overview](#host-machine-overview).
- **docker**: **Update settings…** for the socket; with the Docker Engine down on macOS the
  state is **Docker not running** and Start becomes **Start Docker and machine**. Remove is off
  unless LayerFS's own fix removes its record.
- **Created VMs** (Lima, Apple Container): **Start** / **Stop** (**Stop (shut down the VM)**
  when LayerFS on it does not answer), a Danger zone under Details with **Remove *name*…**,
  **Remove machine…** in the menu, no settings.
- **Tabs that only show sometimes**: **Images** needs a CLI with Sandbox image copies (image
  stage 1) and a machine whose Sandboxes start from an image (not the macOS host machine, which
  runs them on the Mac's own system); **Files** needs the CLI's
  `machine files`; **Log** needs the CLI's `machine log` and a machine LayerFS says has
  a log (`supports: log`). Nothing is decided by the platform's name.
- **Older CLIs** without `machine stats`: the Usage card becomes a fact row of recorded
  sizes; without `machine stats --with space` there is no disk split, **Where it goes** or
  **On disk**.

## Modals opened here

| Modal | Opened by | What it does | LayerFS call | Undo |
|---|---|---|---|---|
| [Disk space](#disk-space-dialog) | **Where it goes** | Shows where the data disk goes | `machine stats --with space` (read) | — |
| [New Sandbox](#new-sandbox-dialog) | **New Sandbox** (tab, board, image card) | Creates a Sandbox | `sandbox create` (`machine start` first) | Delete the Sandbox |
| [Free space](#free-space-dialog) | **Free space…**, New Sandbox, a create that ran out of room | Removes unused image copies | `machine prune` | Copy the image again |
| Stop *machine*? | **Stop…**, the board's **Stop** | Stops the machine and its Sandboxes | `machine stop` | Start it |
| [Force stop](#force-stop-dialog) | ⋯ › **Force stop…** | Stops the machine and everything on it | `machine stop --force` | Start it; uncommitted changes are lost |
| [Settings](#settings-dialog) | ⋯ / Details › **Update settings…** | Changes docker's socket | `machine update` | Save the old value |
| [Remove](#remove-dialog) | ⋯ › **Remove machine…**, Danger zone | Deletes the VM (and what it holds) | `sandbox remove --force`, `store remove`, `machine remove` | None |
| [Add machine](#add-machine-dialog) | Home › Machines › **New machine**, **Add** › **New machine** | Creates a VM | `machine create` | Remove it |

## States and signals

- **Healthy** in the chips: nothing on this machine needs you. A disk getting full
  colours the card amber or red and adds a notice; **Where it goes** says what to free.
- **Not read** with a reason: LayerFS did not read that value (a stopped machine, an older
  LayerFS on the machine, a value macOS does not report). It is never shown as 0.
- **Space**: the head's ***size* free of *size*** and the Space bar turn amber when less than
  8 % of the disk is free, and a notice says what to free.
- **Close its *n* Sandboxes first**: LayerFS refused a stop while Sandboxes run. Close them
  (or **Force stop…**) and try again.
- A power button that does nothing for a moment after it changed is the press guard: a press
  that lands on a button that just moved under the pointer is ignored.
- **Docker not running** (dashed chip): Docker Desktop is closed; Start opens it first.
- **Unavailable** with a reason: the platform is not ready on this computer; follow the fix
  steps and **Check again**.

## Where next

- [Sandbox](sandbox.md): a Sandbox on this machine.
- [Store](store.md): a Store on it, and its [Stores tab](store.md#machine--stores-tab).
- [Components](components.md): [machine menu](components.md#machine-menu),
  [Sandbox list](components.md#sandbox-list), [log pane](components.md#log-pane).

## Source

`src/client/machines/`: `MachineDetail.tsx`, `MachineTabs.tsx`, `machine-tabs.ts`,
`Overview.tsx`, `Spec.tsx`, `Readiness.tsx`, `needs.ts`, `MachineStats.tsx`,
`MetricsViews.tsx`, `SpaceDialog.tsx`, `SpaceViews.tsx`, `SandboxCards.tsx`, `SandboxList.tsx`,
`SandboxPeek.tsx`, `DeleteSandbox.tsx`, `TabWarnings.tsx`, `states.tsx`, `Sandboxes.tsx`,
`MachineImages.tsx`, `ImageMenu.tsx`, `images.ts`, `InspectFiles.tsx`, `inspect-files.ts`,
`LogPane.tsx`, `log-model.ts`, `parts.tsx`, `Board.tsx`, `Inventory.tsx`,
`AddMachineDialog.tsx`, `controller.ts`, `locale.ts`. Host: `src/host/routes/machines.ts`,
`metrics.ts`, `image-loads.ts`, `projects.ts` (`createSandbox`, `sandboxActivity`).
