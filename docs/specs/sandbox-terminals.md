# Sandbox page: one terminal per Workspace

Status: design, not built. Replaces the Sandbox page's Layers view, mount map
and Commands list (`src/client/machines/SandboxDetail.tsx`,
`SandboxWorkspace.tsx`).

## What the page is

Records layout 4 (LayerFS b09f95fb51, 2026-11-30): a Sandbox is bound to no
project. `sandbox.create(name, { machine, image, workspaces })` makes the
environment and `workspace.mount(project, branch, { sandbox, name })` names the
project, so Workspaces from any project the machine reaches can be mounted; the
first mount from a Store starts that Store's daemon, and each daemon holds at
most K Workspaces (`--workspaces`, else the machine's, else 16). The head shows
what the Sandbox holds (its Workspaces' projects, else its Stores). An earlier
build's Sandbox (layout 3) runs nothing here: its page says so, with Remove.
(Before layout 4 a Sandbox was bound to one project.) The page shows the Sandbox's Workspaces as terminals, tiled like a
TUI, in DSH's light theme. It shows no overlay, layer or file view.

```
sbpage-box ● Running            On macos-host · project sbpage-v/demo    Diagnose  ⋯
● daemon reachable · 8 of 9 slots free · 5 of 16 Workspaces
┌─────────────────────────────────────────────── ‹ 1 / 2 ›   + New workspace ┐
│ build  main  workspaces/1      ⤢ ⋯ × │ sdk  sdk  workspaces/2       ⤢ ⋯ × │
│ build:workspaces/1 $ cargo fetch      │ sdk:workspaces/2 $ npm test         │
│   Downloaded 42 crates                │   FAIL test/client.test.js          │
│ [exit 0 · 18s]                        │ [exit 1 · 9s]                       │
│ build:workspaces/1 $ ▌                │ sdk:workspaces/2 $ ▌                │
├───────────────────────────────────────┼─────────────────────────────────────┤
│ docs …                                │ api …                               │
└───────────────────────────────────────┴─────────────────────────────────────┘
```

## LayerFS facts it rests on (`origin/layerfs_v2_0_0`)

- **Path = name.** `workspace.mount(project, branch, {sandbox, name})` takes no path (records layout 4; before it `workspace.mount(sandbox, branch, {name})`). The daemon mounts at `<sandbox dir>/workspaces/<namespace>`. Namespaces start at 1, only count up, and are never reused by a daemon; a new daemon starts at 1 again. On Linux sandboxes the path is in the guest.
- **What can be mounted.** `main` is refused. Any other Branch of any project the Sandbox's machine reaches can be mounted (a SQLite project's Store must be on that machine), including the same Branch in several Workspaces (no check refuses it). `name` is optional; the name `Exists` and the per-daemon `Capacity` limit (K, default 16) are the only refusals; a layout-3 Sandbox is refused `Unsupported`.
- **Workspace ref.** Use `workspaces[].ws` from `sandbox.get` as given (`<sandbox>:<name>`, or `<sandbox>:<path>` when unnamed).
- **What `workspace.exec` does.** It runs `bash -c <line>` in the Workspace directory, with the environment cleared to `PATH` and `HOME=<sandbox>/tmp`. There is no stdin, no PTY and no timeout, and output arrives only when the command ends (inline up to 1 MiB per stream, spooled beyond). Several commands may run at once in one Workspace. `exec_cancel` sends SIGTERM, then SIGKILL after 5 s (exit 128 + signal).
- **Unmount** refuses `Dirty` (uncommitted changes) or `Busy` (`detail.execs`: running commands). `discard` drops changes; `force` also cancels commands.
- **Commit** answers `Committed` (`commit.id`), `UpToDate`, or refuses (`Conflict` writes markers and commits nothing; `HeadMoved`, `Busy`).

## Behaviour

- **Enter** sends exactly the typed line to `workspace.exec <ws> <line>`, through `POST /api/workspaces/<ws>/commands`. Nothing is wrapped and no working directory is carried: every line starts in the Workspace directory, and `cd` lasts one line (stated in the pane's hint).
- **Transcript.**
  - Each command shows as a prompt `<name or n>:workspaces/<n> $ <line>`, then stdout, then stderr (red, with a left rule; the two streams are not interleaved by LayerFS), then a dim line `[exit 0 · 18s]` (red when non-zero).
  - A running command shows `⠋ running 1m 12s — ^C to cancel`.
  - Output past 64 KB per stream shows `… last 64 KB of {total}`; binary output shows `{n} bytes of binary output not shown`.
  - The transcript scrolls inside the pane, sticks to the bottom while you're at the bottom, and offers "↓ New output" otherwise.
- **One command at a time per pane.** The host refuses a second with `409 CommandRunning`. LayerFS would allow more, but a terminal reads clearly with one.
- **Keys.**
  - Enter runs the line.
  - ↑/↓ steps through that Workspace's history.
  - Ctrl+C cancels the running command; when idle with no selection it echoes `^C` and clears the line.
  - Ctrl+L clears the view only; the log is kept.
  - Esc closes the commit dialog or the New workspace form.
  - ↑/↓/Home/End in the sidebar move between Workspaces.
  - Clicking the terminal focuses its prompt unless you're selecting text.
- **One IDE view** (no views or layouts to pick).
  - **Sidebar** (232 px): **Workspaces** with `n/16`, a **+** icon button (New workspace), then one row per Workspace: an activity dot (`ongoing` while LayerFS says a command runs), the name, a badge with the uncommitted file count (`!` while a merge is pending), and the Branch under it. Order is by namespace number, so creation order, stable across reloads and clients. The foot has the slots used as a bar and the write layers' total. At 16 Workspaces the + is disabled ("A Sandbox holds at most 16 Workspaces.").
  - **Editor**: the chosen Workspace's terminal (remembered per Sandbox in this browser; the first when it is gone), filling the space to the bottom of the window. Switching Workspaces keeps each one's draft, history and cleared mark (`paneStore`); the transcript is the host's log, so it comes back too.
  - **Strip** over the terminal: name, Branch tag, `workspaces/<n>`, then icon buttons: **Commit…** (icon only in a slim window), Files, Copy path, × (Close). Under them, on the left the tabs **Terminal**, **Changes** and **Files** (a `tablist`; arrows, Home and End move between them; the Changes tab carries the uncommitted count, `!` while a merge is pending, with the `n uncommitted` words as its tip), and on the right the figure chips: the running command or Idle, Write layer (`overlay_bytes`), CPU (the rate between two reads of `usage.cpu_usec`, `workspace-usage.ts`) and Memory (`usage.memory_current`). A figure LayerFS did not report has no chip: CPU and memory come from the Workspace's own cgroup, which LayerFS removes once no command runs.
  - **Tabs** under the strip, filling the space to the bottom of the window. Terminal is the default each time a Workspace is chosen, unless another page asked for a tab with `openWorkspaceAt(sandbox, ws, view)` (SandboxTerminals.tsx: it saves the pick and a one-shot ask in `sessionStorage`, answered by that Workspace's pane on its next mount; then open the Sandbox on `workspace`); the terminal stays mounted behind the other two, so its stream and scroll go on. Changes and Files are each a list beside a file view (the list about a third of the width); in a view under 480 px wide the file view goes under the list.
    - **Changes** (`WorkspaceChanges.tsx`): the uncommitted entries grouped Modified, Added, Removed, read page by page with `GET /api/workspaces/<ws>/changes` (LayerFS `workspace changes --limit 500 --cursor`; a Load more while `next_cursor` leads on; a refresh rereads the pages shown; on a LayerFS without that call, `workspace status`'s one bounded read). The chosen file's line diff, committed side against now, comes from `POST /api/workspaces/<ws>/change`.
    - **Files** (`WorkspaceFiles.tsx`): one folder of the Workspace as it is now, with a breadcrumb and `..`. LayerFS lists no mounted Workspace (`sandbox files` stops at the mount), so `GET /api/workspaces/<ws>/files?path=&project=&branch=&at=` (`workspace-files.ts`) puts it together: the committed folder (`file list --at <the Commit it was mounted at>`, up to 2000 entries; a Layer base, as on a fresh fork, reads the Branch head) with the Workspace's changes under it laid over (`workspace changes --path`, every page up to 50,000 rows). A changed entry carries its mark (A, M, D struck through), a folder counts the changes below it, a folder made in the Workspace is an added entry. The chosen file shows as it is now with line numbers, or, modified, as its diff (*Now* / *Diff*); a removed one shows as committed. Both reads reread on the same tick as Changes (a command ended, a commit) and keep what is shown meanwhile; 501 without `workspace changes`.
  - **Narrow** (the tab under 640 px wide): the sidebar folds into a Workspace picker with the + beside it, above the terminal.
  - **Open terminal** in the Sandbox's tab bar leads to this tab, so it is hidden here.
- **New workspace / Mount a Workspace** (`NewWorkspace`, choices in `mount-form.ts`). One card, opened as a dialog (`MountWorkspaceDialog`) by the Workspaces tab's + and the Overview's *Mount a Workspace…*; the terminal stays behind it. Inside a dialog it has no box of its own.
  - **Recent**: up to four chips, such as `notes · draft-2` or `sdk · fork of main`: first the last three mounts made with this card on this machine (`localStorage` `dsh-layerfs:mount-recent:<machine>`, best effort), then the Branches mounted on the machine now, newest first (`GET /api/workspaces?machine=<m>`: `sandbox list --machine` and `workspace list --detail`'s `mounted_at`; a session's `dsh.` Branch and main left out; the chip's tip names the Workspace). The first chip preselects the form; a chip fills every field again.
  - **Project**: only the projects of Stores on the Sandbox's machine (`ProjectSummary.machine === info.machine`), grouped under `<store> · SQLite` headings, each with the LayerFS mark; the button shows the mark and `<project> · <store>`. A PostgreSQL Store or one on another machine is not offered; the hint counts them ("2 Store(s) on other machines can't mount here").
  - **Branch**: any Branch of the project from `branch.list`: `main (fork only)`, then **Your branches**, then the project sessions' `dsh.<id>` Branches folded behind one submenu row ("Session branches (7)"). Bookkeeping Branches (`dsh.project.*`, `dsh.session.*`) never show.
  - **Use it**: *Mount this Branch* or *Fork a new Branch* (a segmented control). main is never mounted directly (LayerFS refuses it), so picking it forks, with that said under the control.
  - **Fork**: a new Branch name (suggested `<branch>-fork`, `work-fork` for main, numbered past names taken; a taken name is refused before posting) and **Fork from**: *Latest* (the head, with its short id) or one of the Branch's newest Commits (the History read, `GET /api/projects/<p>/history?branch=`), or *Paste a Commit id…*. The line under it says where the new Branch starts.
  - It posts `POST /api/sandboxes/<name>/workspaces { project, branch, fork, from?, at?, name? }`: forking, `branch` is the new name, forked from `from` at its head or at Commit `at` (`layerfs branch fork <project> <branch> <from> [--at C]`). Then it remembers the pick, selects the new Workspace and focuses its prompt.
  - **Room per Store.** The limit is per Store daemon (K each), not per Sandbox: a Sandbox holding 16 from Store A still takes 16 from Store B. A Store whose daemon here holds its K is marked `<store> · SQLite · full here` in the Project menu; picking one of its projects says so and turns Mount off. Forking, the host reads the Sandbox fresh (`sandbox get --detail`, `daemons[]`) and refuses a full Store's daemon in LayerFS's own `Capacity` shape **before** `branch fork`, so no Branch is left behind; if LayerFS still refuses the mount (a race), the Branch it just forked is removed again (`branch remove`; its name stays taken until compaction). A mount whose outcome is unknown (a timeout) keeps the Branch.
- **Counts.** With `daemons` listed (layout 4) the Workspaces tab shows the count alone (title: "n Workspaces · up to K per Store"), the Overview's Usage tile reads `n · up to K per Store` with the fullest daemon's share as its meter, the host column `mounted · up to K per Store`, and the chat map the count alone. New workspace and Mount a Workspace turn off only when every running daemon holds its K and no daemon slot is free for another Store (`workspaceUse` in `machines/model.ts`). An earlier build's Sandbox keeps `n of K`.
- **Close (×) unmounts at once, with no confirmation.** It calls `DELETE /api/workspaces/<ws>?discard=1&force=1`: uncommitted changes are dropped and running commands are cancelled. To keep changes, commit first with **Commit…** in the strip. Any other refusal shows in the pane.
- **Sandbox down.**
  - When the Sandbox isn't running or its daemon is not reached, panes show their logs read-only with a notice in the prompt row, and Enter, New and × are disabled.
  - A Workspace unmounted elsewhere leaves on the next read.
  - A command left `running` by a host restart shows `outcome unknown`.

## Look (light theme, DSH tokens only)

| Element | Token or primitive |
|---|---|
| Pane background | `--dsw-alias-markdown-code-block`, as TerminalBlock uses (`bg-layer-*` are plain white in light) |
| Borders | `0.5px solid --dsw-alias-border-l2` |
| Sidebar | `--dsw-alias-bg-module-platform`, a hairline on its right; the chosen row `settings-card-fill` with `--dsw-elevation-soft` |
| Strip | `--dsw-alias-bg-base` with a bottom hairline; chips are pills with a hairline, warning tone for changes |
| Font | `--ds-font-family-code`, 12px |
| Text | `label-primary` |
| Prompt path | `label-tertiary` |
| `$` and running | `state-business-primary` |
| Errors and non-zero exit | `state-error-primary` |
| Success dot | `state-success-primary` |
| Selection | `bg-document-selection` |
| Run state | `StateDot` (`ongoing` / `done` / `error`) |
| Icon buttons | `Button size="sm"` inside a `Tooltip` |
| Branch picker | `Menu` with a `Button` anchor |
| Prompt input | a native `<input>` with no border and a transparent background (`Input` always draws a framed box) |
| Output | `white-space: pre`, shared scrollbars (web-styling.md) |

## Code

**Client.**
- `SandboxDetail.tsx` shrinks to: head, status line, notice, `SandboxTerminals`, Record details.
- New files:
  - `SandboxTerminals.tsx`: the sidebar, the narrow picker, the editor and the New workspace form.
  - `TerminalPane.tsx`: the strip (`layout="ide"`) or a plain head, the transcript, the prompt, and the commit dialog.
  - `terminal.ts`: pure helpers plus a small store, so drafts, history and transcripts survive switching Workspaces.
- `terminal.ts` holds `orderWorkspaces`, `historyStep` and `transcript`.
- Deleted: `SandboxWorkspace.tsx`, `mountRows`, and the overlay/layer CSS and copy.
- New copy goes under `term*` keys, in en and zh.

**Host** (`routes/commands.ts`, `router.ts`):
- **Per-Workspace logs** at `<home>/job/sandbox-commands/<sandbox>/<hash(ws)>.json`, the newest 50 commands each, 64 KB tail per stream. `GET /api/workspaces/<ws>/commands` lists one Workspace's commands; the per-Sandbox list stays.
- **`409 CommandRunning`** for a second start in a busy Workspace.
- **Binary flag** on output.
- **Log cleanup:** a Workspace's log is deleted on unmount, and a Sandbox's on close, because namespace paths restart at 1 with a new daemon.
- **Force unmount:** `DELETE /api/workspaces/<ws>?force=1`.

## Tests

- **Unit:**
  - `orderWorkspaces` (numeric path order).
  - `historyStep`.
  - `transcript` (clear, omitted, binary, unknown).
  - Host: per-Workspace files, 409, cleanup, binary detection.
- **End to end** (side server, `e2eterm-` prefix, cleaned up):
  1. Mount a new forked branch.
  2. Run `echo hi; echo err >&2; exit 3`.
  3. A second start during `sleep 5` gets 409, then cancel.
  4. Run `touch f`, then × unmounts it at once (discard), with no dialog.
  5. Mount five Workspaces and check switching in the sidebar, Enter, ↑, Ctrl+C and Ctrl+L in a browser.

## Open questions

1. **Pane title:** the Workspace name with `workspaces/<n>` beside it (proposed), or the path alone?
2. **Workspace name:** should it default to the branch name, so refs read `sandbox:build`?
3. **Closing:** should a closed Workspace's transcript be dropped (proposed), or kept greyed until dismissed?

## Noticed elsewhere (not part of this change)

`--dsw-font-mono`, `--dsw-font-family-mono` and `--dsw-alias-border-l` are not defined by DSH, but are used in `storage/HomeCards.module.css`, `storage/HomeOverview.module.css`, `views/sandbox.module.css`, `picker/picker.module.css` and `doctor/Doctor.module.css`. The fix is to use `--ds-font-family-code` and `--dsw-alias-border-l2`.
