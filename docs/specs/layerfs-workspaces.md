# LayerFS projects: sidebar and the project dialog

Status note (2026-12-11): the sidebar's LayerFS view and the New Session project
menu described here are removed by `sessions-bind-by-use.md`; project creation and
import live on the Storage pages. The model of homes, machines and Sandboxes below
still holds.

Status: **implemented** (2026-11-13, fifth pass). Covers the sidebar's LayerFS
view, the New Session project menu and the project dialog, one modal that
creates, imports, configures and picks projects. There is no Projects page and
no per-project page.

## 1. The model the UI follows (LayerFS 2.0)

- The LayerFS Home (`~/.layerfs`) holds records only. Nothing runs "in" it.
- The host machine (`macos-host` on macOS, `linux-host` on Linux; platform
  `host`) is this computer's own machine, built in and enabled in a new home;
  like any machine it can be stopped and started. `docker` is built in too; Lima / apple-container machines are made by hand. Nothing
  starts a machine by itself.
- A **SQLite Store** is one file on exactly one machine. `store create` puts it
  on the host machine; `store push` / `store pull` move it (both machines running; the
  whole Store moves, every project in it; refused while one of its projects
  has a Sandbox).
- A **PostgreSQL Store** is on no machine. `store connect` records one
  connection, and any machine that runs PostgreSQL Sandboxes reaches it;
  nothing is attached. The plugin keeps one machine per Store, where its
  sessions run (postgresql-stores-ui.md §2). It belongs to the Store, not one
  project.
- A **project** is `<store>/<name>`. Its sessions run on its SQLite Store's
  machine, or on the machine its PostgreSQL Store runs on (the saved choice,
  else docker, else the host machine).
- `project init` never creates a Store. The UI creates SQLite projects on
  the host machine and then pushes the Store.

## 2. One dialog

`projectDialog.open(request)` (`src/client/projects/dialog.ts`) shows the
dialog in one of four modes:

| Mode | Opened from |
| --- | --- |
| `new` | sidebar `+` → New project, the sidebar's empty state, New Session menu → New project…, the picker's New project |
| `import` | sidebar `+` → Import a folder…, New Session menu → Import a folder…, the picker |
| `configure` | ⚙ on a sidebar row, a New Session menu row or a picker row |
| `pick` | sidebar `+` → Other project… |

The dialog renders from the first mounted host (the sidebar foot's
`sidebar.footer.action` entry, or the New Session row), so it shows once
wherever it opens. It is a headless `Modal` with its own head: the LayerFS mark
in a tile, the title, one line under it, and Close.

## 3. Create, import and configure

### Create / Import

A short form: a **Name** and one **Save to** list of Stores. Most projects need
only the name: the list starts on the last-used Store. The page scrolls inside
a height cap while the head and the footer stay put; the footer says where the
project goes (`website → shop`). Opened from the picker, the head has a
**‹ Projects** link back to it.

- **Name**: free text, saved as its slug (`Saved as <slug>` shows when they
  differ). **From folder…** beside it turns the form into an import (the title
  follows): a **Folder** field appears above the name (an absolute path;
  Browse opens a native dialog; **Start empty** goes back), and the name
  follows the folder's until one is typed. Import a folder opens it there.
- **Save to**: one list, always open. **Existing** Stores first (the last-used
  on top with a **Last used** tag, then by name; each row has its kind mark,
  name, `SQLite · <machine> · N projects` or `PostgreSQL · <server> · N
  projects`, a status tag, and Open Store on a broken one, which can't be
  picked). More than five fold after four, behind **N more Stores** (the
  chosen one always shows), and a filter box appears in the list's head. Then
  **New**: **New SQLite Store** and **Connect PostgreSQL…**. Picking a row
  sets the Store and its kind: there is no separate kind or New / Existing
  choice.
  - **Default: the last-used Store** — the Store of the newest project with
    sessions on this DSH (`projects.recent`, §7; a Create opens a session, so
    the Store of the last project made or worked in). A SQLite Store whose
    machine is stopped stays the default (its Start shows). When the
    last-used Store can't be used (broken, or a PostgreSQL Store that is not
    ready) the default is a new SQLite Store and a line says so. With no
    last-used Store (a first project) it is a new SQLite Store named after the
    project (`-2`… when taken, with a notice).
  - **The chosen row opens in place** and asks only what it needs:
    - an existing SQLite Store: `On <machine>.` and **Move to another
      machine…**, which shows the machine tiles (choosing another moves the
      Store; **Keep it there** hides them again);
    - an existing PostgreSQL Store: **This session runs on** tiles;
    - a new SQLite Store: its **Store name** (follows the project's) and
      **Store file on** tiles;
    - a new connection: Store name, the URL without a user or password, User
      and Password (saved by this computer for the Store; the password goes to
      LayerFS on stdin), and **This session runs on** tiles.
    Tiles show the machine's mark, name, state and a Default or Here now
    badge; PostgreSQL offers only machines that run now and run PostgreSQL
    Sandboxes, and none is guessed. **New machine** closes the dialog and
    opens Add machine (`openStorage(api, 'machines:new')`); when Add machine
    closes, the dialog comes back with its entries, and a machine made there
    is chosen (`projectDialog.leave` / `resume`). The panel also
    holds what needs the person: the auto-renamed new Store, the PostgreSQL
    machine that will be attached, the warning that moving an existing SQLite
    Store moves its other projects too, and a named **Start** for each stopped
    machine Create needs (Create starts no machine itself).
- **Errors** show at the field, never as a disabled button: an empty name
  (`Enter a name`), a name the chosen Store already has (from its first 20
  project names; LayerFS refuses the rest), an invalid folder, URL or Store
  name. Create and open with something missing focuses the name or scrolls to
  the chosen row's panel.
- **Create and open** runs these steps (model.ts `createSteps`), listed with
  their state at the top of the page; a stopped Create shows Refused (or No
  answer), the step, LayerFS's words as the dot's tip, and Edit, which focuses
  the name or scrolls to the chosen row's panel:
  - an import checks the folder first, so a wrong one leaves no empty Store;
  - SQLite: create the Store when new → Init → place it on the chosen machine
    when it differs from where the Store is → open a session;
  - PostgreSQL: connect when new → Init → attach the chosen machine when it is
    not yet → open a session on it.

  On success the dialog closes and the new session is on screen.

### Configure

- Head: the project name and `<store>/<name>` (and ‹ Projects when opened
  from the picker). One pane, the same labels and spacing as Create.
- **Store** card: its mark, name, kind, server for PostgreSQL, how many
  projects share it.
- **SQLite Runs on**: the tiles, the current one marked Here now. Choosing
  another shows the move warning and **Move to <machine>** in the footer, which
  starts both machines if needed and places the Store.
- **PostgreSQL Runs on**: the tiles, the current one marked Here now. Choosing
  another shows **Run on <machine>** in the footer, which saves the choice
  (`POST /api/stores/<s>/runs-on`). Applies to every project in the Store.
- Footer: **Hide from sidebar** (per browser, until the project's next
  session) and Done. A project whose Store is gone says so and offers Open
  Resources.

## 4. Pick

- A search field (project or Store) and every project: LayerFS mark, name,
  Store with its kind mark, the machines it runs on with their marks, and its
  session count, or words when it can't run (Machine stopped, Removed,
  Replaced). Store names carry no kind icon. Projects that can run come first, most used first.
- A row starts a session in the project and closes the dialog; **Start**
  starts a stopped machine; **⚙** (on hover) switches to configure.
- Footer: Import a folder, New project.

## 5. Sidebar (LayerFS view)

- Projects with at least one session on this DSH (`projects.recent`, §7),
  newest activity first; unused drafts count.
- Rows match DSH's own Workspaces list (34px, 14px titles, one 16px leading
  slot): the **LayerFS mark** in the row's grey, blue while it holds the
  selected session, swapped for the fold arrow on hover or keyboard focus,
  then the project name. Store and machine marks stay in the tooltip rather
  than on every row. **No status lights.** When it can't run, a few words
  follow the name. A project LayerFS no longer has is greyed; it does not wear
  a separate pill. Sessions keep an empty leading slot so their titles line up
  under the project's.
- Project-row hover or focus: **⚙** (configure) and **+** (new session);
  **Start** instead of `+` while its machine is stopped.
- A session row shows its time at rest (a running dot while DSH says it is
  running; words remain for Stored, Unavailable or Interrupted). Hover or
  focus hides that trailing time/state and shows **Unpin** when pinned plus
  **⋯** (DSH's 5px between the 24px buttons, as on project rows).
  Right-click opens the same menu. Its order follows DSH: Pin/Unpin, Rename…,
  Fork; then Copy session ID, Reveal scratch folder where a host scratch path
  exists, Show LayerFS calls; then Archive… and red Delete… (confirmed). Double-click renames; Mod+Alt+G remains DSH's rename shortcut.
  Copy feedback and action failures are row-local notices, never global toast.
  Pinned sessions lead their project in DSH's pin order (DSH's pin list is
  global, so DSH's own list shows the same pins); the rest keep their order.
  Archive lives in the menu, not inline: an archived session leaves the
  project's list and comes back through search's Unarchive (or DSH's own
  view, where an archived row keeps Rename, Fork and Unarchive).
- Rename uses DSH's session rename, with DSH's rules: an unnamed session
  starts from an empty draft, an empty draft cannot be saved, an unchanged
  title can. The live DSH title wins over the archive mirror when local and
  stored rows merge, so a rename survives the next archive read; the mirror
  still fills a local row with no title. Fork reads `session.state` and calls
  `checkpoints.branch` at the newest finished `turn` checkpoint with an
  `endSeq` and a commit, so the child starts with that turn's files as well as
  its conversation prefix, and opens. Show LayerFS calls opens Logs filtered to
  the caller filter `dsh_<session>_`, which covers the session and its
  subagents.
- Header: search, the LayerFS switch, Projects in sidebar and `+` (recent
  projects, Other project…, New project, Import a folder…). Like DSH's header
  buttons the switch has no fill: the LayerFS mark is grey in DSH's view and
  in its own colours in this one. Nothing under the list: Resources is in the
  LayerFS navigation.
- Search, as DSH's (metadata part, no content search): the button opens a
  field across the header; a non-blank query replaces the project tree (kept
  mounted, so open projects stay open) with one flat list of this DSH's
  project conversations whose title, project name or session id contains it,
  case-insensitive, at most 20. A result shows its project; choosing it opens
  the session and closes the search. An archived result is greyed, reads
  Archived and offers Unarchive; pressing it explains instead of opening.
  Escape or ✕ closes the search.

## 6. New Session project menu

- Each project row: the LayerFS mark, the name, and where it runs. The Store
  is in the tooltip. A row picks the project for this session; **⚙** (on
  hover) opens configure.
- New project… and Import a folder… open the dialog.

## 7. Projects with sessions (`projects.recent`)

A host operation answering `{ projects: [{ project, projectId, lastActivity,
newestSession, sessionIds }] }` from this DSH's own records (bindings, pending
placements, owned sessions with a local log; not subagents, not the Scratch
project). It never calls LayerFS. `lastActivity` orders rows; `newestSession`
decides when a hidden project shows again.

## 8. Readiness

A project's machine for readiness is its SQLite Store's machine, or for
PostgreSQL the machine its Store runs on (§1; the Store row's `runsOn`), read
from `/api/storage`. Readiness shows as words, never a light.

## 9. Not in scope

- Choosing the machine per session for PostgreSQL projects (the host picks).
- Resuming a Create interrupted by closing the page.
