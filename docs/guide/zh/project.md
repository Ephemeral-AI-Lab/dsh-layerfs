<!-- source: eba808e1e1dd -->
# 项目

> **位置：** `LayerFS › 主页 › Store › <store> › <project>` · **打开方式：** 主页 › 项目或某个 Store 的项目标签页中的项目名、跳转到、Store 卡片 · **源码：** 见文末

一个 LayerFS 项目：它在每个分支上保存的文件、把所有分支的历史画成的一棵树、此刻挂载它的
Workspace（以及在里面运行过什么）、用过它的会话，还有它在 Store 里占了多少字节。想看项目里
有什么、追踪它怎么变过来的、在它的某个 Workspace 里干活，或者在它上面开始一个会话，就来这里。

![项目页（带编号）](../img/project-overview.png)

| # | 组件 | 说明 | LayerFS 调用 |
|---|---|---|---|
| 1 | 导航栏 | [组件 › 导航栏](components.md#nav-bar)：路径 `主页 › Store › <store> › <project>`、**跳转到**（Jump to）、**添加**（Add） | — |
| 2 | 标签栏 | **文件**（Files）· **历史**（History）· **工作区**（Workspaces）· **会话**（Sessions）· **统计**（Stats）；页面默认打开文件 | — |
| 3 | 项目行 | Store 的标记和名称（是个按钮：打开该 Store，提示 **打开 `<store>`**（Open `<store>`））、main 上文件的大小（提示 *main 上文件的原始大小*（Raw size of the files on main）；还没数完时带 `+`），以及 **`<n>` 次提交**（`<n>` commits）（**1 次提交**（1 commit）、**没有提交**（No commits）） | 和统计标签页读的是同一个计数（`project stats`、`commit list`；读取） |
| 4 | **新建会话**（New session） | 一个普通的 DSH 会话，草稿里写着这个项目的名字（[会话](#sessions)） | — |
| 5 | **刷新项目**（Refresh project） | 在后台重新读取当前标签页和项目行，屏幕上的内容保持不变 | 当前标签页的读取 |
| 6 | **⋯**（`<project> actions`） | 项目菜单：**删除项目**（Delete project）（[菜单](../img/project-menu.png)） | — |
| 7 | 标签页内容 | 当前选中的标签页；文件、历史和工作区会占满整页 | — |

## 布局

页面没有头部卡片：项目名就是导航栏的最后一级。下面是一条标签栏，左边是五个标签，右边是
项目行和页面的操作（**新建会话**（New session）、**刷新项目**（Refresh project）、**⋯**）；在手机上，
标签可以左右滑动，项目行和操作挪到下一行。下方是选中的标签页。文件和历史是共用的文件视图，和
绑定到这个项目的会话里的对应标签页是同一套（见[组件 › 文件视图](components.md#file-views)和[历史
视图](components.md#history-views)）；这一页会把它们讲完整。工作区和对话的[工作区标签
页](conversation.md#workspaces)是同一个列表和面板，只是范围换成了整个项目，不管是谁挂载的。

![手机上的项目页：标签栏可以横向滑动，项目行挪到下一行](../img/project-phone.png)

页面不记住上次的标签：再次打开总是从文件开始。只要 DSH 还开着，历史标签页会按项目记住缩放、
选中项和上次读取的结果，所以回到这里时会立刻画出上次的树，再在后台重新读取。只要有提交进入
这个项目（来自某个 Workspace、某个会话或其他客户端），项目行就会自己刷新。

## 文件

![文件标签页（带编号）](../img/project-files.png)

项目保存下来的文件，只读，显示某个分支最新一次保存时的状态（或者你从历史里打开的某个已保存
版本）。文件从 LayerFS 读取，从不从 Workspace 读取：智能体还没提交的内容不会出现在这里。

| # | 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|---|
| 1 | 分支选择器（[展开](../img/project-branch-picker.png)） | 当前显示的分支；`main` 在 **已发布**（Published）下，其余在 **分支**（Branches）下，每个都带分支头的 id | 选一个分支 → 文件树从该分支的头重新开始，已打开的文件停止原来的读取，在新位置重新打开 | `branch list`、`branch get main` (读取；分支列表在主机上缓存几秒) | 智能体的任务分支显示为它的名字；按使用绑定之前的会话所用的 `dsh.<id>` 分支显示为 **会话 `<id>`**（Session `<id>`）；插件自己记账用的分支（`dsh.project.*`、`dsh.session.*`）永远不列出 |
| | | | **加载更多分支**（Load more branches）（超过 100 个分支时出现在选择器下方）→ 下一页加入选择器 | `branch list` (读取) | |
| 2 | 已保存行 | **已保存 `<id>`**（Saved `<id>`）（提示 *最新保存的版本*（Latest saved version））：文件树和文件读取时所用的确切已保存版本 | **查看最新版本**（Show latest）（在 **在此提交中打开**（Open at this commit）之后出现）→ 回到分支头 | —（视图状态） | |
| 3 | **在已展开的文件夹中查找**（Find in opened folders） | 对已经读到的条目做筛选 | 输入 → 只留下匹配的行；**Escape** 清空 | —（只筛选屏幕上已有的内容，不会为此读取文件夹） | **已展开的文件夹中没有匹配的文件。**（No file in the opened folders matches.） |
| 4 | 文件夹树 | 先文件夹后文件，按名称排序；文件夹在你展开时才读取 | 点文件夹 → 展开（读取一次后缓存）；点文件 → 以标签页打开 | 在该已保存版本上 `file list` (读取；每页 1000 条) | **读取中**（Reading）、**空文件夹**（Empty folder）、**无法读取此文件夹**（This folder could not be read）；**显示更多条目**（Show more entries）读取下一页。键盘：方向键、Home/End、输入跳转、Enter |
| 5 | 已打开的文件 | 每个打开的文件一个标签；第一次访问时会自动打开 README | 点标签 → 显示该文件；**×**（`Close <path>`）→ 关闭 | — | 一个都没打开时，标签条里显示 **只读文件**（Read-only files），下方显示 **从文件树中打开文件**（Open a file from the tree） |
| 6 | **代码 · 逐行追溯 · 历史**（Code · Blame · History） | 文件的查看方式；切换文件时保持不变 | 切换 → 用该方式查看同一个文件（见下文） | 见各视图 | |
| 7 | 代码 | 带行号和语法高亮的文件，上方是它的语言和路径（DSH 的代码块：**自动换行**（Wrap lines）、**复制**（Copy）） | **显示更多行**（Show more lines）→ 接下来的 1000 行 | `file stat`、`file read` (读取；每个窗口 1000 行) | **显示第 1–N 行。**（Showing lines 1–N.）、**二进制文件 · `<size>`**（Binary file · `<size>`）、**所选的已保存版本中不存在此路径。**（This path is absent at the selected saved version.）、**一行过长，已被截断。**（A long line was clipped.） |

**逐行追溯**（Blame）显示每一行最后是谁写的：

![逐行追溯视图](../img/project-blame.png)

由同一个已保存版本写下的行归为一组，组上只标一次该版本的说明、id、作者（保存它的会话或子智能体，
用它的标题显示）和时间；屏幕上最新的版本带一条彩色边，在其他分支上保存的版本会标
**来自 `<branch>`**（from `<branch>`）。选中一组会切换到 **历史**（History），并选中那个版本
（`See what <id> changed in this file`）。**显示更多行**（Show more lines）读取接下来的 1000 行；
读取期间显示 **正在读取每行的来源**（Reading who wrote each line）。LayerFS 只能算出一部分的追溯
结果会标 **部分结果为近似值**（Part of this answer is approximate）。调用：对同一个窗口执行
`file read` 和 `file blame`，用 `file history` 取各版本的时间，再对每个写入者执行一次
`commit get`，查出它保存在哪个分支上（全部为读取）。

**历史**（History，指文件的历史）列出改动过这个文件的已保存版本：

![文件历史视图（带编号）](../img/project-file-history.png)

| # | 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|---|
| 1 | 版本列表 | 最新的在前：说明（发布显示为 **main 上的 Layer**（Layer on main））、id、作者、保存该版本的分支（不是当前分支时）、时间；**新增**（Added）/ **删除**（Removed）标签 | 点击 → 右侧显示它的改动，标题为 `<from id> → <to id>`：删除的行 `-`，新增的行 `+`，未改动的行原样显示 | `file history` (读取；每页 50 个)，打开 **包含其他分支**（Include other branches）时为 `file history --traversal provenance`，并对每个在别处保存的版本执行一次 `commit get` 查出其分支 (读取) | **正在读取此文件的版本**（Reading versions of this file）；**加载更早的版本**（Load earlier versions）；**查询提前结束，可能缺少更早的版本。**（The search stopped early, so earlier versions may be missing.） |
| 2 | **包含其他分支**（Include other branches） | 打开后：也列出分叉之前保存的版本，以及从其他分支合并进来的版本 | 切换 → 重新读取列表 | 带或不带来源信息的 `file history` (读取) | **此文件没有已保存的版本**（No saved versions of this file） |
| 3 | **对比：…**（Compare with: …） | 差异的左侧，默认是 **上一版本**（Previous version） | 选列表里的另一个版本 → 显示这两个版本之间的差异 | `commit diff --path --with patch` (读取) | **此版本添加了该文件。**（This version added the file.）、**内容没有变化**（No content changes）、**仅元数据有变化**（Only metadata changed）、**二进制比较 · …**（Binary comparison · …） |

## 历史

![历史标签页（带编号）](../img/project-history.png)

项目全部的保存历史，画成一棵树：main 的 Layer 用强调色排在最下面，其他每个分支各占上方的一条
泳道，每个检查点按保存顺序是一片叶子。它回答的是：“这个项目上发生了什么，在哪个分支上，
哪些进了 main”。

| # | 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|---|
| 1 | 历史树 | 时间轴（`#n · time`）、main 的 Layer（`L1`、`L2`…）、分支泳道（main 和选中的分支用强调色，其他每一族分支用六种柔和颜色之一）、叶子（检查点）、圆环（合并）、虚线（发布到 main）、空心分支标签（从未进入 main） | 悬停 → 提示（分支、`#n`、时间、id、说明）；点叶子或 Layer → 选中并打开详情；拖动 → 平移；滚动 → 缩放；方向键沿选中的分支移动，**+** **−** **0** 缩放 | `branch list`，然后每个分支 `commit list` (读取，见下文) | 选中的分支及其祖先保持高亮，其余变暗 |
| 2 | 分支名标签 | 分支名，位于该分支最新一次保存处 | 点击 → 打开该分支：选中最新一次保存（空分支则经由其分叉点）；如果 **与…对比**（Compare with）正在等待，则以该分支最新保存完成选择 | 尚未读取时 `commit list` (读取) | |
| 3 | 缩放控件（`Zoom history`） | **缩小**（Zoom out）、`<n> in view`、**放大**（Zoom in）、**完整历史**（Whole run） | 只缩放时间轴（泳道高度不变）；**完整历史**（Whole run）把全部内容放进视图 | —（视图状态） | |
| 4 | **对比**（Compare） | 对比两个版本 | → [对比版本](#modals-opened-here)，左侧为 main，右侧为选中的版本（或另一个分支） | `commit diff` (读取) | 没有分支时禁用 |
| 5 | 分支（`<n> Branches, main included`） | 分支标记旁的分支数量 | → 分支查找器（见下文） | — | 还有未读的页时显示 `<n>+` |
| 6 | **刷新**（Refresh） | | 重新读取分支列表，以及每个分支头有变化的分支 | `branch list`、`commit list` (读取) | 读取进行时显示转圈 |
| 7 | 图例（`History legend`） | **`<b>` 个分支 · `<c>` 个检查点 · `<l>` 个 Layer**（`<b>` Branches · `<c>` checkpoints · `<l>` Layers，只有一个时用单数），然后是 **main 上的 Layer**（Layer on main）、**检查点**（Checkpoint）、**合并**（Merge）、**发布**（Publish）、**未进入 main**（Never reached main） | — | — | 加载时：**正在加载检查点 · 已加载 `<n>` 个**（Loading checkpoints · `<n>` so far）或 **正在加载检查点 · `<n>` / `<total>`**（Loading checkpoints · `<n>` of `<total>`） |

**加载方式。** 树是渐进画出来的，最有用的先画，刷新时也不会清空：

![第一次打开时的历史：一边加载一边绘制](../img/project-history-loading.png)

1. 读取分支列表时显示 **正在读取历史**（Reading history）（`branch list`，每页 100 个）。
2. 泳道直接由分支列表画出；先读 main 和当前打开分支的第一页提交，其他分支每次四个
   （`commit list`，每页 20 个）。分支头没变的分支保留已经读到的页。
3. 随后在后台把每个分支一直读到它的分叉点，一次一个分支，而且只在页面可见时进行
   （`commit list`，大页）。树会等这一步完成（最多 8 秒），然后从左到右整体展开；期间计数显示
   **正在加载检查点 · 已加载 `<n>` 个**（Loading checkpoints · `<n>` so far），**停止**（Stop）
   会让读取停在当前位置。
4. 超过 20,000 个检查点后，后台读取会自己停下；**全部加载**（Load all）（提示：
   *检查点在后台加载，最新的在前。“全部加载”会读取每个分支的其余检查点。*）读取剩下的部分。
   读取暂停时，会读取每个旁支的总数，这样图例能显示 **已加载 `<n>` / `<total>` 个检查点**
   （`<n>` of `<total>` checkpoints loaded）。

主机会缓存在某个具名提交上读到的每一页（这些页永远不会变），以及每个分支在每个分支头下的计数，
所以刷新只读取新增的部分。

![放大后的树](../img/project-history-zoomed.png)

放大后，每个检查点都是它所在分支线上的一片叶子；时间轴给每一步都标上了序号。

**提交详情。** 选中叶子、Layer 或分支标签，会在右侧打开一张卡片；选中分支的泳道变成强调色：

![提交详情（带编号）](../img/project-commit.png)

| # | 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|---|
| 1 | 详情卡片（`Commit details`） | **检查点**（Checkpoint）、**main 上的 Layer**（Layer on main）、**合并**（Merge）或 **分支头**（Branch head）；说明；**分支**（Branch）、**ID**（可复制；还没有任何保存的分支显示 **派生自**（Forked from））、**作者**（Author，会话或子智能体用它的标题显示，否则显示调用方）、**时间**（When）；**未进入 main**（Never reached main）；适用时还有 **基底 Layer**（Base layer）、**来源分支**（Source branch）、**来源提交**（Source commit）、**合并父提交**（Merge parent） | **×**（**关闭提交详情**（Close commit details））或 **Escape** → 关闭 | `commit get` (读取) | **未加载更早的父提交：`<id>`**（Earlier parent is not loaded: `<id>`） |
| 2 | **更改的路径**（Changed paths） | 每个路径及其 **新增**（Added）、**删除**（Removed）或 **修改**（Modified） | 点路径 → 文件标签页在这个提交上打开该文件 | 与父提交做 `commit diff`，只取路径 (读取；每页 100 个) | **正在读取更改的路径**（Reading changed paths）、**这个提交没有更改任何路径。**（This commit changed no paths.）、**初始导入。**（Initial import.）、**加载更多更改**（Load more changes） |
| 3 | **查看差异**（View diff） | | → [`<id>` 中的更改](#modals-opened-here) | 每个路径 `commit diff --path --with patch` (读取) | |
| 4 | **与…对比**（Compare with） | | 一条提示栏显示 **在图中选择另一个版本或分支，与 `<id>` 对比。**（Select another version or a Branch in the graph to compare with `<id>`.）；在树里点一片叶子或一个 Layer，或点一个分支名标签（取其最新保存）→ [对比版本](#modals-opened-here)；**取消**（Cancel）结束选择 | 选好第二个版本之前为 — | |
| 5 | **导出 `<branch>` 最新**（Export latest `<branch>`，在分支头上）或 **导出此版本**（Export this version） | 把该版本的文件复制到这台电脑上的一个新文件夹 | 按下 → 卡片显示导出表单：**文件夹**（Folder）（**选择**（Choose），或输入绝对路径）、**导出**（Export）；然后显示进度（**正在读取版本**（Reading the version）、**复制文件**（Copying files）`<done> / <total>`、**完成中**（Finishing）），带 **停止**（Stop），最后显示 **已导出 · `<n>` 个文件 · `<size>`**（Exported · `<n>` files · `<size>`） | 先用 `project stats` 取大小，再 `project export --branch --at` (读取；只写入新文件夹) | **已停止，没有留下文件**（Stopped. No files were left behind.）；**即将完成，已无法停止**（Almost done, so it can no longer be stopped.） |

![与…对比，等待选择第二个版本](../img/project-compare-pick.png)

**分支查找器。** 点分支按钮会打开一个可以搜索所有分支的面板：

![分支查找器](../img/project-branch-finder.png)

在 **查找分支**（Find a branch）里输入文字来筛选；点一个分支即可在树里打开它（选中其最新一次
保存）。有其他分支从它分叉出去的分支会显示一个箭头和子分支数量：点它可以折叠这一族分支
（`Collapse the <name> family`：它的后代从树里移除，选中分支自己那条线除外），再点一次展开。
**加载更多分支**（Load more branches）读取下一批 100 个。折叠只是视图状态（没有调用）；打开一个
还没读过的分支会读取它的第一页（`commit list`）。

## 工作区

![工作区标签页（带编号）](../img/project-workspaces.png)

此刻有什么挂载着这个项目，以及在那里运行过什么：相当于把对话的[工作区标签
页](conversation.md#workspaces)扩展到整个项目。左边是每个挂载它的位置：**本机**（This computer，
直接挂在主机上）和每个 Sandbox，下面列着这个项目的 Workspace；右边是选中的 Workspace，用的是
机器的[工作区标签页](machine.md#workspaces)里的同一个面板（见 [Sandbox](sandbox.md#workspaces)）：
它的终端里有每个对话（及其子智能体）和其他客户端在那里运行过的命令，还有它的更改和文件。
没有回放。

| # | 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|---|
| 1 | Workspace 列表（**工作区**（Workspaces）*n*） | 有多少个 Workspace 挂载着这个项目；有两个或以上时显示 **单个**（Single）/ **分屏**（Split）（提示 *并排显示最多 4 个 Workspace：在列表中选择*（Show up to 4 Workspaces side by side: choose them in the list）） | **分屏**（Split）→ 在列表里选最多四个 Workspace，每个占一个面板 | `sandbox list --project` (读取)，然后每个 Sandbox `sandbox get` (读取，由主机缓存) | **当前没有挂载 `<project>`**（Nothing mounts `<project>` now），附 **挂载 Workspace**（Mount a Workspace） |
| 2 | **+**（`Mount a Workspace`） | 挂载这个项目的一个 Workspace | → [挂载 Workspace](#modals-opened-here) | 新 Sandbox 用 `sandbox create`；`workspace mount` (写入) | |
| 3 | 位置 | **本机**（This computer）或一个 Sandbox：Sandbox 的方块图标和状态圆点、名称、灰色的所在机器（属于某个会话的 Sandbox 用它所在对话的标题显示，并带一个小 **会话**（Session）标签：*这个 Sandbox 属于一个对话，对话关闭时会被移除。*）、**就绪**（Ready）或机器页的状态词（**已丢失**（Lost）、**已损坏**（Broken）…）；它的 **⋯**（`More for <sandbox>`，悬停时出现）里有 **删除 Sandbox…**（Delete Sandbox…） | **删除 Sandbox…**（Delete Sandbox…）→ [删除 Sandbox 对话框](sandbox.md#delete-sandbox) **删除 Sandbox `<name>`？**（Delete Sandbox `<name>`?）→ 删除，重新读取列表 | 删除：`sandbox remove` | Sandbox 正在移除或已不存在时 **⋯** 不可用 |
| | Workspace 行 | 名称、挂载后分支有了新提交时显示 **↗**，以及用琥珀色数字表示的未提交改动数 | 点击 → 在右侧打开；悬停 → 它的卡片（分支、提交、改动、何时由谁挂载、谁运行过命令） | 改动数还不知道时：`workspace status` (读取，在后台) | **当前未挂载**（Not mounted now） |
| 4 | Workspace 面板 | 名称、分支（按使用绑定之前的会话分支用它所在对话的标题显示）和它所基于的提交；有更改后显示 **提交**（Commit）（提示 *把 `<n>` 个改动的文件提交到分支*（Commit `<n>` changed files to the Branch）） | **提交**（Commit）→ 提交对话框 | `workspace commit` (写入) | 提交不可用时提示 *无法连接此 Sandbox，无法提交。*（The Sandbox can’t be reached, so nothing can be committed.） |
| 5 | **⋯**（`More for <workspace>`，[菜单](../img/project-workspace-menu.png)） | **复制路径**（Copy path）、**在机器页打开**（Open on machine page）、**卸载…**（Unmount…） | **卸载…**（Unmount…）→ **卸载 `<name>`？**（Unmount `<name>`?），列出会丢失什么（未提交的更改、等待中的合并、正在运行的命令、其他用户的挂载），然后 **卸载**（Unmount）或 **丢弃并卸载**（Discard and unmount） | `workspace unmount` (写入) | |
| 6 | **终端** · **更改** · **文件**（Terminal · Changes · Files） | 挂载以来在那里运行过的命令，最早的在前（每条是谁运行的：某个对话、**你**（You）、**其他客户端**（Other clients）），有智能体运行过命令后带 **全部**（All）/ **智能体**（Agents）/ **我的**（Mine）；未提交的更改（带数量）；Workspace 的文件 | 点标签 → 切到该视图；命令上有 **Run again** 和 **复制**（Copy） | `logs.project`（插件的调用日志，仅主机）；`workspace status`、`workspace changes` (读取) | **未保留此调用的输出。**（Output not kept for this call.）、**无输出。**（No output.） |
| 7 | 命令框 | Workspace 文件夹和提示符；下方显示 **空闲**（Idle）或正在运行的命令，右侧是 Workspace 的路径 | 输入命令并按 Enter → 在 Workspace 文件夹里运行；**键盘快捷键**（Keyboard shortcuts）显示按键 | `workspace exec` (写入) | |

调用比显示的最新 500 条多时，会有一行说明：**此项目及其 Sandbox 最近的 `<n>` 次调用；更早的调用见
日志页**（The newest `<n>` calls on this project and its sandboxes; older ones are on the Logs page）；
主机较旧时显示 **重启 DeepSeek Harness 后即可在这里查看此项目的调用。**（Restart DeepSeek Harness
to see this project’s calls here.）

在 **刷新项目**（Refresh project）、删除 Sandbox 之后、页面可见时每 15 秒，以及有新调用创建、删除、
挂载或卸载内容时，列表会重新读取。有新日志行且页面可见时，调用最多每 3 秒重新读取一次。

## 会话

![会话标签页（带编号）](../img/project-sessions.png)

自己的 LayerFS 调用用过这个项目的会话：一个会话的智能体（或它的某个子智能体）在这个项目上发起了
一次 LayerFS 没有拒绝的调用后，它就会列在这里。在消息里提到项目名不会让会话出现在这里。主页上
这个项目那一行的 **活动**（Activity）数的是同样的会话，按下它会打开这个页面。

| # | 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|---|
| 1 | **新建会话**（New session）（页面头部） | | 按下 → 打开一个普通的 DSH 会话，草稿为 *处理 LayerFS 项目 `<store>/<project>`：*（Work on LayerFS project `<store>/<project>`:）；在你发送、且智能体自己的调用用到这个项目之前，什么都不会发出，也不会绑定（[入口 › 从项目新建会话](entry-points.md#new-session-from-a-project)） | —（没有 LayerFS 调用） | Store 打不开时不可用（**此 Store 无法打开，暂不能使用会话**（Sessions are unavailable while this Store cannot open）） |
| 2 | **会话**（Sessions）*n* · **新建会话**（New session） | 数量，以及同一个 **新建会话**（New session）（有会话后才显示） | 同上 | — | |
| 3 | 会话行 | **会话**（Session，标题；没有标题时为 **未命名会话**（Untitled session））；**状态**（State）：DSH 正在里面运行一轮时为 **活动中**（Active），否则为 **空闲**（Idle）、**已中断**（Interrupted）或 **在 Store 中**（In Store）；**分支**（Branch）：它在这个项目里最近写入的分支（提示 *此会话最近在此项目中写入的分支*（The Branch this session last wrote in this project）；只读使用时为 **—**）；**最近调用**（Latest call，提示 *此会话最近一次在此项目上调用 LayerFS 的时间*（When this session last called LayerFS on this project））。正在运行的会话在前，然后按最近调用排列，最新的在前 | 按下一行 → 在 DSH 里打开这个对话 | `sessions.list {project}`（绑定表，没有 LayerFS 调用）；`sessions.open`（日志在这里时没有调用） | **已中断**（Interrupted）的提示是它的错误 |

为空时：**还没有会话用过此项目**（No session has used this project yet）· *会话自己的 LayerFS 调用用到此项目后，就会列在这里。*（A session is listed here once its own LayerFS call uses this project.），附 **新建会话**（New session）。读取失败时：**无法读取会话**（Could not read the sessions），附 **重试**（Retry）。

列在这里的会话可能也用过别的项目；删除它（DSH 的删除）会把它从这个列表里去掉，项目和它的分支都保留。
项目被删除，或者它的名字被一个新项目重新使用时，新项目不会列出旧项目的任何会话。

## 统计

![统计标签页](../img/project-stats.png)

这个项目在它的 Store 里占了多少字节，按每次保存自身的计数统计。

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 漏斗（无标题） | **已保存快照**（Saved snapshots，每次保存的完整树，未处理）→ **新增唯一内容**（New unique，首次在这里写入的内容）→ **打包后**（Packed，含元数据包），以及两者之间的 **去重**（dedupe）和 **压缩**（compression）比例 | — | （由下面的计数得出） | 没有任何去重时显示 **没有重复内容**（no repeated content） |
| **在 `<store>` 打包数据中的占比**（Share of `<store>`’s packed data） | Store 的打包总量、一条表示这个项目占比的横条，然后是 **`<project>` 的保存 `<bytes>` · `<pct>`%**（`<project>`’s saves `<bytes>` · `<pct>`%）和其余部分（**`<project>` 的 Init 和发布、另 `<n>` 个项目 `<bytes>`**（`<project>`’s Init and publications, `<n>` other projects `<bytes>`）） | **查看 Store 用量**（View Store usage）→ Store 页的用量标签页 | 带统计的 `store get` (读取) | **无法获取该 Store 的总量。**（The Store’s totals are unavailable.） |
| 事实 | **main 最新**（main, latest，字节；提示：文件和目录数）、**保存**（Saves，提示：合并次数、有保存的分支数）、**Init 导入**（Imported by Init，原始大小）、**发布到 main**（Publications to main，提示：原始字节数） | — | `project stats` (读取) | **无法读取 main 的文件树**（main’s tree could not be read） |
| **打包字节随历史增长**（Packed bytes over history） | 一条从 **首次保存**（first save）到现在的折线，**`<n>` 次保存后 `<bytes>`**（`<bytes>` after `<n>` saves） | — | — | **此项目的分支上还没有保存。**（No saves on this project’s branches yet.） |
| **每次保存新增**（What each save added） | 最近 30 次保存的柱状图（**保存**（save）或 **合并**（merge）），**平均**（average）、**最大**（largest） | 悬停在柱上 → 它的分支、说明、时间和 **打包 `<bytes>`**（`<bytes>` packed） | — | |
| 页脚 | **按每次保存自身的计数统计 · 更新于 `<ago>`**（Counted from each save’s own counters · updated `<ago>`） | **重新统计**（Recount）→ 重新统计每一次保存 | `branch list`、每个分支 `commit list --detail` (读取) | 统计进行时显示 **统计中**（Counting），上方带进度条：**正在首次统计此项目的保存**（Counting this project’s saves for the first time）（或 **正在统计新的保存**（Counting new saves））、**分支 `<b>`/`<n>` · 已读取 `<s>` 次保存**（Branch `<b>` of `<n>` · `<s>` saves read） |

第一次访问时，主机会统计整个历史，页面每 1.5 秒轮询一次，边统计边画出当前的总数。之后的访问
只统计新增的保存，用的是主机缓存的账本。还没有任何保存的项目显示 **还没有保存**（No saves yet），
以及它的 main、Init、发布和 Store 大小这几项事实：Init 导入的内容属于 Store，不属于某次保存。

## 变体

- **Store 损坏时的文件和历史。** 当项目所在的 Store 损坏时（连接需要修改的 PostgreSQL Store、
  被损坏的机器阻塞的 Store），这两个标签页不显示读取失败，而是显示 Store 的状态词（例如
  **已损坏 · 连接需要修改**（Broken · connection needs changing）或 **已阻塞 · `<machine>` 已损坏**
  （Blocked · `<machine>` broken））、作为提示的 LayerFS 原句，以及它唯一的修复（见[修复
  按钮](components.md#fix-buttons)）。
- **SQLite 或 PostgreSQL，主机或其他机器。** 页面都一样；读取会发到 Store 所在的地方，所以位于
  已停止机器上的 Store 在机器运行之前读取都会失败（见[待处理提示](components.md#needs-you-notices)）。
- **智能体的分支。** 智能体自己派生并命名任务分支；恢复会派生出 `<branch>.r<n>`。按使用绑定之前的
  会话有名为 `dsh.<id>` 的分支；视图把它们显示为 **会话 `<id>`**（Session `<id>`）（恢复后为
  **会话 `<id>` · 第 `<n>` 次恢复**（Session `<id>` · restore `<n>`））。插件的身份分支和归档分支在
  所有地方都隐藏。在这里干过活的会话还会以标题出现在它们保存的版本的作者里（逐行追溯、文件历史、
  提交详情），也会作为调用方出现在工作区的终端里。
- **对话里的同一套视图。** 已绑定会话的[文件](conversation.md#files)和[历史](conversation.md#history)
  标签页就是这些视图，在这个项目是它选择器里的当前项目时，打开在会话最近写入的分支上；它的
  [工作区](conversation.md#workspaces)标签页只列出它自己的 Workspace。

## 此处打开的对话框

这些对话框的宽度和外边距由 DSH 的外壳决定，里面只有我们的内容。在粗指针上，每个控件都是
44 px 的点击目标，底部避开主屏幕指示条，内容很长时中间的主体在固定的头和底部之间滚动
（见[组件 › 对话框](components.md#dialogs)）。

| 对话框 | 打开方式 | 作用 | LayerFS 调用 | 撤销 |
|---|---|---|---|---|
| [确认对话框](components.md#confirm-dialog) **删除 `<project>`？**（Delete `<project>`?） | **⋯ › 删除项目**（Delete project） | *项目及其全部历史将从其 Store 中删除，且无法撤销。* 输入项目名（**输入 `<project>` 以确认**（Type `<project>` to confirm）），再点 **删除**（Delete）；页面关闭，打开它所在的 Store | `project delete` | 无 |
| **`<id>` 中的更改**（Changes in `<id>`） | 提交详情里的 **查看差异**（View diff） | 左侧是这个提交更改的路径（**`<n>` 个改动**（`<n>` changed）），右侧是选中路径的差异；**在此提交中打开**（Open at this commit）在文件标签页里打开该提交上的这个文件 | `commit get`、`commit diff`（路径）、`commit diff --path --with patch` (读取) | — |
| **对比版本**（Compare versions） | 停靠栏里的 **对比**（Compare），或 **与…对比**（Compare with）后在树上点一个位置 | **起点**（From）和 **终点**（To）各是一个停在某个已保存版本上的分支选择器（`@ <id>`，**查看最新版本**（Show latest）回到分支头）；**交换**（Swap）；**更改的路径**（Changed paths），带 **`<n>` 个文件有变化**（`<n>` files changed）（或 **两侧文件相同**（Both sides have the same files））、选中文件的差异、**在此提交中打开**（Open at this commit）。（**仅看归属变化**（Only owner changes），即内容没变、但行的写入者变了的文件，只有在 LayerFS 能报告跨差异的行归属时才显示；2.0 不支持，所以隐藏） | `/` 下的 `commit diff` (读取；每页 100 个，**加载更多更改**（Load more changes）)，然后每个文件 `commit diff --path --with patch` (读取) | — |
| **挂载 Workspace**（Mount a Workspace） | 工作区标签页上的 **+**，或没有任何挂载时的 **挂载 Workspace**（Mount a Workspace） | 项目固定显示在顶部；**Sandbox**：项目能运行的机器上的 Sandbox（SQLite 是 Store 所在的机器，PostgreSQL 是已连接的机器；不提供属于某个对话的 Sandbox），或 **新建 Sandbox…**（New Sandbox…）；选好一个运行中的 Sandbox 后，接着是挂载表单（选分支，或派生一个新分支）；**取消**（Cancel）、**挂载**（Mount）（未选时不可用，提示 **请先选择运行位置**（Choose where it runs first）） | 新 Sandbox 用 `sandbox create`；`workspace mount` (写入) | Workspace 的 ⋯ 里的 **卸载…**（Unmount…） |
| [删除 Sandbox 对话框](sandbox.md#delete-sandbox) **删除 Sandbox `<name>`？**（Delete Sandbox `<name>`?） | Sandbox 上的 **⋯ › 删除 Sandbox…**（Delete Sandbox…）（工作区标签页） | 和 Store 页、机器页用的是同一个对话框：**将会丢失**（Will be lost）的内容（每个 Workspace 未提交的改动、正在运行的命令）或 **没有未提交的改动，不会丢失数据**（No uncommitted changes; nothing will be lost），**不受影响**（Not affected）的内容（已提交的工作，仍在它们的分支上）和 **释放 *size* 磁盘空间**（Frees *size* of disk space）；只有会丢东西时才要求 **输入 `<name>` 确认**（Type `<name>` to confirm）；有命令在运行时显示 **同时卸载 Workspace 并中断正在执行的命令**（Also unmount Workspaces and stop running commands）；**删除**（Delete） | `sandbox remove`（勾选复选框时加 `--force`） | 无 |
| **卸载 `<name>`？**（Unmount `<name>`?） | Workspace 面板里的 **⋯ › 卸载…**（Unmount…） | 列出会丢失什么，然后 **卸载**（Unmount）（有未提交更改时为 **丢弃并卸载**（Discard and unmount）） | `workspace unmount` | 无 |

![删除项目](../img/project-delete-confirm.png)

![提交中的更改（带编号）](../img/project-diff.png)

![对比版本（带编号）](../img/project-compare.png)

![挂载 Workspace](../img/project-mount.png)

## 状态与信号

- **已保存 `<id>` · 查看最新版本**（Saved `<id>` · Show latest）：你正在看一个较早的已保存版本
  （从历史里打开的）；文件树和文件会停在那里，直到你回到最新。
- 历史里变暗的泳道：不在选中分支的那条线上。空心分支标签：**未进入 main**（Never reached main）。
  分支第一片叶子前的一小段虚线：它更早的检查点还在加载（提示里写着 **更早的检查点仍在加载**
  （Earlier checkpoints are still loading））。派生后还没有任何保存的分支显示
  **开始于 `<branch>` · `<id>`**（Started from `<branch>` · `<id>`），并附 **派生后尚无改动。**
  （No changes since the fork.）
- **正在加载检查点 · …**（Loading checkpoints · …）带 **停止**（Stop）：正在后台读取每个分支；停止会
  暂停，**全部加载**（Load all）会继续。
- 历史顶部带 **重试**（Retry）的红色行：有一个分支读不出来；树的其余部分保留。什么都读不出来时显示
  **无法读取项目历史**（Couldn’t read project history），带 **重试**（Retry）。
- **无法读取 `<what>`**（Could not read `<what>`）带 **重试**（Retry）（或一个修复）：某次读取被拒绝；
  提示里有 LayerFS 的原话和代码。
- Workspace 行或面板上的 **`<n>` 个改动**（`<n>` changed）：有未提交的更改；**等待合并**（Merge waiting）：
  有一次合并等着提交。
- 弱化计数和链接在两种主题下都通过 WCAG AA；分支标签的文字会按泳道颜色选浅色或深色墨色
  （见[组件 › 文字对比度](components.md#text-contrast)）。

## 下一步

- [Store](store.md)：项目所在的 Store（导航栏里的 **<store>** 一级、项目行里的 Store 按钮、
  **查看 Store 用量**（View Store usage））。
- [主页 › 项目](home.md#projects)：这个主目录下的所有项目。
- [机器 › 工作区](machine.md#workspaces)和 [Sandbox](sandbox.md)：某个 Workspace 所在的机器
  （**在机器页打开**（Open on machine page））。
- [入口 › 从项目新建会话](entry-points.md#new-session-from-a-project)：在这个项目上开始一个对话。
- [对话](conversation.md)：用过这个项目的某个会话（会话标签页里的一行）。
- [日志](logs.md)：这些读取执行过的每一次调用，都标有所属会话。

## 源码

- `src/client/storage/ProjectPage.tsx`（页面、标签页、项目行、删除）、
  `ProjectSessions.tsx`、`project-sessions.ts`（会话标签页、新建会话）、
  `ProjectSandboxes.tsx`（工作区标签页）、`ProjectStorage.tsx`（统计）、`StoragePage.tsx`
  （挂载位置）、`ProjectTable.tsx`（打开它的项目行）、`locale.ts`
- `src/client/files/ProjectFiles.tsx`、`BranchPicker.tsx`、`FileTree.tsx`、
  `FileViewer.tsx`、`WindowedText.tsx`、`FileBlame.tsx`、`FileHistory.tsx`、
  `ProjectHistory.tsx`、`HistoryGraph.tsx`、`CommitDiff.tsx`、`BranchCompare.tsx`、
  `api.ts`、`locale.ts`；`src/client/exports/Export.tsx`（提交详情里的导出）
- `src/client/views/SandboxView.tsx`（Workspace 列表）、
  `src/client/machines/WorkspacePane.tsx`、`TerminalPane.tsx`（Workspace 面板）、
  `MountForProject.tsx`（挂载 Workspace）
- `src/host/routes/projects.ts`（`history`、`branches`、`listDir`、`file`、`fileQuery`、
  `sandboxes`、`closeSandbox`、`remove`）、`project-storage.ts`、`project-exports.ts`、
  `src/host/logs/index.ts`（`logs.project`）
- 截图：`tools/guide/shots/project.mjs`
