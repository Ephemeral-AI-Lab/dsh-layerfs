<!-- source: e8baba8a3aaa -->
# 组件

下面这些部件会出现在不止一个页面上，所以每个只在这里讲一次。各页面的指南
会链接到下面的小节，而不是重复说明。

## 导航栏

横在每个 Center 页面最上方的一条。它告诉你现在在哪儿，带你去别处，
还能新建东西。在主页上它只有面包屑 **主页**（Home）、页面搜索、**跳转到**（Jump to）和
**添加**（Add），因为主页的[头部卡片](home.md#head-card)放着 **日志**（Logs）、**设置**（Settings）
和刷新；在其他每个页面上，这三项都在导航栏的 ⋯ **更多**（More）菜单里。

![头部卡片在主页上的工具：1 日志、2 设置、3 刷新](../img/home-navigation.png)

导航栏有三种宽度：

- **宽于 834 px 且用鼠标**：完整的导航栏。面包屑放不下时，上级会折叠成一个 **…** 面包屑（**显示折叠的路径**，Show hidden path），
  点开列出它们；当前页永远不会被折叠。
- **641–834 px，或任何更宽的触屏**：同样的部件，换成触摸尺寸。面包屑列表不折叠，而是左右滑动，
  并始终滚到当前页。
- **宽 640 px 及以下（手机）**：只有一行：后退、一个地址框、**+**（添加，Add）和 ⋯
  **更多**（More）。地址框里，主页显示为一个房子图标，上级显示为 **…**，后面是当前页的名称，
  再加一个搜索图标；按下它会打开跳转到，并把上级路径排在最前面。前进和正在进行的传输都收进
  **更多**，和 **日志**、**设置**、刷新放在一起（主页上也一样）。

![项目页上的导航栏，带编号](../img/home-nav-bar.png)

| # | 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|---|
| 1, 2 | 后退 · 前进 | 箭头 | 按下 → 上一个或下一个 Center 页面（最多保留 50 个） | —（本地历史） | 两个方向都走不了时隐藏；到头时不可用 |
| 3 | 面包屑 | `主页 › Store › hostmode-demo › notes` | 按一个面包屑 → 去那一页（**Store** 或 **机器**（Machines）→ 主页的对应标签页）；**…**（**显示折叠的路径**，Show hidden path）→ 折叠起来的上级 | — | 最后一个面包屑就是你所在的页面。用鼠标时，放不下的上级折叠进 **…**。触摸尺寸下每个面包屑至少 44 px 宽，很短的名称也容易按到；当前这一级保留自然宽度，绝不以省略号结尾，上级面包屑滚到一边，列表跟着当前页走。手机上面包屑变成地址框 |
| 4 | 面包屑切换 | 面包屑后面的一个箭头（**从 {name} 切换**，Switch from {name}），或当前面包屑上的一个小三角，在那个位置有同级项时出现 | 按下 → 列出它的同级项（每个 Store、这个 Store 里的每个项目……），带上种类和位置 → 打开其中一个 | —（使用 Center 已读到的内容） | 只有同级项多于一个时才出现 |
| | 传输 | ***store* · *正在做的事***（只有一个时）或 **{n} 个传输**（{n} transfers），带进度条，在迁移或升级进行时出现 | 按下 → 那个 Store 的页面（只有一个任务时），或一个列出它们的菜单（有多个时） | —（Center 已在跟踪的任务） | 没有任务运行时隐藏 |
| | 页面搜索 | **搜索项目和 Store**（Search projects and Stores），只在主页的项目标签页上 | 输入 → 只显示匹配的项目；**/** 聚焦，**Esc** 清空 | —（筛选已读到的行） | **No project matches “{q}”**，带 **清除搜索**（Clear search） |
| 5 | **跳转到**（Jump to） | 一个带 **⌘K**（**Ctrl+K**）的输入框；手机上是地址框 | 点它或按快捷键 → **跳转到会话、项目、Store、机器或 Sandbox**（Jump to a session, project, Store, machine or Sandbox）。从地址框打开且没输入时，先是 **上级路径**（Path above：这一页的每个上级，最近的在前，所以第一项就是上一级）和 **同级页面**（Beside this page：当前页的同级项），然后是项目、Store、机器、Sandbox 和会话。选中 Sandbox 会打开它所在机器的 **Workspace**（Workspaces）标签页；会话结果显示标题与 ID，选中后打开对话。**↑ ↓ 移动 · Enter 打开 · Esc 关闭**（↑ ↓ to move · Enter to open · Esc to close） | —（在 Center 已读到的内容和这个浏览器的会话中搜索） | **没有与“{q}”匹配的项**（Nothing matches “{q}”）。最多 60 条结果。有对话框打开时快捷键不可用 |
| 6 | **+ 添加**（+ Add） | **新建项目**（New project）、**导入文件夹**（Import a folder）、**新建 Sandbox**（New Sandbox）、**新建 Store**（New Store）、**连接数据库**（Connect a database）、**新建机器**（New machine） | 打开对应的对话框 | `store create` · `store connect`、`store get` · `machine create` · `sandbox create`。新建项目：`store create`、`project init`、`store move` | 在这里无法运行的项仍留在菜单里，但不可用，提示里写着原因 |
| 7 | ⋯ **更多**（More） | 三个点，除主页外每个页面都有（手机上主页也有） | 按下 → **日志**（`LayerFS › 日志`，[日志](logs.md)）、**设置**（[设置 LayerFS](entry-points.md#set-up-layerfs)）、页面有刷新时的 **刷新**（Refresh）；手机上还有 **前进**（Forward）和正在进行的传输 | 设置：`home get` (读取)；刷新：页面自己的读取 | 页面读取期间 **刷新** 不可用 |

![项目页上的更多菜单](../img/home-more-menu.png)

![面包屑的切换菜单](../img/home-crumb-switcher.png)

![跳转到](../img/home-jump.png)

![带标题和 ID 的会话结果](../img/home-jump-search.png)

![添加菜单](../img/home-add-menu.png)

没有诊断按钮：每个诊断都从它所检查对象旁边的 **诊断**（Diagnose）按钮开始，结果显示在导航栏下方的
[诊断栏](health.md#doctor-bar)里。

## 头部卡片

主页最上方、标签页下面的那张卡片：LayerFS × DSH 标志组合、最需要你处理的事，以及主页的工具
（**日志**、**设置**、刷新）。完整说明见[主页 › 头部卡片](home.md#head-card)；其他页面共用的部分是
它的状态行（其中的事项就是下面的[待处理提示](#needs-you-notices)）和它的状态圆点
（[状态词与圆点](#status-words-and-dots)）。

![头部卡片，带编号](../img/home-overview-head.png)

手机上，状态行在卡片的工具下方占满整个宽度：文字按需要的宽度换行，操作按钮按拇指大小挪到下一行。

固定的运行时没有响应时，标题旁会出现 **LayerFS 不可用**（LayerFS unavailable；按它打开
[设置 LayerFS](entry-points.md#set-up-layerfs)）；Docker 无法在这里运行时，会出现 **Docker 无法运行**
（Docker unavailable）胶囊（按它可以查看原因和它点名的 docker 机器）。按 **还有 {n} 个**（+{n} more）
可在卡片下方展开或收起其余待处理事项及对应的修复按钮。被拒绝的操作显示在那里，可按 **关闭**（Dismiss）收起。

## 待处理提示

头部卡片的状态行和它的 **还有 {n} 个**（+{n} more）列表里放的东西，最紧急的排在前面。每条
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

悬停在提示的圆点上会显示 **故障**（Problem）、**警告**（Warning）或 **提示**（Note）。诊断的发现不算提示：
它们显示在[诊断栏](health.md#doctor-bar)里。这些提示来自 Center 已经读到的
Store、机器和平台信息（`home get`、`machine get`、`machine list`、`store list`，都是读取）。

## 状态词与圆点

状态写成词，圆点只出现在出问题的地方。规则一句话：**正常的东西保持安静，故障保留自己的红点。**
只有表示出问题的圆点带柔和光晕——中性/已停止的圆点和通过的绿色标记都不带光晕。

全站状态色统一取自插件的五组 `--lf-tone-{success,warning,danger,info,neutral}-*` 语义 token
（`fg` 用于文字、`dot` 用于圆点与图标、`bg` 与 `border` 用于浅底与描边、`solid` / `solid-hover` / `on-solid` 用于危险实底按钮），
并通过共享组件 `StatusDot`、`StateChip`、`Callout` 与 `DangerButton` 渲染。所有圆形圆点与胶囊都显式声明
`corner-shape: round`，保证画出来是真正的正圆而不是超椭圆圆角方块。

| 位置 | 平时的状态 | 出故障时 |
|---|---|---|
| 头部卡片的状态行 | **没有需要处理的事项**（Nothing needs your attention），没有圆点 | 事项前有圆点：故障为红点、警告为琥珀点 |
| Store 行或 Store 页的头部 | Store 就绪时什么都不显示；**docker 已停止**（docker is stopped）只是一个词，没有圆点（停机就是停机，不是损坏） | **损坏 · …**（Broken · …）保留红点 |
| 诊断栏 | ***what*：没有发现问题。**（*what*: no problems found.），绿色 | 有问题时为琥珀色，其中有错误时为红色 |
| 机器行或机器页 | **运行中**（Running） / **已停止**（Stopped）都是词 | **需要修复**（Needs repair）、**Docker 未运行**（Docker not running）、**不可用**（Unavailable）保留状态色 |
| **Workspace**（Workspaces）标签页上的 Sandbox 标题 | **就绪**（Ready）带绿点、**正在启动…**（Starting…） | **已停止**（Stopped）、**损坏**（Broken）和 **失败**（Failed）保留状态色 |
| 主页标签页 | 只有名称 | 它的问题（有错误的 Store 及其中的项目、已停止或快满的机器）连同总数列在提示里，读屏器也会读出 |

## 会说明原因的禁用按钮

一个变灰、原因却只存在于读屏器里的按钮是死路，所以 Center 的禁用操作把原因留在手边：
`ExplainedButton`（以及带 `disabledReason` 的菜单项）仍可获得焦点，标为 `aria-disabled` 而不是
`disabled`，悬停或用键盘聚焦时用提示框说明原因。

- **按钮**：Store 页的 **添加项目**（Add project）；机器 Store 标签页的 **移动 Store 到这里**（Move a Store here）/
  **添加 Store**（Add Store）；机器预览的 **添加 Store**；主页的 **新建机器**（New machine）；有任务运行时 Store 预览的
  **压缩**（Compact）。
- **菜单项**：Store 菜单的 **移动到…**（Move to…）、**拉回本机**（Pull to this computer）、**升级**（Upgrade）和
  **压缩**（Compact）；机器菜单的 **移除**（Remove；内置机器、读不出的记录，或仍有操作在运行时）；
  添加菜单里在这里无法运行的项。
- **不给原因、因为一直可按**：**断开连接**（Disconnect）和 Store 菜单的
  **移除**（Remove）在动手前先确认。

只是“要等另一边先动”的按钮会直接说出等谁，比如 **先启动 docker**（Start docker first）。

## 等宽字体

命令、文件路径、提交 ID、版本号和源码使用 DSH 的代码字体（`--ds-font-family-code`），绝不使用正文字体：
它们正是读者要复制的内容。这覆盖[修复](components.md#fix-buttons)或诊断栏节点里的 CLI 命令行、
[设置 LayerFS](entry-points.md#set-up-layerfs) 里的固定版本、[文件标签页](project.md#files)上的路径与 ID、
运行时或提交号徽标，以及[项目对话框](entry-points.md#project-dialog)里的文件夹、存储名称、数据库 URL、登录名和用户输入框。

## 文字对比度

小号弱化文字和链接在两种主题下都通过 WCAG AA（4.5:1）。浅色主题里，弱化标签在所在表面上达到 5.8:1，
链接达到 5.4:1；深色主题共用的链接是 5.99:1，继续使用原来的颜色。分支标签的标签文字会按泳道颜色
选择浅色或深色墨色，所以无论这个分支家族分到什么颜色，标签都读得清。

## 文件视图

项目已保存的文件，只读，显示的是某个分支最新的保存，或某个已保存的 ID。
它出现在[项目页的文件标签页](project.md#files)上，也作为绑定了该项目的会话的
[文件标签页](conversation.md#files)出现，在那里打开会话最近写入的分支。
文件是从 LayerFS 读取的，从不读 Sandbox，所以还没提交的改动不会显示在这里。

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 分支选择器 | 当前显示的分支。`main` 在 **已发布**（Published）下面，其他分支在 **分支**（Branches）下面，各带分支头的短 ID。按使用绑定之前的会话所用的 `dsh.<id>` 分支显示为 **会话 `<id>`**（Session `<id>`）（· **第 `<n>` 次恢复**，restore `<n>`）。内部的 `dsh.project.*` / `dsh.session.*` 分支会被隐藏。 | 选一个分支 → 按它的分支头重新读取文件树和已打开的文件。**加载更多分支**（Load more branches） → 再加载 100 个 | `branch list`、`branch get main` (读取；主机会把分支列表保留几秒) | 列表加载期间，按名称打开的分支会立刻显示它的文件树 |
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
每个分支族有自己的颜色。圆环表示合并，虚线表示发布到 main，空心的分支标签表示从未进入 main 的分支（它保留自己的颜色）。
这棵树出现在[项目页的历史标签页](project.md#history)上，也作为绑定了该项目的会话的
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

Store 在主页 › Store 上显示为一行，按下这一行时显示为它的[预览](#peek)。（旧的 Store 卡片已经没有了；
它的各部分放进了这一行、预览和 Store 页的头部。）机器的 Store 标签页只按名称、项目和大小列出它的 Store，
并通向 Store 页（[Store › 机器 › Store 标签页](store.md#machine--stores-tab)）。

![一个 SQLite Store 的行和预览，带编号](../img/store-card.png)

| # | 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|---|
| 1 | 行 | 图标和名称、**项目**（Projects）、**机器**（Machine，打开它的那台机器）和 **大小**（Size）；PostgreSQL 行改为显示挂接的机器和数据库名（**复制地址**，Copy address） | 按下 → 它的预览；名称 → [Store 页](store.md)；⋯ → [Store 菜单](#store-menu)，第一项是 **打开**（Open） | `GET /api/storage`：`store list`、`project list`、每个 PostgreSQL Store 一次 `store get` (读取) | 预览打开时带底色。迁移、压缩或升级进行时显示任务行（[任务卡片](#job-card)）；机器已停止时旁边有 **启动**（Start）；**损坏 · …**（Broken · …）附修复 |
| 2 | 预览 | 名称、状态标签、机器和种类；**项目**、**大小**、**所在机器**（Lives on）；**详情**（Details：**机器**、**格式**（Format，格式较旧且 LayerFS 能升级时旁边有 **升级**，Upgrade）、**Sandbox**（Sandboxes）、**创建时间**（Created））；它的 **项目**，各带大小 | 按一个项目 → 它的页面；**机器** → 它的页面；**×** 或 **Esc** 关闭 | 项目 `GET /api/stores/:id/projects` (读取，预览打开时) | **大小未知**（Size unknown）；可能过时的大小显示为 **读取于** *时间*（last read *when*） |
| 3 | **添加**（Add） | 在预览的 **项目** 列表旁 | → 这个 Store 的[项目对话框](entry-points.md#project-dialog) | `project init` | — |
| 4 | **添加项目**（Add project） | 预览的主操作 | 同上 | `project init` | Store 未就绪时不可用，并说明原因 |
| 5 | **压缩**（Compact） | 在它旁边 | → **压缩 *store*？**（Compact *store*?，[确认对话框](#confirm-dialog)）→ 一个任务 | `store get`、`store compact` | 有任务运行时不可用，并说明原因 |
| 6 | **打开**（Open） | 在预览底部 | → Store 页 | — | — |

PostgreSQL Store 的预览有 **项目** 和 **机器** 两个数字、它的地址以及这台电脑能否访问它、它的 **项目**
（**+ 添加**）和 **机器**（每台的可达情况和修复，**×** 解除挂接，**+ 挂接**），以及 **检查**（Check）、
**挂接机器**（Attach machine）和 **打开**（Open）（见[主页 › Store](home.md#stores)）。

## Store 菜单

Store 页头部和主页 › Store 每一行上的 ⋯。在行上，它的第一项是 **打开** *store*。
每一项的详细说明见 [Store › Store 菜单](store.md#store-menu)。

![机器上的 Store 的 Store 菜单](../img/store-menu-machine.png)

| 组件 | 适用于 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| **打开**（Open） *store* | 主页 › Store 的一行 | Store 页 | — | |
| **移动到…**（Move to…） | SQLite；在主页行上只有机器上的 Store 才有 | 迁移对话框 → 一个任务 | `store get`，然后 `store move`（机器上的 Store 经由本机运行两次） | 未就绪时，或有任务运行时不可用 |
| **推送到**（Push to） | 本机上的 SQLite，在主页行上 | 推送对话框 → 一个任务 | `store move <s> <m>` | 未就绪时不可用 |
| **拉回本机**（Pull to this computer） | 机器上的 SQLite | **将 *store* 拉回本机？**（Pull *store* to this computer?）→ 一个任务 | `store get`、`store move <s> macos-host` | 未就绪时不可用 |
| **升级**（Upgrade） | 两种都有，前提是运行时支持 `store upgrade` 且格式已过旧 | **升级 *store*？**（Upgrade *store*?）→ 升级卡片 | `store upgrade` | 有任务运行时不可用（**Wait for the running operation to finish**） |
| **压缩**（Compact） | 两种都有，前提是运行时支持 `store compact` | 普通确认 → 一个任务 | `store get`、`store compact` | 未就绪时不可用。提示：**请先启动机器** *m*（Start machine *m* first）、**请先修复机器** *m*（Repair machine *m* first）、**Store 当前未就绪**（The Store is not ready）。如果某个故障 Store 的修复就是压缩，也会在它上面提供 |
| **移除**（Remove，红色） | SQLite | 输入名称确认 | `store remove` | |
| **检查**（Check） | PostgreSQL | 先从这台电脑检查，再从每台挂接的机器检查；标签原地更新 | `store doctor`、`store get` | 运行时显示 **检查中…**（checking…） |
| **编辑连接**（Edit connection） | PostgreSQL | 编辑连接对话框：只发送改动的部分，然后全部重新检查 | `store connect`（密码经标准输入），然后 `store doctor` | |
| **挂接机器**（Attach machine） | PostgreSQL | 挂接选择器 | 每台机器 `store attach --machine` | |
| **断开连接**（Disconnect，红色） | PostgreSQL | 确认（不用输入名称）。数据库本身保留 | `store disconnect` | 这个 Store 的 Sandbox 正在运行时不可用 |

## 任务卡片

一个 Store 任务（推送、拉取、迁移、压缩或升级）的进度。它显示在
Store 页头部下方，以及主页 › Store 某一行的下方（紧凑形式）。

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 进行中 | 圆点、任务正在做什么（**正在推送到** / **正在从…拉回** / **正在迁移到** *m*，Pushing to / Pulling from / Moving to；**正在…上创建** *m*，Creating on；**压缩中** *s*，Compacting）、按完整步骤表计算的 **第 n/N 步**（Step n of N；迁移带前缀 **1/2 拉回 Home ·** 或 **2/2 推送 ·**）及步骤名（检查、拍快照、发送、校验、安装、记录、清理、标记、构建、交换）、**已完成量 / 总量**、与导航栏传输条及主页各行共用口径的单调递增百分比（结束前上限 99%），以及一个进度条。主页 › Store 上的紧凑行将标题 + 百分比与步骤 + 字节数分作两行 | — | 任务自己的调用，它会流式报告进度（`store move`、`store compact`）。卡片跟随 `storage-job` 事件更新 | |
| 结束 | **已推送到** / **已从…拉回** / **已迁移到** / **已在…上创建** / **已压缩** …（Pushed to / Pulled from / Moved to / Created on / Compacted；**· 没有可回收的空间**，· nothing to reclaim；**· 释放** *n*，· freed）。失败时：*种类 位置* **在** *步骤* **时失败**（failed while）、**推送到** *位置* **在** *步骤* **时失败 · Store 留在本机**（拉回半程失败为 **Store 仍留在** *from*；清理阶段失败为 **已移至** *位置* **· 本机上的旧副本未删除**）、**…：正在使用**（… : in use）、**结果未知 · 请检查 Store**（Outcome unknown · inspect the Store），或 **已中断 · 最终结果不可用**（Interrupted · final result unavailable）。拒绝的代码、说明和修复都在提示里 | — | — | 绿色或红色圆点 |
| 操作（仅失败的任务） | 一个按钮：Center 能运行时是[修复](#fix-buttons)，否则是 **打开** *Sandbox*（Open，存放该 Store 的 Sandbox），再否则是 **重试**（Retry；迁移已拉回本机时为 **重试推送**，Retry push） | **重试** 再运行一次同样的任务；**重试推送** 直接从本机推送而不重复拉回。**打开** 去这个 Sandbox 所在的机器，停在它的 **Workspace**（Workspaces）标签页 | 重试会重复任务的调用：推送 `store move`；拉回 `store get` + `store move`；迁移 `store move` ×2（**重试推送** 为 `store move` ×1）；压缩 `store compact` | |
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

手机上，确认对话框是底部面板：整宽，贴在面板底部，头部和操作按钮固定，中间内容滚动，
底部避开主屏幕指示条。每个按钮各占一半宽度，拇指够得着。

用到它的地方：

- 移除 Store（输入名称，`store remove`）。
- PostgreSQL 的 **断开连接…**（Disconnect…，`store disconnect`）。
- **压缩…**（Compact…，普通确认，`store compact`）。
- 项目的 **删除**（Delete，输入名称，`project delete`）。
- 从 [Workspace 标签页](sandbox.md#delete-sandbox)（机器的或项目的）上 Sandbox 标题 ⋯ 里的 **删除 Sandbox…**（Delete Sandbox…）、机器预览或 Store 机器标签页里 Sandbox 行的 ⋯，以及迁移对话框打开的 **删除 Sandbox *name*？**（Delete Sandbox *name*?）：**将会丢失**（Will be lost：每个 Workspace 未提交的改动及其文件数、会被中断的正在执行的命令，或 **没有未提交的改动，不会丢失数据**，No uncommitted changes; nothing will be lost）和 **不受影响**（Not affected：分支上已提交的内容，**释放 *size* 磁盘空间**，Frees *size* of disk space）。只有会丢东西、或读不到改动时才要求输入名称；有命令在运行或被拒绝后显示 **同时卸载 Workspace 并中断正在执行的命令**（Also unmount Workspaces and stop running commands）（`sandbox remove` / `sandbox remove --force`）。
- 每个停止按钮和菜单项打开的 **停止 *machine*？**（Stop *machine*?，普通确认，`machine stop`）。
- 日志的 **重置…**（Reset…，`logs.reset`）。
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
有些地方改得更多：[导航栏](#nav-bar)在 834 和 640 px 处变化；主页的项目列表（手机上变成卡片，页面搜索单独占一行）；
头部卡片（手机上状态行放到它的工具下面）；还有[预览](#peek)，窄于 768 px 时变成整高面板。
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
| **诊断** *m*（Diagnose） | `machine doctor M` | 运行这台机器的诊断；结果显示在[诊断栏](health.md#doctor-bar)里 | `machine doctor` | 无需确认 |
| **移除** *m* **的记录**（Remove *m*'s record） | `machine remove M` | `DELETE /api/machines/:m` | `machine remove` | 需按两次 |
| **压缩** *s*（Compact） | `store compact S` | `POST /api/stores/:s/compact` | `store compact` | 无需确认 |
| **移除** *s* **的记录**（Remove *s*'s record） | `store remove S` | `DELETE /api/stores/:s` | `store remove` | 需按两次 |
| **删除** *b*（Delete） | `sandbox remove B` | `DELETE /api/sandboxes/:b` | `sandbox remove` | 需按两次（**确认：删除** *b*，Confirm: delete *b*） |
| **删除** *p*（Delete） | `project delete S/P` | `DELETE /api/projects/:p` | `project delete` | 需按两次 |
| **设置文件夹**（Set up the folder） | `home init` | op `setup.init` | `home init` | 无需确认 |
| **编辑连接…**（Edit connection…） | `store connect S …` | 打开编辑 *store* 的连接 | `store connect`，然后 `store doctor` | 对话框 |
| **挂接**（Attach） *m* | `store attach S --machine M` | `POST /api/stores/:s/attach` | `store attach` | 无需确认 |
| **运行 n 步修复…**（Run the n-step fix…） | 用 `&&` 连接的多条命令 | 按顺序运行每一步的路由。第一次被拒绝就停止后面的步骤 | 每一步的调用 | 需按两次。会删除数据的修复链会打开输入名称的确认框，并列出每一步 |

如果一台机器自己的记录已损坏，Center 从不建议对它运行 `machine start`。当某条启动、
停止或重启命令指向这样的机器时，按钮会换成这台机器自己的修复。如果修复本身也被拒绝，
就只显示它的拒绝信息，不再给出进一步的修复。

## 机器菜单

[机器面板](machine.md#machines-board)每一行上的 ⋯（**{name} 的更多操作**，More for *name*，指针停在这一行上时显示），
以及机器预览里每台机器上的 ⋯。每个电源操作都有防误触保护：如果这一项刚在你的指针下变了样，
紧接着落下的点击不会生效。机器页的头部有自己的菜单 **机器操作**（Machine actions）：
**诊断**（Diagnose）、**查看机器日志**（View machine log）、**用此构建启动**（Start with this build）、**强制停止**（Force stop）、
**更新设置**（Update settings）和 **移除机器**（Remove machine），电源在头部自己的按钮上（见
[机器 › 机器菜单](machine.md#machine-menu)）。

![机器页自己的菜单：docker 上的机器操作](../img/machine-menu.png)

下面的行菜单有同样的操作，另外加上 **打开** 和电源项：

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| **打开**（Open） | | 打开机器页 | — | |
| **启动 (*name*)**（Start (*name*)） / **停止 (*name*)**（Stop (*name*)） | 与机器当前状态相符的电源操作 | 启动机器（显示启动进度）。**停止** 会先问 **停止 *name*？**（Stop *name*?）（**上面运行中的 Sandbox 会一起停下，正在执行的命令会中断。未提交的改动留在磁盘上，机器再启动后还在。**，Its running Sandboxes stop with it and running commands are interrupted. Uncommitted changes stay on disk and are there when it starts again.）→ **停止**（Stop） | `machine start` / `machine stop` | 有其他电源操作在运行时不可用 |
| **用此构建启动 (*name*)**（Start with this build (*name*)），加上 **停止 (*name*)**（Stop (*name*)） / **停止（关闭虚拟机） (*name*)**（Stop (shut down the VM) (*name*)） | 机器上的 LayerFS 不正常（无响应、版本过旧、无法连接）时，替换上面那一项；它的 worker 运行的 LayerFS 构建和 dsh 的 CLI 不同时，也会显示 **用此构建启动** | **用此构建启动** 运行 LayerFS 建议的修复；如果这次启动会关闭 Sandbox，会先问 **用此构建启动 *name*？**（Start *name* with this build?）。**停止** 停止机器 | `machine get`，然后 `machine stop` 和 `machine start`（或只有 `machine start`）；`machine stop` | 有其他电源操作在运行时不可用 |
| **强制停止**（Force stop，红色） | CLI 的 `machine stop` 支持强制、且机器正在运行或上面有 Sandbox 时出现。ssh 和 Firecracker 机器没有 | **强制停止 *name*？**（Force stop *name*?） → **强制停止**（Force stop） | `machine stop --force` | |
| **更新设置**（Update settings） | 仅 Docker 机器 | **更新 *name* 的设置**（Update *name* settings；Docker 套接字：**自动**，Automatic，或它找到的某个套接字） → **保存**（Save） | `machine update docker --docker <socket>`（留空表示自动） | |
| **移除**（Remove，红色，单独放置） | | **移除 *name* 及其磁盘？**（Remove *name* and its disk?）如果机器上还有 Sandbox 或 Store，会把它们列出来，要求你 **输入 *name* 以确认**（Type *name* to confirm），然后显示 **全部移除**（Remove everything） | 每个 Sandbox 运行 `sandbox remove --force`，每个 Store 运行 `store remove`，然后 `machine remove` | 内置机器：不可用，显示 **内置 · 无法移除**（Built in · can’t be removed），除非 LayerFS 自己给出的修复就是移除记录。记录无法读取时也不可用（**LayerFS 无法读取其记录 · 请先运行诊断**，LayerFS can’t read its record · run diagnostics first），有操作在运行时同样不可用 |

## 预览

一项内容的摘要，显示在盖在页面右侧的面板里。在主页的项目、Store 或机器标签页里按一行，就会打开这一行的预览（Peek）；
下面的页面宽度不变。它打开时宽 480 px；拖动它的左边缘可以加宽（最多只给页面留 160 px）或变窄（最窄 360 px），
也可以聚焦边缘后用 **← →**；双击边缘回到 480 px。这个宽度对所有页面和下次访问都保留。一次只打开一个：
按另一行显示那一行；在主页上切换标签页时它保持打开，仍显示同一项（新标签页不会自己打开预览；按它的一行，
预览就移到那一行），离开主页去某个页面再回来时也一样；再按同一行、**×** 或 **Esc** 关闭，**↑ ↓** 移到下一行。
窗口窄于 768 px 时，它是盖住页面的整高面板。除了项目的会话和 Store 的项目，它不另外读取，只用行里已读到的内容。

| 部分 | 显示内容 | 操作 → 结果 |
|---|---|---|
| 头部 | 图标方块、名称和状态标签，下面一行（它的 Store、机器或地址），**×** | **×** 关闭 |
| 边缘 | 左边缘上的一小段把手（手机上隐藏） | 拖动 → 加宽或变窄；聚焦时 **← →**；双击 → 480 px |
| 详情 | 标签和值的行，每种内容各不相同，只用行里已读到的内容（没有可说的行不显示）：项目的 **Store**、**机器**（Machine）、**更新**（Updated）、**创建时间**（Created）；SQLite Store 的 **机器**、**格式**（Format，较旧且 LayerFS 能升级时旁边有 **升级**，Upgrade）、**Sandbox**（有几个在用）、**创建时间**；PostgreSQL Store 的地址以及这台电脑能否访问它；机器的核心数和内存、**Sandbox 运行方式**（Sandboxes run as）、**镜像**（Image）、**工具**（Tool）、**LayerFS**、**PostgreSQL Sandbox**（PostgreSQL Sandboxes） | 按带链接的值（Store 或机器） → 它的页面 |
| 磁贴 | 一排数字；占比（磁盘、内存）下面有一条细进度条 | — |
| 提示 | 需要你处理的原因，带相应色调：已停止的机器附 **启动**（Start），需要你处理的机器附 **运行诊断**（Run diagnostics），主机检查失败附 **编辑连接**（Edit connection） | 它的那个操作 |
| 列表 | 带计数和添加按钮（**+ 新建**，+ New；**+ 添加**，+ Add；**+ 挂接**，+ Attach；**添加 Store**，Add Store；**新建 Sandbox**，New Sandbox）的列表 | 按一行打开它所指的内容 |
| 操作 | 主操作为实心按钮，其余为描边按钮，最后是 **打开**（Open） | 如其名；**打开** → 该项的页面 |

| 项 | 磁贴 | 列表 | 操作 |
|---|---|---|---|
| 项目 | **提交**（Commits）、**分支**（Branches）、**文件**（Files）、**大小**（Size） | **最新提交**（Latest commit）；**会话**（Sessions，用过它的会话，每个在 DSH 中打开）、**Workspace**（Workspaces，每个打开它所在机器的 Workspace 标签页并选中它） | **新建会话**（New session）、**导出**（Export）、**打开**（Open） |
| SQLite Store | **项目**、**大小**、**所在机器**（Lives on） | **项目**（**+ 添加**） | **添加项目**、**压缩**、**打开** |
| PostgreSQL Store | **项目**、**机器** | **项目**（**+ 添加**）、**机器**（连通状态、它的修复、**×** 解除挂接；**+ 挂接**） | **检查**、**挂接机器**、**打开** |
| 机器 | **内存**、**磁盘**、**Store**、**Sandbox** | **Store**（**添加 Store**）、**Sandbox**（**新建 Sandbox**）以及各自挂载的 Workspace，每行带自己的 ⋯ | **启动** / **停止**、**新建 Sandbox**、**打开** |

## 终端窗格

把一个已挂载的 Workspace 显示为一个窗格：先是它的头部，然后是 **终端**（Terminal）· **更改**（Changes）· **文件**（Files）。
它占据机器的 [Workspace 标签页](sandbox.md#workspaces)、项目的[工作区标签页](project.md#workspaces)和已绑定会话的
[工作区标签页](conversation.md#workspaces)右侧；完整说明见 [Sandbox](sandbox.md#workspaces)。
终端不是实时 shell：每条命令都是一次单独的调用，命令结束后才显示输出。命令运行期间，每 1.5 秒重新读取一次记录。

![终端窗格](../img/sandbox-terminal-pane.png)

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 头部 | 名称、分支标签；有未提交改动时显示 **n 个改动**（n changed） | **n 个改动** → 更改 | `sandbox get` (读取) | |
| **提交**（Commit） | 有改动后出现 | **提交 *name***（Commit *name*），可填写 **提交说明**（Commit message，可选） → **提交**（Commit）；头部会报告 **已提交 *id***（Committed *id*）或 **没有可提交的更改**（Nothing to commit） | `workspace commit [--message]` | Sandbox 无法连接时不可用 |
| ⋯ | **复制路径**（Copy path）、**在机器页打开**（Open on machine page，机器自己的页面上没有）、**卸载…**（Unmount…） | **复制路径** 复制挂载目录；**卸载…** 在 Workspace 干净且是你挂载的时立即卸载，否则先询问（[Sandbox › 卸载对话框](sandbox.md#unmount-dialog)） | `workspace unmount [--discard] [--force]` | Sandbox 无法连接时 **卸载…** 不可用 |
| **终端** · **更改** · **文件**（Terminal · Changes · Files） | 窗格的三个视图（[更改](sandbox.md#changes)、[文件](sandbox.md#files)） | 切换 | — | 每次选中一个 Workspace 时显示终端 |
| 记录 | 每条命令带时间、时长、**退出码 *n***（exit *n*）/ **成功**（ok）/ **已取消**（cancelled）、命令本身和输出，包括智能体和其他客户端在这里运行的命令 | 命令上的 **再次运行**（Run again）；**展开另外 *n* 行输出**（Show *n* more lines of output）；智能体运行过命令后有 **全部**（All）/ **智能体**（Agents）/ **我的**（Mine） | —（主机的命令日志） | 为空时显示 **运行一条命令，其输出会显示在这里**（Run a command; its output appears here） |
| 提示符 | *folder* **$** **输入命令**（Type a command），带 **键盘快捷键**（Keyboard shortcuts，?） | Enter 运行这一行；Shift+Enter 换行；↑/↓ 翻之前的命令；Ctrl+R 搜索它们；Tab 补全路径；Ctrl+C 取消正在运行的命令或清空这一行；Ctrl+L 清屏 | `workspace exec`（一次一条命令）；Ctrl+C：`workspace cancel --exec <id>` | **无法连接此 Sandbox，命令无法运行。**（The Sandbox can't be reached, so commands can't run.） |
| 状态行 | **空闲**（Idle）或正在运行的命令、Workspace 正在占用时的 **CPU** 和 **内存**（Memory），以及它的挂载目录（`workspaces/<name>`） | — | `sandbox get` (读取) | 由其他客户端启动的命令，悬停时显示 **由其他客户端启动，只能在启动它的地方取消。**（Started by another client. It can be cancelled only where it was started.） |

## 日志窗格

机器的日志（它的 ⋯ 里的 **查看机器日志**，View machine log，[机器 › 机器日志](machine.md#machine-log)）
和主机的 **日志**（Logs）标签页（它的 Workspace 的 daemon 日志，[机器 › 主机](machine.md#host-machine)）。
日志一次只发一个读取请求，而且只在它显示、窗口可见时读取：每 2 秒一次，没有新内容时逐渐放慢到每 10 秒一次。

![机器的日志](../img/machine-log.png)

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| **在已加载的行中查找**（Find in loaded lines） | 高亮匹配项，***n* / *m*** | Enter / Shift+Enter 或 ↑/↓ 在匹配项之间跳转。Esc 清空 | — | **无匹配**（No match） |
| 状态 | **正在跟随 · 已加载 *n* 行**（Following · *n* lines loaded）、**未在读取**（Not reading）、**正在显示更早的行**（Showing earlier lines）、**已停止读取**（Stopped reading） | — | — | |
| **换行**（Wrap） | | 切换自动换行（会被记住） | — | |
| **复制**（Copy） | | 复制选中的内容，或所有已加载的行 | — | |
| **重新读取**（Read again） | | 立即读取 | `machine log` / `sandbox log host` (读取) | |
| 日志行 | 最新的在最下面。你停在底部时会跟随新行；否则显示 **↓ *n* 行新内容**（↓ *n* new lines） | 顶部的 **更早的行**（Earlier lines）会继续往前读 | `machine log` / `sandbox log host`，带 `--cursor` / `--limit` (读取) | 没有更早内容时显示 **日志开头**（Start of the log）；**日志为空**（The log is empty）。日志轮转后，会出现一条分隔线：**日志已被替换。新日志从这里开始。**（The log was replaced. The new log starts here.） |
| 横幅 | **刚才无法读取日志 · *code***（Could not read the log just now · *code*），带 **重新读取**（Read again）；**机器已停止，读不到它的日志。之前读取的行保留在下方。**（The machine is stopped, so its log can’t be read. Lines read earlier stay below.）；**正在显示更早的行**（Showing earlier lines），带 **回到最新**（Back to latest） | 如按钮所示 | `machine log` / `sandbox log host` (读取) | 读取失败不会清空窗格。日志不受支持，或它的机器已消失时，读取会彻底停止 |
