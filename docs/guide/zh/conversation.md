<!-- source: 72ce0c43b984 -->
# 对话

> **位置：** 项目会话的对话，例如 `handbook` 里的 **Fake session** · **打开方式：** 侧边栏的 LayerFS 项目列表（`Workspaces ›` LayerFS 视图 `› handbook › Fake session`）、主页的项目行、日志行里的会话名、调用上的 **打开会话**（Open session） · **源码：** 见文末

项目会话是一种 DSH 对话，它的文件放在一个 LayerFS 项目里。项目会话在屏幕上时，标签栏会多出
LayerFS 的几个标签：轨迹，显示每次工具调用在 LayerFS 里做了什么；会话分支上的项目文件和历史；
它所运行的 Sandbox 的实时示意图；还有项目的存储数据。想跟进或核查智能体对项目做了什么，就来这里。

![停在轨迹标签上的项目会话，带编号标注](../img/conversation-overview.png)

| # | 组件 | 说明 |
|---|---|---|
| 1 | **LayerFS** 标签 | 会话的智能体预设（DSH 自己的标题栏标签）。提示文字：*LayerFS project sessions: everything through bash and the LayerFS CLI ($DSH_LAYERFS_CLI)…* |
| 2 | 轨迹 | 每一轮的消息和工具调用，每次调用发出的 LayerFS 调用以及它们保存的版本。取代 DSH 自带的轨迹标签 |
| 3 | 文件 | 这个会话分支上的项目文件（[文件视图](components.md#file-views)） |
| 4 | 历史 | 项目的分支和提交，打开时停在这个会话的分支上（[历史视图](components.md#history-views)） |
| 5 | 工作区 | 当前挂载此项目的位置（在这台电脑上或在 Sandbox 中），以及每个工作区里运行的命令 |
| 6 | 统计 | 项目的存储：从快照到打包字节、在 Store 中的占比、保存次数 |

**Chat** 仍是 DSH 自己的；标签栏末尾的 **⋯** 里是 DSH 的其他视图。

## 布局

最上面是对话标题栏（标题和 **LayerFS** 预设标签），然后是标签栏，
再下面是标签内容。在项目会话的 LayerFS 标签上，消息框都会让开：轨迹、文件、历史、Sandbox 或统计显示时，
输入框是隐藏的，回到 **Chat** 时它会回来，草稿原样保留。审批和提问仍然会显示。

五个 LayerFS 视图都铺满对话面板；只有 **Chat** 保留 DSH 自己的窄阅读栏。超宽窗口上，
文件、历史、统计和轨迹停在 1600 px，工作区标签没有这个上限。手机上（640 px 及以下）
DSH 会把非核心的对话标签折进它的 **⋯** 菜单，所以每个 LayerFS 视图顶部都有一行标记：
**轨迹 · 本会话**（Trajectory · this session）、**文件 · 本会话**、**历史 · 本会话**、
**Sandbox · 本会话** 或 **统计 · 本会话**。Chat 没有：它是 DSH 的。

从侧边栏、主页的项目行、日志行里的会话名或 **打开会话**（Open session）打开对话时，
对话面板中央会显示 **正在打开对话…**（Opening the conversation…）。它是一枚状态胶囊，
不是遮罩：没有变暗层，也不接收点击；打开成功或被拒绝时立刻消失。

**标签什么时候出现。** 只有项目会话（或它的子智能体）在屏幕上时才会加上这些标签；切到 DSH 会话时
它们会被移除，DSH 会话恢复 DSH 的 Chat 和自带的轨迹。每个对话标题栏都会问主机：这个会话有没有
LayerFS 项目（`session.place`，没有 LayerFS 调用），标签稍后跟着出现，所以切换对话时轨迹标签不会闪。
分屏同时显示一个项目会话和一个 DSH 会话时，两边都有这些标签。DSH 那边的 LayerFS 标签显示
**不在 LayerFS 项目中**（Not in a LayerFS project），它的轨迹是 LayerFS 的审计视图（不显示 DSH 的
token 用量、prompt 差异和实时工具输出），而 DSH 那边的输入框一直保留。这五个标签和这条审计轨迹是
相对普通 DSH 会话的一个已知差异。关掉项目会话即可回到原生 DSH。

DSH 关闭 **显示代码工作视图**（Show coding view，即 Developer tools）设置时，轨迹标签会完全隐藏：
原生 DSH 和 LayerFS 都一样。Chat 和其余 LayerFS 标签还在，重新打开设置后轨迹就会回来。

## 轨迹

![轨迹标签，第一轮之前的部分已展开，带编号标注](../img/conversation-trajectory.png)

轨迹回答的是“每一步在 LayerFS 里做了什么”。它就是 DSH 的轨迹（轮次、记录、四条泳道的时间线、检查器），
再加上 LayerFS 的内容：每次工具调用下面列出它发出的 LayerFS 调用，用 CLI 的写法，附上结果和保存的版本。
这个标签读取的是对话自己的日志和其中的 LayerFS 注释，所以不发 LayerFS 调用；会话有 LayerFS 事件时
它会重新读取（最多每秒一次），会话运行期间每 3 秒读一次。

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| ⊟ **轮次**（Turns）（1） | 折叠所有轮次，或展开（⊞）。默认展开最后 3 轮 | 按下 → 所有轮次折叠 / 展开 | —（视图状态） | 没有任何轮次显示时不可用 |
| ⊟ **LayerFS 调用**（LayerFS calls）（2） | 折叠每次工具调用下的 LayerFS 调用行（⊞ 展开） | 按下 → 对全部 **折叠 LayerFS 调用**（Collapse LayerFS calls）/ **展开 LayerFS 调用**（Expand LayerFS calls） | — | 只在项目会话里有。显示中的工具调用都没有 LayerFS 调用行时不可用 |
| **只看 LayerFS 写入**（Only LayerFS writes）（3） | 一个筛选开关 | 打开 → 只留下其 LayerFS 调用写过东西（或保存了版本）的工具调用 | — | 只在项目会话里有。一个都没有时显示 **没有符合筛选条件的记录**（Nothing matches the filter）。手机上它在 **筛选**（Filters）里面 |
| 计数（4） | **新版本：*n* · 来自工具调用：*m* · 总计 *时长***（Versions created: *n* · by tool calls: *m* · Total *duration*），在 **轨迹时间线**（Trajectory timeline）标题里 | — | `session.trajectory`（没有 LayerFS 调用：读会话日志和它的注释） | 示例里所有版本都来自轮次检查点，所以 **来自工具调用：0**（by tool calls: 0）。无论窗口多宽、时间线折起还是展开，这些数字都在标题上 |
| **搜索**（Search）（5） | 按文字筛选记录 | 输入 → 显示匹配的记录，所在轮次自动展开，上下文消息就地显示 | — | |
| 时间线（6） | 四条泳道：**输入**（Input）、**模型**（Model）、**工具**（Tools）、**LayerFS**，横轴是对话的时间（筛选和搜索只去掉标记，横轴和 **总计** 不变）。**LayerFS** 泳道给会话的每个检查点都画一根刻度，包括这一页还没加载的轮次 | 点一个标记 → 选中那条记录，展开它的轮次，解除挡住它的筛选，表格滚动到它。轮次已加载时，检查点刻度选中那一行；轮次没加载时，刻度打开 **历史** 标签并停在那个提交。按标题 → 折起 / 展开泳道 | — | **无计时数据**（No timing data）；标记密集处显示 *标签* **（附近另有 *n* 项）**（(and *n* more nearby)）。任何宽度下都折在标题后；第一页只有一轮或零轮时默认折起，手机上默认折起 |
| **由 DSH 发起**（By DSH）（7） | 每轮一行 **LAYERFS**，列出 DSH 自己发出的调用（创建 Sandbox、挂载 Workspace、一次保存）。写入和被拒绝的调用逐条列出，读取只计数 | 点击 → 检查器列出它们 | — | **未显示的读取：*n***（Reads not shown: *n*）。这里出现拒绝是正常的（第一次创建之前的 `sandbox get … Refused: NotFound`） |
| 轮次标题（8） | **第 *n* 轮**（Turn *n*）· 开始时间 · 时长；之前的内容显示为 **第一轮之前**（Before the first turn） | 点击 → 折叠 / 展开这一轮 | — | |
| **上下文消息：*n***（Context messages: *n*）（9） | DSH 加进这一轮的消息（指令、提醒） | 点击 → 显示它们（**隐藏上下文消息**（Hide context messages）再折起来） | — | |
| 记录行 | 类型标签（**用户**（USER）、**助手**（ASSISTANT）、**工具**（TOOL）、**检查点**（CHECKPOINT）、**LAYERFS**）、文字、时间或时长。工具调用写作 `name summary → result`；只调用了工具的助手步骤写作 **仅工具调用**（Tool calls only），带 **已思考**（Thought）或 **已中断**（Interrupted）徽标 | 点击 → 在检查器里打开 | — | 工具运行时显示 **运行中…**（Running…） |
| LayerFS 调用数（10） | 这次工具调用发出的 LayerFS 调用个数，有写入时带颜色 | — | — | |
| LayerFS 调用行（11） | `layerfs workspace exec dsh-…:main '<92 bytes>' --stream` · **退出码 0**（exit 0），以及它的版本。带内容的参数只显示大小 | 行左侧的箭头 → 折叠 / 展开。点这一行 → 检查器的 LayerFS 标签 | — | 失败时显示红色的 **被拒绝：*code***（Refused: *code*）、**结果未知**（Outcome unknown）、**退出码 *n***（exit *n*） |
| 版本块（12） | `+ 127a92356fc83f`：**+** 新版本，**=** 保存但无更改，**→** 指向已有版本（虚线） | 点击 → **历史**（History）标签，停在它所在分支的那个提交 | —（打开历史，历史会读取） | 分支未知时不可用 |
| 检查点行 | **轮次检查点**（Turn checkpoint）/ **起点检查点**（Start checkpoint）/ **手动**（Manual）/ **恢复**（Restore）/ **关闭**（Close），它的消息（`dsh turn 1`），**已保存更改：*n***（Changes saved: *n*）或 **无更改**（Unchanged） | 点击 → 检查器；它在时间线上的刻度会选中这一行（轮次没加载时，刻度打开历史） | — | 保存被拒绝时显示 **未保存：*code***（Not saved: *code*） |
| **显示更多行（隐藏 *n* 行）**（Show more rows (*n* hidden)） | 超过 400 行之后 | 按下 → 再显示 400 行 | — | |
| 孤立行 | **不在已加载日志中的调用**（Call outside the loaded log）和调用 id：工具调用不在已加载日志里的回执 | 点击 → 检查器 | — | |

在 Chat 里对工具调用点 DSH 的 **Inspect**，会在这个标签上打开那次调用（选中那一行，展开它的轮次，解除筛选）。
存在 LayerFS 里、但没在这里加载的会话，会显示 **对话日志未加载：只显示来自保存回执的 LayerFS 调用。**
（The conversation log is not loaded: only LayerFS calls from saved receipts are shown.）

### 在手机上

面板留给轮次列表：筛选折起来，时间线默认折起，剩下的空间全给轮次。

- **筛选**（Filters）是一个 44 px 的目标，替换整行工具栏。按下才显示折叠按钮、
  **只看 LayerFS 写入**（Only LayerFS writes）和 **搜索**（Search）；再按一次收起。
- **轨迹时间线**（Trajectory timeline）标题就是时间线的开关，任何宽度下都在：箭头、名称，
  以及计数（版本、来自工具调用、总计）。手机上它默认折起，只露出这一行标题；按下
  展开四条泳道，再按收起。页面不关时，这个选择按会话记住；在桌面上，你最后一次的选择
  也会成为之后新会话的默认值（存在这个浏览器的 localStorage 里）。没有选过时，第一页
  只有一轮或零轮就默认折起，更长的第一页默认展开。
- 每个检查点都是 **LayerFS** 泳道上的一根刻度，包括还没加载轮次的检查点（起点检查点
  也在内），所以这条泳道是会话完整的保存历史，而不只是这一页的。轮次已加载时，点刻度
  会选中那一行检查点；轮次没加载时，点刻度会打开 **历史** 标签并停在那个提交（分支已知时），和点版本块
  一样。刻度是一根细线，不是 44 px 的按钮：相邻检查点有时只差几个像素，放大点击区会打开
  错误的那一个。

![手机上的轨迹：筛选按钮和折起的轨迹时间线标题](../img/conversation-phone.png)

### 检查器

![检查器里的一次工具调用，停在 LayerFS 标签上](../img/conversation-trajectory-inspector.png)

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 头部（1） | 类型标签，**第 *n* 轮 · 步骤 *n* · *工具***（Turn *n* · Step *n* · *tool*）；**×**（**关闭详情**（Close details）） | × → 关闭 | — | |
| 标签（2） | 工具调用：**摘要**（Summary）· **参数**（Payload）· **结果**（Result）· **LayerFS** · **计时**（Timing）。消息：**摘要**（Summary）· **计时**（Timing）。有保存的检查点：**摘要**（Summary）· **LayerFS** · **计时**（Timing） | 点击，或按 ←/→ | — | |
| 内容（3） | **摘要**（Summary）：**状态**（Status）、**调用 ID**（Call ID）、参数和结果的几行、**LayerFS 调用**（LayerFS calls，个数）、**版本**（Versions）。**参数**（Payload）：调用参数。**结果**（Result）：输出。**LayerFS**：每次调用的 CLI 写法、结果、时间、时长和版本。**计时**（Timing）：**开始**（Started）、**结束**（Ended）、**时长**（Duration） | — | 参数和结果用 `session.trajectory.record`（没有 LayerFS 调用：读会话日志） | **已截断至 64 KiB。**（Cut at 64 KiB.）、**无参数**（No arguments）、**无输出**（No output）、**此调用没有发出 LayerFS 调用。**（This call made no LayerFS calls.）、**无法读取此记录**（Could not read this record），附 **重试**（Retry） |
| **在日志中打开**（Open in Logs） | **LayerFS** 标签里被拒绝或失败的 LayerFS 调用：在 **被拒绝：*code***（Refused: *code*）或非零 **退出码 *n***（exit *n*）的结果旁边 | 按下 → [日志](logs.md)页，并筛选到这次调用 | —（打开日志，日志会读取） | 只在被拒绝或退出码非零时出现 |

![选中一个轮次检查点：它的保存、产生的版本和“在历史中打开”](../img/conversation-checkpoint.png)

检查点行（1）会在 **LayerFS** 标签（2）上打开它的保存：主机在这一轮结束时运行的 `workspace commit`、
**Committed**，以及版本（3）和它的分支。点 **在历史中打开**（Open in History）（4）或版本块，
会在历史标签里打开那个提交。

## 文件

![停在会话分支上的文件标签](../img/conversation-files.png)

和项目页一样的[文件视图](components.md#file-views)，打开时停在这个会话的分支上
（分支选择器显示**本会话的分支**（This session’s branch））。下面只列出不同的地方：

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 分支块（1） | **本会话的分支**（This session’s branch），带一个圆点（会话的 Workspace 挂载时为绿色）；恢复过之后显示 **本会话的分支 · 第 *n* 次恢复**（This session’s branch · restore *n*）；从存档恢复并继续时显示 **本会话的分支 · 已恢复**（This session’s branch · resumed）；其他分支显示 **会话分支 *名称***（Session branch *name*） | — | `session.state` (读取)：挂载期间 `workspace status --detail`，另有 `project get`、`machine get`、`store get`，用来确认项目能运行 | |
| 未保存行（2） | **工作区已保存**（Workspace saved），或 **工作区有 *n* 项未保存**（*n* unsaved in the workspace）：Workspace 里还没被任何检查点保存的改动 | — | 同一次读取（Workspace 覆盖层的计数）；有会话事件时重新读取，可见时每 10 秒读一次 | Workspace 未挂载时隐藏 |
| 文件视图 | 分支上已保存的文件：Workspace 里未保存的改动要等下一个检查点之后才会显示 | 见[文件视图](components.md#file-views) | `file list`、`file read`、… (读取) | |

在历史里某个提交的文件列表中点一个改动过的文件，会在这里打开它在那个提交时的样子。

## 历史

![历史标签](../img/conversation-history.png)

和项目页一样的[历史视图](components.md#history-views)，打开时停在这个会话的分支上。不同之处：
在轨迹里点版本块，会打开这个标签并选中那个提交（轮次还没加载的检查点刻度也一样）；
在选中提交的文件列表里点一个改动过的文件，会在 **文件**（Files）标签里打开它在那个提交时的样子。
LayerFS 调用就是历史视图的那些（`branch list`、`commit list`、`commit diff`，读取）。

## 工作区

![工作区标签，带编号标注](../img/conversation-sandbox.png)

工作区标签（records layout 4 之前叫 Sandbox）回答的是“这个项目此刻挂载在哪里，那里在运行什么”。它和机器页的工作区标签一样：
左边是列表，右边是选中的工作区，用的是 Sandbox 页面同一个面板：不离开对话就能在终端里输入命令、查看改动和文件、提交。
**+** 再挂载这个项目的一个工作区。没有回放。

| 组件 | 显示内容 | 交互 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| **工作区**（Workspaces）*n*（1） | 当前挂载此项目的工作区数量 | — | `GET /api/projects/<key>/sandboxes`（读取：`sandbox list --project`），列表没有读出工作区的 Sandbox 再各读一次 `sandbox get` | 对话的调用有新进展时、页面可见时每 15 秒重新读取 |
| 位置（2） | 挂载在哪里：先是 **本机**（This computer，**本机挂载**（Host mount），直接挂在主机上），然后是每个 Sandbox，带机器标记和机器名；只有未就绪时才显示状态词（**损坏**（Broken）、**已停止**（Stopped）…） | — | 机器标记用 `GET /api/machines` | 没有任何工作区挂载此项目的 Sandbox 不列出 |
| 工作区行（3） | 名称、运行命令时会闪动的圆点、分支、此对话的智能体在用时显示 **此对话**（This chat），然后是谁在运行什么（***智能体* · *程序***）或谁在那里运行过命令 | 点击 → 在右侧打开 | — | **尚无命令**（No commands yet）；会话自己的工作区显示 **本会话自己的工作区：记录检查点**（This session’s own Workspace: records checkpoints） |
| 工作区条（4） | 名称和分支；**终端**、**改动**（附数量）和 **文件**；智能体在其中运行过命令后显示 **全部** / **智能体** / **我的**（All / Agents / Mine） | **提交**（Commit）→ 把改动提交到它的分支；⋯ → **复制路径**（Copy path）、**在 Sandbox 页打开** / **在机器页打开**；**关闭 *名称***（Close *name*）→ 立即卸载，丢弃未提交的改动 | `workspace commit`、`workspace unmount --discard --force`（写入） | Sandbox 无法访问时提交和关闭不可用 |
| 终端（5） | 挂载以来在其中运行的命令，最早的在上：智能体的（谁运行、智能体输入的命令、输出）和在这里输入的；正在运行的在最下面 | 输入命令并按回车 → 在工作区文件夹中运行 | `workspace exec`（写入）；智能体的命令来自每个智能体的 `logs.list` 和 `session.trajectory` | 还没有运行任何命令时显示 **运行一条命令，其输出会显示在这里**（Run a command; its output appears here） |
| **+**（6） | 挂载这个项目的一个工作区 | 点击 → **挂载 Workspace**（Mount a Workspace）：**运行位置**（Where it runs：项目 Store 所在机器上的一个 Sandbox，或 **新建 Sandbox…**；不提供对话自己的 Sandbox，它随对话关闭），然后是项目已固定、已选好对话分支并分叉到新分支的挂载表单 | 新 Sandbox 用 `sandbox create`；`workspace mount`（写入） | 新 Sandbox 启动时显示 **正在等待 *名称* 启动…**（Waiting for *name* to start…）；会再次选中上次为这个项目选的 Sandbox |

没有任何挂载时：**当前没有挂载 *项目***（Nothing mounts *project* now）（从此项目挂载的工作区，无论在这台电脑上还是在 Sandbox 中，
都会显示在这里），附 **挂载 Workspace**（Mount a Workspace）。

项目页的工作区标签和 Sandbox 页面用的是同一个面板：在一处输入的命令，在其他地方也看得到。

## 统计

![统计标签](../img/conversation-stats.png)

项目的存储，和[项目页的统计标签](project.md#stats)是同一个面板，只是没有标题：
**从此项目的快照到打包字节**（From this project’s snapshots to packed bytes，已保存快照 → 新增唯一 → 打包，
附去重率和压缩率，以及 **重播**（Replay）），**在 Store *store* 中的占比**（Share of Store *store*，带
**查看 Store 用量**（View Store usage），会打开 Store 页），**main 最新**（main, latest），
**保存**（Saves），**发布到 main**（Publications to main），**打包字节随历史增长**（Packed bytes over history）
和 **每次保存新增**（What each save added）。会话保存检查点时它会重新读取。

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 存储面板 | 见[项目 › 统计](project.md#stats) | **查看 Store 用量**（View Store usage）→ Store 页 | `GET /api/projects/:id/storage` (读取：`project get`、`project stats`、`store get`) | |

## 变体

- **DSH 会话**没有这些标签：DSH 自带的轨迹回来了，输入框也一直在。
- 项目会话的**子智能体**显示根会话的项目、分支和 Sandbox；它的轨迹是它自己的。
- **存在 LayerFS 里但没加载的会话**（按 id 打开或导入的）没有实时日志：轨迹列出来自保存回执的
  LayerFS 调用，并显示上面那条说明。
- **项目会话标记。** 在 DSH 的 Workspaces 列表里，项目会话那一行会被拿掉（插件把它标为项目所有，
  `session.place`，没有 LayerFS 调用）；这个会话改为列在侧边栏 LayerFS 项目视图里它所属的项目下面：

  ![侧边栏的 LayerFS 项目视图](../img/conversation-marker.png)

  1 视图切换（**显示 LayerFS 项目**（Show LayerFS projects）/ **显示 DSH 工作区**（Show DSH workspaces）），2 项目
  （**展开或收起 handbook 中的对话**（Toggle conversations in handbook）），3 会话。

## 状态与提示

- **不在 LayerFS 项目中**（Not in a LayerFS project）· *此对话在本地文件夹中工作…*：这个标签显示在一个
  DSH 会话上（分屏时）。不用处理。
- **无法读取此会话的项目**（Could not read this session’s project），附 **重试**（Retry）：`session.state` 失败了
  （主机或 LayerFS 没有应答）。
- **工作区有 *n* 项未保存**（*n* unsaved in the workspace，琥珀色）：智能体改了文件，下一个检查点会保存它们；
  文件和历史里暂时还看不到。
- LayerFS 调用行上的 **被拒绝：*code***（Refused: *code*）：LayerFS 拒绝了这次调用；这一行的箭头和检查器的
  LayerFS 标签会显示调用内容。检查器里的 **在日志中打开**（Open in Logs）会打开[日志](logs.md)页并筛选到这次调用；
  退出码非零（**退出码 *n***（exit *n*））的失败调用也有同样的按钮。
- 检查点上的 **未保存：*code***（Not saved: *code*）：保存被拒绝；文件还留在 Workspace 里。

## 下一步

- [日志](logs.md)：这个会话发出的每一次调用，标有轮次和检查点（点日志行里的会话名会打开这个对话）。
- [项目](project.md)：对话之外的同一份文件、历史和存储。
- [Sandbox](sandbox.md)：会话所用 `dsh-…` Sandbox 的 Sandbox 页。
- [组件](components.md)：[文件视图](components.md#file-views)、
  [历史视图](components.md#history-views)。

## 源码

`src/client/views/`：`index.tsx`（标签何时显示、隐藏输入框）、`TrajectoryView.tsx`、
`TrajectoryInspector.tsx`、`TrajectoryParts.tsx`、`TrajectoryTimeline.tsx`、
`trajectory-model.ts`、`stock-trajectory.ts`、`FileViews.tsx`（文件、历史、会话分支那一行）、
`SandboxView.tsx`、`WorkspaceTerminal.tsx`、`model.ts`、`StatsView.tsx`、`hooks.ts`、
`locale.ts`。`src/client/session/index.tsx`
（行标记）。主机：`src/host/sessions/index.ts`（`session.place`、`session.state`、
`session.trajectory`、`session.trajectory.record`、`session.annotations`），
`src/host/sessions/service.ts`（`view`），`src/host/logs/index.ts`（`logs.list`、
`logs.output`）。
