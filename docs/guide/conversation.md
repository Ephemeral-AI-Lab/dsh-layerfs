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
| 5 | Workspaces | What mounts the project now, on this computer or in a Sandbox, and the commands run in each Workspace |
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

The Workspaces tab (named Sandbox before records layout 4) answers "where is this project
mounted right now, and what runs there". It has the shape of the Machine page's Workspaces tab:
a list on the left, and on the right the chosen Workspace in the same pane the Sandbox page
shows: type commands in its terminal, see its changes and files, and commit, without leaving
the conversation. **+** mounts another Workspace of the project. There is no replay.

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| **Workspaces** *n* (1) | How many Workspaces mount the project now | — | `GET /api/projects/<key>/sandboxes` (read: `sandbox list --project`), then `sandbox get` for each Sandbox the list did not read | Read again when the conversation's calls move on, and every 15 s while the page is shown |
| Place (2) | Where they are mounted: **This computer** (**Host mount**, a direct mount on the host machine) first, then each Sandbox with its machine mark and machine; a state word only when it is not ready (**Broken**, **Stopped**…) | — | `GET /api/machines` for the machine marks | A Sandbox none of whose Workspaces mount the project is not listed |
| Workspace row (3) | Its name, a dot that pulses while a command runs there, its Branch, **This chat** when this conversation's agents use it, then who is running what (***agent* · *program***) or who ran commands there | Click → it opens on the right | — | **No commands yet**; the session's own Workspace reads **This session’s own Workspace: records checkpoints** |
| Workspace strip (4) | Name and Branch; **Terminal**, **Changes** (with a count) and **Files**; **All** / **Agents** / **Mine** once agents ran commands there | **Commit** → commits its changes to its Branch; ⋯ → **Copy path**, **Open on Sandbox page** / **Open on machine page**; **Close *name*** → unmounts it at once, discarding uncommitted changes | `workspace commit`, `workspace unmount --discard --force` (writes) | Commit and Close are off while the Sandbox can't be reached |
| Terminal (5) | The commands run in it since it was mounted, oldest at the top: the agents' (who ran each, the command as the agent typed it, its output) and the ones typed here; a running one at the bottom | Type a command and press Enter → it runs in the Workspace folder | `workspace exec` (write); the agents' commands from `logs.list` per agent and `session.trajectory` | **Run a command; its output appears here** before anything ran |
| **+** (6) | Mount a Workspace of this project | Press → **Mount a Workspace**: **Where it runs** (a Sandbox on the machine that holds the project's Store, or **New Sandbox…**; the chat's own Sandbox is not offered, as it closes with the chat), then the Mount form with the project fixed and the conversation's Branch chosen, forked to a new Branch | `sandbox create` for a new Sandbox; `workspace mount` (write) | **Waiting for *name* to start…** while a new Sandbox starts; the Sandbox chosen last for the project is chosen again |

When nothing mounts the project: **Nothing mounts *project* now** (Workspaces mounted from
this project, on this computer or in a Sandbox, appear here) with **Mount a Workspace**.

The same pane is the project page's Workspaces tab and a Sandbox page's: what you type in one
shows in the others.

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
