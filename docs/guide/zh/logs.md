<!-- source: 39847d57c813 -->
# 日志

> **位置：** `LayerFS › 日志` · **打开方式：** 主页上的 **日志**（Logs，在 LayerFS × DSH 面板里 **设置**（Settings）旁边；手机上在导航栏的 **⋯** 菜单里）；侧边栏里项目会话的 **⋯** › **显示 LayerFS 调用**（Show LayerFS calls）；调用详情里的 **此会话的调用**（Calls of this session）/ **带此标签的调用**（Calls with this tag）；轨迹检查器里的 **在日志中打开**（Open in Logs） · **源码：** 见文末

日志页按时间倒序列出这个 LayerFS 主目录上的每一次 LayerFS 调用：一行一个调用，写明确切的 CLI 命令、
结果、保存了什么，以及是谁发起的。这个主目录的所有客户端都往同一份日志里写（DSH 和它的会话、
Claude Code 或 Codex 这类智能体、终端和脚本），所以想知道某次点击到底跑了哪条 CLI 调用、或者某个智能体
做了什么，就来这里看：在应用里随便按一个按钮，再看这一页的最上面。

![日志页，带编号](../img/logs-overview.png)

*页面刚打开时的样子：所有调用者，包括读取，DSH 自己的后台读取被隐藏
（这里加载了更早的几页，因为 DSH 的读取可能占满最新的一页）。*

| # | 组件 | 说明 |
|---|---|---|
| 1 | **刷新**（Refresh） | 从头重新读取日志 |
| 2 | **重置**（Reset） | 清空调用历史（会先确认） |
| 3 | **项目（store/project）**（Project (store/project)） | 这一页上导航栏的搜索框：只看提到某个项目的调用 |
| 4 | **所有客户端**（All clients） | 客户端筛选：**所有客户端**（All clients）· **Cli** · **Node** · **Python** · **Rust** |
| 5 | 结果 | **全部**（All）· **成功**（OK）· **被拒绝**（Refused） |
| 6 | **仅写入**（Writes only） | 隐藏读取（默认关闭） |
| 7 | **已隐藏 *n***（*n* hidden） | 被隐藏的 DSH 后台读取；按下以灰色显示它们（**后台 *n***，*n* background）。选中某个调用者、主机把它们略去时显示 **已隐藏后台**（Background hidden） |
| 8 | 操作标签 | **全部**（All），然后是见过的每一类各一个标签（**工作区**（Workspaces）、**分支**（Branches）、**提交**（Commits）、**文件**（Files）、**项目**（Projects）、**存储**（Stores）、**沙箱**（Sandboxes）、**机器**（Machines）、**主目录**（Home）），带计数 |
| 9 | 调用者栏 | **所有调用者**（All callers），然后按分组列出谁发起了调用：**智能体**（Agents）、**DSH 会话**（DSH sessions）、**用户**（People）、**其他**（Other）、**后台**（Background） |
| 10 | 命令 | 调用原样的写法，类别和调用名加粗；带内容的参数显示为它的大小（`'<10 bytes>'`） |
| 11 | 调用者 | 谁发起的调用，显示为短 id；按下只看这个调用者的调用 |

页面上方是[导航栏](components.md#nav-bar)：`主页 › 日志`。

## 布局

先是标题行（**日志**（Logs）、**刷新**（Refresh）、**重置**（Reset）），然后是筛选行、操作标签，
再下面左边是调用者栏，右边是调用表格，表格底部有 **加载更早的调用**（Load older calls）。
点一行会打开这次调用的详情。

## 主体

这一页回答的是“LayerFS 做了什么、为谁做的、成功了没有”。它读取 LayerFS 自己为这个主目录记的调用日志
（`home log --detail`），每页 400 行。每个客户端都会记下自己的调用者（`LAYERFS_CALLER`）：DSH 把每个会话
记为 `dsh_<session>`（子智能体为 `dsh_<session>_agent_<sub>`），并给它的每次调用打上 `<tool call>:<receipt>`
标签，主机据此给这些调用标出会话标题、轮次和检查点。

调用分为工作和后台两类。后台是 DSH 为自己做的读取：`dsh-admin` 的读取（插件刷新它的界面），或者不是
智能体自己发起的会话读取（主机查看会话或给会话做检查点）。其余都是工作：每次写入、每次被拒绝、
智能体或人发起的每次调用，以及会话里智能体自己的工具调用。

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 调用表格 | 最新的在前：**时间**（Time，相对时间；今天的显示时刻；今年更早的某天显示为 *12月10日 4:45*（Dec 10, 4:45 AM），更早的年份只显示日期；悬停显示确切时间）、**客户端**（Client）、**命令**（Command）、**结果**（Outcome）、**耗时**（Duration）、**已保存**（Saved）、**调用者**（Caller） | 点击一行或按 Enter → 打开调用详情。↑/↓ 在行之间移动。悬停或聚焦命令 → 显示完整命令 | `logs.list` → `home log --detail` (读取)，筛选条件以 `--call`、`--client`、`--tag`、`--by`、`--outcome` 传入 | **正在读取调用**（Loading calls）；**无法读取调用日志**（Could not read the call log），附 **重试**（Retry）；读到的调用全是被隐藏的后台读取时显示 **最近的调用都是后台读取**（The latest calls are all background reads），附 **显示后台**（Show background）和 **加载更早的调用**（Load older calls）；读到的调用里没有符合的、但还有更早的没读时显示 **最近的调用中没有**（None among the latest calls），附 **加载更早的调用**（Load older calls） |
| **刷新**（Refresh） | | 按下 → 重新读取第一页 | `home log` (读取) | 读取期间不可用。每来一次新调用（主机的 `logs` 事件）、重新连接、窗口获得焦点时，页面也会重新读取，已加载的页保留 |
| **项目（store/project）**（Project (store/project)） | 日志页打开时在导航栏里 | 输入 `store/project` → 只看提到它的调用（稍等片刻生效；`store/` 匹配一个 Store 的所有项目）；按 Escape 清空 | `home log` (读取；在这里匹配) | |
| **所有客户端**（All clients） | | 选择 → 只看这个客户端 | `home log --client` (读取) | |
| 结果 | **全部**（All）· **成功**（OK）· **被拒绝**（Refused） | **成功** → 只看成功的；**被拒绝** → 其余所有结果 | `home log --outcome ok` (读取)；**被拒绝** 在这里筛选 | |
| **仅写入**（Writes only） | 默认关闭：页面打开时显示所有调用 | 打开 → 只留下写过东西（或保存了版本）的调用 | —（原生日志没有读写标志：由主机逐页扫描并筛选） | **还没有写入**（No writes yet）· *读取调用已隐藏。*（Read calls are hidden.）**显示读取**（Show reads） |
| **已隐藏 *n***（*n* hidden）/ **后台 *n***（*n* background） | 已加载的调用里有多少是 DSH 的后台读取。悬停提示：*DSH 为自身发出的读取：dsh-admin，以及会话界面的刷新。显示时为灰色，每次调用一行。* | 按下 → 以灰色显示它们；再按 → 隐藏。选中某个调用者时，主机读取时就把后台读取略去（`background: false`），所以按钮显示 **已隐藏后台**（Background hidden），不带计数，表格上方显示 *已隐藏后台读取（DSH 刷新自身界面）。*（Background reads hidden (DSH refreshing its screens).） | `home log --by` (读取；选中调用者时由主机略去后台读取) | 只在已加载的调用里有这类读取、或主机略去了一些时出现 |
| 操作标签 | **全部**（All）和每一类，带已加载调用的数量（写入数在悬停提示里） | 按一类 → 只看这一类的调用；一类里有多种调用时会多出第二行 **{family} 中的调用**（Calls in *family*），每种调用一个标签（`commit`、`mount`…） | `home log --call` (读取) | |
| 调用者栏 | **所有调用者**（All callers），然后是每个调用者（包括它的分叉和子智能体），带 ***n* 次调用 · *m* 次写入**（*n* calls · *m* writes），分组为 **智能体**（Agents）、**DSH 会话**（DSH sessions）、**用户**（People）、**其他**（Other）、**后台**（Background），最近的在前。DSH 会话显示短 id，标题在悬停提示里 | 按下 → 只看这个调用者及其分叉和子智能体（*只显示 … 的调用*）；再按一次或按 **所有调用者** → 所有人 | `home log --by` (读取) | 统计的是已加载的调用。选中某个调用者时，它自己那一项统计为它加载的调用（每次 **加载更早的调用** 都会增加），其他项保留上一次不带调用者读取时的计数；选中某个操作时，每一项都保留那次的计数 |
| 结果单元格 | **成功**（OK），或红色的 LayerFS 错误码（`NotFound`、`Dirty`、`InvalidInput`…）；同一调用在最近 10 分钟内失败了 *n* 次时显示 **×*n*** | 悬停 → 错误码和它可能的原因 | — | |
| 原因行 | 在被拒绝的命令下方：调用提到的某个 Store 现在没就绪时显示 ***store*：*state*** | — | `GET /api/storage` (读取，只在加载了被拒绝的调用时) | |
| 已保存单元格 | **已提交**（committed）/ **已分叉**（forked）/ **已合并**（merged）/ **已发布**（published）/ **无变化**（unchanged），以及版本的短 id（悬停显示完整 id） | — | — | 调用没保存任何东西时显示 **—** |
| 调用者单元格 | 调用者的短 id（`10686abd`、`10686abd_agent_e213eda4`、`dsh-admin`）；完整 id 和会话标题在悬停提示里 | 按下 → 只看这个调用者的调用 | `home log --by` (读取) | 开始记录调用者之前的调用显示 **—** |
| **加载更早的调用**（Load older calls） | | 按下 → 再读 400 条 | `home log --cursor` (读取) | **已加载全部调用。**（All calls loaded.）；**已跳过 *n* 行无法读取的记录。**（*n* unreadable lines were skipped.）；带筛选的扫描用完页数预算停下时会写明 |
| 筛选块 | **会话 *10686abd2403* 的调用**（Calls of session *10686abd2403*，会话 id 去掉了 DSH 的 `session-` 前缀）、**调用 *id* 的调用**（Calls of call *id*）或一个调用者 | **×**（**显示全部调用**，Show all calls）→ 去掉这个筛选 | — | 只在页面是为某个会话、调用或标签打开时出现。一条都没有时显示 **这些调用不在本机的日志中**（These calls are not in this machine’s log） |

![一个会话的日志页，仅写入](../img/logs-session.png)

为一个会话打开时（侧边栏会话行上的 **显示 LayerFS 调用**（Show LayerFS calls），或调用详情里的
**此会话的调用**（Calls of this session）），页面会清掉其他所有筛选，显示这个会话及其子智能体的调用
（1，**显示全部调用** 可以去掉），读取和被拒绝的调用也都在。主机会略去它的后台读取（**已隐藏后台**，Background hidden）。
一个已结束会话最新的调用往往是主机对它的读取，所以页面开始时可能显示 **最近的调用都是后台读取**（The latest calls are all background reads），
附 **显示后台**（Show background）和 **加载更早的调用**（Load older calls）：打开 **仅写入**（Writes only）（2）
就能看到它改了什么。这里，`tutorial/tiny-site` 上的教程会话做了合并、应用、提交和发布
（3，**已发布**，附它在 `main` 上生成的版本），其中有一次 `workspace unmount` 被拒绝，
错误码 **Dirty**（4），之后智能体提交了 Workspace，再卸载成功。它的子智能体的调用在更下面，
调用者为 `10686abd_agent_…`。

## 调用详情

![一次调用的详情，带编号](../img/logs-detail.png)

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 头部 | 调用（`workspace commit`）和它的结果；**第 *i* / *n* 条**（*i* of *n*） | ↑ / ↓（1）或方向键 → 表格里的上一条 / 下一条调用。**×** 或 Escape → 回到那一行 | — | |
| **命令**（Command） | 完整命令 | **复制**（Copy）（2）→ 命令复制到剪贴板 | — | **已复制**（Copied） |
| **失败原因**（Why it failed） | 只对被拒绝的调用，在详情之前：**可能的原因：Store *store* 当前为“*state*”。**（Likely cause: Store *store* is *state*.），附原因和 **修复：**（Fix:），或 *LayerFS 没有记录这次调用失败的原因。*（LayerFS did not record why this call failed.）；**最近 10 分钟内有 *n* 次相同的失败**（*n* failures like this in the last 10 min） | **打开 Store *store***（Open Store *store*）→ Store 页面；**打开项目 *project***（Open project *project*） | —（Store 当前的状态） | |
| **详情**（Details）（3） | **开始时间**（Started）、**耗时**（Duration）、**客户端**（Client）、**调用者**（Caller，完整 id）、**结果**（Outcome）、**结果类型**（Result，`committed`）、**保存的版本**（Saved version，**新建**（created）/ **无变化**（unchanged）/ **引用**（references），以及完整 id）、**标签**（Tag）、**会话**（Session，标题，以及 **第 *n* 轮 · 工具调用**（turn *n* · tool call）、**第 *n* 轮 · 轮次检查点**（turn *n* · turn checkpoint）、**主机保存**（host save）…） | 版本和标签旁边各有 **复制**（Copy） | — | 没有值的项不显示 |
| **打开会话**（Open session）（4） | | 按下 → 打开那个对话 | — | 只有 DSH 会话发起的调用才有 |
| **带此标签的调用**（Calls with this tag）/ **此检查点的调用**（Calls of this checkpoint）（5） | | 按下 → 表格只显示带这个标签的调用 | `home log --tag` (读取) | |
| **此会话的调用**（Calls of this session）（6） | | 按下 → 表格只显示这个会话及其子智能体的调用 | `home log --by dsh_<session>_` (读取) | |
| **输出**（Output）（7） | **退出码**（Exit code）、**stdout** 和 **stderr** 的大小，每个流都有 **复制**（Copy），JSON 会标出并排好版；被拒绝的调用显示错误码、消息、**修复：**（Fix:）和 **拒绝详情**（Refusal details） | 输出读不出来时有 **重试**（Retry） | `logs.output`（没有 LayerFS 调用：DSH 为自己发起的调用保留的输出） | **正在读取输出**（Loading output）；**此调用没有输出。**（The call printed nothing.）；**已截断：…**（Truncated: …） |

![一次调用的输出：退出码、大小和 JSON 格式的 stdout](../img/logs-output.png)

其他客户端发起的调用、较早的调用，以及重置之后，都会显示 **此调用没有保留输出**（No output kept for this call）。
它的悬停提示：*只保留本机通过 DSH 发起的调用的输出，且只保留最近的；重置会清除它们。LayerFS 自身的调用日志从不保存输出。*

手机上，调用详情是一张全高面板：占满整个面板，头部的控件留在顶部，内容在下面滚动。
命令保持一行，可以左右滑动，不会折行。

![手机上的调用详情：一张全高面板，这里是一次没有保留输出的写入](../img/logs-phone.png)

## 变体

- **为某个会话、调用或标签打开**（从侧边栏、调用详情或轨迹的 **在日志中打开**（Open in Logs）进来）：
  其他所有筛选都被清掉，筛选块写明页面缩小到了什么范围。
- **导入的会话：** 从另一台机器导入的会话在这个主目录的日志里没有记录：显示
  **这些调用不在本机的日志中**（These calls are not in this machine’s log）。

## 在此打开的对话框

| 对话框 | 打开方式 | 作用 | LayerFS 调用 | 撤销 |
|---|---|---|---|---|
| **重置调用日志？**（Reset the call log?） | **重置**（Reset） | *将为使用此 LayerFS 主目录的所有客户端（DSH、LayerFS Connect、终端和脚本）清除调用历史。检查点和已保存的版本会保留。* **取消**（Cancel）· **重置**（Reset）→ **已删除 *n* 条调用。**（*n* calls removed.） | `logs.reset` → `home clear-log`，以及保留的输出 | 无法撤销：历史已经没了 |
| 调用详情 | 表格中的一行 | 见上文 | — | |

![重置调用日志？](../img/logs-reset.png)

日志为空时 **重置**（Reset）不可用。这是一个[确认对话框](components.md#confirm-dialog)。

## 状态与信号

- **结果**（Outcome）里出现红色错误码：LayerFS 拒绝了这次调用。打开这一行，查看 **失败原因**（Why it failed）
  和调用的输出。
- **最近的调用都是后台读取**（The latest calls are all background reads）：到目前为止读到的调用都是被隐藏的
  DSH 后台读取。按 **加载更早的调用** 或 **显示后台**，或者打开 **仅写入**。
- **最近的调用中没有**（None among the latest calls）：到目前为止读到的调用里没有符合的，更早的还没读。
  按 **加载更早的调用**。
- **这些调用不在本机的日志中**（These calls are not in this machine’s log）：这个会话是从另一台机器导入的，
  或者之后日志被重置过。
- **没有符合筛选条件的调用**（No calls match these filters）：修改或清除筛选条件。

## 接下来

- [对话](conversation.md)：从会话自己的角度看这些调用（轨迹，以及 Workspace 标签页里的命令）。
- [诊断](health.md)：检查被拒绝的调用指向的对象。
- [cli-map.md](cli-map.md)：哪次点击会跑哪条调用。

## 源码

`src/client/logs/`：`LogsPage.tsx`、`WorkView.tsx`（调用者栏和操作标签）、
`view.ts`（工作和后台、调用者）、`CallDetail.tsx`、`cause.ts`（调用为什么失败）、
`Command.tsx`、`filters.ts`、`format.ts`、`request.ts`（为某个会话、调用或标签打开页面）、
`session-words.ts`、`locale.ts`。主机：`src/host/logs/index.ts`（`logs.list`、
`logs.reset`、`logs.output`、`logs` 事件），`src/host/logs/source.ts`（`home log`、
`home clear-log`），`src/host/layerfs/call-output.ts`（保留的输出）。
