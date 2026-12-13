# Store

> **Where:** `LayerFS › Home › Stores › <store>` · **Opens from:** a Store's name on Home › Stores or on a machine's Stores tab, a Store row on Home › Stores (or its ⋯ › **Open** *store*), the nav bar's crumb switcher, Jump to, a project page's Store link · **Source:** see the end

A Store is the database that holds projects: a SQLite file on one machine, or a PostgreSQL
database on a server. Its page is one page with no tabs: a compact head (what it is, **Add
project** · ⋯), four figures, then two cards side by side (**Where it lives** or **Where it
runs**, and **Usage**), a SQLite Store's **Backups** card and the **Projects** card. Every
Store-wide action (move, pull, back up, compact, remove; check, edit the connection, attach
machines, disconnect) is also in the ⋯ menu.
SQLite and PostgreSQL Stores share the page; the differences are listed under
[PostgreSQL](#postgresql).

![The Store page of ux-fix, numbered](img/store-overview.png)

| # | Component | What it is |
|---|---|---|
| 1 | Nav bar | [Components › Nav bar](components.md#nav-bar): `Home › Stores › ux-fix`; the last crumb's switcher lists every Store |
| 2 | Name and state | The Store's tile, name, state chip (**Ready**, **Busy**, **Blocked**, **Broken**, **Unknown**, **Machine stopped**) and, on a Ready Store, its format signal when it is not the latest |
| 3 | Kind | **SQLite on** *machine* (the machine opens its page) or **PostgreSQL**; then **n Workspaces open** while Workspaces mount its projects |
| 4 | Figures | **Size**, **Projects**, **Branches**, **Health** with **Check integrity** |
| 5 | **Add project** | Opens [Add project to *store*](#modals-opened-here) |
| 6 | ⋯ | The [Store menu](#store-menu) |
| 7 | **Where it lives** | The machine its file is on; **Pull to this computer** and **Move to…** |
| 8 | **Usage** | What fills the Store, by project |
| 9 | **Backups** | SQLite: each copy in a bucket as a Store ⇄ copy pair, with its one action |
| 10 | **Projects** | Every project, biggest first |

## Layout

The head sits above two optional bands: a notice when the Store needs you (its state word,
the reason, and the one action that fixes it), and a [job card](components.md#job-card) while
a move, pull, compaction or upgrade runs (or just ended). Under them: the four figures, the
two cards of one height (side by side; one above the other in a narrow pane, where the figures
go two by two), then the Projects card across the page.

The page reads the Storage view (`GET /api/storage`: `project list`, `store list`, and
`store get` for each PostgreSQL Store) on every `storage` event and after each action, the
Store's figures (`GET /api/stores/<store>/stats`: `store get --with stats`) and its projects
(`GET /api/stores/<store>/projects`: `project list`, `project stats`, `branch get`). These
read again on `storage`, `storage-job` and Workspace events, coalesced to one read per 2 s,
and when a Commit, Branch or import lands in this Store. While a project's figures are still
being counted the projects are asked again every 2 s.

## Head, figures and notices

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Name and state | Glyph tile (red when Broken), name, state chip; a Ready Store of an older format shows **Outdated** with its tip "Format 2 · latest 3" and **Upgrade** | **Upgrade** → [Upgrade *store*?](#modals-opened-here) | `store list` (read), `store get --with format` | the chip pulses while Busy |
| Kind | **SQLite on** *machine* (a link), or **PostgreSQL**; **1 Workspace open** / **n Workspaces open** | The machine → its page | `store list`, `sandbox list` (read) | — |
| **Add project** | | Press → [Add project to *store*](#modals-opened-here) | `project init` | off with its reason on hover while the Store is not Ready or a job runs |
| ⋯ | [Store menu](#store-menu) | See below | per row | rows disabled while the Store is not Ready |
| **Size** | The Store's size (the file with its write-ahead log; a PostgreSQL Store's schema) | — | `store get --with stats` (read) | **Not read** when the Store refused |
| **Projects** | How many projects it holds | — | `store list` (read) | — |
| **Branches** | Every Branch of its projects (**+** while still counted) | — | `branch get` (read) | **—** when not counted, never 0 |
| **Health** | **Format** *n* **(latest)** (or older/newer), then **Check integrity** | **Check integrity** → the Store's doctor runs; its answer shows in the [doctor bar](health.md#doctor-bar) | `store doctor --detail --full --progress -- <store>` | — |
| Needs-you notice | The state word and its reason under it (**Broken · …**, **Waiting on docker**, **docker is stopped.**, **Blocked · docker broken**); LayerFS's sentence on hover | The one action beside it: **Start docker** (a stopped machine), the Store's [fix button](components.md#fix-buttons), **Repair docker** (opens the broken machine), or **Edit connection** (a broken PostgreSQL Store with no named fix) | `machine start`, or the fix's own call | hidden while the Store is Ready and its machine runs |
| Job card | The running or just-ended job on this Store | [Components › Job card](components.md#job-card): **Retry** (or **Retry push** when a move's push failed), **Dismiss**, **Open** *Sandbox*; an upgrade shows its steps and **Cancel** until commit | see Job card | shown until a minute after success, or until dismissed after a failure |
| Another client's operation | **Another client runs** *op* **on this Store** | — | `store list` (read: its `op`) | only while another process holds the Store |

## Where it lives

![Where it lives](img/store-where.png)

A SQLite Store's one machine: its file is there and so are its Sandboxes.

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Machine line | State dot, glyph, name, ***size* free** · ***n* Sandboxes** (those using this Store), ⋯ (**Open machine**, **New Sandbox**) | The name → the machine page; **New Sandbox** → [New Sandbox](sandbox.md) on that machine | `machine list`, `sandbox list` (read), `sandbox create` | **New Sandbox** off while the machine's live view is not read |
| **Pull to this computer** | On a Store that is on another machine | Press → [Pull *store* to this computer?](#modals-opened-here) | `store move <s> macos-host` (as a job) | off with its reason while the Store is not Ready or a job runs |
| **Move to…** | | Press → [Move *store* to another machine](#modals-opened-here) | `store move` | as above |

## Usage

![Usage](img/store-usage.png)

What fills the Store, from one `store get --with stats` answer and the projects' ledgers.

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Bar and legend | What fills the Store, in parts that add up to its Size: the three biggest projects' saves (***project*’s saves**, each in its colour), ***n* other projects’ saves**, **Init imports and publications** (packed data no save counts), then **Metadata and free pages** in grey. A project's file size is the Projects card's, not this | — | `store get --with stats`, `project stats` (read) | **Not read** when the Store refused |
| Parts | **Content**, **Metadata**, **Free pages**, **Write-ahead log** with their sizes (a part LayerFS did not report is left out) | — | `store get --with stats` (read) | — |
| **Details** | | Press → the card shows the full breakdown: the **Size** bar and legend of its parts, then **Packed data**: ***project*’s saves** per project (largest first) and **Init imports and publications**; **Less** folds it | — | **…** while a project is still counted |

## Projects

![Projects](img/store-projects.png)

Every project in the Store, one line each, biggest first. The first 8 show, then **Show all
*n***; past 8 a **Filter projects** box sits in the card's head (**No project matches** when
none does).

| # | Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|---|
| 1 | **Name** | The project | The name or the row's chevron (on hover) → the [project page](project.md) | `project list` (read) | — |
| | **Open in** | **Workspace** *ws* **in** *sandbox* (**+n** when more), green | Click → that Sandbox's page | `sandbox list` (read, `GET /api/machines`) | the column shows only while some project is mounted |
| | **Branches** | Its Branch count | — | `branch get` (read) | **—** until read |
| | **Last change** | **Changed** *when*, or **Created** *when* | — | `project stats` (read) | **—** until read |
| | **Size** | The raw size of the files on main (**+** while not fully counted) | — | `project stats` (read) | — |
| | Empty | **No projects yet** | **Add project** in the head | — | — |

The calls that wrote a Store are on the [Logs](logs.md) page: filter it by the Store's projects.

## Backups

![Backups of hh](img/store-backups.png)

A SQLite Store's copies in buckets ([Home › Buckets](home.md#buckets)), one row each. A row is a
pair: the Store, an arrow, the copy. The arrow points from the newer side, and the row offers
the one action that brings the two together. A PostgreSQL Store has no card (back it up with
PostgreSQL's own tools).

| Pair | Means | Button | LayerFS call |
|---|---|---|---|
| Store **=** copy (green) | the copy matches the Store | none; ⋯ › **Back up now** | `backup create` |
| Store **→** copy (blue) | the Store changed since the copy | **Back up** | `backup create <store> <bucket> --file <file>` (a job) |
| copy **→** Store (amber) | the copy is newer than the Store | **Restore** → **Restore *store*?** → the Store becomes the copy | `backup restore <bucket> <file> <store>` (a job) |
| Store **⇄** copy (red) | both changed since the last backup | **Keep both…** → back up to a new file (the old copy stays), or restore the copy as a new Store (the Store stays): [Keep both](bucket.md#modals-opened-here) | `backup create … --file <new>` or `backup restore … <new store>` |
| Store **→** empty box | the copy is gone from the bucket | **Back up…** → a new file name (LayerFS won't write over a copy that is gone) | `backup create … --file <new>` |
| Store **- - -** copy (grey) | not checked yet, or the bucket could not be listed | **Check** | `backup list --bucket --detail` |

| # | Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|---|
| 1 | **Back up to…** | In the card's head (also in the ⋯ menu) | [Back up *store*](#modals-opened-here); with no bucket yet, Connect a bucket first, then back up to it | `backup create` | off with the reason while the Store is not Ready or a job runs |
| 2 | Row | The bucket's mark and name, the pair (its meaning is the tip), the file, when the copy was made, the button, ⋯ | — | the Store's `backups` links (`store list --detail`); each linked bucket is listed once when the card first shows | **No backups yet** |
| 3 | Button | The pair's one action | as in the table above | as above | off, with the reason as its tip, while the Store is busy; a running backup shows as the [job card](components.md#job-card) |

## PostgreSQL

<a id="postgresql-store-page"></a>

![compact-demo-pg](img/store-pg.png)

A PostgreSQL Store has the same page with these differences:

1. The kind reads **PostgreSQL**; the card is **Where it runs**.
2. The card's head has **+ Attach** → [Attach machines](#modals-opened-here).
3. Its first block is the saved connection: the address (`user@host:port/database`), the user
   and whether the password is saved, a [status label](#status-labels) when this computer
   cannot reach it, **Edit** (→ Edit connection) and **Check** (**Checking**…: checks from this
   computer, then from every attached machine).
4. Then one line per attached machine: problems first (with their label and its one action,
   such as **machine stopped** · **Start**), then the healthy ones with ***n* Sandboxes**; past 4
   healthy machines the rest fold into ***n* more, all fine** (**Show fewer** folds them back).
5. Each line's ⋯ has **Open machine**, **New Sandbox** and **Detach** (confirmed; off with
   the reason as its tip while a Sandbox of the Store is on that machine: **A Sandbox of this
   Store is on** *machine***: delete it to detach the machine**). With none attached the card
   says **No machines yet. Attach one to run Sandboxes.**

A PostgreSQL Store is on no machine: its Sandboxes run only on an attached machine, and each
session picks one of them.

### Status labels

One label set for every check, from this computer or a machine: **reachable**, **checking**,
**not checked**, **cannot reach address**, **wrong password**, **database not found**, **not
this Store**, **machine stopped**, **machine needs update**, **check failed** (anything else).
LayerFS's own words are the tooltip, never the row. Each failure has one action: **Edit
connection…** (address, password, database), **Start** (stopped machine) or **Update…**
(machine needs update). A refused **password authentication** (SQLSTATE 28P01/28000) reads
**wrong password**. A machine line shows a label only when the database is not reachable from
there.

A **local address** (`localhost`, `127.0.0.1`, `::1`) can be reached only by the machines
LayerFS reports as sharing this computer's network (`loopback: shared`); its note names them.

## Store menu

The ⋯ in the head holds every Store-wide action. Full component reference:
[Components › Store menu](components.md#store-menu).

| SQLite on a machine | SQLite on this computer | PostgreSQL |
|---|---|---|
| ![Menu of ux-fix on docker](img/store-menu-machine.png) | ![Menu of hh on macos-host](img/store-menu-home.png) | ![Menu of compact-demo-pg](img/store-menu-pg.png) |

| Row | Shown for | Interaction → result | LayerFS call | Disabled when |
|---|---|---|---|---|
| **Move to…** | SQLite (both places) | [Move *store* to another machine](#modals-opened-here) → a job card | `store move` (through this computer for a machine-held Store) | not Ready, or a job runs |
| **Pull to this computer** | SQLite on a machine | [Pull *store* to this computer?](#modals-opened-here) → a pull job | `store get`, then `store move <store> macos-host` | not Ready |
| **Back up to…** | SQLite | [Back up *store*](#modals-opened-here) | `backup create` (a job) | not Ready, or a job runs |
| **Upgrade** | both kinds, when the runtime has `store upgrade` and the Store's format is outdated | [Upgrade *store*?](#modals-opened-here) → an upgrade card | `store upgrade` | a job on the Store (tip: **Wait for the running operation to finish**) |
| **Compact** | both kinds, when the runtime has `store compact` | [Compact *store*?](#modals-opened-here) → a job card | `store get`, then `store compact` | not Ready (tip: **Start machine** *m* **first**, **Repair machine** *m* **first**, **The Store is not ready**) |
| **Remove** | SQLite | [Remove *store*?](#modals-opened-here) (typed name) | `store remove` ↻ | never |
| **Check** | PostgreSQL | Checks from this computer and every attached machine | `store doctor`, then `store get` | — |
| **Edit connection** | PostgreSQL | [Edit connection](#modals-opened-here) | `store connect`, then `store doctor` | — |
| **Attach machine** | PostgreSQL | [Attach machines](#modals-opened-here) | `store attach` | — |
| **Disconnect** | PostgreSQL | Confirm (no typed name) → the home forgets the Store; the database stays | `store disconnect` ↻ | while Sandboxes of the Store run |

The same menu on a Home › Stores row starts with **Open** *store*, and a SQLite Store on this
computer offers **Push to** there instead of **Move to…**.

## Home › Stores row

Home › Stores lists every Store as one line (see [Home › Stores](home.md#stores), which has
the screenshot). Pressing a row, or **Enter** on it, opens this page. Adding a project,
compacting, checking, attaching, detaching and upgrading are on this page, not on Home.

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Row | Name, projects, machine, size (a PostgreSQL row: projects, machines, database) and ⋯ | Press or **Enter** → this page; the machine's name → its page; ⋯ → the [Store menu](#store-menu) with **Open** first | `GET /api/storage` (read) | **Outdated** beside the name when its format is older; **Broken · …** with its fix; **Start** beside a stopped machine; **Attach** when a PostgreSQL Store has no machine |
| Name | The Store's name | Press → this page | — (navigation) | — |

See [Components › Store card](components.md#store-card) for the shared parts.

## Machine › Stores tab

`LayerFS › Home › Machines › <machine> › Stores` lists the Stores on one machine and leads to
each Store's page. The machine page itself is described in [machine.md](machine.md).

![docker › Stores, numbered](img/store-machine-board.png)

| # | Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|---|
| 1 | Kind switch | **SQLite** · **PostgreSQL** (the counts and sizes in their labels); the note on hover (**The Store file lives on docker’s disk. Pull brings it back to this computer.**) | Click or ←/→ → that kind | — (remembered per machine in the browser) | a kind the machine cannot hold says why on hover |
| 2 | **Move a Store here** (SQLite; **Add Store** on this computer) | | Press → [Add a Store to *machine*](#modals-opened-here) | `store move` (push, pull, or pull then push) | off with a reason (**This machine cannot hold SQLite Stores.**) when it cannot |
| 2 | **Attach Store** (PostgreSQL) | | Press → the [attach picker](#modals-opened-here) listing PostgreSQL Stores not attached to this machine | `store attach` | — |
| 3 | Store list | **Name** (sortable), **Projects**, **Size**, **Open in Stores** | The name or **Open in Stores** → the Store page | `GET /api/storage` (read) | **Size unknown**; **last read** *when* while the machine does not answer |
| | Empty line | **No SQLite Store is on docker. Push one here to run its Sandboxes on it.** (**No SQLite Store is on this computer. Create one or pull one back from a machine.** on the host machine) / **No PostgreSQL Store is attached to docker.** | — | — | — |

![docker › Stores › PostgreSQL](img/store-machine-board-pg.png)

On the PostgreSQL side each Store attached to the machine is one row: its name and address
(**Copy**), this machine's status in the [shared labels](#status-labels), and **Detach** (or the
number of its Sandboxes there, which keeps it attached).

## Variants

- **SQLite on this computer vs on another machine.** The place names the machine, `macos-host`
  included. The menu offers **Move to…** on both, plus **Pull to this computer** on a machine;
  a Home row offers **Push to** for a Store on this computer. A machine-held Store whose machine
  is stopped shows **docker is stopped.** with **Start docker**, and its size as **last read**
  *when*.
- **PostgreSQL.** [Above](#postgresql): **Check connection**, the **Machines** tab with
  **Detach**, and the menu Check / Edit connection / Attach machine / Compact / Disconnect.
- **Compact** appears only when the selected LayerFS runtime has `store compact`.
- **Formats (LayerFS #804).** With a runtime whose `store list`/`store get` take `--with format`,
  **Health** reads **Format** *n* **(latest)**, *n* **· latest** *m*, or *n* **· newer than this
  LayerFS**; an outdated Store's head shows **Outdated** with **Upgrade**. While an upgrade runs
  the Store is busy (no Mount, no Sandbox create); it ends **Upgraded** (green), **Cancelled**
  (neutral, nothing changed), **Failed** (red, the check in the tip) or outcome unknown (amber,
  **Check** reads the format again). Without `store upgrade` none of this shows.

## Modals opened here

| Modal | Opened by | What it does | LayerFS call | Undo |
|---|---|---|---|---|
| [Move *store* to another machine · *size*](img/store-move.png) | ⋯ › **Move to…** | Three steps. **1 Free the Store**: the Sandboxes holding it (***n* to delete**), each with **Delete Sandbox…**, which opens the [Delete Sandbox dialog](sandbox.md#delete-sandbox) (**Free** · **Nothing holds** *store* **now.** when none). **2 Choose where it goes**: machine tiles with *platform* · *state* · ***size* free** (refused when the free disk is smaller than the Store; a stopped one offers **Start** first). **3 What happens**: **Pull to this Mac → Push to** *machine*; **If the push fails, the Store stays on this Mac and nothing is lost.** The footer says what is missing (**Delete 1 Sandbox to continue** / **Delete *n* Sandboxes to continue**, **Choose a machine**); **Move** starts the job | `store get`, `store move <s> macos-host`, `store move <s> <m>` | move back |
| [Push *store* to another machine · *size*](img/store-push.png) | A Home › Stores row's ⋯ › **Push to** (a Store on this computer) | The same three steps for one push; **Push** | `store move <s> <m>` (as a job) | **Pull to this computer** |
| [Pull *store* to this computer?](img/store-pull.png) | ⋯ › **Pull to this computer** | "Moves *store* (*size*, *n* projects) from *machine* to this computer. Sandboxes on *machine* can no longer mount its projects until it moves back." **Pull** starts the job | `store get`, then `store move <s> macos-host` | **Move to…** back |
| [Add project to *store*](img/store-add-project.png) | **Add project** (head) | **Project name** (lowercase letters, numbers, dots, hyphens and underscores; at most 63 characters), optional **Source folder**; **Still needed:** … in the footer; **Create project** shows **Creating** *name* · *step* and counts | `project init` (host job, `GET /api/project-inits/:id` polls) | delete the project |
| [Compact *store*?](img/store-compact.png) | ⋯ › **Compact** | "Reclaims the space of removed projects, Branches and files by rebuilding the Store. The Store refuses other work until it ends." **Compact** starts a job | `store compact` | — |
| Upgrade *store*? | ⋯ › **Upgrade**, the head's **Upgrade** | Plain confirm: "Format 2 → 3", in place in one transaction; **Upgrade** starts a job | `store upgrade` | — (Cancel before commit changes nothing) |
| [Remove *store*?](img/store-remove.png) | ⋯ › **Remove** | [Typed-name confirm](components.md#confirm-dialog): "The Store and every project in it (*n*) are deleted with all their history." **Type** *name* **to confirm** | `store remove` ↻ | none |
| Back up *store* | **Back up to…** (Backups card, ⋯), **Back up…**, **Keep both…** | The connected buckets (each with the file this Store already uses there) and **Connect a bucket…**; **File name** (a new backup replaces it; **Keep both…** and **Back up…** start on a new name and refuse the old one); **Back up to *bucket*** starts a job | `backup create <store> <bucket> --file <file>` | — |
| Keep both *store* and its copy | **Keep both…** | **Back up to a new file** or **Restore as a new Store**, then **Continue**: see [Bucket › Modals](bucket.md#modals-opened-here) | — (the next dialog's) | — |
| Restore *store*? | the Backups card's **Restore** | Confirm: "The Store becomes the copy *file* in *bucket*." **Restore** starts a job; LayerFS refuses it when the Store changed since its last backup | `backup restore <bucket> <file> <store>` | — |
| Disconnect *store*? | ⋯ › **Disconnect** (PostgreSQL) | Confirm; the database and its data stay | `store disconnect` ↻ | Connect a database again |
| [New Store](img/store-new.png) | Nav bar **Add › New Store**; Home › Stores **New Store**; this computer's **Add Store** | **SQLite** or **PostgreSQL** (that tile goes on to Connect a database); **Name**; **Location** tiles (**Running** / **Stopped**, **Default** on this computer). **Still needed:** … in the footer; **Create Store** creates it on this computer, then moves it | `store create` ↻, then `store move` | Remove |
| [Connect a database](img/store-connect-new.png) | Nav bar **Add › Connect a database**; Home › Stores **Connect a database** | **Name**, **Address** (the address alone, `postgres://host:5432/database`; a user or password in it is refused under the field; a local address's hint names the machines sharing this computer's network), **User**, **Password**. **Connect** is off until all four are filled (**Still needed:** …); it is the test: the Store is saved only when the check from this computer passes. A refusal is one line in the footer (**The server refused the login. Check the user, password and database name.**, **Nothing answered at this address.**, **The database doesn't exist on this server.**, **This database holds another Store.**, else **LayerFS could not connect. Hover for its words.**) and the field it is about is marked red | `store connect` (password on stdin) | **Disconnect** |
| Edit connection | ⋯ › **Edit connection**, a failure's **Edit connection…** | The Store's name under the title: Address, User and Password (**Saved · leave empty to keep**); only what changed is sent. **Save and check** checks this computer, then every attached machine | `store connect`, then `store doctor` ↻ | edit again |
| Attach machines | **Attach machine** (Machines tab, ⋯), a fix line | Machines not attached yet, grouped by provider, with search from 6 choices; several at once. One that cannot attach is greyed with why and its action: **cannot run PostgreSQL Sandboxes**, **cannot reach this address** (**Edit connection…**), **stopped** (**Start**). **Attach and check** attaches each in turn; a refusal names the machine and its label, the rest go on | `store attach --machine` per machine | **Detach** |
| Attach Stores | machine › Stores › PostgreSQL **Attach Store** | The same picker the other way: PostgreSQL Stores not attached to this machine. A stopped machine shows ***machine* is stopped. Start it to attach Stores.** with **Start** | `store attach --machine` per Store | **Detach** |
| [Add a Store to *machine*](img/store-to-machine.png) | machine › Stores **Move a Store here** / **Add Store** | **SQLite** (**Move one here**) or **PostgreSQL** (**Connect one, or run one here**); lists SQLite Stores on other machines with size and **from** *machine* (unavailable ones say why); checks the target's free disk, guarded **Start**, the Sandboxes holding the Store; **Move here**; on this computer also **New Store** | `store get`, then `store move` (push, pull, or pull then push) | move it back |

## States and signals

- **Busy** chip, menu rows greyed: a job (this host's, or another client's **Another client
  runs …**) holds the Store. Wait for its card to end.
- **Machine stopped** / **Waiting on docker** / **docker is stopped.**: the Store's machine is
  stopped; **Start docker** starts it (a press guard ignores a click on a button that just
  appeared).
- **Blocked · docker broken** / **unreadable**: its machine is broken; the button is that
  machine's fix, else **Repair docker** opens the machine.
- **Broken · …**: the Store's own problem; the [fix button](components.md#fix-buttons) runs
  LayerFS's fix (**Compact** *store* for an unknown outcome, **Edit connection…** for a
  PostgreSQL Store with **no password saved** or a connection to change, **Attach** *machine*
  for a machine not attached, **Update** for an outdated record).
- **Inspect the Store before continuing: an operation's outcome is unknown.**: a job ended
  without an answer; its fix is a new compaction.
- **last read** *when*: the machine did not answer; the size is the last one read.

## Where next

- [Project](project.md): a project's name in the Projects card.
- [Machine](machine.md): the kind line's machine link, a machine line in Where it lives or Where it runs, and its Stores tab above.
- [Home](home.md): Home › Stores, where every Store row lives.
- [Logs](logs.md): the calls that wrote the Store.
- [Doctor](health.md#doctor-bar): what **Check integrity** shows.

## Source

`src/client/storage/StorePage.tsx` (head, notices), `StoreOverview.tsx` (figures, Where it
runs, Usage and Projects cards), `StoreSummary.tsx` (the projects table, Usage details), `Backups.tsx`, `backups.ts`,
`BucketDialogs.tsx` (Backups card, Back up), `store-page.ts`, `StoreCard.tsx` (`StoreMenu`),
`JobProgress.tsx`, `dialogs.tsx`, `StoreRows.tsx` (Home rows), `store-rows.ts`,
`PgDialogs.tsx`, `pg-fields.tsx`, `MachineStores.tsx`, `machine-stores.ts`, `StoragePage.tsx`
(`actionsFor`), `src/client/doctor/Doctor.tsx` (`DoctorAction`); host:
`src/host/routes/storage.ts`, `projects.ts`, `machines.ts`, `src/host/logs/`. Shots:
`tools/guide/shots/store.mjs`.
