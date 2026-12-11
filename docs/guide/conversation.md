# Conversation

> **Where:** a project session's conversation, e.g. **t5 greet** in `tutorial/t5-site` · **Opens from:** the sidebar's LayerFS projects view (project › session), Home's project rows, a Logs call's **Open session** · **Source:** see the end

A project session is a DSH conversation whose files live in a LayerFS project. While one is
on screen, its tab row gains LayerFS's tabs: a Trajectory that shows what every tool call did
in LayerFS (and lets you fork or restore at a checkpoint), the project's Files and History on
the session's Branch, the Workspaces that mount the project now, and the project's storage
numbers. Come here to follow or audit what an agent did to the project.

The shots below use two finished tutorial conversations: **t5 greet** on `tutorial/t5-site`
(three turns) and **Build static site generator with subagents** on `tutorial/tiny-site`
(six turns, three subagents).

![A project session on its Trajectory tab, numbered](img/conversation-overview.png)

| # | Component | What it is |
|---|---|---|
| 1 | **LayerFS** label | The session's agent preset (DSH's own header label). A session with subagents also shows ***n* subagents** beside it |
| 2 | Trajectory | Each turn's messages and tool calls, the LayerFS calls each made, the versions they saved and the turn checkpoints. Takes the place of DSH's own Trajectory tab |
| 3 | Files | The project's files on this session's Branch ([File views](components.md#file-views)) |
| 4 | History | The project's Branches and Commits, opened on this session's Branch ([History views](components.md#history-views)) |
| 5 | Workspaces | What mounts the project now, on this computer or in a Sandbox, and the commands run in each Workspace |
| 6 | Stats | The project's storage: snapshots to packed bytes, its share of the Store, saves |

**Chat** stays DSH's own; the **⋯** at the end of the row holds DSH's other views.

## Layout

The conversation header (title, the **LayerFS** preset label, subagents), then the tab row,
then the tab's body. On a project session's LayerFS tabs the message box steps aside: the
composer is hidden while Trajectory, Files, History, Workspaces or Stats is on screen, and
comes back on **Chat** with your draft intact. Approvals and questions still show.

The five LayerFS views fill the conversation pane; only **Chat** keeps a narrow reading
column, DSH's own. On a phone (640 px or less) DSH folds non-core conversation tabs into its
**⋯** menu, so each LayerFS view carries a one-line marker at the top (**Trajectory · this
session**, **Files · this session**…).

While a conversation opens (from the sidebar, a Home project row or **Open session**) a
centred **Opening the conversation…** status sits over the pane until the open lands or is
refused.

**When the tabs appear.** The tabs are added only while a project session (or one of its
subagents) is on screen, and removed when you switch to a DSH session, which gets DSH's Chat
and stock Trajectory back. Each conversation header asks the host whether its session has a
LayerFS project (`session.place`, no LayerFS call). In a split view with one project session
and one DSH session, the DSH one's LayerFS tabs say **Not in a LayerFS project**. DSH also
hides the Trajectory tab while its **Show coding view** setting (Developer tools) is off.

## Trajectory

![The Trajectory tab of t5 greet, turn 1 folded, numbered](img/conversation-trajectory.png)

The Trajectory answers "what did each step do in LayerFS". It is DSH's Trajectory (turns,
records, a four-lane timeline, an inspector) with LayerFS added: under each tool call, the
LayerFS calls it made, in CLI words, with their outcome and the versions they saved. The tab
reads the conversation's own log and its LayerFS annotations, so it makes no LayerFS call; it
reads again on the session's LayerFS events and every few seconds while the session runs.

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| **Turns** (1) | Folds every turn, or unfolds them. By default the last 3 turns are open | Press → **Collapse turns** / **Expand turns** | — (view state) | **No turns to fold** when none is shown |
| **LayerFS calls** (2) | Folds the LayerFS call lines under every tool call | Press → **Collapse LayerFS calls** / **Expand LayerFS calls** | — | **No LayerFS calls to fold** when no shown tool call made one |
| **Only LayerFS writes** (3) | A filter | On → only tool calls whose LayerFS calls wrote something (or saved a version) stay | — | **Nothing matches the filter**. On a phone it is inside **Filters** |
| Counts (4) | **Versions created: *n* · by tool calls: *m* · Total *duration***, in the **Trajectory timeline** header | — | `session.trajectory` (no LayerFS call: the session log and its annotations) | ***…* · in the loaded window** for a long conversation read from its newest window |
| **Search** (5) | Filters records by their text | Type → matching records, with their turns open | — | |
| Timeline (6) | Four lanes, **Input**, **Model**, **Tools**, **LayerFS**, over the conversation's time. Refused LayerFS calls are red; the **LayerFS** lane ticks every checkpoint the session has | Click a mark → that record is selected, its turn opens and the list scrolls to it; a checkpoint tick whose turn is not loaded opens **History** at that commit. Press the header → fold / unfold the lanes | — | **No timing data**; *label* **(and *n* more nearby)** on crowded marks |
| Turn header (7) | **Turn *n*** · start time · duration | Click → fold / unfold that turn | — | |
| Record rows | A kind pill (**USER**, **CONTEXT**, **SYSTEM**, **REQUEST**, **ASSISTANT**, **TOOL**, **CHECKPOINT**, **LAYERFS**, **READS**), the text, a time or duration. A tool call reads `name summary → result`; an assistant step that only called tools reads **Tool calls only**, with **Thought** and its token counts; **Context messages: *n*** folds the messages DSH added | Click → the inspector opens on it | — | **Running** while a tool runs. **READS** counts the session's read-only polling (*polled n times across m read-only operations*) |
| LayerFS call count (8) | The number of LayerFS calls the tool call made, tinted when one wrote | Chevron at the row's left → fold / unfold its call lines | — | |
| LayerFS call line (9) | `layerfs file write tutorial/t5-site dsh.… '<13 bytes>' … Committed`: the call, then its outcome (**Committed**, **created**, **mounted**, **exit 0**…). Arguments that carry content show as their size | Click → the inspector's **LayerFS** tab | — | **Refused: *code*** (11), **Outcome unknown**, **exit *n*** in red when it failed |
| Version chip (10) | `+ 12ab332f4e9744`: **+** a new version, **=** saved unchanged, **→** points to an existing one | Click → the **History** tab at that Commit on its Branch | — (opens History, which reads) | Disabled when its Branch is not known |
| Checkpoint rows | **Turn checkpoint** / **Start checkpoint** / **Manual** / **Restore** / **Close**, its message (`dsh turn 2`), **Changes saved: *n*** or **Unchanged**, the version | Click → the inspector, with **Fork from here** and **Restore to here** | — | **Not saved: *code*** when the save was refused |
| **Show more rows (*n* hidden)** / **Load older records** | After 400 rows; a long conversation loads its older records on demand | Press → more | — | **Could not load older records** |
| Orphan rows | **Call outside the loaded log**: receipts whose tool call is not in the loaded log | Click → the inspector | — | |

DSH's **Inspect** on a tool call in Chat opens this tab on that call. **The conversation log
is not loaded: only LayerFS calls from saved receipts are shown.** appears for a session stored
in LayerFS but not loaded here.

### On a phone

![Trajectory on a phone: Filters and the folded Trajectory timeline header](img/conversation-phone.png)

The pane belongs to the turn list: **Filters** (a 44 px target) replaces the toolbar row and
shows the fold buttons, **Only LayerFS writes** and **Search** when pressed. The **Trajectory
timeline** header is the timeline's toggle at every width (chevron, name and counts); a phone
starts it folded. The choice is remembered for the session while the page stays open; on a
desktop the last one you made is also the default for later sessions.

### Inspector

![A tool call in the inspector, on its LayerFS tab](img/conversation-trajectory-inspector.png)

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Header (1) | Kind pill, **Turn *n* · Step *n* · *tool***; **×** (**Close details**) | × → closes | — | |
| Tabs (2) | Tool calls: **Summary** · **Payload** · **Result** · **LayerFS** · **Timing**. Messages: **Summary** · **Timing**. **SYSTEM**: **Summary** · **Payload** · **Timing**; **REQUEST**: **Summary** · **Payload** · **Tools** · **Timing** (both gain **Diff** when the prompt changed). A checkpoint: **Summary** · **Timing** (and **LayerFS** when its save was recorded) | Click, or ←/→ | — | |
| Body (3) | **Summary**: **Status**, **Call ID**, payload and result lines, **LayerFS calls**, **Versions**. **Payload**: the arguments. **Result**: the output. **LayerFS**: each call's CLI words, outcome, time, duration and versions. **Timing**: **Started**, **Ended**, **Duration** | — | `session.trajectory.record` for Payload and Result (no LayerFS call: the session log) | **Cut at 64 KiB.**, **No arguments**, **No output**, **This call made no LayerFS calls.**, **Could not read this record** with **Retry** |
| **Open in Logs** (4) | Beside a **Refused: *code*** or a non-zero **exit *n*** in the **LayerFS** tab | Press → the [Logs](logs.md) page, filtered to that call | — (opens Logs, which reads) | Only for a refused call or a failed exit |

### Fork from here and Restore to here

![A turn checkpoint selected: its version, Open in History, Fork from here and Restore to here](img/conversation-checkpoint.png)

A checkpoint row's inspector shows its **Message**, **Status**, **Branch** (by its short name as
History shows it, **Session ee46ee0**, on one line; the full name is the tip) and **Version**
(2, with **Open in History**, 3, which opens the History tab at that Commit, as the row's
version chip, 1, does), and two actions:

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| **Fork from here** (4) | On a finished turn's saved checkpoint (not the Start checkpoint) | Press → at once, a new conversation cut at this turn opens; its files start at this checkpoint (its first turn forks a session Branch from it). The source conversation is unchanged | `checkpoints.branch` (DSH forks the conversation; `branch fork` when the fork first runs) | **Not forked: *message*** |
| **Restore to here** (5) | On any saved checkpoint | Press → **Restore files to turn *n*?** (or **…to the start?**) | — until confirmed | |

![Restore files to turn 2?](img/conversation-restore.png)

*The session moves to a new Branch made at this checkpoint, and its next turns work from those
files. The conversation keeps every turn. Files from later turns stay on Session ee46ee0; a
"Saved before restore" checkpoint keeps them, so you can restore them again from there.*
**Cancel** · **Restore files** → **Files restored to turn *n*.** The Branch becomes
`dsh.<session>.r<n>` (the Files chip reads **This session’s branch · restore *n***). A fork that
has not run yet only moves its starting point: *This fork has not run yet: its files will start
at this checkpoint instead. Nothing is changed in LayerFS.*

| Modal | Opened by | What it does | LayerFS call | Undo |
|---|---|---|---|---|
| **Restore files to turn *n*?** | **Restore to here** | Saves the Workspace (**Saved before restore**), then forks a new session Branch at the checkpoint | `checkpoints.restore` → `workspace commit`, `branch fork` (writes) | Restore again from the **Saved before restore** checkpoint |

A conversation made by **Fork from here** (or the sidebar's **Fork**) shows the turns it
inherited, with **From**: *Inherited from the conversation this one was forked from* on their
checkpoints; **t5 fork: command line** on `tutorial/t5-site` is one.

## Files

![The Files tab on the session's Branch](img/conversation-files.png)

The same [file views](components.md#file-views) as the project page, opened on this session's
Branch. Only what differs here:

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Branch line (1) | **This session’s branch**; **This session’s branch · restore *n*** after a restore; **This session’s branch · resumed** when an archived conversation continues on its saved branch; **Session branch *name*** for another Branch | — | `session.state` (read): `workspace status --detail` while mounted, plus `project get`, `machine get`, `store get` | |
| Unsaved line (2) | **Workspace saved**, or ***n* unsaved in the workspace**: changes in the session's Workspace that no checkpoint has saved yet | — | same read; again on session events and every 10 s while visible | Hidden while the Workspace is not mounted |
| **Branch** picker (3) | **Session 10686ab** (a session Branch by its short id), **Saved *version*** under it | Pick → another Branch of the project | `branch list` (read) | |
| File views | Files as saved on the Branch: unsaved Workspace changes do not show until the next checkpoint | See [File views](components.md#file-views) | `file list`, `file read`, … (read) | |

A changed file clicked in a History Commit's file list opens here, at that Commit.

## History

![The History tab](img/conversation-history.png)

The same [history views](components.md#history-views) as the project page, opened on this
session's Branch: a summary (***n* Branches · *n* checkpoints · *n* Layers**), the legend
(**Layer on main**, **Checkpoint**, **Merge**, **Publish**, **Never reached main**), zoom,
**Compare**, the Branch count and **Refresh**. Here the session Branch (**Session 10686ab**)
carries the turn checkpoints, `try-toc` the side Branch the agent tried, `my-edit` the user's
own Branch, and **L2** the Layer the session published to `main`. A version chip in the
Trajectory opens this tab with that Commit selected, and a changed file clicked in a selected
Commit's file list opens in the **Files** tab at that Commit. LayerFS calls are those of the
history views (`branch list`, `commit list`, `commit diff`, read).

## Workspaces

![The Workspaces tab, numbered](img/conversation-sandbox.png)

The Workspaces tab answers "where is this project mounted right now, and what runs there". It
has the shape of a Sandbox page's Workspaces: a list on the left and, on the right, the chosen
Workspace in the same pane the [Sandbox page](sandbox.md) shows: type commands in its
terminal, see its changes and files, and commit, without leaving the conversation. The list
shows every Workspace of the project, whoever mounted it (here the guide's own `gj-edit` and
`gj-chat`, and another agent's `session-fork`).

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| **Workspaces** *n* (1) | How many Workspaces mount the project now; **Single** / **Split** when there are several | **Split** → up to 4 Workspaces side by side | `sandbox list --project` (read), then `sandbox get` for each Sandbox; **Loading earlier calls** while the transcript fills in | Read again when the conversation's calls move on, and every 15 s while shown |
| Place (2) | Where they are mounted: **This computer** (a host mount) first, then each Sandbox with its machine mark and state (**Ready**, **Stopped**, **Broken**…) | — | `GET /api/machines` for the machine marks | |
| Workspace row (3) | Its name, its Branch, ***n* changed**, **This chat** when this conversation's agents use it, a dot and ***agent* · *program*** while a command runs | Click → it opens on the right | — | |
| Workspace pane (4) | Name and Branch; ***n* changed**, **Commit** and **⋯** (**Copy path**, **Unmount…**); **Terminal**, **Changes** (with a count) and **Files**; **All** / **Agents** / **Mine** | **Commit** → commits its changes to its Branch; **Unmount…** → asks first, saying what would be lost | `workspace commit`, `workspace unmount` (writes) | Commit is off while the Sandbox can't be reached |
| Terminal (5) | The commands run in it since it was mounted, oldest at the top: who ran each (**Another conversation**, an agent, you), the time, the duration, **ok** / **exit *n***, the command and its output; **Type a command** at the foot | Type a command and press Enter → it runs in the Workspace folder | `workspace exec` (write) | **command not kept** / **No output** for calls whose words or output were not kept |
| **Mount a Workspace** (6) | **+** | Press → **Mount a Workspace**: where it runs (a Sandbox, or a new one), then the project's Branch, forked to a new Branch by default | `sandbox create` for a new Sandbox; `workspace mount` (write) | |

When nothing mounts the project: **Nothing mounts *project* now** with **Mount a Workspace**,
and **Earlier in this chat: *n* Workspaces (see Trajectory)** after a run whose agents
unmounted theirs.

## Stats

![The Stats tab](img/conversation-stats.png)

The project's storage, the same panel as the [project page's Stats tab](project.md#stats),
without its header: **From this project’s snapshots to packed bytes** (saved snapshots → new
unique → packed, with dedupe and compression ratios), **Share of *store*’s packed data** (with
**View Store usage**, which opens the Store page), **main, latest**, **Saves**, **Imported by
Init**, **Publications to main**, **Packed bytes over history** and **What each save added**.
It reads again when the session saves a checkpoint.

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Storage panel | See [Project › Stats](project.md#stats) | **View Store usage** → the Store page | `GET /api/projects/:id/storage` (read: `project get`, `project stats`, `store get`) | |

## In the sidebar

DSH's own Workspaces list leaves project sessions out (the plugin marks them as project-owned,
`session.place`, no LayerFS call); they are listed under their project in the sidebar's
LayerFS projects view:

![The sidebar's LayerFS projects view](img/conversation-marker.png)

1 the view toggle (**Show LayerFS projects** / **Show DSH workspaces**), 2 the project
(**Toggle conversations in t5-site**), 3 the session.

### Session row menu

![A session row's ⋯ menu](img/conversation-session-menu.png)

A session row's **⋯** (**More actions for *session***), or a right-click on the row, opens:
**Pin**, **Rename…** (1), **Fork** (2), **Copy session ID**, **Reveal scratch folder**, **Show
LayerFS calls** (3), **Archive…** (when it can be archived) and **Delete…** (4).
Double-clicking the row also renames it.

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| **Rename…** | **Rename conversation**: the title | **Rename** → DSH renames the conversation | — (DSH's session store) | **Rename** is off while the title is empty |
| **Fork** | | Press → at once, a new conversation cut at the last finished turn opens, its files starting at that checkpoint (as **Fork from here** on its checkpoint) | `checkpoints.branch` | *This conversation has no finished turn to fork yet* |
| **Show LayerFS calls** | | Press → [Logs](logs.md) filtered to this session and its subagents | `home log --by` (read) | |
| **Delete…** | | Press → **Delete *session*?** | — until confirmed | Not offered while the session runs |

![Delete t5 greet?](img/conversation-session-delete.png)

| Modal | Opened by | What it does | LayerFS call | Undo |
|---|---|---|---|---|
| **Delete *session*?** | **Delete…** | *The conversation and its checkpoints are deleted from this DSH. Its Branch and every Commit stay in LayerFS as the record. This cannot be undone.* **Cancel** · **Delete conversation** | `sessions.delete` (no LayerFS call: the Branch and Commits stay) | None in DSH; the files stay on the session Branch |

## Variants

- **DSH sessions** have none of these tabs: DSH's own Trajectory is back and the composer
  stays.
- **A subagent** of a project session shows the root session's project, Branch and
  Workspaces; its Trajectory is its own.
- **A forked conversation** starts with its source's turns, marked inherited, and its own
  session Branch from the first turn it runs.
- **A session stored in LayerFS but not loaded** (opened by id, or imported) has no live log:
  the Trajectory lists the LayerFS calls from its saved receipts, with the note above.

## States and signals

- **Not in a LayerFS project** · *This conversation works in a local folder…*: the tab is shown
  for a DSH session (split view). Nothing to do.
- **Could not read this session’s project** with **Retry**: `session.state` failed (the host
  or LayerFS did not answer).
- ***n* unsaved in the workspace**: the agent changed files that the next checkpoint will save;
  Files and History do not show them yet.
- **Refused: *code*** on a LayerFS call line: LayerFS refused it; the inspector's **LayerFS**
  tab shows the call, and **Open in Logs** there opens the [Logs](logs.md) page filtered to it.
  A `sandbox get … Refused: NotFound` just before a `sandbox create` is normal: the agent
  checked whether the Sandbox existed.
- **Not saved: *code*** on a checkpoint: the save was refused; the files stay in the
  Workspace.

## Where next

- [Logs](logs.md): every call this session made (its row menu's **Show LayerFS calls**, or a
  call's **Calls of this session**).
- [Project](project.md): the same files, history and storage outside the conversation.
- [Sandbox](sandbox.md): the Sandbox page and its Workspace pane.
- [Components](components.md): [file views](components.md#file-views),
  [history views](components.md#history-views).

## Source

`src/client/views/`: `index.tsx` (when the tabs show, the hidden composer), `TrajectoryView.tsx`,
`TrajectoryInspector.tsx` (Fork from here, Restore to here), `TrajectoryParts.tsx`,
`TrajectoryTimeline.tsx`, `trajectory-model.ts`, `stock-trajectory.ts`, `FileViews.tsx`
(Files, History, the session line), `SandboxView.tsx`, `model.ts`, `StatsView.tsx`,
`hooks.ts`, `locale.ts`. `src/client/projects/`: `ProjectList.tsx` (the sidebar's projects
view, Delete), `session-actions.tsx` (the row menu, Rename, Fork, Show LayerFS calls).
`src/client/session/index.tsx` (the row mark). Host: `src/host/sessions/index.ts`
(`session.place`, `session.state`, `session.trajectory`, `session.trajectory.record`,
`checkpoints.branch`, `checkpoints.restore`), `src/host/sessions/service.ts`.
