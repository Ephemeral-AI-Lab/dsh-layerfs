# Home

> **Where:** `LayerFS › Home` · **Opens from:** the sidebar's **LayerFS** row, the first crumb of any Center page, Jump to · **Source:** see the end

Home is Center's first page: everything this LayerFS home holds, on three tabs. Come here to
see what needs you, to find a project, Store or machine, and to add a new one.

![Home on its Projects tab, numbered](img/home-overview.png)

| # | Component | What it is |
|---|---|---|
| 1 | Nav bar | [Nav bar](#nav-bar): on Home, the crumb **Home**, the page search, **Jump to** and **Add** |
| 2 | Page search | **Search projects and Stores**: filters the Projects tab (Projects tab only) |
| 3 | Tabs | **Projects**, **Stores**, **Machines**, **Buckets** |
| 4 | Tab action | The selected tab's add button: **New project** here |
| 5 | Head card | [Head card](#head-card): LayerFS × DSH, what needs you most, **Logs**, **Settings** and Refresh |
| 6 | A row | One project; press it for its [project page](project.md) |

## Layout

The [nav bar](#nav-bar) runs across the top of every Center page. Under it come Home's tabs,
with the selected tab's actions at the right end of the tab bar (**New project**; **New
Store** and **Connect a database**; **New machine** and **Diagnose this host**). Then the
[head card](#head-card), then the tab's list. Pressing a row (or **Enter** on it) opens that
item's page: the [project](project.md), the [Store](store.md) or the [machine](machine.md).
Home reopens on the tab you last had open.

Each tab's name carries its total and its trouble in its tip and for screen readers (for
example *Stores, 25 in all; 3 with errors: …*); the strip itself shows only the names.

Home reads the Storage view (`GET /api/storage`: `project list`, `store list`, `store get`
per PostgreSQL Store), the project catalog (`GET /api/projects`) and the machines view
(`GET /api/machines`) when it opens, again when LayerFS's call log shows a change, and after
your own changes. A failed action shows its reason under the button that ran it.

## Head card

![The head card, numbered](img/home-overview-head.png)

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| 1 Title | The LayerFS × DSH lockup (the page's name for screen readers is **Overview**) | — | — (static) | **LayerFS unavailable** beside it, in red, when the pinned runtime does not answer: press → [Set up LayerFS](entry-points.md#set-up-layerfs); **Docker unavailable** when Docker cannot run here: press → why, and the docker machines it names |
| 2 Status line | The most urgent thing that needs you, as a pill with its dot and a link to its page, LayerFS's reason beside it, and its one action (**Retry**, **Open**, **Start *machine* with this build…**, a fix LayerFS names); **Dismiss** on a failed job; **+*n* more** when more need you. With nothing, **Nothing needs your attention** · **Checked *ago*** | Press the pill → the Store's or machine's page; the action → its own call; **+*n* more** → the other needs, each with its action, under the card | the action's own call (see [Needs-you notices](components.md#needs-you-notices)) | red for a problem, amber for a warning; a power action from here (**Stop *machine***) asks a second press, **Confirm: stop *machine*** |
| 3 **Logs** | A list icon | Press → `LayerFS › Logs` ([Logs](logs.md)) | — (navigation) | — |
| 4 **Settings** | A gear | Press → [Set up LayerFS](entry-points.md#set-up-layerfs) | `home get` (read) | — |
| 5 Refresh | A circular arrow. Tip: **Read the Stores and machines again, and re-run the home checks** · **Checked *ago*** | Press → Home reads again and the home's doctor runs ([Doctor › Home checks](health.md#home-checks)) | the Home reads and `home doctor --detail --full --progress` | a dot and **Home checks are running** while it runs; off until it ends |

![The head card's tools: 1 Logs, 2 Settings, 3 Refresh](img/home-navigation.png)

On every other Center page the same three tools are in the nav bar's ⋯ **More** menu
([Nav bar](#nav-bar)).

## Nav bar

![The nav bar on a project page, numbered](img/home-nav-bar.png)

Shown on `Home › Stores › hostmode-demo › notes`, where it has every part. On Home it holds
only the crumb **Home**, the page search, **Jump to** and **Add**; Back and Forward show once
you have moved. Full table: [Components › Nav bar](components.md#nav-bar).

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| 1 Back · 2 Forward | Arrows | Press → the previous or next Center page (up to 50 kept) | — (local history) | hidden while neither can move; off at either end |
| 3 Crumbs | `Home › Stores › hostmode-demo › notes` | Press a crumb → that page (**Stores** or **Machines** → Home on that tab); **…** → the ancestors folded to fit | — (navigation) | the last crumb is the page you are on |
| 4 Crumb switcher | A chevron after an ancestor crumb that has siblings, such as the Store on a project page: **Switch from *name*** | Press → a menu of its siblings (every Store) → open one | — (from what Home already read) | only when there is more than one |
| — Transfers | ***store* · *doing*** or ***n* transfers**, with a progress bar, while a move, compaction or upgrade runs | Press → that Store's page (one), or a menu of them | — (the jobs in the Storage view) | hidden when nothing runs |
| — Page search | **Search projects and Stores**, on Home's Projects tab only | Type → only matching projects; **/** focuses, **Esc** clears | — (filters rows already read) | the tab's tip reads ***n* of *total***; **No project matches “*q*”** with **Clear search** |
| 5 **Jump to** | A search field with **⌘K** | Press or **⌘K** → the Jump to dialog | — (searches what Home already read, and this browser's sessions) | not while another dialog is open |
| 6 **Add** | **+ Add** | Press → the Add menu | each item's dialog | — |
| 7 ⋯ **More** | Three dots, on every page but Home | Press → **Logs**, **Settings**, **Refresh** | as the head card's tools; **Refresh** reads the page again | **Refresh** off while the page reads |

![The More menu on a project page](img/home-more-menu.png)

![A Store crumb's switcher](img/home-crumb-switcher.png)

On a project page, **Switch from hostmode-demo** (1) lists every Store (2), SQLite first,
each with its kind and where it lives: its machine, or a PostgreSQL database's server
(shown here as `db-server`).

![Jump to, empty](img/home-jump.png)

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| 1 Field | **Jump to a session, project, Store, machine or Sandbox** | Type → the list narrows; **↑ ↓** to move, **Enter** to open, **Esc** to close | — | **Nothing matches “*q*”** |
| 2 List | Groups **Projects**, **Stores**, **Machines**, **Sandboxes**, **Sessions**, each item with where it lives | Press → its page (a Sandbox → its machine's page; a session → the conversation) | — | from a phone's address pill, **Path above** comes first |

![Jump to, a session found by its title, with its id](img/home-jump-search.png)

![The Add menu](img/home-add-menu.png)

The Add menu: **New project**, **Import a folder**, then **New Sandbox**,
**New Store**, **Connect a database**, then **New machine**. An item that cannot run here
stays in the menu, off, with the reason as its tip. See [Modals opened here](#modals-opened-here).

## Projects

![A project row, numbered](img/home-projects-row.png)

Every project in every Store of this home. Answers "where is it, who works in it, how big is
it, when did it last change".

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| 1 Row | The project's LayerFS mark and name; **Where**, **Activity**, **Updated**, **History**, **Size** | Press or **Enter** → the [Project](project.md) page | `project list`, `branch get`, `project stats` (reads) | a warning dot beside the name only when its Store is broken or LayerFS could not read its history, with LayerFS's reason as its tip and its fix |
| 2 Name | The project's name | Press → the [Project](project.md) page | `project list` (read) | — |
| 3 **Where** | The Store's glyph and name | Press → the [Store](store.md) page | — (navigation) | — |
| 4 **Activity** | ***n* sessions** (the sessions whose own calls used the project), or ***n* Workspaces** when it has none, or **No sessions** | ***n* sessions** → the project page; ***n* Workspaces** → its machine's Workspaces tab on its only Workspace (several → the project page) | `sessions.list` (the bindings table, no LayerFS call); Workspaces from `sandbox list`, `workspace list --detail` (reads, in `GET /api/machines`) | — |
| **Updated** | The newer of its last session and last commit, else when it was made | — | `branch get` (read) | `—` for none |
| **History** · **Size** | ***n* commits** (tip: Branches); main's files' size, with its share of a shared Store | — | `project stats`; `GET /api/projects/:key/size` (reads) | `—` while its Store cannot open |
| ⋯ | ***name* actions** | Press → **Open**, **Export**, **Delete project** | see below | — |

![The project menu](img/home-project-menu.png)

| Menu item | Result | LayerFS call |
|---|---|---|
| **Open** | The Project page | — |
| **Export** | The export dialog: a folder on this computer, at a Commit | `project export` |
| **Delete project** | [Confirm dialog](components.md#confirm-dialog) **Delete *name*?**; type the name to enable **Delete** | `project delete` |

Empty: **No projects yet** with **New project**.

The project's sessions, its Workspaces, **New session** and its figures are on the
[project page](project.md) (its [Sessions](project.md#sessions) and
[Workspaces](project.md#workspaces) tabs); **Export** is in the row's ⋯.

On a phone the list is cards: the name and **Last session** with its age; pressing a card
opens the project page.

![Home on a phone](img/home-phone.png)

![The phone's address pill and Jump to](img/home-phone-jump.png)

On a phone (640 px wide or less) the nav bar is one row: Back, an address pill with the page
you are on, **+** (Add) and ⋯; the page search takes its own row under it, and the head
card's status line takes the card's full width under its tools. Pressing the pill opens
Jump to, whose first group, **Path above**, lists the crumbs above the page, nearest first,
so its first hit goes up one level.

## Stores

![Home › Stores, numbered](img/home-stores.png)

Every Store of this home in one list, both kinds together: PostgreSQL databases (the
elephant glyph) and SQLite files. Answers "where does each Store live, and what is in it".

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| 1 **New Store** | At the right end of the tab bar | Press → the New Store dialog (a SQLite Store on a machine) | `store create` | — |
| 2 **Connect a database** | Beside it | Press → Connect a database (a PostgreSQL Store) | `store connect` (password on stdin) | — |
| 3 PostgreSQL row | Its glyph, name, **Projects**, **Machine** (the machines attached, by mark; one by name), **Details** (the database's name with **Copy address**; its address is the tip) | Press, **Enter** or the name → the [Store](store.md) page; ⋯ → the [Store menu](components.md#store-menu) | `GET /api/storage` (`store get` per Store, read) | **Broken · unreachable** with **cannot reach address** and **Edit connection**; **Attach** when no machine is attached |
| 4 SQLite row | Its glyph, name, **Projects**, **Machine** (its machine, which opens it), **Size** | Press, **Enter** or the name → the [Store](store.md) page; the machine → its page; ⋯ → the [Store menu](components.md#store-menu) | `GET /api/storage` (read) | a job line while a move, compaction or upgrade runs; **Start** beside a stopped machine |

Adding a project, **Compact**, **Check**, **Upgrade**, and attaching or detaching machines
are on the [Store page](store.md) (its head **Add project**, its ⋯ menu and its Machines
tab).

Empty: **No Stores yet** with **New Store** and **Connect a database**.

## Machines

![Home › Machines, numbered](img/home-machines.png)

Every machine of this home in one table. Answers "is it running, how full is it, what does it
hold". A machine's Sandboxes and their Workspaces are on its page's **Workspaces** tab
([Machine › Workspaces](machine.md#workspaces)).

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| 1 **New machine** | At the right end of the tab bar | Press → the New machine dialog ([Machine](machine.md)) | `home get`, `machine create` | off, with the reason as its tip, when no platform here can create one |
| 2 **Diagnose this host** | Beside it | Press → the home's doctor runs; its answer shows in the [doctor bar](health.md#doctor-bar) | `home doctor --detail --full --progress` | a spinning dot while it runs |
| 3 Row | **Machine** (glyph, name, kind · how Sandboxes run), **State**, **Memory**, **Disk** (LayerFS's share and what is free), **Holds** (***n* Stores**, ***n* Sandboxes**); while the pointer is on it, its power button and ⋯ | Press or **Enter** → the [Machine](machine.md) page | `home get`, `machine get`, `machine list`, `sandbox list`, `store list` (reads); memory `GET /api/metrics`; disk `machine stats` | **Running**, **Stopped**, **Starting**, …; a blocked machine says why, with its fix |
| 4 Name | **docker** | Press → the [Machine](machine.md) page | — (navigation) | — |
| Power | **Stop** / **Start** | **Stop** → **Stop *machine*?** → **Stop**; **Start** → it starts | `machine stop` / `machine start` | off while it settles |
| 5 ⋯ | **More for *name*** | [Components › Machine menu](components.md#machine-menu) | see there | — |

**Add Store**, **New Sandbox** and **Run diagnostics** are on the machine page and its tabs
([Machine](machine.md)).

## Buckets

![Home › Buckets, numbered](img/home-buckets.png)

The buckets connected to this home, where SQLite Stores are backed up. A bucket holds one file
per backup (a whole Store as one object); a new backup to the same file replaces it. Which copy
is newer, and what to do about it, shows on each Store's page
([Store › Backups](store.md#backups)) and on the bucket's own page ([Bucket](bucket.md)), which also
lists the files no Store uses.

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| 1 **Connect bucket** | At the right end of the tab bar (also Add › **Connect a bucket**) | Press → the Connect a bucket dialog | `backup connect` (secret key on stdin) | with no bucket yet, the button is the empty state's |
| 2 Row | The provider's mark (Cloudflare R2 or MinIO), the name; ***n* files** · ***n* Stores** linked · **checked *ago*** | The name → the [bucket's page](bucket.md) | `home get --with tree` (the buckets), `backup list --bucket --detail` (its files, listed once when the tab first shows it) | **Not checked** before its first listing; **Can't list** in red with LayerFS's sentence as the tip |
| 3 **Check** | Beside each row | Press → its files are listed again | `backup list --bucket --detail` | a spinning dot while it lists |
| 4 ⋯ | **Actions for *name*** | **Disconnect** → **Disconnect *name*?** (its files stay in the bucket; linked Stores lose the link) → **Disconnect** | `backup disconnect` | — |

## Variants

- **No setup yet.** Before LayerFS is set up, Home shows the
  [Set up card](entry-points.md#set-up-card) in place of the tabs.
- **No storage view yet.** **Reading the Stores** while loading; **Could not read the
  storage** with **Retry** when the read failed.
- **Refresh** is in the head card on Home and in ⋯ **More** on every other page.

## Modals opened here

| Modal | Opened by | What it does | LayerFS call | Undo |
|---|---|---|---|---|
| New project | **New project** (tab, Add, empty state) | [Entry points › Project dialog](entry-points.md#project-dialog) | `store create`, `project init`, `store move` | delete the project |
| Import a folder | Add › **Import a folder** | The project dialog with a source folder | `project init` on confirmation | Cancel before creation |
| New Sandbox | Add › **New Sandbox**, a machine's Workspaces tab | Pick the project (and so the machine), a Branch to mount, the image and the name | `sandbox create` on confirmation | Cancel before creation |
| New Store | **New Store**, Add › **New Store** | Makes a SQLite Store on a machine | `store create` | **Remove…** on the Store |
| Connect a database | **Connect a database** | Connects a PostgreSQL database with its address, user and password, checked from this computer | `store connect` | **Disconnect…** |
| New machine | **New machine** | Creates a Docker, Lima or Apple Container machine | `machine create` | **Remove** in the machine menu |
| Set up LayerFS | **Settings**, **LayerFS unavailable** | [Entry points › Set up LayerFS](entry-points.md#set-up-layerfs) | `home get` | — |
| Jump to | **Jump to**, **⌘K** | Opens a project, Store, machine, Sandbox or session | — | Esc |
| Delete *name*? | Project ⋯ › **Delete project** | [Confirm dialog](components.md#confirm-dialog) | `project delete` | none |
| Connect a bucket | **Connect bucket**, Add › **Connect a bucket** | Cloudflare R2 (account ID, jurisdiction) or S3-compatible (endpoint): a name, the bucket, an optional folder and the two keys. Connecting the same name at the same address again replaces the key: **Key replaced. Links kept.** | `backup connect` (secret key on stdin) | **Disconnect** in the row's ⋯ |

## States and signals

- **Nothing needs your attention**, with no dot, means no job failed and no machine or Store
  is broken. A dot shows only beside a need: red for a problem, amber for a warning.
- **A tab's tip** lists its trouble: Stores with errors, the projects in them, stopped or
  almost full machines.
- **A warning dot beside a project's name**: its Store is broken or LayerFS could not read
  its history; its tip says why, with the fix.
- **A disabled power button** is settling after a press; wait for its state to change.

## Where next

[Project](project.md) · [Store](store.md) · [Machine](machine.md) ·
[Doctor](health.md) · [Logs](logs.md) · [Entry points](entry-points.md)

## Source

`src/client/storage/StoragePage.tsx` (Center, routing, Jump items, Add menu) ·
`Nav.tsx` (nav bar, Jump to) · `HomeOverview.tsx`, `HomeHero.tsx` (tabs, head card, needs) ·
`ProjectTable.tsx`, `ProjectFinder.tsx` · `StoreRows.tsx` · `Backups.tsx`, `BucketDialogs.tsx` ·
`src/client/machines/Board.tsx`, `TabWarnings.tsx` · `src/client/doctor/Doctor.tsx` ·
shots: `tools/guide/shots/home.mjs`
