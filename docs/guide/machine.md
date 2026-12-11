# Machine

> **Where:** `LayerFS › Home › Machines › <machine>` · **Opens from:** a machine's name on Home › Machines (or **Open** in its Peek), the nav bar's crumb switcher, Jump to (**Machines** group), a Store's place link, the host machine's **Running here** list · **Source:** see the end

A machine is where Sandboxes run and where SQLite Stores live: the built-in **docker** machine
(LayerFS in a Docker container), a VM you create (Lima, Apple Container), or the host machine,
this computer itself (**This Mac**, `macos-host`). Its page answers "is it running, how full is
it, what runs on it", and holds every machine action: start, stop, force stop, settings, its
log and remove.

A machine's page has a head (name, state, resources, power and ⋯) and three tabs:
**Workspaces** (every Sandbox on it with its Workspaces, see [Sandbox](sandbox.md)),
**Stores** and **Images**. The host machine is laid out differently: see
[Host machine](#host-machine).

![The machine page of docker, numbered](img/machine-page.png)

| # | Component | What it is |
|---|---|---|
| 1 | Name and state | The machine's glyph, its name and its state as a dot and a word (**Running**, **Stopped**, **Starting…**, …) |
| 2 | Kind | **Docker · Linux namespaces** (platform and how its Sandboxes run), then ***n* Sandboxes** |
| 3 | Resources | One quiet line: ***n* cores**, **Memory** with a small meter and *used* / *total*, **Disk** with a meter and ***free* free of *total***; the disk figure opens the [Disk space dialog](#disk-space-dialog) |
| 4 | Power | **Stop** while it runs, **Start** while it is stopped |
| 5 | ⋯ **Machine actions** | The [machine menu](#machine-menu) |
| 6 | Tab bar | **Workspaces** · **Stores** · **Images** (Images only on a machine that keeps Sandbox images) |

Above the head is the [nav bar](components.md#nav-bar): `Home › Machines › docker`, whose last
crumb switches to another machine.

## Layout

The head tops every tab, so the machine's state, resources, power button and ⋯ menu are always
in reach. Notices about the machine show under the tab bar on every tab. A stopped machine says
what that means for what it holds: ***machine* is stopped. Its *n* Sandboxes can’t be used
until it starts; their files are still on disk.** (or ***machine* is stopped. Start it to
create Sandboxes or browse its files.** when it holds none), with **Start machine**. A machine
with less than 8 % of its disk free says ***machine* has only *size* free. Creating Sandboxes
or copying images may fail; delete Sandboxes or remove images you don’t need to free space.**
with a button to its Images tab. The page remembers the tab per machine; **Workspaces** is
the first one.

### Notices (every tab)

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Startup progress | **Starting machine** / **Creating machine**, the stage now, the elapsed time, and **n steps** done (unfolds) | **n steps** → the completed stages with their times | — (`machine-progress` events of the running `machine start` / `machine create`) | **Startup completed**, **Startup needs attention** (with LayerFS's refusal and **Open log**) |
| Not ready here | ***machine* can’t run here now:** *reason*, and **Start opens Docker and waits for its Engine before starting this machine.** when only the Engine is off | The fix steps with commands to **Copy**, **Check again** | **Check again**: `home get`, `machine list`, `machine get`, `sandbox list`, `store list` (read, platforms read fresh) | The power button becomes **Start Docker and machine**, or is hidden |
| Down notice | The state's word (LayerFS's message on hover) | **Open log** when LayerFS gave no fix the page runs | `machine log` (read, in the log dialog) | **LayerFS can’t read this machine’s record. Run diagnostics to see what is wrong.** for an unreadable record |
| In use | **Delete its Sandbox first** / **Delete its *n* Sandboxes first** and their names, after a stop LayerFS refused | **Open Workspaces** → the Workspaces tab | — | Goes away once those Sandboxes are gone |
| Refusal | LayerFS's code and words for the last action | — | — | |

## Head

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Name and state | Glyph, name, state dot and word | — | `home get`, `machine list`, `machine get --with live`, `sandbox list`, `store list` (read: the machines view, polled while the page shows) | **Running**, **Stopped**, **Starting…**, **Stopping…**, **Needs repair**, **Docker not running**, **Unavailable** |
| Kind | Platform · how Sandboxes run, ***n* Sandboxes** | — | the machines view (read) | |
| Resources | Cores, memory used of total, disk free of total | The disk figure (tip **What uses this disk**) → [Disk space dialog](#disk-space-dialog) | — (the host's metrics sampler reads `machine stats` once per machine every 15 s) | **Not reported** for a value LayerFS did not read; ***size* allocated** (the record's sizes) before the first sample |
| Power | **Stop** / **Start** | **Stop** → **Stop *machine*?** → **Stop**; **Start** → starts it, with startup progress | `machine stop` / `machine start` | **Start Docker and machine** (macOS docker with the Engine down: opens Docker Desktop, waits for its Engine, then starts); off while another power action runs |
| ⋯ **Machine actions** | See [Machine menu](#machine-menu) | | | |

### Disk space dialog

![Where the disk of docker goes](img/machine-space.png)

**Where the disk of *machine* goes**: the filesystem and what it is, when it was read; free of
total, one bar split by part, LayerFS's parts (**Stores**, **Sandbox files**, **Sandbox
runtime**, **Image cache**, **Logs and records**, and **Workspace write layer** when there is
one), each with what frees it; **Not LayerFS** with the command that shows it
(`docker system df`, with **Copy**); **Free** with when the warning starts (**The machine warns
below 15 % or 5 GB free, and calls it almost full below 5 % or 2 GB.**); then **Largest
Stores** and **Largest Sandboxes**, linking to the **Stores tab** and **Workspaces tab**.
Nothing here removes anything.

| Component | Interaction → result | LayerFS call |
|---|---|---|
| The dialog | Opens → reads where the disk goes; again every minute while open | `machine stats --with space` (read, the host keeps an answer a minute) |
| **Refresh** | Reads now, past the host's minute | `machine stats --with space` (read, fresh) |
| **Stores tab** / **Workspaces tab** | Closes the dialog on that tab | — |

A stopped machine is not asked (**Not read: the machine is not running.**); a refused read keeps
the last answer with its time and LayerFS's code.

## Workspaces

<a id="sandboxes"></a>Every Sandbox on the machine as a heading, with the Workspaces mounted in
it (of any project) under it, and the chosen Workspace's terminal, changes and files on the
right. Mounting a Workspace, making a Sandbox and deleting one all happen here. The whole tab
is described in [Sandbox](sandbox.md#workspaces).

A machine with no Sandbox yet shows **No Sandboxes yet** with **New Sandbox here** (off with
**Wait until the machine finishes starting or stopping** while a power action runs).

<a id="new-sandbox-dialog"></a>**New Sandbox** opens from **Mount a Workspace** (its
**New Sandbox…** tile), from **New Sandbox here** on an empty tab, from an image's **New Sandbox
from this image**, and from the Peek on Home › Machines. The dialog is described in
[Sandbox › New Sandbox](sandbox.md#new-sandbox).

## Stores

The Stores on this one machine, as a list that leads to each Store's own page: pick the kind
(**SQLite** *n* **Stores · *size*** / **PostgreSQL** *n* **Stores**); each Store is one row with
**Name**, **Projects**, **Size** and **Open in Stores**; **Move a Store here** (SQLite) and
**Attach Store** (PostgreSQL) stay on the tab. Details:
[Store › Machine › Stores tab](store.md#machine--stores-tab).

## Images

Only on a machine that starts its Sandboxes from an image it keeps a copy of: docker, created
VMs, and the Linux host machine. The macOS host machine has no **Images** tab, because its
Sandboxes use the Mac's own system.

![docker › Images, numbered](img/machine-images.png)

| # | Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|---|
| 1 | Image space | ***size* in images on *machine*** · ***size* free**, with a meter of the disk | — | `machine stats` (the sampler) and the images read below | |
| 2 | **Remove unused · *size*** | Only while some image is unused | Press → [Free space dialog](#free-space-dialog) | — | Hidden while the machine is stopped |
| 3 | **Add from Docker** | | Press → [Add an image dialog](#add-an-image-dialog) | — | Only when this computer has Docker |
| 4 | Image row | Badge, name and tags, **default** (the image new Sandboxes start from) or **unused**, **Last used**, **Size**; dimmed when it is LayerFS's earlier bundled image | — (its row also says, for a screen reader, where it came from and how many Sandboxes use it) | `machine get`, `machine images --with docker`, `sandbox list` (read; again after a create, a start, a copy and on window focus) | **Copying** / **Partly copied** with LayerFS's fix on hover |
| 5 | Row ⋯ | Shows on hover: **New Sandbox from this image**, **Remove** | **New Sandbox from this image** → [New Sandbox](sandbox.md#new-sandbox) with that image chosen; **Remove** → removes it from the machine at once (Docker keeps its copy) | `machine prune <machine> <image>` | **Remove** off with why: in use by a Sandbox, or **Images bundled with LayerFS are kept**; a refused remove says **Not removed**, with **Open Workspaces** when a Sandbox holds it |
| | Foot | **Start *machine* to remove images.** while stopped; **{machine} runs another LayerFS build. Start it with this build to use images (this closes its Sandboxes).** with **Start with this build** | **Start with this build** → restarts the worker, then reads the images again | `machine stop`, then `machine start` | |

![The image row menu](img/machine-image-menu.png)

### Add an image dialog

![Add an image to docker](img/machine-add-image.png)

**Add an image to *machine***: this computer's Docker images that are not on the machine yet.
***n* can run there**, a **Search** field (more than six images) and **Refresh**; the hint
**Build your own with `docker build -t my-image .` then press Refresh: it shows up here.
Copying never changes Docker.** with **Copy command**; then one row per image: badge, registry,
name and tags, **needs *size* free** (**needs *size* free; not enough** in amber), its size
against the largest, and **Copy**.

| Component | Interaction → result | LayerFS call | States |
|---|---|---|---|
| **Copy** | Copies the image to the machine in the background: a bar, the phase and a percentage | `machine load-image` | A failed copy shows its reason and **Dismiss**; no **Copy** while the machine is stopped or runs another build; images that cannot run here are dimmed with **Can’t run here:** *reason* |
| **Refresh** | Reads Docker's images again | `machine images --with docker` (read) | |
| **Close** | Closes; a copy goes on | — | |

### Free space dialog

![Free space on docker](img/machine-free-space.png)

**Free space on *machine***: **Remove images no Sandbox uses. Docker keeps its copies.** One
checkbox per removable image, the unused ones ticked, those in use off (**In use by *n***), and
what the choice frees (against what a create needs, when New Sandbox opened it).

| Component | Interaction → result | LayerFS call |
|---|---|---|
| Image checkboxes | Tick or untick | — |
| **Remove 1 image** / **Remove *n* images** | Removes the ticked images; refused ones stay with **Not removed** | `machine prune <machine> <image>` per image |
| **Cancel** | Closes | — |

## Machine menu

![The machine menu of docker](img/machine-menu.png)

The head's ⋯ is **Machine actions**: **Diagnose** (runs this machine's doctor; its answer
shows in the [doctor bar](health.md#doctor-bar)), **View machine log**, **Start with this build (*machine*)** (when its worker runs
another LayerFS build than dsh's CLI), **Force stop**, **Update settings** (docker) and
**Remove machine** (off with **Built in · can’t be removed** on a built-in machine). A machine
that is down also offers **Start with this build** and **Stop (shut down the VM)** here. The
Machines board's row menu is [Components › Machine menu](components.md#machine-menu).

### Stop dialog

![Stop docker?](img/machine-stop.png)

**Stop *machine*?** **Its running Sandboxes stop with it and running commands are interrupted.
Uncommitted changes stay on disk and are there when it starts again.** **Stop** runs
`machine stop`; **Cancel** closes.

### Force stop dialog

![Force stop docker?](img/machine-force-stop.png)

**Force stop *machine*?** **Running commands and Sandboxes on *machine* will stop. Uncommitted
Workspace changes may be lost. The machine, Stores and committed project history are kept.**
(the host machine has its own wording). **Force stop** runs `machine stop --force`; **Cancel**
closes. It shows while the machine has Sandboxes.

### Settings dialog

![Update docker settings](img/machine-settings.png)

**Update *machine* settings** for docker: the **Docker socket** LayerFS uses. **Automatic**
(LayerFS chooses at the next start: `DOCKER_HOST`, the current Docker context, else
`/var/run/docker.sock`) or one of the sockets LayerFS found, each with its source and whether
it answers; one this user may not open gets the docker-group fix to copy. A note says the docker
machine starts afresh on another socket. **Save** runs `machine update docker --docker
<socket>` (an empty value clears it back to Automatic); the WSL distribution field shows on
Windows hosts only.

### Machine log

<a id="log"></a>

![Machine log of docker](img/machine-log.png)

**View machine log** opens **Machine log of *machine*** in a dialog, followed live. Every part
is the [log pane](components.md#log-pane): **Find in loaded lines**, the status (**Following ·
*n* lines loaded**), **Wrap**, **Copy**, read again, and the lines (`machine log --cursor
--limit`, read every 2–10 s while it shows). A stopped machine's log says **The machine is
stopped, so its log can’t be read.** It shows only when the pinned CLI has `machine log` and
LayerFS says this machine has a log. **Close** closes.

### Start with this build

**Start *machine* with this build?**: if the machine runs a worker of another LayerFS build,
this start replaces it and closes the Sandboxes on it (named), and says which build it starts.
**Start with this build** runs `machine start`.

### Remove dialog

For a created VM (or a built-in whose record LayerFS says to remove).
**Remove *name* and its disk?** When the machine still holds Sandboxes or Stores, the dialog
lists them, asks **Type *name* to confirm**, and **Remove everything** runs, in order:
`sandbox remove --force` per Sandbox, `store remove` per Store, then `machine remove`. A
failure says **Stopped at:** *step*. Otherwise **Remove** runs `machine remove` alone. It cannot
be undone.

## Host machine

<a id="overview"></a>The host machine is this computer (**This Mac**, `macos-host`;
`linux-host` on Linux). Its tabs are **Overview** · **Workspaces** · **Stores** · **Machines** ·
**Logs** (on Linux also **Sandboxes** and **Images**, since its Sandboxes are isolated there).
Its state and ⋯ sit at the tab bar's right end; it has no power button (it is this computer).

![This Mac, Overview, numbered](img/machine-host.png)

| # | Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|---|
| 1 | Tab bar | **Overview**, **Workspaces**, **Stores** *n*, **Machines**, **Logs**; **Running** and ⋯ at its right end | Click → that tab | — | **Logs** only once the host Workspaces' environment exists |
| 2 | Head | **This Mac**, `macos-host` · **hosts *n* machines** | — | the machines view (read) | |
| 3 | **Usage** | **Host Workspaces** (***n* mounted · up to 16 per Store**, ***n* of *m* Store daemon running**), **Memory** (used **of** total, **% used**), **Data disk** (free **free of** total, a bar split into **LayerFS** and **not LayerFS**) with **Where it goes** | **Where it goes** → [Disk space dialog](#disk-space-dialog) | `sandbox get host` with the Workspaces' activity (read); the sampler's `machine stats`; `machine stats --with space` | **None mounted** before the first mount; no Processor row on macOS |
| 4 | **Running here** | **Host Workspaces** (each one's name, project, uncommitted files, whether its Store's daemon runs; a line when a daemon has ended; **Open the host Sandbox ›**) and **Machines it runs** (every other machine with its state, kind, memory and ***n* Sandboxes**, then each platform that creates machines and has none: **Can run here · none created**) | **Mount a Workspace** → mounts on this computer; **New machine** → [Add machine dialog](#add-machine-dialog); a machine's name → its page | `workspace mount … --host`; the machines view, `home get --with platforms` (read) | |
| | Details | **This computer** (**Platform**, **LayerFS**), **Host Workspaces** (**Run as**, **Files reach them over**, **Idle daemons end after**), **Store calls**, with **Run diagnostics** | **Run diagnostics** → this machine's doctor runs; its answer shows in the [doctor bar](health.md#doctor-bar) | `machine doctor --detail --full --progress -- <machine>` | |

The other tabs:

- **Workspaces**: the Sandboxes on this computer (the built-in `host` environment among them)
  with their Workspaces, the same list and panes as a machine's
  [Workspaces tab](sandbox.md#workspaces); with nothing mounted, **No Workspaces on This Mac
  yet** with **Mount here**.
- **Stores**: as on any machine ([Store › Machine › Stores tab](store.md#machine--stores-tab)).
- **Machines**: the machines this computer runs, as rows of the [Machines board](#machines-board),
  with **New machine**; **No other machines yet** when there are none.
- **Logs**: **Daemon log of the host Workspaces on *machine***, the [log pane](components.md#log-pane)
  reading the host environment's log (`sandbox log host`).

The host machine's ⋯ has **Diagnose**, **Force stop** (while it has Sandboxes) and **Remove
machine** (off: **Built in · can’t be removed**).

## Machines board

`LayerFS › Home › Machines`: every machine in one table, those that need you first. A row opens
the machine's Peek on the right; its name opens the machine page.

![Home › Machines, numbered](img/machine-board.png)

| # | Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|---|
| 1 | **New machine** | At the right end of the tab bar, always; off with the reason as its tip while no platform can create one | Press → [Add machine dialog](#add-machine-dialog) | — | |
| 2 | **Diagnose this host** | | → the home's doctor runs; its answer shows in the [doctor bar](health.md#doctor-bar) | `home doctor --detail --full --progress` | |
| 3 | Name | Glyph, name and **kind · runtime** (**Host · Host processes**) | Click → the machine page; click the row → its Peek | `home get`, `machine list`, `machine get --with live`, `sandbox list`, `store list` (read) | |
| 4 | **State** | The state as a dot and a word | — | as above | **Running**, **Stopped**, **Creating · *stage***, **Needs repair**, **Docker not running**, **Unavailable**, … |
| 5 | **Memory** | A bar and **% of total** | — | — (the sampler's `machine stats`) | Amber past 75 %, red past 90 %; ***size* memory allocated**, muted, when not read |
| 6 | **Disk** | A bar and ***size* LayerFS · *size* free** | — | `machine stats --with space` (read, kept a minute) | Amber below 8 % free; ***size* disk allocated** when not read; a blocked machine shows why here instead |
| 7 | **Holds** | ***n* Stores** / ***n* Sandboxes** (those being created count) | — | — | **No Stores**, **No Sandboxes** |
| 8 | Power | On hover: an icon button **Start** / **Stop** | Press → as on the machine page (**Stop** asks **Stop *machine*?** first) | `machine stop` / `machine start` | |
| 9 | ⋯ | On hover: the [machine menu](components.md#machine-menu) | | | |

### Machine Peek

![docker's Peek on Home › Machines](img/machine-peek.png)

Pressing a row opens its Peek: the name, kind and state; **Memory**, **Disk**, **Stores** and
**Sandboxes** figures; **Details** (cores and memory when recorded, **Sandboxes run as**,
**Image**, **Tool**, **LayerFS**, **PostgreSQL Sandboxes**); then **Stores** *n* with **Add
Store**, and **Sandboxes** *n* with **New Sandbox**, each Sandbox with its state and the
Workspaces mounted in it (name and project), every row with its ⋯. A machine that needs you
says why first (with **Run diagnostics**), and a start in progress shows its stages. ↑/↓ move
to the next machine; × closes it.

| Component | Interaction → result | LayerFS call |
|---|---|---|
| **New Sandbox** | Press → New Sandbox, this machine chosen | `sandbox create` |
| **Add Store** | Press → Storage's Add a Store to *machine* | see [store.md](store.md#machine--stores-tab) |
| A Store or Sandbox row ⋯ | The [Store menu](components.md#store-menu); a Sandbox's **Open**, **Delete Sandbox…** | `sandbox remove` |

### Add machine dialog

![Add a machine](img/machine-add.png)

**Add a machine**: one row per platform at its step of readiness.

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Built-in row | **This Mac** (OS, arch, **runs unisolated**), **Docker** (**A container in Docker** and its version): **Built in** and the machine's state | — | `home get --with platforms` (read, with the machines view) | |
| VM row | **Apple Container**, **Lima** with what it is and its version | **Create** → opens its form in the row | — | |
| Not-ready row | A tag (**Needs install**, **Needs setup**, **Not running**, **Needs runtime**) and one button (**Install**, **Set up**, **Start**, **Fix in setup**) | The button → what to do, commands to copy, **Check again** | **Check again**: the machines view read with fresh platforms | |
| **Not available on this computer (*n*)** | Platforms this computer can never run, with why | Click → unfolds | — | Only when there are any |
| VM form | **Name** (a free one suggested), **CPUs**, **Memory**, **Disk**, from LayerFS's defaults; a line with this computer's room and what other VMs use (a warning, never a refusal) | **More** › **Use stock image** | the sampler's `machine stats macos-host` for the room line | |
| **Create** | | Creates the VM, with startup progress; the dialog stays open while it is made, then the new machine's page opens | `home get` (its declared options), then `machine create <name> <platform> --cpus --memory --disk [--os-image stock]` | A failure offers **Inspect current state** (`machine get`) and the removal options |
| **Cancel** | | Closes the form | — | Off while creating |

## Variants

- **docker**: **Update settings** for the socket; with the Docker Engine down on macOS the
  state is **Docker not running** and Start becomes **Start Docker and machine**. Remove is off
  unless LayerFS's own fix removes its record.
- **Created VMs** (Lima, Apple Container): **Start** / **Stop** (**Stop (shut down the VM)**
  when LayerFS on it does not answer), **Remove machine** in the menu, no settings.
- **Host machine**: see [Host machine](#host-machine).
- **Images** shows only with a CLI that has Sandbox image copies and on a machine whose
  Sandboxes start from an image; the machine log only with the CLI's `machine log` and a
  machine LayerFS says has a log (`supports: log`). Nothing is decided by the platform's name.

## Modals opened here

| Modal | Opened by | What it does | LayerFS call | Undo |
|---|---|---|---|---|
| [Disk space](#disk-space-dialog) | The head's disk figure, **Where it goes** | Shows where the data disk goes | `machine stats --with space` (read) | — |
| [Add an image](#add-an-image-dialog) | **Add from Docker** | Copies Docker images to the machine | `machine load-image` | Remove the image |
| [Free space](#free-space-dialog) | **Remove unused**, New Sandbox, a create that ran out of room | Removes unused image copies | `machine prune` | Copy the image again |
| [Stop *machine*?](#stop-dialog) | **Stop**, the board's **Stop** | Stops the machine and its Sandboxes | `machine stop` | Start it |
| [Force stop](#force-stop-dialog) | ⋯ › **Force stop** | Stops the machine and everything on it | `machine stop --force` | Start it; uncommitted changes may be lost |
| [Settings](#settings-dialog) | ⋯ › **Update settings** | Changes docker's socket | `machine update` | Save the old value |
| [Machine log](#machine-log) | ⋯ › **View machine log**, **Open log** | Shows the machine's log | `machine log` (read) | — |
| [Remove](#remove-dialog) | ⋯ › **Remove machine** | Deletes the VM (and what it holds) | `sandbox remove --force`, `store remove`, `machine remove` | None |
| [Add machine](#add-machine-dialog) | **New machine** (Home › Machines, the host's Running here and Machines tab), **Add** › **New machine** | Creates a VM | `machine create` | Remove it |

## States and signals

- **Not reported**: LayerFS did not read that value (a stopped machine, an older LayerFS on the
  machine, a value macOS does not report). It is never shown as 0.
- **Space**: the disk meter turns amber when less than 8 % of the disk is free, and a notice
  says what to free.
- **Delete its *n* Sandboxes first**: LayerFS refused a stop while Sandboxes run. Delete them
  (or **Force stop**) and try again.
- A power button that does nothing for a moment after it changed is the press guard: a press
  that lands on a button that just moved under the pointer is ignored.
- **Docker not running**: Docker Desktop is closed; Start opens it first.
- **Unavailable** with a reason: the platform is not ready on this computer; follow the fix
  steps and **Check again**.

## Where next

- [Sandbox](sandbox.md): the Workspaces tab, its Sandboxes and Workspaces.
- [Store](store.md): a Store on it, and its [Stores tab](store.md#machine--stores-tab).
- [Components](components.md): [machine menu](components.md#machine-menu),
  [log pane](components.md#log-pane).

## Source

`src/client/machines/`: `MachineDetail.tsx`, `machine-tabs.ts`, `MachineFacts.tsx`,
`Overview.tsx`, `HostOverview.tsx`, `HostTabs.tsx`, `Readiness.tsx`, `MachineStats.tsx`,
`SpaceDialog.tsx`, `SpaceViews.tsx`, `SandboxCards.tsx`, `MachineImages.tsx`, `ImageMenu.tsx`,
`images.ts`, `LogPane.tsx`, `parts.tsx`, `Board.tsx`, `Inventory.tsx`, `AddMachineDialog.tsx`,
`controller.ts`, `locale.ts`; the Workspaces tab: `src/client/storage/MachineWorkspaces.tsx`.
Host: `src/host/routes/machines.ts`, `metrics.ts`, `image-loads.ts`.
