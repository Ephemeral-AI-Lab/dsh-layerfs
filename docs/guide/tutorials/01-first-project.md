# Tutorial 1: your first project, built by a team of agents

**Video:** [watch the walk-through](video/01-first-project.mp4) (0:28, played at 3× speed).

You make a LayerFS project from the DSH sidebar, put its Store on Docker, and ask one
agent to build a small program with three subagents. Each subagent works in its own
Workspace, and all of them share one Sandbox. At the end the project holds the code, the tests,
a built site and a side Branch the agent tried out. [Tutorial 2](02-review.md) picks up
from here and reviews the work.

It takes about 15 minutes, of which the agents work for about 10. The pictures and the video
show the results of our run (2026-12-10); the video replays them, it does not run the agents again.

**What you need**

- DSH running with dsh-layerfs, and LayerFS set up ([Entry points › Set up
  LayerFS](../entry-points.md#set-up-layerfs)).
- Docker Desktop running. LayerFS's `docker` machine runs inside it.
- A DeepSeek sign-in, so the agent has a model.

**What you will build.** `ssg`, a static site generator in Python using only the
standard library. It turns the Markdown files in `content/` into HTML pages in `site/`:

| Part | Files | Built by |
|---|---|---|
| Plan and sample pages | `README.md`, `content/*.md`, `docs/INTERFACES.md` | the main agent |
| Parser | `ssg/parser.py`, `tests/test_parser.py` | subagent in Workspace `w-parser` |
| Renderer | `ssg/render.py`, `templates/page.html`, `tests/test_render.py` | subagent in Workspace `w-render` |
| Command line | `ssg/__init__.py`, `ssg/__main__.py`, `ssg/cli.py`, `tests/test_cli.py` | subagent in Workspace `w-cli` |
| The built site | `site/*.html` | the main agent, in Workspace `w-main` |
| A table of contents, tried on the side | Branch `try-toc` | the main agent |

## 1. Make the project

The sidebar shows LayerFS projects under **Projects** (if it shows **Workspaces**, press
the LayerFS button beside its search button: **Show LayerFS projects**). Press **+** (New
session or project) and choose **New project**.

![The Projects section's + menu with New project](img/t1-01-new-menu.png)

In the **New project** dialog:

1. **Name**: `tiny-site`.
2. **Store**: press **New SQLite Store**, and type `tutorial` under **Store name**. A SQLite
   Store is a single database file, and it can live on any machine.
3. **Machine**: choose **docker**. The Store moves there, and the project's Sandboxes
   run there.

If Docker's machine is stopped, the dialog says so above the buttons, with a **Start**
button for it. Create never starts a machine by itself. Press **Start docker** and wait
until the tile says it is running.

![New project: tiny-site, a new SQLite Store tutorial, the docker machine](img/t1-02-new-project.png)

Press **Create and open** (**Create** makes the project without opening a session). The
dialog lists each step as it runs:

| Step | LayerFS call |
|---|---|
| Create Store tutorial | `store create` (on the host machine) |
| Create project tiny-site | `project init` |
| Move tutorial to docker | `store move` |
| Open a session | `branch fork` (the session's own Branch) |

> **Other cases.** The list holds only the steps your choices need. Pick an existing Store
> and there is no **Create Store**. Keep the Store on the host machine and there is no
> **Move**. A PostgreSQL Store has **Connect** and **Attach** instead. If the machine you
> want is not in the list, press **New machine**. Once it is made, the dialog comes back
> with everything you typed and the new machine chosen
> ([Entry points › Project dialog](../entry-points.md#project-dialog)).

## 2. Start the session

A new session opens with **tiny-site** chosen in the project control and **LayerFS** as
the preset. The folder (**Scratch: new folder**) is only scratch space. The project's
files live in the Store.

![A new session in tiny-site, with the LayerFS preset](img/t1-03-new-session.png)

Paste this prompt and send it:

```text
Build a tiny static site generator in Python, standard library only: it turns Markdown files in content/ into HTML pages in site/. Step 1, on your own: write README.md, three sample pages in content/, and docs/INTERFACES.md that fixes the contracts: ssg.parser.parse(text) returns a list of blocks; ssg.render.render(blocks, title) returns HTML; the CLI is `python3 -m ssg build content site`. Step 2: start three subagents at the same time. Each one mounts its own Workspace in your Sandbox, writes only its own files, runs its own tests with unittest, and commits: w-parser owns ssg/parser.py and tests/test_parser.py (headings, paragraphs, lists, code blocks, links, bold and italic); w-render owns ssg/render.py, templates/page.html and tests/test_render.py; w-cli owns ssg/__init__.py, ssg/__main__.py, ssg/cli.py and tests/test_cli.py. Step 3: when all three report, mount a Workspace w-main, run `python3 -m unittest discover -s tests`, build the site and commit site/. Step 4: on a side Branch try-toc, add a table of contents to each page; if all tests still pass, bring it into the session, otherwise leave it and tell me why. Finish with what each subagent committed and the test results.
```

> **A tip on `__pycache__`.** A Workspace has no ignore file: whatever is in it when the
> agent commits goes into the Commit. Python writes `__pycache__/` folders when it runs tests.
> In our run the subagents removed them before committing. To be sure, add "run Python
> with `python3 -B`" to the prompt.

## 3. Watch the team work

The agent writes the plan and the sample pages first. Then it creates a Sandbox and starts
the three subagents. Open the **Workspaces** tab: each subagent's Workspace appears in
the Sandbox while it works, and goes away when that subagent unmounts it. Pick one to see
its **Terminal**: the commands the subagent runs show there as they run.

![The session's Workspaces tab while the subagents work: w-cli and w-render in Sandbox ssg-tiny, w-render's Terminal shown (re-created after our run; sandbox-1 is another Sandbox that mounts the project)](img/t1-04-workspaces-live.png)

**Chat** shows each subagent's report as it arrives (**Task message received**): the Commit
it made, the files in it, and its test results. The **3 subagents** menu next to the title
lists the subagents. Pick one to read its own conversation ([Tutorial 2](02-review.md) has a
picture). **Trajectory** shows the main agent's own steps: in turn 4 of our run it mounts
`w-main`, runs the suite, commits `site/` and unmounts.

The main agent finishes with a summary. In our run:

- `w-parser` committed `ssg/parser.py` and `tests/test_parser.py` (65 tests),
  `w-render` its renderer and template (36 tests), and `w-cli` the command line.
- `w-main` ran the whole suite, built the three pages and committed `site/`.
- `try-toc` added a table of contents. Its tests passed, so the agent brought it into the
  session.

Your numbers will differ: the agents write their own tests.

## What you have now

| Where | What |
|---|---|
| Store `tutorial` on `docker` | Project `tiny-site` |
| The session's Branch (`dsh.<session id>`) | Every Commit of the agent and its subagents |
| Branch `try-toc` | The table-of-contents experiment, kept as a record |
| `main` | Still empty. Nothing is published until you ask (Tutorial 2) |

Next: [Tutorial 2: review the team's work](02-review.md).
