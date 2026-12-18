<!-- source: c3bdce506322 -->
# 对话

> **位置：** 用过 LayerFS 项目的会话，例如 **Handbook notes**（绑定了 `guide-notes/handbook` 和 `demo-starter/bookshelf`） · **打开方式：** DSH 的会话列表、项目的 **会话**（Sessions）标签、日志里某次调用的 **打开会话**（Open session）、跳转到 · **源码：** 见文末

每个对话都是一个普通的 DSH 会话。一旦它自己的 `"$DSH_LAYERFS_CLI"`（或 SDK）调用用到某个项目，会话就绑定了
那个项目，它的标题栏和标签栏会多出 LayerFS 的部分：项目选择器；轨迹，显示每次工具调用在 LayerFS 里做了什么
（还能在某个检查点分叉或恢复）；当前项目的文件和历史；会话的智能体挂载的 Workspace；以及项目的存储数据。
想跟进或核查智能体对它的项目做了什么，就来这里。

下面的截图用的是指南固定数据里的会话 **Handbook notes**：七轮，它的 bash 命令在 `guide-notes/handbook` 里分叉出
任务分支 `guide-notes` 并在上面写文件；在 `demo-starter/bookshelf` 里分叉出同名分支并写入；把任务分支作为
Workspace `host:gn-notes` 挂载在这台电脑上，在那里运行一条命令并提交；发出一次被拒绝的调用
（`sandbox get notes-box`，**NotFound**）；最后在同一轮里写入两个项目，`guide-notes/handbook` 在后（所以它是
最近一次调用）。

![绑定了两个项目的会话，停在轨迹标签上，带编号标注](../img/conversation-overview.png)

| # | 组件 | 说明 |
|---|---|---|
| 1 | 项目选择器 | 当前项目和它的位置（**1/2**）；菜单列出会话用过的每个项目，最近调用的在前（[见下文](#project-picker)） |
| 2 | 轨迹 | 每一轮的消息和工具调用、每次调用发出的 LayerFS 调用（标有所属项目）、它们保存的版本，以及轮次检查点。取代 DSH 自带的轨迹标签 |
| 3 | 文件 | 当前项目的文件，停在会话最后在那里写入的分支上（[文件视图](components.md#file-views)） |
| 4 | 历史 | 当前项目的分支和提交，**本会话的**（By this session）打开（[历史视图](components.md#history-views)） |
| 5 | 工作区 | 会话的智能体在它的任何项目里挂载的每个 Workspace，以及在那里运行的命令 |
| 6 | 统计 | 当前项目的存储：从快照到打包字节、在 Store 中的占比、保存次数 |

**Chat** 仍是 DSH 自己的；标签栏末尾的 **⋯** 里是 DSH 的其他视图。选择器前面的模式标签（**Standard mode**）
是 DSH 的：任何模式都可以，LayerFS 不加模式。

## 布局

最上面是对话标题栏（标题、DSH 的模式标签、项目选择器、子智能体），然后是标签栏，再下面是标签内容。在
LayerFS 标签上，消息框会让开：轨迹、文件、历史、工作区或统计显示时，输入框是隐藏的，回到 **Chat** 时它会回来，
草稿原样保留。审批和提问仍然会显示。

五个 LayerFS 视图都铺满对话面板；只有 **Chat** 保留 DSH 自己的窄阅读栏。手机上（640 px 及以下）DSH 会把
非核心的对话标签折进它的 **⋯** 菜单，所以每个 LayerFS 视图顶部都有一行标记（**轨迹 · 本会话**
（Trajectory · this session）、**文件 · 本会话**（Files · this session）…）。

从 LayerFS 页面打开对话时（会话标签里的一行或 **打开会话**），对话面板中央会显示 **正在打开对话…**
（Opening the conversation…），直到打开成功或被拒绝。

**标签什么时候出现。** 从没用过 LayerFS 的会话就是原样的 DSH：Chat 和 DSH 自带的轨迹，没有选择器。第一次用到
某个项目的调用（LayerFS 没有拒绝的调用）会绑定它，选择器和标签在一个事件之内出现。子智能体的调用绑定的是它的
根会话，子智能体的对话显示根会话的项目。屏幕上的对话是没用过项目的那种时，这些标签会再次消失。分屏同时显示
一个已绑定和一个未绑定的会话时，未绑定那边的 LayerFS 标签显示 **尚未使用 LayerFS 项目**（No LayerFS project
used yet）。DSH 关闭 **显示代码工作视图**（Show coding view，在 Developer tools 里）设置时，也会隐藏轨迹标签。

## 项目选择器

![项目选择器的菜单](../img/entry-picker.png)

一个当前项目驱动 **文件**、**历史** 和 **统计**：切换它，三者一起变。默认是会话最近一次调用的、仍然存在的
那个项目；你的选择在会话内保留，不会再自己跟着后来的调用变。菜单按最近调用在前列出项目，每个带色点（它在
轨迹里的标签颜色）和会话最后在那里写入的分支；已移除的项目变灰并写明原因（**已移除：此名称现在指向另一个项目**
（Removed: this name now names another project）、**已移除：该项目已不存在**（Removed: the project no longer
exists）），仍可选中以查看它的历史。**打开项目页面**（Open project page）打开当前项目的[项目](project.md)页。
所有状态见[入口 › 项目选择器](entry-points.md#project-picker)。

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 选择器 | `<store>/<project>`、**1/2** | 选一个项目 → 它成为文件、历史和统计的当前项目 | `session.projects`（绑定表，没有 LayerFS 调用） | **无法读取此会话的项目**（Could not read this session’s projects），附 **重试**（Retry）；**无法刷新此会话的项目。**（Could not refresh this session’s projects.）保留上一次的结果 |

## 轨迹

![Handbook notes 的轨迹标签，带编号标注](../img/conversation-trajectory.png)

轨迹回答的是“每一步在 LayerFS 里做了什么”。它就是 DSH 的轨迹（轮次、记录、四条泳道的时间线、检查器），
再加上 LayerFS 的内容：每次工具调用下面列出它发出的 LayerFS 调用，用 CLI 的写法，每条标有所属项目，附上结果和
保存的版本。一条时间线容纳会话用过的所有项目。这个标签读取的是对话自己的日志和其中的 LayerFS 注释，所以不发
LayerFS 调用；会话有 LayerFS 事件时会重新读取，会话运行期间每隔几秒读一次。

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
| 项目标签（9） | 调用所属的项目 `guide-notes/handbook`，带它在[项目选择器](#project-picker)里的色点 | 按下 → 那个项目成为当前项目，并在它上面打开 **文件**（Files）标签 | — | 只用于会话已绑定的项目 |
| LayerFS 调用行（10） | `layerfs file write guide-notes/handbook guide-notes '<15 bytes>' … Committed`：先是调用，然后是结果（**已提交**（Committed）、**已分叉**（Forked）、**新建**（created）、**已挂载**（mounted）、**退出码 0**（exit 0）…）。带内容的参数只显示大小 | 点击 → 检查器的 **LayerFS** 标签 | — | 失败时显示红色的 **被拒绝：*code***（Refused: *code*）、**结果未知**（Outcome unknown）、**退出码 *n***（exit *n*） |
| 版本块（11） | `+ 12ab332f4e9744`：**+** 新版本，**=** 保存但无更改，**→** 指向已有版本 | 点击 → **历史** 标签，停在它所在分支的那个提交 | —（打开历史，历史会读取） | 分支未知时不可用 |
| 检查点行 | **轮次检查点**（Turn checkpoint）或 **恢复**（Restore）（按使用绑定之前的会话还可能显示 **起点检查点**（Start checkpoint）、**手动**（Manual）、**关闭**（Close）），它的消息（`dsh turn 2`）、**已保存更改：*n***（Changes saved: *n*）以及版本。一轮只有写过分支时才记录检查点，每个写过的分支一条条目 | 点击 → 检查器，每条条目都有 **从此处分叉**（Fork from here）和 **恢复到此处**（Restore to here） | — | 保存被拒绝时显示 **未保存：*code***（Not saved: *code*） |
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

检查点行的检查器显示它的 **消息**（Message）、**状态**（Status）、**分支**（Branch）和 **版本**（Version）（版本块，
附 **在历史中打开**（Open in History），会在历史标签里打开那个提交），以及它的操作。一轮记录一个检查点，它写过的
每个分支各一条条目；写过两个分支（在一个项目里或两个项目里）的一轮，每条条目各有一对按钮，用它的项目和分支命名
（**从此处分叉 guide-notes/handbook · guide-notes**（Fork guide-notes/handbook · guide-notes from here）、
**将 … 恢复到此处**（Restore … to here））。

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| **从此处分叉**（Fork from here）（1） | 在已完成轮次的已保存检查点上 | 按下 → 立即打开一个截止到这一轮的新对话，绑定同样的项目；它的文件从这个检查点开始，在从条目头部分叉出的 `<branch>.r<n>` 上。源对话不变 | `checkpoints.branch`（DSH 分叉对话；`branch fork`） | **未能分叉：*message***（Not forked: *message*） |
| **恢复到此处**（Restore to here）（2） | 在任何已保存的检查点上 | 按下 → **将文件恢复到第 *n* 轮？**（Restore files to turn *n*?；这一轮写过多个分支时为 **将 *entry* 恢复到第 *n* 轮？**（Restore *entry* to turn *n*?）） | — 直到确认 | 有轮次在运行时会被拒绝：先停止它 |

![将文件恢复到第 7 轮？](../img/conversation-restore.png)

**取消**（Cancel）· **恢复文件**（Restore files）→ **文件已恢复到第 *n* 轮。**（Files restored to turn *n*.）恢复会在
条目的头部分叉出一个新分支 `<branch>.r<n>`（取下一个空闲编号），并把它绑定到会话；它从不移动或覆盖原来的分支，
所以之后轮次的文件仍留在那里。新分支的名字会在下一轮之前放进智能体的上下文，文件和历史会在它上面打开。恢复会
记成一个 **恢复**（Restore）检查点。项目已被移除、或者名称现在指向另一个项目的检查点，不能恢复（**NotFound**、
**ProjectIdentityChanged**）；对话保留它的历史。

| 对话框 | 打开方式 | 作用 | LayerFS 调用 | 撤销 |
|---|---|---|---|---|
| **将文件恢复到第 *n* 轮？**（Restore files to turn *n*?） | **恢复到此处**（Restore to here） | 为每条要恢复的条目在检查点处分叉出 `<branch>.r<n>` | `checkpoints.restore` → `branch fork`（写入） | 从之后的检查点再恢复一次；原来的分支不受影响 |

用 **从此处分叉** 或 DSH 的 **Fork session** 得到的对话会显示它继承来的轮次，这些轮次的检查点上有
**来源**（From）：*继承自分叉来源的对话*。

## 文件

![停在会话分支上的 guide-notes/handbook 文件标签](../img/conversation-files.png)

和项目页一样的[文件视图](components.md#file-views)，用于当前项目，打开时停在会话最后在那里写入的分支上（它最近
写入的分支，没有则是 `main`）。下面只列出不同的地方：

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| **分支**（Branch）选择器（1） | 会话的分支（`guide-notes`），下面是 **已保存 *版本***（Saved *version*） | 选择 → 项目的另一个分支 | `branch list` (读取) | |
| 文件视图 | 分支上已提交的文件 | 见[文件视图](components.md#file-views) | `file list`、`file read`、… (读取) | |

在历史里某个提交的文件列表中点一个改动过的文件，会在这里打开它在那个提交时的样子。新的任务分支或一次恢复会让
这个标签在它上面重新打开。

## 历史

![历史标签，本会话的已打开](../img/conversation-history.png)

和项目页一样的[历史视图](components.md#history-views)，用于当前项目，打开时停在会话的分支上：一行摘要
（***n* Branches · *n* checkpoints · *n* Layers**）、图例（**main 上的 Layer**（Layer on main）、**检查点**
（Checkpoint）、**合并**（Merge）、**发布**（Publish）、**未进入 main**（Never reached main））、缩放、
**对比**（Compare）、分支数和 **刷新**（Refresh）。**本会话的**（By this session）默认打开：只画出会话写过的分支，
或含有它的某个调用方（它的智能体和子智能体）所做提交的分支；按一下可以看到所有分支。在轨迹里点版本块，会打开
这个标签并选中那个提交；在选中提交的文件列表里点一个改动过的文件，会在 **文件**（Files）标签里打开它在那个
提交时的样子。LayerFS 调用就是历史视图的那些（`branch list`、`commit list`、`commit diff`，读取）。

## 工作区

![工作区标签](../img/conversation-sandbox.png)

工作区标签回答的是“这个会话的智能体挂载在哪里，那里在运行什么”。它列出会话的调用方在它的任何项目里挂载的每个
Workspace（以及从这个标签挂载的），按 Sandbox 分组；右边是所选的 Workspace。它就是机器页的
[Workspace 标签](sandbox.md#workspaces)，列表和窗格的设计都一样：不离开对话就能在它的终端里输入命令、查看改动和文件、提交。

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| **工作区**（Workspaces）*n* | 会话当前挂载的 Workspace 数量；有好几个时显示 **单个**（Single）/ **分屏**（Split） | **分屏** → 最多 4 个 Workspace 并排 | `sandbox list`、`sandbox get` (读取)；记录还在补全时显示 **正在加载更早的调用**（Loading earlier calls） | 对话的调用有新进展时、显示期间每 15 秒重新读取 |
| 位置 | 挂载在哪里：先是 **这台电脑**（This computer，主机挂载），然后是每个 Sandbox，带它的方块图标（圆点表示状态，未就绪时附状态文字：**已停止**（Stopped）、**已损坏**（Broken）…）、名称，以及灰色的所在机器 | 它的折叠箭头可以折叠它 | `sandbox get` (读取) | |
| Workspace 行 | 名称、项目（会话有多个项目时）、挂载后分支有了新提交时显示 **↗**、用琥珀色数字表示的未提交改动数；运行命令时显示一个圆点和 ***智能体* · *程序***（*agent* · *program*） | 点击 → 在右侧打开；悬停 → 它的卡片（**项目**（Project）、**分支**（Branch）、**提交**（Commit）、**改动**（Changes）、**挂载**（Mounted）、**命令**（Commands）） | 改动数还不知道时：`workspace status` (读取，在后台) | |
| Workspace 窗格 | 名称和分支；***n* 个改动**、**提交**（Commit）和 **⋯**（**复制路径**（Copy path）、**卸载…**（Unmount…））；**终端**（Terminal）、**更改**（Changes，附数量）和 **文件**（Files）；**全部**（All）/ **智能体**（Agents）/ **我的**（Mine） | **提交** → 把改动提交到它的分支；**卸载…** → 先询问，说明会失去什么 | `workspace commit`、`workspace unmount`（写入） | Sandbox 无法连接时提交不可用 |
| 终端 | 挂载以来在其中运行的命令，最早的在上：每条由谁运行、时间、时长、**成功**（ok）/ **退出码 *n***（exit *n*）、命令和输出；底部是 **输入命令**（Type a command） | 输入命令并按 Enter → 在 Workspace 文件夹中运行 | `workspace exec`（写入） | 命令文字或输出没有保留的调用显示 **未保留命令**（command not kept）/ **无输出**（No output） |
| **挂载 Workspace**（Mount a Workspace） | **+** | 按下 → 为当前项目打开 **挂载 Workspace**：先选在哪里运行（一个 Sandbox，或新建一个），再选项目的分支，默认分叉到一个新分支。这个 Workspace 属于本对话：LayerFS 把本对话记为它的调用者（Trajectory 里是 `host.mount`），智能体的提示词会在 **Your LayerFS Workspaces** 下列出它。从机器页或项目页挂载则由应用挂载，不属于任何智能体 | 新 Sandbox 用 `sandbox create`；`workspace mount`（写入） | |

没有任何挂载时：列表显示 **还没有挂载**（Nothing mounted yet），右侧显示 **此对话当前没有挂载工作区**（This conversation has no Workspace mounted now），附
**挂载 Workspace**；如果之前某次运行里智能体卸载了它们的 Workspace，还会显示 **这个对话之前用过 *n* 个工作区（见轨迹）**
（Earlier in this chat: *n* Workspaces (see Trajectory)）。固定数据里的会话在这台电脑上挂载了一个，`host:gn-notes`；
它的终端显示智能体在那里运行的命令，以及之后那次被拒绝的调用（**exit 125**）。
一个项目的所有 Workspace，不管是谁挂载的，都在[项目页的工作区
标签](project.md#workspaces)里。

## 统计

![统计标签](../img/conversation-stats.png)

当前项目的存储，和[项目页的统计标签](project.md#stats)是同一个面板，只是没有标题（选择器已写明项目）：漏斗
**已保存快照**（Saved snapshots）→ **新增唯一**（New unique）→ **打包**（Packed），附去重率和压缩率、
**在 *store* 打包数据中的占比**（Share of *store*’s packed data，带 **查看 Store 用量**（View Store usage），会打开
Store 页）、**main 最新**（main, latest）、**保存**（Saves）、**Init 导入**（Imported by Init）、**发布到 main**（Publications to main）、
**打包字节随历史增长**（Packed bytes over history）和 **每次保存新增**（What each save added）。会话写入这个项目时它会重新读取。

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 存储面板 | 见[项目 › 统计](project.md#stats) | **查看 Store 用量**（View Store usage）→ Store 页 | `GET /api/projects/:id/storage` (读取：`project get`、`store get`)、`GET /api/projects/:id/stats?branch=main` (读取：`branch get`、`project stats`，每个 Commit 一次) | |

## 在 DSH 的会话列表中

绑定了项目的会话和其他会话一样列在 DSH 的 Workspaces 列表里，放在打开它的工作区下面，带 DSH 自己的行菜单
（**Pin session**、**Rename**、**Fork session**、**Copy Session ID**、**Show in Finder**、**Archive session**）；
LayerFS 不加标记，也不加菜单项。DSH 的 **Fork session** 一开始就绑定源会话的项目。删除会话（DSH 自己的删除）
会把它的行从绑定表里移除：它离开它的项目的会话标签，而它的项目和分支作为记录留在 LayerFS 里。用过某个项目的
会话列在那个项目的[会话标签](project.md#sessions)里。要查看会话的 LayerFS 调用，用[日志](logs.md)里某次调用的
**此会话的调用**（Calls of this session），或检查器里的 **在日志中打开**（Open in Logs）。

## 变体

- **没用过项目的会话**没有这些部分：DSH 自带的轨迹回来了，输入框也一直在。
- **绑定了多个项目的会话**在选择器里显示 **1/*n***；文件、历史和统计一次显示一个项目，轨迹和工作区同时显示所有
  项目。
- **子智能体**绑定的是它的根会话：它的对话显示根会话的项目；它的轨迹是它自己的。
- **分叉出来的对话**从源对话的轮次开始，这些轮次标为继承，绑定源对话的项目，从它的第一次调用起写自己的分支。
- **已移除或重建的项目**留在选择器里，变灰；同名的新项目不会列出这个会话，对它的调用会新增一行。
- **按使用绑定之前的会话**（旧的项目会话）绑定在它的项目的 `dsh.<session>` 分支上，显示为 **会话 *id***
  （Session *id*），它的检查点已转换。
- **存在 LayerFS 里但没加载的会话**（按 id 打开或导入的）没有实时日志：轨迹列出来自保存回执的
  LayerFS 调用，并显示上面那条说明。

## 状态与提示

- **尚未使用 LayerFS 项目**（No LayerFS project used yet）· *此对话尚未使用 LayerFS 项目…*：这个标签显示在一个
  没有绑定的会话上（分屏时）。不用处理。
- **无法读取此会话的项目**（Could not read this session’s projects），附 **重试**（Retry）：`session.projects` 失败了
  （主机没有应答）。屏幕上已有之前的结果时：**无法刷新此会话的项目。**（Could not refresh this session’s
  projects.），附 **重试**。
- 选择器里**变灰的项目**：已移除或无法访问；原因写在菜单里。
- LayerFS 调用行上的 **被拒绝：*code***（Refused: *code*）：LayerFS 拒绝了这次调用；检查器的 **LayerFS**
  标签会显示这次调用，那里的 **在日志中打开**（Open in Logs）会打开[日志](logs.md)页并筛选到它。
  被拒绝的调用不会绑定任何东西。
- 检查点上的 **未保存：*code***（Not saved: *code*）：保存被拒绝。

## 下一步

- [日志](logs.md)：这个会话发出的每一次调用（某次调用的 **此会话的调用**（Calls of this session））。
- [项目](project.md)：对话之外的同一份文件、历史和存储，以及用过这个项目的每个会话（选择器里的
  **打开项目页面**（Open project page））。
- [Sandbox](sandbox.md)：Sandbox 页面和它的 Workspace 窗格。
- [组件](components.md)：[文件视图](components.md#file-views)、
  [历史视图](components.md#history-views)。

## 源码

`src/client/views/`：`index.tsx`（标签和选择器何时显示、隐藏输入框）、
`ProjectPicker.tsx`、`session-projects.ts`（会话的项目、当前项目）、
`project-marks.tsx`（项目标签）、`TrajectoryView.tsx`、`TrajectoryInspector.tsx`（从此处分叉、
恢复到此处）、`TrajectoryParts.tsx`、`TrajectoryTimeline.tsx`、`trajectory-model.ts`、
`stock-trajectory.ts`、`FileViews.tsx`（文件、历史）、`SandboxView.tsx`、`model.ts`、
`StatsView.tsx`、`hooks.ts`、`locale.ts`。主机：`src/host/sessions/index.ts`
（`session.projects`、`session.state`、`session.trajectory`、`session.trajectory.record`、
`checkpoints.branch`、`checkpoints.restore`），`src/host/sessions/bindings.ts`、
`src/host/sessions/service.ts`。
