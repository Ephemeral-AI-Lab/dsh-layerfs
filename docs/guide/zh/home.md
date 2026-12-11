<!-- source: 5cdaa84d1302 -->
# 主页

> **位置：** `LayerFS › 主页` · **打开方式：** 侧边栏的 **LayerFS** 行、任意 Center 页面的第一个面包屑、跳转到 · **源码：** 见文末

主页是 Center 的第一页：这个 LayerFS 主目录里的一切，分在三个标签页里。来这里看看有什么需要你处理，
找一个项目、Store 或机器，或者新建一个。

![主页的项目标签页，带编号](../img/home-overview.png)

| # | 组件 | 说明 |
|---|---|---|
| 1 | 导航栏 | [导航栏](#nav-bar)：在主页上只有面包屑 **主页**（Home）、页面搜索、**跳转到**（Jump to）和 **添加**（Add） |
| 2 | 页面搜索 | **搜索项目和 Store**（Search projects and Stores）：筛选项目标签页（只在项目标签页出现） |
| 3 | 标签页 | **项目**（Projects）、**Store**（Stores）、**机器**（Machines） |
| 4 | 标签页操作 | 所选标签页的新建按钮：这里是 **新建项目**（New project） |
| 5 | 头部卡片 | [头部卡片](#head-card)：LayerFS × DSH、最需要你处理的事、**日志**（Logs）、**设置**（Settings）和刷新 |
| 6 | 一行 | 一个项目；按下打开它的[预览](components.md#peek) |

## 布局

[导航栏](#nav-bar)横在每个 Center 页面的最上方。下面是主页的标签页，所选标签页的操作放在标签栏右端
（**新建项目**，New project；**新建 Store**，New Store 和 **连接数据库**，Connect a database；
**新建机器**，New machine 和 **诊断此主机**，Diagnose this host）。再下面是
[头部卡片](#head-card)，然后是标签页的列表。按一行会打开它的
[预览](components.md#peek)：盖在页面右侧的面板，显示这一项的数字、列表和操作；再按一次这一行、
按 **关闭**（Close）或 **Esc** 可以关掉它，拖动它的左边缘可调整宽度。主页会回到你上次打开的标签页。

每个标签页的名字在悬停提示和屏幕阅读器里带着它的总数和问题（例如
*Store，共 25 个；3 个有错误：……*）；标签条本身只显示名字。

主页打开时会读取存储视图（`GET /api/storage`：`project list`、`store list`、每个 PostgreSQL Store
的 `store get`）、项目目录（`GET /api/projects`）和机器视图（`GET /api/machines`）；
LayerFS 的调用日志显示有变化时会再读一次，你自己做了改动之后也会。操作失败时，原因显示在执行它的按钮下方。

## 头部卡片

![头部卡片，带编号](../img/home-overview-head.png)

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 1 标题 | LayerFS × DSH 标志（屏幕阅读器读到的页面名是 **概览**，Overview） | — | —（静态） | 固定使用的运行时没有响应时，旁边出现红色的 **LayerFS 不可用**（LayerFS unavailable）：按下 → [设置 LayerFS](entry-points.md#set-up-layerfs)；Docker 在这里无法运行时出现 **Docker 无法运行**（Docker unavailable）：按下 → 查看原因和它点名的 docker 机器 |
| 2 状态行 | 最紧急的一件需要你处理的事：一个带圆点的胶囊，链接到它的页面，旁边是 LayerFS 给出的原因和它唯一的操作（**重试**（Retry）、**打开**（Open）、**用此构建启动 *machine*…**（Start *machine* with this build…）、LayerFS 点名的修复）；失败的任务带 **关闭**（Dismiss）；还有更多时显示 **还有 *n* 个**（+*n* more）。什么都没有时显示 **没有需要处理的事项**（Nothing needs your attention）· **检查于 *ago***（Checked *ago*） | 按胶囊 → Store 或机器的页面；按操作 → 它自己的调用；**还有 *n* 个** → 在卡片下方列出其余待处理事项，各带操作 | 操作自己的调用（见[待处理提示](components.md#needs-you-notices)） | 故障为红色，警告为琥珀色；从这里发起的电源操作（**停止 *machine***，Stop *machine*）需要再按一次 **确认：停止 *machine***（Confirm: stop *machine*） |
| 3 **日志**（Logs） | 列表图标 | 按下 → `LayerFS › 日志`（[日志](logs.md)） | —（导航） | — |
| 4 **设置**（Settings） | 齿轮图标 | 按下 → [设置 LayerFS](entry-points.md#set-up-layerfs) | `home get` (读取) | — |
| 5 刷新 | 环形箭头。悬停提示：**重新读取 Store 和机器，并重新运行 Home 检查**（Read the Stores and machines again, and re-run the home checks）· **检查于 *ago***（Checked *ago*） | 按下 → 主页重新读取，并运行主目录的诊断（[诊断 › 主目录检查](health.md#home-checks)） | 主页的各项读取，以及 `home doctor --detail --full --progress` | 运行期间显示一个圆点和 **Home 检查正在运行**（Home checks are running）；结束前不可用 |

![头部卡片的工具：1 日志、2 设置、3 刷新](../img/home-navigation.png)

在其他每个 Center 页面上，这三个工具都在导航栏的 ⋯ **更多**（More）菜单里
（[导航栏](#nav-bar)）。

## 导航栏

![项目页上的导航栏，带编号](../img/home-nav-bar.png)

这里展示的是 `主页 › Store › hostmode-demo › notes` 上的导航栏，各部分都齐全。在主页上它只有面包屑
**主页**、页面搜索、**跳转到** 和 **添加**；你移动过之后才会出现后退和前进。完整表格见：
[组件 › 导航栏](components.md#nav-bar)。

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 1 后退 · 2 前进 | 箭头 | 按下 → 上一个或下一个 Center 页面（最多保留 50 个） | —（本地历史） | 两个方向都不能走时隐藏；到头时不可用 |
| 3 面包屑 | `主页 › Store › hostmode-demo › notes` | 按一个面包屑 → 去那一页（**Store** 或 **机器** → 主页的对应标签页）；**…** → 为了放得下而折叠起来的上级 | —（页面跳转） | 最后一个面包屑就是你所在的页面 |
| 4 面包屑切换 | 有同级项的上级面包屑后面的一个箭头，例如项目页上的 Store：**从 *name* 切换**（Switch from *name*） | 按下 → 列出它的同级项（每个 Store）→ 打开其中一个 | —（来自主页已读到的内容） | 只有多于一个时才出现 |
| — 传输 | ***store* · *doing*** 或 ***n* 个传输**（*n* transfers），带进度条，在迁移、压缩或升级进行时出现 | 按下 → 那个 Store 的页面（只有一个时），或一个列出它们的菜单 | —（存储视图里的任务） | 没有任务运行时隐藏 |
| — 页面搜索 | **搜索项目和 Store**（Search projects and Stores），只在主页的项目标签页出现 | 输入 → 只留下匹配的项目；**/** 聚焦，**Esc** 清空 | —（筛选已读到的行） | 标签页的悬停提示显示 ***n* / *total***（*n* of *total*）；**没有匹配“*q*”的项目**（No project matches “*q*”），带 **清除搜索**（Clear search） |
| 5 **跳转到**（Jump to） | 一个带 **⌘K** 的搜索框 | 按下或按 **⌘K** → 跳转到对话框 | —（在主页已读到的内容和这个浏览器的会话中搜索） | 有其他对话框打开时不可用 |
| 6 **添加**（Add） | **+ 添加**（+ Add） | 按下 → 添加菜单 | 各项对应的对话框 | — |
| 7 ⋯ **更多**（More） | 三个点，除主页外每个页面都有 | 按下 → **日志**（Logs）、**设置**（Settings）、**刷新**（Refresh） | 同头部卡片的工具；**刷新** 重新读取当前页面 | 页面读取期间 **刷新** 不可用 |

![项目页上的更多菜单](../img/home-more-menu.png)

![Store 面包屑的切换菜单](../img/home-crumb-switcher.png)

在项目页上，**从 hostmode-demo 切换**（Switch from hostmode-demo）（1）列出每个 Store（2），SQLite 在前，
每个都写明种类和所在位置：它的机器，或者 PostgreSQL 数据库的服务器（这里显示为 `db-server`）。

![跳转到，空白状态](../img/home-jump.png)

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 1 输入框 | **跳转到会话、项目、Store、机器或 Sandbox**（Jump to a session, project, Store, machine or Sandbox） | 输入 → 列表随之缩小；**↑ ↓** 移动，**Enter** 打开，**Esc** 关闭 | — | **没有与“*q*”匹配的项**（Nothing matches “*q*”） |
| 2 列表 | 分组 **项目**（Projects）、**Store**（Stores）、**机器**（Machines）、**Sandbox**（Sandboxes）、**会话**（Sessions），每一项写明所在位置 | 按下 → 它的页面（Sandbox → 它所在机器的页面；会话 → 那个对话） | — | 从手机的地址框打开时，**上级路径**（Path above）排在最前 |

![跳转到：按标题找到的一个会话，附它的 id](../img/home-jump-search.png)

![添加菜单](../img/home-add-menu.png)

添加菜单：**新建会话**（New session）、**新建项目**（New project）、**导入文件夹**（Import a folder），然后是
**新建 Sandbox**（New Sandbox）、**新建 Store**（New Store）、**连接数据库**（Connect a database），最后是
**新建机器**（New machine）。在这里无法执行的项仍留在菜单里，置灰，悬停提示写明原因。见[在此打开的对话框](#modals-opened-here)。

## 项目

![一个项目行（1）和它的预览](../img/home-projects-row.png)

这个主目录里每个 Store 中的每个项目。回答的是“它在哪儿、谁在用、有多大、
最近什么时候改过”。

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 1 行 | 项目的标记、名称、运行中标签和最新提交那一行；**位置**（Where）、**活动**（Activity）、**更新时间**（Updated）、**历史**（History）、**大小**（Size） | 按下 → 它的预览（见下） | `project list`、`branch get`、`project stats` (读取) | 预览打开时这一行带底色；它的 Store 或机器有问题时，名称后面有一个圆点，并附修复 |
| 2 名称 | **tiny-site**，然后是绿色标签：***n* 个 Workspace**（*n* Workspace(s)，挂载在运行中的 Sandbox 里）和 ***n* 个智能体**（*n* agent(s)，此刻活动中的会话）；下面是最新提交那一行（`Session 10686abd · events 440–452`，或者一条提交说明和它的分支） | 按名称 → [项目](project.md)页 | `project list` (读取) | — |
| 3 **位置**（Where） | Store 的图标和名称 | 按下 → [Store](store.md) 页 | —（页面跳转） | — |
| 4 **活动**（Activity） | ***n* 个会话**（*n* sessions），没有会话时是 ***n* 个 Workspace**（*n* Workspaces），或者 **没有会话**（No sessions） | 按下 → 预览；只有一个 Workspace 时 → 它所在机器的 Workspace 标签页并选中它 | `sessions.list`（本地）；Workspace 来自 `sandbox list`、`workspace list --detail` (读取，在 `GET /api/machines` 中) | — |
| **更新时间**（Updated） | 上次会话和上次提交中较晚的那个，都没有时是创建时间 | — | `branch get` (读取) | 没有时显示 `—` |
| **历史**（History） · **大小**（Size） | ***n* 次提交**（*n* commits，悬停提示：分支）；main 上文件的大小，Store 是共用的时还写明它占的份额 | — | `project stats`；`GET /api/projects/:key/size` (读取) | Store 打不开时显示 `—` |
| ⋯ | ***name* 的操作**（*name* actions） | 按下 → **打开**（Open）、**新建会话**（New session）、**导出**（Export）、**删除项目**（Delete project） | 见下表 | — |
| 预览 | **提交**（Commits）、**分支**（Branches）、**文件**（Files）、**大小**（Size）；**详情**（Details：**Store**、**机器**（Machine）、**更新**（Updated）、**创建时间**（Created））；**最新提交**（Latest commit） | 按 **Store** 或 **机器** → 它的页面 | 同行 | — |
| 5 **会话**（Sessions） | 每个会话：标题、**活动中**（Active）、**已中断**（Interrupted）或 **在 Store 中**（In Store），以及时间；**+ 新建**（+ New） | 按一个会话 → 在 DSH 中打开这个对话；**+ 新建** → 新建一个 | `sessions.open`：日志在本地时不调用，否则 `branch list`、`project export` | **还没有会话**（No sessions yet） |
| 6 **Workspace**（Workspaces） | 从这个项目挂载的每个 Workspace：名称、Sandbox 和机器、**运行中**（Running）或 **已停止**（Stopped） | 按下 → 它所在机器的 Workspace 标签页并选中它 | `workspace list --detail` (读取) | **没有从这个项目挂载的 Workspace**（No Workspace is mounted from this project） |
| 预览操作 | 预览底部：**新建会话**（New session）、**导出**（Export）、**打开**（Open） | **新建会话** → 新建一个项目对话（[入口 › 在项目中新建会话](entry-points.md#new-session-in-a-project)）；**导出** → 导出对话框；**打开** → 项目页 | `sessions.choose`：`project get`（第一次还有 `branch list`、`branch fork`）；导出：`project export` | Store 打不开时 **新建会话** 不可用 |

![项目菜单](../img/home-project-menu.png)

| 菜单项 | 结果 | LayerFS 调用 |
|---|---|---|
| **打开**（Open） | 项目页 | — |
| **新建会话**（New session） | 一个新的项目对话 | `sessions.choose`：`project get` |
| **导出**（Export） | 导出对话框：导出到这台电脑上的一个文件夹，取某个提交的版本 | `project export` |
| **删除项目**（Delete project） | [确认对话框](components.md#confirm-dialog) **删除 *name*？**（Delete *name*?）；输入项目名后 **删除**（Delete）才可用 | `project delete` |

没有项目时：**还没有项目**（No projects yet），带 **新建项目**（New project）。

手机上列表是卡片：项目名和它的标签、**最近会话**（Last session）及其时间，以及最新提交那一行；
按一张卡片会以整高面板打开它的预览。

![手机上的主页](../img/home-phone.png)

![手机的地址框和跳转到](../img/home-phone-jump.png)

手机上（宽度不超过 640 px）导航栏只有一行：后退、一个显示当前页面的地址框、**+**（添加，Add）和 ⋯；
页面搜索在它下面单独占一行，头部卡片的状态行在卡片的工具下面占满整个宽度。按地址框会打开
跳转到，它的第一组 **上级路径**（Path above）列出当前页面之上的各级面包屑，最近的在前，
所以第一项就是上一级。

## Store

![主页 › Store，带编号](../img/home-stores.png)

这个主目录的所有 Store 都在一个列表里，两种放在一起：PostgreSQL 数据库（大象图标）和 SQLite 文件。
回答的是“每个 Store 放在哪儿、里面有什么”。

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 1 **新建 Store**（New Store） | 在标签栏右端 | 按下 → 新建 Store 对话框（在一台机器上新建 SQLite Store） | `store create` | — |
| 2 **连接数据库**（Connect a database） | 在它旁边 | 按下 → 连接数据库（一个 PostgreSQL Store） | `store connect`（密码经标准输入） | — |
| 3 PostgreSQL 行 | 图标、名称、**项目**（Projects）、**机器**（Machine，挂接的机器，显示其标记；只有一台时显示名称）、**详情**（Details，数据库名和 **复制地址**（Copy address）；地址在悬停提示里） | 按下 → 它的预览：**项目**、**机器**、它的地址以及这台电脑能否访问它；它的 **项目**（**+ 添加**）和 **机器**（每台的可达情况和修复，**×** 解除挂接）；**检查**（Check）、**挂接机器**（Attach machine）、**打开**（Open）；名称 → Store 页面；⋯ → [Store 菜单](components.md#store-menu) | `GET /api/storage`（每个 Store 的 `store get`）；解除挂接 `store detach`；挂接 `store attach` | **Broken · unreachable**，附 **无法访问地址**（cannot reach address）和 **编辑连接**（Edit connection）；没有挂接机器时显示 **挂接**（Attach） |
| 4 SQLite 行 | 图标、名称、**项目**（Projects）、**机器**（Machine，打开它的那台机器）、**大小**（Size） | 按下 → 它的预览（见下）；名称 → Store 页面；⋯ → [Store 菜单](components.md#store-menu) | `GET /api/storage` (读取) | 迁移、压缩或升级进行时显示任务行；机器已停止时旁边有 **启动**（Start） |

![一个 SQLite Store 的预览](../img/home-stores-pg.png)

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 1 名称 | 行里的 **hostmode-demo** | 按下 → [Store](store.md) 页 | — | — |
| 2 预览 | **项目**（Projects）、**大小**（Size）、**所在机器**（Lives on）；**详情**（Details：**机器**（Machine）、**格式**（Format）、**Sandbox**（Sandboxes）、**创建时间**（Created））；**项目** 带 **+ 添加** | 按一个项目 → 它的页面；**机器** → 它的页面 | 项目 `GET /api/stores/:id/projects` (读取，预览打开时) | 格式较旧且 LayerFS 能升级时，**格式** 旁有 **升级**（Upgrade） |
| 3 预览操作 | **添加项目**（Add project）、**压缩**（Compact）、**打开**（Open） | **添加项目** → 这个 Store 的[项目对话框](entry-points.md#project-dialog)；**压缩** → 先确认，然后作为一个任务运行；**打开** → Store 页面 | `project init`；`store compact` | 有任务运行时 **压缩** 不可用，并说明原因 |

没有 Store 时：**还没有 Store**（No Stores yet），带 **新建 Store**（New Store）和 **连接数据库**（Connect a database）。

## 机器

![主页 › 机器，带编号](../img/home-machines.png)

这个主目录的所有机器，放在一张表里。回答的是“它在运行吗、用了多少、上面有什么”。
一台机器的 Sandbox 和其中的 Workspace 在它页面的 **Workspace**（Workspaces）标签页上
（[机器 › Workspace](machine.md#workspaces)）。

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 1 **新建机器**（New machine） | 在标签栏右端 | 按下 → 新建机器对话框（[机器](machine.md)） | `home get`、`machine create` | 这里没有能创建机器的平台时不可用，原因在悬停提示里 |
| 2 **诊断此主机**（Diagnose this host） | 在它旁边 | 按下 → 运行主目录的诊断；结果显示在[诊断栏](health.md#doctor-bar)里 | `home doctor --detail --full --progress` | 运行期间显示一个旋转的圆点 |
| 3 行 | **机器**（Machine：图标、名称、种类 · Sandbox 的运行方式）、**状态**、**内存**（Memory）、**磁盘**（Disk，LayerFS 占用的部分和剩余空间）、**包含**（Holds：***n* 个 Store**、***n* 个 Sandbox**）；鼠标停在行上时显示电源按钮和 ⋯ | 按下 → 它的预览（见下） | `home get`、`machine get`、`machine list`、`sandbox list`、`store list` (读取)；内存 `GET /api/metrics`；磁盘 `machine stats` | **运行中**（Running）、**已停止**（Stopped）、**启动中**（Starting）……；受阻的机器会说明原因，并附修复 |
| 4 名称 | **docker** | 按下 → [机器](machine.md)页 | —（导航） | — |
| 电源 | **停止**（Stop） / **启动**（Start） | **停止** → **停止 *machine*？**（Stop *machine*?）→ **停止**；**启动** → 机器启动 | `machine stop` / `machine start` | 状态切换期间不可用 |
| 5 ⋯ | ***name* 的更多操作**（More for *name*） | [组件 › 机器菜单](components.md#machine-menu) | 见该处 | — |

![docker 的预览](../img/home-machine-peek.png)

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 1 行 | 预览打开时带底色 | 再按一次 → 预览关闭 | — | — |
| 2 预览 | 名称和状态；需要你处理的原因（附修复，或 **运行诊断**，Run diagnostics）；**内存**、**磁盘**、**Store**、**Sandbox**；**详情**（Details：Sandbox 的运行方式、工具及其版本、LayerFS、PostgreSQL Sandbox）；它的 **Store** 和 **Sandbox**，每行带 ⋯；底部是电源、**新建 Sandbox**（New Sandbox）和 **打开**（Open） | 按一个 Store 或 Sandbox → 它的页面；**新建 Sandbox** → 新建 Sandbox 对话框（[机器](machine.md)）；**打开** → 机器的页面 | 同行；`sandbox create` | 只有机器需要你处理时才有 **运行诊断** |
| 3 **添加 Store**（Add Store） | 在预览的 **Store** 标题处 | 按下 → 把一个 SQLite Store 移到这台机器上，或者连接一个 PostgreSQL Store | `store move`（一个任务）；`store connect`、`store attach` | 机器的记录读不出来时不可用，并说明原因 |

## 变体

- **还没设置。** LayerFS 设置好之前，主页显示[设置卡片](entry-points.md#set-up-card)，
  而不是这些标签页。
- **还没有存储视图。** 加载时显示 **正在读取 Store**（Reading the Stores）；读取失败时显示
  **无法读取存储**（Could not read the storage），带 **重试**（Retry）。
- **刷新** 在主页上位于头部卡片，在其他每个页面上位于 ⋯ **更多** 里。

## 在此打开的对话框

| 对话框 | 打开方式 | 作用 | LayerFS 调用 | 撤销 |
|---|---|---|---|---|
| 新建项目 | **新建项目**（New project，标签页、添加菜单、空状态） | [入口 › 项目对话框](entry-points.md#project-dialog) | `store create`、`project init`、`store move` | 删除这个项目 |
| 新建会话 | 添加 › **新建会话**（New session） | 为对话选择项目 | —（打开选择器） | 取消 |
| 导入文件夹 | 添加 › **导入文件夹**（Import a folder） | 打开项目对话框并带入源文件夹 | 确认后调用 `project init` | 创建前可取消 |
| 新建 Sandbox | 添加 › **新建 Sandbox**（New Sandbox）、机器的预览 | 选项目（也就定下了机器）、要挂载的分支、镜像和名称 | 确认后调用 `sandbox create` | 创建前可取消 |
| 新建 Store | **新建 Store**（New Store）、添加 › **新建 Store** | 在一台机器上新建一个 SQLite Store | `store create` | Store 上的 **移除…**（Remove…） |
| 连接数据库 | **连接数据库**（Connect a database） | 用地址、用户和密码连接一个 PostgreSQL 数据库，并从这台电脑检查 | `store connect` | **断开连接…**（Disconnect…） |
| 新建机器 | **新建机器**（New machine） | 创建一台 Docker、Lima 或 Apple Container 机器 | `machine create` | 机器菜单里的 **移除**（Remove） |
| 设置 LayerFS | **设置**（Settings）、**LayerFS 不可用**（LayerFS unavailable） | [入口 › 设置 LayerFS](entry-points.md#set-up-layerfs) | `home get` | — |
| 跳转到 | **跳转到**（Jump to）、**⌘K** | 打开项目、Store、机器、Sandbox 或会话 | — | Esc |
| 删除 *name*？ | 项目 ⋯ › **删除项目**（Delete project） | [确认对话框](components.md#confirm-dialog) | `project delete` | 无 |

## 状态与信号

- 没有圆点的 **没有需要处理的事项**（Nothing needs your attention）表示没有任务失败，也没有机器或
  Store 损坏。圆点只出现在待处理事项旁：故障为红色，警告为琥珀色。
- **标签页的悬停提示** 列出它的问题：有错误的 Store、其中的项目、已停止或空间快满的机器。
- 项目上 **绿色的 *n* 个 Workspace 标签**：它在运行中 Sandbox 里的 Workspace。**绿色的
  *n* 个智能体标签**：它此刻活动中的会话。
- **电源按钮不可用** 表示刚按过、正在切换状态；等它的状态变化就好。

## 接下来

[项目](project.md) · [Store](store.md) · [机器](machine.md) ·
[诊断](health.md) · [日志](logs.md) · [入口](entry-points.md)

## 源码

`src/client/storage/StoragePage.tsx`（Center、路由、跳转项、添加菜单） ·
`Nav.tsx`（导航栏、跳转到） · `HomeOverview.tsx`、`HomeHero.tsx`（标签页、头部卡片、待处理事项） ·
`ProjectTable.tsx`、`ProjectFinder.tsx` · `StoreRows.tsx` ·
`src/client/machines/Board.tsx`、`TabWarnings.tsx` · `src/client/doctor/Doctor.tsx` ·
截图：`tools/guide/shots/home.mjs`
