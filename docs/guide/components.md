# Components

> Images marked “isolated fixture data” show the current components rendered in a private browser with sample data. Other images come from the earlier demo setup.

These parts appear on more than one page, so each is described once here. Page guides
link to the sections below instead of repeating them.

## Nav bar

The strip across the top of every Center page. It shows where you are, gets you
elsewhere, and adds things.

On the current Home navigation bar, 1 opens Doctor, 2 opens Logs and 3 opens Settings.

The bar has three widths:

- **Wider than 834 px with a mouse**, the full bar. When the crumbs do not fit, the ancestors
  fold into one **…** crumb (**Show hidden path**) that lists them; the current page is never
  folded.
- **641–834 px, or any touch screen wider than that**, the same parts at touch size. The crumb
  list scrolls sideways instead of folding, and is kept scrolled to the current page.
- **640 px wide or less (a phone)**, one row: Back, an address pill, **+** (Add), and one
  **⋯ More** menu. The pill shows a house for Home, **…** for the ancestors and the current
  page's name, with a search glyph; pressing it opens Jump to with the path above first.
  Forward, Doctor, Logs, Settings, any transfer and — where the page shows one — Refresh
  move into **More**, whose badge carries the Doctor count.

![Home navigation with 1 Doctor, 2 Logs and 3 Settings (current UI, isolated fixture data)](img/home-navigation.png)

*Isolated fixture data.*

The earlier multi-Store example below shows the breadcrumb switcher.

![The nav bar on a project page](img/home-nav-bar.png)

| # | Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|---|
| 1, 2 | Back · Forward | Arrows | Press → the previous or next Center page (up to 50 are kept) | — (local history) | Off at either end |
| 3 | Breadcrumb | `Home › Stores › demo-starter › bookshelf` | Press a crumb → that page; **…** (**Show hidden path**) → the folded ancestors | — | The last crumb is the page you're on. With a mouse, ancestors that do not fit fold into **…**. On a touch-sized window every crumb is at least 44 px wide, so a short name is still easy to press; the current one keeps its natural width and never ends in an ellipsis, while the ancestors scroll aside and the list follows the current page. On a phone the crumbs become the address pill |
| 4 | Crumb switcher | A chevron after a crumb (**Switch from {name}**), or a caret on the current crumb, when that place has siblings | Press → a menu of its siblings (every Store, every project in this Store, …) with their kind and place → open one | — (uses what Center already read) | Only when there is more than one sibling |
| | Transfers | **{n} transfers**, with a percentage and a progress track, while moves, backups or restores run | Press → that Store's page (one job), or a menu of them (several) | — (the jobs Center already tracks) | Hidden when nothing is running |
| 5 | **Jump to…** | A field with **⌘K** (**Ctrl+K**); on a phone the address pill | Press it or use the shortcut → **Jump to a session, project, Store, machine, Sandbox or bucket**. With an empty query it starts with **Path above** (each ancestor of this page, the nearest first, so the first hit goes up one level) and **Beside this page** (the current page's siblings), then Projects, Stores, Machines, Sandboxes, Buckets, Pages and Sessions. Session hits show the title and ID and open the conversation. **↑ ↓ to move · Enter to open · Esc to close** | — (searches what Center already read) | **Nothing matches “{q}”**. At most 60 hits. The shortcut is off while a dialog is open |
| 6 | Refresh | A circular arrow, on every page except Home, Doctor and Logs (each has its own) | Press → the page reads its data again | The page's own reads | A dot while reading |
| 7 | **+ Add** | **New session**, **New project**, **Import a folder**, **New Sandbox**, **New Store** (set to the machine when opened from a machine page), **Connect a database**, **New machine**, **Add bucket** | Opens that dialog | `store create` · `store connect`, `store get` · `machine create` · `backup connect` · the preset's script. New project: `store create`, `project init`, `store move` | New machine and New Sandbox stay visible with the reason when unavailable |
| | Doctor | A shield with a count badge. Title: **Doctor: {n} findings**; on a phone, in **More** | Press → `LayerFS › Doctor` ([Doctor](health.md)) | The results the host holds. When none are held, the home checks run once as Home opens: `home doctor` | Red badge for an error, amber for a warning |
| | Logs | A list icon; on a phone, in **More** | Press → `LayerFS › Logs` ([Logs](logs.md)) | — | |
| | Settings | A gear; on a phone, in **More** | Press → Set up LayerFS | `home get` (read) | |
| | More | **⋯ More**, the phone's one tools menu | Press → **Forward**, **Doctor** with its count, **Logs**, **Settings**, **Refresh** where the page has one, and any running transfer | each item's own call | 640 px or less; a badge with the Doctor count, red for an error |

![A crumb's switcher](img/home-crumb-switcher.png)

![Jump to (current UI, isolated fixture data)](img/home-jump.png)

*Isolated fixture data.*

![Session results with titles and IDs (current UI, isolated fixture data)](img/home-jump-search.png)

*Isolated fixture data.*

![The Add menu (current UI, isolated fixture data)](img/home-add-menu.png)

*Isolated fixture data.*

## Overview head

The top of Home: the page's title, which LayerFS this is, and whether anything needs
you. It is one row of text, not a card: no wordmark, no box.

![The Overview head (current UI, isolated fixture data)](img/home-overview-head.png)

*Isolated fixture data.*

| # | Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|---|
| 1 | Title | **Overview**, the page's name | — | — | |
| 2 | Runtime | `LayerFS 2.0.0 · 12345678`, the pinned build and its commit (**Show the pinned runtime**, and the LayerFS folder as the tip) | Press → opens [Set up LayerFS](entry-points.md#set-up-layerfs) on the runtime | `--version --json` (read) | **LayerFS unavailable**, **Reading LayerFS…**; a spinner while it is read, a red dot when the runtime is unusable |
| 3 | Status line | The most urgent need, or **Nothing needs your attention** | The need's buttons (see [Needs-you notices](#needs-you-notices)) | The button's call | A dot before a need: red for a problem, amber for a warning; no dot when nothing needs you. **+{n} more** when there are several |
| 5 | Refresh | A circular arrow. Tip: **Read the Stores, machines and buckets again, and re-run the home checks · Checked {ago}** | Press → reads Stores, machines and buckets again and re-runs the home checks | `home get`, `project list`, `store list` (read), then `home doctor` | A dot while the checks run |

On a phone the status line is its own band under the heading: the words wrap to the width
they need, and the action takes the next line at thumb size, so neither sits over the row
above.

When Docker cannot run, a **Docker unavailable** chip sits beside the title; press it to
see why and which docker machines it names. Use **+{n} more** to show or hide the remaining
needs and their fix buttons under the status line. A refused action appears there with
**Dismiss**.

## Needs-you notices

What the Overview head's status line and its **+{n} more** list hold, most urgent first.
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

Hovering a notice's dot shows **Problem**, **Warning** or **Note**. Doctor findings only
count on the Doctor button. A Store with no backup isn't listed as a need. The notices come
from what Center already reads about Stores, machines and platforms (`home get`,
`machine get`, `machine list`, `store list`, all reads).

## Status words and dots

A state is written as a word, and a dot appears only where something is wrong. The rule is
one line: **a working thing is quiet, a failure keeps its red dot.** Only dots that signal a
problem carry a soft glow — neutral/stopped dots and passing green marks in a Doctor check row
stay plain.

All status colours come from the plugin's five `--lf-tone-{success,warning,danger,info,neutral}-*`
token sets (`fg` for text, `dot` for dots and icons, `bg` and `border` for tinted surfaces,
`solid` / `solid-hover` / `on-solid` for destructive buttons), rendered through the shared
`StatusDot`, `StateChip`, `Callout` and `DangerButton` components. Circular dots and pills
always opt into `corner-shape: round` so they render as true circles rather than squircles.

| Where | Everyday state | A failure |
|---|---|---|
| The Overview head's status line | **Nothing needs your attention**, no dot | A dot before the need: red for a problem, amber for a warning |
| A Store card's status row | Nothing at all while the Store is ready; **docker is stopped** as a word, no dot (a stopped machine is stopped, not broken) | **Broken · …** keeps its red dot |
| The backups badge | **No backup** as a plain word, no dot; a current backup's dot is green | A red dot for a problem backup, a grey one when a backup is out of date or could not be read |
| A Doctor row | **OK** as a word, no dot before it | The row's check marks keep their dots (plain green passed, glowing amber notice, glowing red failed, plain grey not checked) |
| A machine row or card | **Running** / **Stopped** as words | **Needs repair**, **Docker not running**, **Unavailable** keep their state colour |
| A Sandbox | **Running** with a green dot, **Creating** / **Deleting** | **Stopped unexpectedly** keeps a red dot; **Machine stopped** a grey one (its machine is stopped, nothing is broken) |
| A Home tab | The count alone | A dot and a count per kind of trouble after the total: red **stopped unexpectedly** or a Store with errors, grey **on a stopped machine** / **stopped**, amber **almost full** or a Store with warnings; hover or focus lists the names |

## Disabled buttons that say why

A greyed button whose reason only appears in a screen reader is a dead end, so Center's
disabled actions keep their reason in reach: an `ExplainedButton` (and a menu item with a
`disabledReason`) stays focusable, is marked `aria-disabled` rather than `disabled`, and
shows its reason in a tooltip on hover or keyboard focus.

- **Buttons:** a Store card's **Push to…** and **Pull**; a machine's Stores tab **Push a Store here** / **Add Store** and **Connect a database**; a Store page's **Add project**;
  the Backups tab's **Back up to…**, **Back up now**, **Back up as new file…** and
  **Restore…**; the Backups dialog's row actions and **Back up to another bucket**; a
  bucket's **Back up now**.
- **Menu items:** the Store menu's **Push to…**, **Pull to this computer**, **Move to another
  machine…**, **Back up to…**, **Back up now · *bucket*/*file*** and **Compact…**; the
  PostgreSQL login group's **Remove login** (off while a Store uses the login); the
  machine menu's **Restart to update** (when its fix needs `--force`) and **Remove…**; the
  nav bar's **+ Add**.
- **No reason, because they are always pressable:** **Disconnect** (a Store's, a machine's
  or a bucket's) and a Store menu's **Remove…** confirm before they act instead.

A button that is simply unavailable until something else happens says which thing, as
**Start docker first** does.

## Monospace

Commands, file paths, commit ids, version ids and source code are set in DSH's code font
(`--ds-font-family-code`), never in the prose font: they are the parts a reader copies.
That covers the CLI line in a [fix](components.md#fix-buttons) or a Doctor row's **Call**,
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
They appear on the [Project page's Files tab](project.md#files) and as a project
session's [Files tab](conversation.md#files), where they open on the session's Branch.
Files are read from LayerFS, never from a Sandbox, so work that hasn't been committed
doesn't show here.

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Branch picker | The Branch shown. `main` is under **Published** and the others under **Branches**, each with its head's short id. Session Branches read **Session `<id>`** (· **restore `<n>`**). Internal `dsh.project.*` / `dsh.session.*` Branches are hidden. | Pick a Branch → the tree and open files are read again at its head. **Load more branches** → the next 100 | `branch list`, `branch get main` (read; the host keeps the Branch list for a few seconds) | While the list loads, a Branch opened by name shows its tree right away |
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
lines mark publishes to main, and grey lanes never reached main. The tree appears on the
[Project page's History tab](project.md#history) and as a project session's
[History tab](conversation.md#history). Zoom, selection and folded Branches are kept per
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

Home › Stores shows these parts as a row and its [Peek](#peek); the row's ⋯ holds the foot action. A
machine's Stores tab only lists its Stores by name, projects and size, and leads to the Store
page ([Store › Machine › Stores tab](store.md#machine--stores-tab)).

![A Store card, numbered](img/store-card.png)

| # | Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|---|
| 1 | Name | Glyph and Store name | Click → the [Store page](store.md) | `store list` (read) | |
| 2 | ⋯ | The [Store menu](#store-menu) | See the Store menu | per row | |
| | Figure | SQLite: file size and **last write** *when*. PostgreSQL: packed bytes (or **n projects**) and the database name. Hover for the server and **Database id** | — | `store list`; for PostgreSQL also `store get --with stats` (read) | **Size unknown**. A size that may be out of date reads **last read** *when*, with the tip **…its machine is stopped** or **…does not answer now**. Refused stats show `—` |
| 3 | **Stored on** chip (SQLite, on Home rows) | The machine (`macos-host` too) and its glyph | Click → the machine page | `home get` (read) | A red dot when the machine is broken; otherwise none (a stopped machine is a word on the chip's tip, not a dot) |
| 4 | Project rows | Up to three projects (one while a status shows), each with packed bytes and a share bar | Click → the project page | `project list`, `project stats`, `branch get` (read; polled every 2 s while counting) | **Reading…**, `—` with **Not counted here**, **No commits since Init**, **No projects · Add project** (`project init`) |
| | Status row | Shows only when something is happening: a running or just-ended [job card](#job-card), **Another client runs …**, or a word saying what needs you (**Waiting on docker**, **Broken · …**) with its one action (**Start** *m*, a [fix](#fix-buttons), or **Repair** *m*). Only a failure keeps a dot ([Status words and dots](#status-words-and-dots)) | That action | `machine start`, or the fix's call | |
| 5 | Backups badge (SQLite) | Provider marks, **n backup(s)**, and a dot for the worst state. Tip: **x need attention, y out of date, z current, w not listed** | Click → the Backups of *store* dialog. With no backup it reads **No backup** and opens Back up | `backup list` per linked bucket (read), when the dialog opens | |
| | **+n projects** | The Store has more projects than the card shows | Click → the Store page | — | |
| 6 | Foot action (SQLite; in ⋯ on Home rows) | **Push to…** for a Store on the host machine, **Pull** for a Store on a machine | **Push to…** → the Push dialog. **Pull** → a pull job | `store move <s> <m>`, or `store get` then `store move <s> macos-host` | Off unless the Store is Ready. Hidden while a job runs |

PostgreSQL Stores have no cards: a machine page lists the ones attached to it as rows
(address, that machine's last check and **Detach**), and Home › Stores lists them all
(see [Store › Home › Stores rows](store.md)).

## Store menu

The ⋯ in a Store page's head and on every Store card.

![The Store menu for a Store on a machine](img/store-menu-machine.png)

| Component | Shown for | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| **Push to…** | SQLite on the host machine | The Push dialog → a job | `store move <s> <m>` | Off unless Ready |
| **Pull to this computer** | SQLite on a machine | A job starts at once | `store get`, `store move <s> macos-host` | Off unless Ready |
| **Move to another machine…** | SQLite on a machine | The Move dialog → a job | `store get`, then `store move` twice, through the host machine | Off unless Ready |
| **Back up to…** | SQLite | The Back up dialog. With no bucket yet, Add bucket comes first | `backup create`, then `backup list` | Off unless Ready |
| **Back up now · *bucket*/*file*** | SQLite, one row per linked bucket | A job starts at once | `backup create`, then `backup list` | Off unless Ready |
| **Compact…** | Both kinds, when the runtime has `store compact` | Plain confirm → a job | `store get`, `store compact` | Off unless Ready. Tips: **Start machine** *m* **first**, **Repair machine** *m* **first**, **The Store is not ready**. Also offered on a Broken Store whose fix is a compaction |
| **Remove…** (red) | SQLite | Confirm by typing the name | `store remove` | |
| **Check** | PostgreSQL | Checks from this computer, then every attached machine; the labels update in place | `store doctor`, `store get` | **checking…** while it runs |
| **Edit connection…** | PostgreSQL | The Edit connection dialog: only what changed is sent, then everything is checked again | `store connect` (password on stdin), then `store doctor` | |
| **Attach a machine…** | PostgreSQL | The attach picker | `store attach --machine` per machine | |
| **Disconnect…** (red) | PostgreSQL | Confirm (no typed name). The database itself stays | `store disconnect` | |

## Job card

The progress of one Store job (a push, pull, move, backup, restore or compaction). It shows
under a Store page's head, in a Store card's status row, and compactly under a Store row on
the [Doctor](health.md) page during and after a **Back up now** fix.

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Running line | Dot, what the job is doing (**Pushing to** / **Pulling from** / **Moving to** *m*, **Creating on** *m*, **Backing up to** *b*, **Restoring from** *b/f*, **Compacting** *s*), **Step n of N** across the full step list (for moves prefixed with **1/2 Pulling to Home ·** or **2/2 Pushing ·**) with the step (checking, taking a snapshot, sending, verifying, installing, recording, cleaning up, uploading, downloading, hashing, marking, building, swapping), **done of total**, a monotonic percentage shared with the nav bar's Transfers pill and Home cards (capped at 99% until ended), and a progress bar. Compact cards on Home › Stores split the title + percentage and the step + bytes onto two rows | — | The job's own call, which streams progress (`store move`, `backup create`, `backup restore`, `store compact`). The card follows `storage-job` events | |
| Ended line | **Pushed to** / **Pulled from** / **Moved to** / **Created on** / **Backed up to** / **Restored from** / **Compacted** … (**· nothing to reclaim**, **· freed** *n*). On failure: *Kind place* **failed while** *step*, **Push to** *place* **failed while** *step* **· Store stays on this computer** (or **Store stays on** *from* if the pull half failed; **Moved to** *place* **· old copy on this computer not removed** if cleanup failed), **… : in use**, **Outcome unknown · inspect the Store**, or **Interrupted · final result unavailable**. The refusal's code, words and fix are in the tip | — | — | Green or red dot |
| Action (failed jobs only) | One button: the [fix](#fix-buttons) when Center can run it, otherwise **Open** *Sandbox* (the Sandbox holding the Store), otherwise **Retry** (**Retry push** when a move already pulled the Store to this computer) | **Retry** runs the same job again; **Retry push** pushes directly from this computer without pulling again. **Open** goes to the Sandbox page | Retry repeats the job's calls: push `store move`; pull `store get` + `store move`; move `store move` ×2 (or `store move` ×1 for **Retry push**); backup `backup create`; restore `backup restore`; compact `store compact` | |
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
- Bucket **Disconnect** (`backup disconnect`).
- Project **Delete** (typed name, `project delete`).
- **Close Sandbox** (Project › Sandboxes; `sandbox remove`).
- **Delete Sandbox *name*?** from the Sandbox page head's ⋯, the [Sandbox list](#sandbox-list), its Peek and a stopped Sandbox's page: **Will be lost** (each Workspace's uncommitted changes with their files and size, a running command that will be interrupted, or **No uncommitted changes; nothing will be lost**) and **Not affected** (committed work on its Branches, **Frees *size* of disk space**). The name is asked for only when something would be lost or the changes could not be read; **Also unmount Workspaces and stop running commands** shows when a command runs or after a refusal (`sandbox remove` / `sandbox remove --force`).
- **Stop *machine*?** from every Stop button and menu item (plain, `machine stop`).
- Logs **Reset…** (`logs.reset`).
- Doctor **Delete project** (`project delete`).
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
rearrange more: the [nav bar](#nav-bar) at 834 and 640 px, Home's Stores tab (the
**SQLite** / **PostgreSQL** switch takes its own row under the tab's actions), and the [Peek](#peek), which becomes a full-height sheet below 768 px. When you check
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
| **Diagnose** *m* | `machine doctor M` | Runs the check and opens [Doctor](health.md) | `machine doctor` | No confirm |
| **Remove** *m***'s record** | `machine remove M` | `DELETE /api/machines/:m` | `machine remove` | Press twice |
| **Compact** *s* | `store compact S` | `POST /api/stores/:s/compact` | `store compact` | No confirm |
| **Remove** *s***'s record** | `store remove S` | `DELETE /api/stores/:s` | `store remove` | Press twice |
| **Close** *b* | `sandbox remove B` | `DELETE /api/sandboxes/:b` | `sandbox remove` | Press twice |
| **Delete** *p* | `project delete S/P` | `DELETE /api/projects/:p` | `project delete` | Press twice |
| **Back up to** *b* | `backup create S B` | `POST /api/stores/:s/backup` | `backup create`, then `backup list` | No confirm |
| **Set up the folder** | `home init` | op `setup.init` | `home init` | No confirm |
| **Edit connection…** | `store connect S …` | Opens Edit *store*'s connection | `store connect`, then `store doctor` | The dialog |
| **Attach** *m* | `store attach S --machine M` | `POST /api/stores/:s/attach` | `store attach` | No confirm |
| **Connect again…** | `backup connect …` | Opens Connect *bucket* again | `backup connect`, `backup list` | The dialog |
| **Run the n-step fix…** | Several lines joined by `&&` | Runs each step's route in order. The first refusal stops the rest | Each step's call | Press twice. A chain that removes data opens the typed-name confirm, listing every step |

Center never suggests `machine start` for a machine whose own record is broken. When a
start, stop or restart line names such a machine, the button becomes that machine's own
fix instead. If a fix is itself refused, its refusal shows without a further fix.

## Machine menu

The machine's ⋯ menu on each row of the [Machines board](machine.md#machines-board)
(**More for *name***). Every power item is protected against stray clicks: a press that lands
just after the item changed under your pointer does nothing. The machine page's head has a
shorter menu of its own, **Machine actions**: **Diagnose**, **Force stop…**, **Update
settings…** and **Remove machine…**, with power on the head's own button (see
[Machine › Overview](machine.md#overview)).

![The machine menu](img/machine-menu.png)

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| **Open** | | Opens the machine page | — | |
| **Start (name)** / **Stop (name)** | The power action that fits the machine's state | Starts the machine (with startup progress). **Stop** first asks **Stop *name*?** (**Its running Sandboxes stop with it and running commands are interrupted. Uncommitted changes stay on disk and are there when it starts again.**) → **Stop** | `machine start` / `machine stop` | Off while another power action runs |
| **Restart to update (name)**, plus **Stop** / **Stop (shut down the VM)** | Replaces the item above when LayerFS on the machine is down (not answering, outdated, unreachable) | **Restart** runs the fix LayerFS suggests. **Stop** stops the machine | `machine get`, then `machine stop` and `machine start` (or just `machine start`); `machine stop` | **Restart** is off when LayerFS's fix needs `--force` because Sandboxes are on the machine. Hover for the reason |
| **Force stop…** (red) | When the CLI's `machine stop` accepts force and the machine is running or holds Sandboxes. Not for ssh or Firecracker machines | **Force stop *name*?** → **Force stop** | `machine stop --force` | |
| **Update settings…** | Docker machines only | **Update settings** (Docker socket: Automatic or a socket it found) → **Save** | `machine update docker --docker <socket>` (empty means Automatic) | |
| **Remove…** (red, set apart) | | **Remove *name* and its disk?** If the machine still holds Sandboxes or Stores, it lists them, asks you to **Type *name* to confirm**, then shows **Remove everything** | `sandbox remove --force` for each Sandbox, `store remove` for each Store, then `machine remove` | Built-in machines: off with **Built in · can’t be removed**, unless LayerFS's own fix is to remove the record. Also off for a record that can't be read, and while an action runs |

## Peek

One item's summary, in a panel over the right edge of the page. Pressing a row on Home's
Projects, Stores, Buckets, Machines or Sandboxes tab (and in a machine's Sandboxes tab) opens
the row's Peek; the page under it keeps its width. It opens 480 px wide; drag its left edge to
make it wider (up to all but 160 px of the page) or narrower (down to 360 px), or focus the edge
and use **← →**; double-click the edge to go back to 480 px. The width is kept for every page
and the next visit. Only one is open at a time: pressing another
row shows that one; on Home it stays open, showing the same item, when you switch tabs (the new tab opens nothing by itself; pressing one of its rows moves the Peek there) and when you leave Home for a page and come back; pressing the same row again, **×** or **Esc** closes it, and **↑ ↓** move
to the next row. On a window under 768 px wide it is a full-height sheet over the page. It
reads nothing of its own beyond what its rows already read, except a project's sessions and
a Store's projects.

| Part | What it shows | Interaction → result |
|---|---|---|
| Head | The item's icon tile, name and state chip, one line under it (its Store, machine or address), **×** | **×** closes |
| Edge | A short grip on the left edge (hidden on a phone) | Drag → wider or narrower; **← →** when focused; double-click → 480 px |
| Details | Label and value lines, different for each kind, from what the row already read (a line with nothing to say is left out): a project's **Store**, **Machine**, **Updated**, **Created**; a SQLite Store's **Machine**, **Format** (with **Upgrade…** beside an older format LayerFS can upgrade), **Backed up to**, **Sandboxes** (how many use it), **Created**; a PostgreSQL Store's **Server**, **Database**, **User**, **Password**, **Commit mode**, **Format**, **Created**; a bucket's **Provider**, **Address**, **Backs up**, **Not from this home**, **Last listed**; a machine's **Hardware**, **Sandboxes run as**, **Image**, **Tool**, **LayerFS**, **PostgreSQL Sandboxes**; a Sandbox's **Machine**, **Daemon**, **Image**, **Files reach them over**, **Stores**, **Projects**, **Branches** | Press a linked value (a Store, machine or bucket) → its page |
| Tiles | Four figures, two by two, in one row once the panel is 560 px wide; a thin bar under a share (disk, memory) | — |
| Note | Why the item needs you, in its tone: a stopped machine with **Start**, a failed host check with **Edit connection…** | its one action |
| Lists | A titled list with its count and its add verb (**+ New**, **+ Add**, **+ Add bucket**, **+ Attach**); five rows, then **+*n* more** | a row opens what it names; **+*n* more** → the item's page |
| Actions | The main action filled, the others outlined, **Open** at the end | as named; **Open** → the item's page |

| Item | Tiles | Lists | Actions |
|---|---|---|---|
| Project | **Commits**, **Branches**, **Size**, **Updated** | **Sessions** (each opens in DSH; **+ New**), **Sandboxes** (each opens its page) | **New session**, **Export…** |
| SQLite Store | **Projects**, **Size**, **Lives on**, **Last backup** | **Projects** (**+ Add**), **Backups** (**Back up** per bucket; **+ Add bucket**) | **Add bucket**, **Add project** |
| PostgreSQL Store | **Projects**, **Machines** | **Projects** (**+ Add**), **Machines** (reach, its fix, **×** detach; **+ Attach**) | **Check**, **Attach machine**, copy address |
| Machine | **Memory**, **Disk**, **Stores**, **Sandboxes** | **Stores** (**Add Store**), **Sandboxes** (**New Sandbox**), each row with its menu | **Start** / **Stop**, **New Sandbox** |
| Sandbox | **Activity**, **Space** | **Workspaces**, each with what runs in it and its project, Branch and Commit | **Terminal**, **Files**, **Delete…**, **View details** |

## Sandbox list

One table of Sandboxes, used by Home's [Sandboxes tab](home.md#sandboxes) (every machine)
and a machine's [Sandboxes tab](machine.md#sandboxes) (that machine, without the Machine
column). A row says what the Sandbox is doing and what would be lost; pressing it opens its
[Peek](#peek) over the right edge of the page. Sandboxes that need you are grouped first.

![A Sandbox row (1) with its Peek open on the right (2)](img/home-sandbox-peek.png)

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Search | **Search Sandboxes, projects, branches or machines** | Type → matching rows | — (filters rows already read) | **No matching Sandboxes** with **Clear filters** |
| Filter | **All** *n*, **Running** *n*, **Needs attention** *n* | Press → only those | — (view state) | Hidden while every Sandbox runs and none needs you (nothing to pick); back when the counts differ, a filter is on or nothing is listed |
| **Sort** | **Recent activity**, **Name**, **Space used** | Pick → reorders inside each group | — | |
| Groups | **Needs attention** (stopped unexpectedly) above **Everything else** | — | — | Only when something needs attention |
| **Sandbox** | Its icon (light blue while it runs, red when broken), name and state; a running one adds ***n* Workspaces** (and, outside Home, its uncommitted files in amber or **Clean**), with its projects and Branches on hover; others show project and **branch *b*** (or **branches …**) | — | `sandbox list` (read, in `GET /api/machines`: its Branches) | **Running**, **Stopped unexpectedly** (red), **Machine stopped** (grey), **Creating**, **Deleting**; **Branches unreadable** |
| **Activity** | **Running *cmd* · *time***, **Idle for *time***, **Stopped unexpectedly *ago***, **Waiting for its machine**, **Preparing its image** | — | `sandbox get --detail` for running rows on screen (read, `GET /api/sandbox-activity`, at most 50 at a time) | Read only for the rows you can see; again every 15 s while the page shows |
| **Uncommitted** (not on Home) | **Clean**, **1 file**, ***n* files**, or ***size* changed**; **…, view only** on a stopped Sandbox | — | `workspace status --detail` per Workspace of a running Sandbox (read, same request); size from `machine stats --with space` | **Unknown while its machine is stopped** |
| **Space** | The Sandbox's disk use | — | `machine stats --with space` (read, `GET /api/machines/:id/sandbox-space`, kept a minute) | A stopped machine is not asked |
| ⋯ **More** | **Terminal**, **Files**, **View details**, **Machine details**, **Copy name**, **Delete…** | As named; **Delete…** → the [Delete Sandbox](#confirm-dialog) dialog | `sandbox remove` (`--force`) | |
| Creating row | A Sandbox being created: its phase and a bar while the image copies | Failed: **Retry**, **Free space**, LayerFS's fix, or dismiss | **Retry**: `sandbox create` | |
| Peek | The pressed row's [Peek](#peek): state and machine, **Activity** and **Space** as tiles; its Workspaces, the ones with changes first, each with what runs in it (or **Idle**) as a chip, a press → the Workspaces tab on its Terminal, and icon buttons for its **Changes** (only when it has some), **Files** and **Terminal** (**No Workspaces yet** when there are none); under each Workspace's name the project it was mounted from (the Workspace's own record: a Sandbox is bound to no project), its Branch and, when the Peek is wide enough, its Commit; what the Sandbox runs as and its image (a digest cut to 12 digits) follow its machine under its name; for a stopped Sandbox one line on what is left (***name* stopped unexpectedly. Committed work is safe; uncommitted changes can only be viewed.**, or ***machine* is stopped; *name* can be used once it starts.**) | **Terminal**, **Files**, **View details** → the Sandbox page on that tab; **Machine details**; **Delete…**. **↑ ↓** moves to the next row, **Esc** closes | — (what the row already read) | A full-height sheet on a phone |

The list keeps what it drew while it reads again, and a page change cancels reads no longer
needed. Empty: **No Sandboxes yet** — "A Sandbox is an isolated place to run a project’s
commands. Create one and mount a branch to start." — with **New Sandbox**.

## Terminal pane

One mounted Workspace as a terminal, on the Sandbox page's
[Workspaces › Terminals](sandbox.md#workspaces) view. It is not a live shell. Each command
is a separate call, and its output shows when the command ends. While a command runs,
the transcript is read again every 1.5 s.

![A terminal pane](img/sandbox-terminal-pane.png)

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Head | Name, Branch, mount folder, a changes chip (hover for the overlay size), and a busy dot | — | `sandbox get` (read) | |
| **Maximize** / **Restore** | | One pane fills the area. Esc or Alt+Enter restores | — | |
| ⋯ **More for *name*** | **Commit…**, **Copy path** | **Commit…** opens **Commit *name*** with an optional **Commit message** → **Commit**, and the pane reports **Committed *id*** or **Nothing to commit**. **Copy path** copies the mount path | `workspace commit [--message]`; Copy path: — | **Commit** is off while the Sandbox can't be reached |
| × **Close *name*** | | Unmounts at once, with no confirmation. Uncommitted changes are dropped and running commands cancelled | `workspace unmount --discard --force` | |
| Also-running line | **Also running: *program* · *age* · *who*** (a session, this app, a tag, another client) | View only | `sandbox get` (read) | Only for commands this host didn't start |
| Transcript | The prompt and command, then stdout/stderr (**… last 64 KB of *total***; binary output isn't shown), **[exit *n* · *time*]**, **cancelled**, **running *time* — ^C to cancel**, **outcome unknown…** | **↓ New output** when you have scrolled up | — (the host's command log) | **Run a command; its output appears here** when empty |
| Prompt | *name*:*folder* **$** | Enter runs the line. ↑/↓ for history. Ctrl+C cancels a running command or clears the line. Ctrl+L clears the view | `workspace exec` (one command at a time); Ctrl+C: `workspace cancel --exec <id>` | **The Sandbox can't be reached, so commands can't run.** |

## Log pane

The machine's [Log](machine.md#log) tab and a Sandbox's
[Log](sandbox.md#log) tab. The log is read one request at a time, only while the
tab is showing and the window is visible: every 2 s, slowing to every 10 s while nothing
new arrives.

![The machine's Log](img/machine-log.png)

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| **Find in loaded lines** | Matches highlighted, ***n* of *m*** | Enter / Shift+Enter or ↑/↓ to step through matches. Esc clears | — | |
| Status | **Following · *n* lines loaded**, **Not reading**, **Showing earlier lines**, **Stopped reading** | — | — | |
| **Wrap** | | Toggles line wrapping (remembered) | — | |
| **Copy** | | Copies the selection, or every loaded line | — | |
| **Read again** | | Reads now | `machine log` / `sandbox log` (read) | |
| Lines | Newest at the bottom. Follows new lines while you're at the bottom; otherwise shows **↓ *n* new lines** | **Earlier lines** at the top reads further back | `machine log` / `sandbox log` with `--cursor` / `--limit` (read) | **Start of the log** when there's nothing earlier. After a rotation, a divider reads **The log was replaced. The new log starts here.** |
| Banners | **Could not read the log just now · *code*** with **Read again**; **Unavailable · The machine is stopped…** with Start; **Showing earlier lines** with **Back to latest** | As named | `machine log` / `sandbox log` (read) | A failed read never empties the pane. Reading stops for good when the log is unsupported or its machine or Sandbox is gone |
