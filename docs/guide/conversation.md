# Conversation

> **Where:** a session that used a LayerFS project, e.g. **Handbook notes** (bound to `guide-notes/handbook` and `demo-starter/bookshelf`) · **Opens from:** DSH's session list, a project's **Sessions** tab, a Logs call's **Open session**, Jump to · **Source:** see the end

Every conversation is an ordinary DSH session. Once its own `"$DSH_LAYERFS_CLI"` (or SDK)
calls use a project, the session is bound to that project, and its header and tab row gain
LayerFS's parts: the project picker, a Trajectory that shows what every tool call did in
LayerFS (and lets you fork or restore at a checkpoint), the active project's Files and
History, the Workspaces the session's agents mounted, and the project's storage numbers. Come
here to follow or audit what an agent did to its projects.

The shots below use the guide's fixture session **Handbook notes**: seven turns whose bash
commands forked the task Branch `guide-notes` in `guide-notes/handbook` and wrote files there,
forked and wrote the same Branch name in `demo-starter/bookshelf`, mounted the task Branch on
this computer as Workspace `host:gn-notes`, ran a command there and committed it, made one
refused call (`sandbox get notes-box`, **NotFound**), and last wrote both projects in one turn,
`guide-notes/handbook` last (so it is the newest call).

![A session bound to two projects, on its Trajectory tab, numbered](img/conversation-overview.png)

| # | Component | What it is |
|---|---|---|
| 1 | Project picker | The active project and its place (**1/2**); the menu lists every project the session used, newest call first ([below](#project-picker)) |
| 2 | Trajectory | Each turn's messages and tool calls, the LayerFS calls each made (tagged with their project), the versions they saved and the turn checkpoints. Takes the place of DSH's own Trajectory tab |
| 3 | Files | The active project's files, on the Branch the session last wrote there ([File views](components.md#file-views)) |
| 4 | History | The active project's Branches and Commits, **By this session** on ([History views](components.md#history-views)) |
| 5 | Workspaces | Every Workspace the session's agents mounted, in any of its projects, and the commands run there |
| 6 | Stats | The active project's storage: snapshots to packed bytes, its share of the Store, saves |

**Chat** stays DSH's own; the **⋯** at the end of the row holds DSH's other views. The mode
label (**Standard mode**) before the picker is DSH's: any mode works, LayerFS adds none.

## Layout

The conversation header (title, DSH's mode label, the project picker, subagents), then the tab
row, then the tab's body. On the LayerFS tabs the message box steps aside: the composer is
hidden while Trajectory, Files, History, Workspaces or Stats is on screen, and comes back on
**Chat** with your draft intact. Approvals and questions still show.

The five LayerFS views fill the conversation pane; only **Chat** keeps a narrow reading
column, DSH's own. On a phone (640 px or less) DSH folds non-core conversation tabs into its
**⋯** menu, so each LayerFS view carries a one-line marker at the top (**Trajectory · this
session**, **Files · this session**…).

While a conversation opens from a LayerFS page (a Sessions row or **Open session**) a
centred **Opening the conversation…** status sits over the pane until the open lands or is
refused.

**When the tabs appear.** A session that never used LayerFS is stock DSH: Chat and DSH's own
Trajectory, no picker. The first call that uses a project (one LayerFS did not refuse) binds
it, and the picker and the tabs appear within one event. A subagent's calls bind its root
session, and a subagent's conversation shows its root's projects. The tabs leave again when
the conversation on screen is one that used no project. In a split view with one bound and
one unbound session, the unbound one's LayerFS tabs say **No LayerFS project used yet**. DSH
also hides the Trajectory tab while its **Show coding view** setting (Developer tools) is off.

## Project picker

![The project picker's menu](img/entry-picker.png)

One active project drives **Files**, **History** and **Stats**: switching it changes all three.
The default is the project of the session's newest call that is still there; your choice is
kept for the session and never follows later calls on its own. The menu lists the projects
newest call first, each with its colour dot (the colour of its tags in the Trajectory) and the
Branch the session last wrote there; a removed project is greyed with why (**Removed: this name
now names another project**, **Removed: the project no longer exists**) and can still be chosen
to read its history. **Open project page** opens the active project's [Project](project.md)
page. See [Entry points › Project picker](entry-points.md#project-picker) for every state.

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Picker | `<store>/<project>`, **1/2** | Choose a project → it is active on Files, History and Stats | `session.projects` (the bindings table, no LayerFS call) | **Could not read this session’s projects** with **Retry**; **Could not refresh this session’s projects.** keeps the last answer |

## Trajectory

![The Trajectory tab of Handbook notes, numbered](img/conversation-trajectory.png)

The Trajectory answers "what did each step do in LayerFS". It is DSH's Trajectory (turns,
records, a four-lane timeline, an inspector) with LayerFS added: under each tool call, the
LayerFS calls it made, in CLI words, each tagged with its project, with their outcome and the
versions they saved. One timeline holds every project the session used. The tab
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
| Project tag (9) | The call's project, `guide-notes/handbook`, with the colour dot it has in the [project picker](#project-picker) | Press → that project becomes active and the **Files** tab opens on it | — | only for a project the session is bound to |
| LayerFS call line (10) | `layerfs file write guide-notes/handbook guide-notes '<15 bytes>' … Committed`: the call, then its outcome (**Committed**, **Forked**, **created**, **mounted**, **exit 0**…). Arguments that carry content show as their size | Click → the inspector's **LayerFS** tab | — | **Refused: *code***, **Outcome unknown**, **exit *n*** in red when it failed |
| Version chip (11) | `+ 12ab332f4e9744`: **+** a new version, **=** saved unchanged, **→** points to an existing one | Click → the **History** tab at that Commit on its Branch | — (opens History, which reads) | Disabled when its Branch is not known |
| Checkpoint rows | **Turn checkpoint** or **Restore** (sessions from before binding by use may also show **Start checkpoint**, **Manual**, **Close**), its message (`dsh turn 2`), **Changes saved: *n***, the version. A turn records a checkpoint only when it wrote a Branch, with one entry per Branch written | Click → the inspector, with **Fork from here** and **Restore to here** per entry | — | **Not saved: *code*** when the save was refused |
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

A checkpoint row's inspector shows its **Message**, **Status**, **Branch** and **Version** (the
version chip, with **Open in History**, which opens the History tab at that Commit), and its
actions. A turn records one checkpoint with one entry per Branch it wrote; a turn that wrote
two Branches (in one project or two) offers one pair of buttons per entry, named by its
project and Branch (**Fork guide-notes/handbook · guide-notes from here**, **Restore … to
here**).

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| **Fork from here** (1) | On a finished turn's saved checkpoint | Press → at once, a new conversation cut at this turn opens, bound to the same projects; its files start at this checkpoint, on `<branch>.r<n>` forked from the entry's head. The source conversation is unchanged | `checkpoints.branch` (DSH forks the conversation; `branch fork`) | **Not forked: *message*** |
| **Restore to here** (2) | On any saved checkpoint | Press → **Restore files to turn *n*?** (**Restore *entry* to turn *n*?** when the turn wrote several Branches) | — until confirmed | refused while a turn runs: stop it first |

![Restore files to turn 7?](img/conversation-restore.png)

**Cancel** · **Restore files** → **Files restored to turn *n*.** A restore forks a new Branch
`<branch>.r<n>` (the next free number) at the entry's head and binds it to the session; it never
moves or overwrites the original Branch, so later turns' files stay there. The new Branch's
name goes into the agent's context before its next turn, and Files and History open on it. A
restore is recorded as a **Restore** checkpoint. A checkpoint whose project was removed, or
whose name now names another project, cannot be restored (**NotFound**,
**ProjectIdentityChanged**); the conversation keeps its history.

| Modal | Opened by | What it does | LayerFS call | Undo |
|---|---|---|---|---|
| **Restore files to turn *n*?** | **Restore to here** | Forks `<branch>.r<n>` at the checkpoint for each entry restored | `checkpoints.restore` → `branch fork` (write) | Restore again from a later checkpoint; the original Branch is untouched |

A conversation made by **Fork from here**, or by DSH's **Fork session**, shows the turns it
inherited, with **From**: *Inherited from the conversation this one was forked from* on their
checkpoints.

## Files

![The Files tab of guide-notes/handbook on the session's Branch](img/conversation-files.png)

The same [file views](components.md#file-views) as the project page, for the active project,
opened on the Branch the session last wrote there (its newest written Branch, else `main`).
Only what differs here:

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| **Branch** picker (1) | The session's Branch (`guide-notes`), **Saved *version*** under it | Pick → another Branch of the project | `branch list` (read) | |
| File views | Files as committed on the Branch | See [File views](components.md#file-views) | `file list`, `file read`, … (read) | |

A changed file clicked in a History Commit's file list opens here, at that Commit. A new task
Branch or a restore reopens the tab on it.

## History

![The History tab, By this session on](img/conversation-history.png)

The same [history views](components.md#history-views) as the project page, for the active
project, opened on the session's Branch: a summary (***n* Branches · *n* checkpoints · *n*
Layers**), the legend (**Layer on main**, **Checkpoint**, **Merge**, **Publish**, **Never
reached main**), zoom, **Compare**, the Branch count and **Refresh**. **By this session** is on
by default: only the Branches the session wrote, or holding a Commit by one of its callers
(its agent and subagents), are drawn; press it to see every Branch. A version chip in the
Trajectory opens this tab with that Commit selected, and a changed file clicked in a selected
Commit's file list opens in the **Files** tab at that Commit. LayerFS calls are those of the
history views (`branch list`, `commit list`, `commit diff`, read).

## Workspaces

![The Workspaces tab](img/conversation-sandbox.png)

The Workspaces tab answers "where did this session's agents mount, and what runs there". It
lists every Workspace the session's callers mounted (and those mounted from this tab), in any of
its projects, grouped by Sandbox; on the right, the chosen Workspace. It is the machine page's
[Workspaces tab](sandbox.md#workspaces) in the same design, list and pane alike: type commands in its
terminal, see its changes and files, and commit, without leaving the conversation.

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| **Workspaces** *n* | How many Workspaces the session has mounted now; **Single** / **Split** when there are several | **Split** → up to 4 Workspaces side by side | `sandbox list`, `sandbox get` (read); **Loading earlier calls** while the transcript fills in | Read again when the conversation's calls move on, and every 15 s while shown |
| Place | Where they are mounted: **This computer** (a host mount) first, then each Sandbox with its square (its state a dot on it, the word when it is not ready: **Stopped**, **Broken**…), its name and its machine in grey | Its chevron folds it | `sandbox get` (read) | |
| Workspace row | Its name, its project (when the session has several), **↗** when its Branch moved since the mount, its uncommitted changes as an amber number, a dot and ***agent* · *program*** while a command runs | Click → it opens on the right; hover → its card (Project, Branch, Commit, Changes, Mounted, Commands) | `workspace status` (read, in the background) for a count not yet known | |
| Workspace pane | Name and Branch; ***n* changed**, **Commit** and **⋯** (**Copy path**, **Unmount…**); **Terminal**, **Changes** (with a count) and **Files**; **All** / **Agents** / **Mine** | **Commit** → commits its changes to its Branch; **Unmount…** → asks first, saying what would be lost | `workspace commit`, `workspace unmount` (writes) | Commit is off while the Sandbox can't be reached |
| Terminal | The commands run in it since it was mounted, oldest at the top: who ran each, the time, the duration, **ok** / **exit *n***, the command and its output; **Type a command** at the foot | Type a command and press Enter → it runs in the Workspace folder | `workspace exec` (write) | **command not kept** / **No output** for calls whose words or output were not kept |
| **Mount a Workspace** | **+** | Press → **Mount a Workspace** for the active project: where it runs (a Sandbox, or a new one), then the project's Branch, forked to a new Branch by default. The Workspace is this conversation's: LayerFS records the conversation as its caller (`host.mount` in the Trajectory), and the agent's prompt names it under **Your LayerFS Workspaces**. A machine's or project's page mounts as the app instead, for no agent | `sandbox create` for a new Sandbox; `workspace mount` (write) | |

When nothing is mounted, the list reads **Nothing mounted yet** and the right side
**This conversation has no Workspace mounted now** with **Mount a Workspace**, and **Earlier in this chat: *n* Workspaces (see Trajectory)** after a run whose
agents unmounted theirs. The fixture session mounted one, `host:gn-notes`, on this computer; its terminal shows the
command the agent ran there and the refused call after it (**exit 125**).
Every Workspace of a project, whoever mounted it, is on the [project page's Workspaces
tab](project.md#workspaces).

## Stats

![The Stats tab](img/conversation-stats.png)

The active project's storage, the same panel as the [project page's Stats tab](project.md#stats),
untitled (the picker names the project): the funnel **Saved snapshots** → **New unique** →
**Packed** (with dedupe and compression ratios), **Share of *store*’s packed data** (with
**View Store usage**, which opens the Store page), **main, latest**, **Saves**, **Imported by
Init**, **Publications to main**, **Packed bytes over history** and **What each save added**.
It reads again when the session writes the project.

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Storage panel | See [Project › Stats](project.md#stats) | **View Store usage** → the Store page | `GET /api/projects/:id/storage` (read: `project get`, `store get`), `GET /api/projects/:id/stats?branch=main` (read: `branch get`, `project stats`, once per Commit) | |

## In DSH's session list

A bound session is listed in DSH's Workspaces list like any other, under the workspace it was
opened in, with DSH's own row menu (**Pin session**, **Rename**, **Fork session**, **Copy
Session ID**, **Show in Finder**, **Archive session**); LayerFS adds no mark and no menu item.
DSH's **Fork session** starts bound to its source's projects. Deleting a session (DSH's own
delete) removes its rows from the bindings table: it leaves its projects' Sessions tabs, and
its projects and Branches stay in LayerFS as the record. The sessions that used a project are
listed on its [Sessions tab](project.md#sessions). To see a session's LayerFS calls, use a
call's **Calls of this session** in [Logs](logs.md), or **Open in Logs** in the inspector.

## Variants

- **A session that used no project** has none of these parts: DSH's own Trajectory is back and
  the composer stays.
- **A session bound to several projects** shows **1/*n*** in the picker; Files, History and
  Stats show one project at a time, the Trajectory and Workspaces every project at once.
- **A subagent** binds its root session: its conversation shows the root's projects; its
  Trajectory is its own.
- **A forked conversation** starts with its source's turns, marked inherited, bound to its
  source's projects, and writes its own Branches from its first call.
- **A removed or re-made project** stays in the picker, greyed; the new project of that name
  does not list this session, and a call on it adds a new row.
- **A session from before binding by use** (an old project session) is bound to its project
  on its `dsh.<session>` Branch, shown as **Session *id***, with its checkpoints converted.
- **A session stored in LayerFS but not loaded** (opened by id, or imported) has no live log:
  the Trajectory lists the LayerFS calls from its saved receipts, with the note above.

## States and signals

- **No LayerFS project used yet** · *This conversation has not used a LayerFS project…*: the
  tab is shown for a session with no binding (split view). Nothing to do.
- **Could not read this session’s projects** with **Retry**: `session.projects` failed (the
  host did not answer). With an earlier answer on screen: **Could not refresh this session’s
  projects.** with **Retry**.
- **A greyed project** in the picker: removed or unreachable; its reason is in the menu.
- **Refused: *code*** on a LayerFS call line: LayerFS refused it; the inspector's **LayerFS**
  tab shows the call, and **Open in Logs** there opens the [Logs](logs.md) page filtered to it.
  A refused call binds nothing.
- **Not saved: *code*** on a checkpoint: the save was refused.

## Where next

- [Logs](logs.md): every call this session made (a call's **Calls of this session**).
- [Project](project.md): the same files, history and storage outside the conversation, and
  every session that used the project (**Open project page** in the picker).
- [Sandbox](sandbox.md): the Sandbox page and its Workspace pane.
- [Components](components.md): [file views](components.md#file-views),
  [history views](components.md#history-views).

## Source

`src/client/views/`: `index.tsx` (when the tabs and the picker show, the hidden composer),
`ProjectPicker.tsx`, `session-projects.ts` (the session's projects, the active one),
`project-marks.tsx` (project tags), `TrajectoryView.tsx`, `TrajectoryInspector.tsx` (Fork from
here, Restore to here), `TrajectoryParts.tsx`, `TrajectoryTimeline.tsx`, `trajectory-model.ts`,
`stock-trajectory.ts`, `FileViews.tsx` (Files, History), `SandboxView.tsx`, `model.ts`,
`StatsView.tsx`, `hooks.ts`, `locale.ts`. Host: `src/host/sessions/index.ts`
(`session.projects`, `session.state`, `session.trajectory`, `session.trajectory.record`,
`checkpoints.branch`, `checkpoints.restore`), `src/host/sessions/bindings.ts`,
`src/host/sessions/service.ts`.
