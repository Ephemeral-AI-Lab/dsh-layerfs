<!-- source: 5b3d58dc788b -->
# 组件

> 标有「隔离测试数据」的截图来自当前版本的实际组件，使用独立浏览器和示例数据。其余截图来自早期演示环境。

下面这些部件会出现在不止一个页面上，所以每个只在这里讲一次。各页面的指南
会链接到下面的小节，而不是重复说明。

## 导航栏

横在每个 Center 页面最上方的一条。它告诉你现在在哪儿，带你去别处，
还能新建东西。

当前主页导航栏，标号 1–3 分别是诊断、日志和设置。

导航栏有三种宽度：

- **宽于 834 px 且用鼠标**：完整的导航栏。面包屑放不下时，上级会折叠成一个 **…** 面包屑（**显示折叠的路径**，Show hidden path），
  点开列出它们；当前页永远不会被折叠。
- **641–834 px，或任何更宽的触屏**：同样的部件，换成触摸尺寸。面包屑列表不折叠，而是左右滑动，
  并始终滚到当前页。
- **宽 640 px 及以下（手机）**：只有一行：后退、一个地址框、**+**（添加，Add），以及一个
  **⋯ 更多**（More）菜单。地址框里，主页显示为一个房子图标，上级显示为 **…**，后面是当前页的名称，
  再加一个搜索图标；按下它会打开跳转到，并把上级路径排在最前面。前进、诊断、日志、设置、正在进行的传输，
  以及页面上有刷新时的刷新，都收进 **更多**，它的徽标显示诊断的计数。

![主页导航栏：1 诊断、2 日志、3 设置（隔离测试数据，当前界面）](../img/home-navigation.png)

*隔离测试数据。*

以下早期多 Store 示例显示面包屑切换器。

![项目页上的导航栏](../img/home-nav-bar.png)

| # | 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|---|
| 1, 2 | 后退 · 前进 | 箭头 | 按下 → 上一个或下一个 Center 页面（最多保留 50 个） | —（本地历史） | 到头时不可用 |
| 3 | 面包屑 | `主页 › Store › demo-starter › bookshelf` | 按一个面包屑 → 去那一页；**…**（**显示折叠的路径**，Show hidden path）→ 折叠起来的上级 | — | 最后一个面包屑就是你所在的页面。用鼠标时，放不下的上级折叠进 **…**。触摸尺寸下每个面包屑至少 44 px 宽，很短的名称也容易按到；当前这一级保留自然宽度，绝不以省略号结尾，上级面包屑滚到一边，列表跟着当前页走。手机上面包屑变成地址框 |
| 4 | 面包屑切换 | 面包屑后面的一个箭头（**从 {name} 切换**，Switch from {name}），或当前面包屑上的一个小三角，在那个位置有同级项时出现 | 按下 → 列出它的同级项（每个 Store、这个 Store 里的每个项目……），带上种类和位置 → 打开其中一个 | —（使用 Center 已读到的内容） | 只有同级项多于一个时才出现 |
| | 传输 | **{n} 个传输**（{n} transfers），带百分比和进度条，在迁移、备份或恢复进行时出现 | 按下 → 那个 Store 的页面（只有一个任务时），或一个列出它们的菜单（有多个时） | —（Center 已在跟踪的任务） | 没有任务运行时隐藏 |
| 5 | **跳转到…**（Jump to…） | 一个带 **⌘K**（**Ctrl+K**）的输入框；手机上是地址框 | 点它或按快捷键 → **跳转到会话、项目、Store、机器、Sandbox 或存储桶**（Jump to a session, project, Store, machine, Sandbox or bucket）。没输入时，先是 **上级路径**（Path above：这一页的每个上级，最近的在前，所以第一项就是上一级）和 **同级页面**（Beside this page：当前页的同级项），然后是项目、Store、机器、Sandbox、存储桶、页面和会话。会话结果显示标题与 ID，选中后打开对话。**↑ ↓ 移动 · Enter 打开 · Esc 关闭**（↑ ↓ to move · Enter to open · Esc to close） | —（在 Center 已读到的内容中搜索） | **没有与“{q}”匹配的项**（Nothing matches “{q}”）。最多 60 条结果。有对话框打开时快捷键不可用 |
| 6 | 刷新 | 一个环形箭头，除主页、诊断和日志外每个页面都有（这三页各自有刷新） | 按下 → 页面重新读取它的数据 | 页面自己的读取 | 读取时显示一个圆点 |
| 7 | **+ 添加**（+ Add） | **新建会话**（New session）、**新建项目**（New project）、**导入文件夹**（Import a folder）、**新建 Sandbox**（New Sandbox）、**新建 Store**（New Store，从机器页打开时预选那台机器）、**连接数据库**（Connect a database）、**新建机器**（New machine）、**添加存储桶**（Add bucket） | 打开对应的对话框 | `store create` · `store connect`、`store get` · `machine create` · `backup connect` · 预设自己的脚本。新建项目：`store create`、`project init`、`store move` | 新建机器和新建 Sandbox 不可用时仍显示，并说明原因 |
| | 诊断 | 带计数的盾牌图标，提示为 **诊断：{n} 项发现**（Doctor: {n} findings）；手机上在 **更多** 里 | 按下 → `LayerFS › 诊断`（[诊断](health.md)） | 读取主机保存的结果。如果还没有结果，打开主页时会运行一次 `home doctor` | 有错误时计数为红色，有警告时为琥珀色 |
| | 日志 | 列表图标；手机上在 **更多** 里 | 按下 → `LayerFS › 日志`（[日志](logs.md)） | — | |
| | 设置 | 齿轮图标；手机上在 **更多** 里 | 按下 → 设置 LayerFS | `home get`（读取） | |
| | 更多 | **⋯ 更多**（More），手机上唯一的工具菜单 | 按下 → **前进**（Forward）、**诊断** 及其计数、**日志**、**设置**、页面上有刷新时的 **刷新**，以及正在进行的传输 | 各项自己的调用 | 宽度不超过 640 px 时出现；徽标显示诊断的计数，有错误为红色 |

![面包屑的切换菜单](../img/home-crumb-switcher.png)

![跳转到（隔离测试数据，当前界面）](../img/home-jump.png)

*隔离测试数据。*

![按标题或 ID 搜索会话（隔离测试数据，当前界面）](../img/home-jump-search.png)

*隔离测试数据。*

![添加菜单（隔离测试数据，当前界面）](../img/home-add-menu.png)

*隔离测试数据。*

## 概览头部

<a id="overview-head"></a>

主页的最上方：页面标题、这是哪个 LayerFS，以及有没有需要你处理的事。它是一行文字，
不是卡片：没有标志，也没有外框。

![概览头部（隔离测试数据，当前界面）](../img/home-overview-head.png)

*隔离测试数据。*

| # | 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|---|
| 1 | 标题 | **概览**（Overview），页面的名字 | — | — | |
| 2 | 运行时 | `LayerFS 2.0.0 · 12345678`，固定的构建和它的提交号（**显示固定的运行时**，Show the pinned runtime；提示里是 LayerFS 目录） | 按下 → 在运行时这一步打开[设置 LayerFS](entry-points.md#set-up-layerfs) | `--version --json` (读取) | **LayerFS 不可用**（LayerFS unavailable）、**正在读取 LayerFS…**（Reading LayerFS…）；读取时显示进行中圆点，运行时不可用时有红点 |
| 3 | 状态行 | 最紧急的那件事，或者 **没有需要处理的事项**（Nothing needs your attention） | 那件事的按钮（见[待处理提示](#needs-you-notices)） | 按钮的调用 | 事项前有圆点：故障为红点、警告为琥珀点；无需处理时没有圆点。有多项时显示 **还有 {n} 个**（+{n} more） |
| 5 | 刷新 | 一个环形箭头。提示：**重新读取 Store、机器和存储桶，并重新运行 Home 检查 · Checked {ago}**（Read the Stores, machines and buckets again, and re-run the home checks · Checked {ago}） | 按下 → 重新读取 Store、机器和存储桶，并重新运行主目录检查 | `home get`、`project list`、`store list` (读取)，然后 `home doctor` | 检查运行期间显示进行中圆点 |

手机上，状态行在标题下方单独占一条：文字按需要的宽度换行，操作按钮按拇指大小挪到下一行，
所以两者都不会压在上面那一行上。

Docker 无法运行时，标题旁会出现 **Docker 无法运行**（Docker unavailable）胶囊；按它可以查看原因和它点名的 docker 机器。
按 **还有 {n} 个**（+{n} more）可在状态行下方展开或收起其余待处理事项及对应的修复按钮。被拒绝的操作显示在那里，可按 **关闭**（Dismiss）收起。

## 待处理提示

概览头部的状态行和它的 **还有 {n} 个**（+{n} more）列表里放的东西，最紧急的排在前面。每条
提示都会点名是哪一项，用 LayerFS 的原话说明原因（在它的提示里），并给出修复。
双击也只算按一次。如果修复被拒绝，拒绝信息会显示在状态行下方。

| 组件 | 级别 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| **完成 LayerFS 设置**（Finish setting up LayerFS，在你选了 **稍后**，Later，之后出现） | 警告 | **设置 LayerFS…**（Set up LayerFS…） → 打开对话框 | `home get` | 设置完成后消失 |
| 失败的任务：**{what} {place} 在{phase}时失败**（{what} {place} failed while {phase}）、**推送到 {place} 在{phase}时失败 · Store 留在本机**（Push to {place} failed while {phase} · Store stays on this computer）、**已中断 · 最终结果不可用**（Interrupted · final result unavailable）、**结果未知 · 请检查 Store**（Outcome unknown · inspect the Store） | 危险 | [修复按钮](#fix-buttons)（**启动 {name}**，Start {name}；**重启 {name}**，Restart {name}；**压缩 {name}**，Compact {name}；**保存登录…**，Save a login…；**重新连接…**，Connect again…；**运行 {n} 步修复…**，Run the {n}-step fix…），或 **打开 {name}**（Open {name}，存放该 Store 的 Sandbox），或 **重试**（Retry；迁移已拉回本机时为 **重试推送**，Retry push）。**关闭**（Dismiss） | 修复的调用（例如 `machine start`）。**重试** 会重复这个任务（`store move` 等）；**重试推送** 直接从本机推送而不重复拉回 | 之后成功一次（含迁移失败后的推送成功）、Store 被移除或按了关闭后消失 |
| **{kind} 现在无法在此运行：{reason}**（{kind} can’t run here now: {reason}） | 警告 | **打开**（Open） → 这台机器 | — | 平台可用后消失 |
| **{machine} 无响应[，{stores} 无法打开]**（{machine} is not answering[, so {stores} cannot open]） | 危险 | **打开**（Open）。**停止 {machine}**（Stop {machine}） → **确认：停止 {machine}**（Confirm: stop {machine}，关闭 {machine} 的虚拟机并记录为已停止） | `machine stop` | 机器有响应后消失 |
| **{machine} 的虚拟机已不存在[，{stores} 无法打开]**（{machine}’s VM is gone[, so {stores} cannot open]） | 危险 | 修复，或 **打开**（Open） | 修复的调用 | |
| **{machine} 的记录已过时…**（{machine}’s record is out of date…） | 危险 | **打开**（Open） | — | 记录更新后消失 |
| **{machine} 需要处理**（{machine} needs you） | 危险 | **打开**（Open） | — | |
| **{store} 不可用**（{store} is down） / **无法连接**（is unreachable） / **需要更新**（needs its update） / **需要用户和密码**（needs its user and password） | 危险 | 修复，或 **打开**（Open） → 这个 Store | 修复的调用（`store connect`、`store attach` 等） | Store 就绪后消失 |
| **{machine} 已停止，存放着 {stores}**（{machine} is stopped and holds {stores}）：机器运行之前，它的项目都打不开 | 警告 | **打开**（Open） | — | 机器运行后消失 |

悬停在提示的圆点上会显示 **故障**（Problem）、**警告**（Warning）或 **提示**（Note）。诊断发现的问题只计在
诊断按钮上。没有备份的 Store 不算待处理事项。这些提示来自 Center 已经读到的
Store、机器和平台信息（`home get`、`machine get`、`machine list`、`store list`，都是读取）。

## 状态词与圆点

状态写成词，圆点只出现在出问题的地方。规则一句话：**正常的东西保持安静，故障保留自己的红点。**
只有出问题的点带柔和光晕——中性/已停止的灰点以及诊断行内一排检查点中通过的绿点都不带光晕。

全站状态色统一取自插件的五组 `--lf-tone-{success,warning,danger,info,neutral}-*` 语义 token
（`fg` 用于文字、`dot` 用于圆点与图标、`bg` 与 `border` 用于浅底与描边、`solid` / `solid-hover` / `on-solid` 用于危险实底按钮），
并通过共享组件 `StatusDot`、`StateChip`、`Callout` 与 `DangerButton` 渲染。所有圆形圆点与胶囊都显式声明
`corner-shape: round`，保证画出来是真正的正圆而不是超椭圆圆角方块。

| 位置 | 平时的状态 | 出故障时 |
|---|---|---|
| 概览头部的状态行 | **没有需要处理的事项**（Nothing needs your attention），没有圆点 | 事项前有圆点：故障为红点、警告为琥珀点 |
| Store 卡片的状态行 | Store 就绪时什么都不显示；**docker 已停止**（docker is stopped）只是一个词，没有圆点（停机就是停机，不是损坏） | **损坏 · …**（Broken · …）保留红点 |
| 备份徽标 | **没有备份**（No backup）只是普通文字，没有圆点；备份是最新的时候圆点是绿色 | 备份有问题时红点，备份过时或读不到时灰点 |
| 诊断（Doctor）行 | **正常**（OK）是一个词，前面没有圆点 | 行内的检查点保留圆点（无光晕绿点通过、带光晕琥珀点提醒、带光晕红点失败、无光晕灰点未检查） |
| 机器行或卡片 | **运行中**（Running） / **已停止**（Stopped）都是词 | **需要修复**（Needs repair）、**Docker 未运行**（Docker not running）、**不可用**（Unavailable）保留状态色 |
| Sandbox | **运行中**（Running）带绿点，**正在创建**（Creating）/ **正在删除**（Deleting） | **意外停止**（Stopped unexpectedly）保留红点；**机器已停止**（Machine stopped）是灰点（所在机器停了，没有东西坏掉） |
| 主页标签页 | 只有计数 | 总数后面每类问题各一个圆点和计数：红色为 **意外停止** 或有错误的 Store，灰色为 **所在机器已停止** / **已停止**，琥珀色为 **空间快满了** 或有警告的 Store；悬停或聚焦时列出名称 |

## 会说明原因的禁用按钮

一个变灰、原因却只存在于读屏器里的按钮是死路，所以 Center 的禁用操作把原因留在手边：
`ExplainedButton`（以及带 `disabledReason` 的菜单项）仍可获得焦点，标为 `aria-disabled` 而不是
`disabled`，悬停或用键盘聚焦时用提示框说明原因。

- **按钮**：Store 卡片的 **推送到…**（Push to…）和 **拉回**（Pull）；机器 Store 标签页的 **推送 Store 到这里**（Push a Store here）/ **添加 Store**（Add Store）和 **连接数据库**（Connect a database）；Store 页的 **添加项目**
  （Add project）；备份标签页的 **备份到…**（Back up to…）、**立即备份**（Back up now）、
  **另存为新文件…**（Back up as new file…）和 **恢复…**（Restore…）；备份对话框的行内按钮与底部
  **备份到另一个存储桶**（Back up to another bucket）；存储桶页的 **立即备份**。
- **菜单项**：Store 菜单的 **推送到…**、**拉回本机**（Pull to this computer）、**迁移到其他机器…**
  （Move to another machine…）、**备份到…**、**立即备份 · *存储桶*/*文件***（Back up now · …）和
  **压缩…**（Compact…）；PostgreSQL 登录组的 **移除登录**（Remove login，有 Store 在用时不可用）；
  机器菜单的 **重启并更新**（Restart to update，它的修复需要 `--force` 时）和 **移除…**（Remove…）；
  导航栏的 **+ 添加**（+ Add）。
- **不给原因、因为一直可按**：**断开**（Disconnect，Store、机器或存储桶的）和 Store 菜单的
  **移除…**（Remove…）在动手前先确认。

只是“要等另一边先动”的按钮会直接说出等谁，比如 **先启动 docker**（Start docker first）。

## 等宽字体

命令、文件路径、提交 ID、版本号和源码使用 DSH 的代码字体（`--ds-font-family-code`），绝不使用正文字体：
它们正是读者要复制的内容。这覆盖[修复](components.md#fix-buttons)里的 CLI 命令行、诊断行里的 **调用**（Call）、
[设置 LayerFS](entry-points.md#set-up-layerfs) 里的固定版本、[文件标签页](project.md#files)上的路径与 ID、
运行时或提交号徽标，以及[项目对话框](entry-points.md#project-dialog)里的文件夹、存储名称、数据库 URL、登录名和用户输入框。

## 文字对比度

小号弱化文字和链接在两种主题下都通过 WCAG AA（4.5:1）。浅色主题里，弱化标签在所在表面上达到 5.8:1，
链接达到 5.4:1；深色主题共用的链接是 5.99:1，继续使用原来的颜色。分支标签的标签文字会按泳道颜色
选择浅色或深色墨色，所以无论这个分支家族分到什么颜色，标签都读得清。

## 文件视图

项目已保存的文件，只读，显示的是某个分支最新的保存，或某个已保存的 ID。
它出现在[项目页的文件标签页](project.md#files)上，也作为项目会话的
[文件标签页](conversation.md#files)出现，在那里默认打开会话的分支。
文件是从 LayerFS 读取的，从不读 Sandbox，所以还没提交的改动不会显示在这里。

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 分支选择器 | 当前显示的分支。`main` 在 **已发布**（Published）下面，其他分支在 **分支**（Branches）下面，各带分支头的短 ID。会话分支显示为 **会话 `<id>`**（Session `<id>`）（· **第 `<n>` 次恢复**，restore `<n>`）。内部的 `dsh.project.*` / `dsh.session.*` 分支会被隐藏。 | 选一个分支 → 按它的分支头重新读取文件树和已打开的文件。**加载更多分支**（Load more branches） → 再加载 100 个 | `branch list`、`branch get main` (读取；主机会把分支列表保留几秒) | 列表加载期间，按名称打开的分支会立刻显示它的文件树 |
| 保存行 | **已保存 `<id>`**（Saved `<id>`）：屏幕上的这个版本 | **查看最新版本**（Show latest，在 **在此提交中打开**，Open at this commit，之后出现） → 回到分支头 | — | |
| **在已展开的文件夹中查找**（Find in opened folders） | 筛选已经读到的条目 | 输入即可筛选。**Escape** 清空 | — | **已展开的文件夹中没有匹配的文件。**（No file in the opened folders matches.） |
| 文件夹树 | 先文件夹后文件，按名称排序。打开文件夹时才读取它。键盘：方向键、Home/End、输入首字母跳转、Enter | 打开文件夹。在标签页中打开文件 | 按保存的 ID 运行 `file list` (读取；每页 1000 条) | **读取中…**（Reading…）、**空文件夹**（Empty folder）、**无法读取此文件夹**（This folder could not be read）、**显示更多条目**（Show more entries） |
| 打开的文件 | 每个文件一个标签页。第一次访问时会打开 README | 选择一个标签页。**×** 关闭它 | — | 一个都没打开时显示 **只读文件**（Read-only files）和 **从文件树中打开文件**（Open a file from the tree） |
| **代码 · 逐行追溯 · 历史**（Code · Blame · History） | 文件的显示方式。选择会沿用到其他文件 | 切换 | — | |
| 代码 | 带行号和语法高亮的文本，带 **自动换行**（Wrap lines）和 **复制**（Copy） | **显示更多行**（Show more lines） → 再显示 1000 行 | `file stat`、`file read` (读取) | **显示第 1–N 行。**（Showing lines 1–N.）、**二进制文件 · `<size>`**（Binary file · `<size>`）、**所选的已保存版本中不存在此路径。**（This path is absent at the selected saved version.）、**一行过长，已被截断。**（A long line was clipped.） |
| 逐行追溯 | 按最后写入它们的版本分组的行：提交说明、短 ID、时间、**from `<branch>`**。最新的一组会被标出 | 点一组 → 切到历史并选中那个版本。**显示更多行**（Show more lines） | `file read`、`file blame`（同一范围），时间用 `file history` (读取) | **正在读取每行的来源…**（Reading who wrote each line…）、**未知版本**（Unknown version）、**部分结果为近似值**（Part of this answer is approximate） |
| 历史（单个文件） | 改过这个文件的版本，从新到旧，标有 **新增**（Added） / **删除**（Removed） | 选一个版本 → 看它的差异。**包含其他分支**（Include other branches）。**对比**（Compare with:）：**上一版本**（Previous version）或列表中的任一版本。**加载更早的版本**（Load earlier versions） | `file history` (读取；每页 50 条)、`commit diff --path --with patch` (读取) | **此文件没有已保存的版本**（No saved versions of this file）、**此版本添加了该文件。**（This version added the file.）、**查询提前结束…**（The search stopped early…）、**仅元数据有变化**（Only metadata changed）、**内容没有变化**（No content changes）、**二进制比较 · …**（Binary comparison · …） |

LayerFS 拒绝读取时，视图会显示拒绝的关键词，并把 LayerFS 的原话放在提示里，
再加上 **重试**（Retry）或一个修复（见[修复按钮](#fix-buttons)）：例如
**已损坏 · 未保存密码**（Broken · no password saved）或 **Blocked · `<machine>` broken**。刷新会原地重新读取已展开的
文件夹，屏幕上的内容保持不动。切换到另一个分支或已保存的 ID 会让文件树从头开始。

## 历史视图

把一个项目的全部历史画成一棵树。main 的 Layer（`L1`、`L2`……）沿中线排开，
其他每个分支在上方或下方各有一条泳道，每个检查点是一片叶子，按保存顺序排列。
每个分支族有自己的颜色。圆环表示合并，虚线表示发布到 main，灰色泳道表示从未进入 main。
这棵树出现在[项目页的历史标签页](project.md#history)上，也作为项目会话的
[历史标签页](conversation.md#history)出现。缩放、选中项和折叠的分支在 DSH 打开期间按项目保留。

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 树 | 坐标轴 `#n · time`、Layer、泳道、叶子、合并和发布 | 悬停 → 一个提示（分支、`#n`、时间、ID、提交说明）。点一片叶子或一个 Layer → 选中它并显示详情。拖动平移，滚轮缩放，←/→ 沿选中的分支走，+ − 0 | `branch list`，每个分支一次 `commit list` (读取) | 选中的那条线高亮，其余变暗 |
| 分支名标签 | 分支头处的分支名 | 点击 → 打开这个分支并选中它的分支头（空分支会通过它的分叉点打开）；在 **与…对比**（Compare with…）等待选择时，点它就以该分支头完成选择 | 尚未读取时运行 `commit list` (读取) | |
| 缩放 | **缩小**（Zoom out）、`<n> in view`（**当前显示 {count} 个**）、**放大**（Zoom in）、**完整历史**（Whole run） | 只缩放时间轴 | — | |
| **全部加载**（Load all） / **停止**（Stop） | 后台读取 | **停止** 暂停读取，**全部加载** 继续。提示：“检查点在后台加载，最新的在前……”（Checkpoints load in the background, newest first…） | `commit list`，大页面 (读取) | **正在加载检查点…已加载 `<n>` 个**（Loading checkpoints… `<n>` so far） / **`<n>` / `<total>`**（`<n>` of `<total>`） |
| **对比**（Compare） | | → 对比版本：main 与选中的版本 | `commit diff` (读取) | |
| 分支（**`<n>` 个分支，含 main**，`<n> Branches, main included`） | 有多少个分支，还有未读的时带 `+` | → 分支查找器：**查找分支…**（Find a branch…），点一个分支打开它，带子分支计数的箭头可折叠或展开一个 **Branch family**（分支族），**加载更多分支**（Load more branches） | 加载更多时 `branch list` (读取)。折叠只是视图状态 | **没有匹配的分支。**（No branches match.） |
| **刷新**（Refresh） | | 重新读取分支列表和移动过的分支头 | `branch list`、`commit list` (读取) | 转圈 |
| 图例 | **`<b>` 个分支 · `<c>` 个检查点 · `<l>` 个 Layer**（`<b>` Branches · `<c>` checkpoints · `<l>` Layers；只有一个时用单数：**1 Branch**）、**main 上的 Layer**（Layer on main）、**检查点**（Checkpoint）、**合并**（Merge）、**发布**（Publish）、**未进入 main**（Never reached main） | — | — | |
| 提交详情 | **检查点**（Checkpoint）、**main 上的 Layer**（Layer on main）、**合并**（Merge）或 **分支头**（Branch head），然后是提交说明、**分支**（Branch）、**ID**（可复制）、**时间**（When）、**基底 Layer**（Base layer）、**来源分支/提交**（Source branch/commit）、**合并父提交**（Merge parent）、**未进入 main**（Never reached main）、**更改的路径**（Changed paths） | 点一个路径 → 在文件中打开该提交时的这个文件。**查看差异**（View diff） → **`<id>` 中的更改**（Changes in `<id>`）。**与…对比**（Compare with…） → 出现一条提示“在图中选择另一个版本，与 `<id>` 对比。”，带 **取消**（Cancel）；然后点一片叶子或一个 Layer。**关闭提交详情**（Close commit details） | `commit get`、只含路径的 `commit diff` (读取；每页 100 条，**加载更多更改**，Load more changes) | **正在读取更改的路径…**（Reading changed paths…）、**这个提交没有更改任何路径。**（This commit changed no paths.）、**初始导入。**（Initial import.）、**未加载更早的父提交：`<id>`**（Earlier parent is not loaded: `<id>`） |
| **`<id>` 中的更改**（Changes in `<id>`，对话框） | 更改的路径，以及选中路径的差异 | **在此提交中打开**（Open at this commit） | `commit diff --path --with patch` (读取) | **第一个已保存版本没有可比较的对象。**（The first saved version has nothing to compare with.） |
| **对比版本**（Compare versions，对话框） | **起点**（From）和 **终点**（To）两个分支选择器 `@ <id>`（**查看最新版本**，Show latest）、**交换**（Swap）、`<n> files changed`（**`<n>` 个文件有变化**）、差异 | **加载更多更改**（Load more changes）、**在此提交中打开**（Open at this commit）（只有当 LayerFS 报告了整个差异的行归属时才有 **仅看归属变化**，Only owner changes；2.0 不报告） | `/` 下的 `commit diff` (读取；每页 100 条)，然后 `commit diff --path --with patch` (读取) | **两侧文件相同**（Both sides have the same files） |

这棵树是这样加载的，了解一下，在它逐步填充时你就知道自己看到的是什么：

1. 读取分支列表时显示 **正在读取历史…**（Reading history…）。
2. 拿到分支列表后立刻画出泳道。先读 main 的第一页和当前打开分支的第一页
   （各 20 个提交），再读其他分支，每次四个。
3. 每个分支都会一直读回到它的分叉点，一次一个分支，而且只在页面可见时读。
   树会分步长大（最多每 8 秒一次），**停止**（Stop）可以暂停读取。
4. 超过 20,000 个检查点后，后台读取会暂停，**全部加载**（Load all）会读完剩下的。
   之后会统计各侧分支的总数，让图例能显示“`<n>` of `<total>`”。
5. 主机会保留在某个具名提交处读到的每一页，以及每个分支在每个分支头下的计数。
   没有移动过的分支保留它们的页面，所以刷新只读取移动过的部分。

## Store 卡片

主页 › Store 把这些部分做成一行和它的[预览](#peek)，底部操作放在这一行的 ⋯ 里。机器的 Store 标签页只按名称、项目和大小列出它的 Store，
并通向 Store 页（[Store › 机器 › Store 标签页](store.md#machine--stores-tab)）。

![Store 卡片（带编号）](../img/store-card.png)

| # | 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|---|
| 1 | 名称 | 图标和 Store 名 | 点击 → [Store 页](store.md) | `store list` (读取) | |
| 2 | ⋯ | [Store 菜单](#store-menu) | 见 Store 菜单 | 每项各不相同 | |
| | 数字 | SQLite：文件大小和 **最近写入**（last write）*时间*。PostgreSQL：打包后的字节数（或 **n 个项目**）和数据库名。悬停可看服务器和 **数据库 ID**（Database id） | — | `store list`；PostgreSQL 还有 `store get --with stats` (读取) | **大小未知**（Size unknown）。可能过时的大小显示为 **读取于** *时间*（last read *when*），提示为 **……它的机器已停止**（…its machine is stopped）或 **……现在没有响应**（…does not answer now）。统计被拒绝时显示 `—` |
| 3 | **存放于**（Stored on）标签（SQLite，主页的行上） | 所在机器（`macos-host` 也一样）及其图标 | 点击 → 机器页 | `home get` (读取) | 机器损坏时有红点，其余情况没有圆点（停机的状态写在标签的提示里，不用圆点） |
| 4 | 项目行 | 最多三个项目（有状态显示时只有一个），各带打包后的字节数和占比条 | 点击 → 项目页 | `project list`、`project stats`、`branch get` (读取；统计期间每 2 秒轮询一次) | **读取中…**（Reading…）、`—` 加 **此处未统计**（Not counted here）、**初始化后尚无提交**（No commits since Init）、**没有项目 · 添加项目**（No projects · Add project，`project init`） |
| | 状态行 | 只在有事发生时出现：一张正在运行或刚结束的[任务卡片](#job-card)、**另一个客户端正在运行 …**（Another client runs …），或者一个说明需要你处理什么的词（**Waiting on docker**、**Broken · …**），加上它唯一的操作（**启动**（Start）*m*、一个[修复](#fix-buttons)，或 **修复**（Repair）*m*） | 那个操作 | `machine start`，或修复的调用 | |
| 5 | 备份徽标（SQLite） | 服务商标志、**n 个备份**（n backup(s)），以及一个表示最糟状态的圆点。提示：**x 个需要处理，y 个已过期，z 个最新，w 个未列出**（x need attention, y out of date, z current, w not listed） | 点击 → *store* 的备份（Backups of *store*）对话框。没有备份时显示 **无备份**（No backup），点击打开备份对话框 | 打开对话框时，对每个关联的存储桶运行 `backup list` (读取) | |
| | **另有 n 个项目**（+n projects） | 这个 Store 的项目比卡片上显示的多 | 点击 → Store 页 | — | |
| 6 | 底部操作（SQLite；主页的行上在 ⋯ 里） | 主机上的 Store 显示 **推送到…**（Push to…），机器上的 Store 显示 **拉取**（Pull） | **推送到…** → 推送对话框。**拉取** → 一个拉取任务 | `store move <s> <m>`，或先 `store get` 再 `store move <s> macos-host` | Store 不是就绪状态时不可用。任务运行时隐藏 |

PostgreSQL Store 没有卡片：机器页把挂接到它的 Store 列成行（地址、那台机器上次的检查和
**解除挂接**，Detach），主页 › Store 列出全部（见 [Store › 主页 › Store 行](store.md)）。

## Store 菜单

Store 页面头部和每张 Store 卡片上的 ⋯。

![机器上的 Store 的 Store 菜单](../img/store-menu-machine.png)

| 组件 | 适用于 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| **推送到…**（Push to…） | 主机上的 SQLite | 推送对话框 → 一个任务 | `store move <s> <m>` | 未就绪时不可用 |
| **拉回本机**（Pull to this computer） | 机器上的 SQLite | 立即开始一个任务 | `store get`、`store move <s> macos-host` | 未就绪时不可用 |
| **迁移到其他机器…**（Move to another machine…） | 机器上的 SQLite | 迁移对话框 → 一个任务 | `store get`，然后经由主机运行两次 `store move` | 未就绪时不可用 |
| **备份到…**（Back up to…） | SQLite | 备份对话框。还没有存储桶时先添加存储桶 | `backup create`，然后 `backup list` | 未就绪时不可用 |
| **立即备份 · *bucket*/*file***（Back up now · *bucket*/*file*） | SQLite，每个关联的存储桶一行 | 立即开始一个任务 | `backup create`，然后 `backup list` | 未就绪时不可用 |
| **压缩…**（Compact…） | 两种都有，前提是运行时支持 `store compact` | 普通确认 → 一个任务 | `store get`、`store compact` | 未就绪时不可用。提示：**请先启动机器** *m*（Start machine *m* first）、**请先修复机器** *m*（Repair machine *m* first）、**Store 当前未就绪**（The Store is not ready）。如果某个故障 Store 的修复就是压缩，也会在它上面提供 |
| **移除…**（Remove…，红色） | SQLite | 输入名称确认 | `store remove` | |
| **检查**（Check） | PostgreSQL | 先从这台电脑检查，再从每台挂接的机器检查；标签原地更新 | `store doctor`、`store get` | 运行时显示 **检查中…**（checking…） |
| **编辑连接…**（Edit connection…） | PostgreSQL | 编辑连接对话框：只发送改动的部分，然后全部重新检查 | `store connect`（密码经标准输入），然后 `store doctor` | |
| **挂接机器…**（Attach a machine…） | PostgreSQL | 挂接选择器 | 每台机器 `store attach --machine` | |
| **断开连接…**（Disconnect…，红色） | PostgreSQL | 确认（不用输入名称）。数据库本身保留 | `store disconnect` | |

## 任务卡片

一个 Store 任务（推送、拉取、迁移、备份、恢复或压缩）的进度。它显示在
Store 页面头部下方、Store 卡片的状态行里，以及在[诊断](health.md)页执行 **立即备份** 修复期间与结束后的对应 Store 行下方（紧凑形式）。

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 进行中 | 圆点、任务正在做什么（**正在推送到** / **正在从…拉回** / **正在迁移到** *m*，Pushing to / Pulling from / Moving to；**正在…上创建** *m*，Creating on；**正在备份到** *b*，Backing up to；**正在从…恢复** *b/f*，Restoring from；**压缩中** *s*，Compacting）、按完整步骤表计算的 **第 n/N 步**（Step n of N；迁移带前缀 **1/2 拉回 Home ·** 或 **2/2 推送 ·**）及步骤名（检查、拍快照、发送、校验、安装、记录、清理、上传、下载、计算哈希、标记、构建、交换）、**已完成量 / 总量**、与导航栏传输条及 Home 卡片共用口径的单调递增百分比（结束前上限 99%），以及一个进度条。主页 › Store 紧凑卡片将标题 + 百分比与步骤 + 字节数分作两行 | — | 任务自己的调用，它会流式报告进度（`store move`、`backup create`、`backup restore`、`store compact`）。卡片跟随 `storage-job` 事件更新 | |
| 结束 | **已推送到** / **已从…拉回** / **已迁移到** / **已在…上创建** / **已备份到** / **已从…恢复** / **已压缩** …（Pushed to / Pulled from / Moved to / Created on / Backed up to / Restored from / Compacted；**· 没有可回收的空间**，· nothing to reclaim；**· 释放** *n*，· freed）。失败时：*种类 位置* **在** *步骤* **时失败**（failed while）、**推送到** *位置* **在** *步骤* **时失败 · Store 留在本机**（拉回半程失败为 **Store 仍留在** *from*；清理阶段失败为 **已移至** *位置* **· 本机上的旧副本未删除**）、**…：正在使用**（… : in use）、**结果未知 · 请检查 Store**（Outcome unknown · inspect the Store），或 **已中断 · 最终结果不可用**（Interrupted · final result unavailable）。拒绝的代码、说明和修复都在提示里 | — | — | 绿色或红色圆点 |
| 操作（仅失败的任务） | 一个按钮：Center 能运行时是[修复](#fix-buttons)，否则是 **打开** *Sandbox*（Open，存放该 Store 的 Sandbox），再否则是 **重试**（Retry；迁移已拉回本机时为 **重试推送**，Retry push） | **重试** 再运行一次同样的任务；**重试推送** 直接从本机推送而不重复拉回。**打开** 去 Sandbox 页 | 重试会重复任务的调用：推送 `store move`；拉回 `store get` + `store move`；迁移 `store move` ×2（**重试推送** 为 `store move` ×1）；备份 `backup create`；恢复 `backup restore`；压缩 `store compact` | |
| **关闭**（Dismiss） | | 隐藏一个已结束的任务 | —（记在这个浏览器里） | |
| 其他客户端 | **另一个客户端正在此 Store 上运行** *op · phase*（Another client runs *op · phase* on this Store） | — | `store list` (读取) | 没有操作 |

成功的任务会保留一分钟。失败的任务会一直保留，直到你关闭它。迁移的两个阶段
合在一个进度条里计算。

## 确认对话框

一个对话框，三种形式：输入名称确认、普通确认，或不需要输入名称的红色确认。

![移除 Store：输入名称确认](../img/store-remove.png)

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 标题和正文 | *操作* *名称*，以及哪些会被删除、哪些会保留 | — | — | |
| 步骤列表 | 多步修复的编号步骤（**移除 Store** *s* **及其数据**，Remove Store *s* and its data，…） | — | — | 仅用于一串修复 |
| **输入** *name* **以确认**（Type *name* to confirm） | 一个输入框，占位文字就是名称 | 输入完全一致的名称 | — | 名称对上之前，操作按钮一直不可用 |
| 强制复选框 | 可选。会改变操作按钮的文字 | 勾选 → 以强制方式运行操作 | — | 很少出现 |
| **取消**（Cancel） / × / Escape | | 关闭。什么都不运行 | — | 运行期间不可用 |
| 操作按钮 | 移除类操作为红色（**移除**，Remove；**删除**，Delete；**断开连接**，Disconnect；**运行这些步骤**，Run the steps），**压缩**（Compact）为普通样式 | 运行操作。被拒绝时，拒绝信息留在表单下方 | 调用方的调用 | 运行时转圈 |

手机上，确认对话框是底部面板：整宽，贴在面板底部，头部的控件和操作按钮固定，中间内容滚动，
底部避开主屏幕指示条。两个按钮各占一半宽度，拇指够得着。

用到它的地方：

- 移除 Store（输入名称，`store remove`）。
- PostgreSQL 的 **断开连接…**（Disconnect…，`store disconnect`）。
- **压缩…**（Compact…，普通确认，`store compact`）。
- 存储桶的 **断开连接**（Disconnect，`backup disconnect`）。
- 项目的 **删除**（Delete，输入名称，`project delete`）。
- **关闭 Sandbox**（Close Sandbox，项目 › Sandbox；`sandbox remove`）。
- 从 Sandbox 页头部的 ⋯、[Sandbox 列表](#sandbox-list)、它的预览和已停止 Sandbox 的页面打开的 **删除 Sandbox *name*？**（Delete Sandbox *name*?）：**将会丢失**（Will be lost：每个 Workspace 未提交的改动及其文件和大小、会被中断的正在执行的命令，或 **没有未提交的改动，不会丢失数据**，No uncommitted changes; nothing will be lost）和 **不受影响**（Not affected：分支上已提交的内容，**释放 *size* 磁盘空间**，Frees *size* of disk space）。只有会丢东西、或读不到改动时才要求输入名称；有命令在运行或被拒绝后显示 **同时卸载 Workspace 并中断正在执行的命令**（Also unmount Workspaces and stop running commands）（`sandbox remove` / `sandbox remove --force`）。
- 每个停止按钮和菜单项打开的 **停止 *machine*？**（Stop *machine*?，普通确认，`machine stop`）。
- 日志的 **重置…**（Reset…，`logs.reset`）。
- 诊断页的 **删除项目**（Delete project，`project delete`）。
- 会删除数据的修复链（输入名称）。

## 对话框

每个 LayerFS 对话框都放在 DSH 的模态框外框里：宽度和卡片四周的边距由外框决定，里面只有我们的内容。
在粗指针（手机或平板）上，对话框里的每个控件都是 44 px 的点击目标，底部避开主屏幕指示条；
内容很长时，中间的主体滚动，头部和底部固定不动。

有两个对话框在手机上占满整个屏幕：[调用详情](logs.md#call-detail)和
[设置 LayerFS](entry-points.md#set-up-layerfs) 会变成全高面板。[确认对话框](#confirm-dialog)是底部面板；
[项目对话框](entry-points.md#project-dialog)保留外框给的卡片，长到外框允许的高度，头部和底部固定。

## 鼠标和触屏布局

每个 Center 页面都有两套规则。宽于 834 px、用鼠标的窗口用桌面布局。任何宽度的触屏（粗指针），
或宽度不超过 834 px 的窗口，在桌面布局之上再叠加触屏布局：44 px 的点击目标、输入框里 16 px 的文字（免得手机自动放大）、
没有小于 12 px 的文字，行放不下时换行而不是溢出。触屏布局只改尺寸和排列，控件的作用两边一样。
有些地方改得更多：[导航栏](#nav-bar)在 834 和 640 px 处变化；主页的 Store 标签页（**SQLite** / **PostgreSQL**
切换在标签页操作下方单独占一行）；[预览](#peek)在窄于 768 px 时变成盖满高度的面板。
改动这些页面后检查时，两种布局都要看。

## 修复按钮

LayerFS 拒绝某个操作、报告记录损坏或任务失败时，往往会给出能修好它的命令。
Center 把这条命令变成一个按钮。按钮的文字说明它要做什么，提示里显示命令（**可解决：** *line*，Clears it:），
运行过之后显示 **已完成**（Done）。

| 组件 | LayerFS 修复命令 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| **启动** *m*（Start） | `machine start M` | 启动机器（`POST /api/machines/:m/start`） | `machine start` | 无需确认 |
| **停止** *m*（Stop） / **重启** *m*（Restart） | `machine stop M` / `stop && start` | `/stop` 或 `/restart` | `machine stop`，或先 `machine stop` 再 `machine start` | 无需确认 |
| **删除未使用的镜像**（Remove unused images） | `machine prune M --unused` | `POST /api/machines/:m/prune-images` | `machine prune` | 需按两次 |
| **诊断** *m*（Diagnose） | `machine doctor M` | 运行检查并打开[诊断](health.md) | `machine doctor` | 无需确认 |
| **移除** *m* **的记录**（Remove *m*'s record） | `machine remove M` | `DELETE /api/machines/:m` | `machine remove` | 需按两次 |
| **压缩** *s*（Compact） | `store compact S` | `POST /api/stores/:s/compact` | `store compact` | 无需确认 |
| **移除** *s* **的记录**（Remove *s*'s record） | `store remove S` | `DELETE /api/stores/:s` | `store remove` | 需按两次 |
| **关闭** *b*（Close） | `sandbox remove B` | `DELETE /api/sandboxes/:b` | `sandbox remove` | 需按两次 |
| **删除** *p*（Delete） | `project delete S/P` | `DELETE /api/projects/:p` | `project delete` | 需按两次 |
| **备份到** *b*（Back up to） | `backup create S B` | `POST /api/stores/:s/backup` | `backup create`，然后 `backup list` | 无需确认 |
| **设置文件夹**（Set up the folder） | `home init` | op `setup.init` | `home init` | 无需确认 |
| **编辑连接…**（Edit connection…） | `store connect S …` | 打开编辑 *store* 的连接 | `store connect`，然后 `store doctor` | 对话框 |
| **挂接**（Attach） *m* | `store attach S --machine M` | `POST /api/stores/:s/attach` | `store attach` | 无需确认 |
| **重新连接…**（Connect again…） | `backup connect …` | 重新打开连接 *bucket* 对话框 | `backup connect`、`backup list` | 对话框 |
| **运行 n 步修复…**（Run the n-step fix…） | 用 `&&` 连接的多条命令 | 按顺序运行每一步的路由。第一次被拒绝就停止后面的步骤 | 每一步的调用 | 需按两次。会删除数据的修复链会打开输入名称的确认框，并列出每一步 |

如果一台机器自己的记录已损坏，Center 从不建议对它运行 `machine start`。当某条启动、
停止或重启命令指向这样的机器时，按钮会换成这台机器自己的修复。如果修复本身也被拒绝，
就只显示它的拒绝信息，不再给出进一步的修复。

## 机器菜单

[机器面板](machine.md#machines-board)每一行上的 ⋯ 菜单（**{name} 的更多操作**，More for *name*）。每个电源操作
都有防误触保护：如果这一项刚在你的指针下变了样，紧接着落下的点击不会生效。机器页的头部有一个自己的、更短的菜单
**机器操作**（Machine actions）：**诊断**（Diagnose）、**强制停止…**（Force stop…）、**更新设置…**（Update
settings…）和 **移除机器…**（Remove machine…），电源在头部自己的按钮上（见[机器 › 概览](machine.md#overview)）。

![机器菜单](../img/machine-menu.png)

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| **打开**（Open） | | 打开机器页 | — | |
| **启动 (name)**（Start (name)） / **停止 (name)**（Stop (name)） | 与机器当前状态相符的电源操作 | 启动机器（显示启动进度）。**停止** 会先问 **停止 *name*？**（Stop *name*?）（**上面运行中的 Sandbox 会一起停下，正在执行的命令会中断。未提交的改动留在磁盘上，机器再启动后还在。**，Its running Sandboxes stop with it and running commands are interrupted. Uncommitted changes stay on disk and are there when it starts again.）→ **停止**（Stop） | `machine start` / `machine stop` | 有其他电源操作在运行时不可用 |
| **重启并更新 (name)**（Restart to update (name)），加上 **停止**（Stop） / **停止（关闭虚拟机）**（Stop (shut down the VM)） | 机器上的 LayerFS 不正常（无响应、版本过旧、无法连接）时，替换上面那一项 | **重启** 运行 LayerFS 建议的修复。**停止** 停止机器 | `machine get`，然后 `machine stop` 和 `machine start`（或只有 `machine start`）；`machine stop` | 如果因为机器上有 Sandbox，LayerFS 的修复需要 `--force`，**重启** 不可用。悬停可看原因 |
| **强制停止…**（Force stop…，红色） | CLI 的 `machine stop` 支持强制、且机器正在运行或上面有 Sandbox 时出现。ssh 和 Firecracker 机器没有 | **强制停止 *name*？**（Force stop *name*?） → **Force stop** | `machine stop --force` | |
| **更新设置…**（Update settings…） | 仅 Docker 机器 | **Update settings**（Docker 套接字：**自动**，Automatic，或它找到的某个套接字） → **保存**（Save） | `machine update docker --docker <socket>`（留空表示自动） | |
| **移除…**（Remove…，红色，单独放置） | | **移除 *name* 及其磁盘？**（Remove *name* and its disk?）如果机器上还有 Sandbox 或 Store，会把它们列出来，要求你 **输入 *name* 以确认**（Type *name* to confirm），然后显示 **全部移除**（Remove everything） | 每个 Sandbox 运行 `sandbox remove --force`，每个 Store 运行 `store remove`，然后 `machine remove` | 内置机器：不可用，显示 **内置 · 无法移除**（Built in · can’t be removed），除非 LayerFS 自己给出的修复就是移除记录。记录无法读取时、以及有操作在运行时也不可用 |

## 预览

一项内容的摘要，显示在盖在页面右侧的面板里。在主页的项目、Store、存储桶、机器或 Sandbox 标签页（以及机器的
Sandbox 标签页）里按一行，就会打开这一行的预览（Peek）；下面的页面宽度不变。它打开时宽 480 px；拖动它的左边缘
可以加宽（最多只给页面留 160 px）或变窄（最窄 360 px），也可以聚焦边缘后用 **← →**；双击边缘回到 480 px。
这个宽度对所有页面和下次访问都保留。一次只打开一个：按另一行显示那一行；在主页上切换标签页时它保持打开，仍显示同一项（新标签页不会自己打开预览；按它的一行，预览就移到那一行），离开主页去某个页面再回来时也一样；
再按同一行、**×** 或 **Esc** 关闭，**↑ ↓** 移到下一行。窗口窄于 768 px 时，它是盖住页面的整高面板。
除了项目的会话和 Store 的项目，它不另外读取，只用行里已读到的内容。

| 部分 | 显示内容 | 操作 → 结果 |
|---|---|---|
| 头部 | 图标方块、名称和状态标签，下面一行（它的 Store、机器或地址），**×** | **×** 关闭 |
| 边缘 | 左边缘上的一小段把手（手机上隐藏） | 拖动 → 加宽或变窄；聚焦时 **← →**；双击 → 480 px |
| 详情 | 标签和值的行，每种内容各不相同，只用行里已读到的内容（没有可说的行不显示）：项目的 **Store**、**机器**、**更新**、**创建时间**；SQLite Store 的 **机器**、**格式**（较旧且 LayerFS 能升级时旁边有 **升级…**）、**备份到**、**Sandbox**（有几个在用）、**创建时间**；PostgreSQL Store 的 **服务器**、**数据库**、**用户**、**密码**、**提交模式**、**格式**、**创建时间**；存储桶的 **提供方**、**地址**、**备份了**、**不来自此主目录**、**上次列出**；机器的 **硬件**、**Sandbox 运行方式**、**镜像**、**工具**、**LayerFS**、**PostgreSQL Sandbox**；Sandbox 的 **机器**、**守护进程**、**镜像**、**文件访问方式**、**Store**、**项目**、**分支** | 按带链接的值（Store、机器或存储桶） → 它的页面 |
| 磁贴 | 四个数字，两两一排，面板宽到 560 px 时排成一排；占比（磁盘、内存）下面有一条细进度条 | — |
| 提示 | 需要你处理的原因，带相应色调：已停止的机器附 **启动**（Start），主机检查失败附 **编辑连接…**（Edit connection…） | 它的那个操作 |
| 列表 | 带计数和添加按钮（**+ 新建**，+ New；**+ 添加**，+ Add；**+ 添加存储桶**，+ Add bucket；**+ 挂接**，+ Attach）的列表；最多五行，之后是 **另有 *n* 个**（+*n* more） | 按一行打开它所指的内容；**另有 *n* 个** → 该项的页面 |
| 操作 | 主操作为实心按钮，其余为描边按钮，最后是 **打开**（Open） | 如其名；**打开** → 该项的页面 |

| 项 | 磁贴 | 列表 | 操作 |
|---|---|---|---|
| 项目 | **提交**、**分支**、**大小**、**更新** | **会话**（每个在 DSH 中打开；**+ 新建**）、**Sandbox**（每个打开它的页面） | **新会话**、**导出…** |
| SQLite Store | **项目**、**大小**、**所在机器**、**上次备份** | **项目**（**+ 添加**）、**备份**（每个存储桶一个 **备份**；**+ 添加存储桶**） | **添加存储桶**、**添加项目** |
| PostgreSQL Store | **项目**、**机器** | **项目**（**+ 添加**）、**机器**（连通状态、它的修复、**×** 解除挂接；**+ 挂接**） | **检查**、**挂接机器**、复制地址 |
| 机器 | **内存**、**磁盘**、**Store**、**Sandbox** | **Store**（**添加 Store**）、**Sandbox**（**新建 Sandbox**），每行带自己的菜单 | **启动** / **停止**、**新建 Sandbox** |
| Sandbox | **当前活动**、**占用** | **Workspace**，每个带正在运行的程序及其项目、Branch 和 Commit | **终端**、**文件**、**删除…**、**查看详情** |

## Sandbox 列表

一张 Sandbox 表格，用在主页的 [Sandbox 标签页](home.md#sandboxes)（所有机器）和机器的
[Sandbox 标签页](machine.md#sandboxes)（那台机器，没有“机器”这一列）。每一行说明这个 Sandbox
在做什么、会丢掉什么；按一行会在页面右侧打开它的[预览](#peek)。需要你处理的 Sandbox 归在最前面一组。

![一行 Sandbox（1）及其右侧打开的预览（2）](../img/home-sandbox-peek.png)

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 搜索 | **搜索 Sandbox、项目、分支或机器**（Search Sandboxes, projects, branches or machines） | 输入 → 匹配的行 | —（筛选已读到的行） | **没有符合的 Sandbox**（No matching Sandboxes），带 **清除筛选**（Clear filters） |
| 筛选 | **全部**（All）*n*、**运行中**（Running）*n*、**需要处理**（Needs attention）*n* | 按下 → 只看这些 | —（视图状态） | 每个 Sandbox 都在运行且没有需要处理的时隐藏（没有可选的）；数量不同、开着筛选或列表为空时出现 |
| **排序**（Sort） | **最近活动**（Recent activity）、**名称**（Name）、**占用空间**（Space used） | 选一项 → 在每组内重新排序 | — | |
| 分组 | **需要处理**（Needs attention，意外停止的）在 **其余**（Everything else）上面 | — | — | 只在有需要处理的 Sandbox 时分组 |
| **Sandbox** | 图标（运行中为浅蓝，损坏为红色）、名称和状态；运行中的再加 ***n* 个 Workspace**（主页以外还有琥珀色的未提交文件数或 **无改动**），悬停显示项目和分支；其他的显示项目和 **分支 *b***（branch *b*；或 **分支 …**，branches …） | — | `sandbox list` (读取，在 `GET /api/machines` 里：它的分支) | **运行中**（Running）、**意外停止**（Stopped unexpectedly，红色）、**机器已停止**（Machine stopped，灰色）、**正在创建**（Creating）、**正在删除**（Deleting）；**分支读不到**（Branches unreadable） |
| **当前活动**（Activity） | **正在执行 *cmd* · *time***（Running *cmd* · *time*）、**空闲 *time***（Idle for *time*）、***ago* 意外停止**（Stopped unexpectedly *ago*）、**等机器启动**（Waiting for its machine）、**正在准备镜像**（Preparing its image） | — | 屏幕上运行中的行用 `sandbox get --detail` (读取，`GET /api/sandbox-activity`，同时最多 50 个) | 只读你看得见的行；页面显示时每 15 秒再读一次 |
| **未提交的改动**（Uncommitted，主页上没有） | **干净**（Clean）、**1 个文件**（1 file）、***n* 个文件**（*n* files）或 **改动 *size***（*size* changed）；已停止的 Sandbox 上为 **…，只能查看**（…, view only） | — | 运行中的 Sandbox 的每个 Workspace 一次 `workspace status --detail` (读取，同一个请求)；大小来自 `machine stats --with space` | **机器停了，读不到**（Unknown while its machine is stopped） |
| **占用**（Space） | 这个 Sandbox 用掉的磁盘 | — | `machine stats --with space` (读取，`GET /api/machines/:id/sandbox-space`，缓存 1 分钟) | 已停止的机器不去问 |
| ⋯ **更多**（More） | **终端**（Terminal）、**文件**（Files）、**查看详情**（View details）、**机器详情**（Machine details）、**复制名称**（Copy name）、**删除…**（Delete…） | 如其名；**删除…** → [删除 Sandbox](#confirm-dialog) 对话框 | `sandbox remove`（`--force`） | |
| 创建中的行 | 正在创建的 Sandbox：它的阶段，复制镜像时还有一条进度条 | 失败时：**重试**（Retry）、**释放空间**（Free space）、LayerFS 的修复，或关闭 | **重试**：`sandbox create` | |
| 预览 | 所按行的[预览](#peek)：状态和机器，**当前活动**和**占用**磁贴；它的 Workspace，有改动的排在前面，每个都以标签显示正在运行的程序（或 **空闲**），按下 → Workspace 标签页的终端，另有 **改动**（只在有改动时）、**文件**和**终端**图标按钮（没有时显示 **还没有 Workspace**）；每个 Workspace 名称下方是它挂载自的项目（来自 Workspace 自己的记录：Sandbox 不绑定任何项目）、它的 Branch，预览够宽时还有它的 Commit；Sandbox 的运行方式和镜像（摘要只显示前 12 位）跟在名称下方的机器后面；已停止的 Sandbox 用一行说明还剩什么（**{name} 意外停止。已提交的内容都在；未提交的改动只能查看。**，*name* stopped unexpectedly. Committed work is safe; uncommitted changes can only be viewed.；或 **{machine} 已停止，{name} 要等机器启动后才能用。**，*machine* is stopped; *name* can be used once it starts.） | **终端**、**文件**、**查看详情** → Sandbox 页的对应标签页；**机器详情**；**删除…**。**↑ ↓** 移到下一行，**Esc** 关闭 | —（行里已读到的内容） | 手机上是整高面板 |

列表重新读取时保留已画出的内容，换页会取消不再需要的读取。没有 Sandbox 时：**还没有 Sandbox**（No Sandboxes yet）——
“Sandbox 是给一个项目跑命令的隔离环境。新建一个，挂上分支就能开始。”——并给出 **新建 Sandbox**（New Sandbox）。

## 终端窗格

把一个已挂载的 Workspace 显示为终端，位于 Sandbox 页的
[Workspace › 终端](sandbox.md#workspaces)视图。它不是实时 shell。每条命令都是
一次单独的调用，命令结束后才显示输出。命令运行期间，每 1.5 秒重新读取一次记录。

![终端窗格](../img/sandbox-terminal-pane.png)

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 头部 | 名称、分支、挂载目录、一个改动标签（悬停可看覆盖层大小），以及一个忙碌圆点 | — | `sandbox get` (读取) | |
| **最大化**（Maximize） / **还原**（Restore） | | 让一个窗格占满整个区域。Esc 或 Alt+Enter 还原 | — | |
| ⋯ **{name} 的更多操作**（More for *name*） | **提交…**（Commit…）、**复制路径**（Copy path） | **提交…** 打开 **Commit *name*** 对话框，可填写 **提交说明**（Commit message，可选） → **提交**（Commit），窗格会报告 **已提交 *id***（Committed *id*）或 **没有可提交的更改**（Nothing to commit）。**复制路径** 复制挂载路径 | `workspace commit [--message]`；复制路径：— | Sandbox 无法连接时 **提交** 不可用 |
| × **关闭 *name***（Close *name*） | | 立即卸载，不需要确认。未提交的改动会被丢弃，正在运行的命令会被取消 | `workspace unmount --discard --force` | |
| 其他运行中 | **另有命令在运行：*program* · *age* · *who***（Also running: *program* · *age* · *who*；会话、本应用、某个标签或其他客户端） | 只能查看 | `sandbox get` (读取) | 只针对不是由本主机启动的命令 |
| 记录 | 提示符和命令，然后是 stdout/stderr（**… *total* 中的最后 64 KB**，… last 64 KB of *total*；不显示二进制输出）、**[exit *n* · *time*]**、**cancelled**、**运行中 *time* — 按 ^C 取消**（running *time* — ^C to cancel）、**结果未知…**（outcome unknown…） | 往上滚动后出现 **↓ 新输出**（↓ New output） | —（主机的命令日志） | 为空时显示 **运行一条命令，其输出会显示在这里**（Run a command; its output appears here） |
| 提示符 | *name*:*folder* **$** | Enter 运行这一行。↑/↓ 浏览历史。Ctrl+C 取消正在运行的命令或清空这一行。Ctrl+L 清屏 | `workspace exec`（一次一条命令）；Ctrl+C：`workspace cancel --exec <id>` | **The Sandbox can't be reached, so commands can't run.** |

## 日志窗格

机器的[日志](machine.md#log)标签页和 Sandbox 的
[日志](sandbox.md#log)标签页。日志一次只发一个读取请求，而且只在
标签页显示、窗口可见时读取：每 2 秒一次，没有新内容时逐渐放慢到每 10 秒一次。

![机器的日志](../img/machine-log.png)

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| **在已加载的行中查找**（Find in loaded lines） | 高亮匹配项，***n* / *m*** | Enter / Shift+Enter 或 ↑/↓ 在匹配项之间跳转。Esc 清空 | — | |
| 状态 | **正在跟随 · 已加载 *n* 行**（Following · *n* lines loaded）、**未在读取**（Not reading）、**正在显示更早的行**（Showing earlier lines）、**已停止读取**（Stopped reading） | — | — | |
| **换行**（Wrap） | | 切换自动换行（会被记住） | — | |
| **复制**（Copy） | | 复制选中的内容，或所有已加载的行 | — | |
| **重新读取**（Read again） | | 立即读取 | `machine log` / `sandbox log` (读取) | |
| 日志行 | 最新的在最下面。你停在底部时会跟随新行；否则显示 **↓ *n* 行新内容**（↓ *n* new lines） | 顶部的 **更早的行**（Earlier lines）会继续往前读 | `machine log` / `sandbox log`，带 `--cursor` / `--limit` (读取) | 没有更早内容时显示 **日志开头**（Start of the log）。日志轮转后，会出现一条分隔线：**日志已被替换。新日志从这里开始。**（The log was replaced. The new log starts here.） |
| 横幅 | **刚才无法读取日志 · *code***（Could not read the log just now · *code*），带 **重新读取**（Read again）；**不可用 · 机器已停止…**（Unavailable · The machine is stopped…），带启动；**正在显示更早的行**（Showing earlier lines），带 **回到最新**（Back to latest） | 如按钮所示 | `machine log` / `sandbox log` (读取) | 读取失败不会清空窗格。日志不受支持，或它的机器或 Sandbox 已消失时，读取会彻底停止 |
