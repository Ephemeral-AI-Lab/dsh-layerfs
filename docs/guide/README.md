# LayerFS in DSH: UI guide

> The screenshots are taken on a working LayerFS home with the app as it is today; private addresses and folders are masked.

dsh-layerfs adds LayerFS to the DeepSeek Harness (DSH) web app. LayerFS keeps project
files in Stores and records every change as a Commit on a Branch. Agents work in
Sandboxes on your machines. DSH stays the chat app it always was, and LayerFS adds one
sidebar row, a set of conversation tabs, and a few controls around the window.

This guide goes through the UI one page at a time. For each page it covers what the page
is for, what each component shows, what every interaction does, and which LayerFS CLI
call runs behind it.

## Tutorials

Five walk-throughs. Do 1 and 2 in order; 3, 4 and 5 stand on their own:

1. [Your first project, built by a team of agents](tutorials/01-first-project.md): make a
   project with a SQLite Store on Docker, and have one agent and three subagents build a
   small program, each subagent in its own Workspace.
2. [Review the team's work](tutorials/02-review.md): Trajectory, History, Files and Logs; an
   edit of your own in your own Sandbox; publishing to `main`.
3. [Machines and Stores: where your projects live](tutorials/03-machines-and-stores.md): add a
   machine, share one PostgreSQL Store between two machines, move a SQLite Store to another
   machine.
4. [Your code in and out](tutorials/04-code-in-and-out.md): import a folder, work on it without a
   chat, see where the space goes, export a version, and compact the Store.
5. [Try things in parallel](tutorials/05-parallel.md): fork a conversation, run two Workspaces
   side by side in Split view, and see it all in History.

## How to read it

- **Places are paths**, like `LayerFS › Home › Stores › tutorial › tiny-site`. DSH has
  no URLs, so a path is how you find a place. Menus look like `⋯ › Push to…`.
- **Screenshots are numbered.** Each number matches a row in the table under the picture.
- **Every interaction names its LayerFS call** in a "LayerFS call" column, such as
  `store move`. "(read)" marks what a view reads to draw itself, and `—` means no call
  (the answer comes from host memory or from what your browser remembers).
  [cli-map.md](cli-map.md) lists every interaction in one place.
- **Words are the UI's own.** Buttons are in **bold**, spelled as on screen.
- The screenshots show a home in use: the [tutorials](#tutorials)' Store `tutorial`
  (project `tiny-site` and its team session), the small example Store `hostmode-demo`
  (project `notes`), and the machines `docker` and `macos-host`.

## Two modes: DSH sessions and project sessions

A **DSH session** belongs to a DSH workspace folder, just as it would without LayerFS.
A **project session** belongs to a LayerFS project. Its files live in the project's Store,
and the local folder you pick is only scratch space. While a project session is on screen,
the conversation's tab row gains LayerFS's tabs:

![A project session: the LayerFS tabs in the conversation's tab row](img/readme-conversation.png)

| # | Tab | What it shows | Page |
|---|---|---|---|
| 1 | Trajectory | Each tool call, the LayerFS calls it made, and the versions they left. Replaces DSH's own Trajectory tab. | [Conversation](conversation.md#trajectory) |
| 2 | Files | The project's files on the session's Branch, at any Commit | [Conversation](conversation.md#files) |
| 3 | History | The project's Branches and Commits as a graph | [Conversation](conversation.md#history) |
| 4 | Workspaces | The session's Workspaces and the Sandboxes they sit in, live | [Conversation](conversation.md#workspaces) |
| 5 | Stats | The session's LayerFS numbers | [Conversation](conversation.md#stats) |

Switch to a DSH session and these tabs go away, and DSH's own tabs come back.

## What's what

```mermaid
flowchart LR
  M[Machine<br/><small>host, Docker, Lima VM</small>] -- hosts --> S[Store<br/><small>SQLite or PostgreSQL</small>]
  S -- holds --> P[Project]
  P -- has --> B[Branches and Commits]
  X[Sandboxes] -- run on --> M
  X -- mount --> W[Workspaces<br/><small>a Branch, writable</small>]
  W -- a Branch of --> P
  P -- conversations --> C[Project sessions]
  C -- work in --> X
```

| Word | Meaning |
|---|---|
| Machine | Where LayerFS runs. The host machine (**macos-host** on macOS, **linux-host** on Linux) is this computer. Docker and Lima machines are workers LayerFS starts and stops. |
| Store | The database holding projects. A SQLite Store sits on one machine and can be pushed, pulled or moved between machines. A PostgreSQL Store lives on a database server. |
| Project | A tree of files with its own Branches and Commits. Projects live in a Store. |
| Branch, Commit | Every save is a Commit. `main` is the project's line, and side Branches carry work in progress. |
| Sandbox | An isolated place on a machine where commands run. It belongs to no project: it mounts Workspaces of any project. |
| Workspace | A Branch mounted writable inside a Sandbox. Commands run there, and **Commit…** saves the changes. |
| Session | A DSH conversation. A project session's files and commands go through LayerFS. |

## The map

LayerFS has a single row in DSH's sidebar. It opens **Center**, a page that shows one place
at a time under its own navigation bar. Center starts on **Home**.

![Center on Home, numbered](img/readme-center.png)

| # | Component | What it is | Page |
|---|---|---|---|
| 1 | LayerFS row | The sidebar row that opens Center | [Entry points](entry-points.md#sidebar-layerfs-row) |
| 2 | Navigation bar | Back and Forward, where you are, the page search, **Jump to**, **Add**; elsewhere also ⋯ **More** (Logs, Settings, Refresh) | [Home › Nav bar](home.md#nav-bar) |
| 3 | Tabs | **Projects**, **Stores**, **Machines**, with the tab's add buttons at the right | [Home](home.md) |
| 4 | Head card | LayerFS × DSH, what needs you most, **Logs**, **Settings** and Refresh | [Home › Head card](home.md#head-card) |
| 5 | Projects table | Every project with its Store, activity, history and size | [Home › Projects](home.md#projects) |

```mermaid
flowchart TD
  SB[DSH sidebar] --> L[LayerFS row]
  SB --> WS[Workspaces switch<br/><small>DSH workspaces / LayerFS projects</small>]
  NS[New Session row] --> PC[Project control]
  L --> H[Home<br/><small>Projects · Stores · Machines</small>]
  H --> ST[Store<br/><small>Projects · Usage · Machine or Machines · Activity</small>]
  H --> MA[Machine<br/><small>Workspaces · Stores · Images</small>]
  H --> PR[Project<br/><small>Files · History · Workspaces · Stats</small>]
  ST --> PR
  MA --> WK[A Sandbox's Workspaces<br/><small>Terminal · Changes · Files</small>]
  PR --> WK
  H --> DB[Doctor bar<br/><small>Diagnose this host, Run diagnostics, Check integrity</small>]
  H --> LG[Logs]
  H --> SU[Set up LayerFS dialog]
  PR --> CV[Project session<br/><small>Trajectory · Files · History · Workspaces · Stats</small>]
  PC --> CV
```

Some tabs only show when they apply. The host machine (`macos-host`) has **Overview**,
**Workspaces**, **Stores**, **Machines** and **Logs**; a Docker or Lima machine has
**Workspaces**, **Stores** and **Images**. A SQLite Store's **Machine** tab is **Machines** on
a PostgreSQL Store, the machines its Sandboxes run on. A Sandbox has no page of its own: its
Workspaces are on its machine's **Workspaces** tab. Each page reopens on the tab you last
had open there, in this browser.

## Pages

| Page | Open it to… | Where |
|---|---|---|
| [Entry points](entry-points.md) | find LayerFS in the DSH window: the sidebar row, the Workspaces switch, the New Session project control, the setup and project dialogs | DSH window |
| [Home](home.md) | see everything at once: projects, Stores, machines, and what needs you | `LayerFS › Home` |
| [Store](store.md) | look after a Store: its size, its projects, its connection, moves between machines | `LayerFS › Home › Stores › <store>` |
| [Project](project.md) | browse a project's files and history, the Workspaces that mount it, and its numbers | `LayerFS › … › <store> › <project>` |
| [Machine](machine.md) | run a machine: power, readiness, Sandboxes and their Workspaces, Stores, images, its log | `LayerFS › Home › Machines › <machine>` |
| [Sandbox](sandbox.md) | work inside a Sandbox: mount Workspaces, run commands, see and commit changes; see what is left when it stopped | `LayerFS › Home › Machines › <machine>`, its Workspaces tab |
| [Conversation](conversation.md) | follow a project session: its trajectory, files, history, Workspaces and numbers | a project session |
| [Doctor](health.md) | check that LayerFS and everything it runs is healthy | the Diagnose buttons, and the doctor bar under the nav bar |
| [Logs](logs.md) | see each LayerFS call the app made, and why | `LayerFS › Logs` |
| [Components](components.md) | read once about the parts many pages share | — |

## How do I…

| I want to… | Go to | Behind it |
|---|---|---|
| Set LayerFS up the first time, or change its runtime or folder | [Entry points › Set up LayerFS](entry-points.md#set-up-layerfs) | `home get`, `home init` |
| Start a conversation in a project | [Entry points › New Session project control](entry-points.md#new-session-project-control), or **New session** in a project's [Peek](home.md#projects) on Home | `project get`, then `branch fork` for the session's Branch |
| Create a project, or import a folder as one | [Entry points › Project dialog](entry-points.md#project-dialog) | `store create`, `project init`, `store move` |
| See what a project looks like at any Commit | [Project › Files](project.md#files) and [History](project.md#history) | `file list`, `file read`, `commit list`, `commit diff` |
| Follow what an agent did, call by call | [Conversation › Trajectory](conversation.md#trajectory) | — (the session's own log) |
| Move a Store to another machine | [Store menu](components.md#store-menu) | `store move` (twice, through the host machine) |
| Connect a PostgreSQL database | [Store › PostgreSQL Store page](store.md#postgresql-store-page) | `store connect`, `store attach`, `store doctor` |
| Start, stop or fix a machine | [Machine](machine.md), [Machine menu](components.md#machine-menu) | `machine start`, `machine stop` |
| Make a Sandbox and run commands in it | [Machine › Workspaces](machine.md#workspaces), [Sandbox › Workspaces](sandbox.md#workspaces) | `sandbox create`, `workspace mount`, `workspace exec`, `workspace commit` |
| See what every Sandbox is doing, and what a stopped one left | [Machine › Workspaces](machine.md#workspaces), [Sandbox › Stopped unexpectedly](sandbox.md#stopped-unexpectedly) | `sandbox get`, `workspace status`, `machine stats --with space` |
| Free disk space on a machine | [Machine › Disk space](machine.md#disk-space-dialog), [Images](machine.md#images) | `machine stats --with space`, `machine prune` |
| Find out what is wrong, and fix it | [Doctor](health.md), [Needs-you notices](components.md#needs-you-notices) | `<family> doctor`, then the fix LayerFS names |
| See which LayerFS call a click ran | [Logs](logs.md) | — (reads the call log) |

## Behind every button

Every click calls a route on the dsh-layerfs host, and the route runs the pinned
`layerfs` CLI as `layerfs <family> <call>`.

- [cli-map.md](cli-map.md) lists every interaction, the route it calls, and the LayerFS call(s) behind it.
- [cli-routes.md](cli-routes.md) is the full route table, generated from the host code.
- [Logs](logs.md) shows the calls a click actually ran, tagged with its session. Use it to check.

## Keeping this guide current

[CONTRIBUTING.md](CONTRIBUTING.md) has the page template, the rules for the LayerFS call
column, and the commands that retake the screenshots and regenerate the route table.
