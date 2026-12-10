# Tutorial 2: review the team's work

[Tutorial 1](01-first-project.md) left a project, `tutorial/tiny-site`, built by one agent
and three subagents. Now you review it: who did what, how the history branched, what the
files look like at any point, and which LayerFS calls ran. Then you make an edit yourself
in your own Sandbox, and ask the agent to bring it in and publish everything to `main`.

It takes about 15 minutes. Open the session from Tutorial 1 (the sidebar's **Projects ›
tiny-site**, or the project's **Sessions** tab).

## 1. Who did what: Chat and the subagents

The **3 subagents** menu next to the session's title lists every subagent with its task.
Pick one to open its own conversation: the files it was given, the commands it ran,
and the report it sent back.

![The 3 subagents menu: w-parser, w-render and w-cli](img/t2-subagents.png)

## 2. Call by call: Trajectory

**Trajectory** lists each tool call the main agent made, with the LayerFS calls under it
and the versions (Commits) they left. **Only LayerFS writes** hides the reads. Each turn
ends in a **Turn checkpoint**, so you can come back to the session as it was after that turn.

![Trajectory: the main agent's tool calls, their LayerFS calls and the versions they made](img/t2-trajectory.png)

The Trajectory shows the main agent. A subagent's own calls are in its conversation (step 1)
and in [Logs](#5-every-call-logs).

## 3. How the work branched: History

**History** draws the project's Branches against time:

![History: the session Branch, try-toc forked and brought back, my-edit, and the publish to main](img/t2-history.png)

| Lane | What it is |
|---|---|
| Session (purple) | The session's own Branch. Every subagent committed here from its own Workspace |
| `try-toc` | The table-of-contents experiment from Tutorial 1, forked from the session Branch |
| `my-edit` | Your edit (step 6) |
| `main` (green, `L1`, `L2`) | Layers. `L1` is the empty start, and `L2` is the publish in step 6 |

Each leaf is a Commit. Click one to see its message, its files and its diff. A tag drawn
hollow (**Never reached main** in the legend) marks a Branch whose own Commits never
reached `main`. In our run, the agent brought `try-toc` and `my-edit` in by copying their
files onto the session Branch, not with `branch merge`. Their changes are on `main`, but
LayerFS has no merge that links the two Branches, so both tags stay hollow. If you want
those Branches joined in the graph, ask the agent to use `layerfs branch merge`.

## 4. The files, at any Commit: Files

**Files** shows the session Branch's files at its latest Commit. Open a file. **Blame**
shows which Commit wrote each line, and **History** lists the Commits that changed the file
along with each diff. Tick **Include other branches** to see the same file's changes on
`try-toc` as well.

![Files: the project tree and README.md on the session Branch](img/t2-files.png)

![A file's History: site/index.html as try-toc changed it](img/t2-file-history-pane.jpg)

Two files you may not expect: `.gitignore` and `.lww`. The agent wrote them. `.lww` holds
LayerFS merge rules: the paths it lists (here, `%include .gitignore`) merge newest-wins
instead of conflicting. They are still committed. A Workspace has no ignore file:
everything in it when you commit goes into the Commit.

## 5. Every call: Logs

**LayerFS › Logs** (on Home, next to **Settings**) lists every LayerFS call, whichever
client made it. Under **DSH sessions** on the left, pick the session
(`dsh_session-…`) to see only its calls. The chips above the table count them by kind:
Workspaces, Branches, Commits, Files, Projects, Sandboxes. Background reads, which DSH makes
to keep its screens current, stay hidden unless you tick **Show background**.

![Logs filtered to the tutorial session's calls](img/t2-logs.png)

## 6. Make your own edit in your own Sandbox

The agents' Sandbox belongs to the session, and it closes with it. To try something
yourself, mount your own Workspace in a Sandbox of your own, without leaving the chat:

1. Open the session's **Workspaces** tab and press **Mount a Workspace** (or **+** beside
   **Workspaces** once something is mounted). Under **Where it runs**, choose **New
   Sandbox…**: **Machine** is already **docker**, the machine that holds this project's
   Store (a SQLite project's Workspaces mount only there). Name it `review` and press
   **Create**. The Mount dialog waits while `review` starts.
2. The project is already **tiny-site** and the Branch the session's (`dsh.<session id>`),
   with **Fork a new Branch** chosen. Name the new Branch `my-edit` and press **Fork and
   mount**.

   ![Mount a Workspace from the chat: fork my-edit from the session Branch in review](img/t2-mount-workspace.png)

3. The tab now shows `my-edit` in the same pane the Sandbox page has. In its **Terminal**,
   each line runs in the Workspace folder. Run the tests, then make an edit and rebuild:

   ```bash
   python3 -B -m unittest discover -s tests
   ```

   ```bash
   printf '\nEdited by hand in the review Sandbox.\n' >> content/about.md && python3 -B -m ssg build content site
   ```

   ![The chat's Workspaces tab on my-edit: 145 tests pass, then the edit and the rebuild](img/t2-chat-terminal.png)

   (`-B` keeps Python's `__pycache__/` out of the Workspace, and so out of your Commit.)
   An agent's commands in a Workspace show in the same terminal, under its name.
4. **Changes** shows what you changed: `content/about.md` and `site/about.html`. Press
   **Commit** at the top of the Workspace, write a message if you want one, and press **Commit**. Your
   Commit is on Branch `my-edit`. (The **✕** beside it unmounts the Workspace and throws away
   what is not committed.)

## 7. Ask the agent to bring it in and publish

Back in the session, send:

```text
I committed a small edit on my own Branch my-edit (forked from this session's Branch). Bring my-edit into the session, run the full test suite, and if it passes publish the session to main. Tell me the Layer it made on main.
```

The agent brings your Commit onto the session Branch, runs the suite (145 tests in our run),
and publishes. A publish adds one Layer to `main` with the session Branch's tree.

In **History**, `main` gains `L2`, with a dotted line from the session Branch. The session's
tag fills in, because its Commits are now on `main`.

![The agent's answer: my-edit brought in, 145 tests, and the Layer on main](img/t2-publish.png)

**Stats** sums up the project's storage: how every save's tree dedupes and compresses into
packed bytes, the project's share of Store `tutorial`, its saves and its publications to
`main` (2: the empty start and your publish). **Merges: 0** says again that nothing was
joined with `branch merge`.

![Stats: the project's storage after the publish](img/t2-stats.png)

## Clean up

- Your Sandbox `review`: on the `docker` machine's **Workspaces** tab, press **⋯** on the `review` row and choose **Delete**, when you are done.
  Deleting it keeps the Branch `my-edit`: Branches are the record.
- Keep the project to come back to, or remove the Store `tutorial` (its page's **Store
  details › Remove Store**) to remove everything in it.
