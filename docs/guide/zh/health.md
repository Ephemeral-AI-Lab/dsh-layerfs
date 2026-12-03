<!-- source: eb17726b1a36 -->
# 诊断

> **位置：** `LayerFS › 诊断` · **打开方式：** Center [导航栏](components.md#nav-bar)上的诊断按钮（盾牌图标）；机器、Store 或 Sandbox 页面上的 **诊断**（Diagnose） · **源码：** 见文末

![1 诊断、2 日志和 3 设置（隔离测试数据）](../img/home-navigation.png)

*隔离测试数据。*

诊断页把 LayerFS 主目录分成若干位置（主目录本身、它的机器、Store、Sandbox 和存储桶），
并显示 LayerFS 的诊断最近一次对其中每个节点说了什么。每条发现都写明原因、证据和一个
安全的下一步。这一页自己不保存任何检查清单：它显示的一切都来自 LayerFS 的 `tree`、
`doctor` 和 `verify` 回答（[DESIGN-doctor.md](../../design/DESIGN-doctor.md)）。打开页面不会运行任何诊断。

本页的截图待重新生成（`tools/guide/shots/health.mjs`）。

## 布局

两栏：左边是位置栏，右边是所选位置。

| 部分 | 说明 |
|---|---|
| 位置栏 | **主目录**（Home，它的文件夹），然后是 **机器**（Machines）、**Store**（Stores，PostgreSQL 和 sqlite 放在一起；sqlite Store 会写出它的机器）、**Sandbox**（Sandboxes）和 **存储桶**（Buckets）。每个位置一个圆点：它的汇总，即其下最糟的状态。LayerFS 截到 20 项的列表以 **还有 *n* 个**（*n* more）结尾 |
| 页头 | 位置的图标和名称、它在树里的信息（引擎或平台、状态、数量）、用文字写的汇总（**2 个错误**、**1 个警告**、**正常**、**未检查**）、**检查**（Check），Store 上还有 **校验数据**（Verify data）。主目录的页头还写明上次检查的时间和用时 |
| **此 *类型***（This *kind*） | 一行：节点自己的结论 |
| 子项 | 按类型分组。机器：**Worker**、**Sandbox**、**此处的 Store**（Stores here）、**可达**（Reaches）。Store：**可从这些机器访问**（Reached from）、**项目**（Projects）。Sandbox：**守护进程**（Daemons）、**Workspace**。主目录：**问题**（Problems） |

列表里的机器、Store 和 Sandbox 链接到它们自己的位置（`›`）。Worker、守护进程、Workspace、
项目和可达项是所在位置的行。

## 行和状态

`● 名称  信息  检查项  状态 ›`

| 状态 | 圆点 | 含义 |
|---|---|---|
| **正常**（OK） | 实心绿色 | 已检查，没有发现 |
| **提示**（Notice） | 实心蓝色 | 值得知道（例如一台停止的机器）；它的检查项和消息留在行里 |
| **警告**（Warning） | 实心琥珀色 | 行下方有一个发现框 |
| **错误**（Error） | 实心红色 | 行下方有一个发现框 |
| **未检查**（Not checked） | 空心圆环 | *未检查：被* 某个依赖 *阻塞*（带链接），或写明原因：超时、忙、结果丢失、不完整、已取消 |

位置的圆点是它的汇总，由重到轻：错误、警告、未检查、提示、正常。还没有任何结果时，位置显示 **未检查**。

**问题**（主目录）列出上次结果里的每个错误和警告，以及每个因某种原因未检查的节点：一条通往
它所在位置的链接路径和 LayerFS 的消息。被别的节点阻塞的节点不列出，列出的是阻塞它的那个。

## 发现和补救

发现框显示 LayerFS 的 `message`、它的 `check` 和 `evidence` 值（悬停在某个值上可看到它的键），然后是以下之一：

| 下一步 | 会发生什么 |
|---|---|
| 补救按钮 | 按钮文字是各步骤的动词（**Settle and release**），旁边是它的安全级别。**read** 和 **safe** 按下即运行。**disruptive** 和 **destructive** 会把发现框变成一个确认：补救的影响、**取消**（Cancel）和操作按钮（琥珀色，destructive 为红色）；不弹出对话框 |
| **暂无修复：*原因***（No fix yet: *reason*） | LayerFS 证明没有补救；原因写明该怎么手动处理 |

补救的各步骤按顺序作为 LayerFS 调用表里的调用，经由主机运行（`POST /api/doctor/remedies`）。
Shell 的 `fix` 行从不运行。最后一步之后，节点的诊断会再运行一次。某一步被拒绝时，补救以
LayerFS 的原话结束；回复丢失时它可能已经生效，所以不会再运行一次：先检查，再重试。

## 检查和校验数据

| 控件 | 按下 → | LayerFS 调用 | 运行期间 |
|---|---|---|---|
| **检查**（Check） | 所选位置及其下一切的诊断 | `<kind> doctor --detail --full --progress`（`workspace`、`project` 不带 `--full`；存储桶的是 `backup doctor`） | **正在检查 · *阶段* · *done*/*total***（Checking · *phase* · *done* of *total*）和 **停止**（Stop）；每个节点完成时圆点随之变化。**停止** 会保留已到达的部分（**已停止：显示已到达的部分。**） |
| **校验数据**（Verify data） | Store（页头）或项目（行上，悬停或聚焦时）的数据，读取并检查；不做任何更改 | `store verify --progress`、`project verify --progress` | **正在校验 · *层* · *done*/*total***（Verifying · *layer* · *done* of *total*）和 **取消**（Cancel）。之后是每一层（**物理**、**结构**、**内容**）、每个问题及其检查项、对象和能到达它的分支，以及还有多少个。没有到达的层是 **未检查**，从不算作问题 |

主机保存每个位置的上次结果，所以重新打开页面时不运行任何东西就能显示它们。

| 路由 | LayerFS 调用 |
|---|---|
| `GET /api/doctor/tree` | `home get --with tree --detail`（只读记录） |
| `GET /api/doctor/tree/<kind>/<name>` | `machine tree`、`store tree`、`sandbox tree`，带 `--full --detail` |
| `GET /api/doctor/results` | 无：主机保存的内容 |
| `POST /api/doctor/runs`、`/runs/<id>/stop` | 各诊断；停止发送 SIGTERM |
| `POST /api/doctor/remedies` | 补救的各步骤，然后是节点的诊断 |
| `POST /api/doctor/verifies`、`/verifies/<id>/stop` | `store verify`、`project verify`；取消发送 SIGTERM |

状态：**正在读取主目录…**；**无法读取主目录** 和 **重试**；**此 LayerFS 没有诊断树**（LayerFS 缺少
`machine tree`、`store verify` 和 `workspace doctor`）。

## 接下来

- [机器](machine.md)、[Store](store.md)、[Sandbox](sandbox.md)、[存储桶](bucket.md)：它们的 **诊断**
  会启动该位置的诊断并在此页打开它。
- [日志](logs.md)：此页运行过的诊断、校验和补救调用。

## 源码

`src/client/doctor/`：`DoctorPage.tsx`（位置栏、页头、各分组）、`Row.tsx`（行、发现框、补救确认、
问题、校验）、`model.ts`（结论、汇总、分组）、`use-doctor.ts`（调用和事件）、`Doctor.tsx`（诊断按钮）、
`locale.ts`。主机：`src/host/routes/doctor.ts`。共享：`src/shared/doctor.ts`。
