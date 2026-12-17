# Conversation views: Trajectory, Files, History, Workspaces, Stats

Status: implemented with DSH's public `conversation.view` slot; no DSH change.

Decisions that shape this page — the split view's DSH-side deviation, the
custom Trajectory with its owed parity, and the brand inks — are recorded in
`docs/specs/refinement-decisions.md`.

A project session's conversation gets five LayerFS tabs beside DSH's Chat:

```text
Chat · Trajectory · Files · History · Workspaces · Stats
 DSH     dsh-layerfs
```

Chat (order 0) is stock DSH. The plugin registers the other five entries:
Trajectory under DSH's own id (`trajectory`, order 10) one priority rank lower,
so the slot renders the plugin's view; while LayerFS mode is on it also
suspends DSH's stock Trajectory entry
(`@deepseek-ai/dsh-client-ui-trajectory`) through the cordis Loader and
re-enables it on the way out (`stock-trajectory.ts`). If that suspension fails,
the plugin takes its own Trajectory entry back, so one tab remains (the stock
one) and the other four tabs stay. DSH hides any entry with id `trajectory`
while Developer tools is off, so the stock and the plugin's Trajectory are both
hidden then. The plugin's call log stays a Center page
(`docs/specs/layerfs-logs.md`) and gets no tab.

## 1. Seam

`conversation.view` is a session-scoped list slot owned by
`client-ui-conversation`. Each entry registers `{ id, order, label }`; the
header renders the entries as one tab row (with a More menu when space runs
out) and the body renders only the selected entry, inside the resident
scrollport above the composer. DSH's experimental Stats view uses the same
slot (id `stats`, order 40); the LayerFS Stats tab has its own id, so both can
show.

| Tab | id | order |
| --- | --- | --- |
| Trajectory | `trajectory` | 10 (priority -1; the stock entry of the same id is suspended) |
| Files | `layerfs-files` | 20 |
| History | `layerfs-history` | 30 |
| Workspaces | `layerfs-sandbox` | 50 |
| Stats | `layerfs-stats` | 60 |

Each entry receives the owner props `openView(view, focus)`, `viewRequest` and
`completeViewRequest`. On DSH 0.3 a focus is a JSON value tagged by `kind`,
and DSH drops `openView` unless the target's Conversation target
(`uiConversation.views.register`) lists that kind in `accepts`
(`src/client/views/focus.ts`):

| Kind | Fields | Accepted by |
| --- | --- | --- |
| `layerfs-file` | `project?`, `branch?`, `path?`, `commit?` | Files |
| `layerfs-commit` | `project?`, `branch`, `commit` | History |
| `tool-call` (DSH) | `callId` | Trajectory |
| `request` (DSH) | `turn`, `step` | Trajectory |

Files and History register a Conversation target (no event definitions feed
it) beside their tab, and remove it with the tab. The target reads
`viewRequest` once, acknowledges it, and ignores a focus of another kind.

A project session's LayerFS tabs have no chat composer. Once `session.state`
confirms a project binding, a mounted tab registers a `conversation.composer`
chain entry (priority 100, selected only for its session) that renders nothing;
while that read is loading or failed, none is registered, so the composer stays.
A chain elects in ascending priority, so the takeovers it must yield to are
tried first — approval (1), user questions (0), the subagent read-only composer
(-10) — and still show; DSH's stock composer stays the fallback and is kept
mounted, so a draft survives. Switching back to Chat unmounts the view and
releases the entry.

Constraints of the seam (reported, not worked around):

- The tab list is global, not per session, and DSH's session list does not
  notify on selection. So the plugin registers its entries only while a
  conversation on screen is a project session: an invisible
  `conversation.session.header.actions` entry reports each mounted header, and
  `session.place` says whether it has a project (subagents included). Normal
  workspace sessions show only Chat and the stock Trajectory; a remembered
  LayerFS tab falls back to Chat. In a split view with one project and one
  workspace session the tabs show for both: the DSH pane gets the five tabs and
  the LayerFS audit Trajectory (its LayerFS tabs say "not in a LayerFS project"),
  but it keeps its own composer, as plain DSH does: a tab hides the composer only
  once `session.state` confirms a project binding, and a DSH session has none.
  The accepted deviation is therefore the five tabs and the audit Trajectory
  only, not the composer. The faithful fix is a DSH seam (a per-session view
  registration or a tab row filter), recorded as a request in
  `docs/specs/refinement-decisions.md` §2.
- Only an entry of `conversation.view` receives `openView`; nothing outside the
  tabs (Chat's messages, the header, the sidebar) can select one. Linking from
  Chat to a tab needs a public "select view" call on the conversation service.

## 2. Session resolution

A subagent shares its root's project context (`binding.kind === 'shared'`).
Views resolve the root through DSH's session list (`useSessions`:
`byId[id].parentSessionId` while `origin === 'subagent'`) and read
`session.state` for that root. Files, History, Workspaces and Stats show the
root's project; the Workspaces tab also shows every subagent's commands under the root.
Trajectory is the mounted session's own view (`session.trajectory`), so a
subagent's Trajectory shows its own records.

The views read `session.state { observe: true }` on mount, on
`layerfs-session`, `layerfs-checkpoint` and `layerfs-operation` (coalesced to
at most one read per 500 ms) and every 10 s while visible, none of it a press,
so the read changes nothing. The content views (Files' tree, History's graph,
Stats' storage) follow `layerfs-checkpoint` only, plus reconnect. Trajectory
reads `session.trajectory` on its LayerFS events (1 s coalesced) and every 3 s
while the session runs. A refused machine, Store or Workspace check comes back
as `execution.available: false` with its reason; the binding is never
interrupted or saved by a view's read. Interrupting stays with an explicit
action (a message's activation) and the host's own Store availability poll.

Data comes from existing host operations only, so the views need no host
restart:

| Need | Operation |
| --- | --- |
| Binding, unsaved count, execution | `session.state { observe: true }` |
| Trajectory and its records | `session.trajectory`, `session.trajectory.record` |
| Files, branches, commits, diffs | the shared file views (`files/`) over the `http` op |
| Calls per session | `logs.list { by: "dsh_<root>_" }` (a subagent: its own caller) |
| Live refresh | events `layerfs-session`, `layerfs-checkpoint`, `layerfs-operation`; a 10 s poll while visible. Content views follow `layerfs-checkpoint` only (plus reconnect); Trajectory 1 s on events, 3 s while running |

## 3. Files

`ProjectFiles` on the root's project, opened on the session's current branch.
A focus from History (`{branch, commit, path}`) opens that saved version. The
header line says which branch is live for the session and how many files are
unsaved in its workspace (`status.overlay.entries`); unsaved edits live in the
workspace, not in LayerFS, until the next save. The branch chip reads the
host's `branchKind`/`restore` (own, restore *n*, resume, or another Branch by
name), falling back to the shared `describeBranch` when the host has none.

## 4. History

`ProjectHistory` on the root's project, focused on the session's branch. Opening
a file from a commit opens Files at that saved version (`openView`).

Session checkpoints are out of scope for now. They are still made and stored
(`session.state`, the session archive), but no view lists or restores them.

## 5. Workspaces

What mounts the session's project now, and what runs there. The tab is named for
what a session owns, its Workspaces (a Branch mounted in a Sandbox or on the
host); since records layout 4 a Sandbox is a machine's shared environment, not
the session's. The view id stays `layerfs-sandbox` and the code `SandboxView`.
It has the Machine page's Workspaces shape: a list on the left, and on the right
the chosen Workspace in the Sandbox page's own pane (`machines/WorkspacePane.tsx`,
`TerminalPane` in its ide layout): its terminal, Changes, Files and Commit, so
the reader types commands and commits without leaving the conversation. There
is no replay (the Trajectory tab keeps the calls over time).

```text
┌ Workspaces 2  + ───────────┬ chat-edit  ⑂ chat-edit                       ✓ Commit  ⋯  ✕ ┐
│  This computer  Host mount │ Terminal  Changes 2  Files            All  Agents  Mine     │
│   src           This chat  │ Main agent 14:03:10                                         │
│   ⑂ side                   │ $ cargo test                                                │
│ ▣ review        docker     │   ok                                                        │
│   chat-edit ●              │ 14:05:41                                                    │
│   ⑂ chat-edit              │ $ python3 -B -m unittest discover -s tests                  │
│                            │ $ ▌                                                         │
└────────────────────────────┴─────────────────────────────────────────────────────────────┘
```

- What mounts the project (`mountPlaces` in `model.ts`): the project's
  Sandboxes (`GET /api/projects/<key>/sandboxes`, `sandbox list --project`,
  which lists the built-in `host` environment too), then `GET /api/sandboxes/<name>`
  (`sandbox get`) for each the list did not read (`unread`). Only Workspaces
  whose `project` is this project are listed (one LayerFS did not name is left
  out: it may be another project of the same Store); a Sandbox with none, or
  one that is gone, is left out. `host` is **This computer** (a direct host
  mount) and comes first; the rest by name, each with its machine mark
  (`GET /api/machines`) and machine. Workspaces are newest mount first. dsh's
  own session Workspace (`dsh-<id>:main`, which records checkpoints and runs
  no commands) is left out, and its Sandbox with it when nothing else is
  mounted there: the checkpoints are on History and the Sessions tab. Read again when the conversation's calls move on and
  every 15 s while the page is shown, since a running command is not in the
  call log until it ends.
- A Workspace row: its name, a dot that pulses while LayerFS says a command
  runs there (`sandbox get` `running`), its Branch, **This chat** when the
  binding's Workspace is it or this conversation tree's agents made calls or
  run commands there, then who runs what (the running command's tag names its
  session) or who ran commands there since its mount.
- The chosen Workspace (this chat's first, else the first, else the one just
  mounted): the Sandbox page's pane, read as that page reads it (its Sandbox's
  `sandbox get`). Its terminal shows the agents' commands since the mount (each
  agent's call log, `useWorkspaceCalls`; the command and output from
  `session.trajectory`, `command-items.ts`) and the ones typed in any terminal
  on that Workspace (the host's command log, `routes/commands.ts`; entries older
  than the mount belong to an earlier Workspace of the same name and are not
  shown). A command typed here runs while an agent's may run too: LayerFS's
  `running` rows show what else runs there. ⋯ holds **Open on Sandbox page** /
  **Open on machine page**; **Close** unmounts it, discarding uncommitted changes.
- **+** (and **Mount a Workspace** on the empty state) mounts a Workspace of the
  project (`machines/MountForProject.tsx`): **Where it runs** offers the Sandboxes
  on the machine that holds the project's Store (any machine's when it has
  none), never a session's own Sandbox (`dsh-` names, reserved for sessions:
  it closes with its conversation) nor an earlier build's, and **New Sandbox…**
  (the New Sandbox dialog, its machine preferred); a Sandbox still starting is
  waited for. Then the Sandbox page's Mount form (`NewWorkspace`) with the
  project fixed and the conversation's Branch (`binding.branch`) chosen and
  forked to a new Branch by default. The Sandbox chosen is remembered per
  project in this browser. The new Workspace is chosen once it is listed.

The pane and the Mount form read the Machines context: `registerViews` takes the
Machines share, passes its face through the view inject (`machines`) and its
sources as the slot's `hooks` (bound as `useMachines`, `useCreations`…), and the
tab wraps itself in a `MachinesProvider`. The Mount dialog activates the
machines view while it is open (outside Center nothing polls it).

The project page's Workspaces tab is the same view for the whole project: the
list's commands come from `logs.project` (every conversation and the calls
outside them), each Sandbox carries the machine pages' state word and
**Close**, and its pane is the same `WorkspacePane`.

## 6. Stats

The project's storage, read from `GET /api/projects/<key>/storage`: the same
`ProjectStorage` panel as the Stats tab of the project's page in Storage (one
component, the Storage page's copy), not a second page. It shows the packed
bytes, the flow from saved snapshots to packed bytes, the project's share of
its Store, main's latest tree, saves and publications, packed bytes over
history and what each recent save added. It is project-wide (every branch),
re-reads on the root's checkpoints, and "View Store usage" opens the Store's
tab in Storage.

## 7. No side panel

There is no LayerFS tab in DSH's right sidebar, no LayerFS button in the
session header and no checkpoint notes under Chat's turns (LayerFS Connect had
none either). A project session is marked by its row glyph in the Workspace
list and by these tabs. A project is chosen for a new session on the New
Session row.

## 8. Verification

- Unit: `test/views-model.test.mjs` covers argv → nodes, root resolution and
  replay timing.
- Browser: on a side server, a project session shows five tabs and exactly one
  Trajectory (the LayerFS audit view; DSH's stock entry is suspended); Files
  opens on the session branch; History shows the project graph on the session
  branch; Sandbox draws the map with wires and replays calls; Stats shows the
  project's storage dashboard. A folder session shows only Chat and the stock
  Trajectory (no LayerFS tabs; a remembered LayerFS tab falls back to Chat),
  and with Developer tools off neither Trajectory shows for either kind of
  session.
- Guard: make the stock entry's `update` fail; the plugin takes its own
  Trajectory entry back, exactly one (stock) Trajectory tab remains, and the
  other four tabs stay.
- Split view: with one project and one DSH session the DSH pane shows the same
  five tabs and the audit Trajectory while keeping its composer (its tabs show
  "not in a LayerFS project"); the tabs and the audit Trajectory are the
  accepted deviation in §1, not a bug. The composer is not hidden while
  `session.state` is loading or its read failed.
