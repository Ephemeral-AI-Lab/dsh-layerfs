<!-- source: 29e644692ea1 -->
# 对话

> **位置：** 项目会话的对话，例如 `tutorial/t5-site` 里的 **t5 greet** · **打开方式：** 侧边栏的 LayerFS 项目视图（项目 › 会话）、主页的项目行、日志里某次调用的 **打开会话**（Open session） · **源码：** 见文末

项目会话是一种 DSH 对话，它的文件放在一个 LayerFS 项目里。项目会话在屏幕上时，标签栏会多出
LayerFS 的几个标签：轨迹，显示每次工具调用在 LayerFS 里做了什么（还能在某个检查点分叉或恢复）；
会话分支上的项目文件和历史；当前挂载这个项目的 Workspace；以及项目的存储数据。想跟进或核查智能体对项目
做了什么，就来这里。

下面的截图用的是两个已完成的教程对话：`tutorial/t5-site` 上的 **t5 greet**（三轮），以及
`tutorial/tiny-site` 上的 **Build static site generator with subagents**（六轮，三个子智能体）。

![停在轨迹标签上的项目会话，带编号标注](../img/conversation-overview.png)

| # | 组件 | 说明 |
|---|---|---|
| 1 | **LayerFS** 标签 | 会话的智能体预设（DSH 自己的标题栏标签）。有子智能体的会话旁边还会显示 ***n* subagents** |
| 2 | 轨迹 | 每一轮的消息和工具调用、每次调用发出的 LayerFS 调用、它们保存的版本，以及轮次检查点。取代 DSH 自带的轨迹标签 |
| 3 | 文件 | 这个会话分支上的项目文件（[文件视图](components.md#file-views)） |
| 4 | 历史 | 项目的分支和提交，打开时停在这个会话的分支上（[历史视图](components.md#history-views)） |
| 5 | 工作区 | 当前挂载这个项目的位置（在这台电脑上或在 Sandbox 中），以及每个 Workspace 里运行的命令 |
| 6 | 统计 | 项目的存储：从快照到打包字节、在 Store 中的占比、保存次数 |

**Chat** 仍是 DSH 自己的；标签栏末尾的 **⋯** 里是 DSH 的其他视图。

## 布局

最上面是对话标题栏（标题、**LayerFS** 预设标签、子智能体），然后是标签栏，再下面是标签内容。在项目会话的
LayerFS 标签上，消息框会让开：轨迹、文件、历史、工作区或统计显示时，输入框是隐藏的，回到 **Chat** 时它会回来，
草稿原样保留。审批和提问仍然会显示。

五个 LayerFS 视图都铺满对话面板；只有 **Chat** 保留 DSH 自己的窄阅读栏。手机上（640 px 及以下）DSH 会把
非核心的对话标签折进它的 **⋯** 菜单，所以每个 LayerFS 视图顶部都有一行标记（**轨迹 · 本会话**
（Trajectory · this session）、**文件 · 本会话**（Files · this session）…）。

打开对话时（从侧边栏、主页的项目行或 **打开会话**），对话面板中央会显示 **正在打开对话…**
（Opening the conversation…），直到打开成功或被拒绝。

**标签什么时候出现。** 只有项目会话（或它的子智能体）在屏幕上时才会加上这些标签；切到 DSH 会话时它们会被
移除，DSH 会话恢复 DSH 的 Chat 和自带的轨迹。每个对话标题栏都会问主机：这个会话有没有 LayerFS 项目
（`session.place`，没有 LayerFS 调用）。分屏同时显示一个项目会话和一个 DSH 会话时，DSH 那边的 LayerFS 标签
显示 **不在 LayerFS 项目中**（Not in a LayerFS project）。DSH 关闭 **显示代码工作视图**（Show coding view，
在 Developer tools 里）设置时，也会隐藏轨迹标签。

## 轨迹

![t5 greet 的轨迹标签，第 1 轮已折叠，带编号标注](../img/conversation-trajectory.png)

轨迹回答的是“每一步在 LayerFS 里做了什么”。它就是 DSH 的轨迹（轮次、记录、四条泳道的时间线、检查器），
再加上 LayerFS 的内容：每次工具调用下面列出它发出的 LayerFS 调用，用 CLI 的写法，附上结果和保存的版本。
这个标签读取的是对话自己的日志和其中的 LayerFS 注释，所以不发 LayerFS 调用；会话有 LayerFS 事件时会重新
读取，会话运行期间每隔几秒读一次。

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| **轮次**（Turns）（1） | 折叠所有轮次，或全部展开。默认展开最后 3 轮 | 按下 → **折叠轮次**（Collapse turns）/ **展开轮次**（Expand turns） | —（视图状态） | 没有任何轮次显示时为 **没有可折叠的轮次**（No turns to fold） |
| **LayerFS 调用**（LayerFS calls）（2） | 折叠每次工具调用下的 LayerFS 调用行 | 按下 → **折叠 LayerFS 调用**（Collapse LayerFS calls）/ **展开 LayerFS 调用**（Expand LayerFS calls） | — | 显示中的工具调用都没有发出 LayerFS 调用时为 **没有可折叠的 LayerFS 调用**（No LayerFS calls to fold） |
| **只看 LayerFS 写入**（Only LayerFS writes）（3） | 一个筛选开关 | 打开 → 只留下其 LayerFS 调用写过东西（或保存了版本）的工具调用 | — | **没有符合筛选条件的记录**（Nothing matches the filter）。手机上它在 **筛选**（Filters）里面 |
| 计数（4） | **新版本：*n* · 来自工具调用：*m* · 总计 *时长***（Versions created: *n* · by tool calls: *m* · Total *duration*），在 **轨迹时间线**（Trajectory timeline）标题里 | — | `session.trajectory`（没有 LayerFS 调用：读会话日志和它的注释） | 长对话只读取最新窗口时显示 ***…* · 已加载窗口**（*…* · in the loaded window） |
| **搜索**（Search）（5） | 按文字筛选记录 | 输入 → 显示匹配的记录，所在轮次自动展开 | — | |
| 时间线（6） | 四条泳道：**输入**（Input）、**模型**（Model）、**工具**（Tools）、**LayerFS**，横轴是对话的时间。被拒绝的 LayerFS 调用标红；**LayerFS** 泳道给会话的每个检查点都画一根刻度 | 点一个标记 → 选中那条记录，展开它的轮次，列表滚动到它；轮次没加载的检查点刻度会打开 **历史**（History）并停在那个提交。按标题 → 折起 / 展开泳道 | — | **无计时数据**（No timing data）；标记密集处显示 *标签* **（附近另有 *n* 项）**（(and *n* more nearby)） |
| 轮次标题（7） | **第 *n* 轮**（Turn *n*）· 开始时间 · 时长 | 点击 → 折叠 / 展开这一轮 | — | |
| 记录行 | 类型标签（**用户**（USER）、**上下文**（CONTEXT）、**系统**（SYSTEM）、**请求**（REQUEST）、**助手**（ASSISTANT）、**工具**（TOOL）、**检查点**（CHECKPOINT）、**LAYERFS**、**观测**（READS））、文字、时间或时长。工具调用写作 `name summary → result`；只调用了工具的助手步骤写作 **仅工具调用**（Tool calls only），带 **已思考**（Thought）和它的 token 数；**上下文消息：*n***（Context messages: *n*）折起 DSH 加进来的消息 | 点击 → 在检查器里打开 | — | 工具运行时显示 **运行中**（Running）。**观测**（READS）统计会话的只读轮询（*在 m 个只读操作中轮询了 n 次*） |
| LayerFS 调用数（8） | 这次工具调用发出的 LayerFS 调用个数，有写入时带颜色 | 行左侧的箭头 → 折叠 / 展开它的调用行 | — | |
| LayerFS 调用行（9） | `layerfs file write tutorial/t5-site dsh.… '<13 bytes>' … Committed`：先是调用，然后是结果（**已提交**（Committed）、**新建**（created）、**已挂载**（mounted）、**退出码 0**（exit 0）…）。带内容的参数只显示大小 | 点击 → 检查器的 **LayerFS** 标签 | — | 失败时显示红色的 **被拒绝：*code***（Refused: *code*）（11）、**结果未知**（Outcome unknown）、**退出码 *n***（exit *n*） |
| 版本块（10） | `+ 12ab332f4e9744`：**+** 新版本，**=** 保存但无更改，**→** 指向已有版本 | 点击 → **历史** 标签，停在它所在分支的那个提交 | —（打开历史，历史会读取） | 分支未知时不可用 |
| 检查点行 | **轮次检查点**（Turn checkpoint）/ **起点检查点**（Start checkpoint）/ **手动**（Manual）/ **恢复**（Restore）/ **关闭**（Close），它的消息（`dsh turn 2`），**已保存更改：*n***（Changes saved: *n*）或 **无更改**（Unchanged），以及版本 | 点击 → 检查器，带 **从此处分叉**（Fork from here）和 **恢复到此处**（Restore to here） | — | 保存被拒绝时显示 **未保存：*code***（Not saved: *code*） |
| **显示更多行（隐藏 *n* 行）**（Show more rows (*n* hidden)）/ **加载更早的记录**（Load older records） | 超过 400 行之后；长对话按需加载更早的记录 | 按下 → 显示更多 | — | **无法加载更早的记录**（Could not load older records） |
| 孤立行 | **不在已加载日志中的调用**（Call outside the loaded log）：工具调用不在已加载日志里的回执 | 点击 → 检查器 | — | |

在 Chat 里对工具调用点 DSH 的 **Inspect**，会在这个标签上打开那次调用。存在 LayerFS 里、但没在这里加载的会话，
会显示 **对话日志未加载：只显示来自保存回执的 LayerFS 调用。**（The conversation log is not loaded: only
LayerFS calls from saved receipts are shown.）

### 在手机上

![手机上的轨迹：筛选按钮和折起的轨迹时间线标题](../img/conversation-phone.png)

面板留给轮次列表：**筛选**（Filters，一个 44 px 的目标）替换整行工具栏，按下才显示折叠按钮、
**只看 LayerFS 写入** 和 **搜索**。**轨迹时间线**（Trajectory timeline）标题在任何宽度下都是时间线的开关
（箭头、名称和计数）；手机上它默认折起。页面不关时，这个选择按会话记住；在桌面上，你最后一次的选择也会成为
之后会话的默认值。

### 检查器

![检查器里的一次工具调用，停在 LayerFS 标签上](../img/conversation-trajectory-inspector.png)

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 头部（1） | 类型标签，**第 *n* 轮 · 步骤 *n* · *工具***（Turn *n* · Step *n* · *tool*）；**×**（**关闭详情**（Close details）） | × → 关闭 | — | |
| 标签（2） | 工具调用：**摘要**（Summary）· **参数**（Payload）· **结果**（Result）· **LayerFS** · **计时**（Timing）。消息：**摘要** · **计时**。**系统**（SYSTEM）：**摘要** · **参数** · **计时**；**请求**（REQUEST）：**摘要** · **参数** · **工具**（Tools）· **计时**（prompt 有变化时两者都会多出 **差异**（Diff））。检查点：**摘要** · **计时**（记录了它的保存时还有 **LayerFS**） | 点击，或按 ←/→ | — | |
| 内容（3） | **摘要**：**状态**（Status）、**调用 ID**（Call ID）、参数和结果的几行、**LayerFS 调用**（LayerFS calls）、**版本**（Versions）。**参数**：调用参数。**结果**：输出。**LayerFS**：每次调用的 CLI 写法、结果、时间、时长和版本。**计时**：**开始**（Started）、**结束**（Ended）、**时长**（Duration） | — | 参数和结果用 `session.trajectory.record`（没有 LayerFS 调用：读会话日志） | **已截断至 64 KiB。**（Cut at 64 KiB.）、**无参数**（No arguments）、**无输出**（No output）、**此调用没有发出 LayerFS 调用。**（This call made no LayerFS calls.）、**无法读取此记录**（Could not read this record），附 **重试**（Retry） |
| **在日志中打开**（Open in Logs）（4） | 在 **LayerFS** 标签里 **被拒绝：*code***（Refused: *code*）或非零 **退出码 *n***（exit *n*）的旁边 | 按下 → [日志](logs.md)页，并筛选到这次调用 | —（打开日志，日志会读取） | 只在被拒绝或退出码非零时出现 |

### 从此处分叉与恢复到此处

![选中一个轮次检查点：它的版本、在历史中打开、从此处分叉和恢复到此处](../img/conversation-checkpoint.png)

检查点行的检查器显示它的 **消息**（Message）、**状态**（Status）、**分支**（Branch，按历史里的短名称显示，如
**会话 ee46ee0**（Session ee46ee0），只占一行；完整名称在悬停提示里）和 **版本**（Version）
（2，附 **在历史中打开**（Open in History），3，它和这一行的版本块 1 一样，会在历史标签里打开那个提交），
以及两个操作：

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| **从此处分叉**（Fork from here）（4） | 在已完成轮次的已保存检查点上（起点检查点除外） | 按下 → 立即打开一个截止到这一轮的新对话；它的文件从这个检查点开始（它的第一轮会从这里分叉出一个会话分支）。源对话不变 | `checkpoints.branch`（DSH 分叉对话；分叉第一次运行时 `branch fork`） | **未能分叉：*message***（Not forked: *message*） |
| **恢复到此处**（Restore to here）（5） | 在任何已保存的检查点上 | 按下 → **将文件恢复到第 *n* 轮？**（Restore files to turn *n*?，或 **…起点？**（…to the start?）） | — 直到确认 | |

![将文件恢复到第 2 轮？](../img/conversation-restore.png)

*会话会移到在此检查点新建的分支上，之后的轮次从这些文件继续。对话保留所有轮次。之后轮次的文件仍留在
Session ee46ee0 上；“恢复前保存”检查点保留了它们，可从那里再次恢复。*
**取消**（Cancel）· **恢复文件**（Restore files）→ **文件已恢复到第 *n* 轮。**（Files restored to turn *n*.）
分支变为 `dsh.<session>.r<n>`（文件标签里的分支显示 **本会话的分支 · 第 *n* 次恢复**（This session’s branch ·
restore *n*））。还没运行过的分叉只会移动它的起点：*此分叉尚未运行：它的文件将改为从此检查点开始。LayerFS
中不会有任何改动。*

| 对话框 | 打开方式 | 作用 | LayerFS 调用 | 撤销 |
|---|---|---|---|---|
| **将文件恢复到第 *n* 轮？**（Restore files to turn *n*?） | **恢复到此处**（Restore to here） | 先保存 Workspace（**恢复前保存**（Saved before restore）），再在检查点处分叉出一个新的会话分支 | `checkpoints.restore` → `workspace commit`、`branch fork`（写入） | 从 **恢复前保存** 检查点再恢复一次 |

用 **从此处分叉**（或侧边栏的 **分叉**（Fork））得到的对话会显示它继承来的轮次，这些轮次的检查点上有
**来源**（From）：*继承自分叉来源的对话*；`tutorial/t5-site` 上的 **t5 fork: command line** 就是一个。

## 文件

![停在会话分支上的文件标签](../img/conversation-files.png)

和项目页一样的[文件视图](components.md#file-views)，打开时停在这个会话的分支上。下面只列出不同的地方：

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 分支行（1） | **本会话的分支**（This session’s branch）；恢复过之后显示 **本会话的分支 · 第 *n* 次恢复**（This session’s branch · restore *n*）；存档的对话在它保存的分支上继续时显示 **本会话的分支 · 已恢复**（This session’s branch · resumed）；其他分支显示 **会话分支 *名称***（Session branch *name*） | — | `session.state` (读取)：挂载期间 `workspace status --detail`，另有 `project get`、`machine get`、`store get` | |
| 未保存行（2） | **工作区已保存**（Workspace saved），或 **工作区有 *n* 项未保存**（*n* unsaved in the workspace）：会话的 Workspace 里还没被任何检查点保存的改动 | — | 同一次读取；有会话事件时重新读取，可见时每 10 秒读一次 | Workspace 未挂载时隐藏 |
| **分支**（Branch）选择器（3） | **会话 10686ab**（Session 10686ab，会话分支用它的短 id 表示），下面是 **已保存 *版本***（Saved *version*） | 选择 → 项目的另一个分支 | `branch list` (读取) | |
| 文件视图 | 分支上已保存的文件：Workspace 里未保存的改动要等下一个检查点之后才会显示 | 见[文件视图](components.md#file-views) | `file list`、`file read`、… (读取) | |

在历史里某个提交的文件列表中点一个改动过的文件，会在这里打开它在那个提交时的样子。

## 历史

![历史标签](../img/conversation-history.png)

和项目页一样的[历史视图](components.md#history-views)，打开时停在这个会话的分支上：一行摘要
（***n* Branches · *n* checkpoints · *n* Layers**）、图例（**main 上的 Layer**（Layer on main）、**检查点**
（Checkpoint）、**合并**（Merge）、**发布**（Publish）、**未进入 main**（Never reached main））、缩放、
**对比**（Compare）、分支数和 **刷新**（Refresh）。这里，会话分支（**会话 10686ab**（Session 10686ab））上是
轮次检查点，`try-toc` 是智能体试过的旁支分支，`my-edit` 是用户自己的分支，**L2** 是会话发布到 `main` 的
Layer。在轨迹里点版本块，会打开这个标签并选中那个提交；在选中提交的文件列表里点一个改动过的文件，会在
**文件**（Files）标签里打开它在那个提交时的样子。LayerFS 调用就是历史视图的那些（`branch list`、
`commit list`、`commit diff`，读取）。

## 工作区

![工作区标签，带编号标注](../img/conversation-sandbox.png)

工作区标签回答的是“这个项目此刻挂载在哪里，那里在运行什么”。它和机器页 Workspace 标签的样子一样：
左边是列表，右边是所选的 Workspace，用的是 [Sandbox 页面](sandbox.md)同一个窗格：不离开对话就能在它的终端里
输入命令、查看改动和文件、提交。列表显示这个项目的每个 Workspace，不管是谁挂载的（这里是指南自己的 `gj-edit` 和
`gj-chat`，以及另一个智能体的 `session-fork`）。

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| **工作区**（Workspaces）*n*（1） | 当前挂载这个项目的 Workspace 数量；有好几个时显示 **单个**（Single）/ **分屏**（Split） | **分屏** → 最多 4 个 Workspace 并排 | `sandbox list --project` (读取)，然后每个 Sandbox 一次 `sandbox get`；记录还在补全时显示 **正在加载更早的调用**（Loading earlier calls） | 对话的调用有新进展时、显示期间每 15 秒重新读取 |
| 位置（2） | 挂载在哪里：先是 **这台电脑**（This computer，主机挂载），然后是每个 Sandbox，带机器标记和状态（**就绪**（Ready）、**已停止**（Stopped）、**已损坏**（Broken）…） | — | 机器标记用 `GET /api/machines` | |
| Workspace 行（3） | 名称、分支、***n* 个改动**（*n* changed）、此对话的智能体在用时显示 **此对话**（This chat）；运行命令时显示一个圆点和 ***智能体* · *程序***（*agent* · *program*） | 点击 → 在右侧打开 | — | |
| Workspace 窗格（4） | 名称和分支；***n* 个改动**、**提交**（Commit）和 **⋯**（**复制路径**（Copy path）、**卸载…**（Unmount…））；**终端**（Terminal）、**更改**（Changes，附数量）和 **文件**（Files）；**全部**（All）/ **智能体**（Agents）/ **我的**（Mine） | **提交** → 把改动提交到它的分支；**卸载…** → 先询问，说明会失去什么 | `workspace commit`、`workspace unmount`（写入） | Sandbox 无法连接时提交不可用 |
| 终端（5） | 挂载以来在其中运行的命令，最早的在上：每条由谁运行（**其他对话**（Another conversation）、某个智能体、你）、时间、时长、**成功**（ok）/ **退出码 *n***（exit *n*）、命令和输出；底部是 **输入命令**（Type a command） | 输入命令并按 Enter → 在 Workspace 文件夹中运行 | `workspace exec`（写入） | 命令文字或输出没有保留的调用显示 **未保留命令**（command not kept）/ **无输出**（No output） |
| **挂载 Workspace**（Mount a Workspace）（6） | **+** | 按下 → **挂载 Workspace**：先选在哪里运行（一个 Sandbox，或新建一个），再选项目的分支，默认分叉到一个新分支 | 新 Sandbox 用 `sandbox create`；`workspace mount`（写入） | |

没有任何挂载时：显示 **当前没有挂载 *项目***（Nothing mounts *project* now），附 **挂载 Workspace**；
如果之前某次运行里智能体卸载了它们的 Workspace，还会显示 **这个对话之前用过 *n* 个工作区（见轨迹）**
（Earlier in this chat: *n* Workspaces (see Trajectory)）。

## 统计

![统计标签](../img/conversation-stats.png)

项目的存储，和[项目页的统计标签](project.md#stats)是同一个面板，只是没有标题：**从此项目的快照到打包字节**
（From this project’s snapshots to packed bytes，已保存快照 → 新增唯一 → 打包，附去重率和压缩率）、
**在 *store* 打包数据中的占比**（Share of *store*’s packed data，带 **查看 Store 用量**（View Store usage），会打开
Store 页）、**main 最新**（main, latest）、**保存**（Saves）、**Init 导入**（Imported by Init）、**发布到 main**（Publications to main）、
**打包字节随历史增长**（Packed bytes over history）和 **每次保存新增**（What each save added）。会话保存检查点时它会重新读取。

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 存储面板 | 见[项目 › 统计](project.md#stats) | **查看 Store 用量**（View Store usage）→ Store 页 | `GET /api/projects/:id/storage` (读取：`project get`、`project stats`、`store get`) | |

## 在侧边栏中

DSH 自己的 Workspaces 列表不显示项目会话（插件把它们标为项目所有，`session.place`，没有 LayerFS 调用）；
它们列在侧边栏 LayerFS 项目视图里所属的项目下面：

![侧边栏的 LayerFS 项目视图](../img/conversation-marker.png)

1 视图切换（**显示 LayerFS 项目**（Show LayerFS projects）/ **显示 DSH 工作区**（Show DSH workspaces）），
2 项目（**展开或收起 t5-site 中的对话**（Toggle conversations in t5-site）），3 会话。

### 会话行菜单

![会话行的 ⋯ 菜单](../img/conversation-session-menu.png)

会话行的 **⋯**（***session* 的更多操作**（More actions for *session*）），或在这一行上右键，会打开：
**置顶**（Pin）、**重命名…**（Rename…）（1）、**分叉**（Fork）（2）、**复制会话 ID**（Copy session ID）、
**显示暂存文件夹**（Reveal scratch folder）、**显示 LayerFS 调用**（Show LayerFS calls）（3）、
**归档…**（Archive…，可以归档时）和 **删除…**（Delete…）（4）。双击这一行也可以重命名。

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| **重命名…**（Rename…） | **重命名对话**（Rename conversation）：标题 | **重命名**（Rename）→ DSH 给对话改名 | —（DSH 的会话存储） | 标题为空时 **重命名** 不可用 |
| **分叉**（Fork） | | 按下 → 立即打开一个截止到最后一个已完成轮次的新对话，它的文件从那个检查点开始（和在那个检查点上点 **从此处分叉** 一样） | `checkpoints.branch` | *This conversation has no finished turn to fork yet* |
| **显示 LayerFS 调用**（Show LayerFS calls） | | 按下 → [日志](logs.md)，筛选到这个会话和它的子智能体 | `home log --by` (读取) | |
| **删除…**（Delete…） | | 按下 → **删除 *session*？**（Delete *session*?） | — 直到确认 | 会话运行时不提供 |

![删除 t5 greet？](../img/conversation-session-delete.png)

| 对话框 | 打开方式 | 作用 | LayerFS 调用 | 撤销 |
|---|---|---|---|---|
| **删除 *session*？**（Delete *session*?） | **删除…**（Delete…） | *此对话及其检查点将从此 DSH 中删除。它的分支和所有提交作为记录保留在 LayerFS 中。此操作无法撤销。* **取消**（Cancel）· **删除对话**（Delete conversation） | `sessions.delete`（没有 LayerFS 调用：分支和提交都保留） | DSH 里无法撤销；文件仍留在会话分支上 |

## 变体

- **DSH 会话**（DSH sessions）没有这些标签：DSH 自带的轨迹回来了，输入框也一直在。
- 项目会话的**子智能体**显示根会话的项目、分支和 Workspace；它的轨迹是它自己的。
- **分叉出来的对话**从源对话的轮次开始，这些轮次标为继承；从它运行的第一轮起有自己的会话分支。
- **存在 LayerFS 里但没加载的会话**（按 id 打开或导入的）没有实时日志：轨迹列出来自保存回执的
  LayerFS 调用，并显示上面那条说明。

## 状态与提示

- **不在 LayerFS 项目中**（Not in a LayerFS project）· *此对话在本地文件夹中工作…*：这个标签显示在一个
  DSH 会话上（分屏时）。不用处理。
- **无法读取此会话的项目**（Could not read this session’s project），附 **重试**（Retry）：`session.state` 失败了
  （主机或 LayerFS 没有应答）。
- **工作区有 *n* 项未保存**（*n* unsaved in the workspace）：智能体改了文件，下一个检查点会保存它们；
  文件和历史里暂时还看不到。
- LayerFS 调用行上的 **被拒绝：*code***（Refused: *code*）：LayerFS 拒绝了这次调用；检查器的 **LayerFS**
  标签会显示这次调用，那里的 **在日志中打开**（Open in Logs）会打开[日志](logs.md)页并筛选到它。
  `sandbox create` 之前紧挨着一条 `sandbox get … Refused: NotFound` 是正常的：智能体在检查 Sandbox 是否已存在。
- 检查点上的 **未保存：*code***（Not saved: *code*）：保存被拒绝；文件还留在 Workspace 里。

## 下一步

- [日志](logs.md)：这个会话发出的每一次调用（会话行菜单里的 **显示 LayerFS 调用**，或某次调用的
  **此会话的调用**（Calls of this session））。
- [项目](project.md)：对话之外的同一份文件、历史和存储。
- [Sandbox](sandbox.md)：Sandbox 页面和它的 Workspace 窗格。
- [组件](components.md)：[文件视图](components.md#file-views)、
  [历史视图](components.md#history-views)。

## 源码

`src/client/views/`：`index.tsx`（标签何时显示、隐藏输入框）、`TrajectoryView.tsx`、
`TrajectoryInspector.tsx`（从此处分叉、恢复到此处）、`TrajectoryParts.tsx`、
`TrajectoryTimeline.tsx`、`trajectory-model.ts`、`stock-trajectory.ts`、`FileViews.tsx`
（文件、历史、会话那一行）、`SandboxView.tsx`、`model.ts`、`StatsView.tsx`、
`hooks.ts`、`locale.ts`。`src/client/projects/`：`ProjectList.tsx`（侧边栏的项目视图、删除）、
`session-actions.tsx`（行菜单、重命名、分叉、显示 LayerFS 调用）。
`src/client/session/index.tsx`（行标记）。主机：`src/host/sessions/index.ts`
（`session.place`、`session.state`、`session.trajectory`、`session.trajectory.record`、
`checkpoints.branch`、`checkpoints.restore`），`src/host/sessions/service.ts`。
