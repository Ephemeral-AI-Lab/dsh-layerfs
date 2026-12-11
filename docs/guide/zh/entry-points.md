<!-- source: 28a61c4f7dc1 -->
# 入口

> 截图来自 3080 上的共享主目录；显示的项目是 `t5-site`（docker 上的 Store `tutorial`）。

> **位置：** DSH 窗口里、Center 之外 · **打开方式：** —（一直都在） · **源码：** 见文末

这一页列出 LayerFS 在 DSH 自己的窗口里出现的所有位置：打开 Center 的侧边栏行、在 DSH 工作区和
LayerFS 项目之间切换的开关、侧边栏的 LayerFS 视图及其项目行和会话行、New Session 行上的项目控件、
草稿目录选择器、项目对话，以及从这些地方打开的对话框（项目对话框、侧边栏中的项目、设置 LayerFS）。

![DSH 窗口里的 LayerFS 入口，带编号标注](../img/entry-sidebar.png)

| # | 组件 | 说明 |
|---|---|---|
| 1 | LayerFS 行 | 打开 Center（[主页](home.md)）的侧边栏行 |
| 2 | Workspaces 开关 | **Workspaces** 标题里的 LayerFS 图标：DSH 工作区 ↔ LayerFS 项目 |
| 3 | 项目控件 | New Session 行上的 **无项目**（No project）/ 项目名 |

## 布局

DSH 的侧边栏里有 **LayerFS** 行（和 Plugins、Automation tasks、More 并列）以及 Workspaces 列表。
LayerFS 把它的开关加在列表标题里（DSH 的搜索、筛选和添加按钮旁边）；在 LayerFS 视图里，标题变成
**项目**（Projects），列表显示的是项目及其会话，而不是文件夹。在 New Session 行上，文件夹和模式选择器
旁边，LayerFS 加了项目控件；会话一旦有了项目，它的文件夹选择器就变成草稿目录选择器。项目对话带有
**LayerFS** 智能体预设，以及文件、历史和工作区标签（[对话](conversation.md)）。

## 侧边栏 LayerFS 行

![Center 已打开，侧边栏收成图标栏](../img/entry-center-rail.png)

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| LayerFS 行 | LayerFS 图标和 **LayerFS** | 按下 → Center 打开到上次的页面（第一次是主页），侧边栏收成图标栏；侧边栏展开时，底部的 **保持 LayerFS 中心打开并折叠侧栏**（Fold sidebar with LayerFS Center open）可再次收起它 | —（打开一个视图；之后主页会读取，见[主页](home.md#layout)） | Center 打开时高亮 |
| 1 图标栏上的 LayerFS 图标 | 同一行，收起后只剩图标 | 按下 → Center | — | — |
| 2 LayerFS 项目 | 图标栏上的文件夹图标 | 按下 → 侧边栏重新展开，显示 Workspaces 列表 | — | 只在收起的图标栏上有 |

## LayerFS 视图

![侧边栏的 LayerFS 视图，带编号标注](../img/entry-layerfs-view.png)

这个开关把 DSH 的 Workspaces 列表（文件夹）换成 LayerFS 的列表（在这个 DSH 上有会话的项目），再按一次
换回来。你的选择会记在这个浏览器里。列表先显示最近有会话的项目，共八个，然后是 **再显示 *n* 个**
（Show *n* more；展开后为 **收起**（Show fewer））。在手机或平板上，每一行都是 44 px 的点击目标，行上的
操作不需要悬停就会显示。

| # | 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|---|
| 1 | 开关 | LayerFS 图标；**显示 LayerFS 项目**（Show LayerFS projects）/ **显示 DSH 工作区**（Show DSH workspaces） | 按下 → 另一个列表 | —（记住的视图） | LayerFS 视图下为按下状态 |
| 2 | 搜索 | **搜索会话**（Search sessions） | 按下 → 列表上方出现搜索框；命中的是会话标题（附项目名，或 **已归档**（Archived））；**没有匹配的会话**（No matching sessions）、**仅显示前 *n* 个**（Showing the first *n*） | `sessions.list` (读取) | — |
| 3 | 侧边栏中的项目 | 一个清单图标 | 按下 → [侧边栏中的项目](#projects-in-sidebar) | — | — |
| 4 | + | **新建会话或项目**（New session or project） | 按下 → [新建菜单](#new-menu) | — | 只在 LayerFS 视图里有 |
| 5 | 项目行 | 名称和折叠箭头；两个项目同名时加 **· *store***；不能运行时有一个原因词（**已停止**（Stopped）、**不可用**（Unavailable）、**机器已停止**（Machine stopped）…）。悬停时出现：⚙ **设置 *project***（Set up *project*，打开[项目的设置](#a-projects-settings)）、⋯ ***project* 的更多操作**（More for *project*：**在主页中打开**（Open in Home）、**从侧边栏隐藏**（Hide from sidebar））、+ **在 *project* 中新建会话**（New session in *project*） | 按下 → 展开它的会话；+ → 一个新的项目对话（[见下文](#new-session-in-a-project)） | `projects.recent`（本地）结合 `projects.catalog`：`project list`、`branch list`、`store get` (读取)；+：`sessions.choose`（`project get`，第一次认领时还有 `branch list`、`branch fork`） | + 不可用时显示 **无法在此新建会话：*reason***（Can’t start a session here: *reason*）；项目的机器停止时 **启动 *machine***（Start *machine*）代替它（`machine start`） |
| 6 | 会话行 | 对话标题，然后是它的时间（**3h**）或一个就绪状态词：**正在启动**（Starting）、**已中断**（Interrupted）、**存储在其他位置**（Stored elsewhere）、**不可用**（Unavailable）；置顶时有一个置顶标记 | 按下 → 那个对话；双击 → 重命名；右键或 ⋯ → [会话菜单](#session-menu) | `sessions.open`：日志在本机时没有调用；否则 `branch list`、`project export` | 项目不能运行时这一行不可用，下方的原因说明为什么；**已中断** 的提示文字是错误信息 |

![t5-site 的 ⋯ 菜单](../img/entry-project-more.png)

会话行只用文字说明它能不能运行：标题旁的就绪状态词，以及行下方的原因（如果有）。**不可用**（Unavailable）
表示项目不能运行（机器已停止或损坏，或 Store 打不开）；机器停止时，项目行上有 **启动 *machine***。

打开过、但从未收到消息的项目对话不会列出：保存的日志里只有创建元数据的对话，在它有标题或第一条
消息之前，不会出现在侧边栏（也不会出现在项目的会话列表里）。宿主可以用
`sessions.pruneNeverStarted` 清掉这些草稿（默认只是试运行，传入 `dryRun: false` 才删除）；
`node tools/prune-never-started.mjs` 列出候选，`--apply` 执行删除，并保留当前打开的和所有已加载的对话。

会话列表每 15 秒读一次本地会话，每 60 秒读一次 Store 里归档的对话（`sessions.list`：`branch list`、
`file read`，读取）。为空时显示 **还没有项目会话**（No project sessions yet）和 **新建项目**（New project）。
读取失败时显示 **无法加载项目：*message***（Could not load projects: *message*）和 **重试**（Retry）。

### 会话菜单

![会话行的菜单](../img/entry-session-menu.png)

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| **置顶**（Pin）/ **取消置顶**（Unpin） | | DSH 的置顶；置顶的行显示置顶标记和 **取消置顶** 按钮 | —（DSH 的置顶） | — |
| **重命名…**（Rename…） | | **重命名对话**（Rename conversation）对话框 → **重命名**（Rename） | —（DSH 的标题） | — |
| **分叉**（Fork） | | 在最新一个已完成的回合处切出一个新对话，放在从那个回合的检查点分叉出的分支上 | `checkpoints.branch`（`branch fork`） | **This conversation has no finished turn to fork yet** |
| **复制会话 ID**（Copy session ID） | | 复制它；行下方显示 **已复制会话 ID**（Session ID copied） | — | **无法复制会话 ID**（The session ID could not be copied） |
| **显示暂存文件夹**（Reveal scratch folder） | | 打开会话的草稿目录 | — | 只在它有草稿目录时出现 |
| **显示 LayerFS 调用**（Show LayerFS calls） | | 打开按这个会话的调用筛选的[日志](logs.md) | `home log` (读取) | — |
| **归档…**（Archive…） | | 对话离开列表（在 DSH 的 Archived 列表里可以找回） | —（DSH 的归档） | **未归档**（Not archived），附 **重试**（Try again） |
| **删除…**（Delete…） | | **删除 *session*？**（Delete *session*?）“对话及其检查点会从这个 DSH 删除。它的分支和每个提交都作为记录留在 LayerFS 里。此操作无法撤销。” → **删除对话**（Delete conversation） | —（DSH 的删除；LayerFS 保留分支） | 只用于可以删除的对话 |

### 新建菜单

![新建菜单](../img/entry-new-menu.png)

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| **新建会话于**（New session in）› *项目* | 最多 5 个最近用过、能运行的项目 | 在那个项目里新建一个对话 | `sessions.choose`：`project get` | — |
| **其他项目**（Other project） | | 项目对话框的项目列表（[挑选](#pick)） | — | — |
| **新建项目**（New project） | | [项目对话框](#project-dialog)的新建项目 | 见那里 | — |
| **导入文件夹**（Import a folder） | | 项目对话框的导入文件夹 | 见那里 | — |

### 侧边栏中的项目

![侧边栏中的项目](../img/entry-sidebar-manage.png)

主目录里的每个项目，各带一个复选框，决定侧边栏是否显示它。

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 筛选 | **筛选 *n* 个项目**（Filter *n* projects） | 输入 → 按名称、Store 或机器筛选 | — | — |
| 行 | 复选框、**项目**（Project；名称重复时加 **· *store***）、**Store**、**机器**（Machine；主机显示为 **这台 Mac**（This Mac），多台时加 **+n**）、**会话**（Sessions）、**最近会话**（Last session；或 **创建于** *时间*） | 勾选 / 取消勾选 → 项目出现在侧边栏或从中离开；点列标题排序 | `projects.catalog` (读取) | 已从 LayerFS 移除的项目显示 **已从 LayerFS 移除**（Removed from LayerFS） |
| **隐藏 *n* 个已移除的项目**（Hide *n* Removed） | | 取消勾选所有已移除的项目 | —（记在这个浏览器里） | 只在有这类项目时出现 |
| **完成**（Done） | | 关闭 | — | — |

## New Session 项目控件

![项目控件的菜单](../img/entry-hero-menu.png)

空白的 New Session 行显示 **Scratch · Standard mode · 无项目**（No project）。选一个项目，这个会话就成了
项目会话：它的文件放在项目里，文件夹变成草稿目录。

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 控件块 | **无项目**（No project）或项目名；aria 为 **LayerFS 项目：*project***（LayerFS project: *project*） | 按下 → 菜单 | `session.place`（主机状态，没有调用） | **无法读取此会话的项目**（Could not read this session's project），附 **重试**（Retry） |
| **无项目**（No project） | 会话没有项目时打勾 | 选择 → 普通的 DSH 会话 | — | — |
| 项目行 | 每个可用的项目：名称和运行位置（`macos-host`、`docker, macos-host`…；悬停显示 Store）；悬停时有 ⚙ **设置 *project***（Set up *project*） | 选择 → 会话加入这个项目（智能体预设变成 **LayerFS**）· ⚙ → [项目的设置](#a-projects-settings) | `sessions.choose`：`project get`，第一次认领时还有 `branch list`、`branch fork`；之后在后台同步 Store | **无法打开项目：*message***（Could not open the project: *message*） |
| **新建项目**（New project）· **导入文件夹**（Import a folder） | | → 以对应模式为这个空白会话打开[项目对话框](#project-dialog) | 见那里 | — |
| 导入进度 | **正在导入 *name***（Importing *name*）· 正在统计文件（Counting files）、正在检查（Checking）、正在发送文件（Sending files）、正在写入层（Writing layers）、正在记录项目（Recording the project）、正在打开（Opening） | — | `project init`（轮询的任务） | **导入失败**（Import failed），附 **关闭**（Dismiss） |

默认项目被删除后，会退回 **无项目**（No project）。

### 在项目中新建会话

所有 **新建会话**（New session）按钮（这里、主页的项目行、侧边栏的 +、项目对话框）做的事都一样：
如果没选文件夹，就建一个 **Scratch** DSH 工作区，把它接为会话的文件夹，然后把会话放进项目
（`sessions.choose`：`project get`，项目第一次被认领时还有 `branch list` 和 `branch fork`）。
放置被拒绝时不会创建对话：空白会话会被归档，拒绝信息会在按下按钮的地方显示。对话打开时带
**LayerFS** 智能体预设。打开期间，面板中央会显示 **正在打开对话…**（Opening the conversation…）：
它是一枚状态胶囊，不是遮罩，不会让任何东西变暗，也不会挡住操作。

## 草稿目录选择器

草稿有了项目之后，**草稿：*folder***（Scratch: *folder*）就代替 DSH 的文件夹选择器（选定之前显示
**Scratch: new folder**：“这个会话发出第一条消息时，会为它新建一个草稿目录。可以另选一个来代替。”）。

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 控件块 | **草稿：*folder***（Scratch: *folder*） | 按下 → 菜单 | `sessions.scratchOptions`（DSH 工作区，没有调用） | **无法列出文件夹：…**（Could not list folders: …） |
| 工作区文件夹 | DSH 的工作区，附路径 | 选择 → 那个文件夹成为会话的草稿目录（智能体的工作文件夹） | `sessions.scratch`（没有调用） | — |
| **浏览本地文件夹**（Browse local folders） | | DSH 的文件夹选择器 → 同上 | `sessions.scratch`（没有调用） | — |
| **输入文件夹路径**（Enter a folder path） | | 对话框 **选择草稿目录**（Choose scratch folder）：“所选本地文件夹是本项目会话的草稿目录，其中的文件不会保存到项目中。” · **本地文件夹路径**（Local folder path）· **选择文件夹**（Select folder）/ **取消**（Cancel） | `sessions.scratch`（没有调用） | **无法选择草稿目录：…**（Could not select scratch folder: …） |

## 项目对话

![t5-site 的一个对话](../img/entry-project-session.png)

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| Workspaces 列表（DSH 视图） | 项目会话不在这里：LayerFS 给每个项目会话的行打上标记并把它藏起来，所以它们只列在 LayerFS 视图里各自的项目下面 | 切到 LayerFS 视图才能看到它们 | 每行一次 `session.place`（主机状态，没有调用） | — |
| 1 会话行 | 当前打开的对话，在它的项目下高亮 | — | — | — |
| 智能体预设 | 标题旁的 **LayerFS**；提示文字：“LayerFS project sessions: everything through bash and the LayerFS CLI ($DSH_LAYERFS_CLI), so a project on any machine works the same way.” | — | — | — |
| 2 标签 | **Chat**、**轨迹**（Trajectory）、**文件**（Files）、**历史**（History）、**工作区**（Workspaces）、**统计**（Stats） | → [对话](conversation.md) | 见那里 | 手机上 DSH 把它们收进 **⋯**；这时每个视图开头会写 ***视图* · 本会话** |

## 项目对话框

一个对话框，四种模式：**新建项目**（New project）、**导入文件夹**（Import a folder）、项目列表（**项目**（Projects））
和某个项目自己的设置。可以从侧边栏的 +、项目控件、主页的 **新建项目** 和添加菜单，以及每个
⚙ **设置 *project***（Set up *project*）打开它。

### 新建项目

![新建项目，带编号标注](../img/entry-project-new.png)

一个可滚动的表单：先是名称，然后是 **存储**（Store），再是 **机器**（Machine），底部是 **取消**（Cancel）、
**创建**（Create）和 **创建并打开**（Create and open）。按你的顺序填好需要的内容；还缺东西时按下按钮，
表单会滚动到缺的地方并标出来（**输入一个名称**（Enter a name）、**需要名称**（Needs a name）、
**请选择存储**（Pick a Store））。

| # | 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|---|
| 1 | 名称 | **项目名称**（Project name）；名称有变化时显示 **保存为 *slug***（Saved as *slug*） | 输入 | — | **存储 *store* 中已有项目 *name*。换个名称，或选另一个存储。**（Store *store* already has a project named *name*. Pick another name or Store.） |
| 2 | 从文件夹 | 一个文件夹图标 | 按下 → 表单变成[导入文件夹](#import-a-folder) | — | — |
| 3 | 存储类型 | **SQLite** · **PostgreSQL**（悬停显示数量） | 选择 → 该类型的 Store；自动选中这种类型上次用过的 Store，没有则新建一个 | `GET /api/storage` (读取) | — |
| | Store 磁贴 | 该类型最多四个 Store：名称和 *机器* · *n* 个项目（主机显示为 **这台 Mac**（This Mac）；上次用过的那个标 **上次使用**（last used）），或 PostgreSQL Store 的地址；**全部 *n* 个存储**（All *n*）→ 完整列表（**选择存储**（Choose a Store），带筛选）；**新建 SQLite 存储**（New SQLite Store）/ **连接 PostgreSQL**（Connect PostgreSQL） | 选一个，或新建一个：**存储名称**（Store name；占位文字是项目名） | `GET /api/storage` (读取) | 名称已被占用时自动改成一个可用的名字：“已有名为 *taken* 的存储，新存储将命名为 *store*。”（A Store named *taken* exists, so the new one is named *store*.） |
| | 机器 | 磁贴（**这台 Mac · 默认**（This Mac · Default）、**Docker**、**Lima 虚拟机**（Lima VM）…）、**全部 *n* 台机器**（All *n*；**选择机器**（Choose a machine）：运行中、已停止、目前无法在此运行）、**新建机器**（New machine） | 选择 Store 文件放在哪里（“Store 文件所在的位置，其项目的会话也在那里运行。”）；**新建机器** → 主页 › 机器并打开添加机器，之后带着你已填写的内容回来 | `GET /api/platforms`：`home get` (读取) | 已停止的机器会先提供 **启动 *machine***（Start *machine*）（`machine start`）；为已有 Store 选另一台机器时显示 **把 *store* 转移到 *machine***（Transfers *store* to *machine*），按钮变成 **转移并创建**（Transfer and create） |
| 4 | **创建**（Create） | | 创建项目但不开会话；项目页在 Center 中打开 | `store create`、`project init`（轮询的任务）、`store move`（不在主机上时）；文件夹检查 `POST /api/project-sources/check` | Store 需要转移时不提供 |
| 5 | **创建并打开**（Create and open） | | 同上，然后在其中打开一个会话 | 同上，然后 `sessions.choose` | 每一步显示进度；被拒绝时显示 **创建已停止**（Create stopped），附 **修改 *part***（Edit *part*） |

![存储部分](../img/entry-project-store.png)
![机器部分](../img/entry-project-machine.png)

对话框的宽度由外壳决定；手机上，对话框会长到外壳允许的高度：带 **关闭**（Close）的头部和底部固定不动，
中间的表单滚动。每个控件都是 44 px 的点击目标，过长的说明会换行，而不是以省略号结尾。

![手机上的新建项目：一张全高对话框](../img/entry-project-phone.png)

#### PostgreSQL

![PostgreSQL，选中了连接 PostgreSQL](../img/entry-project-pg.png)

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| Store 磁贴 | PostgreSQL Store 及其地址；**连接 PostgreSQL**（Connect PostgreSQL） | 选一个，或连接一个新的 | `GET /api/storage` (读取) | — |
| **数据库 URL**（Database URL） | ⓘ “不含用户、密码或 passfile，例如 postgresql://db.internal:5432/app。” | 输入；含登录信息的 URL 会被拒绝；Linux 上填 `localhost` 会给出警告并提供 **改用 127.0.0.1**（Use 127.0.0.1） | — | **需要数据库 URL**（Needs a database URL） |
| **用户**（User）、**密码**（Password） | ⓘ “由这台电脑为此 Store 保存：密码经标准输入交给 LayerFS，之后不再显示。” | 输入 | 创建时 `store connect`（密码经标准输入）和 `store get` | **需要用户**（Needs a user）、**需要密码**（Needs a password） |
| **挂接的机器**（Attached machines） | 复选磁贴：先是已挂接的机器，附 Store 在那里的响应（**可达**（Reachable）、***n* ms**、**无法连接**（Can’t reach）、**未检查**（Not checked）），然后是可以挂接的（**+ 挂接**（+ attach）），最后是其余的；**设为首个**（Make first）/ **首个会话**（First session）选择首个会话在哪里运行 | 勾选即挂接；ⓘ “任何挂接的机器都能运行此项目的会话；每个会话启动时各自选择一台。” | 每台新勾选的机器 `store attach --machine` | **至少挂接一台机器**（Attach at least one machine）、**选择首个会话的运行位置**（Choose where the first session runs）；按钮变成 **挂接 *n* 台并创建**（Attach *n* and create） |

### 导入文件夹

![导入文件夹，带编号标注](../img/entry-project-import.png)

同样的表单，最前面多了一个 **文件夹**（Folder）字段：“复制其中的全部内容，包括 .git 和被忽略的文件。
原文件夹不会被修改。”名称会跟着文件夹变，直到你自己输入一个。

| # | 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|---|
| 1 | **浏览**（Browse） | | 一个文件夹列表（**选择文件夹**（Choose a folder）、**上一级文件夹**（Parent folder）、**使用此文件夹**（Use this folder）） | — | 在另一台电脑上：“文件夹对话框只能在运行 DSH 的电脑上打开。请输入文件夹路径。” |
| 2 | **改为空项目**（Start empty） | | 回到新建项目 | — | — |
| 3 | **导入**（Import） | | 导入但不开会话；打开项目页 | `store create`、`project init <folder>`、`store move` | 选好文件夹之前显示 **请选择文件夹**（Pick a folder） |
| 4 | **导入并打开**（Import and open） | | 同上，然后打开一个会话 | 同上，然后 `sessions.choose` | — |

### 挑选

![项目列表](../img/entry-project-pick.png)

| # | 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|---|
| 1 | 搜索 | **搜索项目或存储**（Search projects or Stores） | 输入 → 筛选 | — | — |
| | 行 | 名称、*store* · *机器*、***n* 个会话**（*n* sessions） | 按下 → 在其中新建会话 | `sessions.choose`：`project get` | 一个原因词，或机器停止时显示 **启动 *machine***（Start *machine*） |
| 2 | ⚙ | **设置 *project***（Set up *project*，悬停时出现） | → 这个项目的设置，带 **项目**（Projects）返回链接 | — | — |
| 3 | **导入文件夹**（Import a folder）· 4 **新建项目**（New project） | | → 对应模式 | — | — |

### 项目的设置

![t5-site 的设置](../img/entry-project-configure.png)

| # | 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|---|
| | 存储 | Store 的名称和 *机器* · *大小* · *n* 个项目 | — | `GET /api/storage` (读取) | PostgreSQL：改为显示挂接的机器 |
| 1 | **打开**（Open） | | → Center 里的 Store 页 | — | — |
| 2 | 机器 | 磁贴；当前那台标着 **在此**（here） | 选另一台 → **转移到 *machine***（Transfer to *machine*；Store 随之迁移） | `store move`（任务） | 已停止的机器会先提供 **启动 *machine***（Start *machine*） |
| 3 | ⋯ | **更多**（More）：**从侧边栏隐藏**（Hide from sidebar）、**删除对话**（Delete conversations） | 隐藏 → 项目从侧边栏的 LayerFS 视图里消失，直到它有新会话；删除 → **删除 *project* 中的对话？**（Delete conversations in *project*?） | —（记在这个浏览器里）/ DSH 的删除 | **已隐藏，直到它有新会话**（Hidden until its next session） |
| 4 | **完成**（Done） | | 关闭 | — | — |

Store 已经不在的项目会显示：“此项目的存储已不在这个 LayerFS 主目录中。它的对话仍然保留。”，附
**打开主页**（Open Home）。

## 设置 LayerFS

![设置 LayerFS，带编号标注](../img/entry-setup.png)

可以从主页的 **设置**（Settings，在 LayerFS × DSH 面板里）、从设置卡片打开；缺东西时，每次加载页面它也会
自己弹出一次（除非你选了 **稍后**（Later））。它读取 `setup.status`（`home get`，文件夹还不存在时还有
`home init`）。

| # | 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|---|
| | LayerFS | **就绪**（Ready）或 ***n* 项待处理**（*n* to fix） | — | — | — |
| | 文件夹 | LayerFS 文件夹的路径；**内容**（Contents）展开显示它里面有什么（Store、机器、Sandbox、日志、项目对话…） | **打开**（Open）→ 在 Finder 中打开这个文件夹；不能用时给出一行可复制的修复命令 | `home get` (读取) | **刚刚创建**（Created just now）、**由旧版 LayerFS 创建**（Made by an older LayerFS）、**尚未创建**（Not created yet）、**无法读取**（Can’t be read） |
| 1 | **更改文件夹**（Change folder） | | 一个路径字段，附 **使用**（Use） | — | “DeepSeek Harness 重启后使用 *folder*。” |
| | 运行时 | **LayerFS 2.0.0** 及其提交；**详情**（Details）→ 它的各个部分（CLI、主机守护进程（Host daemon）、Linux 包（Linux bundle）、Node SDK） | — | `--version --json`、`help --json` (读取) | **不完整**（Incomplete）、**没有 Linux 包**（No Linux bundle）、**来自不同构建**（From mixed builds） |
| 2 | **更改版本**（Change version） | | 打开运行时选择器（见下） | — | — |
| | 机器类型 | ***n*/*total* 种类型可用**（*n* of *total* types available）：主机、Docker、Lima、Apple Container | **安装**（Install）/ **设置**（Set up）→ 操作说明；**检查**（Check）→ 重新读取 | `GET /api/machines?fresh=1`：`home get`、`machine get`、`machine list` (读取) | **就绪**（Ready）、**可用**（Available）、**未安装**（Not installed）、**未运行**（Not running）、**需要设置**（Needs setup）、**需要 Linux 包**（Needs the Linux bundle） |
| 3 | **重新检查**（Check again） | | 全部重新读取 | 同上 | — |
| | **稍后**（Later） | 只在缺东西时出现 | 关闭；待办挪到主页 | —（记在这个浏览器里） | — |
| 4 | **完成**（Done） | | 关闭 | — | 缺东西时不可用 |

![更改版本](../img/entry-setup-runtime.png)

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| **CLI 或构建文件夹**（CLI or build folder） | 一个构建文件夹或它的 `bin/layerfs` | **使用此构建**（Use this build）→ 保存 CLI 的真实路径 | `runtime.save`：`--version --json`、`help --json` | **请使用绝对路径。**（Use an absolute path.） |
| **机器镜像缓存（可选）**（Machine image cache (optional)） | | 输入一个文件夹 | — | — |
| **取消**（Cancel） | | 关闭选择器 | — | — |

### 设置卡片

LayerFS 还没设置好时，它会出现在 Center 里、代替主页的标签：**LayerFS 尚未设置**（LayerFS isn’t set up
yet）——“选择运行时并检查 LayerFS 文件夹，即可开始使用项目和机器。”（或 **完成 LayerFS 设置**（Finish
setting up LayerFS）），附 **设置 LayerFS**（Set up LayerFS）→ 上面的对话框。

## 变体

- Workspaces 的 **DSH 视图与 LayerFS 视图**：项目会话只在 LayerFS 视图里列出。
- 项目对话框里的 **SQLite 与 PostgreSQL**：PostgreSQL 多了数据库 URL 和登录，机器部分变成
  **挂接的机器**（Attached machines，会话可以在哪里运行），而不是文件放在哪里。
- **创建与创建并打开**（以及 **导入** 与 **导入并打开**）：前者创建项目并在 Center 中打开项目页；后者还会
  在其中打开一个会话。
- **机器停止时**，项目的 + 会变成 **启动 *machine***（Start *machine*），侧边栏和项目列表都一样。

## 此处打开的对话框

| 对话框 | 打开方式 | 作用 | LayerFS 调用 | 撤销 |
|---|---|---|---|---|
| 项目对话框 | 侧边栏 +、项目控件、⚙、主页 | 新建项目、导入文件夹、挑选、设置 | `store create`、`project init`、`store move`、`sessions.choose` | 在主页删除项目 |
| 侧边栏中的项目 | LayerFS 视图标题里的清单图标 | 侧边栏显示哪些项目 | — | 重新勾选 |
| 设置 LayerFS | 主页的 **设置**（Settings）、设置卡片、自动弹出 | 文件夹、运行时、机器类型 | `home get` | 重新选回原来的运行时 |
| 选择草稿目录（Choose scratch folder） | **输入文件夹路径**（Enter a folder path） | 设置项目会话的草稿目录 | — | 另选一个 |
| 重命名对话（Rename conversation） | 会话的 **重命名…**（Rename…）或双击 | 重命名它 | — | 再重命名一次 |
| 删除 *session*？（Delete *session*?） | 会话的 **删除…**（Delete…） | 从这个 DSH 删除对话；分支保留 | — | 无 |

## 状态与提示

- 项目行上的原因词（**已停止**（Stopped）、**不可用**（Unavailable）、**机器已停止**（Machine stopped））说明了 +
  为什么不可用；提示文字写明原因，最常见的情况点 **启动 *machine***（Start *machine*）就能解决。
- 项目控件上的 **无法打开项目**（Could not open the project）：项目、它的 Store 或它的机器连不上；打开主页看是哪一个。
- 会话行下面的 **未归档**（Not archived）：DSH 拒绝了归档；提示文字里是 DSH 的消息。

## 下一步

[主页](home.md) · [对话](conversation.md) · [项目](project.md) · [机器](machine.md) ·
[诊断](health.md) · [日志](logs.md)

## 源码

`src/client/storage/index.tsx`（侧边栏行、图标栏收起）· `src/client/projects/WorkspacesView.tsx`、
`ProjectList.tsx`、`session-actions.tsx`、`SearchResults.tsx`、`list-locale.ts`、`view-mode.ts`、
`hooks.ts`、`recent.ts` · `src/client/hero/HeroProject.tsx`、`ScratchPicker.tsx`、`locale.ts` ·
`src/client/session/index.tsx`、`session.module.css` · `src/client/projects/setup/ProjectDialog.tsx`、
`Tiles.tsx`、`MachineTiles.tsx`、`run.ts`、`model.ts`、`locale.ts` ·
`src/client/setup/SetupDialog.tsx`、`SetupCard.tsx`、`RuntimePicker.tsx`、`store.ts` ·
`src/host/sessions/index.ts`（`sessions.*`、`session.place`、`projects.recent`、`projects.catalog`）·
`cordis.patch.yml`（`preset-layerfs` 那一行）· 截图：`tools/guide/shots/entry-points.mjs`
