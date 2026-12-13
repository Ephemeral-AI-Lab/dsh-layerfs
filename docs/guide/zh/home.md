<!-- source: 50df48bb2db9 -->
# 主页

> **位置：** `LayerFS › 主页` · **打开方式：** 侧边栏的 **LayerFS** 行、任意 Center 页面的第一个面包屑、跳转到 · **源码：** 见文末

主页是 Center 的第一页：这个 LayerFS 主目录里的一切，分在三个标签页里。来这里看看有什么需要你处理，
找一个项目、Store 或机器，或者新建一个。

![主页的项目标签页，带编号](../img/home-overview.png)

| # | 组件 | 说明 |
|---|---|---|
| 1 | 导航栏 | [导航栏](#nav-bar)：在主页上只有面包屑 **主页**（Home）、页面搜索、**跳转到**（Jump to）和 **添加**（Add） |
| 2 | 页面搜索 | **搜索项目和 Store**（Search projects and Stores）：筛选项目标签页（只在项目标签页出现） |
| 3 | 标签页 | **项目**（Projects）、**Store**（Stores）、**机器**（Machines）、**存储桶**（Buckets） |
| 4 | 标签页操作 | 所选标签页的新建按钮：这里是 **新建项目**（New project） |
| 5 | 头部卡片 | [头部卡片](#head-card)：LayerFS × DSH、最需要你处理的事、**日志**（Logs）、**设置**（Settings）和刷新 |
| 6 | 一行 | 一个项目；按下打开它的[项目页](project.md) |

## 布局

[导航栏](#nav-bar)横在每个 Center 页面的最上方。下面是主页的标签页，所选标签页的操作放在标签栏右端
（**新建项目**，New project；**新建 Store**，New Store 和 **连接数据库**，Connect a database；
**新建机器**，New machine 和 **诊断此主机**，Diagnose this host）。再下面是
[头部卡片](#head-card)，然后是标签页的列表。按一行（或在行上按 **Enter**）会打开这一项的页面：
[项目](project.md)、[Store](store.md) 或[机器](machine.md)。主页会回到你上次打开的标签页。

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

添加菜单：**新建项目**（New project）、**导入文件夹**（Import a folder），然后是
**新建 Sandbox**（New Sandbox）、**新建 Store**（New Store）、**连接数据库**（Connect a database），最后是
**新建机器**（New machine）。在这里无法执行的项仍留在菜单里，置灰，悬停提示写明原因。见[在此打开的对话框](#modals-opened-here)。

## 项目

![一个项目行，带编号](../img/home-projects-row.png)

这个主目录里每个 Store 中的每个项目。回答的是“它在哪儿、谁在用、有多大、
最近什么时候改过”。

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 1 行 | 项目的 LayerFS 标记和名称；**位置**（Where）、**活动**（Activity）、**更新时间**（Updated）、**历史**（History）、**大小**（Size） | 按下或 **Enter** → [项目](project.md)页 | `project list`、`branch get`、`project stats` (读取) | 只有它的 Store 损坏，或 LayerFS 读不出它的历史时，名称旁才有一个警告圆点，悬停提示是 LayerFS 给的原因，并附修复 |
| 2 名称 | 项目的名称 | 按下 → [项目](project.md)页 | `project list` (读取) | — |
| 3 **位置**（Where） | Store 的图标和名称 | 按下 → [Store](store.md) 页 | —（页面跳转） | — |
| 4 **活动**（Activity） | ***n* 个会话**（*n* sessions，自己的调用用过这个项目的会话），没有会话时是 ***n* 个 Workspace**（*n* Workspaces），或者 **没有会话**（No sessions） | ***n* 个会话** → 项目页；***n* 个 Workspace** → 它所在机器的 Workspace 标签页并选中它唯一的 Workspace（有好几个时 → 项目页） | `sessions.list`（绑定表，没有 LayerFS 调用）；Workspace 来自 `sandbox list`、`workspace list --detail` (读取，在 `GET /api/machines` 中) | — |
| **更新时间**（Updated） | 上次会话和上次提交中较晚的那个，都没有时是创建时间 | — | `branch get` (读取) | 没有时显示 `—` |
| **历史**（History） · **大小**（Size） | ***n* 次提交**（*n* commits，悬停提示：分支）；main 上文件的大小，Store 是共用的时还写明它占的份额 | — | `project stats`；`GET /api/projects/:key/size` (读取) | Store 打不开时显示 `—` |
| ⋯ | ***name* 的操作**（*name* actions） | 按下 → **打开**（Open）、**导出**（Export）、**删除项目**（Delete project） | 见下表 | — |

![项目菜单](../img/home-project-menu.png)

| 菜单项 | 结果 | LayerFS 调用 |
|---|---|---|
| **打开**（Open） | 项目页 | — |
| **导出**（Export） | 导出对话框：导出到这台电脑上的一个文件夹，取某个提交的版本 | `project export` |
| **删除项目**（Delete project） | [确认对话框](components.md#confirm-dialog) **删除 *name*？**（Delete *name*?）；输入项目名后 **删除**（Delete）才可用 | `project delete` |

没有项目时：**还没有项目**（No projects yet），带 **新建项目**（New project）。

项目的会话、它的 Workspace、**新建会话**（New session）和各项数字都在[项目页](project.md)上（它的
[会话](project.md#sessions)和 [Workspace](project.md#workspaces) 标签页）；**导出**（Export）在这一行的 ⋯ 里。

手机上列表是卡片：项目名和 **最近会话**（Last session）及其时间；按一张卡片会打开项目页。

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
| 3 PostgreSQL 行 | 图标、名称、**项目**（Projects）、**机器**（Machine，挂接的机器，显示其标记；只有一台时显示名称）、**详情**（Details，数据库名和 **复制地址**（Copy address）；地址在悬停提示里） | 按下、**Enter** 或名称 → [Store](store.md) 页；⋯ → [Store 菜单](components.md#store-menu) | `GET /api/storage`（每个 Store 的 `store get`，读取） | **Broken · unreachable**，附 **无法访问地址**（cannot reach address）和 **编辑连接**（Edit connection）；没有挂接机器时显示 **挂接**（Attach） |
| 4 SQLite 行 | 图标、名称、**项目**（Projects）、**机器**（Machine，打开它的那台机器）、**大小**（Size） | 按下、**Enter** 或名称 → [Store](store.md) 页；机器 → 它的页面；⋯ → [Store 菜单](components.md#store-menu) | `GET /api/storage` (读取) | 迁移、压缩或升级进行时显示任务行；机器已停止时旁边有 **启动**（Start） |

添加项目、**压缩**（Compact）、**检查**（Check）、**升级**（Upgrade），以及挂接或解除挂接机器，都在
[Store 页](store.md)上（头部的 **添加项目**（Add project）、它的 ⋯ 菜单和机器标签页）。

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
| 3 行 | **机器**（Machine：图标、名称、种类 · Sandbox 的运行方式）、**状态**、**内存**（Memory）、**磁盘**（Disk，LayerFS 占用的部分和剩余空间）、**包含**（Holds：***n* 个 Store**、***n* 个 Sandbox**）；鼠标停在行上时显示电源按钮和 ⋯ | 按下或 **Enter** → [机器](machine.md)页 | `home get`、`machine get`、`machine list`、`sandbox list`、`store list` (读取)；内存 `GET /api/metrics`；磁盘 `machine stats` | **运行中**（Running）、**已停止**（Stopped）、**启动中**（Starting）……；受阻的机器会说明原因，并附修复 |
| 4 名称 | **docker** | 按下 → [机器](machine.md)页 | —（导航） | — |
| 电源 | **停止**（Stop） / **启动**（Start） | **停止** → **停止 *machine*？**（Stop *machine*?）→ **停止**；**启动** → 机器启动 | `machine stop` / `machine start` | 状态切换期间不可用 |
| 5 ⋯ | ***name* 的更多操作**（More for *name*） | [组件 › 机器菜单](components.md#machine-menu) | 见该处 | — |

**添加 Store**（Add Store）、**新建 Sandbox**（New Sandbox）和 **运行诊断**（Run diagnostics）都在机器页和它的
标签页上（[机器](machine.md)）。

## 存储桶

![主页 › 存储桶，带编号](../img/home-buckets.png)

连接到这个 home 的存储桶，SQLite Store 备份到这里。每份备份在桶里是一个文件（整个 Store 一个对象）；再次备份到同一个文件会替换它。哪一边更新、该怎么做，显示在每个 Store 的页面上（[Store › 备份](store.md#backups)），也显示在存储桶自己的页面上（[存储桶](bucket.md)），那里还列出没有 Store 使用的文件。

| 组件 | 显示什么 | 交互 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 1 **连接存储桶** | 标签栏右端（也在 添加 › **连接存储桶**） | 按下 → 连接存储桶对话框 | `backup connect`（私密密钥走 stdin） | 还没有存储桶时，这个按钮在空状态里 |
| 2 行 | 提供商标志（Cloudflare R2 或 MinIO）、名称；***n* 个文件** · 关联的 ***n* 个 Store** · ***ago*检查** | 名称 → [存储桶页面](bucket.md) | `home get --with tree`（存储桶），`backup list --bucket --detail`（它的文件，标签页第一次显示时列一次） | 第一次列出前为 **未检查**；**无法列出** 为红色，提示里是 LayerFS 的原话 |
| 3 **检查** | 每行旁边 | 按下 → 重新列出它的文件 | `backup list --bucket --detail` | 列出时转动的点 |
| 4 ⋯ | ***name* 的操作** | **断开** → **断开 *name*？**（文件留在桶里；关联的 Store 失去关联）→ **断开** | `backup disconnect` | — |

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
| 导入文件夹 | 添加 › **导入文件夹**（Import a folder） | 打开项目对话框并带入源文件夹 | 确认后调用 `project init` | 创建前可取消 |
| 新建 Sandbox | 添加 › **新建 Sandbox**（New Sandbox）、机器的 Workspace 标签页 | 选项目（也就定下了机器）、要挂载的分支、镜像和名称 | 确认后调用 `sandbox create` | 创建前可取消 |
| 新建 Store | **新建 Store**（New Store）、添加 › **新建 Store** | 在一台机器上新建一个 SQLite Store | `store create` | Store 上的 **移除…**（Remove…） |
| 连接数据库 | **连接数据库**（Connect a database） | 用地址、用户和密码连接一个 PostgreSQL 数据库，并从这台电脑检查 | `store connect` | **断开连接…**（Disconnect…） |
| 新建机器 | **新建机器**（New machine） | 创建一台 Docker、Lima 或 Apple Container 机器 | `machine create` | 机器菜单里的 **移除**（Remove） |
| 设置 LayerFS | **设置**（Settings）、**LayerFS 不可用**（LayerFS unavailable） | [入口 › 设置 LayerFS](entry-points.md#set-up-layerfs) | `home get` | — |
| 跳转到 | **跳转到**（Jump to）、**⌘K** | 打开项目、Store、机器、Sandbox 或会话 | — | Esc |
| 删除 *name*？ | 项目 ⋯ › **删除项目**（Delete project） | [确认对话框](components.md#confirm-dialog) | `project delete` | 无 |
| 连接存储桶 | **连接存储桶**（Connect bucket）、添加 › **连接存储桶** | Cloudflare R2（账户 ID、管辖区）或 S3 兼容（端点）：名称、存储桶、可选的文件夹和两把密钥。以同一名称连接同一地址会替换密钥：**密钥已替换，关联保留。** | `backup connect`（私密密钥走 stdin） | 行 ⋯ 里的 **断开** |

## 状态与信号

- 没有圆点的 **没有需要处理的事项**（Nothing needs your attention）表示没有任务失败，也没有机器或
  Store 损坏。圆点只出现在待处理事项旁：故障为红色，警告为琥珀色。
- **标签页的悬停提示** 列出它的问题：有错误的 Store、其中的项目、已停止或空间快满的机器。
- **项目名称旁的警告圆点**：它的 Store 损坏，或 LayerFS 读不出它的历史；悬停提示说明原因，并附修复。
- **电源按钮不可用** 表示刚按过、正在切换状态；等它的状态变化就好。

## 接下来

[项目](project.md) · [Store](store.md) · [机器](machine.md) ·
[诊断](health.md) · [日志](logs.md) · [入口](entry-points.md)

## 源码

`src/client/storage/StoragePage.tsx`（Center、路由、跳转项、添加菜单） ·
`Nav.tsx`（导航栏、跳转到） · `HomeOverview.tsx`、`HomeHero.tsx`（标签页、头部卡片、待处理事项） ·
`ProjectTable.tsx`、`ProjectFinder.tsx` · `StoreRows.tsx` · `Backups.tsx`、`BucketDialogs.tsx` ·
`src/client/machines/Board.tsx`、`TabWarnings.tsx` · `src/client/doctor/Doctor.tsx` ·
截图：`tools/guide/shots/home.mjs`
