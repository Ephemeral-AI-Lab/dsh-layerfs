# Tutorial 5: try things in parallel

**Video:** [watch the walk-through](video/05-parallel.mp4) (0:52, played at 3× speed).

You ask an agent to build a tiny Python script in three short turns. Then you fork the
conversation, and the fork goes another way from the same files while the first session
stays as it was. Last, you open two Workspaces side by side in one Sandbox, each on its own
Branch, make a different edit in each, and commit both. The project's **History** shows all
four lines of work at once.

It takes about 15 minutes, of which the agent works for about 2. The pictures and the video
show the results of our run (2026-12-11) on an earlier build; the video replays them, and
nothing in it runs an agent, forks, restores or mounts. In that build a session was opened *in*
a project, from the sidebar, and worked on a Branch named after the session (`dsh.<session
id>`, which LayerFS's pages name **Session ee46ee0**). Now every session is an ordinary DSH
session, started from the project's page, and the agent forks its own task Branch, so your
Branch names differ from the pictures'.

**What you need**

- DSH running with dsh-layerfs, and LayerFS set up ([Entry points › Set up
  LayerFS](../entry-points.md#set-up-layerfs)).
- Docker Desktop running. LayerFS's `docker` machine runs inside it.
- A DeepSeek sign-in, so the agent has a model.
- The SQLite Store `tutorial` on `docker` from [Tutorial 1](01-first-project.md). Any
  Store on `docker` works; you can also make one in step 1 with **New SQLite Store**.

**What you will make.** `greet.py`, a one-function greeting, and these lines of work:

| Name | What it is | Made by |
|---|---|---|
| Session `t5 greet` | The script, its tests and a `shout` option, in three turns | the agent |
| Session `t5 fork: command line` | A fork of `t5 greet` that adds a command line instead | the agent |
| Branch `t5-a` | A README, written by hand | you, in Workspace `t5-a` |
| Branch `t5-b` | "Hi" instead of "Hello", written by hand | you, in Workspace `t5-b` |
| Sandbox `t5-sb` | Where `t5-a` and `t5-b` run side by side. You delete it at the end | you |

## 1. Make the project and have a short conversation

1. Press **LayerFS** in DSH's sidebar to open Center, press **Add** in its top bar and choose
   **New project**.
2. **Name**: `t5-site`. **Store**: **tutorial**. **Machine**: **docker** (a Store's machine
   is chosen with it).
3. Press **Create**. The dialog lists **Create project t5-site**, and the project's page
   opens. In our run this took about a second.
4. On the project's page press **New session**. A DSH session opens with the draft *Work on
   LayerFS project tutorial/t5-site:* in its message box.

![New project: t5-site in Store tutorial on docker](img/t5-01-new-project.png)

Add the first of these three prompts after the draft and send it; send the other two one at a
time. Wait for each answer before you send the next.

```text
Create greet.py: a function greet(name) that returns "Hello, NAME!", and when run as a script prints greet("world"). Keep it to one small file. Run Python with python3 -B.
```

```text
Add test_greet.py with two unittest tests for greet, and run them with python3 -B -m unittest.
```

```text
Add an optional argument shout=False to greet: greet(name, shout=True) returns the greeting in upper case. Add a test for it and run the tests.
```

Each turn took 10 to 20 seconds in our run. The agent forks its own task Branch with its first
LayerFS call (from then on the session shows the project picker, `tutorial/t5-site`, and the
LayerFS tabs), writes the files on that Branch, runs the tests in a Sandbox of its own, and removes that Sandbox when it is done.

> **If the agent asks a question.** A card with choices opens above the message box. Pick
> one and press **Submit**. The turn goes on from there.

DSH names the session after your first prompt. To keep the sessions apart, rename it with
DSH's own row menu in its session list: **Rename**, type `t5 greet`, and confirm.

## 2. Fork the conversation

A fork is a new session that starts with the conversation up to a turn, and with the files
as that turn left them. It gets its own Branch, so the two sessions never change each other's
files.

1. Open **t5 greet**'s **Trajectory** tab and press the last turn's **Turn checkpoint** row.
   In the inspector on the right, press **Fork from here** (the picture under *Fork or
   restore at an earlier turn* below shows it). The fork's files start on a new Branch
   `<branch>.r<n>` forked at that checkpoint. (DSH's own **Fork session**, in the session's row
   menu, also forks the conversation; that fork's agent then forks its own Branch with its
   first call.)

2. The fork opens at once. It shows the same three turns, and its title is the session's
   first title again. Send it a different request:

   ```text
   Now go another way: add a command line to greet.py. python3 -B greet.py NAME prints greet(NAME), python3 -B greet.py --shout NAME shouts, and with no NAME it greets the world. Add a test and run the tests.
   ```

3. After that first message, the fork joins DSH's session list, and the project's
   **Sessions** tab lists it beside `t5 greet`. Rename it `t5 fork: command line`, as in
   step 1.

Open each session's **Files** tab to see the two ways: it opens on the Branch the session
last wrote. In our run the Branches were named after the sessions: **Session ee46ee0** is
`t5 greet`, and **Session b381426** is the fork. Yours carry the names the agent chose and
`<branch>.r<n>`.

![The fork's Files: greet.py with the command line, on Session b381426](img/t5-03-fork-files.png)

| Session | Its Branch | `greet.py` |
|---|---|---|
| `t5 greet` | its task Branch (our run: **Session ee46ee0**) | `greet(name, shout=False)`, no command line |
| `t5 fork: command line` | `<branch>.r<n>` (our run: **Session b381426**) | the same function, plus `main()` with `NAME` and `--shout` |

**Fork or restore at an earlier turn.** Open the session's **Trajectory**. Each turn ends in a
**Turn checkpoint** row: press it, and the inspector on the right shows the checkpoint's
**Message**, **Branch** and **Version** (the Commit), with two buttons (a turn that wrote
several Branches has a pair for each):

![Trajectory: turn 2's checkpoint with Fork from here (1) and Restore to here (2)](img/t5-03b-checkpoint.png)

- **Fork from here** (1) makes a new conversation cut at that turn: it has the turns up to it,
  and its files start at that checkpoint, on `<branch>.r<n>`. It opens at once.
  **Fork** is offered on finished turns.
- **Restore to here** (2) takes this session's files back to that checkpoint. It asks first:

  ![Restore files to turn 2?](img/t5-03c-restore.png)

  Press **Restore files**. LayerFS forks a new Branch `<branch>.r<n>` at that checkpoint and
  the session's next turns work from those files; the agent is told the new Branch's name.
  The conversation keeps every turn. The original Branch never moves, so files from later
  turns stay there. The inspector then says **Files restored to turn 2.** (The dialog's own
  text in this build still mentions a **Saved before restore** checkpoint; none is made.)

## 3. Two Workspaces side by side

Now try two small changes yourself, each on its own Branch, in one Sandbox.

1. Open **LayerFS › Home › Machines › docker** and its **Workspaces** tab. The list shows
   every Sandbox on `docker` with its Workspaces.
2. Press **Add** (top right) and choose **New Sandbox**. **Machine** is **docker** and
   **Image** is **LayerFS default**. Name it `t5-sb` and press **Create**. The dialog closes
   after a few seconds, and `t5-sb` shows in the list with **Ready** a few seconds later.

   ![New Sandbox t5-sb on docker](img/t5-04-new-sandbox.png)

3. Press **⋯** on the `t5-sb` row and choose **Mount a Workspace** (or **Mount a Workspace**
   at the top of the list, then the `t5-sb` tile under **Sandbox**). Under **What to mount**,
   choose **Project › t5-site**, then under **Branch** the task Branch `t5 greet`'s agent
   forked. (In our run it was a session Branch, listed under **Session branches (2)** by its
   chat's title, as the picture shows.)
4. **Use it** is **Fork a new Branch**. **New Branch name**: `t5-a`. **Fork from** is
   **Latest**, the last turn's Commit. The Workspace takes the Branch's name. Press **Fork
   and mount**.

   ![Mount a Workspace: fork t5-a from the session Branch of t5 greet](img/t5-05-mount-t5-a.png)

5. Mount a second Workspace the same way with the name `t5-b`. Each mount took under a
   second in our run.
6. Press **Split** at the top of the list (beside **Single**), then pick `t5-a` and `t5-b` in
   the list. Their terminals show next to each other (up to four fit).
7. Type one line in each terminal and press Enter. Each line runs in its own Workspace's
   folder.

   In `t5-a`:

   ```bash
   printf '# greet\n\nA tiny greeting: greet(name, shout=False).\n' > README.md && cat README.md
   ```

   In `t5-b`:

   ```bash
   sed -i 's/Hello/Hi/; s/HELLO/HI/' greet.py test_greet.py && python3 -B -m unittest
   ```

   ![Split view: t5-b runs the tests, t5-a writes a README](img/t5-06-split-terminals.png)

8. Open **Changes** in both panes. `t5-a` has one added file, `README.md`. `t5-b` has two
   modified files. Pick a file to see its diff.

   ![Changes side by side: a one-line diff of greet.py in t5-b and of README.md in t5-a (retaken after our run, on the committed Branches with one more line each, so README.md shows as modified rather than new)](img/t5-07-split-changes.png)

9. Press **Commit** in `t5-a` (it shows at the top of a Workspace once it has changes, beside
   **1 changed**), type `Add a README`, and press **Commit**. Do the same in `t5-b` with `Say
   Hi instead of Hello`. Each Commit took about 2 seconds. **Changes** then says **No
   uncommitted changes**.

   ![Commit t5-a](img/t5-08-commit.png)

The two Workspaces share one Sandbox, but each one sees only its own Branch: the README is
not in `t5-b`, and "Hi" is not in `t5-a`.

## 4. See it all in History

Open the project (**Jump to** › `t5-site`, or **Home › Stores › tutorial › t5-site**) and
its **History** tab.

![History: the session Branch, the fork, t5-a and t5-b, with t5-b's Commit open](img/t5-09-history.png)

| Lane | What it is |
|---|---|
| The first lane, after `L1` | The Branch of `t5 greet`: one leaf per Commit the agent made |
| **Session b381426** | The fork's Branch. It starts at the last turn of `t5 greet` |
| `t5-a`, `t5-b` | Your two Branches, forked from the same point |
| `L1` | `main`. Nothing was published, so every tag is hollow (**Never reached main**) |

The tags of Branches that start at the same point sit side by side: **Session b381426**,
then **Session ee46ee0** (`t5 greet`). The Branches button above the graph (**5**) lists every
Branch: pick one to select it.

Press the `t5-b` tag. Its newest Commit opens on the right: its message, **Author**, and
**Changed paths**. Press **/greet.py**. The file opens in **Files** at that Commit. Its
**History** view lists every Commit that changed the file: the two turns of `t5 greet`
that wrote it, then your edit, each with its diff.

![greet.py's History on t5-b: the two turns of t5 greet, then your edit](img/t5-10-file-history.png)

## Clean up

1. Back on **docker › Workspaces**, pick `t5-b`, press its **⋯** and choose **Unmount…**. The
   question says what would be lost (uncommitted changes, a running command); press
   **Unmount**. Do the same for `t5-a`. (In **Split**, a pane's **×** only hides that pane:
   the Workspace stays mounted.)
2. Press **⋯** on the `t5-sb` row and choose **Delete**. The dialog says what is lost (here
   nothing) and that committed project history is kept. Press **Delete**.

   ![Delete Sandbox t5-sb?: nothing will be lost](img/t5-11-delete-sandbox.png)

Keep the Branches: `t5-a`, `t5-b` and the two sessions' Branches are the record of what you
tried. Keep the project and the two sessions too, to come back to them later. (Deleting a
session with DSH's own menu removes it from the project's **Sessions** tab; its Branches stay.)
