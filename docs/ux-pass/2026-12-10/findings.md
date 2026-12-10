# UI pass, 2026-12-10

Desktop web, English, on 3080. Writes only in the throwaway Store `ux-pass` (SQLite on
docker, now removed): Store → project (imported folder) → Sandbox `ux-box` → fork and
mount `ux-edit` → run, cancel, edit, Commit → unmount → delete Sandbox → remove Branch →
Compact → Remove Store. Screenshots are numbered in that order.

## Fixed in this pass

| # | Where | Problem | Fix | Shots |
|---|---|---|---|---|
| 1 | Home › Add › New Store | After **Create Store** the dialog closed and the page stayed on Projects, where the new Store isn't listed: no sign it worked | Opens the new Store's page (as New Sandbox opens Sandboxes) | 02–04, 05 |
| 2 | Store › Projects › Add project | A name that breaks the rule left the hint grey and **Create project** disabled with no reason | The hint turns into the red error, as New Store's does | 09, 10 |
| 3 | Store › Projects table, History | An imported project read **No commits** although its files are on `main` (main's Layers count as publications, not commits) | Reads **No commits since Init**, the label the Store overview already uses | 11 |
| 4 | Project › Workspaces | Empty tab had no way to mount; the chat's tab now does | Same **+** / **Mount a Workspace** dialog, project fixed | 14, 15–18, 23 |
| 5 | Mount a Workspace › Where it runs | Hint spoke of "the chat's own Sandbox" (wrong on the project page); hint sat against the next label | "A chat's own Sandbox is not offered: it closes with its chat."; spacing added | 15, 18 |

## Worked well

- New Sandbox from the Mount dialog: waited for the Sandbox, then showed the form (16–18).
- Terminal: running state, elapsed time, **Cancel**; a cancelled command keeps its partial output (19, 20).
- Commit dialog and the inline "Committed 12e722bb…" line (21, 22).
- Delete Sandbox: says what is lost and kept and the space freed; **Deleting** shows in row and pane (28, 29).
- Compact: confirm says what it does and that the Store is busy meanwhile; result banner (31, 32).
- Remove Store: type-the-name confirm; returns to Home › Stores (33).

## Not fixed: for you to choose

| # | Where | Problem | Severity | Shot |
|---|---|---|---|---|
| A | Terminal | A running command shows no output until it ends or is cancelled (the 30 s loop showed nothing, then 4 lines on Cancel). Likely the exec call returns at the end, not streamed | medium | 19, 20 |
| B | Store › Projects table, Size | An imported 600 KB project reads **—**: size counts side-Branch commits only | medium | 11 |
| C | Store › Projects row | After the Branch was removed the row still names `ux-edit` as the last commit (ledger not refreshed on removal) | low | 30 |
| D | Project › History | A tiny graph sits pressed to the left edge of a large empty canvas, with a stray **#0** label top-left | low | 24 |
| E | Commit detail | Headed **Checkpoint** for what the Workspace pane calls a Commit | low | 25 |
| F | Store page Overview | Empty Projects card ("No project has committed content yet.") has no **Add project**; it is only on the Projects tab | low | 05, 07 |
| G | Home banner | The red problem pill is cut off ("Compaction of unk-m5-pg: in us…") at this width | low | 27 |
| H | No UI for Branch rename/remove | Only the CLI can; may be deliberate (Branches are the record) | question | 13, 26 |
| I | New Sandbox | **Workspaces per Store** is pre-filled with 16 while its hint says "Empty uses the machine's setting" | low | 16 |
| J | Mount dialog footer | At ~950 px tall the buttons sit under the dialog's scroll edge | low | 18 |
| K | Home › Stores | After Remove Store the Projects tab tooltip stayed open | low | 33 |

## Round 2: the rest of the app, and diagnosis with Doctor off (shots 34–45)

Doctor and backups are switched off, so the pages themselves must say what is wrong and
what to do. Fixed here (outside the subagent's files):

| # | Where | Problem | Fix | Shots |
|---|---|---|---|---|
| 6 | Broken PostgreSQL Store (rpg-m5) | Banner said only "Broken · unreachable": no reason, no action (the code promised LayerFS's sentence as a tip and one fix; both were empty because LayerFS sends neither for an unreachable server) | Tip falls back to this computer's last check; its first clause shows under the banner; **Edit connection** is the action | 37, 38 |
| 7 | Connection status everywhere (Store page, Home rows, chat session failures) | LayerFS 2.0's "cannot reach the server at … connection not established" fell through to "check failed" | Classified as **cannot reach address** (`src/shared/pg-failure.ts`), with a test | 37, 38 |
| 8 | Failed compaction (unk-m5-pg) | "Compaction of unk-m5-pg: in use", while the page says no Sandbox holds it: no clue what holds it | A line names the refusal's own holders: "Held by 263 mounts from work, terminal-ui-check, desktop-qualification +9. Retry once they are unmounted." | 44, 45 |

Tests: `test/ui-pass-diagnosis.test.mjs`, one case in `test/store-rows.test.mjs`.

Worked well: Settings (Set up LayerFS), Check integrity's result banner (41), Move's
stopped-target hint with **Start lima1** (42), Home's problem banner and **+1 more** (43),
machine Overview and Log (40).

Not fixed, for you to choose:

| # | Where | Problem | Severity | Shot |
|---|---|---|---|---|
| L | Logs › a Failed call | No reason at all: Result "—", no output. LayerFS logs only `refused`/`Failed`, but the plugin knows the cause (here: Store rpg-m5 unreachable) and could say so with a link. Not touched: another session has uncommitted Logs work | high | 35, 36 |
| M | Settings › Check again; Store › Check | No visible feedback: no "Checking…", no "checked just now" | medium | 34, 37 |
| N | Broken Store page | Green **1 reachable** beside "unreachable": a 1.5-day-old success from macos-host, the same computer whose check just failed | medium | 38 |
| O | Sizes | Same Store in two units: machine page "1 MiB / 304 KiB", Home "1.5 MB / 311 KB" | low | 39 |
| P | Home banner pill | "Compaction of unk-m5-pg: in use" pill has no tip; only its Store page explains (now) | low | 43 |
| Q | Compaction held-by line | Counts holders at failure time (10 h ago); words read as now. Retry re-checks | low | 45 |

## Round 3: every finding fixed, and the redesign (live on 3080)

Status of every open finding above:

| # | Status | What changed |
|---|---|---|
| A | fixed (as far as LayerFS allows) | A running row says "Output appears when the command ends." LayerFS returns exec output only at the end; nothing streams |
| B | fixed | Size falls back to the raw size of main's files when nothing is packed (Home and the Store table: `imported` 600 KB) |
| C | fixed | The ledger forgets heads and commits of Branches that no longer exist |
| D | fixed | A short history is centred; the step axis (and its "#0") is drawn only for long histories |
| E | fixed | A Workspace save is named **Commit** in History and its detail |
| F | fixed | The Store Overview's empty Projects card has **Add project** |
| G | fixed | The Home pill truncates with the full text in a tip |
| H | not built (by policy) | Branches are the record; no rename/remove in the UI |
| I | fixed | Placeholder 16 is grey, the field is empty, empty means the machine's setting |
| J | fixed | The Mount dialog's footer stays visible with a top border |
| K | fixed | Tab tips are quiet while a dialog is open and for 0.7 s after |
| L | fixed | A failed call says **Why it failed** first: the Store's state now (e.g. rpg-m5 unreachable, its error), "N failures like this in the last 10 min", Open Store / Open project. Without a known cause it says LayerFS did not record why |
| M | fixed | Check again / Check show Checking…, then "Checked just now" with the time |
| N | fixed | A broken Store shows a neutral "n reached <age>" chip, never green |
| O | fixed | One unit system (decimal, as Home) on the machine page |
| P | fixed | The Home pill has the reason line (holders, or the Store's error) |
| Q | fixed | "When it failed at 06:49 AM, 263 mounts … held it" |
| 5 | fixed | A session caller filter no longer brings back dsh-admin rows after Load older (client race); the chip reads "session <id>" |
| D2 | fixed | A project with side commits no longer shows only their bytes (`small` 313 B → 600 KB) |

Redesign (owner: "too plain and raw", "Workspaces tab looks boring"), matching the chat's
Stats tab:

- **Workspaces tab** (chat, project, Sandbox page): cards with a state dot, Branch (session
  Branches by chat title), "N changed" and last-command time; a header with Branch chip,
  write-layer size and "N changed"; Commit is primary only with changes. Empty tab: three
  steps and a primary **Mount a Workspace**; after a team run, "Earlier in this chat: N
  Workspaces".
- **Terminal**: darker theme-aware tray, `~/<folder> $` prompt, ok / exit N / cancelled chip,
  long output folded behind a "Show N more lines" pill, ↑/↓ history, Esc clears, "/" focuses,
  one colour per agent.
- **Dialogs**: a head with icon tile and one-line purpose, grouped sections, a footer that
  stays visible (all storage dialogs, confirms, Set up LayerFS, Mount a Workspace with
  Sandbox tiles).
- **Pages**: skeletons instead of "Loading…", sticky table headers, empty states with an
  action, toasts for Store created/moved/removed/disconnected, a Home row's "1 Workspace"
  opens that Workspace.
- **Motion**: one set of tokens (120/160/200 ms, one ease-out); hover eases, press scales,
  busy buttons keep their width, success shows "Committed"/"Copied" for 1.2 s, banners fold
  away, new rows fade in. All off under reduced motion. Dark theme checked.

Not done: a toast for Sandbox deleted (the page already shows the Deleting state); focus
return after DSH's own dialogs (DSH's Modal owns focus).

Tests: 1486, 20 failing, all from before this pass (none new; one old failure now passes).
Shots: `round3/before/` and `round3/after/` beside this file.

## Not checked

Doctor and backups (switched off), Connect a database (would add a Store), Pull/Move
past the dialog, Export (downloads a file), Images and Files tabs of the machine page.

## Verification pass (2026-12-11): every flow run for real on 3080

Three agents drove 3080 with headless Playwright. They submitted each dialog and checked the result in the UI and with the CLI or host API. Everything they made is named `uxv-…`, and all of it was removed through the UI (CLI, `limactl` and `docker ps -a` confirm).

| Area | Flows | Result |
|---|---|---|
| Machines | Add a Lima VM (twice), its tabs, Stop/Start, Remove | pass |
| Stores | New Store, Add project, Connect a database (wrong password, loopback, Edit connection, Attach), Push, Move, Compact, Check, Remove/Disconnect | pass after fixes |
| Sandboxes | New Sandbox (two entry points), Sandbox page tabs, Diagnose, Delete | pass after fixes |
| Workspaces | Mount (fork, this Branch, from Sandbox page), Changes, Commit, Files, ✕ discard | pass |
| Terminal | commands, failing command, long output fold, Cancel, history keys, Copy | pass after fix |
| Cross-cutting | 11 pages at 1440 and 1024, 22 dialogs (Esc/✕/Cancel, focus), slow-network skeletons, motion and reduced motion, tooltips, Logs filters, keyboard | pass after fixes |

Not offered by the UI, so not tested: pushing one project to another Store; Sandbox Stop/Start (LayerFS has none); mounting from a chat's Workspaces tab (no chat on the test project).

### Bugs found and fixed

- Terminal Copy put raw ANSI colour codes on the clipboard.
- Fold pill style matched nothing, then also styled Copy.
- "Pull to this computer" ran with no confirm (it moved `tutorial` to this computer; moved back) — now a confirm dialog.
- Connect a database: no toast and no navigation on success; a database another Store connects read "A Store named … exists".
- New Store's busy label switched to "Moving…" mid-create.
- Store page Size disagreed with Home.
- Add machine footer scrolled out of view while creating.
- Machine Stop/Start flashed the old state.
- Dialogs opened from menus dropped focus on `<body>` when closed.
- Disk figures mixed GiB and GB; now decimal everywhere, thresholds too (5 GB / 2 GB).
- Three overlaps at 1024 px (History column, Store failure row, Sandbox name).
- A deleted Sandbox stayed on Home as "Unknown · Not listed" for minutes (host now trims machine Sandbox names to the Sandbox list).
- Sandbox Delete with only clean Workspaces was refused, then needed a second press with a checkbox; now one press.
- Store "In use now" read "No Sandbox holds this Store" while still loading.
- A Workspace LayerFS lists but its Sandbox does not hold loaded for ever; now "Not mounted now" with Retry and Open on machine.
- File History "Could not read" for a save opened from History on a Branch not in the first page of Branches (the page fell back to main and kept the other Branch's save).
- Mount a Workspace: New Sandbox offered every machine for a SQLite project (a Sandbox made elsewhere can never mount it); a broken or gone Sandbox was waited on for ever.
- Focus rings missing on 11 controls (New Store machine cards among them): `--dsw-focus-ring-color` is not defined by DSH, and those rules had no fallback.

### Open

- LayerFS: after a SQLite Store moves from this computer to a machine, `project doctor` reports "manifest … is not complete: no project record" for each project; `store verify` says ok. CLI repro in the Store agent's report.
- First open of Add › New project after a fresh load leaves focus on `<body>`.
- Machine Remove has no busy label; no toast after removing or disconnecting a Store or removing a machine.
- No disabled-submit reason on Connect a database, Add project, Projects picker rows.
- Set up LayerFS does not move focus into the dialog; Trajectory "CHECKPOINT" label clipped; TabBar indicator animates 150 ms under reduced motion; several icon buttons without tooltips.
- Dialog headers inconsistent: New Sandbox, Add a machine, Export, Update settings and Mount a Workspace have no icon tile or purpose line.
- Commit on a clean Workspace says "Committed" but commits nothing.

Tests: full suite 1495, 20 failing, all baseline. Agent shots: `verify/{store,ws,ui}/` in the session scratchpad.
