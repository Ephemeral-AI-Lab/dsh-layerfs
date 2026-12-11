# Components

These parts appear on more than one page, so each is described once here. Page guides
link to the sections below instead of repeating them.

## Nav bar

The strip across the top of every Center page. It shows where you are, gets you
elsewhere, and adds things. On Home it holds only the crumb **Home**, the page search,
**Jump to** and **Add**, because Home's [head card](home.md#head-card) carries **Logs**,
**Settings** and Refresh; on every other page those three are in the bar's ⋯ **More** menu.

![The head card's tools on Home: 1 Logs, 2 Settings, 3 Refresh](img/home-navigation.png)

The bar has three widths:

- **Wider than 834 px with a mouse**, the full bar. When the crumbs do not fit, the ancestors
  fold into one **…** crumb (**Show hidden path**) that lists them; the current page is never
  folded.
- **641–834 px, or any touch screen wider than that**, the same parts at touch size. The crumb
  list scrolls sideways instead of folding, and is kept scrolled to the current page.
- **640 px wide or less (a phone)**, one row: Back, an address pill, **+** (Add), and ⋯
  **More**. The pill shows a house for Home, **…** for the ancestors and the current
  page's name, with a search glyph; pressing it opens Jump to with the path above first.
  Forward and any running transfer move into **More**, beside **Logs**, **Settings** and
  Refresh (on Home too).

![The nav bar on a project page, numbered](img/home-nav-bar.png)

| # | Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|---|
| 1, 2 | Back · Forward | Arrows | Press → the previous or next Center page (up to 50 are kept) | — (local history) | Hidden while neither can move; off at either end |
| 3 | Breadcrumb | `Home › Stores › hostmode-demo › notes` | Press a crumb → that page (**Stores** or **Machines** → Home on that tab); **…** (**Show hidden path**) → the folded ancestors | — | The last crumb is the page you're on. With a mouse, ancestors that do not fit fold into **…**. On a touch-sized window every crumb is at least 44 px wide, so a short name is still easy to press; the current one keeps its natural width and never ends in an ellipsis, while the ancestors scroll aside and the list follows the current page. On a phone the crumbs become the address pill |
| 4 | Crumb switcher | A chevron after a crumb (**Switch from {name}**), or a caret on the current crumb, when that place has siblings | Press → a menu of its siblings (every Store, every project in this Store, …) with their kind and place → open one | — (uses what Center already read) | Only when there is more than one sibling |
| | Transfers | ***store* · *doing*** (one) or **{n} transfers**, with a progress bar, while moves or upgrades run | Press → that Store's page (one job), or a menu of them (several) | — (the jobs Center already tracks) | Hidden when nothing is running |
| | Page search | **Search projects and Stores**, on Home's Projects tab only | Type → only matching projects; **/** focuses, **Esc** clears | — (filters rows already read) | **No project matches “{q}”** with **Clear search** |
| 5 | **Jump to** | A field with **⌘K** (**Ctrl+K**); on a phone the address pill | Press it or use the shortcut → **Jump to a session, project, Store, machine or Sandbox**. With an empty query from the address pill it starts with **Path above** (each ancestor of this page, the nearest first, so the first hit goes up one level) and **Beside this page** (the current page's siblings), then Projects, Stores, Machines, Sandboxes and Sessions. A Sandbox opens its machine's Workspaces tab; session hits show the title and ID and open the conversation. **↑ ↓ to move · Enter to open · Esc to close** | — (searches what Center already read, and this browser's sessions) | **Nothing matches “{q}”**. At most 60 hits. The shortcut is off while a dialog is open |
| 6 | **+ Add** | **New project**, **Import a folder**, **New Sandbox**, **New Store**, **Connect a database**, **New machine** | Opens that dialog | `store create` · `store connect`, `store get` · `machine create` · `sandbox create`. New project: `store create`, `project init`, `store move` | An item that cannot run here stays in the menu, off, with the reason as its tip |
| 7 | ⋯ **More** | Three dots, on every page but Home (on a phone, on Home too) | Press → **Logs** (`LayerFS › Logs`, [Logs](logs.md)), **Settings** ([Set up LayerFS](entry-points.md#set-up-layerfs)), **Refresh** where the page has one; on a phone also **Forward** and any running transfer | Settings: `home get` (read); Refresh: the page's own reads | **Refresh** is off while the page reads |

![The More menu on a project page](img/home-more-menu.png)

![A crumb's switcher](img/home-crumb-switcher.png)

![Jump to](img/home-jump.png)

![Session results with titles and IDs](img/home-jump-search.png)

![The Add menu](img/home-add-menu.png)

There is no Doctor button: each doctor starts from a **Diagnose** button beside the thing it
checks, and its answer shows in the [doctor bar](health.md#doctor-bar) under the nav bar.

## Head card

The card at the top of Home, under the tabs: the LayerFS × DSH lockup, what needs you most,
and Home's tools (**Logs**, **Settings**, Refresh). It is described in full on
[Home › Head card](home.md#head-card); the parts other pages share are its status line,
whose needs are the [needs-you notices](#needs-you-notices) below, and its status dots
([Status words and dots](#status-words-and-dots)).

![The head card, numbered](img/home-overview-head.png)

On a phone the status line takes the card's full width under its tools: the words wrap to the
width they need, and the action takes the next line at thumb size.

When the pinned runtime does not answer, **LayerFS unavailable** sits beside the title (press
it for [Set up LayerFS](entry-points.md#set-up-layerfs)); when Docker cannot run here, a
**Docker unavailable** chip does (press it to see why and which docker machines it names). Use
**+{n} more** to show or hide the remaining needs and their fix buttons under the card. A
refused action appears there with **Dismiss**.

## Needs-you notices

What the head card's status line and its **+{n} more** list hold, most urgent first.
Each notice names the thing, says why in LayerFS's words (in its tip), and offers the fix.
A double click only presses once. If the fix is refused, the refusal shows under the
status line.

| Component | Tone | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| **Finish setting up LayerFS** (after you chose **Later**) | Warning | **Set up LayerFS…** → the dialog | `home get` | Clears when setup is complete |
| A failed job: **{what} {place} failed while {phase}**, **Push to {place} failed while {phase} · Store stays on this computer**, **Interrupted · final result unavailable**, **Outcome unknown · inspect the Store** | Danger | The [fix button](#fix-buttons) (**Start {name}**, **Restart {name}**, **Compact {name}**, **Save a login…**, **Connect again…**, **Run the {n}-step fix…**), or **Open {name}** (the Sandbox holding the Store), or **Retry** (**Retry push** when a move already pulled to this computer). **Dismiss** | The fix's calls (for example `machine start`). **Retry** repeats the job (`store move`, …); **Retry push** pushes from this computer without pulling again | Clears after a later success (including a push after a failed move), when the Store is removed, or on Dismiss |
| **{kind} can’t run here now: {reason}** | Warning | **Open** → the machine | — | Clears when the platform is available |
| **{machine} is not answering[, so {stores} cannot open]** | Danger | **Open**. **Stop {machine}** → **Confirm: stop {machine}** (shuts down {machine}'s VM and records it as stopped) | `machine stop` | Clears when the machine answers |
| **{machine}’s VM is gone[, so {stores} cannot open]** | Danger | The fix, or **Open** | The fix's calls | |
| **{machine}’s record is out of date…** | Danger | **Open** | — | Clears when the record is updated |
| **{machine} needs you** | Danger | **Open** | — | |
| **{store} is down** / **is unreachable** / **needs its update** / **needs its user and password** | Danger | The fix, or **Open** → the Store | The fix's calls (`store connect`, `store attach`, …) | Clears when the Store is ready |
| **{machine} is stopped and holds {stores}**: its projects can't open until it runs | Warning | **Open** | — | Clears when the machine runs |

Hovering a notice's dot shows **Problem**, **Warning** or **Note**. A doctor's findings are
not notices: they show in the [doctor bar](health.md#doctor-bar). The notices come
from what Center already reads about Stores, machines and platforms (`home get`,
`machine get`, `machine list`, `store list`, all reads).

## Status words and dots

A state is written as a word, and a dot appears only where something is wrong. The rule is
one line: **a working thing is quiet, a failure keeps its red dot.** Only dots that signal a
problem carry a soft glow — neutral/stopped dots and passing green marks stay plain.

All status colours come from the plugin's five `--lf-tone-{success,warning,danger,info,neutral}-*`
token sets (`fg` for text, `dot` for dots and icons, `bg` and `border` for tinted surfaces,
`solid` / `solid-hover` / `on-solid` for destructive buttons), rendered through the shared
`StatusDot`, `StateChip`, `Callout` and `DangerButton` components. Circular dots and pills
always opt into `corner-shape: round` so they render as true circles rather than squircles.

| Where | Everyday state | A failure |
|---|---|---|
| The head card's status line | **Nothing needs your attention**, no dot | A dot before the need: red for a problem, amber for a warning |
| A Store row or a Store page's head | Nothing at all while the Store is ready; **docker is stopped** as a word, no dot (a stopped machine is stopped, not broken) | **Broken · …** keeps its red dot |
| The doctor bar | ***what*: no problems found.**, green | Amber with problems, red when a problem is an error |
| A machine row or page | **Running** / **Stopped** as words | **Needs repair**, **Docker not running**, **Unavailable** keep their state colour |
| A Sandbox heading on a Workspaces tab | **Ready** with a green dot, **Starting…** | **Stopped**, **Broken** and **Failed** keep their state colour |
| A Home tab | The name alone | Its trouble (Stores with errors and the projects in them, stopped or almost full machines) is listed in its tip and for screen readers, with its total |

## Disabled buttons that say why

A greyed button whose reason only appears in a screen reader is a dead end, so Center's
disabled actions keep their reason in reach: an `ExplainedButton` (and a menu item with a
`disabledReason`) stays focusable, is marked `aria-disabled` rather than `disabled`, and
shows its reason in a tooltip on hover or keyboard focus.

- **Buttons:** a Store page's **Add project**; a machine's Stores tab **Move a Store here** /
  **Add Store**; a machine Peek's **Add Store**; Home's **New machine**; a Store Peek's
  **Compact** while a job runs.
- **Menu items:** the Store menu's **Move to…**, **Pull to this computer**, **Upgrade** and
  **Compact**; the machine menu's **Remove** (a built-in machine, an unreadable record, or an
  action still running); the Add menu's items that cannot run here.
- **No reason, because they are always pressable:** **Disconnect** and a Store menu's
  **Remove** confirm before they act instead.

A button that is simply unavailable until something else happens says which thing, as
**Start docker first** does.

## Monospace

Commands, file paths, commit ids, version ids and source code are set in DSH's code font
(`--ds-font-family-code`), never in the prose font: they are the parts a reader copies.
That covers the CLI line in a [fix](components.md#fix-buttons) or a doctor bar's node,
the pins in [Set up LayerFS](entry-points.md#set-up-layerfs), the paths and ids on the
[Files tab](project.md#files), a runtime or commit badge, and the folder, Store name,
database URL, login name and user fields of the [project dialog](entry-points.md#project-dialog).

## Text contrast

Small muted labels and links pass WCAG AA (4.5:1) in both themes. In the light theme the
muted label colour reads at 5.8:1 and a link at 5.4:1 on their surfaces; the dark theme's
shared link reads at 5.99:1 and keeps its token. A Branch tag's label picks a light
or a dark ink per lane colour, so a tag stays readable whatever colour its family got.

## File views

A project's saved files, read-only, either at a Branch's newest save or at a saved id.
They appear on the [Project page's Files tab](project.md#files) and as the
[Files tab](conversation.md#files) of a session bound to the project, where they open on the
Branch the session last wrote.
Files are read from LayerFS, never from a Sandbox, so work that hasn't been committed
doesn't show here.

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Branch picker | The Branch shown. `main` is under **Published** and the others under **Branches**, each with its head's short id. A `dsh.<id>` Branch of a session from before binding by use reads **Session `<id>`** (· **restore `<n>`**). Internal `dsh.project.*` / `dsh.session.*` Branches are hidden. | Pick a Branch → the tree and open files are read again at its head. **Load more branches** → the next 100 | `branch list`, `branch get main` (read; the host keeps the Branch list for a few seconds) | While the list loads, a Branch opened by name shows its tree right away |
| Saved line | **Saved `<id>`**: the version on screen | **Show latest** (after **Open at this commit**) → back to the Branch head | — | |
| **Find in opened folders** | Filters the entries already read | Type to filter. **Escape** clears | — | **No file in the opened folders matches.** |
| Folder tree | Folders first, then files, by name. A folder is read when you open it. Keyboard: arrows, Home/End, type-ahead, Enter | Open a folder. Open a file in a tab | `file list` at the saved id (read; 1000 per page) | **Reading…**, **Empty folder**, **This folder could not be read**, **Show more entries** |
| Open files | One tab per file. The README opens on your first visit | Select a tab. **×** closes it | — | **Read-only files** when none is open. **Open a file from the tree** |
| **Code · Blame · History** | How the file is shown. The choice carries over to other files | Switch | — | |
| Code | Numbered, highlighted text, with **Wrap lines** and **Copy** | **Show more lines** → the next 1000 | `file stat`, `file read` (read) | **Showing lines 1–N.**, **Binary file · `<size>`**, **This path is absent at the selected saved version.**, **A long line was clipped.** |
| Blame | Lines grouped by the version that last wrote them: message, short id, age, **from `<branch>`**. The newest group is marked | Click a group → History with that version selected. **Show more lines** | `file read`, `file blame` (same window), `file history` for times (read) | **Reading who wrote each line…**, **Unknown version**, **Part of this answer is approximate** |
| History (one file) | The versions that changed this file, newest first, tagged **Added** / **Removed** | Select a version → its diff. **Include other branches**. **Compare with:** **Previous version** or any listed version. **Load earlier versions** | `file history` (read; 50 per page), `commit diff --path --with patch` (read) | **No saved versions of this file**, **This version added the file.**, **The search stopped early…**, **Only metadata changed**, **No content changes**, **Binary comparison · …** |

When LayerFS refuses a read, the view shows the refusal's word with LayerFS's sentence
as a tip, plus **Retry** or a fix (see [Fix buttons](#fix-buttons)): for example
**Broken · no password saved** or **Blocked · `<machine>` broken**. A refresh reads the open
folders again in place and keeps what is on screen. Switching to another Branch or
saved id starts the tree over.

## History views

A project's whole history as one tree. main's Layers (`L1`, `L2`…) run along the middle,
each other Branch has its own lane above or below, and each checkpoint is one leaf, in
the order it was saved. Each Branch family has its own colour. Rings mark merges, dashed
lines mark publishes to main, and a hollow Branch tag marks a Branch that never reached main
(it keeps its colour). The tree appears on the
[Project page's History tab](project.md#history) and as the
[History tab](conversation.md#history) of a session bound to the project. Zoom, selection and folded Branches are kept per
project while DSH stays open.

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Tree | Axis `#n · time`, Layers, lanes, leaves, merges and publishes | Hover → a tip (Branch, `#n`, time, id, message). Click a leaf or Layer → select it and show details. Drag to pan, scroll to zoom, ←/→ to walk the selected Branch, + − 0 | `branch list`, `commit list` per Branch (read) | The selected line is lit and the rest dimmed |
| Branch name tag | The Branch's name at its head | Click → open the Branch with its head selected (an empty Branch opens through its fork); while **Compare with…** waits, it completes the pick at that Branch's head | `commit list` if not read yet (read) | |
| Zoom | **Zoom out**, `<n> in view`, **Zoom in**, **Whole run** | Zoom the time axis only | — | |
| **Load all** / **Stop** | The background read | **Stop** pauses it and **Load all** resumes it. Tip: "Checkpoints load in the background, newest first…" | `commit list`, wide pages (read) | **Loading checkpoints… `<n>` so far** / **`<n>` of `<total>`** |
| **Compare** | | → Compare versions: main against the selected version | `commit diff` (read) | |
| Branches (`<n> Branches, main included`) | How many Branches there are, with `+` while more are unread | → the Branch finder: **Find a branch…**, click a Branch to open it, the chevron with a child count folds or unfolds a **Branch family**, **Load more branches** | `branch list` for more (read). Folding is view state only | **No branches match.** |
| **Refresh** | | Read the Branch list and moved heads again | `branch list`, `commit list` (read) | Spinner |
| Legend | **`<b>` Branches · `<c>` checkpoints · `<l>` Layers** (singular for one: **1 Branch**), **Layer on main**, **Checkpoint**, **Merge**, **Publish**, **Never reached main** | — | — | |
| Commit details | **Checkpoint**, **Layer on main**, **Merge** or **Branch head**, then the message, **Branch**, **ID** (copy), **When**, **Base layer**, **Source branch/commit**, **Merge parent**, **Never reached main**, **Changed paths** | Click a path → the file at that commit in Files. **View diff** → **Changes in `<id>`**. **Compare with…** → a bar "Select another version in the graph to compare with `<id>`." with **Cancel**; then click a leaf or Layer. **Close commit details** | `commit get`, `commit diff` with paths only (read; 100 per page, **Load more changes**) | **Reading changed paths…**, **This commit changed no paths.**, **Initial import.**, **Earlier parent is not loaded: `<id>`** |
| **Changes in `<id>`** (modal) | The changed paths and the selected path's diff | **Open at this commit** | `commit diff --path --with patch` (read) | **The first saved version has nothing to compare with.** |
| **Compare versions** (modal) | **From** and **To** Branch pickers `@ <id>` (**Show latest**), **Swap**, `<n> files changed`, the diff | **Load more changes**, **Open at this commit** (**Only owner changes** only when LayerFS reports line owners across a diff; 2.0 does not) | `commit diff` under `/` (read; 100 per page), then `commit diff --path --with patch` (read) | **Both sides have the same files** |

How the tree loads, so you know what you're looking at while it fills in:

1. **Reading history…** shows while the Branch list is read.
2. Lanes are drawn from the Branch list straight away. main's first page and the open
   Branch's first page (20 Commits each) are read first, then the other Branches, four at a time.
3. Every Branch is read back to where it forked, one Branch at a time and only while the
   page is visible. The tree grows in steps (at most every 8 s), and **Stop** pauses the reading.
4. Past 20,000 checkpoints the background reading pauses, and **Load all** reads the rest.
   Side-Branch totals are then counted so the legend can show "`<n>` of `<total>`".
5. The host keeps every page it read at a named Commit, plus each Branch's count per head.
   Branches that haven't moved keep their pages, so a refresh only reads what moved.

## Store card

A Store is shown as one row on Home › Stores and, when you press the row, as its
[Peek](#peek). (The old Store card is gone; its parts live in the row, the Peek and the Store
page's head.) A machine's Stores tab only lists its Stores by name, projects and size, and
leads to the Store page ([Store › Machine › Stores tab](store.md#machine--stores-tab)).

![A SQLite Store's row and Peek, numbered](img/store-card.png)

| # | Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|---|
| 1 | Row | Glyph and name, **Projects**, **Machine** (its machine, which opens it) and **Size**; a PostgreSQL row shows the attached machines and the database name (**Copy address**) instead | Press → its Peek; the name → the [Store page](store.md); ⋯ → the [Store menu](#store-menu) with **Open** first | `GET /api/storage`: `store list`, `project list`, `store get` per PostgreSQL Store (read) | Shaded while its Peek is open. A job line while a move, compaction or upgrade runs ([Job card](#job-card)); **Start** beside a stopped machine; **Broken · …** with its fix |
| 2 | Peek | Name, state chip, machine and kind; **Projects**, **Size**, **Lives on**; **Details** (**Machine**, **Format** with **Upgrade** beside an older format LayerFS can upgrade, **Sandboxes**, **Created**); its **Projects**, each with its size | Press a project → its page; **Machine** → its page; **×** or **Esc** closes | projects `GET /api/stores/:id/projects` (read, while open) | **Size unknown**; a size that may be out of date reads **last read** *when* |
| 3 | **Add** | Beside the Peek's **Projects** list | → [the project dialog](entry-points.md#project-dialog) for this Store | `project init` | — |
| 4 | **Add project** | The Peek's main action | the same | `project init` | Off with the reason while the Store is not Ready |
| 5 | **Compact** | Beside it | → **Compact *store*?** ([Confirm dialog](#confirm-dialog)) → a job | `store get`, `store compact` | Off with the reason while a job runs |
| 6 | **Open** | At the Peek's foot | → the Store page | — | — |

A PostgreSQL Store's Peek has **Projects** and **Machines** figures, its address and whether
this computer reaches it, its **Projects** (**+ Add**) and **Machines** (each one's reach and
fix, **×** to detach, **+ Attach**), and **Check**, **Attach machine** and **Open**
(see [Home › Stores](home.md#stores)).

## Store menu

The ⋯ in a Store page's head and on every Home › Stores row. On a row it starts with **Open**
*store*. Each row's details are on [Store › Store menu](store.md#store-menu).

![The Store menu for a Store on a machine](img/store-menu-machine.png)

| Component | Shown for | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| **Open** *store* | A Home › Stores row | The Store page | — | |
| **Move to…** | SQLite; on a Home row only a Store on a machine | The Move dialog → a job | `store get`, then `store move` (twice, through this computer, for a machine-held Store) | Off unless Ready, or while a job runs |
| **Push to** | SQLite on this computer, on a Home row | The Push dialog → a job | `store move <s> <m>` | Off unless Ready |
| **Pull to this computer** | SQLite on a machine | **Pull *store* to this computer?** → a job | `store get`, `store move <s> macos-host` | Off unless Ready |
| **Upgrade** | Both kinds, when the runtime has `store upgrade` and the format is outdated | **Upgrade *store*?** → an upgrade card | `store upgrade` | Off while a job runs (**Wait for the running operation to finish**) |
| **Compact** | Both kinds, when the runtime has `store compact` | Plain confirm → a job | `store get`, `store compact` | Off unless Ready. Tips: **Start machine** *m* **first**, **Repair machine** *m* **first**, **The Store is not ready**. Also offered on a Broken Store whose fix is a compaction |
| **Remove** (red) | SQLite | Confirm by typing the name | `store remove` | |
| **Check** | PostgreSQL | Checks from this computer, then every attached machine; the labels update in place | `store doctor`, `store get` | **checking…** while it runs |
| **Edit connection** | PostgreSQL | The Edit connection dialog: only what changed is sent, then everything is checked again | `store connect` (password on stdin), then `store doctor` | |
| **Attach machine** | PostgreSQL | The attach picker | `store attach --machine` per machine | |
| **Disconnect** (red) | PostgreSQL | Confirm (no typed name). The database itself stays | `store disconnect` | Off while Sandboxes of the Store run |

## Job card

The progress of one Store job (a push, pull, move, compaction or upgrade). It shows
under a Store page's head and compactly under a Home › Stores row.

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Running line | Dot, what the job is doing (**Pushing to** / **Pulling from** / **Moving to** *m*, **Creating on** *m*, **Compacting** *s*), **Step n of N** across the full step list (for moves prefixed with **1/2 Pulling to Home ·** or **2/2 Pushing ·**) with the step (checking, taking a snapshot, sending, verifying, installing, recording, cleaning up, marking, building, swapping), **done of total**, a monotonic percentage shared with the nav bar's Transfers pill and Home rows (capped at 99% until ended), and a progress bar. Compact lines on Home › Stores split the title + percentage and the step + bytes onto two rows | — | The job's own call, which streams progress (`store move`, `store compact`). The card follows `storage-job` events | |
| Ended line | **Pushed to** / **Pulled from** / **Moved to** / **Created on** / **Compacted** … (**· nothing to reclaim**, **· freed** *n*). On failure: *Kind place* **failed while** *step*, **Push to** *place* **failed while** *step* **· Store stays on this computer** (or **Store stays on** *from* if the pull half failed; **Moved to** *place* **· old copy on this computer not removed** if cleanup failed), **… : in use**, **Outcome unknown · inspect the Store**, or **Interrupted · final result unavailable**. The refusal's code, words and fix are in the tip | — | — | Green or red dot |
| Action (failed jobs only) | One button: the [fix](#fix-buttons) when Center can run it, otherwise **Open** *Sandbox* (the Sandbox holding the Store), otherwise **Retry** (**Retry push** when a move already pulled the Store to this computer) | **Retry** runs the same job again; **Retry push** pushes directly from this computer without pulling again. **Open** goes to the Sandbox's machine, on its Workspaces tab | Retry repeats the job's calls: push `store move`; pull `store get` + `store move`; move `store move` ×2 (or `store move` ×1 for **Retry push**); compact `store compact` | |
| **Dismiss** | | Hides a finished job | — (remembered in this browser) | |
| Another client | **Another client runs** *op · phase* **on this Store** | — | `store list` (read) | No actions |

A job that worked stays for a minute. A failed job stays until you dismiss it. A move
counts both of its halves in one bar.

## Confirm dialog

One dialog in three forms: type the name to confirm, plain, or red without a name.

![Remove a Store: confirm by typing its name](img/store-remove.png)

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Title and text | *Action* *name*, and what goes and what stays | — | — | |
| Steps list | The numbered steps of a multi-step fix (**Remove Store** *s* **and its data**, …) | — | — | Only for a chain of fixes |
| **Type** *name* **to confirm** | A text field whose placeholder is the name | Type the exact name | — | The action button stays off until the name matches |
| Force checkbox | Optional. Changes the action's words | Tick → the action runs with force | — | Rare |
| **Cancel** / × / Escape | | Closes. Nothing runs | — | Off while running |
| Action button | Red for removals (**Remove**, **Delete**, **Disconnect**, **Run the steps**), plain for **Compact** | Runs the action. A refusal stays under the form | The caller's call | Spinner while running |

On a phone the confirm dialog is a bottom sheet: full width, anchored to the bottom of the
pane, with the head and the actions fixed, the body scrolling between them, and the footer
clear of the home indicator. Each action takes half the width so a thumb can reach it.

Used by:

- Remove a Store (typed name, `store remove`).
- PostgreSQL **Disconnect…** (`store disconnect`).
- **Compact…** (plain, `store compact`).
- Project **Delete** (typed name, `project delete`).
- **Delete Sandbox *name*?** from **Delete Sandbox…** in a Sandbox heading's ⋯ on a [Workspaces tab](sandbox.md#delete-sandbox) (a machine's or a project's), a Sandbox row's ⋯ in a machine's Peek or on a Store's Machines tab, and the Move dialog: **Will be lost** (each Workspace's uncommitted changes with their file count, a running command that will be interrupted, or **No uncommitted changes; nothing will be lost**) and **Not affected** (committed work on its Branches, **Frees *size* of disk space**). The name is asked for only when something would be lost or the changes could not be read; **Also unmount Workspaces and stop running commands** shows when a command runs or after a refusal (`sandbox remove` / `sandbox remove --force`).
- **Stop *machine*?** from every Stop button and menu item (plain, `machine stop`).
- Logs **Reset…** (`logs.reset`).
- Fix chains that remove data (typed name).

## Dialogs

Every LayerFS dialog is mounted in DSH's modal shell: the shell sets the width and the
margin around the card, and only the content inside it is ours. On a coarse pointer (a
phone or a tablet) every control in a dialog is a 44 px target, a footer clears the home
indicator, and a long dialog scrolls its body between a head and a footer that stay put.

Two dialogs take the whole phone: the [call detail](logs.md#call-detail) and
[Set up LayerFS](entry-points.md#set-up-layerfs) become full-height sheets. The
[confirm dialog](#confirm-dialog) is a bottom sheet; the
[project dialog](entry-points.md#project-dialog) keeps the shell's card and grows to the
height the shell allows, with its head and its footer fixed.

## Mouse and touch layouts

Every Center page has two sets of rules. A window wider than 834 px with a mouse gets the
desktop layout. A touch screen of any width (a coarse pointer), or any window 834 px wide or
less, gets the touch layout on top of it: 44 px targets, 16 px text in fields so a phone does
not zoom, no text under 12 px, and rows that wrap instead of overflowing. The touch layout
only changes sizes and arrangement; what a control does is the same in both. Some places
rearrange more: the [nav bar](#nav-bar) at 834 and 640 px, Home's project list (cards on a
phone, with the page search on its own row), the head card (its status line under its tools on
a phone), and the [Peek](#peek), which becomes a full-height sheet below 768 px. When you check
a change to one of these pages, look at both.

## Fix buttons

When LayerFS refuses something, reports a broken record or fails a job, it often names the
command that would fix it. Center turns that command into one button. The button's words
say what it does, the tip shows the command (**Clears it:** *line*), and once it has run it
reads **Done**.

| Component | LayerFS fix line | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| **Start** *m* | `machine start M` | Starts the machine (`POST /api/machines/:m/start`) | `machine start` | No confirm |
| **Stop** *m* / **Restart** *m* | `machine stop M` / `stop && start` | `/stop` or `/restart` | `machine stop`, or `machine stop` then `machine start` | No confirm |
| **Remove unused images** | `machine prune M --unused` | `POST /api/machines/:m/prune-images` | `machine prune` | Press twice |
| **Diagnose** *m* | `machine doctor M` | Runs that machine's doctor; its answer shows in the [doctor bar](health.md#doctor-bar) | `machine doctor` | No confirm |
| **Remove** *m***'s record** | `machine remove M` | `DELETE /api/machines/:m` | `machine remove` | Press twice |
| **Compact** *s* | `store compact S` | `POST /api/stores/:s/compact` | `store compact` | No confirm |
| **Remove** *s***'s record** | `store remove S` | `DELETE /api/stores/:s` | `store remove` | Press twice |
| **Delete** *b* | `sandbox remove B` | `DELETE /api/sandboxes/:b` | `sandbox remove` | Press twice (**Confirm: delete** *b*) |
| **Delete** *p* | `project delete S/P` | `DELETE /api/projects/:p` | `project delete` | Press twice |
| **Set up the folder** | `home init` | op `setup.init` | `home init` | No confirm |
| **Edit connection…** | `store connect S …` | Opens Edit *store*'s connection | `store connect`, then `store doctor` | The dialog |
| **Attach** *m* | `store attach S --machine M` | `POST /api/stores/:s/attach` | `store attach` | No confirm |
| **Run the n-step fix…** | Several lines joined by `&&` | Runs each step's route in order. The first refusal stops the rest | Each step's call | Press twice. A chain that removes data opens the typed-name confirm, listing every step |

Center never suggests `machine start` for a machine whose own record is broken. When a
start, stop or restart line names such a machine, the button becomes that machine's own
fix instead. If a fix is itself refused, its refusal shows without a further fix.

## Machine menu

The ⋯ on each row of the [Machines board](machine.md#machines-board) (**More for *name***,
shown while the pointer is on the row) and on each machine in a machine Peek. Every power item
is protected against stray clicks: a press that lands just after the item changed under your
pointer does nothing. The machine page's head has its own menu, **Machine actions**:
**Diagnose**, **View machine log**, **Start with this build**, **Force stop**, **Update
settings** and **Remove machine**, with power on the head's own button (see
[Machine › Machine menu](machine.md#machine-menu)).

![The machine page's own menu, Machine actions, on docker](img/machine-menu.png)

The row menu, below, has the same actions plus **Open** and the power items:

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| **Open** | | Opens the machine page | — | |
| **Start (*name*)** / **Stop (*name*)** | The power action that fits the machine's state | Starts the machine (with startup progress). **Stop** first asks **Stop *name*?** (**Its running Sandboxes stop with it and running commands are interrupted. Uncommitted changes stay on disk and are there when it starts again.**) → **Stop** | `machine start` / `machine stop` | Off while another power action runs |
| **Start with this build (*name*)**, plus **Stop (*name*)** / **Stop (shut down the VM) (*name*)** | Replaces the item above when LayerFS on the machine is down (not answering, outdated, unreachable); **Start with this build** also shows when its worker runs another LayerFS build than dsh's CLI | **Start with this build** runs the fix LayerFS suggests, or asks **Start *name* with this build?** first when the start closes Sandboxes. **Stop** stops the machine | `machine get`, then `machine stop` and `machine start` (or just `machine start`); `machine stop` | Off while another power action runs |
| **Force stop** (red) | When the CLI's `machine stop` accepts force and the machine is running or holds Sandboxes. Not for ssh or Firecracker machines | **Force stop *name*?** → **Force stop** | `machine stop --force` | |
| **Update settings** | Docker machines only | **Update *name* settings** (Docker socket: Automatic or a socket it found) → **Save** | `machine update docker --docker <socket>` (empty means Automatic) | |
| **Remove** (red, set apart) | | **Remove *name* and its disk?** If the machine still holds Sandboxes or Stores, it lists them, asks you to **Type *name* to confirm**, then shows **Remove everything** | `sandbox remove --force` for each Sandbox, `store remove` for each Store, then `machine remove` | Built-in machines: off with **Built in · can’t be removed**, unless LayerFS's own fix is to remove the record. Also off for a record that can't be read (**LayerFS can’t read its record · run diagnostics first**), and while an action runs |

## Peek

One item's summary, in a panel over the right edge of the page. Pressing a row on Home's
Projects, Stores or Machines tab opens the row's Peek; the page under it keeps its width. It
opens 480 px wide; drag its left edge to make it wider (up to all but 160 px of the page) or
narrower (down to 360 px), or focus the edge and use **← →**; double-click the edge to go back
to 480 px. The width is kept for every page and the next visit. Only one is open at a time:
pressing another row shows that one; on Home it stays open, showing the same item, when you
switch tabs (the new tab opens nothing by itself; pressing one of its rows moves the Peek
there) and when you leave Home for a page and come back; pressing the same row again, **×** or
**Esc** closes it, and **↑ ↓** move to the next row. On a window under 768 px wide it is a
full-height sheet over the page. It reads nothing of its own beyond what its rows already
read, except a project's sessions and a Store's projects.

| Part | What it shows | Interaction → result |
|---|---|---|
| Head | The item's icon tile, name and state chip, one line under it (its Store, machine or address), **×** | **×** closes |
| Edge | A short grip on the left edge (hidden on a phone) | Drag → wider or narrower; **← →** when focused; double-click → 480 px |
| Details | Label and value lines, different for each kind, from what the row already read (a line with nothing to say is left out): a project's **Store**, **Machine**, **Updated**, **Created**; a SQLite Store's **Machine**, **Format** (with **Upgrade** beside an older format LayerFS can upgrade), **Sandboxes** (how many use it), **Created**; a PostgreSQL Store's address and whether this computer reaches it; a machine's cores and memory, **Sandboxes run as**, **Image**, **Tool**, **LayerFS**, **PostgreSQL Sandboxes** | Press a linked value (a Store or machine) → its page |
| Tiles | Figures in one row; a thin bar under a share (disk, memory) | — |
| Note | Why the item needs you, in its tone: a stopped machine with **Start**, a machine that needs you with **Run diagnostics**, a failed host check with **Edit connection** | its one action |
| Lists | A titled list with its count and its add verb (**+ New**, **+ Add**, **+ Attach**, **Add Store**, **New Sandbox**) | a row opens what it names |
| Actions | The main action filled, the others outlined, **Open** at the end | as named; **Open** → the item's page |

| Item | Tiles | Lists | Actions |
|---|---|---|---|
| Project | **Commits**, **Branches**, **Files**, **Size** | **Latest commit**; **Sessions** (the sessions that used it, each opens in DSH), **Workspaces** (each opens its machine's Workspaces tab on it) | **New session**, **Export**, **Open** |
| SQLite Store | **Projects**, **Size**, **Lives on** | **Projects** (**+ Add**) | **Add project**, **Compact**, **Open** |
| PostgreSQL Store | **Projects**, **Machines** | **Projects** (**+ Add**), **Machines** (reach, its fix, **×** detach; **+ Attach**) | **Check**, **Attach machine**, **Open** |
| Machine | **Memory**, **Disk**, **Stores**, **Sandboxes** | **Stores** (**Add Store**), **Sandboxes** (**New Sandbox**) with the Workspaces mounted in each, every row with its ⋯ | **Start** / **Stop**, **New Sandbox**, **Open** |

## Terminal pane

One mounted Workspace as a pane: its head, then **Terminal** · **Changes** · **Files**. It
fills the right of a machine's [Workspaces tab](sandbox.md#workspaces), a project's
[Workspaces tab](project.md#workspaces) and a bound session's
[Workspaces tab](conversation.md#workspaces); [Sandbox](sandbox.md#workspaces) describes it in full. The
terminal is not a live shell: each command is a separate call, and its output shows when the
command ends. While a command runs, the transcript is read again every 1.5 s.

![A terminal pane](img/sandbox-terminal-pane.png)

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Head | Name, Branch chip, **n changed** while it has uncommitted changes | **n changed** → Changes | `sandbox get` (read) | |
| **Commit** | Once there are changes | **Commit *name*** with an optional **Commit message** → **Commit**; the head reports **Committed *id*** or **Nothing to commit** | `workspace commit [--message]` | Off while the Sandbox can't be reached |
| ⋯ | **Copy path**, **Open on machine page** (not on the machine's own page), **Unmount…** | **Copy path** copies the mount folder; **Unmount…** unmounts at once when it is clean and yours, else asks first ([Sandbox › Unmount dialog](sandbox.md#unmount-dialog)) | `workspace unmount [--discard] [--force]` | **Unmount…** is off while the Sandbox can't be reached |
| **Terminal** · **Changes** · **Files** | The pane's three views ([Changes](sandbox.md#changes), [Files](sandbox.md#files)) | Switch | — | Terminal is shown each time a Workspace is chosen |
| Transcript | Each command with its time, duration, **exit *n*** / **ok** / **cancelled**, the command and its output, including commands agents and other clients ran here | **Run again** on a command; **Show *n* more lines of output**; **All** / **Agents** / **Mine** once agents ran some | — (the host's command log) | **Run a command; its output appears here** when empty |
| Prompt | *folder* **$** **Type a command**, with **Keyboard shortcuts** (?) | Enter runs the line; Shift+Enter a new line; ↑/↓ earlier commands; Ctrl+R searches them; Tab completes a path; Ctrl+C cancels a running command or clears the line; Ctrl+L clears the view | `workspace exec` (one command at a time); Ctrl+C: `workspace cancel --exec <id>` | **The Sandbox can't be reached, so commands can't run.** |
| Status line | **Idle** or the running command, the Workspace's **CPU** and **Memory** while it uses them, and its mount folder (`workspaces/<name>`) | — | `sandbox get` (read) | A command another client started says **Started by another client. It can be cancelled only where it was started.** on hover |

## Log pane

The machine's log (**View machine log** in its ⋯, [Machine › Machine log](machine.md#machine-log))
and the host machine's **Logs** tab (its Workspaces' daemon log,
[Machine › Host machine](machine.md#host-machine)). The log is read one request at a time,
only while it is showing and the window is visible: every 2 s, slowing to every 10 s while
nothing new arrives.

![The machine's log](img/machine-log.png)

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| **Find in loaded lines** | Matches highlighted, ***n* of *m*** | Enter / Shift+Enter or ↑/↓ to step through matches. Esc clears | — | **No match** |
| Status | **Following · *n* lines loaded**, **Not reading**, **Showing earlier lines**, **Stopped reading** | — | — | |
| **Wrap** | | Toggles line wrapping (remembered) | — | |
| **Copy** | | Copies the selection, or every loaded line | — | |
| **Read again** | | Reads now | `machine log` / `sandbox log host` (read) | |
| Lines | Newest at the bottom. Follows new lines while you're at the bottom; otherwise shows **↓ *n* new lines** | **Earlier lines** at the top reads further back | `machine log` / `sandbox log host` with `--cursor` / `--limit` (read) | **Start of the log** when there's nothing earlier; **The log is empty**. After a rotation, a divider reads **The log was replaced. The new log starts here.** |
| Banners | **Could not read the log just now · *code*** with **Read again**; **The machine is stopped, so its log can’t be read. Lines read earlier stay below.**; **Showing earlier lines** with **Back to latest** | As named | `machine log` / `sandbox log host` (read) | A failed read never empties the pane. Reading stops for good when the log is unsupported or its machine is gone |
