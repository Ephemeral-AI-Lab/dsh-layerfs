# Conversation

> **Where:** a project session's conversation, e.g. **Fake session** in `handbook` · **Opens from:** the sidebar's LayerFS projects list (`Workspaces ›` LayerFS view `› handbook › Fake session`), Home's project rows, a Logs row's session name, **Open session** on a call · **Source:** see the end

A project session is a DSH conversation whose files live in a LayerFS project. While one is
on screen, its tab row gains LayerFS's tabs: a Trajectory that shows what every tool call did
in LayerFS, the project's Files and History on the session's Branch, a live map of the
Sandbox it runs in, and the project's storage numbers. Come here to follow or audit what an
agent did to the project.

![A project session on its Trajectory tab, numbered](img/conversation-overview.png)

| # | Component | What it is |
|---|---|---|
| 1 | **LayerFS** label | The session's agent preset (DSH's own header label). Its tip: *LayerFS project sessions: everything through bash and the LayerFS CLI ($DSH_LAYERFS_CLI)…* |
| 2 | Trajectory | Each turn's messages and tool calls, the LayerFS calls each made and the versions they saved. Takes the place of DSH's own Trajectory tab |
| 3 | Files | The project's files on this session's Branch ([File views](components.md#file-views)) |
| 4 | History | The project's Branches and Commits, opened on this session's Branch ([History views](components.md#history-views)) |
| 5 | Workspaces | A map of the agents, the Branches and the Workspaces with the Sandboxes they sit in, replaying every LayerFS call |
| 6 | Stats | The project's storage: snapshots to packed bytes, its share of the Store, saves |

**Chat** stays DSH's own; the **⋯** at the end of the row holds DSH's other views.

## Layout

The conversation header (title and the **LayerFS** preset label), then the tab row, then the
tab's body. On a project session's LayerFS tabs
the message box steps aside: the composer is hidden while Trajectory, Files, History, Workspaces
or Stats is on screen, and comes back on **Chat** with your draft intact. Approvals and questions still show.

The five LayerFS views fill the conversation pane; only **Chat** keeps a narrow reading
column, DSH's own. Files, History, Stats and Trajectory stop at 1600 px on an ultrawide
window; the Workspaces map has no cap. On a phone (640 px or less) DSH folds non-core
conversation tabs into its **⋯** menu, so each LayerFS view carries a one-line marker at
the top: **Trajectory · this session**, **Files · this session**, **History · this
session**, **Workspaces · this session** or **Stats · this session**. Chat carries none: it
is DSH's.

While a conversation opens — from the sidebar, a Home project row, a Logs row's session
name or **Open session** — a centred **Opening the conversation…** status sits over the
conversation pane. It is a status pill, not a backdrop: no dimming layer, no click
target, and it goes as soon as the open lands or is refused.

**When the tabs appear.** The tabs are added only while a project session (or one of its
subagents) is on screen, and removed when you switch to a DSH session, which gets DSH's
Chat and stock Trajectory back. Each conversation header asks the host whether its session
has a LayerFS project (`session.place`, no LayerFS call), and the tabs follow a moment later,
so switching conversations does not flicker the Trajectory tab. In a split view with one
project session and one DSH session, the tabs show for both; the DSH one's LayerFS tabs say
**Not in a LayerFS project**; its Trajectory is the LayerFS audit view (DSH's
token usage, prompt diffs and live tool output are not shown), and the DSH pane keeps
its composer while one of those tabs is open. The five tabs and the audit Trajectory are
the known deviation from a plain DSH session; close the project conversation to get
stock DSH back.

DSH also hides the Trajectory tab entirely while its **Show coding view** setting
(Developer tools) is off: stock DSH and LayerFS alike. Chat and the other LayerFS
tabs stay, and turning the setting back on brings the Trajectory back.

## Trajectory

![The Trajectory tab with the turn before the first opened, numbered](img/conversation-trajectory.png)

The Trajectory answers "what did each step do in LayerFS". It is DSH's Trajectory (turns,
records, a four-lane timeline, an inspector) with LayerFS added: under each tool call, the
LayerFS calls it made, in CLI words, with their outcome and the versions they saved. The tab
reads the conversation's own log and its LayerFS annotations, so it makes no LayerFS call;
it reads again on the session's LayerFS events (at most once a second) and every 3 s while
the session runs.

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| ⊟ **Turns** (1) | Folds every turn, or unfolds them (⊞). By default the last 3 turns are open | Press → all turns fold / unfold | — (view state) | Disabled when no turn is shown |
| ⊟ **LayerFS calls** (2) | Folds the LayerFS call lines under every tool call (⊞ unfolds) | Press → **Collapse LayerFS calls** / **Expand LayerFS calls** for all | — | Only for project sessions. Disabled when no shown tool call has a LayerFS call line |
| **Only LayerFS writes** (3) | A filter | On → only tool calls whose LayerFS calls wrote something (or saved a version) stay | — | Only for project sessions. **Nothing matches the filter** when none did. On a phone it is inside **Filters** |
| Counts (4) | **Versions created: *n* · by tool calls: *m* · Total *duration***, in the **Trajectory timeline** header | — | `session.trajectory` (no LayerFS call: the session log and its annotations) | In the fixture every version came from a turn checkpoint, so **by tool calls: 0**. The header shows these numbers at every width, folded or open |
| **Search** (5) | Filters records by their text | Type → matching records, with their turns open and context messages shown in place | — | |
| Timeline (6) | Four lanes: **Input**, **Model**, **Tools**, **LayerFS**, over the conversation's time (a filter or a search removes marks but keeps this axis and **Total**). The **LayerFS** lane ticks every checkpoint the session has, including turns this page has not loaded | Click a mark → that record is selected, its turn opens, filters that hide it are lifted, and the table scrolls to it. A checkpoint tick whose turn is loaded selects that row; one whose turn is not loaded opens the **History** tab at that commit. Press the header → fold / unfold the lanes | — | **No timing data**; *label* **(and *n* more nearby)** on crowded marks. Folds at every width; a first page with one turn or none starts folded, and a phone starts it folded |
| **By DSH** (7) | A **LAYERFS** row per turn for the calls DSH itself made (the Sandbox create, the Workspace mount, a save). Writes and refusals are listed; reads are counted | Click → the inspector lists them | — | **Reads not shown: *n***. A refusal here (`sandbox get … Refused: NotFound` before the first create) is normal |
| Turn header (8) | **Turn *n*** · start time · duration; **Before the first turn** for what came before | Click → fold / unfold that turn | — | |
| **Context messages: *n*** (9) | Messages DSH added to the turn (instructions, reminders) | Click → show them (**Hide context messages** folds them again) | — | |
| Record rows | A kind pill (**USER**, **ASSISTANT**, **TOOL**, **CHECKPOINT**, **LAYERFS**), the text, a time or duration. A tool call reads `name summary → result`; an assistant step that only called tools reads **Tool calls only**, with **Thought** or **Interrupted** badges | Click → the inspector opens on it | — | **Running…** while a tool runs |
| LayerFS call count (10) | The number of LayerFS calls the tool call made, tinted when one wrote | — | — | |
| LayerFS call line (11) | `layerfs workspace exec dsh-…:main '<92 bytes>' --stream` · **exit 0**, and its versions. Arguments that carry content show as their size | Chevron at the row's left → fold / unfold. Click the line → the inspector's LayerFS tab | — | **Refused: *code***, **Outcome unknown**, **exit *n*** in red when it failed |
| Version chip (12) | `+ 127a92356fc83f`: **+** a new version, **=** saved unchanged, **→** points to an existing one (dashed) | Click → the **History** tab at that Commit on its Branch | — (opens History, which reads) | Disabled when its Branch is not known |
| Checkpoint rows | **Turn checkpoint** / **Start checkpoint** / **Manual** / **Restore** / **Close**, its message (`dsh turn 1`), **Changes saved: *n*** or **Unchanged** | Click → the inspector; its tick on the timeline selects it (an unloaded turn's tick opens History) | — | **Not saved: *code*** when the save was refused |
| **Show more rows (*n* hidden)** | After 400 rows | Press → 400 more | — | |
| Orphan rows | **Call outside the loaded log** and the call id: receipts whose tool call is not in the loaded log | Click → the inspector | — | |

DSH's **Inspect** on a tool call in Chat opens this tab on that call (the row is selected,
its turn opened and filters lifted). **The conversation log is not loaded: only LayerFS calls
from saved receipts are shown.** appears for a session stored in LayerFS but not loaded here.

### On a phone

The pane belongs to the turn list: the filters fold away, the timeline starts folded, and
the turns fill what is left.

- **Filters**, a 44 px target, replaces the toolbar row. Press it to show the fold buttons,
  **Only LayerFS writes** and **Search**; press it again to put them away.
- The **Trajectory timeline** header is the timeline's toggle at every width: chevron, name,
  and the counts (versions, by tool calls, total). A phone starts it folded, showing only
  that header; press it to unfold the four lanes, press it again to fold them. The choice is
  remembered for the session while the page stays open; on a desktop the last one you made
  is also the default for later sessions (kept in this browser's localStorage). Without a
  choice, a first page with one turn or none starts folded and a longer first page starts open.
- Every checkpoint is a tick on the **LayerFS** lane, including those whose turns are not
  loaded yet (the base checkpoint included), so the lane is the session's whole save
  history, not just the page's. A tick whose turn is loaded selects that checkpoint row; a
  tick whose turn is not loaded opens the **History** tab at its commit (when its Branch
  is known), exactly as a version chip does. The tick is a thin mark, not a 44 px button:
  neighbouring checkpoints can be a few pixels apart, and a larger target would open the
  wrong one.

![Trajectory on a phone: Filters and the folded Trajectory timeline header](img/conversation-phone.png)

### Inspector

![A tool call in the inspector, on its LayerFS tab](img/conversation-trajectory-inspector.png)

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Header (1) | Kind pill, **Turn *n* · Step *n* · *tool***; **×** (**Close details**) | × → closes | — | |
| Tabs (2) | Tool calls: **Summary** · **Payload** · **Result** · **LayerFS** · **Timing**. Messages: **Summary** · **Timing**. A checkpoint with a save: **Summary** · **LayerFS** · **Timing** | Click, or ←/→ | — | |
| Body (3) | **Summary**: **Status**, **Call ID**, payload and result lines, **LayerFS calls** (count), **Versions**. **Payload**: the arguments. **Result**: the output. **LayerFS**: each call's CLI words, outcome, time, duration and versions. **Timing**: **Started**, **Ended**, **Duration** | — | `session.trajectory.record` for Payload and Result (no LayerFS call: the session log) | **Cut at 64 KiB.**, **No arguments**, **No output**, **This call made no LayerFS calls.**, **Could not read this record** with **Retry** |
| **Open in Logs** | A refused or failed LayerFS call in the **LayerFS** tab: beside its **Refused: *code*** or non-zero **exit *n*** outcome | Press → the [Logs](logs.md) page, filtered to that call | — (opens Logs, which reads) | Only for a refused call or a failed exit |

![A turn checkpoint selected: its save, the version it made and Open in History](img/conversation-checkpoint.png)

A checkpoint row (1) opens its save on the **LayerFS** tab (2): the `workspace commit` the
host ran at the end of the turn, **Committed**, and the version (3) with its Branch.
**Open in History** (4), or the version chip, opens the History tab at that Commit.

## Files

![The Files tab on the session's Branch](img/conversation-files.png)

The same [file views](components.md#file-views) as the project page, opened on this session's
Branch (the Branch picker reads **This session's branch**). Only what differs here:

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Branch chip (1) | **This session’s branch** with a dot (green while the session's Workspace is mounted); **This session’s branch · restore *n*** after a restore; **This session’s branch · resumed** when an archived conversation continues on its saved branch; **Session branch *name*** for another Branch | — | `session.state` (read): `workspace status --detail` while mounted, plus `project get`, `machine get`, `store get` to see that the project can run | |
| Unsaved line (2) | **Workspace saved**, or ***n* unsaved in the workspace**: changes in the Workspace that no checkpoint has saved yet | — | same read (the Workspace's overlay count); reread on session events and every 10 s while visible | Hidden while the Workspace is not mounted |
| File views | Files as saved on the Branch: unsaved Workspace changes do not show until the next checkpoint | See [File views](components.md#file-views) | `file list`, `file read`, … (read) | |

A changed file clicked in a History Commit's file list opens here, at that Commit.

## History

![The History tab](img/conversation-history.png)

The same [history views](components.md#history-views) as the project page, opened on this
session's Branch. Differences: a version chip in the Trajectory opens this tab with that
Commit selected (and so does the timeline tick of a checkpoint whose turn is not loaded),
and a changed file clicked in a selected Commit's file list opens in the **Files** tab at
that Commit.
LayerFS calls are those of the history views (`branch list`, `commit list`, `commit diff`,
read).

## Workspaces

![The Workspaces tab, numbered](img/conversation-sandbox.png)

The Workspaces tab (named Sandbox before records layout 4) answers "who called LayerFS, on which Branch and in which Sandbox, and what
came back". Agents are on the left, the LayerFS hub with the project's Branches in the middle,
Sandboxes and their Workspaces on the right. Every call travels agent → hub → Branch (→
Workspace), lands with a ripple and returns green (**Result**) or red (**Refused**). The map
replays the conversation's calls from the call log in steps, not time: one step per call (calls from
different agents that overlapped share a step, one agent's run of reads folds into one), every
step the same length, so a ten-minute build or an hour of idle time does not hold the replay.

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Facts (1) | ***n* agent · *n* branch · *n* Workspace** (the Workspaces on the map at the playhead) | — | — | **active in the 5 min before the playhead, of *n*** when Branches are hidden |
| **This chat** filter | Only with subagents: keep this conversation's own agent | Toggle | — | |
| **Play** / **Pause** / **Play again** (2) | Replays the calls step by step | Press → plays or pauses | — | Disabled when there are no calls |
| Replay (3) | ↻ | Press → back to the start and play | — | |
| Speed (4) | **1×** · **2×** · **4×** · **8×** (steps per 1.2 s) | Pick | — | |
| **Live** (5) | Follows new calls as they happen, each appended as a step | Press → jumps to now and plays live | — | The dot pulses while live; more than 3 steps behind, it plays faster to catch up |
| Agents (6) | Each agent (a whale, one colour each) with its state (**Idle**, **Working**, **Calling**, **Done**…), its last call and turn; grouped under its conversation, **This chat** marks this one | Hover or click → follow it: other nodes dim and Activity lists its calls | `logs.list` per agent (read: `home log --tag dsh:<session>:`, 1000 lines a page, older pages in the background) | ***n* more subagents without LayerFS calls** |
| LayerFS hub (7) | **LayerFS**, the project and its Branch count | Click → all calls | — | Busy ring while a call runs |
| Branch pill (8) | A Branch (`dsh.ef…`), **This chat** for the session's own, and its save count | Hover or click → follow it | — | Dashed while not created yet |
| Sandbox card (9) | Under **Workspaces** *n* (the column's head: the Workspaces on the map at the playhead, **No Workspaces yet** when none). Machine mark, name, Workspaces used (**1/16**), state (**Active**, **Stopped**…), its Workspaces; the session's own Workspace reads ***name* this session** | Click → follow it. Click an agent-mounted Workspace → **Workspace terminal**: what ran there, with output | `GET /api/machines` (read: `home get`, `machine list`, `machine get`, `sandbox list`, `store list`) for the machine marks; the terminal: `session.trajectory`, `logs.output` (no LayerFS call) | **Not created yet**, **Not mounted**, ***name* closed · History kept** |
| Playback (10) | **Live** / **Playing** / **Paused**, ‹ ›, the step strip (one equal cell per step and agent: a paler run while a long call stays open, red for a refused call, a pale cell for folded reads), its marks (**turn *n***, ◆ a checkpoint, ***n* min idle** for a real gap over a minute, ***n* reads**), the scrub bar, **Step 12 / 48** with the step's real clock time and the gap since the step before | Drag → that step. ‹ › or ← / → (with the map or the bar focused) → the step before / after, paused. Hover the strip → that step's real time and gap | — | |
| **Activity** (11) | The newest 50 calls (real clock time, method, target, agent and turn; a run of folded reads is one row, ***n* reads**) | Click the header → fold / unfold (remembered). Click a call → its detail (below). Hover → highlights it on the map | — | **Hover or select a node or call to follow it**, **Following *name***, **No LayerFS calls from this conversation yet** |

![A call's detail under Activity](img/conversation-sandbox-call.png)

A call's detail shows the agent and turn, its real start → end clock time, duration, outcome and
the CLI words (for folded reads, one line per read with its time, duration and outcome), then what it printed: `logs.output` (no LayerFS call: the outputs DSH keeps
for calls it made). **No output was kept for this call.** when none is kept; **×** clears
the selection.

## Stats

![The Stats tab](img/conversation-stats.png)

The project's storage, the same panel as the [project page's Stats tab](project.md#stats),
without its header: **From this project’s snapshots to packed bytes** (saved snapshots → new
unique → packed, with dedupe and compression ratios, **Replay**), **Share of Store
*store*** (with **View Store usage**, which opens the Store page), **main, latest**,
**Saves**, **Publications to main**, **Packed bytes over history** and **What each save
added**. It reads again when the session saves a checkpoint.

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Storage panel | See [Project › Stats](project.md#stats) | **View Store usage** → the Store page | `GET /api/projects/:id/storage` (read: `project get`, `project stats`, `store get`) | |

## Variants

- **DSH sessions** have none of these tabs: DSH's own Trajectory is back and the composer
  stays.
- **A subagent** of a project session shows the root session's project, Branch and
  Sandbox; its Trajectory is its own.
- **A session stored in LayerFS but not loaded** (opened by id, or imported) has no live
  log: the Trajectory lists the LayerFS calls from its saved receipts, with the note above.
- **The project-session mark.** In DSH's Workspaces list, a project session's row is taken
  out (the plugin marks it as project-owned, `session.place`, no LayerFS call); the session
  is listed instead under its project in the sidebar's LayerFS projects view:

  ![The sidebar's LayerFS projects view](img/conversation-marker.png)

  1 the view toggle (**Show LayerFS projects** / **Show DSH workspaces**), 2 the project
  (**Toggle conversations in handbook**), 3 the session.

## States and signals

- **Not in a LayerFS project** · *This conversation works in a local folder…*: the tab is
  shown for a DSH session (split view). Nothing to do.
- **Could not read this session’s project** with **Retry**: `session.state` failed (the host
  or LayerFS did not answer).
- ***n* unsaved in the workspace** (amber): the agent changed files that the next checkpoint
  will save; Files and History do not show them yet.
- **Refused: *code*** on a LayerFS call line: LayerFS refused it; the line's chevron and the
  inspector's LayerFS tab show the call. **Open in Logs** there opens the [Logs](logs.md) page
  filtered to that call; a call that ended with a non-zero `exit *n*` gets the same button.
- **Not saved: *code*** on a checkpoint: the save was refused; the files stay in the
  Workspace.

## Where next

- [Logs](logs.md): every call this session made, tagged with its turn and checkpoint (a
  Logs row's session name opens this conversation).
- [Project](project.md): the same files, history and storage outside the conversation.
- [Sandbox](sandbox.md): the Sandbox page of the session's `dsh-…` Sandbox.
- [Components](components.md): [file views](components.md#file-views),
  [history views](components.md#history-views).

## Source

`src/client/views/`: `index.tsx` (when the tabs show, the hidden composer), `TrajectoryView.tsx`,
`TrajectoryInspector.tsx`, `TrajectoryParts.tsx`, `TrajectoryTimeline.tsx`,
`trajectory-model.ts`, `stock-trajectory.ts`, `FileViews.tsx` (Files, History, the session
line), `SandboxView.tsx`, `WorkspaceTerminal.tsx`, `model.ts`, `StatsView.tsx`, `hooks.ts`,
`locale.ts`. `src/client/session/index.tsx`
(the row mark). Host: `src/host/sessions/index.ts` (`session.place`, `session.state`,
`session.trajectory`, `session.trajectory.record`, `session.annotations`),
`src/host/sessions/service.ts` (`view`), `src/host/logs/index.ts` (`logs.list`,
`logs.output`).
