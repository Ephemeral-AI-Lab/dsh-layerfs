# Logs

> **Where:** `LayerFS › Logs` · **Opens from:** **Logs** on Home (beside **Settings** in the LayerFS × DSH panel; on a phone, the nav bar's **⋯** menu); a project session's **⋯** › **Show LayerFS calls** in the sidebar; a call detail's **Calls of this session** / **Calls with this tag**; **Open in Logs** in a Trajectory inspector · **Source:** see the end

Logs lists every LayerFS call made on this LayerFS home, newest first: one row per call,
with the exact CLI command, its outcome, what it saved and who made it. Every client of the
home writes to the same log (DSH and its sessions, agents such as Claude Code or Codex,
terminals and scripts), so it is how you check which CLI call a click ran, or what an agent
did: press a button anywhere in the app, then look at the top of this page.

![The Logs page, numbered](img/logs-overview.png)

*The page as it opens: every caller, reads included, DSH's own background reads hidden
(here older pages were loaded, as DSH's reads can fill the newest one).*

| # | Component | What it is |
|---|---|---|
| 1 | **Refresh** | Reads the log again from the top |
| 2 | **Reset** | Clears the call history (asks first) |
| 3 | **Project (store/project)** | The nav bar's search box on this page: only calls naming a project |
| 4 | **All clients** | Client filter: **All clients** · **Cli** · **Node** · **Python** · **Rust** |
| 5 | Outcome | **All** · **OK** · **Refused** |
| 6 | **Writes only** | Hides reads (off by default) |
| 7 | ***n* hidden** | DSH's background reads, hidden; press to show them greyed (***n* background**). **Background hidden** when a caller is chosen and the host left them out |
| 8 | Operation chips | **All**, then one chip per family seen (**Workspaces**, **Branches**, **Commits**, **Files**, **Projects**, **Stores**, **Sandboxes**, **Machines**, **Home**) with its count |
| 9 | Callers rail | **All callers**, then who called, grouped: **Agents**, **DSH sessions**, **People**, **Other**, **Background** |
| 10 | Command | The call as typed, family and call in bold; arguments that carry content show as their size (`'<10 bytes>'`) |
| 11 | Caller | Who made the call, as a short id; press it to show only that caller's calls |

Above the page is the [nav bar](components.md#nav-bar): `Home › Logs`.

## Layout

A head row (**Logs**, **Refresh**, **Reset**), the filter row, the operation chips, then the
Callers rail on the left and the table of calls on the right, with **Load older calls** at
its foot. A row opens the call's detail.

## Body

The page answers "what did LayerFS do, for whom, and did it work". It reads LayerFS's own call
log for this home (`home log --detail`), 400 lines a page. Every client records its caller
(`LAYERFS_CALLER`): DSH names each session `dsh_<session>` (a subagent
`dsh_<session>_agent_<sub>`) and tags each of its calls `<tool call>:<receipt>`, and the host
labels those calls with the session's title, turn and checkpoint.

Calls are sorted into work and background. Background is a read DSH made for itself: by
`dsh-admin` (the plugin refreshing its screens), or a session read that is not the agent's own
(the host viewing or checkpointing the session). Everything else is work: every write, every
refusal, every call by an agent or a person, and a session agent's own tool calls.

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Call table | Newest first: **Time** (relative; today's clock time; an earlier day of this year as *Dec 10, 4:45 AM*, an older one as its date; exact on hover), **Client**, **Command**, **Outcome**, **Duration**, **Saved**, **Caller** | Click or Enter on a row → the call detail. ↑/↓ move between rows. Hover or focus the command → the full command | `logs.list` → `home log --detail` (read), filters passed as `--call`, `--client`, `--tag`, `--by`, `--outcome` | **Loading calls**; **Could not read the call log** with **Retry**; **The latest calls are all background reads** with **Show background** and **Load older calls** when every call read is a hidden background read; **None among the latest calls** with **Load older calls** when none matched among the calls read and older ones are unread |
| **Refresh** | | Press → reads the first page again | `home log` (read) | Disabled while reading. The page also rereads on each new call (the host's `logs` event), on reconnect and when the window gets focus, keeping pages already loaded |
| **Project (store/project)** | In the nav bar while Logs is open | Type `store/project` → only calls naming it (after a short pause; `store/` matches every project of a Store); Escape clears | `home log` (read; matched here) | |
| **All clients** | | Pick → only that client | `home log --client` (read) | |
| Outcome | **All** · **OK** · **Refused** | **OK** → only successes; **Refused** → every other outcome | `home log --outcome ok` (read); **Refused** filters here | |
| **Writes only** | Off by default: the page opens on every call | On → only calls that wrote something (or saved a version) stay | — (the native log has no read/write flag: the host scans pages and filters them) | **No writes yet** · *Read calls are hidden.* **Show reads** |
| ***n* hidden** / ***n* background** | How many loaded calls are DSH's background reads. Tip: *Reads DSH makes for itself: dsh-admin, and a session screen refreshing. Shown greyed, one row per call.* | Press → show them greyed; again → hide them. With a caller chosen, the host leaves background reads out of its read (`background: false`), so it reads **Background hidden** with no count, and *Background reads hidden (DSH refreshing its screens).* shows above the rows | `home log --by` (read; background left out on the host while a caller is chosen) | Only when the loaded calls hold some, or the host left some out |
| Operation chips | **All** and each family with its number of loaded calls (writes in the tip) | Press a family → only its calls; a family with several calls adds a second row, **Calls in *family***, one chip per call (`commit`, `mount`…) | `home log --call` (read) | |
| Callers rail | **All callers**, then each caller (its forks and subagents included) with ***n* calls · *m* writes**, grouped **Agents**, **DSH sessions**, **People**, **Other**, **Background**, most recent first. A DSH session shows its short id; its title is in the tip | Press → only that caller and its forks and subagents (*Show only calls by …*); press again or **All callers** → everyone | `home log --by` (read) | Counts the loaded calls. While a caller is chosen, its own entry counts the calls loaded for it (each **Load older calls** adds to it) and the others keep the counts of the last read without it; while an operation is chosen every entry keeps those counts |
| Outcome cell | **OK**, or LayerFS's code in red (`NotFound`, `Dirty`, `InvalidInput`…); **×*n*** when the same call failed *n* times in the last 10 minutes | Hover → the code and its likely cause | — | |
| Cause line | Under a refused command: ***store*: *state*** when a Store the call names is not ready now | — | `GET /api/storage` (read, only while a refused call is loaded) | |
| Saved cell | **committed** / **forked** / **merged** / **published** / **unchanged** and the version's short id (full id on hover) | — | — | **—** when the call saved nothing |
| Caller cell | The caller's short id (`10686abd`, `10686abd_agent_e213eda4`, `dsh-admin`); the full id and a session's title are in the tip | Press → only that caller's calls | `home log --by` (read) | **—** for calls from before callers were recorded |
| **Load older calls** | | Press → the next 400 | `home log --cursor` (read) | **All calls loaded.**; ***n* unreadable lines were skipped.**; a filtered scan that stopped at its page budget says so |
| Filter chip | **Calls of session *10686abd2403*** (the session id without DSH's `session-` prefix), **Calls of call *id*** or a caller | **×** (**Show all calls**) → the filter goes | — | Shows when the page was opened for one session, call or tag. **These calls are not in this machine’s log** when none are |

![The page for one session, writes only](img/logs-session.png)

Opened for one session (**Show LayerFS calls** on its sidebar row, or **Calls of this
session** on a call), the page clears every other filter and shows that session's calls and
its subagents' (1, **Show all calls** removes it), reads and refusals too. The host leaves its
background reads out (**Background hidden**). A finished session's newest calls are often the
host's reads of it, so the page can start on **The latest calls are all background reads**
with **Show background** and **Load older calls**: turn on **Writes only** (2) to see what it
changed.
Here the tutorial session on `tutorial/tiny-site` merged, applied, committed and published
(3, **published** with the version it made on `main`), and one `workspace unmount` was refused
**Dirty** (4) before the agent committed the Workspace and unmounted it again. Its subagents'
calls follow further down under `10686abd_agent_…`.

## Call detail

![A call's detail, numbered](img/logs-detail.png)

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| Head | The call (`workspace commit`) and its outcome; ***i* of *n*** | ↑ / ↓ (1) or the arrow keys → previous / next call in the table. **×** or Escape → back to the row | — | |
| **Command** | The full command | **Copy** (2) → the command on the clipboard | — | **Copied** |
| **Why it failed** | For a refused call only, before the details: **Likely cause: Store *store* is *state*.** with its reason and **Fix:**, or *LayerFS did not record why this call failed.*; ***n* failures like this in the last 10 min** | **Open Store *store*** → the Store page; **Open project *project*** | — (the Stores' state now) | |
| **Details** (3) | **Started**, **Duration**, **Client**, **Caller** (the full id), **Outcome**, **Result** (`committed`), **Saved version** (**created** / **unchanged** / **references**, the full id), **Tag**, **Session** (title, and **turn *n* · tool call**, **turn *n* · turn checkpoint**, **host save**…) | **Copy** beside the version and the tag | — | A fact with no value is left out |
| **Open session** (4) | | Press → opens the conversation | — | Only for calls DSH sessions made |
| **Calls with this tag** / **Calls of this checkpoint** (5) | | Press → the table shows only calls with this tag | `home log --tag` (read) | |
| **Calls of this session** (6) | | Press → the table shows only this session's calls and its subagents' | `home log --by dsh_<session>_` (read) | |
| **Output** (7) | **Exit code**, **stdout** and **stderr** sizes, each stream with **Copy**, JSON marked and laid out; a refusal's code, message, **Fix:** and **Refusal details** | **Retry** when the output could not be read | `logs.output` (no LayerFS call: the outputs DSH keeps for its own calls) | **Loading output**; **The call printed nothing.**; **Truncated: …** |

![A call's output: exit code, sizes and its JSON stdout](img/logs-output.png)

**No output kept for this call** appears for calls other clients made, for older calls, and
after a Reset. Its tip: *Outputs are kept only for calls made through DSH on this machine, and
only recent ones; Reset clears them. LayerFS’s own call log never stores output.*

On a phone the call detail is a full-height sheet: it takes the pane, the head's controls stay
at the top, and the body scrolls under them. The command keeps its line and scrolls sideways
instead of wrapping.

![A call detail on a phone: a full-height sheet, here a write with no output kept](img/logs-phone.png)

## Variants

- **Opened for a session, a call or a tag** (from the sidebar, a call detail or a Trajectory's
  **Open in Logs**): every other filter is cleared and the filter chip shows what the page is
  narrowed to.
- **Imported sessions:** a session imported from another machine has no lines in this home's
  log: **These calls are not in this machine’s log**.

## Modals opened here

| Modal | Opened by | What it does | LayerFS call | Undo |
|---|---|---|---|---|
| **Reset the call log?** | **Reset** | *The call history of this LayerFS home is cleared for every client that uses it (DSH, LayerFS Connect, terminals and scripts). Checkpoints and saved versions are kept.* **Cancel** · **Reset** → ***n* calls removed.** | `logs.reset` → `home clear-log`, and the kept outputs | None: the history is gone |
| Call detail | A row | Above | — | |

![Reset the call log?](img/logs-reset.png)

**Reset** is disabled while the log is empty. A [confirm dialog](components.md#confirm-dialog).

## States and signals

- A red code in **Outcome**: LayerFS refused the call. Open the row for **Why it failed** and
  the call's output.
- **The latest calls are all background reads**: every call read so far is one of DSH's
  hidden background reads. Press **Load older calls** or **Show background**, or turn on
  **Writes only**.
- **None among the latest calls**: no call matched among the calls read so far, and older
  ones are unread. Press **Load older calls**.
- **These calls are not in this machine’s log**: the session was imported from another
  machine, or the log was reset since.
- **No calls match these filters**: change or clear them.

## Where next

- [Conversation](conversation.md): a session's own view of these calls (Trajectory, and the
  Workspaces tab's commands).
- [Doctor](health.md): check what a refused call points at.
- [cli-map.md](cli-map.md): which click runs which call.

## Source

`src/client/logs/`: `LogsPage.tsx`, `WorkView.tsx` (the Callers rail and operation chips),
`view.ts` (work and background, callers), `CallDetail.tsx`, `cause.ts` (why a call failed),
`Command.tsx`, `filters.ts`, `format.ts`, `request.ts` (opening the page for a session, call or
tag), `session-words.ts`, `locale.ts`. Host: `src/host/logs/index.ts` (`logs.list`,
`logs.reset`, `logs.output`, the `logs` event), `src/host/logs/source.ts` (`home log`,
`home clear-log`), `src/host/layerfs/call-output.ts` (kept outputs).
