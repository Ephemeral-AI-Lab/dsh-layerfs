<!-- source: 112ad7f0a554 -->
# Store

> **位置：** `LayerFS › 主页 › Store › <store>` · **打开方式：** 主页 › Store 或某台机器的 Store 标签页上的 Store 名称、主页 › Store 上的 Store 行（或它的 ⋯ › **打开**（Open）*store*）、导航栏的层级切换器、跳转到、项目页上的 Store 链接 · **源码：** 见文末

Store 是存放项目的数据库：某台机器上的一个 SQLite 文件，或者某台服务器上的一个 PostgreSQL
数据库。它的页面是没有标签页的单页：一个紧凑的头部（它是什么，**添加项目**（Add project）· ⋯），
四个数字，然后是并排的两张卡片（**所在位置**（Where it lives）或 **运行位置**（Where it runs），以及
**用量**（Usage）），最后是 **项目**（Projects）卡片。所有针对整个 Store 的操作（迁移、拉回、压缩、移除；
检查、编辑连接、挂接机器、断开连接）也都在 ⋯ 菜单里。SQLite 和 PostgreSQL Store 共用这个页面；
区别列在 [PostgreSQL](#postgresql) 下。

![ux-fix 的 Store 页（带编号）](../img/store-overview.png)

| # | 组件 | 说明 |
|---|---|---|
| 1 | 导航栏 | [组件 › 导航栏](components.md#nav-bar)：`主页 › Store › ux-fix`；最后一级的切换器列出所有 Store |
| 2 | 名称与状态 | Store 的图块、名称、状态标记（**就绪**、**忙碌**、**受阻**、**损坏**、**未知**、**机器已停止**），以及就绪 Store 的格式不是最新时的格式信号 |
| 3 | 类型 | **SQLite 位于** *machine*（点机器打开它的页面）或 **PostgreSQL**；有 Workspace 挂载它的项目时还有 **n 个 Workspace 已打开** |
| 4 | 数字 | **大小**（Size）、**项目**（Projects）、**分支**（Branches）、**健康**（Health）及 **检查完整性**（Check integrity） |
| 5 | **添加项目** | 打开 [向 *store* 添加项目](#modals-opened-here) |
| 6 | ⋯ | [Store 菜单](#store-menu) |
| 7 | **所在位置** | 它的文件所在的机器；**拉回本机**（Pull to this computer）和 **移动到…**（Move to…） |
| 8 | **用量** | Store 里装了什么，按项目分 |
| 9 | **备份** | SQLite：存储桶里的每份副本是一对 Store ⇄ 副本，带它的那一个操作 |
| 10 | **项目** | 所有项目，最大的在前 |

## 布局

头部下方有两条可选的横幅：Store 需要你处理时的提示（状态词、原因，以及修复它的那一个操作），以及迁移、
拉回、压缩或升级正在运行（或刚结束）时的 [任务卡片](components.md#job-card)。再往下：四个数字，两张
等高的卡片（并排；窄窗格里上下排列，数字也变成两行两列），然后是横跨页面的项目卡片。

页面在每次 `storage` 事件和每个操作之后读取 Storage 视图（`GET /api/storage`：`project list`、`store list`，
以及每个 PostgreSQL Store 的 `store get`），读取 Store 的数字（`GET /api/stores/<store>/stats`：
`store get --with stats`）和它的项目（`GET /api/stores/<store>/projects`：`project list`、`project stats`、
`branch get`）。它们会在 `storage`、`storage-job` 和 Workspace 事件时重新读取（合并为每 2 秒一次），
以及有 Commit、Branch 或导入落到这个 Store 时。某个项目的数字还在统计时，每 2 秒再请求一次项目。

## 头部、数字与提示

| 组件 | 显示内容 | 交互 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 名称与状态 | 图块（损坏时为红色）、名称、状态标记；格式较旧的就绪 Store 显示 **过时**（Outdated），提示为 "Format 2 · latest 3"，并有 **升级**（Upgrade） | **升级** → [升级 *store*？](#modals-opened-here) | `store list`（读）、`store get --with format` | 忙碌时标记闪动 |
| 类型 | **SQLite 位于** *machine*（链接），或 **PostgreSQL**；**1 个 Workspace 已打开** / **n 个 Workspace 已打开** | 机器 → 它的页面 | `store list`、`sandbox list`（读） | — |
| **添加项目** | | 按下 → [向 *store* 添加项目](#modals-opened-here) | `project init` | Store 未就绪或有任务运行时不可用，悬停显示原因 |
| ⋯ | [Store 菜单](#store-menu) | 见下文 | 每行各自的调用 | Store 未就绪时各行不可用 |
| **大小** | Store 的大小（文件及其预写日志；PostgreSQL Store 为它的 schema） | — | `store get --with stats`（读） | Store 拒绝时显示 **未读取** |
| **项目** | 它有多少个项目 | — | `store list`（读） | — |
| **分支** | 它所有项目的全部 Branch（仍在统计时带 **+**） | — | `branch get`（读） | 未统计时显示 **—**，绝不显示 0 |
| **健康** | **格式** *n* **（最新）**（或更旧/更新），然后是 **检查完整性** | **检查完整性** → 运行 Store 的诊断；结果显示在 [诊断栏](health.md#doctor-bar) | `store doctor --detail --full --progress -- <store>` | — |
| 需要处理的提示 | 状态词及其下方的原因（**损坏 · …**、**等待 docker**、**docker 已停止。**、**受阻 · docker 损坏**）；LayerFS 的原句在悬停提示里 | 旁边的那一个操作：**启动 docker**（机器已停止）、Store 的 [修复按钮](components.md#fix-buttons)、**修复 docker**（打开损坏的机器），或 **编辑连接**（没有指定修复的损坏 PostgreSQL Store） | `machine start`，或修复自己的调用 | Store 就绪且其机器在运行时隐藏 |
| 任务卡片 | 这个 Store 上正在运行或刚结束的任务 | [组件 › 任务卡片](components.md#job-card)：**重试**（迁移的推送失败时为 **重试推送**）、**关闭**、**打开** *Sandbox*；升级显示其步骤，提交前可 **取消** | 见任务卡片 | 成功后显示一分钟，失败后显示到关闭为止 |
| 其他客户端的操作 | **另一个客户端正在此 Store 上运行** *op* | — | `store list`（读：它的 `op`） | 仅当其他进程占用 Store 时 |

## 所在位置

![所在位置](../img/store-where.png)

SQLite Store 所在的那一台机器：它的文件在那里，它的 Sandbox 也在那里。

| 组件 | 显示内容 | 交互 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 机器行 | 状态点、图标、名称、***size* 可用** · ***n* 个 Sandbox**（使用这个 Store 的），⋯（**打开机器**、**新建 Sandbox**） | 名称 → 机器页；**新建 Sandbox** → 在那台机器上 [新建 Sandbox](sandbox.md) | `machine list`、`sandbox list`（读）、`sandbox create` | 机器的实时视图未读取时 **新建 Sandbox** 不可用 |
| **拉回本机** | Store 在另一台机器上时 | 按下 → [把 *store* 拉回本机？](#modals-opened-here) | `store move <s> macos-host`（作为任务） | Store 未就绪或有任务运行时不可用，并说明原因 |
| **移动到…** | | 按下 → [把 *store* 移到另一台机器](#modals-opened-here) | `store move` | 同上 |

## 用量

![用量](../img/store-usage.png)

Store 里装了什么，来自一次 `store get --with stats` 的回答和各项目的账本。

| 组件 | 显示内容 | 交互 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 条形与图例 | Store 里装了什么，各部分相加等于它的大小：最大的三个项目的保存（***project* 的保存**，各自的颜色）、**其余 *n* 个项目的保存**、**Init 导入和发布**（不计入任何保存的打包数据），然后是灰色的 **元数据和空闲页**。项目的文件大小在项目卡片里，不在这里 | — | `store get --with stats`、`project stats`（读） | Store 拒绝时显示 **未读取** |
| 组成部分 | **内容**、**元数据**、**空闲页**、**预写日志** 及其大小（LayerFS 没有报告的部分不显示） | — | `store get --with stats`（读） | — |
| **详情** | | 按下 → 卡片显示完整明细：**大小** 条形及其组成部分的图例，然后是 **打包数据**：每个项目的 ***project* 的保存**（从大到小）以及 **初始化导入与发布**；**收起** 折叠 | — | 某个项目还在统计时显示 **…** |

## 项目

![项目](../img/store-projects.png)

Store 里的每个项目一行，最大的在前。先显示 8 个，然后是 **显示全部 *n* 个**；超过 8 个时，卡片头部
有 **筛选项目** 输入框（没有匹配时显示 **没有匹配的项目**）。

| # | 组件 | 显示内容 | 交互 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|---|
| 1 | **名称** | 项目 | 名称或行的箭头（悬停时）→ [项目页](project.md) | `project list`（读） | — |
| | **打开于** | **Workspace** *ws* **于** *sandbox*（更多时为 **+n**），绿色 | 点击 → 那个 Sandbox 的页面 | `sandbox list`（读，`GET /api/machines`） | 只有某个项目被挂载时才显示这一列 |
| | **分支** | 它的 Branch 数 | — | `branch get`（读） | 读取前显示 **—** |
| | **最近更改** | **更改于** *when*，或 **创建于** *when* | — | `project stats`（读） | 读取前显示 **—** |
| | **大小** | main 上文件的原始大小（未统计完时带 **+**） | — | `project stats`（读） | — |
| | 空 | **还没有项目** | 头部的 **添加项目** | — | — |

写入 Store 的调用在 [日志](logs.md) 页上：按 Store 的项目筛选即可。

## 备份

![hh 的备份](../img/store-backups.png)

SQLite Store 在存储桶（[主页 › 存储桶](home.md#buckets)）里的副本，每份一行。一行是一对：Store、箭头、副本。箭头从较新的一边指出，这一行只给出让两边一致的那一个操作。PostgreSQL Store 没有这张卡片（请用 PostgreSQL 自己的工具备份）。

| 一对 | 含义 | 按钮 | LayerFS 调用 |
|---|---|---|---|
| Store **=** 副本（绿） | 副本与 Store 一致 | 无；⋯ › **立即备份** | `backup create` |
| Store **→** 副本（蓝） | 副本之后 Store 有改动 | **备份** | `backup create <store> <bucket> --file <file>`（作业） |
| 副本 **→** Store（琥珀） | 副本比 Store 新 | **恢复** → **恢复 *store*？** → Store 变为该副本 | `backup restore <bucket> <file> <store>`（作业） |
| Store **⇄** 副本（红） | 上次备份后两边都有改动 | **两者都保留…** → 备份到新文件（旧副本保留），或把副本恢复为新的 Store（Store 保留）：[两者都保留](bucket.md#modals-opened-here) | `backup create … --file <new>` 或 `backup restore … <new store>` |
| Store **→** 空框 | 存储桶里的副本不见了 | **备份…** → 新文件名（LayerFS 不会覆盖已消失的副本） | `backup create … --file <new>` |
| Store **- - -** 副本（灰） | 尚未检查，或存储桶无法列出 | **检查** | `backup list --bucket --detail` |

| # | 组件 | 显示什么 | 交互 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|---|
| 1 | **备份到…** | 卡片标题行（也在 ⋯ 菜单里） | [备份 *store*](#modals-opened-here)；还没有存储桶时，先连接一个再备份 | `backup create` | Store 未就绪或有作业运行时不可用，提示里是原因 |
| 2 | 行 | 存储桶标志和名称、这一对（提示里是含义）、文件、副本时间、按钮、⋯ | — | Store 的 `backups` 关联（`store list --detail`）；卡片第一次显示时，每个关联的存储桶列一次 | **还没有备份** |
| 3 | 按钮 | 这一对的那一个操作 | 见上表 | 见上表 | Store 忙时不可用，提示里是原因；运行中的备份显示为[作业卡片](components.md#job-card) |

## PostgreSQL

<a id="postgresql-store-page"></a>

![compact-demo-pg](../img/store-pg.png)

PostgreSQL Store 的页面相同，区别如下：

1. 类型显示为 **PostgreSQL**；卡片是 **运行位置**。
2. 卡片头部有 **+ 挂接**（Attach）→ [挂接机器](#modals-opened-here)。
3. 第一块是保存的连接：地址（`user@host:port/database`）、用户和密码是否已保存、这台电脑无法访问时的
   [状态标签](#status-labels)、**编辑**（→ 编辑连接）和 **检查**（**检查中**…：先从这台电脑检查，再从每台已挂接的机器检查）。
4. 然后每台已挂接的机器一行：有问题的在前（带标签及其唯一操作，如 **机器已停止** · **启动**），然后是正常的，
   显示 ***n* 个 Sandbox**；正常的机器超过 4 台时，其余的折叠为 **另外 *n* 台，均正常**（**收起** 再折叠）。
5. 每行的 ⋯ 有 **打开机器**、**新建 Sandbox** 和 **分离**（Detach；需确认；那台机器上有这个 Store 的
   Sandbox 时不可用，原因作为提示：**这个 Store 的一个 Sandbox 在** *machine* **上：删除它才能分离这台机器**）。
   没有挂接任何机器时，卡片显示 **还没有机器。挂接一台来运行 Sandbox。**

PostgreSQL Store 不在任何机器上：它的 Sandbox 只在已挂接的机器上运行，每个会话从中选一台。

### 状态标签

无论从这台电脑还是从某台机器检查，都用同一套标签：**可访问**、**检查中**、**未检查**、**无法访问地址**、
**密码错误**、**找不到数据库**、**不是此 Store**、**机器已停止**、**机器需要更新**、**检查失败**（其他情况）。
LayerFS 的原话只作为悬停提示，不出现在行上。每种失败只有一个操作：**编辑连接…**（地址、密码、数据库）、
**启动**（机器已停止）或 **更新…**（机器需要更新）。被拒的 **password authentication**（SQLSTATE 28P01/28000）显示为
**密码错误**。机器行只在从那里无法访问数据库时才显示标签。

**本地地址**（local address；`localhost`、`127.0.0.1`、`::1`）只有 LayerFS 报告为与这台电脑共享网络
（`loopback: shared`）的机器才能访问；它的说明会列出这些机器。

## Store 菜单

头部的 ⋯ 汇集了所有针对整个 Store 的操作。完整的组件说明见
[组件 › Store 菜单](components.md#store-menu)。

| 机器上的 SQLite | 本机上的 SQLite | PostgreSQL |
|---|---|---|
| ![docker 上 ux-fix 的菜单](../img/store-menu-machine.png) | ![macos-host 上 hh 的菜单](../img/store-menu-home.png) | ![compact-demo-pg 的菜单](../img/store-menu-pg.png) |

| 菜单行 | 显示于 | 操作 → 结果 | LayerFS 调用 | 禁用条件 |
|---|---|---|---|---|
| **移动到…**（Move to…） | SQLite（两种位置都有） | [将 *store* 迁移到其他机器](#modals-opened-here) → 任务卡片 | `store move`（机器上的 Store 经由本机） | 未就绪，或有任务在运行 |
| **拉回本机**（Pull to this computer） | 机器上的 SQLite | [将 *store* 拉回本机？](#modals-opened-here) → 拉回任务 | `store get`，然后 `store move <store> macos-host` | 未就绪 |
| **备份到…**（Back up to…） | SQLite | [备份 *store*](#modals-opened-here) | `backup create`（作业） | 未就绪，或有任务运行 |
| **升级**（Upgrade） | 两种都有，前提是运行时支持 `store upgrade` 且 Store 的格式已过旧 | [升级 *store*？](#modals-opened-here) → 升级卡片 | `store upgrade` | Store 上有任务（提示：**Wait for the running operation to finish**） |
| **压缩**（Compact） | 两种都有，前提是运行时支持 `store compact` | [压缩 *store*？](#modals-opened-here) → 任务卡片 | `store get`，然后 `store compact` | 未就绪（提示：**请先启动机器** *m*（Start machine *m* first）、**请先修复机器** *m*（Repair machine *m* first）、**Store 当前未就绪**（The Store is not ready）） |
| **移除**（Remove） | SQLite | [移除 *store*？](#modals-opened-here)（输入名称确认） | `store remove` ↻ | 从不 |
| **检查**（Check） | PostgreSQL | 从这台电脑和每台挂接的机器检查 | `store doctor`，然后 `store get` | — |
| **编辑连接**（Edit connection） | PostgreSQL | [编辑连接](#modals-opened-here) | `store connect`，然后 `store doctor` | — |
| **挂接机器**（Attach machine） | PostgreSQL | [挂接机器](#modals-opened-here) | `store attach` | — |
| **断开连接**（Disconnect） | PostgreSQL | 确认（无需输入名称）→ 主目录忘掉这个 Store；数据库本身保留 | `store disconnect` ↻ | 此 Store 有 Sandbox 运行时 |

主页 › Store 行上的同一个菜单以 **打开**（Open）*store* 开头；本机上的 SQLite Store 在那里提供
**推送到**（Push to），而不是 **移动到…**。

## 主页 › Store 行

主页 › Store 把每个 Store 列成一行（见[主页 › Store](home.md#stores)，那里有截图）。按下一行，或在行上按
**Enter**，会打开这个页面。添加项目、压缩、检查、挂接、解除挂接和升级都在这个页面上，不在主页上。

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 行 | 名称、项目、机器、大小（PostgreSQL 行：项目、机器、数据库）以及 ⋯ | 按下或 **Enter** → 这个页面；机器名 → 它的页面；⋯ → [Store 菜单](#store-menu)，第一项是 **打开** | `GET /api/storage` (读取) | 格式较旧时名称旁有 **格式过旧**（Outdated）；**损坏 · …**（Broken · …）附修复；机器已停止时旁边有 **启动**（Start）；PostgreSQL Store 没有挂接机器时有 **挂接**（Attach） |
| 名称 | Store 的名称 | 按下 → 这个页面 | —（导航） | — |

共用的部分见[组件 › Store 卡片](components.md#store-card)。

## 机器 › Store 标签页

`LayerFS › 主页 › 机器 › <machine> › Store` 列出一台机器上的 Store，并通向每个 Store 的页面。
机器页本身见 [machine.md](machine.md)。

![docker › Store（带编号）](../img/store-machine-board.png)

| # | 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|---|
| 1 | 类型切换 | **SQLite** · **PostgreSQL**（标签里有数量和大小）；悬停显示说明（**Store 文件位于 docker 的磁盘上。拉回可将其带回本机。**（The Store file lives on docker’s disk. Pull brings it back to this computer.）） | 点击或 ←/→ → 切换到该类型 | —（按机器记在浏览器里） | 机器不能存放的类型会在悬停时说明原因 |
| 2 | **移动 Store 到这里**（Move a Store here）（SQLite；在本机上为 **添加 Store**（Add Store）） | | 按下 → [向 *机器* 添加 Store](#modals-opened-here) | `store move`（推送、拉回，或先拉回再推送） | 不能存放时不可用并说明原因（**此机器无法存放 SQLite Store。**（This machine cannot hold SQLite Stores.）） |
| 2 | **挂接 Store**（Attach Store）（PostgreSQL） | | 按下 → [挂接选择器](#modals-opened-here)，列出尚未挂接到这台机器的 PostgreSQL Store | `store attach` | — |
| 3 | Store 列表 | **名称**（Name，可排序）、**项目**（Projects）、**大小**（Size）、**在 Store 页打开**（Open in Stores） | 名称或 **在 Store 页打开** → Store 页 | `GET /api/storage` (读取) | **大小未知**（Size unknown）；机器没有响应时显示 **上次读取** *时间*（last read *when*） |
| | 空状态行 | **docker 上没有 SQLite Store。推送一个到这里，即可在此运行其 Sandbox。**（No SQLite Store is on docker. Push one here to run its Sandboxes on it.；在主机上为 **本机上没有 SQLite Store。可新建一个，或从其他机器拉回。**（No SQLite Store is on this computer. Create one or pull one back from a machine.））/ **docker 未挂接任何 PostgreSQL Store。**（No PostgreSQL Store is attached to docker.） | — | — | — |

![docker › Store › PostgreSQL](../img/store-machine-board-pg.png)

在 PostgreSQL 一侧，每个挂接到这台机器的 Store 一行：名称和地址（**复制**（Copy））、这台机器的状态
（使用[统一的标签](#status-labels)），以及 **解除挂接**（Detach）（或者它在这里的 Sandbox 数量，有 Sandbox
时保持挂接）。

## 变体

- **本机上的 SQLite 与其他机器上的 SQLite。** 位置显示机器名，`macos-host` 也一样。菜单在两种位置都提供
  **移动到…**（Move to…），在机器上另有 **拉回本机**（Pull to this computer）；主页行为本机上的 Store
  提供 **推送到**（Push to）。机器已停止时，存放在那台机器上的 Store 显示 **docker 已停止。**（docker is
  stopped.）和 **启动 docker**（Start docker），大小显示为 **上次读取** *时间*（last read *when*）。
- **PostgreSQL。** [见上文](#postgresql)：**检查连接**、带 **解除挂接** 的 **机器** 标签页，以及菜单里的
  检查 / 编辑连接 / 挂接机器 / 压缩 / 断开连接。
- **压缩**（Compact）只在所选的 LayerFS 运行时支持 `store compact` 时出现。
- **格式（LayerFS #804）。** 运行时的 `store list`/`store get` 支持 `--with format` 时，**健康状况** 显示
  **格式** *n* **（最新）**、*n* **· 最新为** *m*，或 *n* **· 比此 LayerFS 更新**；格式过旧的 Store 头部显示
  **格式过旧**（Outdated）和 **升级**（Upgrade）。升级进行时 Store 处于忙碌状态（不能挂载，也不能创建
  Sandbox）；结束时显示 **已升级**（Upgraded，绿色）、**已取消**（Cancelled，中性色，没有任何改变）、
  **失败**（Failed，红色，检查结果在提示里），或结果未知（琥珀色，**检查**（Check）会重新读取格式）。
  运行时没有 `store upgrade` 时这些都不会出现。

## 此处打开的对话框

| 对话框 | 打开方式 | 作用 | LayerFS 调用 | 撤销 |
|---|---|---|---|---|
| [将 *store* 迁移到其他机器 · *大小*](../img/store-move.png)（Move *store* to another machine · *size*） | ⋯ › **移动到…**（Move to…） | 三步。**1 释放 Store**（Free the Store）：占用它的 Sandbox（**需删除 *n* 个**，*n* to delete），每个带 **删除 Sandbox…**（Delete Sandbox…），打开[删除 Sandbox 对话框](sandbox.md#delete-sandbox)（没有时显示 **已释放** · **现在没有任何东西占用** *store*。（Free · Nothing holds *store* now.））。**2 选择目标位置**（Choose where it goes）：机器磁贴，显示 *平台* · *状态* · **剩余 *大小***（剩余磁盘小于 Store 时拒绝；已停止的机器先提供 **启动**（Start））。**3 接下来会发生什么**（What happens）：**拉取到这台 Mac → 推送到** *机器*（Pull to this Mac → Push to *machine*）；**如果推送失败，Store 会留在这台 Mac 上，不会丢失任何内容。**（If the push fails, the Store stays on this Mac and nothing is lost.）底部说明还缺什么（**删除 1 个 Sandbox 后继续**（Delete 1 Sandbox to continue）/ **删除 *n* 个 Sandbox 后继续**（Delete *n* Sandboxes to continue）、**选择机器**（Choose a machine））；**迁移**（Move）开始任务 | `store get`、`store move <s> macos-host`、`store move <s> <m>` | 迁移回去 |
| [将 *store* 推送到其他机器 · *大小*](../img/store-push.png)（Push *store* to another machine · *size*） | 主页 › Store 行的 ⋯ › **推送到**（Push to）（本机上的 Store） | 同样的三步，只推送一次；**推送**（Push） | `store move <s> <m>`（作为任务） | **拉回本机**（Pull to this computer） |
| [将 *store* 拉回本机？](../img/store-pull.png)（Pull *store* to this computer?） | ⋯ › **拉回本机**（Pull to this computer） | “把 *store*（*大小*，*n* 个项目）从 *机器* 移到本机。在它移回去之前，*机器* 上的 Sandbox 无法再挂载它的项目。” **拉回**（Pull）开始任务 | `store get`，然后 `store move <s> macos-host` | 用 **移动到…** 移回去 |
| [向 *store* 添加项目](../img/store-add-project.png)（Add project to *store*） | **添加项目**（Add project）（头部） | **项目名称**（Project name；小写字母、数字、点、连字符和下划线，最多 63 个字符）、可选的 **源文件夹**（Source folder）；底部显示 **还需要：**（Still needed:）…；**创建项目**（Create project）显示 **正在创建** *名称* · *步骤*（Creating *name* · *step*）及计数 | `project init`（主机任务，轮询 `GET /api/project-inits/:id`） | 删除这个项目 |
| [压缩 *store*？](../img/store-compact.png)（Compact *store*?） | ⋯ › **压缩**（Compact） | “通过重建 Store 回收已移除的项目、分支和文件占用的空间。结束之前 Store 会拒绝其他操作。” **压缩**（Compact）开始任务 | `store compact` | — |
| 升级 *store*？（Upgrade *store*?） | ⋯ › **升级**（Upgrade）、头部的 **升级** | 普通确认：“格式 2 → 3”，在原处以单个事务完成；**升级**（Upgrade）开始任务 | `store upgrade` | —（提交前取消不会改变任何东西） |
| [移除 *store*？](../img/store-remove.png)（Remove *store*?） | ⋯ › **移除**（Remove） | [输入名称确认](components.md#confirm-dialog)：“Store 及其中的每个项目（*n* 个）连同全部历史都会被删除。” **输入** *名称* **以确认**（Type *name* to confirm） | `store remove` ↻ | 无 |
| 备份 *store*（Back up *store*） | **备份到…**（备份卡片、⋯）、**备份…**、**两者都保留…** | 已连接的存储桶（各带这个 Store 在那里用的文件）和 **连接存储桶…**；**文件名**（新的备份会替换它；**两者都保留…** 和 **备份…** 以新名字开始，并拒绝旧名字）；**备份到 *bucket*** 启动作业 | `backup create <store> <bucket> --file <file>` | — |
| 保留 *store* 和它的副本（Keep both） | **两者都保留…** | **备份到新文件** 或 **恢复为新的 Store**，然后 **继续**：见 [存储桶 › 对话框](bucket.md#modals-opened-here) | —（下一个对话框的调用） | — |
| 恢复 *store*？（Restore *store*?） | 备份卡片的 **恢复** | 确认：“Store 将变为 *bucket* 中的副本 *file*。” **恢复** 启动作业；Store 在上次备份后有改动时 LayerFS 会拒绝 | `backup restore <bucket> <file> <store>` | — |
| 断开 *store*？（Disconnect *store*?） | ⋯ › **断开连接**（Disconnect）（PostgreSQL） | 确认；数据库及其数据保留 | `store disconnect` ↻ | 重新连接数据库 |
| [新建 Store](../img/store-new.png)（New Store） | 导航栏 **添加 › 新建 Store**（Add › New Store）；主页 › Store 的 **新建 Store**；本机的 **添加 Store**（Add Store） | **SQLite** 或 **PostgreSQL**（后者转到连接数据库）；**名称**（Name）；**位置**（Location）磁贴（**运行中**（Running）/ **已停止**（Stopped），本机上标 **默认**（Default））。底部显示 **还需要：** …；**创建 Store**（Create Store）先在本机上创建，再迁移过去 | `store create` ↻，然后 `store move` | 移除 |
| [连接数据库](../img/store-connect-new.png)（Connect a database） | 导航栏 **添加 › 连接数据库**（Add › Connect a database）；主页 › Store 的 **连接数据库** | **名称**、**地址**（只填地址，`postgres://host:5432/database`；地址里含用户或密码时在字段下方拒绝；本地地址的提示会列出与这台电脑共享网络的机器）、**用户**、**密码**。四项都填好前 **连接**（Connect）不可用（**还需要：** …）；它就是测试：只有从这台电脑检查通过才保存 Store。被拒时在底部显示一行（**服务器拒绝了登录，请检查用户、密码和数据库名。**、**此地址没有响应。**、**The database doesn't exist on this server.**、**此数据库属于另一个 Store。**，其他情况为 **LayerFS 无法连接，悬停可查看原话。**），相关字段标红 | `store connect`（密码经标准输入） | **断开连接** |
| 编辑连接（Edit connection） | ⋯ › **编辑连接**（Edit connection）、失败时的 **编辑连接…** | 标题下方是 Store 名称：地址、用户与密码（**已保存 · 留空则不变**（Saved · leave empty to keep））；只发送改动过的部分。**保存并检查**（Save and check）先检查这台电脑，再检查每台挂接的机器 | `store connect`，然后 `store doctor` ↻ | 再编辑一次 |
| 挂接机器（Attach machines） | **挂接机器**（Attach machine）（机器标签页、⋯）、修复行 | 尚未挂接的机器，按服务商分组，选项达到 6 个时可搜索，可多选。不能挂接的机器变灰并说明原因及其操作：**不能运行 PostgreSQL Sandbox**（cannot run PostgreSQL Sandboxes）、**无法访问此地址**（cannot reach this address）（**编辑连接…**）、**已停止**（stopped）（**启动**）。**挂接并检查**（Attach and check）逐台挂接；被拒时列出那台机器及其标签，其余继续 | 每台机器 `store attach --machine` | **解除挂接**（Detach） |
| 挂接 Store（Attach Stores） | 机器 › Store › PostgreSQL 的 **挂接 Store**（Attach Store） | 反方向的同一个选择器：尚未挂接到这台机器的 PostgreSQL Store。机器已停止时显示 ***机器* 已停止，启动后才能挂接 Store。**（*machine* is stopped. Start it to attach Stores.）和 **启动** | 每个 Store `store attach --machine` | **解除挂接** |
| [向 *机器* 添加 Store](../img/store-to-machine.png)（Add a Store to *machine*） | 机器 › Store 的 **移动 Store 到这里**（Move a Store here）/ **添加 Store**（Add Store） | **SQLite**（**移动一个到这里**（Move one here））或 **PostgreSQL**（**连接一个，或让已有的在此运行**（Connect one, or run one here））；列出其他机器上的 SQLite Store，附大小和 **来自** *机器*（不可用的说明原因）；检查目标剩余磁盘、带按键保护的 **启动**、占用这个 Store 的 Sandbox；**移动到这里**（Move here）；在本机上还有 **新建 Store**（New Store） | `store get`，然后 `store move`（推送、拉回，或先拉回再推送） | 移回去 |

## 状态与信号

- **忙碌**（Busy）标签、菜单行变灰：有任务（本机的，或其他客户端的 **另一个客户端正在运行 …**
  （Another client runs …））占用着这个 Store。等它的卡片结束。
- **机器已停止**（Machine stopped）/ **等待 docker**（Waiting on docker）/ **docker 已停止。**（docker is stopped.）：
  Store 所在的机器停了；**启动 docker**（Start docker）会启动它（按键保护会忽略对刚出现的按钮的点击）。
- **已阻塞 · docker 已损坏**（Blocked · docker broken）/ **记录无法读取**（unreadable）：它的机器坏了；按钮是那台
  机器的修复，没有的话 **修复 docker**（Repair docker）会打开那台机器。
- **已损坏 · …**（Broken · …）：Store 自身的问题；[修复按钮](components.md#fix-buttons)会运行 LayerFS 的
  修复（结果未知时为 **压缩** *store*（Compact *store*），PostgreSQL Store **未保存密码**（no password
  saved）或连接需要修改时为 **编辑连接…**（Edit connection…），机器未挂接时为 **挂接** *机器*（Attach *machine*），
  记录过时为 **更新**（Update））。
- **继续之前请检查此 Store：某个操作的结果未知。**（Inspect the Store before continuing: an operation's
  outcome is unknown.）：某个任务没有返回结果就结束了；修复方式是再压缩一次。
- **上次读取** *时间*（last read *when*）：机器没有响应；显示的是上次读到的大小。

## 下一步

- [项目](project.md)：项目卡片里的项目名。
- [机器](machine.md)：类型行的机器链接、所在位置或运行位置卡片里的机器行，以及上文的 Store 标签页。
- [主页](home.md)：主页 › Store，所有 Store 行都在这里。
- [日志](logs.md)：写入这个 Store 的调用。
- [诊断](health.md#doctor-bar)：**检查完整性**（Check integrity）显示的结果。

## 源码

`src/client/storage/StorePage.tsx`（头部、提示）、`StoreOverview.tsx`（数字、运行位置、用量和项目卡片）、
`StoreSummary.tsx`（项目表格、用量详情）、`store-page.ts`、`StoreCard.tsx`（`StoreMenu`）、`JobProgress.tsx`、
`dialogs.tsx`、`StoreRows.tsx`（主页行）、`store-rows.ts`、`PgDialogs.tsx`、`pg-fields.tsx`、
`MachineStores.tsx`、`machine-stores.ts`、`StoragePage.tsx`（`actionsFor`）、`src/client/doctor/Doctor.tsx`
（`DoctorAction`）；主机：`src/host/routes/storage.ts`、`projects.ts`、`machines.ts`、`src/host/logs/`。截图：
`tools/guide/shots/store.mjs`。
