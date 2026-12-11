# Entry points

> Screenshots come from the guide's fixture on a private dev server: the Stores `guide-notes`
> (project `handbook`) and `demo-starter` (project `bookshelf`) on `macos-host`, and the session
> **Handbook notes**, which used both.

> **Where:** the DSH window, outside Center · **Opens from:** — (always there) · **Source:** see the end

Every place LayerFS shows in DSH's own window: the sidebar row that opens Center, the project
picker in the header of a session that used a project, the **New session** buttons that start
a session from a project, and the dialogs LayerFS opens (the project dialog, Set up LayerFS).
Everything else in the window is DSH's own: the session list, the New Session screen, the
mode and model pickers.

![The DSH window with LayerFS's entry points, numbered](img/entry-sidebar.png)

| # | Component | What it is |
|---|---|---|
| 1 | LayerFS row | The sidebar row that opens Center ([Home](home.md)) |
| 2 | Session row | A session in DSH's own list, under its DSH workspace. A session that used LayerFS is listed like any other |
| 3 | Project picker | In the session's header, beside the mode: the project its tabs show, with the menu of every project it used |
| 4 | LayerFS tabs | **Trajectory**, **Files**, **History**, **Workspaces**, **Stats**, added once the session is bound ([Conversation](conversation.md)) |

## Layout

DSH's sidebar holds the **LayerFS** row (with Plugins, Automation tasks, More) and DSH's
Workspaces list, unchanged: every session, bound to a project or not, is listed under the DSH
workspace it was opened in, with DSH's own row menu (**Pin session**, **Rename**, **Fork
session**, **Copy Session ID**, **Show in Finder**, **Archive session**). The New Session
screen is DSH's own too: the workspace folder, the mode (**Standard mode**, …) and the model;
LayerFS adds no control there. LayerFS shows in a conversation only once the session has used
a project: the picker in its header and the tabs in its tab row.

## Sidebar LayerFS row

![Center open, the sidebar folded to a rail](img/entry-center-rail.png)

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| LayerFS row | The LayerFS glyph and **LayerFS** | Press → Center opens on its last page (Home the first time) and the sidebar folds to its icon rail; **Fold sidebar with LayerFS Center open** in the wide footer folds it again | — (opens a view; Home then reads, see [Home](home.md#layout)) | highlighted while Center is open |
| Rail LayerFS icon (1) | The same row, folded to its glyph | Press → Center | — | — |

## Project picker

![The project picker's menu in a session's header, numbered](img/entry-picker.png)

Shown in the header of a session that used at least one project, right after the mode label
(**Standard mode**), on every tab. It names the project the session's **Files**, **History**
and **Stats** tabs show. A session that never used LayerFS has no picker.

| # | Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|---|
| 1 | Button | The LayerFS glyph, the active project as `<store>/<project>`, its place (**1/2**) when there are several, a chevron; aria **Project: *project*** | Press → the menu | `session.projects` (the bindings table, no LayerFS call) | greyed with its reason as the tip when the project is removed or unreachable |
| 2 | Project rows | Every project the session used, newest call first: a colour dot (the same colour as its tags in the Trajectory), `<store>/<project>`, the Branch it last wrote (none for read-only use), a check on the active one | Choose → that project becomes active for Files, History and Stats together; the choice is kept for the session | — | a removed project is greyed with **Removed: this name now names another project** or **Removed: the project no longer exists**, and can still be chosen to read its history; an unreachable one reads **Unreachable: *reason*** |
| 3 | **Open project page** | | Press → the [Project](project.md) page of the active project in Center | — (navigation; the page then reads) | — |

The default active project is the one of the session's newest call that is still there. The
picker never follows later calls on its own once you chose one. A click on a call's project
tag in the Trajectory also makes that project active.

## New session from a project

![The project page's Sessions tab, with New session (1, 2)](img/project-sessions.png)

There is no project control on DSH's New Session screen. To start work in a project, press
**New session** on the project: in the [Project](project.md) page's header (1), on its
[Sessions tab](project.md#sessions) (2), or at the foot of its Peek on [Home](home.md#projects).
Each one does the same:

1. An ordinary DSH session opens, in the workspace of the conversation on screen, else in the
   **Scratch** workspace (made once, a plain folder).
2. Its message box holds a draft that names the project: `Work on LayerFS project
   guide-notes/handbook: `. Type what to do after it (tip: *Start a session with a draft that
   names this project. Nothing is sent until you send it.*).
3. Nothing is sent and nothing is bound yet. The session binds the project once you send the
   message and the agent's own `"$DSH_LAYERFS_CLI"` call uses it; the picker and the tabs then
   appear within one event.

Pressing **New session** again for the same project on the same workspace keeps the draft as
it is (the text is not written twice); text you typed stays either way. **New session** is off
while the project's Store cannot open (**Sessions are unavailable while this Store cannot
open**).

| Component | Where | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| **New session** | Project page header, Sessions tab header, the project's Peek | Press → a DSH session with the draft (above) | — (`sessions.prepareScratch` when no workspace is on screen; no LayerFS call) | off while the Store cannot open |

Any session can also work in a project without these buttons: ask it to (name the project in
your message), and the agent's first call on it binds it. Naming it alone does nothing.

## Sessions in DSH's list

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Session row | DSH's own row: the title and its age; bound sessions carry no mark | Press → the conversation; DSH's row menu | — | — |
| **Fork session** (DSH's) | | A new conversation with the turns so far; it starts bound to its source's projects, with the source's checkpoints marked inherited, and writes its own Branches from its first call | — until its agent calls LayerFS | — |
| Delete (DSH's) | | The session is deleted from DSH; its rows leave the bindings table and its projects' Sessions tabs. The projects and Branches stay in LayerFS | — | — |

While a conversation opens from a LayerFS page (a Sessions row, a Peek, a Logs call's **Open
session**, Jump to), a centred **Opening the conversation…** status sits over the pane until
the open lands or is refused: a status pill, not a backdrop.

## Project dialog

One dialog in two modes, **New project** and **Import a folder**. It opens from Home's
**New project** and **Add** menu, and a Store's **Add project**. It makes the project and
opens its page; it never opens a session.

### New project

![New project, numbered](img/entry-project-new.png)

One scrolling form: the name, then **Store**, then **Machine**, with **Cancel** and
**Create** at the bottom. Fill what you need in any order; a press with
something missing scrolls to it and marks it (**Enter a name**, **Needs a name**, **Pick a
Store**).

| # | Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|---|
| 1 | Name | **Project name**; **Saved as *slug*** when it changes | Type | — | **Store *store* already has a project named *name*. Pick another name or Store.** |
| 2 | From folder | A folder icon | Press → the form becomes [Import a folder](#import-a-folder) | — | — |
| 3 | Kind of Store | **SQLite** · **PostgreSQL** (the count on hover) | Choose → that kind's Stores; the kind's last-used Store is chosen, else a new one | `GET /api/storage` (read) | — |
| | Store tiles | Up to four Stores of that kind: name and *machine* · *n* projects (**This Mac** for the host; **last used** on the last one), or a PostgreSQL Store's address; **All *n*** → the full list (**Choose a Store**, with a filter); **New SQLite Store** / **Connect PostgreSQL** | Choose one, or make one: **Store name** (the project's name is the placeholder) | `GET /api/storage` (read) | a taken name is renamed free: "A Store named *taken* exists, so the new one is named *store*." |
| | Machine | Tiles (**This Mac · Default**, **Docker**, **Lima VM**, …), **All *n*** (**Choose a machine**: Running, Stopped, Can’t run here now), **New machine** | Choose where the Store file lives ("Where the Store file lives. Its projects’ sessions run there."); **New machine** → Home › Machines with Add machine, then back with what you entered | `GET /api/platforms`: `home get` (read) | a stopped machine offers **Start *machine*** first (`machine start`); choosing another machine for an existing Store says **Transfers *store* to *machine*** and the button becomes **Transfer and create** |
| 4 | **Create** | | Makes the project; the project's page opens in Center. No session is opened: start one there with **New session** | `store create`, `project init` (polled job), `store move` (when not on the host machine); folder check `POST /api/project-sources/check` | progress per step; **Create stopped** with **Edit *part*** on a refusal; reads **Transfer and create** when the Store must transfer |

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
| **Attached machines** | Checkbox tiles: attached ones first with how the Store answered there (**Reachable**, ***n* ms**, **Can’t reach**, **Not checked**), then those that can be attached (**+ attach**), then the rest; **Make first** / **First session** picks the machine listed first | Check to attach; ⓘ "Any attached machine can run this project’s sessions; each session picks one when it starts." | `store attach --machine` for each newly checked machine | **Attach at least one machine**, **Choose where the first session runs**; the buttons read **Attach *n* and create** |

### Import a folder

![Import a folder, numbered](img/entry-project-import.png)

The same form with a **Folder** field first: "Copies everything in it, including .git and
ignored files. The folder itself isn’t changed." The name follows the folder until you type
one.

| # | Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|---|
| 1 | **Browse** | | A folder list (**Choose a folder**, **Parent folder**, **Use this folder**) | — | on another computer: "The folder dialog opens only on the computer running DSH. Type the folder’s path." |
| 2 | **Start empty** | | Back to New project | — | — |
| 3 | **Import** | | Imports the folder; the project's page opens | `store create`, `project init <folder>`, `store move` | **Pick a folder** until one is set |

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

- **A session with no LayerFS call** is stock DSH: no picker, no LayerFS tabs, DSH's own
  Trajectory. Its bash still has `$DSH_LAYERFS_CLI`.
- **A session bound to several projects** shows their position in the picker (**1/3**); one
  of them is active at a time.
- **SQLite vs PostgreSQL** in the project dialog: PostgreSQL adds a database URL and a login,
  and the machine part becomes **Attached machines** (where its Sandboxes may run), not where a
  file lives.

## Modals opened here

| Modal | Opened by | What it does | LayerFS call | Undo |
|---|---|---|---|---|
| Project dialog | Home's **New project**, Add menu, a Store's **Add project** | New project, Import a folder | `store create`, `project init`, `store move` | delete the project on Home |
| Set up LayerFS | Home's **Settings**, Set up card, on its own | Folder, runtime, machine types | `home get` | choose the old runtime again |

## States and signals

- **A greyed project in the picker**: removed (its name is gone, or names a new project now)
  or unreachable (its Store or machine does not answer, with LayerFS's reason). The session
  keeps it; its History and Stats show what was last read.
- **Could not read this session’s projects** with **Retry**, or **Could not refresh this
  session’s projects.** over the last answer: `session.projects` failed; the tabs keep what they
  showed.
- **No LayerFS project used yet** in a LayerFS tab (a split view with a session that never
  used one): nothing to do.

## Where next

[Home](home.md) · [Conversation](conversation.md) · [Project](project.md) · [Machine](machine.md) ·
[Doctor](health.md) · [Logs](logs.md)

## Source

`src/client/storage/index.tsx` (sidebar row, rail fold) · `src/client/views/ProjectPicker.tsx`,
`index.tsx` (the picker in the session header), `session-projects.ts` ·
`src/client/storage/ProjectSessions.tsx`, `project-sessions.ts`, `hooks.ts` (`useNewSession`),
`src/client/api.ts` (`newSession`) · `src/client/projects/opening.tsx` (Opening the
conversation) · `src/client/projects/setup/ProjectDialog.tsx`, `Tiles.tsx`, `MachineTiles.tsx`,
`run.ts`, `model.ts`, `locale.ts` · `src/client/setup/SetupDialog.tsx`, `SetupCard.tsx`,
`RuntimePicker.tsx`, `store.ts` · `src/host/sessions/index.ts` (`session.projects`,
`sessions.list`, `sessions.open`, `sessions.prepareScratch`, the `layerfs:cli` note),
`src/host/sessions/bindings.ts` (the bindings table) · shots: `tools/guide/shots/entry-points.mjs`
