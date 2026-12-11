# Entry points

> Screenshots come from the shared home on 3080; the project shown is `t5-site` (Store `tutorial` on docker).

> **Where:** the DSH window, outside Center · **Opens from:** — (always there) · **Source:** see the end

Every place LayerFS shows in DSH's own window: the sidebar row that opens Center, the switch
between DSH workspaces and LayerFS projects, the LayerFS view of the sidebar with its project
and session rows, the project control on the New Session row, the scratch folder picker,
project conversations, and the dialogs these open (the project dialog, Projects in sidebar,
Set up LayerFS).

![The DSH window with LayerFS's entry points, numbered](img/entry-sidebar.png)

| # | Component | What it is |
|---|---|---|
| 1 | LayerFS row | The sidebar row that opens Center ([Home](home.md)) |
| 2 | Workspaces switch | The LayerFS glyph in the **Workspaces** header: DSH workspaces ↔ LayerFS projects |
| 3 | Project control | **No project** / the project's name on the New Session row |

## Layout

DSH's sidebar holds the **LayerFS** row (with Plugins, Automation tasks, More) and the
Workspaces list. LayerFS adds its switch to the list's header (beside DSH's search, filter and
add buttons); in LayerFS view the header reads **Projects** and the list shows projects with
their sessions instead of folders. On the New Session row, next to the folder and mode pickers,
LayerFS adds the project control; once a session has a project, its folder picker becomes the
scratch folder picker. A project conversation carries the **LayerFS** agent preset and the
Files, History and Workspaces tabs ([Conversation](conversation.md)).

## Sidebar LayerFS row

![Center open, the sidebar folded to a rail](img/entry-center-rail.png)

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| LayerFS row | The LayerFS glyph and **LayerFS** | Press → Center opens on its last page (Home the first time) and the sidebar folds to its icon rail; **Fold sidebar with LayerFS Center open** in the wide footer folds it again | — (opens a view; Home then reads, see [Home](home.md#layout)) | highlighted while Center is open |
| 1 Rail LayerFS icon | The same row, folded to its glyph | Press → Center | — | — |
| 2 LayerFS Projects | A folder icon on the rail | Press → the sidebar opens wide again on the Workspaces list | — | only on the folded rail |

## LayerFS view

![The LayerFS view of the sidebar, numbered](img/entry-layerfs-view.png)

The switch trades DSH's Workspaces list (folders) for LayerFS's (projects with sessions on
this DSH), and back. The choice is remembered in this browser. The list shows the projects
with the newest sessions first, eight of them, then **Show *n* more** (**Show fewer**). On a
phone or a tablet every row is a 44 px target, and the row's actions show without hover.

| # | Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|---|
| 1 | Switch | The LayerFS glyph; **Show LayerFS projects** / **Show DSH workspaces** | Press → the other list | — (remembered view) | pressed in LayerFS view |
| 2 | Search | **Search sessions** | Press → a search box over the list; hits are session titles (with the project's name, or **Archived**); **No matching sessions**, **Showing the first *n*** | `sessions.list` (read) | — |
| 3 | Projects in sidebar | A checklist icon | Press → [Projects in sidebar](#projects-in-sidebar) | — | — |
| 4 | + | **New session or project** | Press → the [new menu](#new-menu) | — | LayerFS view only |
| 5 | Project row | The name with a fold arrow; **· *store*** when two projects share a name; a why-word when it cannot run (**Stopped**, **Unavailable**, **Machine stopped**, …). On hover: ⚙ **Set up *project*** (the [project's settings](#a-projects-settings)), ⋯ **More for *project*** (**Open in Home**, **Hide from sidebar**), + **New session in *project*** | Press → its sessions fold open; + → a new project conversation ([below](#new-session-in-a-project)) | `projects.recent` (local) joined to `projects.catalog`: `project list`, `branch list`, `store get` (read); + : `sessions.choose` (`project get`, plus `branch list`, `branch fork` on the first claim) | + is disabled with **Can’t start a session here: *reason***; **Start *machine*** replaces it when the project's machine is stopped (`machine start`) |
| 6 | Session row | The conversation's title, then its age (**3h**) or a readiness word: **Starting**, **Interrupted**, **Stored elsewhere**, **Unavailable**; a pin mark when pinned | Press → that conversation; double-click → rename; right-click or ⋯ → the [session menu](#session-menu) | `sessions.open`: none when its log is here; else `branch list`, `project export` | while the project cannot run the row is disabled and the reason under it says why; **Interrupted** has its error as the tip |

![t5-site's ⋯ menu](img/entry-project-more.png)

A session row says whether it can run in words only: the readiness word beside the title and,
when there is one, the reason under the row. **Unavailable** means the project cannot run (its
machine is stopped or broken, or its Store does not open); the project row carries **Start
*machine*** when the machine is stopped.

A project conversation that was opened but never received a message is not listed: a
conversation whose saved log holds only its creation metadata stays out of the sidebar (and out
of the project's Sessions list) until it gets a title or a first message. The host can clean
these drafts up with `sessions.pruneNeverStarted` (a dry run unless called with
`dryRun: false`); `node tools/prune-never-started.mjs` lists the candidates and `--apply`
deletes them, keeping the open conversation and every loaded one.

The sessions list reads local sessions every 15 s and the Store's archived conversations every
60 s (`sessions.list`: `branch list`, `file read`, read). Empty: **No project sessions yet** with
**New project**. A failed read: **Could not load projects: *message*** with **Retry**.

### Session menu

![A session row's menu](img/entry-session-menu.png)

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| **Pin** / **Unpin** | | DSH's pin; a pinned row shows a pin mark and an **Unpin** button | — (DSH's pin) | — |
| **Rename…** | | **Rename conversation** dialog → **Rename** | — (DSH's title) | — |
| **Fork** | | A new conversation cut at the newest finished turn, on a Branch forked at that turn's checkpoint | `checkpoints.branch` (`branch fork`) | **This conversation has no finished turn to fork yet** |
| **Copy session ID** | | Copies it; **Session ID copied** under the row | — | **The session ID could not be copied** |
| **Reveal scratch folder** | | Opens the session's scratch folder | — | only when it has one |
| **Show LayerFS calls** | | Opens [Logs](logs.md) filtered to this session's calls | `home log` (read) | — |
| **Archive…** | | The conversation leaves the list (DSH's Archived list brings it back) | — (DSH's archive) | **Not archived** with **Try again** |
| **Delete…** | | **Delete *session*?** "The conversation and its checkpoints are deleted from this DSH. Its Branch and every Commit stay in LayerFS as the record. This cannot be undone." → **Delete conversation** | — (DSH's delete; LayerFS keeps the Branch) | only for a conversation that can be deleted |

### New menu

![The new menu](img/entry-new-menu.png)

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| **New session in** › *project* | Up to 5 recent, runnable projects | A new conversation in that project | `sessions.choose`: `project get` | — |
| **Other project** | | The project dialog's list ([Pick](#pick)) | — | — |
| **New project** | | The [project dialog](#project-dialog), New project | see there | — |
| **Import a folder** | | The project dialog, Import a folder | see there | — |

### Projects in sidebar

![Projects in sidebar](img/entry-sidebar-manage.png)

Every project in the home, with a checkbox for whether the sidebar shows it.

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Filter | **Filter *n* projects** | Type → filters by name, Store or machine | — | — |
| Rows | Checkbox, **Project** (**· *store*** when names repeat), **Store**, **Machine** (**This Mac** for the host, **+n** for more), **Sessions**, **Last session** (or **Created** *when*) | Check / uncheck → the project shows in or leaves the sidebar; headings sort | `projects.catalog` (read) | a project removed from LayerFS reads **Removed from LayerFS** |
| **Hide *n* Removed** | | Unchecks every removed project | — (remembered in this browser) | only when there are any |
| **Done** | | Closes | — | — |

## New Session project control

![The project control's menu](img/entry-hero-menu.png)

On a blank New Session the row reads **Scratch · Standard mode · No project**. Choosing a
project makes the session a project session: its files live in the project, and the folder
becomes scratch.

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Chip | **No project** or the project; aria **LayerFS project: *project*** | Press → the menu | `session.place` (host state, no call) | **Could not read this session's project** with **Retry** |
| **No project** | Checked when the session has none | Choose → a plain DSH session | — | — |
| Project rows | Every available project: its name and where it runs (`macos-host`, `docker, macos-host`, …; the Store on hover); a ⚙ **Set up *project*** on hover | Choose → the session joins the project (the agent preset becomes **LayerFS**) · ⚙ → the [project's settings](#a-projects-settings) | `sessions.choose`: `project get`, and on the first claim `branch list`, `branch fork`; then a background Store sync | **Could not open the project: *message*** |
| **New project** · **Import a folder** | | → the [project dialog](#project-dialog) in that mode, for this blank session | see there | — |
| Import progress | **Importing *name*** · Counting files, Checking, Sending files, Writing layers, Recording the project, Opening | — | `project init` (polled job) | **Import failed** with **Dismiss** |

A default project that has been removed drops back to **No project**.

### New session in a project

Every **New session** button (here, Home's project rows, the sidebar's +, the project dialog)
does the same: if no folder is selected it makes the **Scratch** DSH workspace, connects it as
the session's folder, then places the session in the project (`sessions.choose`: `project get`,
plus `branch list` and `branch fork` the first time a project is claimed). A refused placement
creates no conversation: the blank session is archived and the refusal is shown where the
button was pressed. The conversation opens with the **LayerFS** agent preset. While it opens,
a centred **Opening the conversation…** status sits over the pane: a status pill, not a
backdrop, so nothing is dimmed and nothing is blocked.

## Scratch folder picker

Once a draft has a project, **Scratch: *folder*** takes the place of DSH's folder picker
(**Scratch: new folder** until one is chosen: "A new scratch folder is made for this session
with its first message. Pick another to use instead.").

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Chip | **Scratch: *folder*** | Press → the menu | `sessions.scratchOptions` (DSH workspaces, no call) | **Could not list folders: …** |
| Workspace folders | DSH's workspaces, with their paths | Choose → that folder becomes the session's scratch (the agent's working folder) | `sessions.scratch` (no call) | — |
| **Browse local folders** | | DSH's folder chooser → the same | `sessions.scratch` (no call) | — |
| **Enter a folder path** | | Dialog **Choose scratch folder**: "The selected local folder is scratch for this project session. Its files are not saved into the project." · **Local folder path** · **Select folder** / **Cancel** | `sessions.scratch` (no call) | **Could not select scratch folder: …** |

## Project conversations

![A t5-site conversation](img/entry-project-session.png)

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Workspaces list (DSH view) | Project sessions are left out: LayerFS marks each one's row and hides it, so they are listed only under their project in LayerFS view | Switch to LayerFS view to see them | `session.place` per row (host state, no call) | — |
| 1 Session row | The open conversation, highlighted under its project | — | — | — |
| Agent preset | **LayerFS** beside the title; its tip: "LayerFS project sessions: everything through bash and the LayerFS CLI ($DSH_LAYERFS_CLI), so a project on any machine works the same way." | — | — | — |
| 2 Tabs | **Chat**, **Trajectory**, **Files**, **History**, **Workspaces**, **Stats** | → [Conversation](conversation.md) | see there | on a phone DSH hides them behind its **⋯**; each view then opens with ***view* · this session** |

## Project dialog

One dialog in four modes: **New project**, **Import a folder**, the project list (**Projects**)
and a project's own settings. It opens from the sidebar's +, the project control, Home's
**New project** and Add menu, and every ⚙ **Set up *project***.

### New project

![New project, numbered](img/entry-project-new.png)

One scrolling form: the name, then **Store**, then **Machine**, with **Cancel**, **Create**
and **Create and open** at the bottom. Fill what you need in any order; a press with
something missing scrolls to it and marks it (**Enter a name**, **Needs a name**, **Pick a
Store**).

| # | Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|---|
| 1 | Name | **Project name**; **Saved as *slug*** when it changes | Type | — | **Store *store* already has a project named *name*. Pick another name or Store.** |
| 2 | From folder | A folder icon | Press → the form becomes [Import a folder](#import-a-folder) | — | — |
| 3 | Kind of Store | **SQLite** · **PostgreSQL** (the count on hover) | Choose → that kind's Stores; the kind's last-used Store is chosen, else a new one | `GET /api/storage` (read) | — |
| | Store tiles | Up to four Stores of that kind: name and *machine* · *n* projects (**This Mac** for the host; **last used** on the last one), or a PostgreSQL Store's address; **All *n*** → the full list (**Choose a Store**, with a filter); **New SQLite Store** / **Connect PostgreSQL** | Choose one, or make one: **Store name** (the project's name is the placeholder) | `GET /api/storage` (read) | a taken name is renamed free: "A Store named *taken* exists, so the new one is named *store*." |
| | Machine | Tiles (**This Mac · Default**, **Docker**, **Lima VM**, …), **All *n*** (**Choose a machine**: Running, Stopped, Can’t run here now), **New machine** | Choose where the Store file lives ("Where the Store file lives. Its projects’ sessions run there."); **New machine** → Home › Machines with Add machine, then back with what you entered | `GET /api/platforms`: `home get` (read) | a stopped machine offers **Start *machine*** first (`machine start`); choosing another machine for an existing Store says **Transfers *store* to *machine*** and the button becomes **Transfer and create** |
| 4 | **Create** | | Makes the project without a session; the project's page opens in Center | `store create`, `project init` (polled job), `store move` (when not on the host machine); folder check `POST /api/project-sources/check` | not offered when the Store must transfer |
| 5 | **Create and open** | | The same, then opens a session in it | as above, then `sessions.choose` | progress per step; **Create stopped** with **Edit *part*** on a refusal |

![The Store part](img/entry-project-store.png)
![The Machine part](img/entry-project-machine.png)

The shell sets the dialog's width; on a phone the dialog grows to the height the shell allows:
the head with **Close** and the footer stay put while the form scrolls. Every control is a 44 px
target, and long notes wrap instead of ending in an ellipsis.

![New project on a phone: a full-height dialog](img/entry-project-phone.png)

#### PostgreSQL

![PostgreSQL, Connect PostgreSQL chosen](img/entry-project-pg.png)

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Store tiles | The PostgreSQL Stores with their addresses; **Connect PostgreSQL** | Choose one, or connect a new one | `GET /api/storage` (read) | — |
| **Database URL** | ⓘ "Without a user, password or passfile, for example postgresql://db.internal:5432/app." | Type; a URL naming a login is refused; on Linux a `localhost` URL warns and offers **Use 127.0.0.1** | — | **Needs a database URL** |
| **User**, **Password** | ⓘ "Saved by this computer for this Store: the password goes to LayerFS on stdin and is never shown again." | Type | `store connect` (password on stdin) and `store get` on create | **Needs a user**, **Needs a password** |
| **Attached machines** | Checkbox tiles: attached ones first with how the Store answered there (**Reachable**, ***n* ms**, **Can’t reach**, **Not checked**), then those that can be attached (**+ attach**), then the rest; **Make first** / **First session** picks where the first session runs | Check to attach; ⓘ "Any attached machine can run this project’s sessions; each session picks one when it starts." | `store attach --machine` for each newly checked machine | **Attach at least one machine**, **Choose where the first session runs**; the buttons read **Attach *n* and create** |

### Import a folder

![Import a folder, numbered](img/entry-project-import.png)

The same form with a **Folder** field first: "Copies everything in it, including .git and
ignored files. The folder itself isn’t changed." The name follows the folder until you type
one.

| # | Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|---|
| 1 | **Browse** | | A folder list (**Choose a folder**, **Parent folder**, **Use this folder**) | — | on another computer: "The folder dialog opens only on the computer running DSH. Type the folder’s path." |
| 2 | **Start empty** | | Back to New project | — | — |
| 3 | **Import** | | Imports without a session; the project's page opens | `store create`, `project init <folder>`, `store move` | **Pick a folder** until one is set |
| 4 | **Import and open** | | The same, then opens a session | as above, then `sessions.choose` | — |

### Pick

![The project list](img/entry-project-pick.png)

| # | Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|---|
| 1 | Search | **Search projects or Stores** | Type → filters | — | — |
| | Rows | Name, *store* · *machine*, ***n* sessions** | Press → a new session in it | `sessions.choose`: `project get` | a why-word, or **Start *machine*** when it is stopped |
| 2 | ⚙ | **Set up *project*** (on hover) | → the project's settings, with a **Projects** back link | — | — |
| 3 | **Import a folder** · 4 **New project** | | → that mode | — | — |

### A project's settings

![t5-site's settings](img/entry-project-configure.png)

| # | Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|---|
| | Store | The Store's name and *machine* · *size* · *n* projects | — | `GET /api/storage` (read) | PostgreSQL: the attached machines instead |
| 1 | **Open** | | → the Store page in Center | — | — |
| 2 | Machine | Tiles; **here** on the current one | Choose another → **Transfer to *machine*** (the Store moves) | `store move` (a job) | a stopped machine offers **Start *machine*** first |
| 3 | ⋯ | **More**: **Hide from sidebar**, **Delete conversations** | Hide → the project leaves the sidebar's LayerFS view until its next session; Delete → **Delete conversations in *project*?** | — (remembered in this browser) / DSH's delete | **Hidden until its next session** |
| 4 | **Done** | | Closes | — | — |

A project whose Store is gone: "This project’s Store is not in this LayerFS home any more. Its
conversations are kept." with **Open Home**.

## Set up LayerFS

![Set up LayerFS, numbered](img/entry-setup.png)

Opens from Home's **Settings** (in the LayerFS × DSH panel), from the Set up card, and once per
page load on its own when something is missing (unless you chose **Later**). It reads
`setup.status` (`home get`, and `home init` when the folder does not exist yet).

| # | Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|---|
| | LayerFS | **Ready** or ***n* to fix** | — | — | — |
| | Folder | The LayerFS folder's path; **Contents** unfolds what it holds (Stores, Machines, Sandboxes, logs, project conversations, …) | **Open** → the folder in Finder; a copyable fix line when it cannot be used | `home get` (read) | **Created just now**, **Made by an older LayerFS**, **Not created yet**, **Can’t be read** |
| 1 | **Change folder** | | A path field with **Use** | — | "Uses *folder* after DeepSeek Harness restarts." |
| | Runtime | **LayerFS 2.0.0** and its commit; **Details** → its pieces (CLI, Host daemon, Linux bundle, Node SDK) | — | `--version --json`, `help --json` (read) | **Incomplete**, **No Linux bundle**, **From mixed builds** |
| 2 | **Change version** | | Opens the runtime picker (below) | — | — |
| | Machine types | ***n* of *total* types available**: Host, Docker, Lima, Apple Container | **Install** / **Set up** → how-to; **Check** → reads again | `GET /api/machines?fresh=1`: `home get`, `machine get`, `machine list` (read) | **Ready**, **Available**, **Not installed**, **Not running**, **Needs setup**, **Needs the Linux bundle** |
| 3 | **Check again** | | Reads everything again | as above | — |
| | **Later** | Only when something is missing | Closes; the need moves to Home | — (remembered in this browser) | — |
| 4 | **Done** | | Closes | — | disabled while something is missing |

![Change version](img/entry-setup-runtime.png)

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| **CLI or build folder** | A build folder or its `bin/layerfs` | **Use this build** → saves the CLI's real path | `runtime.save`: `--version --json`, `help --json` | **Use an absolute path.** |
| **Machine image cache (optional)** | | Type a folder | — | — |
| **Cancel** | | Closes the picker | — | — |

### Set up card

Shown in Center in place of Home's tabs while LayerFS is not set up: **LayerFS isn’t set up
yet** — "Choose a runtime and check the LayerFS folder to start using projects and machines."
(or **Finish setting up LayerFS**) with **Set up LayerFS** → the dialog above.

## Variants

- **DSH view vs LayerFS view** of Workspaces: project sessions are listed only in LayerFS view.
- **SQLite vs PostgreSQL** in the project dialog: PostgreSQL adds a database URL and a login,
  and the machine part becomes **Attached machines** (where sessions may run), not where a file
  lives.
- **Create vs Create and open** (and **Import** vs **Import and open**): the first makes the
  project and opens its page in Center; the second also opens a session in it.
- **A stopped machine** turns a project's + into **Start *machine***, in the sidebar and the
  project list alike.

## Modals opened here

| Modal | Opened by | What it does | LayerFS call | Undo |
|---|---|---|---|---|
| Project dialog | sidebar +, project control, ⚙, Home | New project, Import a folder, Pick, settings | `store create`, `project init`, `store move`, `sessions.choose` | delete the project on Home |
| Projects in sidebar | the checklist icon in the LayerFS view's header | Which projects the sidebar shows | — | check it again |
| Set up LayerFS | Home's **Settings**, Set up card, on its own | Folder, runtime, machine types | `home get` | choose the old runtime again |
| Choose scratch folder | **Enter a folder path** | Sets a project session's scratch | — | choose another |
| Rename conversation | a session's **Rename…** or a double-click | Renames it | — | rename again |
| Delete *session*? | a session's **Delete…** | Deletes the conversation from this DSH; the Branch stays | — | none |

## States and signals

- A project row's why-word (**Stopped**, **Unavailable**, **Machine stopped**) says why + is
  disabled; its tip names the reason, and **Start *machine*** fixes the common case.
- **Could not open the project** on the project control: the project, its Store or its machine
  cannot be reached; open Home to see which.
- **Not archived** under a session row: DSH refused the archive; its tip has DSH's message.

## Where next

[Home](home.md) · [Conversation](conversation.md) · [Project](project.md) · [Machine](machine.md) ·
[Doctor](health.md) · [Logs](logs.md)

## Source

`src/client/storage/index.tsx` (sidebar row, rail fold) · `src/client/projects/WorkspacesView.tsx`,
`ProjectList.tsx`, `session-actions.tsx`, `SearchResults.tsx`, `list-locale.ts`, `view-mode.ts`,
`hooks.ts`, `recent.ts` · `src/client/hero/HeroProject.tsx`, `ScratchPicker.tsx`, `locale.ts` ·
`src/client/session/index.tsx`, `session.module.css` · `src/client/projects/setup/ProjectDialog.tsx`,
`Tiles.tsx`, `MachineTiles.tsx`, `run.ts`, `model.ts`, `locale.ts` ·
`src/client/setup/SetupDialog.tsx`, `SetupCard.tsx`, `RuntimePicker.tsx`, `store.ts` ·
`src/host/sessions/index.ts` (`sessions.*`, `session.place`, `projects.recent`, `projects.catalog`) ·
`cordis.patch.yml` (the `preset-layerfs` row) · shots: `tools/guide/shots/entry-points.mjs`
