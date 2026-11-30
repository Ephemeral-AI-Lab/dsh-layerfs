# Home

> Images marked “isolated fixture data” show the current components rendered in a private browser with sample data. Other images come from the earlier demo setup.

> **Where:** `LayerFS › Home` · **Opens from:** the sidebar's **LayerFS** row, the first crumb of any Center page, Jump to's Pages · **Source:** see the end

Home is Center's first page: everything this LayerFS home holds, at once. Come here to see
what needs you, to find a project, Store, machine or Sandbox, and to add a new one.

![Home, numbered (current UI, isolated fixture data)](img/home-overview.png)

*Isolated fixture data.*

| # | Component | What it is |
|---|---|---|
| 1 | Nav bar | [Components › Nav bar](components.md#nav-bar): Back, Forward, the crumbs (just **Home** here), **Jump to…**, **Add** |
| 2 | Overview head | [Components › Overview head](components.md#overview-head): the title, the pinned runtime, what needs your attention, and the Refresh button |
| 3 | Tabs | **Projects** *n* · **Stores** *n* · **Machines** *n* · **Sandboxes** *n*, each with its total; after it, a dot and a count for each kind of trouble in the tab (see [States and signals](#states-and-signals)) |
| 4 | Search and sort | Filters the project list and orders it |
| 5 | Project row | One project: its Store, sessions, Workspaces, last session and commit, size. On a phone it is a card, not a table row |

## Layout

The [nav bar](components.md#nav-bar) runs across the top of every Center page. Under it,
the [Overview head](components.md#overview-head) says whether anything needs you, then
five tabs: Projects, Stores, Buckets, Machines and Sandboxes. Each tab's action (**New project**, **New Store**,
**Connect a database**, **Add bucket**, **New machine**, **Diagnose this host**, **New
Sandbox**) sits at the right end of the tab bar. Pressing a row in any tab opens its
[Peek](components.md#peek), a panel over the right edge of the page with the item's figures,
lists and actions; drag its left edge to resize it. Home remembers nothing between visits except
the Stores tab's kind and view and the Peek's width.

On a phone the Overview head's status line becomes its own band: the words take the width
they need and the action moves to the next line, clear of the heading and its tools. The
tab strip scrolls sideways, and the tab you choose is brought fully into sight. On any touch
screen, and in windows 834 px wide or less, the Stores tab's two switches take a row each
([Components › Mouse and touch layouts](components.md#mouse-and-touch-layouts)).

Home reads the Storage view (`GET /api/storage`: `home get`, `project list`, `store list`,
`store get` per PostgreSQL Store) and the project catalog (`GET /api/projects`: `project list`) when it opens,
again every 15 s while it is visible, and after changes. Storage and project notifications are coalesced over 500 ms. Project changes refresh the catalog as well as storage. A failed action shows a red bar under the Overview head with **Dismiss**.

## Overview head and notices

![The Overview head (current UI, isolated fixture data)](img/home-overview-head.png)

*Isolated fixture data.*

The Overview head is a shared component; its full table is in
[Components › Overview head](components.md#overview-head), and the notices it lists are in
[Components › Needs-you notices](components.md#needs-you-notices).

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| 1 Overview | The page's title | — | — (static) | — |
| 2 Runtime | `LayerFS 2.0.0 · 12345678`, the pinned build and its commit | Press → opens [Set up LayerFS](entry-points.md#set-up-layerfs) | `--version --json` (read, runtime discovery) | **LayerFS unavailable**, **Reading LayerFS…** |
| 3 Status line | The most urgent need with its fix, or **Nothing needs your attention** | Each need's own button (see [Needs-you notices](components.md#needs-you-notices)) | the button's own call | a dot before a need (red problem, amber warning); **+{n} more** expands or collapses the remaining needs and their actions |
| 5 Refresh | A circular arrow; its tip says when the checks last ran | Press → reads Stores, projects and machines again and re-runs the home checks | `home get`, `project list`, `store list`, `project list` (read), then `home doctor` | a dot while the checks run |

On a phone the host-status line under the heading is its own band: its word wraps, and its
one action takes the next line at thumb size instead of sitting over the row above.

A **Docker unavailable** chip sits beside the title while Docker cannot run here; press it
for the reason and for the docker machines it names. Doctor findings are counted on the
Doctor button in the nav bar, and a Store that was never backed up is not a need.

## Nav bar

On the current Home navigation bar, 1 opens Doctor, 2 opens Logs and 3 opens Settings.

On a phone (640 px wide or less) the bar is one row: Back, an address pill with the page you
are on, **+** (Add), and one **⋯ More** menu that holds Forward, Doctor, Logs, Settings, any
running transfer, and Refresh on the pages that have one. Pressing the pill opens Jump to,
whose first group, **Path above**, goes up one level with its first hit. Between 641 and
834 px the crumbs scroll sideways, and the page you are on is never the crumb that gets cut.

![Home navigation with 1 Doctor, 2 Logs and 3 Settings (current UI, isolated fixture data)](img/home-navigation.png)

*Isolated fixture data.*

The earlier multi-Store example below shows the breadcrumb switcher.

![The nav bar on a project page](img/home-nav-bar.png)

Shown here on `Home › Stores › demo-starter › bookshelf`, where it has every part. Full
table: [Components › Nav bar](components.md#nav-bar).

![A crumb's switcher](img/home-crumb-switcher.png)
![Jump to (current UI, isolated fixture data)](img/home-jump.png)

*Isolated fixture data.*

![Session results with titles and IDs (current UI, isolated fixture data)](img/home-jump-search.png)

*Isolated fixture data.*
![The Add menu (current UI, isolated fixture data)](img/home-add-menu.png)

*Isolated fixture data.*

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| 1 Back · 2 Forward | Arrows | Press → the previous or next Center page (up to 50 kept) | — (local history) | disabled at either end |
| 3 Crumbs | `Home › Stores › demo-starter › bookshelf` | Press a crumb → that page; **…** → the ancestors folded to fit | — (navigation) | the last crumb is the page you are on; on a touch screen every crumb is a 44 px target, the current one keeps its full width while the ancestors scroll aside, and the list is kept scrolled to it; on a phone the address pill takes their place |
| 4 Crumb switcher | A chevron after an ancestor crumb, a caret on the current one, when it has siblings | Press → a menu of its siblings (every Store, every project in the Store, …) → open one | — (from the Storage view already read) | only when there is more than one sibling |
| — Transfers | **{n} transfers** with a monotonic percentage and progress bar (matching the Store page and Store cards), while moves, backups or restores run | Press → that Store's page (one), or a menu of them (several) | — (the jobs in the Storage view already read) | hidden when nothing runs |
| 5 Jump to… | A search field with **⌘K**; on a phone the address pill | Press or **⌘K** → the Jump to dialog: type, **↑ ↓** to move, **Enter** to open, **Esc** to close. Empty, it lists **Path above** and **Beside this page** first | — (searches what Home already read) | **Nothing matches “{q}”**; not while another dialog is open |
| 6 Refresh | A circular arrow, on every page but Home | Press → the page reads again | the page's own reads | a dot while reading |
| 7 Add | **+ Add** | Press → **New session**, **New project**, **Import a folder**, **New Sandbox**, **New Store**, **Connect a database**, **New machine**, **Add bucket** | each item's dialog (see [Modals opened here](#modals-opened-here)) | New machine and New Sandbox stay visible with the reason when unavailable |
| Doctor | A shield; a red or orange count when the home checks found something. On a phone it is in **More** | Press → `LayerFS › Doctor` ([Doctor](health.md)) | `GET /api/doctor/results` (read, host memory) | count red for an error, orange for a warning |
| Logs | A list icon. On a phone it is in **More** | Press → `LayerFS › Logs` ([Logs](logs.md)) | — (navigation) | — |
| Settings | A gear. On a phone it is in **More** | Press → [Set up LayerFS](entry-points.md#set-up-layerfs) | `home get` (read, through `setup.status`) | — |
| More | **⋯ More**, the phone's one tools menu | Press → **Forward**, **Doctor** with its count, **Logs**, **Settings**, **Refresh** and any running transfer | each item's own call | 640 px or less; a badge with the Doctor count, red for an error |

## Projects

![A project row and its Peek](img/home-projects-row.png)

Every project in every Store of this home. Answers "where is it, who works in it, how big is
it, when did it last change".

On a phone the list is cards, not a table. Each card carries the project's name and its
green running pill, **Last session** with its age, the newest commit's line and ⋯; the
Store, sessions, Sandboxes, commit count, Branch count and size figures leave the card. Pressing
a card opens the project's Peek as a full-height sheet.

![Home on a phone: the one-row nav bar, the scrolling tabs and project cards](img/home-phone.png)

![The phone address pill and Jump to dialog](img/home-phone-jump.png)

*Isolated fixture data.*

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Search | **Search projects and Stores** | Type → rows whose project or Store name match; **/** focuses, **Esc** clears; the tab count reads **{n} of {total}** | — (filters rows already read) | **No project matches “{query}”** with **Clear search** |
| Sort | **Last session, newest first** | Choose **Default order**, **Size, largest first** or **Name, A to Z** | — (local order) | — |
| 1 Row | The whole row (a card on a phone) | Press → the project's [Peek](components.md#peek): tiles **Commits**, **Branches**, **Files**, **Size**; **Details** (its **Store** and **Machine**, each opening its page, **Updated**, **Created**); its **Latest commit**; its **Sessions**; its **Workspaces**: each Workspace mounted from it, by the Workspace's own record (a Sandbox is bound to no project), with its Sandbox, Branch and machine and whether that Sandbox runs, a press → the Sandbox's Workspaces tab on it; press again or **Esc** to close | sessions: `sessions.list` (local only, no call); Workspaces: `sandbox list` and `workspace list --detail` (reads, in `GET /api/machines`) | the row is shaded while its Peek is open |
| 2 Project name | **handbook**, a green **{n} running** pill, and the newest commit's line (`Session ef98eca3 · events 0–59`, or a message and Branch) | Press → the [Project](project.md) page | `project list` (read); commit line `branch get`, `project stats` (read, `GET /api/stores/:id/projects`) | — |
| 3 Store | The Store's glyph and name | Press → the [Store](store.md) page | — (navigation) | not on a phone card |
| Sessions · Workspaces | Counts only (the project name carries the green **{n} running** pill: its Workspaces in running Sandboxes); the sessions count has a tip only when one is active, and the Workspaces count's tip lists each Workspace with its Sandbox and Branch (with how many run when any do) | Press a count → the Peek | as the row | `—` for none; not on a phone card |
| Last session · Last commit | Relative times | — | `branch get` (read) | `—` for none. On a phone **Last session** and its age take their own line under the name, then the commit line |
| Commits · Branches · Size | Numbers | — | `project stats` (read); size `GET /api/projects/:key/size`: `project get`, `project stats`, `store get` (read) | —; not on a phone card |
| 4 Session line | In the Peek: **Fake session**, its state word — **Active**, **Interrupted** or **In Store**; an idle session shows none — and when | Press → the conversation opens in DSH | `sessions.open`: none when its log is here; else `branch list`, `project export` (imports it from the Store) | off while the Store is down |
| 5 Peek actions | **New session** (also **+ New** in the Sessions head), **Export…**, **Open** | **New session** → a new project conversation (see [Entry points › New session in a project](entry-points.md#new-session-in-a-project)); **Export…** → the export dialog; **Open** → the Project page | `sessions.choose`: `project get` (+ `branch list`, `branch fork` the first time) | **New session** off while the Store is down |
| | A Sandbox line in the Peek, **Running** / **Stopped** | Press → the [Sandbox](sandbox.md) page | — (navigation) | — |
| 6 ⋯ | **{name} actions** | Press → **Open**, **New session**, **Delete project…** | see below | — |

![The project menu](img/home-project-menu.png)

| Menu item | Result | LayerFS call |
|---|---|---|
| **Open** | The Project page | — |
| **New session** | A new project conversation | `sessions.choose`: `project get` |
| **Delete project…** | [Confirm dialog](components.md#confirm-dialog) **Delete {name}?**: "The project and all its history are deleted from its Store. This cannot be undone." Type the name to enable **Delete**. | `project delete` |

Empty: **No projects yet** — "A project is a folder of files kept in a LayerFS Store." with
**New project**.

## Stores

![Stores, SQLite](img/home-stores.png)

The Stores this home holds, by kind. Answers "where does each Store live, what is in it, is it
backed up". A switch at the top picks **SQLite** *n* or **PostgreSQL** *n*; the buckets their
backups go to have their own tab.

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| 1 Kind | Two tiles: **SQLite** *{n}* and **PostgreSQL** *{n}* | Press → that kind's rows; remembered | — (local view state) | — |
| 2 New Store | **New Store** (SQLite) or **Check all** and **Connect a database** (PostgreSQL), at the right end of the tab bar | Press → the New Store / Connect a database dialog; **Check all** checks every PostgreSQL Store and opens the first one whose check failed in its Peek | `store create` / `store connect` / `store doctor` | — |
| 3 Store row | One line: name, the machine it lives on, size, projects, last backup, a status dot | Press the row → its [Peek](components.md#peek): **Projects**, **Size**, **Lives on**, **Last backup**; **Details**; **Projects** (5, then **+n more**), **Backups** with **Back up** per bucket; **Add bucket**, **Add project**, **Upgrade…** (only when its format is older and LayerFS can upgrade it; also beside **Format** in Details), **Compact…** (asks first; off with the reason while the Store waits); the name → the Store page; [Store menu](components.md#store-menu) in ⋯ | `GET /api/storage` (read); projects `GET /api/stores/:id/projects` (read, while its Peek is open) | a job line while a move or backup runs; **machine stopped** with **Start** |

Empty: **No SQLite Store yet.** / **No PostgreSQL database connected yet.** With neither a
Store nor a bucket in the home, the tab reads **No Stores yet** — "Create a Store in the home,
restore one from a backup, or connect a PostgreSQL database." — with **New Store** and
**Connect a database**.

![Buckets](img/home-buckets.png)

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| 1 Buckets | Home's **Buckets** *n* tab, selected: where SQLite Stores' backups go | — | — | — |
| 2 List bucket files | **List bucket files**, at the right end of the tab bar | Press → every bucket is listed again | `backup list` (one per bucket), then the Storage view | a dot while listing |
| 3 Add bucket | **Add bucket**, beside it | Press → the Add bucket dialog ([Bucket](bucket.md)) | `backup connect` (keys on stdin) | — |
| 4 Bucket row | Provider mark, name, provider; **Store files** (count · size), **From this home**, **Listed** *ago* | Press the row → its [Peek](components.md#peek): **Store files**, **Size**, **From this home**, **Listed**; **Details**; up to five Store files with their Store and date, or **Restore…** for a file not from this home; **List files** / **List again**, **Open**; the name → the [Bucket](bucket.md) page | `backup list` (read); **Restore…** `backup restore` | **Files unknown** with **Connect again…** / **List again**; **Not listed** with **List files**; **Listing…** while listing |
| 5 ⋯ | **More actions for {bucket}** | **List files** / **List again**, **Open bucket** | `backup list` | disabled while listing |

![Stores, PostgreSQL](img/home-stores-pg.png)

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| 1 PostgreSQL | The tile, selected | — | — | — |
| 2 Connect a database | The kind's add button, at the right end of the tab bar, beside **Check all** | Press → Connect a database | `store connect` (password on stdin) | — |
| 3 Rows | One row per database: the dot of **Checked from this computer**, name, `user@host:port/database` with **Copy**, projects, the machines (one by name with its status dot, several as **+n** and **n machines**, none as **no machines** and **Attach…**), and one word: **n failed**, **n stopped** or **local address** | Press the row → its Peek: **Projects**, **Machines** (each machine's status and its one action, **×**, **+ Attach**), **Check**, **Attach machine**; the name → the Store page | `GET /api/storage` (read: `store get` per Store); projects `GET /api/stores/:id/projects` (read); **×** `store detach`; **+ Attach machine** `store attach` | **No PostgreSQL database connected yet.** (shown: the fixture has none); a machine attached but not checked reads **not checked** |

## Machines

![Machines, with docker's Peek](img/home-machines.png)

Every machine of this home in one table. Answers "is it running, how full is it, what does it
hold".

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| 1 New machine | **+ New machine**, at the right end of the tab bar | Press → the New machine dialog ([Machine](machine.md)) | `home get`, `machine create` | always there; off with the reason as its tip when no platform can create one |
| 2 Diagnose this host | The **</>** button beside it | Press → the home checks run and the [Doctor](health.md) page opens on them | `home doctor` | — |
| 3 Row | The whole row | Press → the machine's [Peek](components.md#peek): why it needs you (with its fix or **Run diagnostics**), **Memory**, **Disk**, **Stores**, **Sandboxes**, its Stores and Sandboxes, power and **New Sandbox** | — | the row is shaded while its Peek is open |
| 4 Name | **docker**, `Docker · Linux namespaces` (or `Host · Host processes` for macos-host) | Press → the [Machine](machine.md) page | `home get`, `machine get`, `machine list`, `sandbox list`, `store list` (read) | — |
| State | A chip: **Running**, **Stopped**, **Starting**, … | — | as above | **Blocked** rows say why, with a fix |
| Memory · Disk | Bars | — | memory: `GET /api/metrics` (read, host memory); disk: `machine stats` (read) | `—` while stopped; the disk in amber below 8 % free |
| Holds | **1 Store**, **1 Sandbox** | — | as above | — |
| 5 Power | **Stop** / **Start** | **Start** → the machine starts. **Stop** → **Stop *machine*?** (**Its running Sandboxes stop with it and running commands are interrupted. Uncommitted changes stay on disk and are there when it starts again.**) → **Stop** | `machine stop` / `machine start` | disabled while it settles |
| 6 ⋯ | **More for {name}** | [Components › Machine menu](components.md#machine-menu) | see there | — |
| 7 Add Store | **Add Store**, in the Peek's Stores head | Press → a dialog to move a SQLite Store onto this machine (shows size, target free disk, **Held now** and **Start** *m* checks; on the host machine also **Or create an empty Store here: New Store**) | `store move` (a job) | — |
| 8 New Sandbox | **New Sandbox**, in the Peek's action row and Sandboxes head | Press → the [New Sandbox dialog](machine.md#new-sandbox-dialog) on this machine | `sandbox create` | — |

## Sandboxes

![Home › Sandboxes, numbered](img/home-sandboxes.png)

Every Sandbox of this home, on every machine, in one [Sandbox list](components.md#sandbox-list).
Answers "what is running, what stopped, what would I lose, how much room is left".

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| 1 Machine strip | Once Sandboxes are on more than one machine: **All machines**, then one tile per machine: glyph, name, state (**Stopped**, **Almost full**, **Not answering**), ***n* Sandboxes**, ***size* free** and a thin disk bar | Press a tile → the list shows only that machine's Sandboxes; **All machines** → every one | the machines view (read: `machine get --with live`, the sampler) | **Almost full** below 8 % free; ***machine* is not answering; its Sandboxes show the last read.** |
| 2 New Sandbox | **New Sandbox**, at the right end of the tab bar | Press → the [New Sandbox dialog](machine.md#new-sandbox-dialog), no machine chosen | `sandbox create` | Shown once there is a Sandbox; off with the reason when no machine can run one |
| 3 Search, filter and **Sort** | Search, **All** / **Running** / **Needs attention**, **Sort** | Filter and order the rows | — (view state) | See [Components › Sandbox list](components.md#sandbox-list) |
| 4 Sandbox rows | **Sandbox**, **Machine**, **Activity**, **Space** (no uncommitted count here: a Workspace with changes has a **Changes** button in the Peek) | Press a row → its Peek; **View details** → the [Sandbox](sandbox.md) page | `sandbox list` (read); `GET /api/sandbox-activity`, `GET /api/machines/:id/sandbox-space` (read, for the rows on screen) | See [Components › Sandbox list](components.md#sandbox-list) |

Empty: **No Sandboxes yet** — "A Sandbox is an isolated place to run a project’s commands.
Create one and mount a branch to start." — with **New Sandbox**. With no machine that can
run one: **No machine can run a Sandbox yet** — **Add one under Machines first.**

## Variants

- **SQLite vs PostgreSQL.** The Stores tab's kind switch moves between them. Buckets have their
  own tab (a backup is a copy of a SQLite Store file). A PostgreSQL row lists the machines attached to it.
- **No setup yet.** Before LayerFS is set up, Home shows the [Set up card](entry-points.md#set-up-card)
  in place of the tabs.
- **No storage view yet.** **Reading the Stores…** while loading; **Could not read the storage**
  with **Retry** when the read failed.
- **The Refresh button** in the nav bar shows on every Center page but Home, where the
  Overview head's Refresh does the same and also reruns the checks.

## Modals opened here

| Modal | Opened by | What it does | LayerFS call | Undo |
|---|---|---|---|---|
| New project | **New project** (tab, Add, empty state) | [Entry points › Project dialog](entry-points.md#project-dialog) | `store create`, `project init`, `store move` | delete the project |
| New session | Add › **New session** | Pick a project for the conversation | — (opens the picker) | Cancel |
| Import a folder | Add › **Import a folder** | Open the project dialog with a source folder | `project init` on confirmation | Cancel before creation |
| New Sandbox | Add › **New Sandbox**, the Sandboxes tab | Pick the project (and so the machine), a Branch to mount, the image and the name in one dialog | `sandbox create` on confirmation | Cancel before creation |
| New Store | **New Store**, Add › **New Store** | Makes a SQLite Store on a machine | `store create` | **Remove…** on the Store |
| Connect a database | **Connect a database** | Connects a PostgreSQL database with its address, user and password, checked from this computer | `store connect` | **Disconnect…** |
| New machine | **New machine** | Creates a Docker, Lima or Apple Container machine | `machine create` | **Remove** in the machine menu |
| Add bucket | **Add bucket** | Connects an S3 bucket for backups | `backup connect` | **Disconnect** on the bucket |
| Set up LayerFS | Runtime, **Settings** | [Entry points › Set up LayerFS](entry-points.md#set-up-layerfs) | `home get` | — |
| Jump to | **Jump to…**, **⌘K** | Opens a project, Store, machine, Sandbox, bucket, Center page or available DSH session | — | Esc |
| Delete {name}? | Project ⋯ › **Delete project…** | [Confirm dialog](components.md#confirm-dialog) | `project delete` | none |

## States and signals

- **Tab warnings.** A tab's total stays plain. After it comes a dot and a count for each kind
  of trouble: on **Sandboxes**, red for Sandboxes that stopped unexpectedly and grey for those
  on a stopped machine; on **Machines**, grey for stopped machines and amber for machines
  almost full (below 8 % free); on **Stores** and **Projects**, red for a Store with errors (a
  failed job, a broken Store) and amber for one with warnings. Hover the tab, or move the
  keyboard focus to it, for a list of which ones (***n* stopped unexpectedly: *names***, …).
- **Nothing needs your attention**, with no dot, means no job failed, no machine or Store is
  broken. A dot appears only beside a need (red for a problem, amber for a warning). Doctor
  findings are counted on the Doctor button only, and a Store never backed up is not a need.
- **A disabled power button** is settling after a press; wait for its state to change.
- **{n} running** on a project is the Sandboxes running for it now.

## Where next

[Project](project.md) · [Store](store.md) · [Bucket](bucket.md) · [Machine](machine.md) ·
[Sandbox](sandbox.md) · [Doctor](health.md) · [Logs](logs.md) ·
[Entry points](entry-points.md)

## Source

`src/client/storage/StoragePage.tsx` (Center, routing, Jump items, Add menu, polling) ·
`src/client/storage/Nav.tsx` · `src/client/storage/HomeOverview.tsx`, `HomeHero.tsx`
(Overview head, needs) · `src/client/storage/ProjectTable.tsx`, `ProjectFinder.tsx` ·
`src/client/storage/MachineStores.tsx`, `BucketCards.tsx` · `src/client/machines/Board.tsx`, `HomeSandboxes.tsx`, `MachineStrip.tsx`, `SandboxList.tsx`,
`SandboxPeek.tsx`, `TabWarnings.tsx` ·
`src/client/doctor/use-doctor-count.ts` · shots: `tools/guide/shots/home.mjs`
