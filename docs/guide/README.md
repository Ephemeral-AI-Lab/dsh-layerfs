# LayerFS in DSH: UI guide

> The screenshots are taken on a working LayerFS home with the app as it is today; private addresses and folders are masked.

dsh-layerfs adds LayerFS to the DeepSeek Harness (DSH) web app. LayerFS keeps project
files in Stores and records every change as a Commit on a Branch. Agents work in
Sandboxes on your machines. DSH stays the chat app it always was: every conversation is an
ordinary DSH session, and LayerFS adds one sidebar row, a project picker and a set of tabs
for the sessions that use a project, and a few controls around the window.

**Video:** [a three-minute tour of the features](video/feature-tour.mp4) (2:50): the pages,
making a Store, a project, a Sandbox and a Workspace, then what an agent's conversation shows.
Its recorders are `tools/guide/video/06-tour.mjs`, `07-create.mjs` and `08-conversation.mjs`.

This guide goes through the UI one page at a time. For each page it covers what the page
is for, what each component shows, what every interaction does, and which LayerFS CLI
call runs behind it.

## Tutorials

Five walk-throughs. Do 1 and 2 in order; 3, 4 and 5 stand on their own:

1. [Your first project, built by a team of agents](tutorials/01-first-project.md): make a
   project with a SQLite Store on Docker, start a session from its page, and have one agent
   and three subagents build a small program, each subagent in its own Workspace.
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
  (project `notes`), and the machines `docker` and `macos-host`. The pages about sessions
  (this one, [Entry points](entry-points.md), [Conversation](conversation.md)) show the guide's
  own fixture: the Stores `guide-notes` (project `handbook`) and `demo-starter` (project
  `bookshelf`), and one session, **Handbook notes**, that used both.

## Sessions use projects

There is one kind of conversation: an ordinary DSH session. It belongs to a DSH workspace
folder, runs with whatever mode (preset) you pick, and keeps DSH's own tools. LayerFS is
something a session **uses**: its agent runs `"$DSH_LAYERFS_CLI"` (or the Node SDK) on a
project, and from that call on the session is **bound** to the project. A session can use
no project, one, or several (a source project and its build output, two Stores).

- **Only calls bind.** A project is bound once a call made by the session (or one of its
  subagents) names it and LayerFS does not refuse it. Naming a project in a message binds
  nothing, and a refused call on a mistyped name binds nothing.
- **Reads bind too.** A session that only read a project is bound to it, with no Branch
  written.
- **The agent forks its own Branch.** Agents follow LayerFS's own skill,
  `develop-in-layerfs`: they fork a task Branch before they write and never write `main`.
  The session keeps, per project, the Branch it last wrote and the time of its latest call.
- **A project is known by its creation time.** When a project is removed, or its name is
  made again for a new project, the session keeps the old one in its list, greyed as
  removed; the new project does not list the old session.
- **Every session has the CLI.** Bound or not, its bash has `DSH_LAYERFS_CLI`,
  `DSH_LAYERFS_SDK`, `DSH_LAYERFS_CALLER` and `DSH_LAYERFS_TAG`, and its system prompt a short
  `layerfs:cli` note that points the agent to `develop-in-layerfs`. The plugin adds no preset
  and no skill of its own.

A session that never used LayerFS looks like stock DSH. Once it is bound, its header gains
the project picker and its tab row LayerFS's tabs:

![A session bound to two projects: the picker beside the mode, and the LayerFS tabs](img/readme-conversation.png)

| # | Part | What it shows | Page |
|---|---|---|---|
| 1 | Project picker | The active project (`guide-notes/handbook`), its place in the list (**1/2**); the menu lists every project the session used, newest call first, and **Open project page** | [Conversation › Project picker](conversation.md#project-picker) |
| 2 | Trajectory | Each tool call, the LayerFS calls it made (tagged with their project), and the versions they left. Replaces DSH's own Trajectory tab | [Conversation](conversation.md#trajectory) |
| 3 | Files | The active project's files, on the Branch the session last wrote | [Conversation](conversation.md#files) |
| 4 | History | The active project's Branches and Commits, **By this session** on | [Conversation](conversation.md#history) |
| 5 | Workspaces | The Workspaces the session's agents mounted, and the commands run there | [Conversation](conversation.md#workspaces) |
| 6 | Stats | The active project's storage numbers | [Conversation](conversation.md#stats) |

To start work in a project, press **New session** on the project's page (a row on Home opens
it): an ordinary session opens with a draft that names the project, and nothing is sent
or bound until you send it and the agent's call uses the project. Or ask any session to work
in a project. The project page's **Sessions** tab lists every session that used it.

## What's what

```mermaid
flowchart LR
  M[Machine<br/><small>host, Docker, Lima VM</small>] -- hosts --> S[Store<br/><small>SQLite or PostgreSQL</small>]
  S -- holds --> P[Project]
  P -- has --> B[Branches and Commits]
  X[Sandboxes] -- run on --> M
  X -- mount --> W[Workspaces<br/><small>a Branch, writable</small>]
  W -- a Branch of --> P
  C[Sessions] -- use, through the CLI --> P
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
| Session | A DSH conversation, in a DSH workspace. It is bound to every LayerFS project its own CLI or SDK calls used (none, one or several); its LayerFS work goes through `"$DSH_LAYERFS_CLI"`. |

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
  SB --> SL[DSH's session list<br/><small>every session, bound or not</small>]
  SL --> CV
  L --> H[Home<br/><small>Projects · Stores · Machines</small>]
  H --> ST[Store<br/><small>Projects · Usage · Machine or Machines · Activity</small>]
  H --> MA[Machine<br/><small>Workspaces · Stores · Images</small>]
  H --> PR[Project<br/><small>Files · History · Workspaces · Sessions · Stats</small>]
  ST --> PR
  MA --> WK[A Sandbox's Workspaces<br/><small>Terminal · Changes · Files</small>]
  PR --> WK
  H --> DB[Doctor bar<br/><small>Diagnose this host, Run diagnostics, Check integrity</small>]
  H --> LG[Logs]
  H --> SU[Set up LayerFS dialog]
  PR -- New session --> CV[A session bound to projects<br/><small>picker · Trajectory · Files · History · Workspaces · Stats</small>]
  CV -- Open project page --> PR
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
| [Entry points](entry-points.md) | find LayerFS in the DSH window: the sidebar row, the project picker in a session's header, New session from a project, the setup and project dialogs | DSH window |
| [Home](home.md) | see everything at once: projects, Stores, machines, and what needs you | `LayerFS › Home` |
| [Store](store.md) | look after a Store: its size, its projects, its connection, moves between machines | `LayerFS › Home › Stores › <store>` |
| [Project](project.md) | browse a project's files and history, the Workspaces that mount it, and its numbers | `LayerFS › … › <store> › <project>` |
| [Bucket](bucket.md) | see what a backup bucket holds: each file's Store and status, files no Store uses, Restore as… | `LayerFS › Home › Buckets › <bucket>` |
| [Machine](machine.md) | run a machine: power, readiness, Sandboxes and their Workspaces, Stores, images, its log | `LayerFS › Home › Machines › <machine>` |
| [Sandbox](sandbox.md) | work inside a Sandbox: mount Workspaces, run commands, see and commit changes; see what is left when it stopped | `LayerFS › Home › Machines › <machine>`, its Workspaces tab |
| [Conversation](conversation.md) | follow a session that used projects: its picker, trajectory, files, history, Workspaces and numbers | a session bound to a project |
| [Doctor](health.md) | check that LayerFS and everything it runs is healthy | the Diagnose buttons, and the doctor bar under the nav bar |
| [Logs](logs.md) | see each LayerFS call the app made, and why | `LayerFS › Logs` |
| [Components](components.md) | read once about the parts many pages share | — |

## How do I…

| I want to… | Go to | Behind it |
|---|---|---|
| Set LayerFS up the first time, or change its runtime or folder | [Entry points › Set up LayerFS](entry-points.md#set-up-layerfs) | `home get`, `home init` |
| Start a conversation in a project | **New session** on the [project page](project.md#sessions) (a row on [Home](home.md#projects) opens it); or ask any session to work in the project ([Entry points › New session from a project](entry-points.md#new-session-from-a-project)) | — (a draft; the agent's own calls bind the project) |
| See which sessions used a project | [Project › Sessions](project.md#sessions) | — (the bindings table) |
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
