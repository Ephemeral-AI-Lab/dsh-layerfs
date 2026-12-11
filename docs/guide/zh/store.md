<!-- source: 538ea4bb9300 -->
# Store

> **位置：** `LayerFS › 主页 › Store › <store>` · **打开方式：** 主页 › Store 或某台机器的 Store 标签页上的 Store 名称、Store 行的 ⋯ › **打开**（Open）*store*、它的 预览里的 **打开**、导航栏的层级切换器、跳转到、项目页上的 Store 链接 · **源码：** 见文末

Store 是存放项目的数据库：某台机器上的一个 SQLite 文件，或者某台服务器上的一个 PostgreSQL
数据库。它的页面和机器页布局相同：一个紧凑的头部（它是什么、在哪里、有多大、是否健康，以及
**添加项目**（Add project）· ⋯），下面是四个标签页：**项目**（Projects）、**用量**（Usage）、
**机器**（Machine；PostgreSQL 为 **机器**（Machines））和 **活动**（Activity）。所有针对整个 Store 的操作
（迁移、拉回、压缩、移除；检查、编辑连接、挂接机器、断开连接）都在 ⋯ 菜单里。SQLite 和 PostgreSQL
Store 共用这个页面；两者的差别列在 [PostgreSQL](#postgresql) 一节。

![ux-fix 的 Store 页（带编号）](../img/store-overview.png)

| # | 组件 | 说明 |
|---|---|---|
| 1 | 导航栏 | [组件 › 导航栏](components.md#nav-bar)：`主页 › Store › ux-fix`；最后一级的切换器列出所有 Store |
| 2 | 名称和状态 | Store 的图标、名称、状态标签（**就绪**（Ready）、**忙碌**（Busy）、**受阻**（Blocked）、**损坏**（Broken）、**未知**（Unknown）、**机器已停止**（Machine stopped）），以及就绪的 Store 格式不是最新时的格式提示 |
| 3 | 位置 | **SQLite on** *机器*（点机器打开它的页面）或 **PostgreSQL ·** *user@host:port/database*；有 Workspace 挂载它的项目时，后面是 **n 个 Workspace 已打开**（n Workspaces open） |
| 4 | 概况 | **大小**（Size）、**磁盘**（Disk）、**历史**（History）、**健康状况**（Health），附 **检查完整性**（Check integrity） |
| 5 | **添加项目**（Add project） | 打开[向 *store* 添加项目](#modals-opened-here) |
| 6 | ⋯ | [Store 菜单](#store-menu) |
| 7 | 标签页 | **项目**（Projects）*n* · **用量**（Usage）· **机器**（Machine；**机器**（Machines）*n*）· **活动**（Activity）；页面按 Store 记住你选的标签页 |
| 8 | 面板 | 当前选中的标签页；这里是项目 |

## 布局

头部下面有两条按需出现的横栏：Store 需要你处理时的提示（状态词、原因，以及能解决问题的那一个操作），
以及迁移、拉回、压缩或升级正在进行（或刚结束）时的[任务卡片](components.md#job-card)。再往下是标签栏
（在活动标签页上，末尾有 **在日志中查看全部**（All in Logs））和当前的面板。

![头部](../img/store-details.png)

页面会在每次 `storage` 事件和每次操作之后读取存储视图（`GET /api/storage`：`project list`、`store list`，
以及每个 PostgreSQL Store 的 `store get`），并读取 Store 的数据（`GET /api/stores/<store>/stats`：
`store get --with stats`）和它的项目（`GET /api/stores/<store>/projects`：`project list`、`project stats`、
`branch get`）。这些读取会在 `storage`、`storage-job` 和 Workspace 事件时重新进行，合并为每 2 秒最多一次；
有提交、分支或导入落到这个 Store 时也会重新读取。某个项目的数据还在统计时，项目列表每 2 秒重新请求一次。

## 头部与提示

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 名称和状态 | 图标块（损坏时为红色）、名称、状态标签；格式较旧的就绪 Store 显示 **格式过旧**（Outdated），提示为“格式 2 · 最新为 3”，并附 **升级**（Upgrade） | **升级** → [升级 *store*？](#modals-opened-here) | `store list` (读取)、`store get --with format` | 忙碌时标签会闪烁 |
| 位置 | **SQLite on** *机器*（链接），或 **PostgreSQL ·** 地址（悬停显示完整目标）；**1 个 Workspace 已打开** / **n 个 Workspace 已打开** | 点机器 → 它的页面 | `store list`、`sandbox list` (读取) | — |
| **大小**（Size） | Store 的大小（数据库文件加预写日志；PostgreSQL Store 为它的 schema），附一条表示各部分的小横条；悬停显示各部分及其大小 | — | `store get --with stats` (读取) | Store 拒绝时显示 **未读取**（Not read） |
| **磁盘**（Disk） | Store 所在机器上 **剩余 *大小*** | — | `machine list` (读取，实时数据) | 只用于机器上的 SQLite |
| **历史**（History） | ***n* 次提交 · *n* 个项目 · *n* 个分支** | — | `project stats`、`branch get` (读取) | 账本读完之前不显示提交数 |
| **健康状况**（Health） | **格式** *n* **（最新）**（或较旧/较新），然后是 **检查完整性**（Check integrity） | **检查完整性** → 运行这个 Store 的诊断，结果显示在[诊断栏](health.md#doctor-bar)里 | `store doctor --detail --full --progress -- <store>` | — |
| **添加项目**（Add project） | | 按下 → [向 *store* 添加项目](#modals-opened-here) | `project init` | Store 未就绪或有任务运行时不可用，悬停显示原因 |
| **检查连接**（Check connection，PostgreSQL） | | 按下 → **检查中**，然后短暂显示 **已检查**；结果显示在机器标签页和主页上 | `store doctor`，然后 `store get` | — |
| ⋯ | [Store 菜单](#store-menu) | 见下文 | 各行不同 | Store 未就绪时各行禁用 |
| 待处理提示 | 状态词，下面是原因（**已损坏 · …**（Broken · …）、**等待 docker**（Waiting on docker）、**docker 已停止。**（docker is stopped.）、**已阻塞 · docker 已损坏**（Blocked · docker broken））；悬停显示 LayerFS 的原句 | 旁边唯一的操作：**启动 docker**（Start docker，机器已停止时）、Store 的[修复按钮](components.md#fix-buttons)、**修复 docker**（Repair docker，打开损坏的机器），或 **编辑连接**（Edit connection，损坏的 PostgreSQL Store 没有指定修复时） | `machine start`，或修复本身的调用 | Store 就绪且机器在运行时隐藏 |
| 任务卡片 | 这个 Store 上正在运行或刚结束的任务 | [组件 › 任务卡片](components.md#job-card)：**重试**（Retry；迁移的推送失败时为 **重试推送**（Retry push））、**关闭**（Dismiss）、**打开**（Open）*Sandbox*；升级会显示它的步骤，提交之前可以 **取消**（Cancel） | 见任务卡片 | 成功后保留一分钟，失败后保留到你关闭为止 |
| 其他客户端的操作 | **另一个客户端正在此 Store 上运行** *op*（Another client runs *op* on this Store） | — | `store list` (读取：其 `op`) | 只在另一个进程占用这个 Store 时出现 |

## 项目

![项目](../img/store-projects.png)

Store 里的所有项目，每个一行。

| # | 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|---|
| 1 | **名称**（Name） | 项目；悬停显示它的分支数 | 点名称或行尾的箭头（悬停时出现）→ [项目页](project.md) | `project list` (读取) | — |
| 2 | **打开位置**（Open in） | **Workspace** *ws* **in** *sandbox*（还有更多时加 **+n**），绿色 | 点击 → 那个 Sandbox 的页面 | `sandbox list` (读取，`GET /api/machines`) | 只在有项目被挂载时显示这一列 |
| | **最近更改**（Last change） | ***时间* 更改**（Changed *when*），或 **创建于** *时间*（Created *when*） | — | `project stats` (读取) | 读到之前显示 **—** |
| | **大小**（Size） | main 上文件的原始大小（还没统计完时加 **+**） | — | `project stats` (读取) | — |
| | 空状态 | **还没有项目**（No projects yet） | 头部的 **添加项目** | — | — |

## 用量

![用量](../img/store-usage.png)

Store 里装了什么、是谁写进去的，来自一次 `store get --with stats` 的回答和各项目的账本。

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| **大小**（Size） | Store 的大小、一条横条和各部分的图例：**内容**（Content）、**元数据**（Metadata）、**空闲页**（Free pages）、**预写日志**（Write-ahead log）（LayerFS 没有报告的部分不显示）；各部分加起来就是总大小 | — | `store get --with stats` (读取) | Store 拒绝时显示 **未读取**（Not read） |
| **打包数据**（Packed data） | 打包后的字节数，然后是每个项目的 ***项目* 的保存**（*project*’s saves，从大到小），以及 **Init 导入和发布**（Init imports and publications，没有被任何保存计入的打包数据） | — | `store get --with stats`、`project stats` (读取) | 有项目还在统计时显示 **…** |

## 机器（Machines）

![ux-fix 的机器标签页](../img/store-machine-tab.png)

Store 的 Sandbox 在哪里运行：SQLite Store 的那一台机器，或者挂接到 PostgreSQL Store 的每台机器，
每台机器下面列出在那里使用这个 Store 的 Sandbox。

| # | 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|---|
| 1 | 机器行 | 图标、名称、*平台* · *状态* · **剩余 *大小***；PostgreSQL Store 上，机器无法访问数据库时显示它的[状态标签](#status-labels) | 名称 → 机器页；标签对应的操作（**编辑连接…**（Edit connection…）、**启动**（Start）、**更新…**（Update…）） | `machine list` (读取)、上一次 `store doctor` | — |
| 2 | **新建 Sandbox**（New Sandbox） | | 按下 → 在那台机器上[新建 Sandbox](sandbox.md)；新的 Sandbox 立即出现在机器下面（**正在创建**（Creating）· **尚无此 Store 的 Workspace**（no Workspace of this Store yet）），直到这个 Store 的某个 Workspace 让它成为 Store 的 Sandbox | `sandbox create` | 机器的实时视图还没读到时不可用 |
| 3 | Sandbox 行 | 名称、*状态* · ***n* 个 Workspace**、每个 Workspace 一个标签（名称 · 分支）、⋯（**在 Workspaces 中打开**（Open in Workspaces）、**删除 Sandbox…**（Delete Sandbox…））、箭头 | 名称或箭头 → 那台机器的 Workspaces，并选中这个 Sandbox；**删除 Sandbox…** → Sandbox 删除对话框（先提交或丢弃它的 Workspace 中的改动） | `sandbox list` (读取)、`sandbox remove` ↻ | **这里没有使用此 Store 的 Sandbox**（No Sandbox uses this Store here） |
| | **解除挂接**（Detach，PostgreSQL） | | 按下 → 确认 → 解除这台机器的挂接 | `store detach` | 这个 Store 的 Sandbox 还在那里时，这一行改为说明原因：**此 Store 有 1 个 Sandbox 在** *机器* **上：删除它后才能解除挂接**（A Sandbox of this Store is on *machine*: delete it to detach the machine） |
| | **运行于**（Runs on）· **挂接机器**（Attach machine，PostgreSQL） | | 按下 → [挂接机器](#modals-opened-here) | `store attach` | 一台都没有挂接时：**还没有机器，挂接一台即可运行 Sandbox。**（No machines yet. Attach one to run Sandboxes.） |

## 活动

![活动标签页](../img/store-activity.png)

最近写过这个 Store 各个项目的调用（每次 20 条），来自 LayerFS 的调用日志，用平实的话写出：操作（结果不是
成功时附上结果）、谁发起的、什么时候。主机先列出这个 Store 的项目，再逐个读取它们的调用，最新的在前，
所以其他 Store 的调用不会把它们挤掉。**在日志中查看全部**（All in Logs）打开按这个 Store 筛选的
[日志](logs.md)页。

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 调用行 | *操作*（**· 被拒绝** …）、调用者、*时间* | — | `logs.list`（`project list`，然后对 `<store>/` 的每个项目执行 `home log --project`；只看写入） | 读到日志末尾时显示 **此 Store 还没有调用**（No calls on this Store yet）；先停下时显示 **最近的调用中没有改动**（No changes among the latest calls），附 **显示更早的**（Show older） |
| **显示更早的**（Show older） | 在各行之后，更早的调用里可能还有时出现 | 按下 → 再读 20 条，加在下面 | `logs.list` 从上次的游标接着读（`home log --project --cursor`，读取） | 读取失败时显示 **未读取**（Not read） |
| **在日志中查看全部**（All in Logs） | 在标签栏末尾 | 按下 → 日志，按 `<store>/` 筛选 | — | — |

## PostgreSQL

<a id="postgresql-store-page"></a>

![compact-demo-pg › 机器](../img/store-pg.png)

PostgreSQL Store 用的是同一个页面，差别如下：

1. 位置显示为 **PostgreSQL ·** `user@host:port/database`。
2. **检查连接**（Check connection）在 **添加项目** 旁边：先从这台电脑检查，再从每台挂接的机器检查。
3. **机器**（Machines）标签页（带数量）在 **运行于**（Runs on）下列出挂接的机器，开头是 **挂接机器**（Attach machine）。
4. 每个机器行都有 **解除挂接**（Detach）（或者说明暂时还不能解除挂接的原因）。

没有 **磁盘** 这一项：数据在它的服务器上。PostgreSQL Store 不属于任何机器：它的 Sandbox 只在挂接的
机器上运行，每个会话从中选择一台。

### 状态标签

无论从这台电脑还是从某台机器检查，都用同一套标签：**可访问**、**检查中**、**未检查**、**无法访问地址**、
**密码错误**、**找不到数据库**、**不是此 Store**、**机器已停止**、**机器需要更新**、**检查失败**（其他情况）。
LayerFS 的原话只作为悬停提示，不出现在行上。每种失败只有一个操作：**编辑连接…**（地址、密码、数据库）、
**启动**（机器已停止）或 **更新…**（机器需要更新）。被拒的 **password authentication**（SQLSTATE 28P01/28000）显示为
**密码错误**。机器标签页里的机器行只在从那里无法访问数据库时才显示标签。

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
| **升级**（Upgrade） | 两种都有，前提是运行时支持 `store upgrade` 且 Store 的格式已过旧 | [升级 *store*？](#modals-opened-here) → 升级卡片 | `store upgrade` | Store 上有任务（提示：**Wait for the running operation to finish**） |
| **压缩**（Compact） | 两种都有，前提是运行时支持 `store compact` | [压缩 *store*？](#modals-opened-here) → 任务卡片 | `store get`，然后 `store compact` | 未就绪（提示：**请先启动机器** *m*（Start machine *m* first）、**请先修复机器** *m*（Repair machine *m* first）、**Store 当前未就绪**（The Store is not ready）） |
| **移除**（Remove） | SQLite | [移除 *store*？](#modals-opened-here)（输入名称确认） | `store remove` ↻ | 从不 |
| **检查**（Check） | PostgreSQL | 从这台电脑和每台挂接的机器检查 | `store doctor`，然后 `store get` | — |
| **编辑连接**（Edit connection） | PostgreSQL | [编辑连接](#modals-opened-here) | `store connect`，然后 `store doctor` | — |
| **挂接机器**（Attach machine） | PostgreSQL | [挂接机器](#modals-opened-here) | `store attach` | — |
| **断开连接**（Disconnect） | PostgreSQL | 确认（无需输入名称）→ 主目录忘掉这个 Store；数据库本身保留 | `store disconnect` ↻ | 此 Store 有 Sandbox 运行时 |

主页 › Store 行上的同一个菜单以 **打开**（Open）*store* 开头；本机上的 SQLite Store 在那里提供
**推送到**（Push to），而不是 **移动到…**。

## 主页 › Store 行与 预览

主页 › Store 把每个 Store 列成一行（见[主页](home.md)）。按下一行会在页面右侧的停靠区打开它的
预览；点 Store 的名称打开这个页面。

![主页 › Store 上的 hh 及其 预览（带编号）](../img/store-card.png)

| # | 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|---|
| 1 | 行 | 名称、项目、机器、大小（PostgreSQL 行：项目、机器、数据库）以及 ⋯ | 按下 → 预览；名称 → 这个页面；⋯ → [Store 菜单](#store-menu)，第一项是 **打开** | `GET /api/storage` (读取) | 打开的那一行高亮 |
| 2 | 预览 | 名称、状态、位置；**项目**（Projects）、**大小**（Size）、**位于**（Lives on）；**详情**（Details：机器、格式、Sandbox、创建时间） | **×** 关闭 | `store list`、`store get` (读取) | 一次只打开一个，按查看者记住 |
| 3 | **添加**（Add） | 在 预览的 **项目** 列表旁边 | → [向 *store* 添加项目](#modals-opened-here) | `project init` | — |
| 4 | **添加项目**（Add project） | 预览底部 | 同上 | `project init` | — |
| 5 | **压缩**（Compact） | 预览底部 | → [压缩 *store*？](#modals-opened-here) | `store compact` | — |
| 6 | **打开**（Open） | 预览底部 | → 这个页面 | — | — |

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
| [向 *store* 添加项目](../img/store-add-project.png)（Add project to *store*） | **添加项目**（Add project）（头部、预览） | **项目名称**（Project name；小写字母、数字、点、连字符和下划线，最多 63 个字符）、可选的 **源文件夹**（Source folder）；底部显示 **还需要：**（Still needed:）…；**创建项目**（Create project）显示 **正在创建** *名称* · *步骤*（Creating *name* · *step*）及计数 | `project init`（主机任务，轮询 `GET /api/project-inits/:id`） | 删除这个项目 |
| [压缩 *store*？](../img/store-compact.png)（Compact *store*?） | ⋯ › **压缩**（Compact）、预览的 **压缩** | “通过重建 Store 回收已移除的项目、分支和文件占用的空间。结束之前 Store 会拒绝其他操作。” **压缩**（Compact）开始任务 | `store compact` | — |
| 升级 *store*？（Upgrade *store*?） | ⋯ › **升级**（Upgrade）、头部的 **升级** | 普通确认：“格式 2 → 3”，在原处以单个事务完成；**升级**（Upgrade）开始任务 | `store upgrade` | —（提交前取消不会改变任何东西） |
| [移除 *store*？](../img/store-remove.png)（Remove *store*?） | ⋯ › **移除**（Remove） | [输入名称确认](components.md#confirm-dialog)：“Store 及其中的每个项目（*n* 个）连同全部历史都会被删除。” **输入** *名称* **以确认**（Type *name* to confirm） | `store remove` ↻ | 无 |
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

- [项目](project.md)：项目标签页里的项目名。
- [机器](machine.md)：位置链接、机器标签页里的机器行，以及上文的 Store 标签页。
- [主页](home.md)：主页 › Store，所有 Store 行都在这里。
- [日志](logs.md)：活动标签页上的 **在日志中查看全部**（All in Logs）。
- [诊断](health.md#doctor-bar)：**检查完整性**（Check integrity）显示的结果。

## 源码

`src/client/storage/StorePage.tsx`（头部、标签页）、`StoreSummary.tsx`（概况、项目、用量、活动）、
`StoreMachines.tsx`（机器标签页）、`store-page.ts`、`StoreCard.tsx`（`StoreMenu`）、`JobProgress.tsx`、
`dialogs.tsx`、`StoreRows.tsx`（主页行与 预览）、`store-rows.ts`、`PgDialogs.tsx`、`pg-fields.tsx`、
`MachineStores.tsx`、`machine-stores.ts`、`StoragePage.tsx`（`actionsFor`）、`src/client/doctor/Doctor.tsx`
（`DoctorAction`）；主机：`src/host/routes/storage.ts`、`projects.ts`、`machines.ts`、`src/host/logs/`。截图：
`tools/guide/shots/store.mjs`。
