<!-- source: 9d7d2ff57c2c -->
# DSH 中的 LayerFS：界面指南

> 截图来自一个正在使用的 LayerFS 主目录，应用是当前版本；私有地址和文件夹已打码。

dsh-layerfs 把 LayerFS 加进了 DeepSeek Harness（DSH）网页应用。LayerFS 把项目文件放在 Store 里，每一次改动都记录成某个分支上的一个提交。智能体在你机器上的 Sandbox 里干活。DSH 还是原来那个聊天应用：每个对话都是普通的 DSH 会话，LayerFS 只是多加了一个侧边栏行，给用到项目的会话加了一个项目选择器和一组标签页，以及窗口周围的几个控件。

这份指南逐页介绍界面。每一页都会讲：这一页是做什么的，每个组件显示什么，每个操作会发生什么，以及背后运行的是哪条 LayerFS CLI 调用。

## 教程

五篇上手教程（目前只有英文）。第 1、2 篇按顺序做；第 3、4、5 篇可以单独做：

1. [第一个项目：由一组智能体构建](../tutorials/01-first-project.md)：在 Docker 上用 SQLite Store 建一个项目，从项目页开始一个会话，让一个智能体和三个子智能体构建一个小程序，每个子智能体在自己的 Workspace 里。
2. [审阅团队的工作](../tutorials/02-review.md)：轨迹、历史、文件和日志；在你自己的 Sandbox 里做一次自己的修改；发布到 `main`。
3. [机器和 Store：你的项目放在哪里](../tutorials/03-machines-and-stores.md)：添加一台机器，让两台机器共用一个 PostgreSQL Store，把 SQLite Store 移到另一台机器。
4. [代码的导入和导出](../tutorials/04-code-in-and-out.md)：导入一个文件夹，不开对话直接在上面工作，看看空间都花在哪里，导出一个版本，再压缩 Store。
5. [并行尝试](../tutorials/05-parallel.md)：派生一个对话，在分屏视图里并排运行两个 Workspace，再在历史里看到这一切。

## 怎么读这份指南

- **位置用路径表示**，比如 `LayerFS › 主页 › Store › tutorial › tiny-site`。DSH 没有 URL，所以靠路径找到一个地方。菜单写成 `⋯ › 推送到…` 这样。
- **截图带编号。** 每个编号对应图片下方表格中的一行。
- **每个操作都写明它的 LayerFS 调用**，放在“LayerFS 调用”一列里，比如 `store move`。“(读取)”标出视图为了绘制自己而读取的内容，`—` 表示没有调用（结果来自主机内存，或来自你的浏览器记住的内容）。[cli-map.md](cli-map.md) 把所有操作列在一处。
- **用词以界面为准。** 按钮用 **粗体**，先写中文界面上的文字，括号里附英文，因为截图是英文界面。
- 截图展示的是一个正在使用的主目录：[教程](#tutorials)里的 Store `tutorial`（项目 `tiny-site` 及其团队会话）、小示例 Store `hostmode-demo`（项目 `notes`），以及机器 `docker` 和 `macos-host`。讲会话的几页（本页、[入口](entry-points.md)、[对话](conversation.md)）用的是指南自己的示例数据：Store `guide-notes`（项目 `handbook`）和 `demo-starter`（项目 `bookshelf`），以及一个同时用过这两个项目的会话 **Handbook notes**。

## 会话使用项目

对话只有一种：普通的 DSH 会话。它属于某个 DSH 工作区文件夹，用你选的任何模式（预设）运行，保留 DSH 自己的工具。LayerFS 是会话**使用**的东西：会话的智能体在某个项目上运行 `"$DSH_LAYERFS_CLI"`（或 Node SDK），从这次调用起，会话就**绑定**到这个项目。一个会话可以不用项目，也可以用一个或多个（比如源码项目和它的构建产物，或两个 Store）。

- **只有调用才会绑定。** 会话（或它的某个子智能体）发起的调用点名了一个项目、且 LayerFS 没有拒绝，这个项目才算绑定。在消息里提到项目名不会绑定任何东西，名字写错而被拒绝的调用也不会。
- **读取也算绑定。** 只读过某个项目的会话也绑定到它，只是没有写过分支。
- **智能体派生自己的分支。** 智能体遵循 LayerFS 自带的技能 `develop-in-layerfs`：写入前先派生一个任务分支，从不写 `main`。会话按项目记下它最近写入的分支，以及它最近一次调用的时间。
- **项目以创建时间区分。** 项目被删除，或者它的名字被一个新项目重新使用时，会话在列表里保留旧项目，显示为灰色的已移除；新项目不会列出旧会话。
- **每个会话都有 CLI。** 无论是否绑定，会话的 bash 里都有 `DSH_LAYERFS_CLI`、`DSH_LAYERFS_SDK`、`DSH_LAYERFS_CALLER` 和 `DSH_LAYERFS_TAG`，系统提示里有一段简短的 `layerfs:cli` 说明，指引智能体去用 `develop-in-layerfs`。插件不添加自己的预设，也不添加自己的技能。

从没用过 LayerFS 的会话看起来和原版 DSH 一样。一旦绑定，它的头部会多出项目选择器，标签页行会多出 LayerFS 的标签页：

![绑定到两个项目的会话：模式旁边的选择器，以及 LayerFS 标签页](../img/readme-conversation.png)

| # | 部分 | 显示内容 | 页面 |
|---|---|---|---|
| 1 | 项目选择器 | 当前项目（`guide-notes/handbook`）及它在列表中的位置（**1/2**）；菜单列出会话用过的每个项目，最近调用的在前，还有 **打开项目页面**（Open project page） | [对话 › 项目选择器](conversation.md#project-picker) |
| 2 | 轨迹（Trajectory） | 每次工具调用、它发起的 LayerFS 调用（标有所属项目），以及留下的版本。取代 DSH 自带的轨迹标签页 | [对话](conversation.md#trajectory) |
| 3 | 文件（Files） | 当前项目的文件，在会话最近写入的分支上 | [对话](conversation.md#files) |
| 4 | 历史（History） | 当前项目的分支和提交，打开 **本会话的**（By this session） | [对话](conversation.md#history) |
| 5 | 工作区（Workspaces） | 会话的智能体挂载的 Workspace，以及在里面运行过的命令 | [对话](conversation.md#workspaces) |
| 6 | 统计（Stats） | 当前项目的存储数据 | [对话](conversation.md#stats) |

要在某个项目里开始工作，在项目页（主页上按它的一行就能打开）里按 **新建会话**（New session）：会打开一个普通会话，草稿里写着这个项目的名字；在你发送、且智能体的调用用到这个项目之前，什么都不会发出，也不会绑定。也可以让任意一个会话去处理某个项目。项目页的 **会话**（Sessions）标签页列出用过它的每个会话。

## 各个概念

```mermaid
flowchart LR
  M["机器<br/><small>主机、Docker、Lima 虚拟机</small>"] -- "托管" --> S["Store<br/><small>SQLite 或 PostgreSQL</small>"]
  S -- "包含" --> P["项目"]
  P -- "拥有" --> B["分支和提交"]
  X["Sandbox"] -- "运行在" --> M
  X -- "挂载" --> W["Workspace<br/><small>一个可写的分支</small>"]
  W -- "是其分支" --> P
  C["会话"] -- "通过 CLI 使用" --> P
  C -- "工作于" --> X
```

| 术语 | 含义 |
|---|---|
| 机器 | LayerFS 运行的地方。主机（macOS 上为 **macos-host**，Linux 上为 **linux-host**）就是这台电脑。Docker 和 Lima 机器是 LayerFS 负责启动和停止的 Worker。 |
| Store | 存放项目的数据库。SQLite Store 位于某一台机器上，可以在机器之间推送、拉回或移动。PostgreSQL Store 位于数据库服务器上。 |
| 项目 | 一棵文件树，有自己的分支和提交。项目存放在 Store 里。 |
| 分支、提交 | 每次保存都是一个提交。`main` 是项目的主线，侧分支承载进行中的工作。 |
| Sandbox | 机器上一个隔离的地方，命令在这里运行。它不属于任何项目：任何项目的 Workspace 都可以挂载在里面。 |
| Workspace | 以可写方式挂载在 Sandbox 里的一个分支。命令在这里运行，**提交…**（Commit…）保存改动。 |
| 会话 | 一个 DSH 对话，属于某个 DSH 工作区。它绑定到它自己的 CLI 或 SDK 调用用过的每个 LayerFS 项目（可以没有、一个或多个）；它的 LayerFS 工作都经过 `"$DSH_LAYERFS_CLI"`。 |

## 地图

LayerFS 在 DSH 侧边栏里只有一行。它打开 **Center**：一个页面一次显示一个地方，顶部有自己的导航栏。Center 从 **主页**（Home）开始。

![Center 的主页（带编号）](../img/readme-center.png)

| # | 组件 | 说明 | 页面 |
|---|---|---|---|
| 1 | LayerFS 行 | 侧边栏里打开 Center 的那一行 | [入口](entry-points.md#sidebar-layerfs-row) |
| 2 | 导航栏 | 后退和前进、当前位置、页面搜索、**跳转到**（Jump to）、**添加**（Add）；在其他页面还有 ⋯ **更多**（More）（日志、设置、刷新） | [主页 › 导航栏](home.md#nav-bar) |
| 3 | 标签页 | **项目**（Projects）、**存储**（Stores）、**机器**（Machines），右侧是当前标签页的添加按钮 | [主页](home.md) |
| 4 | 头部卡片 | LayerFS × DSH、最需要你处理的事、**日志**（Logs）、**设置**（Settings）和刷新 | [主页 › 头部卡片](home.md#head-card) |
| 5 | 项目表 | 每个项目及其 Store、活动、历史和大小 | [主页 › 项目](home.md#projects) |

```mermaid
flowchart TD
  SB["DSH 侧边栏"] --> L["LayerFS 行"]
  SB --> SL["DSH 的会话列表<br/><small>每个会话，无论是否绑定</small>"]
  SL --> CV
  L --> H["主页<br/><small>项目 · Store · 机器</small>"]
  H --> ST["Store<br/><small>项目 · 用量 · 机器 · 活动</small>"]
  H --> MA["机器<br/><small>工作区 · Store · 镜像</small>"]
  H --> PR["项目<br/><small>文件 · 历史 · 工作区 · 会话 · 统计</small>"]
  ST --> PR
  MA --> WK["某个 Sandbox 的 Workspace<br/><small>终端 · 更改 · 文件</small>"]
  PR --> WK
  H --> DB["诊断栏<br/><small>诊断此主机、运行诊断、检查完整性</small>"]
  H --> LG["日志"]
  H --> SU["设置 LayerFS 对话框"]
  PR -- "新建会话" --> CV["绑定到项目的会话<br/><small>选择器 · 轨迹 · 文件 · 历史 · 工作区 · 统计</small>"]
  CV -- "打开项目页面" --> PR
```

有些标签页只在适用时出现。主机（`macos-host`）有 **概览**（Overview）、**工作区**（Workspaces）、**存储**（Stores）、**机器**（Machines）和 **日志**（Logs）；Docker 或 Lima 机器有 **工作区**（Workspaces）、**存储**（Stores）和 **镜像**（Images）。SQLite Store 的 **机器**（Machine）标签页在 PostgreSQL Store 上变成 **机器**（Machines），列出它的 Sandbox 在哪些机器上运行。Sandbox 没有自己的页面：它的 Workspace 在所在机器的 **工作区**（Workspaces）标签页上。每个页面在这个浏览器里都会重新打开你上次停留的标签页。

## 页面

| 页面 | 打开它来…… | 位置 |
|---|---|---|
| [入口](entry-points.md) | 在 DSH 窗口里找到 LayerFS：侧边栏行、会话头部的项目选择器、从项目新建会话、设置对话框和项目对话框 | DSH 窗口 |
| [主页](home.md) | 一次看到全部：项目、Store、机器，以及需要你处理的事 | `LayerFS › 主页` |
| [Store](store.md) | 照看一个 Store：大小、项目、连接，以及在机器之间移动 | `LayerFS › 主页 › Store › <store>` |
| [项目](project.md) | 浏览项目的文件和历史、挂载它的 Workspace，以及它的数据 | `LayerFS › … › <store> › <project>` |
| [存储桶](bucket.md) | 查看备份存储桶里有什么：每个文件的 Store 和状态、没有 Store 使用的文件、恢复为… | `LayerFS › 主页 › 存储桶 › <bucket>` |
| [机器](machine.md) | 管理一台机器：电源、就绪情况、Sandbox 及其 Workspace、Store、镜像和它的日志 | `LayerFS › 主页 › 机器 › <machine>` |
| [Sandbox](sandbox.md) | 在 Sandbox 里工作：挂载 Workspace、运行命令、查看并提交更改；Sandbox 停止后，看看还剩下什么 | `LayerFS › 主页 › 机器 › <machine>` 的工作区标签页 |
| [对话](conversation.md) | 跟进一个用过项目的会话：选择器、轨迹、文件、历史、Workspace 和数据 | 一个绑定到项目的会话 |
| [诊断](health.md) | 检查 LayerFS 及其运行的一切是否健康 | 各个诊断按钮，以及导航栏下方的诊断栏 |
| [日志](logs.md) | 查看应用发起的每条 LayerFS 调用，以及原因 | `LayerFS › 日志` |
| [组件](components.md) | 一次读懂多个页面共用的部件 | — |

## 我想……

| 我想…… | 去这里 | 背后的调用 |
|---|---|---|
| 第一次设置 LayerFS，或更换它的运行时或文件夹 | [入口 › 设置 LayerFS](entry-points.md#set-up-layerfs) | `home get`、`home init` |
| 在项目里开始一个对话 | [项目页](project.md#sessions)上的 **新建会话**（New session）（在[主页](home.md#projects)上按它的一行就能打开）；或者让任意一个会话去处理这个项目（[入口 › 从项目新建会话](entry-points.md#new-session-from-a-project)） | —（一份草稿；由智能体自己的调用绑定项目） |
| 查看哪些会话用过某个项目 | [项目 › 会话](project.md#sessions) | —（绑定表） |
| 创建项目，或把文件夹导入成项目 | [入口 › 项目对话框](entry-points.md#project-dialog) | `store create`、`project init`、`store move` |
| 查看项目在任意提交时的样子 | [项目 › 文件](project.md#files)和[历史](project.md#history) | `file list`、`file read`、`commit list`、`commit diff` |
| 逐条跟进智能体做了什么 | [对话 › 轨迹](conversation.md#trajectory) | —（会话自己的日志） |
| 把 Store 移到另一台机器 | [Store 菜单](components.md#store-menu) | `store move`（两次，经由主机） |
| 连接 PostgreSQL 数据库 | [Store › PostgreSQL Store 页面](store.md#postgresql-store-page) | `store connect`、`store attach`、`store doctor` |
| 启动、停止或修复机器 | [机器](machine.md)、[机器菜单](components.md#machine-menu) | `machine start`、`machine stop` |
| 创建 Sandbox 并在里面运行命令 | [机器 › 工作区](machine.md#workspaces)、[Sandbox › 工作区](sandbox.md#workspaces) | `sandbox create`、`workspace mount`、`workspace exec`、`workspace commit` |
| 看每个 Sandbox 在做什么，以及停止的 Sandbox 留下了什么 | [机器 › 工作区](machine.md#workspaces)、[Sandbox › 意外停止](sandbox.md#stopped-unexpectedly) | `sandbox get`、`workspace status`、`machine stats --with space` |
| 释放机器上的磁盘空间 | [机器 › 磁盘空间](machine.md#disk-space-dialog)、[镜像](machine.md#images) | `machine stats --with space`、`machine prune` |
| 找出问题并修复 | [诊断](health.md)、[待处理提示](components.md#needs-you-notices) | `<family> doctor`，然后执行 LayerFS 给出的修复 |
| 看一次点击运行了哪条 LayerFS 调用 | [日志](logs.md) | —（读取调用日志） |

## 每个按钮背后

每次点击都会调用 dsh-layerfs 主机上的一个路由，路由再以 `layerfs <family> <call>` 的形式运行固定版本的 `layerfs` CLI。

- [cli-map.md](cli-map.md) 列出每个操作、它调用的路由，以及背后的 LayerFS 调用。
- [cli-routes.md](../cli-routes.md) 是完整的路由表，由主机代码生成。
- [日志](logs.md) 显示一次点击实际运行的调用，并标注它所属的会话。可以用它来核对。

## 保持指南更新

[CONTRIBUTING.md](CONTRIBUTING.md) 里有页面模板、LayerFS 调用列的规则，以及重新截图和重新生成路由表的命令。
