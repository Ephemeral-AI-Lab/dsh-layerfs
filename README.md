<h1 align="center"><img src="docs/assets/readme/layerfs-x-dsh.svg" alt="LayerFS × DSH" width="280"></h1>

<p align="center"><strong>Your agents work in LayerFS. You see it all in DeepSeek Harness.</strong></p>

<p align="center">
  dsh-layerfs is a plugin for <a href="https://github.com/deepseek-ai/deepseek-harness">DeepSeek Harness</a>
  (DSH) that adds <a href="https://github.com/Ephemeral-AI-Lab/layerfs">LayerFS</a> to its web app:
  your projects, Stores and machines on one page, and tabs that show what each session's
  agents did in a project. It changes no DSH code.
</p>

<p align="center">
  <a href="#get-started"><b>Get started</b></a> ·
  <a href="docs/guide/README.md"><b>Guide</b></a> ·
  <a href="docs/guide/zh/README.md"><b>中文指南</b></a> ·
  <a href="https://github.com/Ephemeral-AI-Lab/layerfs"><b>LayerFS</b></a>
</p>

<p align="center">
  <a href="https://github.com/deepseek-ai/deepseek-harness"><img src="https://img.shields.io/badge/plugin%20for-DeepSeek%20Harness%200.3-4D6BFE.svg" alt="Plugin for DeepSeek Harness 0.3"></a>
  <a href="https://github.com/Ephemeral-AI-Lab/layerfs"><img src="https://img.shields.io/badge/built%20on-LayerFS%202.0-2f6fde.svg" alt="Built on LayerFS 2.0"></a>
  <img src="https://img.shields.io/badge/node-%E2%89%A524.22.3-339933.svg?logo=node.js&logoColor=white" alt="Node 24.22.3 or newer">
  <img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT license">
  <a href="https://discord.gg/8mmAMCDc2"><img src="https://img.shields.io/badge/Discord-join-5865F2.svg?logo=discord&logoColor=white" alt="Discord"></a>
</p>

## Get started

**1. Install.** Hand this prompt to your coding agent (Claude Code, Codex) on the computer
that will run DeepSeek Harness:

```text
Install LayerFS × DSH on this computer: LayerFS, DeepSeek Harness, and the dsh-layerfs
plugin loaded into DSH's cordis bundle.

1. LayerFS: follow https://github.com/Ephemeral-AI-Lab/layerfs#install and the install
   guide it links, steps 1 to 6. Do step 3 too (seal the Linux bundle): Docker Sandboxes
   need it. Docker must be running. Keep the absolute path of the `layerfs` it built.
   In step 6, copy `develop-in-layerfs` into `~/.agents/skills/`, where DeepSeek
   Harness agents find it.
2. DeepSeek Harness 0.3.0-rc.1 on Node 24.22.3 or newer:
   https://github.com/deepseek-ai/deepseek-harness#run
3. dsh-layerfs: clone https://github.com/Ephemeral-AI-Lab/dsh-layerfs, run `npm install`
   and `node scripts/build.mjs` in it, then load it into the cordis bundle of DSH's `web`
   profile: `dsh plugin --profile web add link:<absolute path of the clone>`. DSH applies
   its cordis.patch.yml when the bundle loads.
4. Start `dsh web` with DSH_LAYERFS_CLI=<the layerfs from step 1>. Open it, press LayerFS
   in the sidebar, and check that Home opens with no "LayerFS isn't set up yet" card and
   that the docker machine is listed. If Set up LayerFS opens, follow it.

Ask me before every sudo command, system package and Docker image pull. Stop at the
first refusal and show it to me. Report the LayerFS commit (`layerfs --version`), the DSH
version and the URL `dsh web` printed.
```

**2. Your first project.** In DSH, start a new session and send it this prompt:

```text
Use LayerFS through "$DSH_LAYERFS_CLI" and follow its develop-in-layerfs skill. Make a
small project to try it on Docker with a SQLite Store:

1. Start the docker machine if it is stopped.
2. Create a SQLite Store `hello`, import a new project `hello/app` into it (a README.md and
   a tiny Node.js program with one `node --test` test), and move the Store to docker.
3. Create a Sandbox `hello-box` on docker. Fork a Branch `first-task` from main, mount it in
   hello-box, run the test there, add one small feature with its test, run the tests
   again, commit, and unmount.
4. Tell me the Branch, its Commit and the test results.
```

The session is now bound to `hello/app`: its header shows the project picker, and its
**Trajectory**, **Files**, **History** and **Workspaces** tabs show what the agent did. The
project is also on **LayerFS › Home**. The manual steps are under [Install](#install).

**Watch it.** A three-minute tour (2:50): the pages, then making a Store, a project, a
Sandbox and a Workspace, then what an agent's conversation shows.

<p align="center">
  <a href="docs/guide/video/feature-tour.mp4"><img src="docs/guide/video/feature-tour.png" alt="Watch the three-minute tour of LayerFS × DSH" width="720"></a>
</p>

## Sessions use projects

There is one kind of conversation: an ordinary DSH session, in a DSH workspace, with
whatever mode you pick and DSH's own tools. LayerFS is something a session **uses**: its
agent runs `"$DSH_LAYERFS_CLI"` (or the Node SDK) on a project, and from that call on the
session is **bound** to the project. A session can use no project, one, or several.

- **Only calls bind.** Naming a project in a message binds nothing; a refused call binds
  nothing. A read binds too.
- **Agents follow LayerFS's own skill,**
  [`develop-in-layerfs`](https://github.com/Ephemeral-AI-Lab/layerfs/blob/main/skills/develop-in-layerfs/SKILL.md):
  they fork a task Branch before they write and never write `main`. The plugin adds no
  preset and no skill of its own.
- **Every session has the CLI.** Bound or not, its bash has `DSH_LAYERFS_CLI`,
  `DSH_LAYERFS_SDK`, `DSH_LAYERFS_CALLER` and `DSH_LAYERFS_TAG`.
- **A turn that wrote a Branch leaves a checkpoint,** which the session can fork or restore
  from. History is never rewritten: a restore forks a new Branch.

A session that never used LayerFS looks like stock DSH. Once bound, its header gains a
project picker and its tab row LayerFS's tabs:

<p align="center">
  <img src="docs/guide/img/readme-conversation.png" alt="A session bound to two projects: the project picker beside the mode, and the Trajectory, Files, History, Workspaces and Stats tabs" width="860">
</p>

| # | Part | What it shows |
| --- | --- | --- |
| 1 | Project picker | The active project and every project the session used, newest call first |
| 2 | Trajectory | Each tool call, the LayerFS calls it made and the versions they saved; replaces DSH's own Trajectory tab |
| 3 | Files | The active project's files, on the Branch the session last wrote |
| 4 | History | The project's Branches and Commits as a graph |
| 5 | Workspaces | The Workspaces the session's agents mounted, and the commands run there |
| 6 | Stats | The project's storage numbers |

## One row in the sidebar

LayerFS has a single row in DSH's sidebar. It opens **Center**, which starts on **Home**:

<p align="center">
  <img src="docs/assets/readme/home.png" alt="Center on Home: the LayerFS sidebar row, the navigation bar, the Projects, Stores and Machines tabs, the LayerFS × DSH head card and the projects table" width="860">
</p>

<sub>1 the LayerFS row · 2 the navigation bar: back, where you are, search, <b>Jump to</b>, <b>Add</b> ·
3 the tabs · 4 the head card: what needs you, <b>Logs</b>, <b>Settings</b> · 5 every project with its
Store, activity, history and size.</sub>

| Page | Open it to… |
| --- | --- |
| [Home](docs/guide/home.md) | see every project, Store, machine and backup bucket, and what needs you |
| [Project](docs/guide/project.md) | browse files and history at any Commit, compare, mount a Workspace, start a **New session**, see which sessions used it |
| [Store](docs/guide/store.md) | look after a SQLite or PostgreSQL Store: size, projects, connection, moves between machines, backups |
| [Machine](docs/guide/machine.md) | start and stop the host, Docker and Lima machines; Sandboxes and their Workspaces, images, disk space |
| [Sandbox](docs/guide/sandbox.md) | mount Workspaces, run commands in a terminal, see and commit changes |
| [Bucket](docs/guide/bucket.md) | see what a backup bucket (Cloudflare R2, MinIO) holds, and restore a Store from it |
| [Doctor](docs/guide/health.md) · [Logs](docs/guide/logs.md) | check that everything is healthy; see each LayerFS call a click ran, and why |

Every button runs the pinned `layerfs` CLI as `layerfs <family> <call>`:
[cli-map.md](docs/guide/cli-map.md) lists them all. The
[guide](docs/guide/README.md) walks through every page, with five
[tutorials](docs/guide/README.md#tutorials).

<a id="install"></a>
## Install

The steps the [install prompt](#get-started) follows, by hand. Three parts: LayerFS, DeepSeek Harness, and this plugin. The plugin pins no LayerFS version;
it runs the build you name, and it tracks the latest LayerFS
[`main`](https://github.com/Ephemeral-AI-Lab/layerfs/tree/main).

### 1. LayerFS

Follow LayerFS's [install guide](https://github.com/Ephemeral-AI-Lab/layerfs/blob/main/docs/install/README.md),
steps 1 to 6. Seal the Linux bundle (its step 3) if you will use Docker or Lima machines,
and put `develop-in-layerfs` in `~/.agents/skills/` (its step 6) so DSH agents find it.
Add `--release` to the build for faster Docker Workspaces. Keep the path of the `layerfs`
it built, such as `~/layerfs/target/debug/layerfs`: the daemon and the bundle are found
beside it.

### 2. DeepSeek Harness 0.3

Node 24.22.3 or newer, and DSH `0.3.0-rc.1` (this plugin needs `>=0.3.0-rc.1 <0.4.0`). See
[Run DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness#run).

### 3. The plugin

`lib/` is not committed, so build after cloning. The `@deepseek-ai` packages come from the
public npm registry.

```bash
git clone https://github.com/Ephemeral-AI-Lab/dsh-layerfs.git
cd dsh-layerfs && npm install && node scripts/build.mjs
dsh plugin --profile web add link:$PWD
```

Start `dsh web` and open the **LayerFS** row in the sidebar. **Set up LayerFS** opens on its
own the first time: under **Runtime**, press **Change version**, give the `layerfs` from
step 1 (or its build folder) and press **Use this build**; then check the LayerFS folder
and the machine types ([Set up LayerFS](docs/guide/entry-points.md#set-up-layerfs)). Only
that CLI path is saved, in the plugin's `runtime.json`. Or start `dsh web` with
`DSH_LAYERFS_CLI=<path to layerfs>`.

Agents that import the LayerFS Node SDK need it installed from a sealed build of the same
commit: `node scripts/install-sdk.mjs <sealed build folder>` (the folder
`python3 tools/worktree.py build --platform macos` prints in the LayerFS clone).

### Updating

When LayerFS `main` moves, pull and build again (and seal the bundle again). Each Docker or
Lima machine moves to the new build at its next **Start** on its page, which closes its
Sandboxes and their Workspaces. Restart `dsh web` when this plugin's host code changed.

## Configuration

The `layerfs` row in [`cordis.patch.yml`](cordis.patch.yml) takes:

| Key | Default | Meaning |
| --- | --- | --- |
| `folder` | `DSH_LAYERFS_FOLDER`, then the `$DSH_HOME/layerfs.json` pointer, then `~/.layerfs` | The LayerFS folder (LayerFS's root). LayerFS's home is found in it ([layerfs-folder](docs/specs/layerfs-folder.md)) |
| `state` | `DSH_LAYERFS_STATE`, then `<folder>/dsh` | This plugin's own state: the runtime pin, session records, scratch |
| `cli` | the saved `runtime.json`, then `DSH_LAYERFS_CLI` | The `layerfs` CLI to run. There is no `PATH` lookup: with none, Set up LayerFS asks for one |
| `cacheHome` | the saved setting, then `DSH_LAYERFS_CACHE_HOME`, then `XDG_CACHE_HOME` | Where prepared VM images are read (`<cacheHome>/layerfs/machine-images`, built by LayerFS `tools/machine_image.py`). Without one, a new Lima machine boots the stock Ubuntu image, more slowly |
| `secrets` | `DSH_LAYERFS_SECRETS`, then `<home>/secret` | Where passwords and bucket keys entered in the app are saved, as owner-only files LayerFS reads through `file:` references |
| `checkpoints` | `turn` | `off` turns off the checkpoint at the end of each turn |
| `idleMinutes` | `30` | Close an idle session's Sandbox after this many minutes (`0`: never) |

The patch also replaces one DSH row: `sandbox-policy` becomes `layerfs-sandbox-policy`, which
resolves every session as the stock policy does and adds the LayerFS paths
`$DSH_LAYERFS_CLI` writes under. Session logs stay in DSH's own store; the plugin keeps
only its records (receipts, checkpoints, bound projects) in `<state>/sessions/<id>/`.

## Development

```bash
npm install && node scripts/build.mjs
npx tsc -p tsconfig.json
node --test test/*.test.mjs
```

Read [AGENTS.md](AGENTS.md) first: its hard rules (DSH is never modified; everything is a
cordis plugin), the private side server (`scripts/dev.mjs`) and the e2e tests. The design is
in [docs/specs](docs/specs/), starting with
[sessions-bind-by-use](docs/specs/sessions-bind-by-use.md).

## Learn more

| | |
| --- | --- |
| Guide | [UI guide](docs/guide/README.md) · [中文指南](docs/guide/zh/README.md) · [Tutorials](docs/guide/README.md#tutorials) · [Every interaction and its LayerFS call](docs/guide/cli-map.md) |
| Specs | [Sessions bind by use](docs/specs/sessions-bind-by-use.md) · [Conversation views](docs/specs/conversation-views.md) · [The LayerFS folder](docs/specs/layerfs-folder.md) · [Progress and Stop](docs/specs/progress-and-stop.md) |
| LayerFS | [LayerFS](https://github.com/Ephemeral-AI-Lab/layerfs) · [Install guide](https://github.com/Ephemeral-AI-Lab/layerfs/blob/main/docs/install/README.md) · [develop-in-layerfs skill](https://github.com/Ephemeral-AI-Lab/layerfs/blob/main/skills/develop-in-layerfs/SKILL.md) · [layerfs.ai](https://layerfs.ai/) |
| DSH | [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) |

## License

MIT, as [`package.json`](package.json) declares.
