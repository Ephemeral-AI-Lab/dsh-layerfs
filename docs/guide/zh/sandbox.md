<!-- source: 4687b5eb4079 -->
# Sandbox

> **位置：** `LayerFS › 主页 › Sandbox › <sandbox>` · **打开方式：** [Sandbox 列表](components.md#sandbox-list)里的一行或它的预览（主页的 Sandbox 标签页、机器的 Sandbox 标签页）、机器看板、项目的 Sandbox 标签页、跳转到（**Sandbox**（Sandboxes）分组）、磁盘空间对话框里的 **最大的 Sandbox**（Largest Sandboxes） · **源码：** 见文末

Sandbox 是一台机器上为一个项目运行的环境：一个 daemon 负责挂载 Workspace（把项目的一个分支作为文件夹）
并在其中运行命令。它的页面回答“它是否活着、用了多少资源、挂载了什么”；你也在这里挂载 Workspace、
在里面运行命令、提交改动，以及删除 Sandbox。

![guide-box 的 Sandbox 页面，带编号标注](../img/sandbox-overview.png)

| # | 组件 | 说明 |
|---|---|---|
| 1 | 头部 | 图标、名称、状态，以及一行信息：项目、**分支 *b***（branch *b*）、机器（一个链接）、**创建于 *date***（Created *date*）。它的主操作（按状态显示 **打开终端**（Open terminal）、**在新 Sandbox 中继续**（Continue in a new Sandbox）或 **启动机器**（Start machine））和 **Sandbox 操作**（Sandbox actions，⋯） |
| 2 | 标签栏 | **概览**（Overview）· **Workspace**（Workspaces）· **文件**（Files）· **日志**（Log）（后两个只在提供时出现） |
| 3 | Workspace | 每个已挂载的 Workspace：它的分支、里面在运行什么、有哪些未提交的改动、**终端**（Terminal）和 **文件**（Files） |
| 4 | 占用空间 | Sandbox 用掉的磁盘，拆分为改动与读写层、自有文件、运行时与日志 |
| 5 | 技术细节 | 默认折叠：镜像、运行时、文件系统路由、ID，以及 Sandbox 的进程（PID、启动时间、槽位） |

头部上方是[导航栏](components.md#nav-bar)：`主页 › Sandbox › guide-box`。最后一个面包屑可以切换到
任意其他 Sandbox，名称旁边会显示它的机器和项目。

## 布局

和机器页面一样，最上面是头部，而且它留在每个标签页上方，所以不管在哪个标签页，Sandbox 的状态和主操作都在手边。
头部和标签直接用机器视图里的 Sandbox 列表绘制，所以页面不会等某一次慢读取；Workspace 要等 `sandbox get`，
第一次显示骨架占位，之后保留屏幕上已有的内容。标签栏下方的红色提示会告诉你：Workspace 无法读取
（**Workspace 不可用：**（Workspaces unavailable:）*原因*，附 **打开日志**（Open log））、某次拒绝，
或者 Sandbox 处于未决状态以及能解决它的调用。页面会按 Sandbox 记住你上次所在的标签。

页面显示什么，取决于 Sandbox 的状态：

- **运行中**（Running）：下面的概览。
- **意外停止**（Stopped unexpectedly，机器还在运行，它的进程却结束了）：
  [停止后的页面](#stopped-unexpectedly)。
- **机器已停止**（Machine stopped，它所在的机器停了）：概览显示 **{machine} 已停止**（*machine* is stopped）——
  **Workspace、未提交的改动和占用空间都要从机器读取，需等机器启动后才能显示。**（Workspaces, uncommitted changes,
  and space are read from the machine and require it to be running.）——附 **查看机器详情**（Open machine），头部提供 **启动机器**（Start machine）。

## 概览

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 头部 | 名称、状态、项目、**分支 *b***（branch *b*；或 **分支 …**，branches …）、机器、**创建于 *date***（Created *date*） | 机器 → 机器页面 | `sandbox list` (读取，来自机器视图：它的状态和分支)，然后 `sandbox get` (读取：运行中每 15 秒一次，有命令在运行时每 5 秒一次，每条命令结束后再读一次) | **运行中**（Running）、**意外停止**（Stopped unexpectedly）、**机器已停止**（Machine stopped）、**正在创建**（Creating）、**正在删除**（Deleting） |
| **打开终端**（Open terminal） | 运行中时 | 按下 → Workspace 标签页 | — | |
| ⋯ **Sandbox 操作**（Sandbox actions） | **诊断**（Diagnose）、**复制名称**（Copy name）、**删除…**（Delete…）（创建或删除过程中只有 **复制名称**） | **诊断** → 诊断页面运行这个 Sandbox 的检查；**删除…** → 见[对话框](#modals-opened-here) | `sandbox doctor`（在诊断页面上）；`sandbox remove` | 有操作在运行时 **删除…** 不可用 |
| Workspace | **Workspace**（Workspaces）· **已挂载 _n_ 个**（*n* mounted），然后每个 Workspace 一行：**名称**（Name，附其分支）、**当前活动**（Activity：*程序*（*时长*），或空闲）、**未提交的改动**（Uncommitted：**干净**（Clean）或 ***n* 个文件**（*n* files））、**终端**（Terminal）、**文件**（Files）。列表上方：**_n_ 个正在执行命令**（*n* running commands）或 **全部空闲**（All idle），以及 **无未提交改动**（No uncommitted changes）或 **_n_ 处未提交**（*n* uncommitted） | **挂载 Workspace…**（Mount a Workspace…）→ [新建 Workspace 表单](#new-workspace-form)；**终端** → 它的终端；**文件** → 文件标签页 | `sandbox get` (读取)；每个 Workspace 一次 `workspace status --detail` (读取) | **尚未挂载 Workspace。**（No Workspaces mounted yet.）；**挂载 Workspace…** 不可用并提示 **已挂载全部 16 个 Workspace 槽位。**（All 16 Workspace slots are mounted.） |
| 占用空间 | 总量、一条进度条，以及 **改动与读写层**（Changes & write layer）、**Sandbox 自有文件**（Its own files）、**运行时与日志**（Runtime and logs），并附当前的 **内存**（Memory）和 **CPU**（*n* / *m*） | — | 在其所在机器上 `machine stats --with space` (读取，缓存 1 分钟)；采样器的 `machine stats` | **正在读取磁盘占用…**（Reading disk use…）；**读取到数据后将显示占用空间。**（Space usage will appear once read.）；未读取时说明原因 |
| 技术细节 | 默认折叠：**镜像**（Image，镜像名；bundle 自带的镜像显示 **LayerFS 默认**（LayerFS default），否则显示短 ID）、**运行时**（Runtime）、**文件系统路由**（Filesystem route）、**ID**（Id）；**PID**、**启动于**（Started）、**槽位**（Slots，**_m_ 个中 _n_ 个空闲**，*n* of *m* free） | 按下 → 展开 | `sandbox get` (读取)；镜像名称来自 `machine images` (读取) | 进程不在了时显示 **进程已结束**（Process ended） |

## Workspace

Sandbox 的 Workspace，可以显示为卡片（**网格**（Grid））或终端（**终端**（Terminals））。选择哪种视图会记在
这个浏览器里。

![guide-box › Workspace，网格，带编号标注](../img/sandbox-workspaces.png)

| # | 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|---|
| 1 | 计数 | **_n_ / 16 个 Workspace**（*n* of 16 Workspaces）及容量条、**_n_ 条运行中**（*n* running）（以及 **_n_ 条来自其他客户端**（*n* by another client））、**读写层共**（write layers）*大小* | **_n_ 条运行中**（*n* running）→ 下一个有命令在运行的 Workspace 的终端 | `sandbox get` (读取) | |
| 2 | 已选栏 | **在终端中打开 _n_ 个**（Open *n* in terminals）和 **清除**（Clear）（网格），或 **显示已选的 _n_ 个**（Showing *n* chosen）和 **显示全部**（Show all）（终端） | → 只看勾选的 Workspace 的终端 / 重新显示全部 | — （视图状态） | 只在勾选了卡片时 |
| | 翻页 | **上一页**（Previous page）、*页码* / *总页数*、**下一页**（Next page） | 一屏放不下的终端 | — | 终端视图，且超出一屏时 |
| 3 | **网格**（Grid）/ **终端**（Terminals） | | 切换视图 | — | |
| 4 | **新建 Workspace**（New workspace） | | 在最后一格打开[新建 Workspace 表单](#new-workspace-form) | — | 不可用时提示 **一个 Sandbox 最多容纳 16 个 Workspace。**（A Sandbox holds at most 16 Workspaces.）或 **无法连接此 Sandbox，无法挂载 Workspace。**（The Sandbox can’t be reached, so no Workspace can be mounted.）；Sandbox 已停止时隐藏 |
| 5 | 勾选框 | **选择** *name*（Choose *name*） | 勾选卡片，用于终端视图 | — | |
| 6 | 名称 | 活动圆点和名称、挂载文件夹（`workspaces/1`）、分支，挂载后分支有移动时显示 **分支头已移动**（Head moved） | 点击 → 它的终端 | — | |
| | 运行行 | 正在运行的程序及运行时长、**另有 _n_ 条**（+*n* more），或 **空闲**（Idle） | — | `sandbox get` (读取) | |
| 7 | 数值 | **CPU**（速率及迷你走势图）、**内存**（Memory）（**峰值**（peak））、**读写层**（Write layer，*大小*，以及其上的改动） | — | `sandbox get` (读取) | 显示短横线，悬停说明原因（**这里没有运行的命令，无可测量**（Nothing runs here, so there is nothing to measure）） |
| 8 | **终端**（Terminal）/ **文件**（Files） | | → 它的终端 / 文件标签页 | — | 有文件标签页时才有 **文件**（Files） |
| 9 | 新建 Workspace 格 | **新建 Workspace**（New workspace）、**剩余 _n_ 个**（*n* left）（一个都没有时显示 **还没有 Workspace**（No Workspaces yet）） | 同 **新建 Workspace**（New workspace） | — | |

### 终端

![guide-box › Workspace › 终端，带编号标注](../img/sandbox-terminals.png)

区域里能放多少终端就放多少（每个至少 380 × 220，最多 4 × 3），放不下就翻页，也可以把其中一个最大化。
每个都是一个[终端窗格](components.md#terminal-pane)。

| # | 组件 | 操作 → 结果 | LayerFS 调用 |
|---|---|---|---|
| 1 | **终端**（Terminals） | 当前视图 | — |
| 2 | 窗格头部 | 名称、分支、挂载文件夹、改动标签（悬停显示读写层大小）、忙碌圆点 | `sandbox get` (读取) |
| 3 | **最大化**（Maximize）/ **还原**（Restore） | 一个窗格占满区域（按 Escape 或 Alt+Enter 还原） | — |
| 4 | ⋯ **_name_ 的更多操作**（More for *name*） | **提交…**（Commit…）→ [提交对话框](#commit-dialog)；**复制路径**（Copy path） | `workspace commit` |
| 5 | × **关闭**（Close）*name* | 立即卸载，不再确认：未提交的改动会丢弃，正在运行的命令会取消 | `workspace unmount --discard --force` |
| 6 | 命令记录 | 本应用在这里运行过的命令、它们的输出和 **[退出码 _n_ · _时间_]**（[exit *n* · *time*]） | — （主机的命令日志；有命令运行时会反复读取） |
| 7 | 提示符 | *name*:*folder* **$** —— Enter 运行这一行；↑/↓ 翻历史；Ctrl+C 取消正在运行的命令（或清空当前行）；Ctrl+L 清屏 | `workspace exec`；Ctrl+C：`workspace cancel --exec` |

跨窗格的快捷键：Alt+1…9 聚焦某个窗格，Alt+PageUp / Alt+PageDown 翻页。

### 新建 Workspace 表单

![新建 Workspace 表单](../img/sandbox-new-workspace.png)

挂载 Sandbox 自己项目的一个分支。表单从不提供 `main`（LayerFS 只挂载旁支分支）。

| 组件 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|
| **分支**（Branch） | 选择项目的一个分支，或 **从 main 新建分支…**（New branch from main…） | `branch list`, `branch get` (读取) | **无法读取分支。**（Branches could not be read.） |
| **新分支名称**（New branch name） | 新建分支时出现 | — | **请使用小写字母、数字、点、下划线或短横线，并以字母或数字开头。**（Use lowercase letters, digits, dots, underscores or hyphens, starting with a letter or digit.） |
| **Workspace 名称（可选）**（Workspace name (optional)） | 给 Workspace 起个名字 | — | 名称已被占用时会标出 |
| **挂载**（Mount） | 挂载它，然后显示并聚焦它的终端（无论是否起了名字） | `workspace mount <sandbox> <branch> [--name]`（新分支：先 `sandbox get`，再 `branch fork <project> <branch> main`） | **正在挂载…**（Mounting…）；被拒绝时错误留在表单里 |
| **取消**（Cancel）/ Escape | 关闭表单 | — | |

### 提交对话框

![提交 guide-ws](../img/sandbox-commit.png)

**提交 _name_**（Commit *name*）：一个可选的 **提交说明**（Commit message）。**提交**（Commit）会把 Workspace 的改动
记录为其分支上的一个新提交（`workspace commit [--message]`）；随后窗格显示 **已提交 _id_**（Committed *id*）
或 **没有可提交的更改**（Nothing to commit）。**取消**（Cancel）关闭对话框。

## 文件

只有固定版本的 CLI 能列出 Sandbox 文件时才有。只读。

![guide-box › 文件，带编号标注](../img/sandbox-files.png)

| # | 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|---|
| 1 | 视图 | **Workspace**（Workspaces）（每个已挂载的 Workspace 作为一个文件夹，内容是其已保存的文件）、**Sandbox 文件夹**（Sandbox folders）（home、日志），以及提供时的 **整个文件系统 (/)**（Whole filesystem (/)） | 点击 → 切到该视图 | **Workspace**：`branch get`, `file list` (读取，通过项目在 Workspace 的基准提交处读取；分叉出来、自己还没有提交的分支，则在它的基准 Layer 处读取)；其他视图：`sandbox files <sandbox>` (读取) | **没有挂载的 Workspace。**（No Workspaces are mounted.） |
| 2 | 路径 | 当前显示的路径，可编辑 | **转到路径**（Go to path）→ 打开它 | `sandbox files <sandbox> <path>` (读取) | |
| 3 | **筛选已加载的条目**（Filter loaded entries） | | 筛选已经读到的内容 | — | |
| 4 | Workspace 行 | **Workspace** *name*，附其分支和改动 | 点击 → 它在该基准处已保存的文件（这里 `guide-ws` 是刚从 main 分叉的分支：显示 main 的文件） | `file list --at` (读取) | |
| 5 | 文件 | 文件文本，每次显示一段 | 点击 → 打开它 | `file read`, `file stat` (读取；Sandbox 文件夹：`sandbox files --byte-offset --byte-length`) | Sandbox 的日志会提示 **在「日志」页签中读取**（Read in the Log tab） |

**刷新**（Refresh）重新读取已展开的文件夹；读取较久时会显示秒数和 **取消**（Cancel）。
这棵树和机器的[文件标签页](machine.md#files)一样。

## 日志

只有固定版本的 CLI 有 `sandbox log` 时才有。

![guide-box › 日志](../img/sandbox-log.png)

Sandbox 的日志，实时跟随：一个[日志窗格](components.md#log-pane)，读取
`sandbox log`（用 `--cursor` / `--limit` 读新行和更早的行）。Sandbox 已消失时，读取被拒绝后就停止轮询
（**已停止读取**（Stopped reading））；意外停止的 Sandbox，最后一行后面会跟着 **日志到此为止：进程在这之后结束了**
（End of log: the process ended after this）。

## 意外停止

![意外停止的 Sandbox](../img/sandbox-stopped.png)

机器还在运行，Sandbox 的进程却结束了（没有人停止或删除它）。LayerFS 目前还不能重启它，所以页面会告诉你
还剩下什么、怎么接着做。

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 标题 | **{name} 意外停止**（*name* stopped unexpectedly）和 **它在 {machine} 上的进程 {ago}意外结束了，不是被删除或手动停止的。正在执行的命令已中断，现在不能再执行命令或提交。**（Its process on *machine* ended unexpectedly *ago*; nobody deleted or stopped it. Running commands were interrupted, and it can no longer run commands or commit.） | — | `sandbox list`、`sandbox get` (读取) | |
| **数据还在吗？**（Is my work safe?） | **已提交的内容都在：在分支 {branch} 上，和这个 Sandbox 无关。**（Everything committed is safe on branch *b*; it does not depend on this Sandbox.），以及 **未提交的改动（{n} 个文件，{size}）还在磁盘上，可以查看，但不能再提交。删除这个 Sandbox 会把它们一起删掉。**（Uncommitted changes (*n* files, *size*) are still on disk. You can view them but not commit them. Deleting this Sandbox deletes them too.） | — | `GET /api/sandbox-activity`、`GET /api/machines/:id/sandbox-space` (读取) | |
| **下一步**（What next） | 三步：查看留下的文件；**新建一个 Sandbox，将分支 {branch} 挂载为 Workspace，接着做。**（Create a new Sandbox with branch *b* as its Workspace and carry on.）；**用完后删除 {name}，释放 {size}。**（When you are done, delete *name* to free *size*.）然后是 **LayerFS 暂不支持重启或恢复 Sandbox，如需继续，请新建一个并挂载同一分支。**（LayerFS cannot restart or recover a Sandbox yet, so carrying on means a new Sandbox on the same branch.） | **查看留下的文件**（View the files left behind）→ 文件标签页（**只读：这些是 {name} 停止时留在磁盘上的文件。**，Read only: the files *name* left on disk when it stopped.）；**在新 Sandbox 中继续**（Continue in a new Sandbox）→ 带上它的项目和分支打开[新建 Sandbox 对话框](machine.md#new-sandbox-dialog)；**为什么停了：看日志**（Why it stopped: open the log）→ 日志标签页；**删除…**（Delete…）→ 删除 Sandbox 对话框 | `sandbox create [--mount]`；`sandbox remove` | |

在 Workspace 标签页上，已停止的 Sandbox 显示 **Sandbox 已停止，无法打开 Workspace 终端。留下的文件可在「文件」页签查看。**
（This Sandbox has stopped, so terminals aren’t available for its Workspaces. Files left behind are in the Files tab.），文件标签页的
Workspace 视图会指向 **Sandbox 文件夹**（Sandbox folders）。所在机器已停止的 Sandbox 显示
**{machine} 已停止，启动机器后才能打开终端。**（*machine* is stopped, so terminals can’t open until it starts.）

## 变体

- **项目对话的 Sandbox**（A project conversation's Sandbox）（名为 `dsh-…`，`handbook` 的在 `macos-host` 上）：
  它的 Workspace 就是对话的 Workspace。**删除 Sandbox…**（Delete Sandbox…）按对话关闭它的方式来关闭：先保存
  一个检查点（`workspace status`、`workspace commit`），再 `sandbox remove --force`。它目前由会话拥有：
  项目 Sandboxes 标签页上它的卡片带一个安静的 **会话**（Session）标签（悬停：*这个 Sandbox 属于一个对话，
  对话关闭时会被移除。*），对话关闭时它会被移除。项目拥有的 Sandbox（每项目一个）曾被考虑，但不在计划内。
- **macos-host** 上的 Sandbox 以主机进程运行（主机和任何机器一样是一台机器）：镜像一项显示 **无 · 主机进程**（None · host processes），
  占用空间一节显示整台机器，以灰色显示并说明原因。
- **意外停止**（Stopped unexpectedly）和 **机器已停止**（Machine stopped）：见[布局](#layout)和
  [意外停止](#stopped-unexpectedly)。
- **文件**（Files）和 **日志**（Log）只在固定版本的 CLI 有 `sandbox files` 和 `sandbox log` 时才显示。

## 在这里打开的对话框

| 对话框 | 打开方式 | 作用 | LayerFS 调用 | 撤销 |
|---|---|---|---|---|
| **删除 Sandbox _name_？**（Delete Sandbox *name*?） | ⋯ › **删除…**（Delete…） | **这会停止并移除其运行时并释放其名称。已提交的项目历史会保留。已挂载的 Workspace 或正在运行的命令会阻止删除。**（This stops and removes its runtime and frees its name. Committed project history is kept. Mounted Workspaces or running commands prevent deletion.）→ **删除 Sandbox**（Delete Sandbox） | `sandbox remove` | 无：新建一个 Sandbox |
| **删除 Sandbox _name_？**（Delete Sandbox *name*?）（逐项列出） | 已停止页面、[Sandbox 列表](components.md#sandbox-list)的行或它的预览里的 **删除…**（Delete…） | **将会丢失**（Will be lost）和 **不受影响**（Not affected），逐项列出；只有会丢东西时才要求输入名称；有命令在运行时显示 **同时卸载 Workspace 并中断正在执行的命令**（Also unmount Workspaces and stop running commands）。见[确认对话框](components.md#confirm-dialog) | `sandbox remove` / `sandbox remove --force` | 无 |
| **强制删除 Sandbox _name_？**（Force delete Sandbox *name*?） | 因为有 Workspace 挂载着或有命令在运行而删除被拒绝之后 | **…即使机器不可用，也会停止正在运行的命令并移除其运行时。未提交的 Workspace 改动可能丢失。**（…stops running commands and removes its runtime, even when the machine is unavailable. Uncommitted Workspace changes may be lost.）→ **强制删除 Sandbox**（Force delete Sandbox） | `sandbox remove --force` | 无 |
| [提交 *name*](#commit-dialog)（Commit *name*） | 窗格 ⋯ › **提交…**（Commit…） | 提交 Workspace | `workspace commit` | 无：提交会留在分支历史里 |

![删除 Sandbox guide-box？](../img/sandbox-delete.png)

![强制删除 Sandbox guide-box？](../img/sandbox-force-delete.png)

![Sandbox 菜单](../img/sandbox-menu.png)

如果因为有 Workspace 挂载着或有命令在运行而被拒绝，拒绝信息会留在[确认对话框](components.md#confirm-dialog)表单下方；如果返回的结果不确定，菜单会提供
**读取 Sandbox**（Read Sandbox），而不是让你再删一次。删除成功后页面回到你来的地方。

## 状态与提示

- **运行中**（Running，绿点）：命令可以运行。**意外停止**（Stopped unexpectedly，红点）：它的进程结束了；
  已提交的内容都在，未提交的改动只能查看。**机器已停止**（Machine stopped，灰点）：没有东西坏掉，机器启动后就能用。
- 窗格里出现 **无法连接此 Sandbox，命令无法运行。**（The Sandbox can't be reached, so commands can't run.）：在 daemon 响应之前
  提示符不可用。
- 窗格里出现 **另有命令在运行：**（Also running:）*程序* · *时长* · *发起者*：这是其他客户端（某个会话、别处的本应用、带标签的运行）
  启动的命令，只能在启动它的地方取消。
- **分支头已移动**（Head moved）：Workspace 挂载之后，它的分支上又有了新提交。
- **结果未知：命令运行期间此主机已停止**（outcome unknown: this host stopped while it ran）：命令运行时主机重启了。

## 下一步

- [机器](machine.md)：它所在的机器。
- 项目页面的历史，用来查看在这里做的提交。
- [组件](components.md)：[终端窗格](components.md#terminal-pane)、
  [日志窗格](components.md#log-pane)、[Sandbox 列表](components.md#sandbox-list)。

## 源码

`src/client/machines/`：`SandboxDetail.tsx`、`SandboxHeader.tsx`、`SandboxOverview.tsx`、
`SandboxStopped.tsx`、`SandboxState.tsx`、`DeleteSandbox.tsx`、`SandboxTerminals.tsx`、
`WorkspaceGrid.tsx`、`TerminalPane.tsx`、`terminal.ts`、`Sandboxes.tsx`、`InspectFiles.tsx`、
`LogPane.tsx`、`notices.ts`、`locale.ts`。主机端：`src/host/routes/projects.ts`（`sandbox`、
`closeSandbox`、`mount`、`unmount`）、`commands.ts`、路由器中内联的 workspace 提交和卸载（`router.ts`）、
`machines.ts`（`sandboxLog`、`sandboxFiles`）。
