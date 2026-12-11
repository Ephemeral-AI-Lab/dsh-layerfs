<!-- source: d5c8cdd69e28 -->
# 入口

> 截图来自私有开发服务器上的指南固定数据：`macos-host` 上的 Store `guide-notes`（项目 `handbook`）
> 和 `demo-starter`（项目 `bookshelf`），以及用过这两个项目的会话 **Handbook notes**。

> **位置：** DSH 窗口里、Center 之外 · **打开方式：** —（一直都在） · **源码：** 见文末

这一页列出 LayerFS 在 DSH 自己的窗口里出现的所有位置：打开 Center 的侧边栏行、用过项目的会话标题栏里的
项目选择器、从项目新建会话的 **新建会话**（New session）按钮，以及 LayerFS 打开的对话框（项目对话框、
设置 LayerFS）。窗口里的其他部分都是 DSH 自己的：会话列表、New Session 界面、模式和模型选择器。

![DSH 窗口里的 LayerFS 入口，带编号标注](../img/entry-sidebar.png)

| # | 组件 | 说明 |
|---|---|---|
| 1 | LayerFS 行 | 打开 Center（[主页](home.md)）的侧边栏行 |
| 2 | 会话行 | DSH 自己列表里的一个会话，列在它所属的 DSH 工作区下面。用过 LayerFS 的会话和其他会话一样列出 |
| 3 | 项目选择器 | 在会话标题栏里、模式旁边：会话各标签显示的那个项目，菜单里是它用过的每个项目 |
| 4 | LayerFS 标签 | **轨迹**（Trajectory）、**文件**（Files）、**历史**（History）、**工作区**（Workspaces）、**统计**（Stats），会话绑定项目后加上（[对话](conversation.md)） |

## 布局

DSH 的侧边栏里有 **LayerFS** 行（和 Plugins、Automation tasks、More 并列）以及 DSH 的 Workspaces 列表，
列表本身没有变化：每个会话，不管有没有绑定项目，都列在打开它的那个 DSH 工作区下面，带 DSH 自己的行菜单
（**Pin session**、**Rename**、**Fork session**、**Copy Session ID**、**Show in Finder**、**Archive session**）。
New Session 界面也是 DSH 自己的：工作区文件夹、模式（**Standard mode**…）和模型；LayerFS 在那里不加任何控件。
只有会话用过一个项目之后，LayerFS 才会出现在对话里：标题栏里的选择器和标签栏里的标签。

## 侧边栏 LayerFS 行

![Center 已打开，侧边栏收成图标栏](../img/entry-center-rail.png)

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| LayerFS 行 | LayerFS 图标和 **LayerFS** | 按下 → Center 打开到上次的页面（第一次是主页），侧边栏收成图标栏；侧边栏展开时，底部的 **保持 LayerFS 中心打开并折叠侧栏**（Fold sidebar with LayerFS Center open）可再次收起它 | —（打开一个视图；之后主页会读取，见[主页](home.md#layout)） | Center 打开时高亮 |
| 图标栏上的 LayerFS 图标（1） | 同一行，收起后只剩图标 | 按下 → Center | — | — |

## 项目选择器

![会话标题栏里项目选择器的菜单，带编号标注](../img/entry-picker.png)

显示在用过至少一个项目的会话标题栏里，紧跟在模式标签（**Standard mode**）后面，每个标签上都有。它写明会话的
**文件**、**历史** 和 **统计** 标签显示的是哪个项目。从没用过 LayerFS 的会话没有选择器。

| # | 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|---|
| 1 | 按钮 | LayerFS 图标、当前项目（写作 `<store>/<project>`）、有多个项目时它的位置（**1/2**），以及一个下拉箭头；aria 为 **项目：*project***（Project: *project*） | 按下 → 菜单 | `session.projects`（绑定表，没有 LayerFS 调用） | 项目已移除或无法访问时变灰，提示文字写明原因 |
| 2 | 项目行 | 会话用过的每个项目，最近调用的在前：一个色点（和它在轨迹里的标签同色）、`<store>/<project>`、会话最后写入的分支（只读使用时没有），当前项目打勾 | 选择 → 那个项目同时成为文件、历史和统计的当前项目；这个选择在会话内保留 | — | 已移除的项目变灰，显示 **已移除：此名称现在指向另一个项目**（Removed: this name now names another project）或 **已移除：该项目已不存在**（Removed: the project no longer exists），仍可选中以查看它的历史；无法访问的显示 **无法访问：*reason***（Unreachable: *reason*） |
| 3 | **打开项目页面**（Open project page） | | 按下 → 在 Center 里打开当前项目的[项目](project.md)页 | —（导航；之后页面会读取） | — |

默认的当前项目是会话最近一次调用的、仍然存在的那个项目。你选过之后，选择器不会再自己跟着后来的调用变。
在轨迹里点某次调用的项目标签，也会让那个项目成为当前项目。

## 从项目新建会话

![项目页的会话标签，带新建会话（1、2）](../img/project-sessions.png)

DSH 的 New Session 界面上没有项目控件。要在某个项目里开始工作，在项目上按 **新建会话**（New session）：
在[项目](project.md)页的标题栏里（1）、在它的[会话标签](project.md#sessions)里（2），或在[主页](home.md#projects)
上它的预览（Peek）底部。三处做的事都一样：

1. 打开一个普通的 DSH 会话，放在屏幕上那个对话所在的工作区里；没有的话放在 **Scratch** 工作区里（只建一次，
   是一个普通文件夹）。
2. 它的消息框里有一份写明项目的草稿：`Work on LayerFS project
   guide-notes/handbook: `。在后面输入要做什么（提示文字：*新建一个会话，草稿里写好此项目的名字。你发送之前
   不会发出任何内容。*）。
3. 这时既没有发出任何内容，也还没有绑定。你发送消息、智能体自己的 `"$DSH_LAYERFS_CLI"` 调用用到这个项目之后，
   会话才绑定它；随后选择器和标签在一个事件之内出现。

在同一个工作区上为同一个项目再按一次 **新建会话**，草稿保持原样（文字不会写两遍）；你输入的文字两种情况下都会
保留。项目的 Store 打不开时 **新建会话** 不可用（**此 Store 无法打开，暂不能使用会话**（Sessions are unavailable
while this Store cannot open））。

| 组件 | 位置 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| **新建会话**（New session） | 项目页标题栏、会话标签标题栏、项目的预览 | 按下 → 一个带草稿（见上）的 DSH 会话 | —（屏幕上没有工作区时 `sessions.prepareScratch`；没有 LayerFS 调用） | Store 打不开时不可用 |

任何会话不用这些按钮也能在项目里工作：让它去做（在消息里写明项目），智能体对这个项目的第一次调用就会绑定它。
只写出项目名本身不会有任何效果。

## DSH 列表里的会话

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 会话行 | DSH 自己的行：标题和时间；绑定了项目的会话没有任何标记 | 按下 → 那个对话；DSH 的行菜单 | — | — |
| **Fork session**（DSH 的） | | 带着到目前为止的轮次新建一个对话；它一开始就绑定源会话的项目，源会话的检查点标为继承，从它的第一次调用起写自己的分支 | — 直到它的智能体调用 LayerFS | — |
| 删除（DSH 的） | | 会话从 DSH 删除；它的行离开绑定表，也离开它的项目的会话标签。项目和分支留在 LayerFS 里 | — | — |

从 LayerFS 页面打开对话时（会话标签里的一行、预览、日志里某次调用的 **打开会话**（Open session）、跳转到），
面板中央会显示 **正在打开对话…**（Opening the conversation…），直到打开成功或被拒绝：它是一枚状态胶囊，
不是遮罩。

## 项目对话框

一个对话框，两种模式：**新建项目**（New project）和 **导入文件夹**（Import a folder）。可以从主页的
**新建项目** 和 **添加**（Add）菜单，以及 Store 的 **添加项目**（Add project）打开它。它创建项目并打开项目页；
它从不打开会话。

### 新建项目

![新建项目，带编号标注](../img/entry-project-new.png)

一个可滚动的表单：先是名称，然后是 **存储**（Store），再是 **机器**（Machine），底部是 **取消**（Cancel）和
**创建**（Create）。按你的顺序填好需要的内容；还缺东西时按下按钮，表单会滚动到缺的地方并标出来
（**输入一个名称**（Enter a name）、**需要名称**（Needs a name）、**请选择存储**（Pick a Store））。

| # | 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|---|
| 1 | 名称 | **项目名称**（Project name）；名称有变化时显示 **保存为 *slug***（Saved as *slug*） | 输入 | — | **存储 *store* 中已有项目 *name*。换个名称，或选另一个存储。**（Store *store* already has a project named *name*. Pick another name or Store.） |
| 2 | 从文件夹 | 一个文件夹图标 | 按下 → 表单变成[导入文件夹](#import-a-folder) | — | — |
| 3 | 存储类型 | **SQLite** · **PostgreSQL**（悬停显示数量） | 选择 → 该类型的 Store；自动选中这种类型上次用过的 Store，没有则新建一个 | `GET /api/storage` (读取) | — |
| | Store 磁贴 | 该类型最多四个 Store：名称和 *机器* · *n* 个项目（主机显示为 **这台 Mac**（This Mac）；上次用过的那个标 **上次使用**（last used）），或 PostgreSQL Store 的地址；**全部 *n* 个存储**（All *n*）→ 完整列表（**选择存储**（Choose a Store），带筛选）；**新建 SQLite 存储**（New SQLite Store）/ **连接 PostgreSQL**（Connect PostgreSQL） | 选一个，或新建一个：**存储名称**（Store name；占位文字是项目名） | `GET /api/storage` (读取) | 名称已被占用时自动改成一个可用的名字：“已有名为 *taken* 的存储，新存储将命名为 *store*。”（A Store named *taken* exists, so the new one is named *store*.） |
| | 机器 | 磁贴（**这台 Mac · 默认**（This Mac · Default）、**Docker**、**Lima 虚拟机**（Lima VM）…）、**全部 *n* 台机器**（All *n*；**选择机器**（Choose a machine）：运行中、已停止、目前无法在此运行）、**新建机器**（New machine） | 选择 Store 文件放在哪里（“Store 文件所在的位置，其项目的会话也在那里运行。”）；**新建机器** → 主页 › 机器并打开添加机器，之后带着你已填写的内容回来 | `GET /api/platforms`：`home get` (读取) | 已停止的机器会先提供 **启动 *machine***（Start *machine*）（`machine start`）；为已有 Store 选另一台机器时显示 **把 *store* 转移到 *machine***（Transfers *store* to *machine*），按钮变成 **转移并创建**（Transfer and create） |
| 4 | **创建**（Create） | | 创建项目；项目页在 Center 中打开。不会打开会话：在那里用 **新建会话**（New session）开一个 | `store create`、`project init`（轮询的任务）、`store move`（不在主机上时）；文件夹检查 `POST /api/project-sources/check` | 每一步显示进度；被拒绝时显示 **创建已停止**（Create stopped），附 **修改 *part***（Edit *part*）；Store 需要转移时变成 **转移并创建**（Transfer and create） |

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
| **挂接的机器**（Attached machines） | 复选磁贴：先是已挂接的机器，附 Store 在那里的响应（**可达**（Reachable）、***n* ms**、**无法连接**（Can’t reach）、**未检查**（Not checked）），然后是可以挂接的（**+ 挂接**（+ attach）），最后是其余的；**设为首个**（Make first）/ **首个会话**（First session）选择排在第一位的机器 | 勾选即挂接；ⓘ “任何挂接的机器都能运行此项目的会话；每个会话启动时各自选择一台。” | 每台新勾选的机器 `store attach --machine` | **至少挂接一台机器**（Attach at least one machine）、**选择首个会话的运行位置**（Choose where the first session runs）；按钮变成 **挂接 *n* 台并创建**（Attach *n* and create） |

### 导入文件夹

![导入文件夹，带编号标注](../img/entry-project-import.png)

同样的表单，最前面多了一个 **文件夹**（Folder）字段：“复制其中的全部内容，包括 .git 和被忽略的文件。
原文件夹不会被修改。”名称会跟着文件夹变，直到你自己输入一个。

| # | 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|---|
| 1 | **浏览**（Browse） | | 一个文件夹列表（**选择文件夹**（Choose a folder）、**上一级文件夹**（Parent folder）、**使用此文件夹**（Use this folder）） | — | 在另一台电脑上：“文件夹对话框只能在运行 DSH 的电脑上打开。请输入文件夹路径。” |
| 2 | **改为空项目**（Start empty） | | 回到新建项目 | — | — |
| 3 | **导入**（Import） | | 导入文件夹；打开项目页 | `store create`、`project init <folder>`、`store move` | 选好文件夹之前显示 **请选择文件夹**（Pick a folder） |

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

- **没有 LayerFS 调用的会话**就是原样的 DSH：没有选择器、没有 LayerFS 标签，轨迹是 DSH 自带的。它的 bash
  里仍然有 `$DSH_LAYERFS_CLI`。
- **绑定了多个项目的会话**在选择器里显示当前项目的位置（**1/3**）；同一时间只有其中一个是当前项目。
- 项目对话框里的 **SQLite 与 PostgreSQL**：PostgreSQL 多了数据库 URL 和登录，机器部分变成
  **挂接的机器**（Attached machines，它的 Sandbox 可以在哪里运行），而不是文件放在哪里。

## 此处打开的对话框

| 对话框 | 打开方式 | 作用 | LayerFS 调用 | 撤销 |
|---|---|---|---|---|
| 项目对话框 | 主页的 **新建项目**（New project）、添加菜单、Store 的 **添加项目**（Add project） | 新建项目、导入文件夹 | `store create`、`project init`、`store move` | 在主页删除项目 |
| 设置 LayerFS | 主页的 **设置**（Settings）、设置卡片、自动弹出 | 文件夹、运行时、机器类型 | `home get` | 重新选回原来的运行时 |

## 状态与提示

- **选择器里变灰的项目**：已移除（它的名称不在了，或者现在指向一个新项目），或无法访问（它的 Store 或机器没有
  应答，附 LayerFS 给出的原因）。会话仍保留它；它的历史和统计显示最后一次读到的内容。
- **无法读取此会话的项目**（Could not read this session’s projects），附 **重试**（Retry），或盖在上一次结果上的
  **无法刷新此会话的项目。**（Could not refresh this session’s projects.）：`session.projects` 失败了；各标签保留
  之前显示的内容。
- LayerFS 标签里的 **尚未使用 LayerFS 项目**（No LayerFS project used yet；分屏时旁边是一个从没用过项目的会话）：
  不用处理。

## 下一步

[主页](home.md) · [对话](conversation.md) · [项目](project.md) · [机器](machine.md) ·
[诊断](health.md) · [日志](logs.md)

## 源码

`src/client/storage/index.tsx`（侧边栏行、图标栏收起）· `src/client/views/ProjectPicker.tsx`、
`index.tsx`（会话标题栏里的选择器）、`session-projects.ts` ·
`src/client/storage/ProjectSessions.tsx`、`project-sessions.ts`、`hooks.ts`（`useNewSession`）、
`src/client/api.ts`（`newSession`）· `src/client/projects/opening.tsx`（正在打开对话）·
`src/client/projects/setup/ProjectDialog.tsx`、`Tiles.tsx`、`MachineTiles.tsx`、
`run.ts`、`model.ts`、`locale.ts` · `src/client/setup/SetupDialog.tsx`、`SetupCard.tsx`、
`RuntimePicker.tsx`、`store.ts` · `src/host/sessions/index.ts`（`session.projects`、
`sessions.list`、`sessions.open`、`sessions.prepareScratch`、`layerfs:cli` 那条说明），
`src/host/sessions/bindings.ts`（绑定表）· 截图：`tools/guide/shots/entry-points.mjs`
