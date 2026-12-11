# Tutorial 2: review the team's work

**Video:** [watch the walk-through](video/02-review.mp4) (0:44, played at 3× speed).

[Tutorial 1](01-first-project.md) left a project, `tutorial/tiny-site`, built by one agent
and three subagents. Now you review it: who did what, how the history branched, what the
files look like at any point, and which LayerFS calls ran. Then you make an edit yourself
in your own Sandbox, and ask the agent to bring it in and publish everything to `main`.

It takes about 15 minutes. Open the session from Tutorial 1: it is in DSH's session list
like any other, and on the project's page its **Sessions** tab lists it (so does the session
count on the project's row on LayerFS's Home). The pictures and the video show the results of
our run (2026-12-10) on an earlier build; the video replays them, and nothing in it runs an
agent, mounts or commits. In that run the agent worked on a Branch named after the session,
`dsh.<session id>`, which History names **Session 10686ab**; with this build the agent forks
its own task Branch, so yours has the name it chose. This tutorial calls it the session's
Branch.

## 1. Who did what: Chat and the subagents

The **3 subagents** menu next to the session's title lists every subagent with its task.
Pick one to open its own conversation: the files it was given, the commands it ran,
and the report it sent back.

![The 3 subagents menu: w-parser, w-render and w-cli](img/t2-subagents.png)

## 2. Call by call: Trajectory

**Trajectory** lists each tool call the main agent made, with the LayerFS calls under it
and the versions (Commits) they left. **Only LayerFS writes** hides the reads. Each turn
ends in a **Turn checkpoint**. Press one to open it on the right: **Fork from here** starts
a new conversation from that turn, and **Restore to here** takes the session's files back to
it ([Tutorial 5](05-parallel.md#2-fork-the-conversation) shows both).

![Trajectory: the main agent's tool calls, their LayerFS calls and the versions they made](img/t2-trajectory.png)

The Trajectory shows the main agent. A subagent's own calls are in its conversation (step 1)
and in [Logs](#5-every-call-logs).

## 3. How the work branched: History

**History** draws the project's Branches against time:

![History: the session Branch, try-toc forked and brought back, my-edit, and the publish to main](img/t2-history.png)

| Lane | What it is |
|---|---|
| **Session 10686ab** | The session's Branch (yours is the task Branch your agent forked). Every subagent committed here from its own Workspace |
| `try-toc` | The table-of-contents experiment from Tutorial 1, forked from the session Branch |
| `my-edit` | Your edit (step 6) |
| `main` (the bar with `L1`, `L2`) | Layers. `L1` is the empty start, and `L2` is the publish in step 7 |

Each leaf is a Commit. Press a leaf to open that Commit on the right, or a Branch's tag to
open its newest one: its message, **Author**, **Changed paths** and **View diff**. A tag drawn
hollow (**Never reached main** in the legend) marks a Branch whose own Commits never reached
`main`. Other people's Branches of the project show here too (the count is at the top left).

In our run, the agent brought `try-toc` and `my-edit` in by copying their files onto the
session Branch, not with `branch merge`. Their changes are on `main`, but
LayerFS has no merge that links the two Branches, so both tags stay hollow. If you want
those Branches joined in the graph, ask the agent to use `layerfs branch merge`.

## 4. The files, at any Commit: Files

**Files** shows the session Branch's files at its latest Commit (**Session 10686ab** in the
Branch picker). Open a file. **Blame** shows which Commit wrote each line, and **History**
lists the Commits that changed the file along with each diff. Tick **Include other
branches** to see the same file's changes on `try-toc` as well.

![Files: the project tree and README.md on the session Branch](img/t2-files.png)

![A file's History: site/index.html as try-toc changed it](img/t2-file-history-pane.png)

Two files you may not expect: `.gitignore` and `.lww`. The agent wrote them. `.lww` holds
LayerFS merge rules: the paths it lists (here, `%include .gitignore`) merge newest-wins
instead of conflicting. They are still committed. A Workspace has no ignore file:
everything in it when you commit goes into the Commit.

## 5. Every call: Logs

**LayerFS › Logs** (on Home, next to **Settings**) lists every LayerFS call, whichever
client made it, newest first. The **Callers** list on the left groups them: **Agents**,
**DSH sessions** (by the session's short id, `10686abd` in our run) and **Background**. Pick
the session to see only its calls (**Calls of session …**; its **×** shows all calls again).
The page reads the newest calls first: for an older session, press **Load older calls** at
the bottom until its calls show. The chips above the table count them by kind: Workspaces,
Branches, Commits, Files, Projects, Sandboxes. Background reads, which DSH makes to keep its
screens current, are hidden: **N hidden** beside **Writes only** shows them. With the session
picked, the host leaves them out before they reach the page, so the button reads **Background
hidden**.

![Logs filtered to the tutorial session's calls](img/t2-logs.png)

## 6. Make your own edit in your own Sandbox

The agents' Sandbox belongs to the session, and it closes with it. To try something
yourself, mount your own Workspace in a Sandbox of your own, without leaving the chat:

1. Open the session's **Workspaces** tab and press **Mount a Workspace** (or **+** beside
   **Workspaces** once something is mounted). The dialog names the project (**tiny-site ·
   tutorial**) and lists the Sandboxes it can run in, on `docker`, the machine that holds this
   project's Store (a SQLite project's Workspaces mount only there). The chat's own Sandbox is
   not offered. Press **New Sandbox…**: **Machine** is **docker** and **Image** is **LayerFS
   default**. Name it `review` and press **Create**. The Mount dialog waits while `review`
   starts, with `review` chosen.

   ![New Sandbox review, from the Mount dialog](img/t2-new-sandbox.png)

2. **What to mount** appears. **Branch** is the session's Branch (in our run it was named by
   the chat's title, **Build static site generator with subagents**; yours shows the task
   Branch's name), and **Use it** is **Fork a new Branch**.
   Type `my-edit` under **New Branch name**. **Fork from** is **Latest**, the session Branch's
   newest Commit. Press **Fork and mount**.

   ![Mount a Workspace: fork my-edit from the session Branch](img/t2-mount-workspace.png)

3. The tab now shows `my-edit` in the same pane the Sandbox page has: its **Terminal**,
   **Changes** and **Files**. In the **Terminal**, each line runs in the Workspace folder.
   Run the tests, then make an edit and rebuild:

   ```bash
   python3 -B -m unittest discover -s tests
   ```

   ```bash
   printf '\nEdited by hand in the review Sandbox.\n' >> content/about.md && python3 -B -m ssg build content site
   ```

   In our run the tests said `Ran 145 tests` and `OK`, and the build `built 3 page(s) to site`.
   (`-B` keeps Python's `__pycache__/` out of the Workspace, and so out of your Commit.)
   An agent's commands in a Workspace show in the same terminal, under its name.
4. **Changes** shows what you changed: `content/about.md` and `site/about.html` (the header
   says **2 changed**). Press **Commit** at the top of the Workspace (it shows once there are
   changes), write a message if you want one, and press **Commit**. Your Commit is on Branch
   `my-edit`. History shows it:

   ![History: your Commit on my-edit, with its two changed paths](img/t2-my-edit.png)

   To unmount the Workspace, use its **⋯ › Unmount…**: it asks first, and says what is not
   committed and would be lost.

## 7. Ask the agent to bring it in and publish

Back in the session, send:

```text
I committed a small edit on my own Branch my-edit (forked from this session's Branch). Bring my-edit into the session, run the full test suite, and if it passes publish the session to main. Tell me the Layer it made on main.
```

The agent brings your Commit onto the session Branch, runs the suite (145 tests in our run),
and publishes. A publish adds one Layer to `main` with the session Branch's tree.

In **History**, `main` gains `L2`, with a dotted line (**Publish**) from the session Branch.
The session's tag fills in, because its Commits are now on `main`.

![The agent's answer: my-edit brought in, 145 tests, and the Layer on main](img/t2-publish.png)

**Stats** sums up the project's storage: how every save's tree dedupes and compresses into
packed bytes (**Saved snapshots**, **New unique**, **Packed**), the project's share of Store
`tutorial` (**View Store usage** opens the Store's **Usage** tab), its **Saves**, and its
**Publications to main** (1: your publish).

![Stats: the project's storage after the publish](img/t2-stats.png)

## Clean up

- Your Sandbox `review`: on the `docker` machine's **Workspaces** tab (**Home › Machines ›
  docker**), press **⋯** on the `review` row and choose **Delete**, when you are done. The
  dialog says what would be lost (uncommitted changes) and what is kept. Deleting it keeps
  the Branch `my-edit`: Branches are the record.
- Keep the project to come back to, or remove the Store `tutorial` (**Home › Stores**, the
  ⋯ on its row › **Remove**) to remove everything in it.
