<!-- source: 0957bfc820e2 -->
# Sandbox

> **位置：** `LayerFS › 主页 › 机器 › <machine> › Workspace` · **打开方式：** 机器页的 **Workspace**（Workspaces）标签（Sandbox 没有自己的页面）、跳转到里的一个 Sandbox（**Sandbox**（Sandboxes）分组）或 Sandbox 列表里的一个 Sandbox（一行或它的名称）、项目或对话的工作区标签里的 **在机器页打开**（Open on machine page） · **源码：** 见文末

Sandbox 是一台机器上一个隔离的、用来运行命令的地方：它挂载 Workspace（把某个项目的一个分支作为文件夹），
并在其中运行命令。Sandbox 不属于任何项目：任何项目的 Workspace 都可以挂载进来。Sandbox 都在它所在机器的
**Workspace**（Workspaces）标签上：机器上的每个 Sandbox 是左侧列表里的一个标题，下面是它的 Workspace；
右侧显示所选 Workspace 的终端、更改和文件。你在这里挂载 Workspace、在其中运行命令、查看并提交改动、
卸载它，也在这里新建和删除 Sandbox。

## Workspace

![docker › Workspace，带编号标注](../img/sandbox-workspaces.png)

| # | 组件 | 说明 |
|---|---|---|
| 1 | **单个**（Single）/ **分屏**（Split） | 一次看一个 Workspace，或最多四个并排（[分屏](#split)）；按机器记在这个浏览器里。有两个 Workspace 之后才出现 |
| 2 | **+** **挂载 Workspace**（Mount a Workspace） | 打开[挂载 Workspace](#mount-a-workspace)，不预选 Sandbox |
| 3 | Sandbox 标题 | 一个折叠箭头、Sandbox 的图标（角上的圆点表示状态；未就绪时后面跟着状态文字：**正在启动…**（Starting…）、**已停止**（Stopped）、**损坏**（Broken）、**失败**（Failed））、名称，以及悬停时出现的 ⋯（[Sandbox 菜单](#sandbox-menu)） |
| 4 | Workspace 行 | 名称、项目（列表跨多个项目时）、挂载后分支有了新提交时显示 **↗**，以及用琥珀色数字表示的未提交改动数（等待合并时显示 **!**）；运行命令时显示一个圆点和正在运行的程序。悬停（或聚焦）时显示它的卡片 |
| 5 | 窗格头部 | 所选 Workspace 的名称、项目、分支（用它在历史里的泳道颜色；与名称相同时不显示）和它所基于的提交（挂载后分支有了新提交时为琥珀色并带 **已前进**（moved））、**提交**（Commit，有改动后才出现）和它的 ⋯（[Workspace 菜单](#workspace-menu)） |
| 6 | **终端**（Terminal）· **更改**（Changes）· **文件**（Files） | 窗格的三个视图；每次选中 Workspace 时显示终端 |
| 7 | 记录 | 在这里运行过的命令（本应用和智能体运行的），每条带时间、时长、**退出码 *n***（exit *n*）/ **成功**（ok）/ **已取消**（cancelled）、命令本身和输出 |
| 8 | 提示符 | **$** **输入命令**（Type a command），末尾是 **空闲**（Idle）/ **运行中**（Running）和 **键盘快捷键**（Keyboard shortcuts，?） |

提示符末尾的 **空闲** / **运行中** 的提示里写着正在运行什么，以及 **CPU** 和 **内存**（Memory）。

列表头部写着 **Workspace** *n*（这台机器上全部 Workspace 的数量）；超过六个时出现 **筛选工作区**（Filter
Workspaces）输入框，按名称、项目和分支匹配。每个 Sandbox 标题下面是它的 Workspace，最新挂载的在前，可以折叠到
只剩标题（附数量）。没有 Workspace 的就绪 Sandbox 以小块的形式放在列表下方的 **空闲的 Sandbox**（Idle Sandboxes）
里，小块上的 **+** 在其中挂载一个 Workspace（悬停时出现它的 ⋯）。正在新建的 Sandbox 会立刻
出现，显示 **正在启动…**；创建失败的仍占着位置，显示 **失败**、原因、**重试**（Retry）和 **忽略**（Dismiss）。
LayerFS 仍然列出、但它的 Sandbox 已不再持有的 Workspace 显示 **当前未挂载**（Not mounted now）
（它的 Store 在那里的 daemon 已经结束），附 **重试**，以及用来去掉它的 **卸载…**（Unmount…）。

Workspace 行的卡片显示它的 **项目**（Project）、**分支**（Branch）、**提交**（Commit，附 **分支最新**，或挂载后
分支有了新提交）、**改动**（Changes）、**挂载**（Mounted，何时、由谁挂载）和 **命令**（Commands，谁运行过、
最后一次是何时）。

没有 Sandbox 的机器显示 **还没有 Sandbox**（No Sandboxes yet），附 **在此新建 Sandbox**（New Sandbox here）；
从 Sandbox 链接（跳转到、Sandbox 列表里的一行）进来时，会选中那个 Sandbox 最新的 Workspace 并标出它的标题。

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 列表 | 机器上的每个 Sandbox 和它的 Workspace | 点一行，或按 ↑/↓（Home/End）→ 切到那个 Workspace；折叠箭头折叠一个 Sandbox | `sandbox list` (读取，来自机器视图)，然后每个 Sandbox 一次 `sandbox get` (读取，每 15 秒一次，每次改动后再读一次) | 没有任何 Sandbox 持有 Workspace 时显示 **尚未挂载 Workspace。**（No Workspaces mounted yet.）；**没有匹配的工作区**（No Workspace matches） |
| Workspace 行 | 名称、项目、**↗**、改动数、正在运行的程序 | 悬停或聚焦 → 它的卡片 | `sandbox get` (读取)；还没打开过的 Workspace 的改动数：`workspace status` (读取，在后台，每次挂载一次) | **当前未挂载**（Not mounted now） |
| 窗格头部 | 名称、项目、分支（按使用绑定之前的会话分支显示为它所属对话的标题）、提交、更改标签上的 **n** | **提交** → [提交对话框](#commit-dialog) | `workspace commit` | 有改动后才显示 **提交**；Sandbox 无法连接时不可用，提示 **无法连接此 Sandbox，无法提交。**（The Sandbox can’t be reached, so nothing can be committed.）；提交后几秒内显示 **已提交 *id***（Committed *id*，或 **没有可提交的更改**（Nothing to commit）） |
| 终端 | 记录和提示符 | Enter 运行这一行；Shift+Enter 换行；↑/↓ 翻之前的命令；Ctrl+R 搜索它们；Tab 补全路径；Ctrl+C 取消正在运行的命令（或清空当前行）；Ctrl+L 清屏；命令上的 **再次运行**（Run again）；**展开另外 *n* 行输出**（Show *n* more lines of output） | `workspace exec`；Ctrl+C：`workspace cancel --exec` | 为空时显示 **运行一条命令，其输出会显示在这里**（Run a command; its output appears here）和几条入门命令；Sandbox 不应答时显示 **无法连接此 Sandbox，命令无法运行。**（The Sandbox can't be reached, so commands can't run.） |
| **全部**（All）/ **智能体**（Agents）/ **我的**（Mine） | 记录里显示谁的命令；智能体在这里运行过命令后才出现 | 点击 → 切到那个筛选 | — | |

终端是一份记录，不是实时 shell：每一行都作为一次 `workspace exec` 运行。其他客户端启动的命令（智能体的
CLI 调用、某个对话）也会出现在记录里，并注明是谁运行的；状态行会写出它们（悬停显示
**由其他客户端启动，只能在启动它的地方取消。**（Started by another client. It can be cancelled only where it was started.））。

### 更改

![Workspace 的更改视图](../img/sandbox-changes.png)

**更改**（Changes）*n* **自 *commit* 起**（since *commit*），附重新读取（↻）：未提交的文件按 修改、新增、删除
分组（还有更多时显示 **加载更多**（Load more）），以及所选文件的逐行差异 **已提交 → 现在**（Committed → now）
（连续未改动的部分折叠为 ***n* 行未改动**（*n* unchanged lines））。没有改动时显示 **没有未提交的更改**
（No uncommitted changes）。视图较窄时，差异放到列表下方。

| 组件 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|
| 改动的文件 | 点击 → 它的差异 | `workspace changes`、`file read --at` (读取) | **新文件**（New file）、**已删除 · 提交时的内容**（Removed · as committed）、**不是文本 · *大小* → *大小***（Not text · *size* → *size*）、**只比较前 *n* 行**（Only the first *n* lines are compared） |
| ↻ | 重新读取改动 | `workspace changes` (读取) | |

### 文件

![Workspace 的文件视图](../img/sandbox-files.png)

**文件**（Files）：Workspace 当前的一个文件夹，带路径和用来返回上级的 `..`；有改动的条目标 **A**、**M** 或
**D**（加删除线），文件夹会显示其下有多少改动。所选文件显示在右侧；修改过的文件可以切换为 **当前**（Now）或
**差异**（Diff）。

| 组件 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|
| 条目 | 文件夹 → 打开它；文件 → 显示它 | `file list --at`、`workspace changes --path`、`file read` (读取) | **空文件夹**（Empty folder）、**显示前 *n* 项**（Showing the first *n* entries）、**选择一个文件查看**（Pick a file to see it） |
| **当前**（Now）/ **差异**（Diff） | 显示文件现在的样子，或与已提交版本的差异 | `file read --at` (读取) | |
| ↻ | 重新读取文件夹 | `file list --at` (读取) | |

### Workspace 菜单

![Workspace 的 ⋯](../img/sandbox-ws-menu.png)

窗格头部的 ⋯：**复制路径**（Copy path，复制挂载文件夹；提示 **已复制路径**（Path copied））、
**在机器页打开**（Open on machine page，只在窗格不在它的机器页上时出现：项目或对话的工作区标签），以及
**卸载…**（Unmount…）。

| 组件 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|
| **复制路径**（Copy path） | 复制 Workspace 的文件夹路径 | — | |
| **卸载…**（Unmount…） | 你挂载的、干净的、没有命令在运行的 Workspace：立即卸载。否则先询问：[卸载对话框](#unmount-dialog) | `workspace unmount` | Sandbox 无法连接时不可用 |

### 卸载对话框

![卸载一个有改动的 Workspace](../img/sandbox-unmount.png)

**卸载 *name*？**（Unmount *name*?）列出会失去什么：***n* 处未提交的更改将丢失。**（*n* uncommitted changes will be lost.，
或 **未提交的更改（如有）将丢失：无法统计数量。**（Uncommitted changes, if any, will be lost: they could not be counted.））、
**这里等待中的合并将丢失。**（The merge waiting here will be lost.）、**正在运行的命令 *cmd* 将被停止。**
（The running command *cmd* will be stopped.）、**由*谁*挂载：对方将失去它。**（Mounted by *who*: they lose it.）
（其他客户端或智能体挂载的 Workspace，不经询问绝不会被拿走）。
**丢弃并卸载**（Discard and unmount，有改动时）或 **卸载**（Unmount）执行卸载；**取消**（Cancel）关闭对话框。
分支和它的提交都会保留。

| 组件 | 操作 → 结果 | LayerFS 调用 |
|---|---|---|
| **丢弃并卸载**（Discard and unmount）/ **卸载**（Unmount） | 卸载，丢弃未提交的改动，停止正在运行的命令 | `workspace unmount [--discard] [--force]` |
| **取消**（Cancel） | 关闭 | — |

### 提交对话框

![提交一个 Workspace](../img/sandbox-commit.png)

**提交 *name***（Commit *name*）：一个可选的 **提交说明**（Commit message，占位文字 **改了什么（可选）**
（What changed (optional)））。**提交**（Commit）会把 Workspace 的改动记录为它分支上的一个新提交；
随后窗格头部几秒内显示 **已提交 *id***（Committed *id*）。**取消**（Cancel）关闭对话框。

| 组件 | 操作 → 结果 | LayerFS 调用 |
|---|---|---|
| **提交**（Commit，或按 Enter） | 提交 | `workspace commit [--message]` |
| **取消**（Cancel） | 关闭 | — |

### 分屏

![两个 Workspace 并排](../img/sandbox-split.png)

**分屏**（Split）最多并排显示四个 Workspace；在列表里选一个 Workspace 就会加进来（超过四个时最早的那个会被换掉）。
每个窗格都有自己的头部、视图和提示符，还有一个 ×（**隐藏 *name***（Hide *name*）），它只把视图拿走，
Workspace 仍然挂载着。**单个**（Single）回到一次一个。

## Sandbox 菜单

![Sandbox 的 ⋯](../img/sandbox-menu.png)

每个 Sandbox 标题的 ⋯：**挂载 Workspace**（Mount a Workspace，打开[挂载 Workspace](#mount-a-workspace)，并预选这个
Sandbox）、**诊断**（Diagnose，运行这个 Sandbox 的诊断，`sandbox doctor`；结果显示在[诊断栏](health.md#doctor-bar)里）、**删除**（Delete，
[删除 Sandbox](#delete-sandbox)）。正在新建的 Sandbox 没有菜单。

## 挂载 Workspace

![挂载 Workspace，已选好 Sandbox](../img/sandbox-mount.png)

**挂载 Workspace**（Mount a Workspace）可以从列表的 **+**、Sandbox 的 ⋯，或空 Sandbox 下面的 **挂载 Workspace**
打开。先是 **Sandbox**：机器上的 Sandbox 以卡片列出（超过六个时改为菜单），每个带它的机器和状态，还有
**新建 Sandbox…**（New Sandbox…）；上次在这里选的 Sandbox 会再次被选中。所选 Sandbox 运行起来后，接着是
**挂载什么**（What to mount）：**项目**（Project）、**分支**（Branch）和 **Workspace 名称（可选）**
（Workspace name (optional)）。

| 组件 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|
| **Sandbox** | 选一张卡片；**新建 Sandbox…** → [新建 Sandbox](#new-sandbox)，新 Sandbox 建好后会被选中 | 机器视图 (读取) | 还在新建的 Sandbox 显示 **正在等待 *name* 启动…**（Waiting for *name* to start…）；***name* 已不存在**（*name* is gone）/ ***name* 未能启动**（*name* did not start），附 **请在上方选择其他运行位置，或新建一个 Sandbox。**（Pick another place it runs above, or make a new Sandbox.） |
| **项目**（Project） | 这个 Sandbox 所在机器能访问到其 Store 的任何项目（**选择项目**（Choose a project）） | 项目目录 (读取) | **其他机器上的 *n* 个 Store 无法挂载到这里。**（*n* Stores on other machines can’t be mounted here.）；***machine* 上没有 Store：请先在该机器上创建 Store。**（No Store is on *machine*: create a Store there first.） |
| **分支**（Branch） | 项目的分支（**最近**（Recent）、**你的分支**（Your branches）、**会话分支（*n*）**（Session branches (*n*)）：按使用绑定之前的会话的分支、**main（仅可分叉）**（main (fork only)））；选一个要分叉的分支时，会问 **分叉起点**（Fork from，**最新**（Latest）或粘贴一个 **Commit ID**（Commit id））和 **新分支名称**（New Branch name） | `branch list`、`branch get` (读取) | **main 不能直接挂载：将从它分叉出新分支。**（main is never mounted directly: a new Branch is forked from it.）；**新分支从 *branch* 的最新 Commit 开始。**（The new Branch starts at the head of *branch*.） |
| **Workspace 名称（可选）**（Workspace name (optional)） | 给 Workspace 起个名字 | — | 名称已被占用时会标出 |
| **挂载**（Mount）/ **分叉并挂载**（Fork and mount） | 挂载它，然后在列表里选中它并聚焦它的提示符 | `workspace mount <project> <branch> --sandbox <sandbox> [--name]`（分叉时先 `branch fork`） | **请先选择分支**（Choose a Branch first）；**正在挂载…**（Mounting…）/ **正在分叉…**（Forking…）；Store 的 daemon 已满时：**Store *store* 在这个 Sandbox 中的 Workspace 已满**（Store *store* holds all the Workspaces it can in this Sandbox） |
| **取消**（Cancel） | 关闭 | — | |

## 新建 Sandbox

<a id="new-sandbox-dialog"></a>

![在 docker 上新建 Sandbox](../img/sandbox-new.png)

**新建 Sandbox**（New Sandbox）：无论从哪里打开都是同一个对话框（挂载 Workspace 里的 **新建 Sandbox…**、空
Workspace 标签上的 **在此新建 Sandbox**（New Sandbox here）、镜像的 **用此镜像新建 Sandbox**（New Sandbox from this image）、
**添加 › 新建 Sandbox**（Add › New Sandbox））。它只问 Sandbox 在哪里运行；项目在往里挂载
Workspace 时再选。

| 组件 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|
| **机器**（Machine） | 它运行在哪台机器上，附 **剩余 *大小***（*size* free）：从某台机器打开时固定，否则从能运行 Sandbox 的机器中选 | —（机器视图） | **已停止 · 创建时将先启动**（Stopped · Starts when you create the Sandbox）；**空间快满了 · 剩余 *大小***（Almost full · *size* free） |
| **镜像**（Image） | 在这里能立即用来启动 Sandbox 的镜像（**LayerFS 默认**（LayerFS default）· ***n* 分钟前用过**（used *n* min ago），附一行说明它在哪里），以及 LayerFS 能复制过来的本机 Docker 镜像；灰色的行会说明原因 | `machine get`、`machine images --with docker`、`sandbox list` (读取) | 读取期间 **创建** 旁边显示 **正在加载镜像…**（Loading images…）；在 macOS 主机上没有镜像（它的 Sandbox 用的是 Mac 自己的系统） |
| **名称**（Name） | 1–63 个小写字母、数字、点、下划线或短横线；会建议一个没被占用的 *sandbox-n* | — | 名称已被占用时会被拒绝 |
| **每个 Store 的 Workspace 数**（Workspaces per Store） | 可选，1–256（**16（可选）**（16 (optional)））：它同时能容纳一个 Store 的多少个 Workspace | — | 留空则用机器的设置，没有设置时为 16 |
| **创建**（Create）/ **启动并创建**（Start and create）/ **释放空间**（Free space） | 在后台创建：对话框关闭，Sandbox 立即出现在列表里，显示 **正在启动…** | `sandbox create <name> --machine <m> [--image] [--workspaces]`（**启动并创建** 会先 `machine start`） | 所选 Docker 镜像放不下时显示 **释放空间**：在上面打开[释放空间](machine.md#free-space-dialog) |
| **读取 Sandbox**（Read Sandbox） | 创建结果不确定之后（**创建结果不确定。再次创建前请先读取 Sandbox。**（The creation outcome is uncertain. Read the Sandbox before creating another.）） | `sandbox get` (读取) | |
| **取消**（Cancel） | 关闭 | — | |

## 删除 Sandbox

![删除 Sandbox gj-sb？](../img/sandbox-delete.png)

**删除 Sandbox *name*？**（Delete Sandbox *name*?）逐项说明 **将会丢失**（Will be lost）的内容（每个 Workspace 未提交的改动、
正在运行的命令），或 **没有未提交的改动，不会丢失数据**（No uncommitted changes; nothing will be lost）；
**不受影响**（Not affected）的内容（已提交的工作，仍在它们的分支上）；以及能释放多少空间。只有会丢东西或读不到改动时，
才要求 **输入 *name* 以确认**（Type *name* to confirm）；有命令在运行时（或 LayerFS 因此拒绝之后），会显示
**同时卸载 Workspace 并中断正在执行的命令**（Also unmount Workspaces and stop running commands）。
见[确认对话框](components.md#confirm-dialog)。

| 组件 | 操作 → 结果 | LayerFS 调用 |
|---|---|---|
| **删除**（Delete） | 删除 Sandbox，连同它的 Workspace 未提交的改动和它自己的文件 | `sandbox remove`（勾选复选框时加 `--force`） |
| **取消**（Cancel） | 关闭 | — |

对话自己的 Sandbox（名为 `dsh-…`）按对话关闭它的方式来关闭：先保存一个检查点（`workspace status`、
`workspace commit`），再 `sandbox remove --force`。

## 状态与提示

<a id="stopped-unexpectedly"></a>

- **就绪**（Ready，绿点）：可以运行命令。**正在启动…**（Starting…）：正在新建；它会立刻出现，也可以在挂载
  Workspace 里选中，挂载会等它启动。
- **已停止**（Stopped）/ **损坏**（Broken）：它的进程结束了，或 LayerFS 无法使用它。它的 Workspace 窗格显示
  **无法连接此 Sandbox，命令无法运行。**（The Sandbox can't be reached, so commands can't run.），提交不可用；
  已提交的工作都安全地留在分支上。从它的 ⋯ 删除它，再把分支挂载到另一个 Sandbox 里接着做。机器停止时，
  机器页的提示会说明，它上面的 Sandbox 会等机器启动。
- **失败**（Failed）：创建失败了；**重试**（Retry）用同样的输入再建一次，**忽略**（Dismiss）去掉这一行。
- **当前未挂载**（Not mounted now）：LayerFS 列出了这个 Workspace，但它的 Sandbox 并不持有它；它已提交的工作
  都安全地留在分支上。
- 窗格里出现 **无法连接此 Sandbox，命令无法运行。**（The Sandbox can't be reached, so commands can't run.）：
  在 Sandbox 应答之前，提示符不可用。

## 日志

<a id="log"></a>Sandbox 在这里没有自己的日志视图。机器的日志在机器 ⋯ 里的 **查看机器日志**（View machine
log）（[机器 › 机器日志](machine.md#machine-log)）；主机的 **日志**（Logs）标签显示它的 Workspace daemon
日志；Sandbox ⋯ 里的 **诊断**（Diagnose）运行它的检查。

## 下一步

- [机器](machine.md)：这个标签所在的机器页。
- 项目页面的历史，用来查看在这里做的提交。
- [组件](components.md)：[终端窗格](components.md#terminal-pane)、
  [确认对话框](components.md#confirm-dialog)。

## 源码

`src/client/storage/MachineWorkspaces.tsx`（这个标签）；`src/client/views/SandboxView.tsx`
（`MountsView`：列表、单个 / 分屏）；`src/client/machines/`：`WorkspacePane.tsx`、
`TerminalPane.tsx`、`terminal.ts`、`WorkspaceChanges.tsx`、`WorkspaceFiles.tsx`、
`MountForProject.tsx`、`SandboxTerminals.tsx`（`NewWorkspace`）、`Sandboxes.tsx`
（`NewSandboxDialog`）、`DeleteSandbox.tsx`、`SandboxCards.tsx`、`locale.ts`。主机端：
`src/host/routes/projects.ts`（`sandbox`、`mount`、`unmount`）、`commands.ts`、路由器中的
workspace 提交和卸载（`router.ts`）。
