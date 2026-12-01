<!-- source: 2b625332402a -->
# 主页

> 标有「隔离测试数据」的截图来自当前版本的实际组件，使用独立浏览器和示例数据。其余截图来自早期演示环境。

> **位置：** `LayerFS › 主页` · **打开方式：** 侧边栏的 **LayerFS** 行、任意 Center 页面的第一个面包屑、跳转到的“页面”分组 · **源码：** 见文末

主页是 Center 的第一页：这个 LayerFS 主目录里的一切，一眼看全。来这里看看有什么需要你处理，
找一个项目、Store、机器或 Sandbox，或者新建一个。

![主页（带编号）（隔离测试数据，当前界面）](../img/home-overview.png)

*隔离测试数据。*

| # | 组件 | 说明 |
|---|---|---|
| 1 | 导航栏 | [组件 › 导航栏](components.md#nav-bar)：后退、前进、面包屑（这里只有 **主页**，Home）、**跳转到…**（Jump to…）、**添加**（Add） |
| 2 | 概览头部 | [组件 › 概览头部](components.md#overview-head)：标题、固定使用的运行时、需要你关注的事项，以及刷新按钮 |
| 3 | 标签页 | **项目**（Projects）*n* · **Store**（Stores）*n* · **机器**（Machines）*n* · **Sandbox**（Sandboxes）*n*，每个都带总数；总数后面，标签页里每一类问题各有一个圆点和计数（见[状态与信号](#states-and-signals)） |
| 4 | 搜索和排序 | 筛选项目列表，并决定它的顺序 |
| 5 | 项目行 | 一个项目：它的 Store、会话、Workspace、最近会话和最近提交、大小。手机上它是卡片，不是表格行 |

## 布局

[导航栏](components.md#nav-bar)横在每个 Center 页面的最上方。导航栏下面，
[概览头部](components.md#overview-head)告诉你有没有需要处理的事，然后是五个标签页：
项目、Store、存储桶、机器和 Sandbox。
每个标签页的操作（**新建项目**，New project；**新建 Store**，New Store；**连接数据库**，Connect a database；
**添加存储桶**，Add bucket；**新建机器**，New machine；**诊断这台主机**，Diagnose this host；**新建 Sandbox**，New Sandbox）
放在标签栏的右端。在任一标签页按一行，会打开它的[预览](components.md#peek)：盖在页面右侧的面板，
显示这一项的数字、列表和操作；拖动它的左边缘可调整宽度。主页在两次访问之间什么都不记，只记住 Store 标签页选中的种类和视图，以及预览的宽度。

手机上，概览头部的状态行会单独占一条：文字按需要换行，操作按钮挪到下一行，不压住上面的标题和按钮。
标签条可以左右滑动，选中的标签会被完整滚进视野。在任何触屏上，以及宽度不超过 834 px 的窗口里，
Store 标签页的两个切换各占一行（[组件 › 鼠标和触屏布局](components.md#mouse-and-touch-layouts)）。

主页打开时会读取存储视图（`GET /api/storage`：`home get`、`project list`、`store list`、
每个 PostgreSQL Store 的 `store get`）和项目目录（`GET /api/projects`：`project list`）；页面可见时每 15 秒再读一次，
数据变更后也会重新读取。500 毫秒内的存储和项目通知会合并处理。项目有变更时，项目目录和存储视图都会刷新。操作失败时，
概览头部下方会出现一条红色提示条，带 **关闭**（Dismiss）。

## 概览头部与提示

![概览头部（隔离测试数据，当前界面）](../img/home-overview-head.png)

*隔离测试数据。*

概览头部是一个共用组件；完整的表格见
[组件 › 概览头部](components.md#overview-head)，它列出的提示见
[组件 › 待处理提示](components.md#needs-you-notices)。

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 1 概览 | 页面的标题 | — | —（静态） | — |
| 2 运行时 | `LayerFS 2.0.0 · 12345678`，固定使用的构建和它的提交号 | 按下 → 打开[设置 LayerFS](entry-points.md#set-up-layerfs) | `--version --json` (读取，运行时发现) | **LayerFS 不可用**（LayerFS unavailable）、**正在读取 LayerFS…**（Reading LayerFS…） |
| 3 状态行 | 最紧急的那件事和它的修复，或者 **没有需要处理的事项**（Nothing needs your attention） | 每件事各自的按钮（见[待处理提示](components.md#needs-you-notices)） | 按钮自己的调用 | 事项前有圆点（故障红、警告琥珀）；按 **还有 {n} 个**（+{n} more）可展开或收起其余待处理事项及其操作按钮 |
| 5 刷新 | 一个环形箭头；它的提示写着上次检查的时间 | 按下 → 重新读取 Store、项目和机器，并重新运行主目录检查 | `home get`、`project list`、`store list`、`project list` (读取)，然后 `home doctor` | 检查运行期间显示进行中圆点 |

手机上，标题下方的宿主状态行会单独占一条：状态词换行，它的唯一操作按钮按拇指大小挪到下一行，
不会压在上面那一行上。

Docker 无法运行时，标题旁会出现 **Docker 无法运行**（Docker unavailable）胶囊；按它可以查看原因和它
点名的 docker 机器。诊断发现的问题只计在导航栏的诊断按钮上，从未备份过的 Store 也不算待处理事项。

## 导航栏

当前主页导航栏，标号 1–3 分别是诊断、日志和设置。

手机上（宽度不超过 640 px）导航栏只有一行：后退、一个显示当前页面的地址框、**+**（添加，Add），以及一个 **⋯ 更多**
（More）菜单——前进、诊断、日志、设置、正在进行的传输都收在里面，有刷新的页面还会多一项刷新。按地址框会打开跳转到，
它的第一组 **上级路径**（Path above）的第一项就是上一级。宽度在 641 到 834 px 之间时，面包屑可以左右滑动，
你所在的页面永远不会是被截掉的那一级。

![主页导航栏：1 诊断、2 日志、3 设置（隔离测试数据，当前界面）](../img/home-navigation.png)

*隔离测试数据。*

以下早期多 Store 示例显示面包屑切换器。

![项目页上的导航栏](../img/home-nav-bar.png)

这里展示的是 `主页 › Store › demo-starter › bookshelf` 上的导航栏，各部分都齐全。完整
表格见：[组件 › 导航栏](components.md#nav-bar)。

![面包屑的切换菜单](../img/home-crumb-switcher.png)
![跳转到（隔离测试数据，当前界面）](../img/home-jump.png)

*隔离测试数据。*

![按标题或 ID 搜索会话（隔离测试数据，当前界面）](../img/home-jump-search.png)

*隔离测试数据。*
![添加菜单（隔离测试数据，当前界面）](../img/home-add-menu.png)

*隔离测试数据。*

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 1 后退 · 2 前进 | 箭头 | 按下 → 上一个或下一个 Center 页面（最多保留 50 个） | —（本地历史） | 到头时不可用 |
| 3 面包屑 | `主页 › Store › demo-starter › bookshelf` | 按一个面包屑 → 去那一页；**…** → 为了放得下而折叠起来的上级 | —（页面跳转） | 最后一个面包屑就是你所在的页面；触屏上每个面包屑都是 44 px 的点击目标，当前这一级保留完整宽度，上级面包屑滚到一边，列表始终滚到它；手机上由地址框代替 |
| 4 面包屑切换 | 上级面包屑后面的一个箭头，或当前面包屑上的一个小三角，在它有同级项时出现 | 按下 → 列出它的同级项（每个 Store、该 Store 里的每个项目……）→ 打开其中一个 | —（来自已经读到的存储视图） | 只有同级项多于一个时才出现 |
| — 传输 | **{n} 个传输**（{n} transfers），带与 Store 页及卡片一致的单调百分比与进度条，在迁移、备份或恢复进行时出现 | 按下 → 那个 Store 的页面（只有一个时），或一个列出它们的菜单（有多个时） | —（已读到的存储视图里的任务） | 没有任务运行时隐藏 |
| 5 跳转到… | 一个带 **⌘K** 的搜索框；手机上是地址框 | 按下或按 **⌘K** → 跳转到对话框：输入文字，**↑ ↓** 移动，**Enter** 打开，**Esc** 关闭。没输入时先列出 **上级路径**（Path above）和 **同级页面**（Beside this page） | —（在主页已读到的内容中搜索） | **没有与“{q}”匹配的项**（Nothing matches “{q}”）；有其他对话框打开时不可用 |
| 6 刷新 | 一个环形箭头，除主页外每个页面都有 | 按下 → 页面重新读取 | 页面自己的读取 | 读取时显示一个圆点 |
| 7 添加 | **+ 添加**（+ Add） | 按下 → **新建会话**（New session）、**新建项目**（New project）、**导入文件夹**（Import a folder）、**新建 Sandbox**（New Sandbox）、**新建 Store**（New Store）、**连接数据库**（Connect a database）、**新建机器**（New machine）、**添加存储桶**（Add bucket） | 各项对应的对话框（见[在此打开的对话框](#modals-opened-here)） | **新建机器**和**新建 Sandbox** 不可用时仍会显示，并说明原因 |
| 诊断 | 盾牌图标，主目录检查有发现时显示数量；手机上在 **更多** 里 | 按下 → `LayerFS › 诊断`（[诊断](health.md)） | `GET /api/doctor/results`（读取主机内存） | 有错误时计数为红色，有警告时为橙色 |
| 日志 | 列表图标；手机上在 **更多** 里 | 按下 → `LayerFS › 日志`（[日志](logs.md)） | —（导航） | — |
| 设置 | 齿轮图标；手机上在 **更多** 里 | 按下 → [设置 LayerFS](entry-points.md#set-up-layerfs) | `home get`（通过 `setup.status` 读取） | — |
| 更多 | **⋯ 更多**（More），手机上唯一的工具菜单 | 按下 → **前进**（Forward）、**诊断** 及其计数、**日志**、**设置**、**刷新**，以及正在进行的传输 | 各项自己的调用 | 宽度不超过 640 px 时出现；徽标显示诊断的计数，有错误为红色 |

## 项目

![项目行和它的预览](../img/home-projects-row.png)

这个主目录里每个 Store 中的每个项目。回答的是“它在哪儿、谁在用、有多大、
最近什么时候改过”。

手机上列表是卡片，不是表格。每张卡片带项目名和绿色的运行中标签、**最近会话**（Last session）
及其时间、最新提交那一行，以及 ⋯；Store、会话数、Workspace 数、提交数、分支数和大小这些数字都离开卡片。
按一张卡片会以整高面板打开项目的预览。

![手机上的主页：单行导航栏、可横向滑动的标签和项目卡片](../img/home-phone.png)

![手机地址栏胶囊和跳转对话框](../img/home-phone-jump.png)

*隔离的示例数据。*

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 搜索 | **搜索项目和 Store**（Search projects and Stores） | 输入 → 只留下项目名或 Store 名匹配的行；**/** 聚焦，**Esc** 清空；标签页计数显示为 **{n} / {total}**（{n} of {total}） | —（筛选已读到的行） | **没有匹配“{query}”的项目**（No project matches “{query}”），带 **清除搜索**（Clear search） |
| 排序 | **最近会话，从新到旧**（Last session, newest first） | 可选 **默认顺序**（Default order）、**大小，从大到小**（Size, largest first）或 **名称，A 到 Z**（Name, A to Z） | —（本地排序） | — |
| 1 行 | 整行（手机上是卡片） | 按下 → 项目的[预览](components.md#peek)：磁贴 **提交**、**分支**、**文件**、**大小**；**详情**（Details：它的 **Store** 和 **机器**，各自可打开其页面，以及 **更新**、**创建时间**）；**最新提交**（Latest commit）；它的 **会话**；以及它的 **Workspace**：从它挂载的每个 Workspace，依据 Workspace 自己的记录（Sandbox 不绑定任何项目），附上它所在的 Sandbox、Branch、机器以及那个 Sandbox 是否在运行，按下 → Sandbox 的 Workspace 标签页并选中它；再按一次或按 **Esc** 关闭 | 会话：`sessions.list`（只在本地，不调用 LayerFS）；Workspace：`sandbox list` 和 `workspace list --detail`（读取，在 `GET /api/machines` 中） | 预览打开时这一行带底色 |
| 2 项目名 | **handbook**、绿色的 **{n} 个运行中**（{n} running）标签，以及最新提交那一行（`Session ef98eca3 · events 0–59`，或者一条提交说明和分支） | 按下 → [项目](project.md)页 | `project list` (读取)；提交那一行用 `branch get`、`project stats` (读取，`GET /api/stores/:id/projects`) | — |
| 3 Store | Store 的图标和名称 | 按下 → [Store](store.md) 页 | —（页面跳转） | 手机卡片上没有 |
| 会话 · Workspace | 只有计数（绿色的 **{n} 个运行中**（{n} running）标签在项目名旁边：它在运行中 Sandbox 里的 Workspace）；会话数只在有活动会话时才有悬停提示，Workspace 数的悬停提示列出每个 Workspace 及其 Sandbox 和 Branch（有运行中的还会注明运行数量） | 按一个计数 → 预览 | 同行 | 没有时显示 `—`；手机卡片上没有 |
| 最近会话 · 最近提交 | 相对时间 | — | `branch get` (读取) | 没有时显示 `—`。手机上 **最近会话** 及其时间单独占名称下面一行，再下面是提交行 |
| 提交 · 分支 · 大小 | 数字 | — | `project stats` (读取)；大小用 `GET /api/projects/:key/size`：`project get`、`project stats`、`store get` (读取) | —；手机卡片上没有 |
| 4 会话行 | 预览里：**Fake session**、它的状态词——**活动中**（Active）、**已中断**（Interrupted）或 **在 Store 中**（In Store），空闲的会话不显示状态词——以及时间 | 按下 → 在 DSH 中打开这个对话 | `sessions.open`：日志在本地时不调用；否则 `branch list`、`project export`（从 Store 导入） | Store 不可用时不可按 |
| 5 预览操作 | **新会话**（New session，会话标题处也有 **+ 新建**）、**导出…**（Export…）、**打开**（Open） | **新会话** → 新建一个项目对话（见[入口 › 在项目中新建会话](entry-points.md#new-session-in-a-project)）；**导出…** → 导出对话框；**打开** → 项目页 | `sessions.choose`：`project get`（第一次还有 `branch list`、`branch fork`） | Store 不可用时 **新会话** 不可按 |
| | 预览里的一条 Sandbox 行，**运行中**（Running） / **已停止**（Stopped） | 按下 → [Sandbox](sandbox.md) 页 | —（页面跳转） | — |
| 6 ⋯ | **{name} 的操作**（{name} actions） | 按下 → **打开**（Open）、**新会话**（New session）、**删除项目…**（Delete project…） | 见下表 | — |

![项目菜单](../img/home-project-menu.png)

| 菜单项 | 结果 | LayerFS 调用 |
|---|---|---|
| **打开**（Open） | 项目页 | — |
| **新会话**（New session） | 一个新的项目对话 | `sessions.choose`：`project get` |
| **删除项目…**（Delete project…） | [确认对话框](components.md#confirm-dialog) **删除 {name}？**（Delete {name}?）：“项目及其全部历史都会从它的 Store 中删除，且无法撤销。”输入项目名后 **删除**（Delete）才可用。 | `project delete` |

没有项目时：**还没有项目**（No projects yet）——“项目是保存在 LayerFS Store 中的一个文件夹。”，带
**新建项目**（New project）。

## Store

![Store，SQLite](../img/home-stores.png)

这个主目录里的 Store（按种类分开）。回答的是“每个 Store 放在哪儿、里面有什么、
有没有备份”。顶部的切换选择 **SQLite** *n* 或 **PostgreSQL** *n*；备份去往的存储桶有自己的标签页。

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 1 种类 | 两个磁贴：**SQLite** *{n}* 和 **PostgreSQL** *{n}* | 按下 → 该种类的行；会被记住 | —（本地视图状态） | — |
| 2 新建 Store | **新建 Store**（New Store，SQLite），或 **全部检查**（Check all）和 **连接数据库**（Connect a database，PostgreSQL），在标签栏右端 | 按下 → 新建 Store / 连接数据库对话框；**全部检查** 会检查每个 PostgreSQL Store，并在预览中打开第一个检查失败的 Store | `store create` / `store connect` / `store doctor` | — |
| 3 Store 行 | 一行：名称、所在机器、大小、项目数、上次备份、状态圆点 | 按下该行 → 它的[预览](components.md#peek)：**项目**、**大小**、**所在机器**、**上次备份**；**详情**；**项目**（5 个，之后为 **另有 n 个**）、**备份**（每个存储桶一个 **备份**）；**添加存储桶**、**添加项目**、**升级…**（Upgrade…，只在格式较旧且 LayerFS 能升级时出现；详情里 **格式** 旁也有），**压缩…**（Compact…，会先确认；Store 在等待时置灰并显示原因）；名称 → Store 页面；⋯ 里是 [Store 菜单](components.md#store-menu) | `GET /api/storage` (读取)；项目 `GET /api/stores/:id/projects` (读取，预览打开时) | 迁移或备份进行时显示任务行；**机器已停止** 附 **启动** |

没有 Store 时：**还没有 SQLite Store。**（No SQLite Store yet.） / **还没有连接 PostgreSQL 数据库。**（No PostgreSQL database connected yet.）整个主页既没有 Store 也没有存储桶时，标签页显示 **还没有 Store**（No Stores yet）——“在 Home 中新建 Store、从备份恢复，或连接 PostgreSQL 数据库。”——并给出 **新建 Store**（New Store）和 **连接数据库**（Connect a database）。

![存储桶](../img/home-buckets.png)

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 1 存储桶 | 主页的 **存储桶** *n*（Buckets *n*）标签页，已选中：SQLite Store 的备份去往这里 | — | — | — |
| 2 列出存储桶文件 | **列出存储桶文件**（List bucket files），在标签栏右端 | 按下 → 重新列出每个存储桶 | `backup list`（每个存储桶一次），然后读取存储视图 | 列出时显示一个圆点 |
| 3 添加存储桶 | **添加存储桶**（Add bucket），就在旁边 | 按下 → 添加存储桶对话框（[存储桶](bucket.md)） | `backup connect`（密钥通过 stdin 传入） | — |
| 4 存储桶行 | 提供方标志、名称、提供方；**Store 文件**（Store files，数量 · 大小）、**来自此主目录**（From this home）、**列出于**（Listed）*多久前* | 按下这一行 → 它的[预览](components.md#peek)：**Store 文件**、**大小**、**来自此主目录**、**列出于**；**详情**；最多五个 Store 文件及其 Store 和日期，不属于这个主目录的文件显示 **恢复…**（Restore…）；**列出文件**（List files）/ **重新列出**（List again）、**打开**（Open）；名称 → [存储桶](bucket.md)页 | `backup list` (读取)；**恢复…** 用 `backup restore` | **文件未知**（Files unknown），带 **重新连接…**（Connect again…） / **重新列出**（List again）；**未列出**（Not listed），带 **列出文件**（List files）；列出期间显示 **正在列出…**（Listing…） |
| 5 ⋯ | **{bucket} 的更多操作**（More actions for {bucket}） | **列出文件**（List files）/ **重新列出**（List again）、**打开存储桶**（Open bucket） | `backup list` | 列出期间禁用 |

![Store，PostgreSQL](../img/home-stores-pg.png)

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 1 PostgreSQL | 被选中的磁贴 | — | — | — |
| 2 连接数据库 | 该种类的添加按钮，在标签栏右端，**全部检查** 旁边 | 按下 → 连接数据库 | `store connect`（密码经标准输入） | — |
| 3 行 | 每个数据库一行：**从这台电脑检查** 的圆点、名称、`user@host:port/database` 与 **复制**、项目数、机器（一台时显示名称与状态圆点，多台时显示 **+n** 与 **n 台机器**，没有时显示 **没有机器** 与 **挂接…**），以及一个词：**n 台未通过**、**n 台已停止** 或 **本地地址** | 按下该行 → 它的预览：**项目**、**机器**（每台机器的状态及其操作、**×**、**+ 挂接**）、**检查**、**挂接机器**；名称 → Store 页面 | `GET /api/storage` (读取：每个 Store 的 `store get`)；项目 `GET /api/stores/:id/projects` (读取)；**×** 用 `store detach`；**+ 挂接机器** 用 `store attach` | **还没有连接 PostgreSQL 数据库。**（示例数据里没有）；挂接后尚未检查的机器显示 **未检查** |

## 机器

![机器，以及 docker 的预览](../img/home-machines.png)

这个主目录的所有机器，放在一张表里。回答的是“它在运行吗、用了多少、上面
有什么”。

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 1 新建机器 | **+ 新建机器**（+ New machine），在标签栏右端 | 按下 → 新建机器对话框（[机器](machine.md)） | `home get`、`machine create` | 按钮一直在；没有能创建机器的平台时它不可用，原因在悬停提示里 |
| 2 诊断这台主机 | 旁边的 **</>** 按钮（Diagnose this host） | 按下 → 运行主目录检查，并在[诊断](health.md)页打开结果 | `home doctor` | — |
| 3 行 | 整行 | 按下 → 机器的[预览](components.md#peek)：需要你处理的原因（附修复或 **运行诊断**）、**内存**、**磁盘**、**Store**、**Sandbox**，它的 Store 和 Sandbox，电源和 **新建 Sandbox** | — | 预览打开时这一行带底色 |
| 4 名称 | **docker**、`Docker · Linux namespaces`（macos-host 为 `主机 · 主机进程`） | 按下 → [机器](machine.md)页 | `home get`、`machine get`、`machine list`、`sandbox list`、`store list` (读取) | — |
| 状态 | 一个标签：**运行中**（Running）、**已停止**（Stopped）、**启动中**（Starting）…… | — | 同上 | **受阻**（Blocked）的行会说明原因，并给出修复 |
| 内存 · 磁盘 | 进度条 | — | 内存：`GET /api/metrics` (读取，主机内存)；磁盘：`machine stats` (读取) | 停止时显示 `—`；剩余不到 8 % 时磁盘为琥珀色 |
| 包含 | **1 个 Store**（1 Store）、**1 个 Sandbox**（1 Sandbox） | — | 同上 | — |
| 5 电源 | **停止**（Stop） / **启动**（Start） | **启动** → 机器启动。**停止** → **停止 *machine*？**（Stop *machine*?）（**上面运行中的 Sandbox 会一起停下，正在执行的命令会中断。未提交的改动留在磁盘上，机器再启动后还在。**，Its running Sandboxes stop with it and running commands are interrupted. Uncommitted changes stay on disk and are there when it starts again.）→ **停止**（Stop） | `machine stop` / `machine start` | 状态切换期间不可用 |
| 6 ⋯ | **{name} 的更多操作**（More for {name}） | [组件 › 机器菜单](components.md#machine-menu) | 见该处 | — |
| 7 添加 Store | 预览里 Store 标题处的 **添加 Store**（Add Store） | 按下 → 将 SQLite Store 移动到这台机器的对话框（含大小、目标剩余磁盘、**当前被占用** 与 **启动** *m* 检查；在主机上附 **或者直接在此新建：新建 Store**） | `store move`（一个任务） | — |
| 8 新建 Sandbox | 预览操作行和 Sandbox 标题处的 **新建 Sandbox**（New Sandbox） | 按下 → 在这台机器上打开[新建 Sandbox 对话框](machine.md#new-sandbox-dialog) | `sandbox create` | — |

## Sandbox

![主页 › Sandbox，带编号标注](../img/home-sandboxes.png)

这个主目录在所有机器上的每个 Sandbox，都在一个 [Sandbox 列表](components.md#sandbox-list)里。
回答的是“什么在运行、什么停了、会丢掉什么、还剩多少空间”。

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 1 机器条 | Sandbox 分布在不止一台机器上时出现：先是 **所有机器**（All machines），然后每台机器一块：图标、名称、状态（**已停止**（Stopped）、**空间快满了**（Almost full）、**无响应**（Not answering））、***n* 个 Sandbox**（*n* Sandboxes）、**剩余 *size***（*size* free）和一条细细的磁盘条 | 按一块 → 列表只显示那台机器的 Sandbox；**所有机器** → 全部 | 机器视图（读取：`machine get --with live`、采样器） | 剩余不到 8 % 时为 **空间快满了**；**{machine} 无响应，其上的 Sandbox 显示的是上次读取的结果。**（*machine* is not answering; its Sandboxes show the last read.） |
| 2 新建 Sandbox | **新建 Sandbox**（New Sandbox），在标签栏右端 | 按下 → [新建 Sandbox 对话框](machine.md#new-sandbox-dialog)，不预选机器 | `sandbox create` | 有 Sandbox 之后才显示；没有机器能运行 Sandbox 时不可用并说明原因 |
| 3 搜索、筛选和 **排序**（Sort） | 搜索、**全部**（All）/ **运行中**（Running）/ **需要处理**（Needs attention）、**排序**（Sort） | 筛选和排序各行 | —（视图状态） | 见[组件 › Sandbox 列表](components.md#sandbox-list) |
| 4 Sandbox 行 | **Sandbox**、**机器**（Machine）、**当前活动**（Activity）、**占用**（Space）（这里不显示未提交数：有改动的 Workspace 在预览里有 **改动** 按钮） | 按一行 → 它的预览；**查看详情**（View details）→ [Sandbox](sandbox.md) 页 | `sandbox list` (读取)；`GET /api/sandbox-activity`、`GET /api/machines/:id/sandbox-space` (读取，只读屏幕上的行) | 见[组件 › Sandbox 列表](components.md#sandbox-list) |

没有 Sandbox 时：**还没有 Sandbox**（No Sandboxes yet）——“Sandbox 是给一个项目跑命令的隔离环境。新建一个，挂上分支就能开始。”——并给出 **新建 Sandbox**。
没有机器能运行 Sandbox 时：**还没有能跑 Sandbox 的机器**（No machine can run a Sandbox yet）——**先在「机器」页签添加一台。**（Add one under Machines first.）

## 变体

- **SQLite 与 PostgreSQL。** Store 标签页的种类切换在两者之间切换。存储桶有自己的标签页（备份就是一份 SQLite Store 文件的拷贝）。PostgreSQL 行列出挂接到它的机器。
- **还没设置。** LayerFS 设置好之前，主页显示[设置卡片](entry-points.md#set-up-card)，
  而不是这些标签页。
- **还没有存储视图。** 加载时显示 **正在读取 Store…**（Reading the Stores…）；读取失败时显示 **无法读取存储**（Could not read the storage），
  带 **重试**（Retry）。
- **导航栏里的刷新按钮** 在除主页外的每个 Center 页面上都有；在主页上，概览头部的刷新按钮做同样的事，还会重新运行检查。

## 在此打开的对话框

| 对话框 | 打开方式 | 作用 | LayerFS 调用 | 撤销 |
|---|---|---|---|---|
| 新建项目 | **新建项目**（New project，标签页、添加菜单、空状态） | [入口 › 项目对话框](entry-points.md#project-dialog) | `store create`、`project init`、`store move` | 删除这个项目 |
| 新建会话 | 添加 › **新建会话**（New session） | 为对话选择项目 | —（打开选择器） | 取消 |
| 导入文件夹 | 添加 › **导入文件夹**（Import a folder） | 打开项目对话框并带入源文件夹 | 确认后调用 `project init` | 创建前可取消 |
| 新建 Sandbox | 添加 › **新建 Sandbox**（New Sandbox）、Sandbox 标签页 | 在一个对话框里选项目（也就定下了机器）、要挂载的分支、镜像和名称 | 确认后调用 `sandbox create` | 创建前可取消 |
| 新建 Store | **新建 Store**（New Store）、添加 › **新建 Store** | 在一台机器上新建一个 SQLite Store | `store create` | Store 上的 **移除…**（Remove…） |
| 连接数据库 | **连接数据库**（Connect a database） | 用地址、用户和密码连接一个 PostgreSQL 数据库，并从这台电脑检查 | `store connect` | **断开连接…** |
| 新建机器 | **新建机器**（New machine） | 创建一台 Docker、Lima 或 Apple Container 机器 | `machine create` | 机器菜单里的 **移除**（Remove） |
| 添加存储桶 | **添加存储桶**（Add bucket） | 连接一个用于备份的 S3 存储桶 | `backup connect` | 存储桶上的 **断开连接**（Disconnect） |
| 设置 LayerFS | 运行时、**设置**（Settings） | [入口 › 设置 LayerFS](entry-points.md#set-up-layerfs) | `home get` | — |
| 跳转到 | **跳转到…**（Jump to…）、**⌘K** | 打开项目、Store、机器、Sandbox、存储桶、Center 页面或可用的 DSH 会话 | — | Esc |
| 删除 {name}？ | 项目 ⋯ › **删除项目…**（Delete project…） | [确认对话框](components.md#confirm-dialog) | `project delete` | 无 |

## 状态与信号

- **标签页警告。** 标签页的总数保持普通颜色，后面每一类问题各跟一个圆点和计数：**Sandbox** 上，
  意外停止的为红色，所在机器已停止的为灰色；**机器** 上，已停止的为灰色，空间快满（剩余不到 8 %）的为琥珀色；
  **Store** 和 **项目** 上，有错误的 Store（任务失败、Store 损坏）为红色，有警告的为琥珀色。把鼠标停在标签上，
  或用键盘把焦点移过去，会列出具体是哪些（**{n} 个意外停止：{names}**，*n* stopped unexpectedly: *names*，……）。
- 没有圆点的 **没有需要处理的事项**（Nothing needs your attention）表示没有任务失败，也没有机器或
  Store 损坏；圆点只出现在待处理事项旁（故障红、警告琥珀）。诊断发现的问题只计在诊断按钮上，
  从没备份过的 Store 也不算待处理事项。
- **电源按钮不可用** 表示刚按过、正在切换状态；等它的状态变化就好。
- 项目上的 **{n} 个运行中**（{n} running）是此刻为它运行的 Sandbox 数。

## 接下来

[项目](project.md) · [Store](store.md) · [存储桶](bucket.md) · [机器](machine.md) ·
[Sandbox](sandbox.md) · [诊断](health.md) · [日志](logs.md) ·
[入口](entry-points.md)

## 源码

`src/client/storage/StoragePage.tsx`（Center、路由、跳转项、添加菜单、轮询） ·
`src/client/storage/Nav.tsx` · `src/client/storage/HomeOverview.tsx`、`HomeHero.tsx`（概览
头部、待处理事项） · `src/client/storage/ProjectTable.tsx`、`ProjectFinder.tsx` ·
`src/client/storage/MachineStores.tsx`、`BucketCards.tsx` · `src/client/machines/Board.tsx`、`HomeSandboxes.tsx`、`MachineStrip.tsx`、`SandboxList.tsx`、
`SandboxPeek.tsx`、`TabWarnings.tsx` ·
`src/client/doctor/use-doctor-count.ts` · 截图：`tools/guide/shots/home.mjs`
