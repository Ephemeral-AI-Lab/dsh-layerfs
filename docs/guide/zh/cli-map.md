<!-- source: 5a2909a114b3 -->
# 每个操作及其 LayerFS 调用

每一行是你能做的一件事（或者一个视图为了绘制自己所做的一次读取），它调用的主机路由或操作，以及背后的
LayerFS CLI 调用。各页面指南的表格里也写着同样的调用；这里把它们全部列在一处。

- **路由**（Routes）是 dsh-layerfs 的主机路由（`GET /api/…`），通过 `http` 操作提供。**op** 是有名字的主机操作
  （`session.projects`、`sessions.list`、…）。
- **LayerFS 调用**即 `layerfs <family> <call>`。“(读取)”标记视图为了绘制自己所做的读取。↻ 表示之后会重新读取
  存储视图（`project list`、每个 PostgreSQL Store 的 `store get`、`store list`）。`—` 表示没有 LayerFS 调用：结果来自主机内存、
  主机自己的日志，或当前这个浏览器。
- 一格里的多个调用按顺序运行。第一个被拒绝时，后面的都不会运行。
- 想看某次点击实际运行了哪些调用，打开[日志](logs.md)：那里每一行是一次调用，并标注了发起它的会话。
- 由主机代码生成的完整路由表见 [cli-routes.md](../cli-routes.md)。

## 主页、导航栏和入口

页面：[主页](home.md) · [入口](entry-points.md)

| 操作 | 位置 | 主机路由或 op | LayerFS 调用 |
|---|---|---|---|
| 主页绘制 | `LayerFS › 主页` | `GET /api/storage`, `GET /api/projects`, `GET /api/machines` | `project list`, `store list`, 每个 PostgreSQL Store 的 `store get`；`home get`, `machine get`, `machine list`, `sandbox list`, `workspace list --detail` (读取) |
| 主页检查（主机还没有结果时运行一次） | 主页 › 头部卡片 | `POST /api/doctor/runs` `{kind: home}` | `home doctor --detail --full --progress` |
| 头部卡片 **刷新**（Refresh） | 主页 › 头部卡片 | 主页的各项读取和一次诊断运行 | 上面那些读取，然后 `home doctor --detail --full --progress` |
| **设置**（Settings）、**LayerFS 不可用**（LayerFS unavailable） | 主页 › 头部卡片；其他页面在 ⋯ **更多**（More）里 | op `setup.status`, `runtime.status` | `home get`（缺失时再 `home init`）；`--version --json` |
| **日志**（Logs） | 主页 › 头部卡片；其他页面在 ⋯ **更多**（More）里 | — （打开日志） | — |
| 待处理提示的操作（**启动**（Start）、**重试**（Retry）、一条修复） | 主页 › 头部卡片 | 该操作自己的路由 | 该操作自己的调用 |
| 跳转到、面包屑切换、后退、前进、页面搜索 | 导航栏 | — | — |
| **添加 › 新建 Store**（Add › New Store） | 导航栏 | `POST /api/stores` | `store create` |
| **添加 › 连接数据库**（Add › Connect a database） | 导航栏 | `POST /api/stores/postgresql` | `store connect`（密码经标准输入） |
| **添加 › 新建机器**（Add › New machine） | 导航栏 | `POST /api/machines` | `home get`, `machine create` |
| **添加 › 新建 Sandbox**（Add › New Sandbox） | 导航栏 | `POST /api/sandboxes` | `sandbox create`（见下文的新建 Sandbox） |
| 项目行（计数、大小） | `主页 › 项目` | `GET /api/stores/:id/projects`, `GET /api/projects/:key/size` | `branch get`, `project list`, `project stats` (读取) |
| 一行的 **活动**（Activity） | `主页 › 项目` | op `sessions.list {project}`；Workspace 来自 `GET /api/machines` | — （绑定表）；`sandbox list`, `workspace list --detail` (读取) |
| 打开一条会话 | 项目的会话标签页 | op `sessions.open` | 在本地则没有；否则 `branch list`, `project export` |
| **新建会话**（New session） | 项目页的标题栏和会话标签页 | DSH 的 `uiWorkspace.startSession`，带一份草稿（屏幕上没有工作区时用 op `sessions.prepareScratch`） | — （在智能体自己的调用用到项目之前，什么都不发送，也不绑定） |
| **⋯ › 导出**（⋯ › Export） | `主页 › 项目` | `POST /api/project-exports` | `project export`（在某个提交上，导出到这台电脑上的一个文件夹） |
| **⋯ › 删除项目**（⋯ › Delete project） | `主页 › 项目` | `DELETE /api/projects/:key` | `project delete` |
| Store 行；PostgreSQL 行的连通情况 | `主页 › Store` | `GET /api/storage`, `GET /api/stores/:id/stats` | `store get` (读取) |
| 机器表 | `主页 › 机器` | `GET /api/machines`, `GET /api/metrics`, `GET /api/machines/:id/space` | `home get`, `machine get`, `machine list`, `sandbox list`, `store list`；采样器内存；`machine stats` |
| 行内电源 **启动**（Start）、**停止**（Stop）→ **停止 *machine*？**（Stop *machine*?）→ **停止**（Stop） | `主页 › 机器` | `POST /api/machines/:id/stop` / `start` | `machine stop` / `machine start` |
| **诊断此主机**（Diagnose this host） | `主页 › 机器`，标签栏 | `POST /api/doctor/runs` `{kind: home}` | `home doctor --detail --full --progress` |
| LayerFS 侧边栏行 | DSH 侧边栏 | — | — |
| 项目选择器（绘制、切换） | 已绑定会话的标题栏 | op `session.projects` | — （绑定表） |
| 选择器 **打开项目页面**（Open project page） | 已绑定会话的标题栏 | — （打开项目页面） | — |
| 项目对话框：**创建**（Create）/ **导入**（Import） | 项目对话框 | `POST /api/project-sources/check`, `POST /api/stores`, `POST /api/projects`, `POST /api/machines/:id/stores` | `store create`, `project init`, `store move` |
| 项目对话框：PostgreSQL **连接**（Connect） | 项目对话框 | `POST /api/stores/postgresql`，然后 `POST /api/stores/:id/attach` | `store connect`，所选机器未挂接时再 `store attach --machine` |
| 项目对话框的读取 | 项目对话框 | `GET /api/storage`, `GET /api/platforms` | 存储视图；`home get` |
| 设置 LayerFS：**检查**（Check）/ **重新检查**（Check again） | 设置 LayerFS | op `setup.status`, `GET /api/machines?fresh=1` | `home get`；`machine get`, `machine list` (读取) |
| 运行时：**使用**（Use）/ **其他构建…**（Other build…） | 设置 LayerFS › **更改…**（Change…） | op `runtime.save`（只保存 CLI 路径） | `--version --json`, `help --json` |

## Store

页面：[Store](store.md)

| 操作 | 位置 | 主机路由或 op | LayerFS 调用 |
|---|---|---|---|
| 打开 Store 页面 | `LayerFS › 主页 › Store › <store>` | `GET /api/storage` | `project list`, `store list`, 每个 PostgreSQL Store 的 `store get` (读取) |
| 头部的 **大小**（Size）、**历史**（History），用量标签页 | `… › <store>` 头部、`› 用量` | `GET /api/stores/:id/stats` | `store get --with stats` (读取) |
| 头部的位置：打开着的 Workspace | `… › <store>` 头部 | `GET /api/machines` | `sandbox list` (读取) |
| 项目标签页、用量里按项目的保存量 | `… › <store> › 项目`、`› 用量` | `GET /api/stores/:id/projects` | `project list`, `project stats`, `branch get` (读取) |
| 机器（Machine / Machines）标签页：机器和它们的 Sandbox | `… › <store> › 机器` | `GET /api/machines` | `machine list`, `sandbox list` (读取) |
| 机器标签页的 **新建 Sandbox**（New Sandbox） | `… › <store> › 机器` | `POST /api/sandboxes` | `sandbox create` |
| 机器标签页的 **删除 Sandbox…**（Delete Sandbox…） | `… › <store> › 机器` | `DELETE /api/sandboxes/:id[?force=1]` | `sandbox remove` ↻ |
| 活动标签页 | `… › <store> › 活动` | op `logs.list` `{store}` | `home log` (读取；只看 `<store>/` 上的写入) |
| **在日志中查看全部**（All in Logs） | `… › <store> › 活动` | — （打开日志，已筛选） | — |
| **检查完整性**（Check integrity） | `… › <store>` 头部 | `POST /api/doctor/runs` `{kind: store}` | `store doctor --detail --full --progress` |
| **检查连接**（Check connection）/ **⋯ › 检查**（⋯ › Check） | `… › <store>` 头部 | `GET /api/stores/:id/check` | `store doctor`, `store get` |
| **⋯ › 推送到**（⋯ › Push to）→ **推送**（Push） | `主页 › Store` 行的 ⋯（本机上的 SQLite） | `POST /api/stores/:id/push` | `store move <s> <m>`（一个任务） |
| **⋯ › 拉回本机**（⋯ › Pull to this computer） | `… › <store> ⋯` | `POST /api/stores/:id/pull` | `store get`, `store move <s> macos-host` |
| **⋯ › 移动到…**（⋯ › Move to…）→ **迁移**（Move） | `… › <store> ⋯` | `POST /api/stores/:id/move`，从本机出发时用 `/push` | `store get`, `store move`（Store 在某台机器上时经主机两次） |
| **⋯ › 压缩**（⋯ › Compact）→ **压缩**（Compact） | `… › <store> ⋯` | `POST /api/stores/:id/compact` | `store get`, `store compact` |
| **⋯ › 升级**（⋯ › Upgrade）/ **升级**（Upgrade）→ **升级**（Upgrade） | `… › <store> ⋯`、**格式过旧**（Outdated）标签 | `POST /api/stores/:id/upgrade` | `store get`, `store upgrade` |
| 升级卡片的 **取消**（Cancel） | Store 页、它所在机器的 Store 标签页 | `POST /api/storage-jobs/:id/stop` | 无（向正在运行的 `store upgrade` 发送 SIGTERM） |
| 升级卡片的 **检查**（Check） | 升级结果未知或中断之后 | `POST /api/storage-jobs/:id/inspect` | `store get --with format` |
| **⋯ › 移除**（⋯ › Remove）→ **移除**（Remove） | `… › <store> ⋯` | `DELETE /api/stores/:id?confirm=` | `store remove` ↻ |
| **⋯ › 断开连接**（⋯ › Disconnect）（PostgreSQL） | `… › <store> ⋯` | `POST /api/stores/:id/disconnect` | `store disconnect` ↻ |
| **解除挂接**（Detach） | `… › <store> › 机器` | `POST /api/stores/:id/detach` `{machine}` | `store detach --machine` ↻ |
| **⋯ › 编辑连接**（⋯ › Edit connection）→ **保存并检查**（Save and check） | `… › <store>`、行上的失败 | `POST /api/stores/:id/connection` | `store connect`，然后 `store doctor` ↻ |
| **挂接机器**（Attach machine）→ **挂接并检查**（Attach and check） | `… › <store> › 机器`、⋯ | `POST /api/stores/:id/attach` `{machines}` | 每台机器 `store attach --machine` |
| **挂接 Store**（Attach Store）→ **挂接并检查**（Attach and check） | 机器 › Store › PostgreSQL | 每个 Store `POST /api/stores/:id/attach` `{machines: [m]}` | `store attach --machine` |
| 修复行的 **挂接** *机器*（Attach *machine*） | `… › <store>`、项目或会话的拒绝 | `POST /api/stores/:id/attach` `{machines: [m]}` | `store attach --machine` |
| 修复行的 **编辑连接…**（Edit connection…） | `… › <store>`、项目或会话的拒绝 | — （打开编辑连接） | — |
| 失败时的 **启动** / **更新…**（Start / Update…） | 机器行、挂接选择器 | `POST /api/machines/:id/start`；机器页 | `machine start` |
| **添加项目**（Add project）→ **创建项目**（Create project） | `… › <store>` 头部 | `POST /api/projects`, `GET /api/project-inits/:id` | `project init` |
| **新建 Store**（New Store）→ **创建 Store**（Create Store） | `主页 › Store`、导航栏“添加” | `POST /api/stores`（再加 `POST /api/machines/:m/stores`） | `store create` ↻（然后用 `store get`, `store move` 把它放到位） |
| 新建 Store 或推送对话框里的 **启动 <machine>**（Start <machine>） | 对话框 | `POST /api/machines/:id/start` | `machine start` |
| **连接数据库**（Connect a database）→ **连接**（Connect） | `主页 › Store`、导航栏“添加” | `POST /api/stores/postgresql` | `store connect` ↻（从这台电脑的检查就是连接本身） |
| **移动 Store 到这里**（Move a Store here）/ **添加 Store**（Add Store）→ **移动到这里**（Move here） | `机器 › <m> › Store` | `POST /api/machines/:id/stores` | `store get`, `store move`（推送、拉取，或先拉取再推送） |
| 任务 **重试**（Retry）/ **重试推送**（Retry push） | 任务卡片 | `POST /api/storage-jobs/:id/retry`，或再次调用该任务的路由 | 该任务自己的调用 |
| 任务 **关闭**（Dismiss） | 任务卡片 | — | — （当前浏览器） |
| 待处理提示 **启动 <machine>**（Start <machine>） | Store 页面提示、Store 行 | `POST /api/machines/:id/start` | `machine start` |
| 主页 › 存储桶（每个存储桶的文件，列一次） | `主页 › 存储桶` | `GET /api/storage`、`GET /api/buckets/:id/files` | `home get --with tree`, `backup list --bucket --detail` |
| **检查**（Check，存储桶）/ 备份卡片 **检查** | `主页 › 存储桶`、`… › <store>` | `GET /api/buckets/:id/files` | `backup list --bucket --detail` |
| **连接存储桶**（Connect bucket）/ 添加 › **连接存储桶** → **连接存储桶** | `主页 › 存储桶`、导航栏 | `POST /api/buckets` | `backup connect --key-stdin` |
| 存储桶 ⋯ › **断开**（Disconnect）→ **断开** | `主页 › 存储桶` | `DELETE /api/buckets/:id` | `backup disconnect` |
| 备份卡片 **备份**（Back up）/ ⋯ › **立即备份** / 备份对话框 **备份到 <bucket>** | `… › <store>` | `POST /api/stores/:id/backup` | `backup create --progress`（作业） |
| 备份卡片 **恢复**（Restore）→ **恢复** | `… › <store>` | `POST /api/buckets/:id/restore` | `backup restore --progress`（作业） |
| 存储桶页面（从未列出时列一次）/ **检查** | `主页 › 存储桶 › <bucket>`（[bucket.md](bucket.md)） | `GET /api/storage`、`GET /api/buckets/:id/files` | `home get --with tree`, `backup list --bucket --detail` |
| 存储桶页面 **备份** / 行的 ⋯ › **立即备份** | `主页 › 存储桶 › <bucket>` | `POST /api/stores/:id/backup` | `backup create --progress`（作业） |
| 行的 ⋯ › **恢复为…**（Restore as…）/ 两者都保留 › **恢复为新的 Store** → **恢复** | `主页 › 存储桶 › <bucket>`、`… › <store>` | `POST /api/buckets/:id/restore`（`{file, store}`，新名称） | `backup restore --progress`（作业） |
| **两者都保留…** → **备份到新文件** → 备份对话框 | `主页 › 存储桶 › <bucket>`、`… › <store>` | `POST /api/stores/:id/backup`（`--file <new>`） | `backup create --progress`（作业） |

## 项目

页面：[项目](project.md)

| 操作 | 位置 | 主机路由或 op | LayerFS 调用 |
|---|---|---|---|
| 打开项目页面（文件标签页） | `LayerFS › 主页 › Store › <store> › <project>` | `GET /api/projects/:id/branches` | `branch list`, `branch get main` (读取) |
| 项目行（大小、提交数） | 项目标签栏 | `GET /api/projects/:id/storage`, `GET /api/projects/:id/size` | `project get`, `store get`；大小：`project list`, `branch get`, `project stats`（每个 Commit 一次）, `store get` (读取) |
| 会话标签页的行 | `… › <project> › 会话` | op `sessions.list {project}` | — （绑定表） |
| 会话标签页的一行 | `… › 会话` | op `sessions.open` | 在本地则没有；否则 `branch list`, `project export` |
| **新建会话**（New session）（头部、会话标签页） | 项目页面 | DSH 的 `uiWorkspace.startSession`，带一份草稿（屏幕上没有工作区时用 op `sessions.prepareScratch`） | — （在智能体自己的调用用到项目之前，什么都不发送，也不绑定） |
| 打开文件夹 | `… › <project> › 文件` | `GET /api/projects/:id/fs` | `file list` (读取)；只有还不知道已保存的 id 时才 `branch get` |
| 打开文件（代码）、**显示更多行**（Show more lines） | `… › 文件` | `GET /api/projects/:id/file` | `file stat`, `file read` (读取) |
| **逐行追溯**（Blame） | `… › 文件 › 逐行追溯` | `GET /api/projects/:id/file-query?kind=blame`（再加 `kind=revisions`） | `file read`, `file blame`, `file history`，每个尚未命名的所有者一次 `commit get` (读取) |
| 文件 **历史**（History）、**包含其他分支**（Include other branches）、**加载更早的版本**（Load earlier versions） | `… › 文件 › 历史` | `GET /api/projects/:id/file-query?kind=revisions` | `file history`；包含其他分支时还有 `file history --traversal branch`，以及每个保存在别处的版本一次 `commit get` (读取) |
| 某个版本的差异、**对比**（Compare with:） | `… › 文件 › 历史` | `GET /api/projects/:id/file-query?kind=compare` | `commit diff --path --with patch` (读取)；非文本文件还会对两侧各做一次 `file stat --at` (读取) |
| 分支选择器、**加载更多分支**（Load more branches） | `… › 文件` | `GET /api/projects/:id/branches?pos=` | `branch list` (读取) |
| 打开历史标签页、**刷新**（Refresh） | `… › 历史` | `GET /api/projects/:id/history`（先读分支列表，再读各页） | `branch list`, `branch get main`, `commit list` (读取) |
| **全部加载**（Load all）（后台读取） | `… › 历史` | `GET /api/projects/:id/history?branch=&at=&wide=1` | `commit list` (读取) |
| 旁支分支的总数 | `… › 历史` | `GET /api/projects/:id/history?…&count=1` | `commit list` 宽页 (读取；按分支头缓存) |
| **停止**（Stop）、缩放、**完整历史**（Whole run）、折叠一个分支族 | `… › 历史` | — | — （视图状态） |
| 选择叶节点、Layer 或分支标签 | `… › 历史` | `GET /api/projects/:id/history?branch=&commit=` | `commit get`、只取路径的 `commit diff` (读取) |
| **查看差异**（View diff） | `… › 历史 › <id> 中的更改` | `…/history?commit=` + `GET /api/projects/:id/file-query?kind=compare` | `commit get`, `commit diff`, `commit diff --path --with patch` (读取) |
| **对比**（Compare）/ **与…对比**（Compare with…），然后选一个版本或分支标签 | `… › 历史 › 对比版本` | `GET /api/projects/:id/file-query?kind=branch-diff`，然后 `kind=compare` | `commit diff` (读取), `commit diff --path --with patch` (读取) |
| **在此提交中打开**（Open at this commit）/ 点击一个改动的路径 | 历史 → 文件 | 该版本的 `GET /api/projects/:id/fs`, `/file` | `file list`, `file stat`, `file read` (读取) |
| 分支查找器 › **加载更多分支**（Load more branches） | `… › 历史` | `GET /api/projects/:id/history?pos=` | `branch list` (读取) |
| 工作区标签页（列表） | `… › <project> › 工作区` | `GET /api/projects/:id/sandboxes`, `GET /api/sandboxes/:id` | `sandbox list --project`, `workspace list` (读取), `sandbox get` (读取，主机缓存) |
| 工作区标签页（命令记录） | `… › 工作区` | op `logs.project` | — （插件的调用日志） |
| **+** **挂载 Workspace**（Mount a Workspace）→ **挂载**（Mount）/ **分叉并挂载**（Fork and mount） | `… › 工作区` | (`POST /api/sandboxes`), `POST /api/sandboxes/:id/workspaces` | (`sandbox create`), `branch fork`, `workspace mount` |
| 某个位置的 **删除 Sandbox…**（Delete Sandbox…）→ **删除**（Delete） | `… › 工作区`、Sandbox 的 ⋯ | `DELETE /api/sandboxes/:id[?force=1]` | `sandbox remove` |
| Workspace 窗格（终端、更改、文件、提交、卸载） | `… › 工作区` | 同机器的 **Workspace**（Workspaces）标签页（见下文） | 同那里 |
| 统计标签页、**重新统计**（Recount） | `… › <project> › 统计` | `GET /api/projects/:id/storage[?refresh=1]`, `GET /api/projects/:id/stats?branch=main` | `project get` (读取，缓存), `store get`；账本：`branch list`, `commit list`；main 的计数：`branch get`, `project stats`（每个 Commit 一次） (读取) |
| **查看 Store 用量**（View Store usage） | `… › 统计` | — （打开 Store 页面的用量标签页） | — |
| **刷新项目**（Refresh project） | 项目标签栏 | 再次调用当前标签页的路由 | 同该标签页 |
| **⋯ › 删除项目**（⋯ › Delete project）→ **删除**（Delete） | 项目标签栏 | `DELETE /api/projects/:id` | `project delete` |

## 机器和 Sandbox

页面：[机器](machine.md) · [Sandbox](sandbox.md)

| 操作 | 位置 | 主机路由或 op | LayerFS 调用 |
|---|---|---|---|
| 机器页面、机器看板 | `主页 › 机器`, `… › <machine>` | `GET /api/machines` | `home get`, `machine list`, `machine get --with live`, `sandbox list`, `store list` (读取) |
| **重新检查**（Check again）（修复面板） | 机器提示、添加机器 | `GET /api/machines?fresh=1` | 同样的读取，平台信息重新读取 |
| 头部的资源、看板内存 | 机器头部、看板 | `GET /api/metrics` | — （采样器内存；采样器每 15 秒对每台机器运行一次 `machine stats`） |
| 看板磁盘、主机 **用量**（Usage）的磁盘拆分 | 看板、主机概览 | `GET /api/machines/:id/space` | `machine stats --with space` (读取，缓存 1 分钟) |
| 磁盘空间对话框、**刷新**（Refresh） | 头部的磁盘数字、主机的 **空间去向**（Where it goes） | `GET /api/machines/:id/space[?fresh=1]` | `machine stats --with space` (读取) |
| **⋯ › 诊断**（⋯ › Diagnose）、**运行诊断**（Run diagnostics） | 机器 ⋯、主机概览 | `POST /api/doctor/runs` `{kind: machine}` | `machine doctor --detail --full --progress` |
| **启动**（Start） | 机器头部、看板、菜单 | `POST /api/machines/:id/start` | `machine start` |
| **停止**（Stop）→ **停止 *machine*？**（Stop *machine*?）→ **停止**（Stop） | 机器头部、看板、菜单 | `POST /api/machines/:id/stop` | `machine stop` |
| **用此构建启动**（Start with this build）（修复） | 机器 ⋯、看板菜单 | `POST /api/machines/:id/restart` | `machine get`, `machine stop`, `machine start` |
| **用此构建启动**（Start with this build）（机器上是另一个 LayerFS 构建） | `… › <machine> › 镜像` 底部、机器 ⋯ | 先 `POST …/stop` 再 `POST …/start` | `machine stop`, `machine start` |
| **强制停止**（Force stop）→ **强制停止**（Force stop） | 机器 ⋯ | `POST /api/machines/:id/stop` `{force}` | `machine stop --force` |
| **更新设置**（Update settings）→ **保存**（Save） | 机器 ⋯ | `POST /api/machines/:id/update` | `machine update` |
| **查看机器日志**（View machine log） | 机器 ⋯ | `GET /api/machines/:id/log` | `machine log` (读取) |
| **移除机器**（Remove machine）/ **移除**（Remove）→ **移除**（Remove）/ **全部移除**（Remove everything） | 机器 ⋯、看板菜单 | `DELETE /api/sandboxes/:s?force=1` ×n, `DELETE /api/stores/:s` ×n, `DELETE /api/machines/:id` | `sandbox remove --force`, `store remove`, `machine remove` |
| **新建机器**（New machine）→ **创建**（Create） | `主页 › 机器`、添加菜单、主机的机器标签页 | `POST /api/machines` | `home get`, `machine create` |
| **检查当前状态**（Inspect current state） | 添加机器，失败之后 | `GET /api/machines/:id/inspect` | `machine get` (读取) |
| **Workspace**（Workspaces）标签页：Sandbox 和它们的 Workspace | `… › <machine> › Workspace` | `GET /api/machines`, `GET /api/sandboxes/:id` | `sandbox list` (读取)，每个 Sandbox 一次 `sandbox get` (读取，每 15 秒一次，每次变化之后也读) |
| 挂载 Workspace：项目、分支 | 挂载 Workspace 对话框 | `GET /api/projects`, `GET /api/projects/:id/branches` | `project list`, `branch list`, `branch get` (读取) |
| **挂载**（Mount）/ **分叉并挂载**（Fork and mount） | 挂载 Workspace 对话框 | `POST /api/sandboxes/:id/workspaces` | `workspace mount`（新分支：先 `sandbox get`, `branch fork`） |
| 新建 Sandbox：镜像列表、镜像标签页 | 新建 Sandbox 对话框、`… › 镜像` | `GET /api/machines/:id/sandbox-images` | `machine get`, `machine images --with docker`, `sandbox list` (读取) |
| 新建 Sandbox → **创建**（Create）/ **启动并创建**（Start and create） | 新建 Sandbox 对话框 | `POST /api/sandboxes` `{background}` | (`machine start`), `sandbox create <name> --machine <m> [--image] [--workspaces]` |
| **读取 Sandbox**（Read Sandbox） | 新建 Sandbox 对话框，创建结果不确定之后 | `GET /api/sandboxes/:id` | `sandbox get` (读取) |
| **重试**（Retry）一次失败的创建 | 标着 **失败**（Failed）的 Sandbox 标题 | `POST /api/sandboxes` | `sandbox create` |
| **关闭**（Dismiss）一次失败的创建 | 标着 **失败**（Failed）的 Sandbox 标题 | `DELETE /api/sandbox-creates/:id` | — （仅主机） |
| 把镜像复制到机器 | 添加镜像对话框 | `POST /api/machines/:id/load-image` | `machine load-image`（在后台） |
| **关闭**（Dismiss）一次失败的复制 | 添加镜像对话框 | `DELETE /api/image-loads/:id` | — （仅主机） |
| 移除一个镜像 / **移除未使用的**（Remove unused）→ **移除 n 个镜像**（Remove n images） | 镜像行的 ⋯、释放空间对话框 | `POST /api/machines/:id/prune-images` | 每个镜像一次 `machine prune <m> <image>` |
| Sandbox ⋯ **诊断**（Diagnose） | Sandbox 标题的 ⋯ | `POST /api/doctor/runs` `{kind: sandbox}` | `sandbox doctor --detail --full --progress` |
| Sandbox ⋯ **删除**（Delete）→ **删除**（Delete） | Sandbox 标题的 ⋯、Store 的机器标签页 | `GET /api/sandbox-activity?names=<sandbox>`, `GET /api/machines/:id/sandbox-space`，然后 `DELETE /api/sandboxes/:id[?force=1]` | `sandbox get --detail`, `workspace status --detail`, `machine stats --with space` (读取)；`sandbox remove`（勾选 **同时卸载 Workspace 并中断正在执行的命令**（Also unmount Workspaces and stop running commands）时加 `--force`；对话的 Sandbox：`workspace status`, `workspace commit`, `sandbox remove --force`） |
| 运行命令（Enter） | 终端窗格 | `POST /api/workspaces/:ws/commands` | `workspace exec` |
| Ctrl+C | 终端窗格 | `POST /api/workspaces/:ws/cancel` | `workspace cancel --exec` |
| 命令记录 | 终端窗格 | `GET /api/workspaces/:ws/commands` | — （仅主机） |
| 窗格头部：***n* 个改动**（*n* changed）、状态行 | 终端窗格 | `GET /api/workspaces/:ws/status` | `workspace status` (读取) |
| **提交**（Commit）→ **提交**（Commit） | 终端窗格头部 | `POST /api/workspaces/:ws/commit` | `workspace commit` |
| **⋯ › 卸载…**（⋯ › Unmount…）→ **卸载**（Unmount）/ **丢弃并卸载**（Discard and unmount） | 终端窗格 ⋯ | `DELETE /api/workspaces/:ws[?discard=1&force=1]` | `workspace unmount [--discard] [--force]` |
| **更改**（Changes）视图 | 终端窗格 › 更改 | `GET /api/workspaces/:ws/changes`, `POST /api/workspaces/:ws/change` | `workspace changes` (读取)；一个文件的两侧：`file read --at`, `file stat`, `workspace exec` |
| **文件**（Files）视图 | 终端窗格 › 文件 | `GET /api/workspaces/:ws/files`, `POST /api/workspaces/:ws/change` | `file list --at`, `workspace changes --path`, `workspace status`, `file read` (读取) |
| 挂载卡片上最近的 Workspace | 挂载 Workspace 对话框 | `GET /api/workspaces?machine=` | — （仅主机） |
| 取消日志读取、离开标签页 | 日志 | op `inspect.cancel` | — （仅主机） |
| 主机的 **日志**（Logs）标签页 | `… › macos-host › 日志` | `GET /api/sandboxes/host/log` | `sandbox log host` (读取) |
| 主机的 **挂载 Workspace**（Mount a Workspace） | `… › macos-host › 概览` | `POST /api/sandboxes/host/workspaces` | `workspace mount … --host` |

## 会话、诊断、日志

页面：[对话](conversation.md) · [诊断](health.md) · [日志](logs.md)

| 操作 | 位置 | 主机路由或 op | LayerFS 调用 |
|---|---|---|---|
| LayerFS 标签页和选择器出现 | 任意对话的标题栏 | op `session.projects`（收到 `layerfs-session` 事件时再调用一次） | — （绑定表） |
| 会话的一次调用绑定一个项目 | 会话的 bash（`"$DSH_LAYERFS_CLI"`、`$DSH_LAYERFS_SDK`） | — （主机读取这次调用的回执） | 智能体自己的调用（`branch fork`, `file write`, `file list`, …）；被拒绝的调用什么都不绑定 |
| 轨迹中的项目标签 | 轨迹 › 一行 LayerFS 调用 | — （把该项目设为当前项目，打开文件标签页） | 文件标签页的读取 |
| 轨迹标签页绘制 | 已绑定会话 › 轨迹 | op `session.trajectory` | — （会话日志及其 LayerFS 注解） |
| 轮次和 LayerFS 调用的折叠、**只看 LayerFS 写入**（Only LayerFS writes）、搜索、**显示更多行**（Show more rows）、点击时间线、上下文消息 | 轨迹工具栏和表格 | — | — （视图状态） |
| 检查器的 Payload / Result | 轨迹 › 一条记录 › 检查器 | op `session.trajectory.record` | — （会话日志） |
| 版本标签、**在历史中打开**（Open in History） | 轨迹行或检查器 | 打开历史标签页 | 历史视图的读取（`branch list`, `commit list`, `commit diff`） |
| **从此处分叉**（Fork from here）（每个条目） | 轨迹 › 检查点的检查器 | op `checkpoints.branch` | `branch fork`（在该条目的头部建 `<branch>.r<n>`） |
| **恢复到此处**（Restore to here）（每个条目）→ **恢复文件**（Restore files） | 轨迹 › 检查点的检查器 | op `checkpoints.restore` | `branch fork`（在该条目的头部建 `<branch>.r<n>`；原分支从不移动） |
| 会话状态（检查点、Workspace） | 轨迹、工作区标签页 | op `session.state` | `workspace status --detail`, `project get`, `machine get`, `store get` (读取) |
| 文件标签页 | 已绑定会话 › 文件（当前项目） | `GET /api/projects/:id/fs`, `/file`, … | `file list`, `file read`, `file stat`, `branch get` (读取) |
| 统计标签页 | 已绑定会话 › 统计（当前项目） | `GET /api/projects/:id/storage`, `GET /api/projects/:id/stats?branch=main` | `project get`, `store get`；main 的计数：`branch get`, `project stats`（每个 Commit 一次） (读取) |
| 工作区标签页的命令 | 已绑定会话 › 工作区 | op `logs.list` `{by: dsh_<session>_}` | `home log --by` (读取，每页 1000 条) |
| 工作区标签页：这个会话挂载了什么 | 已绑定会话 › 工作区 | 每个已绑定项目各一次 `GET /api/projects/<key>/sandboxes`, `GET /api/sandboxes/<name>` | `sandbox list --project` (读取), `sandbox get`, `workspace list --detail` (读取) |
| 工作区标签页的机器标记 | 已绑定会话 › 工作区 | `GET /api/machines` | `home get`, `machine list`, `machine get`, `sandbox list`, `store list` (读取) |
| 一条命令的调用详情 | 已绑定会话 › 工作区 › 终端 | op `logs.output`, `session.trajectory.record` | — （保留的输出） |
| **诊断**（Diagnose）按钮、**检查完整性**（Check integrity）、**运行诊断**（Run diagnostics） | 主页、机器页、Store 页、Sandbox 的 ⋯ | `POST /api/doctor/runs` `{kind, name}` | `home doctor` / `machine doctor <m>` / `store doctor <s>` / `sandbox doctor <b>`，每个都加 `--detail --full --progress` |
| 诊断栏 | 导航栏下方 | `doctor-run` 事件 | — （没有自己的调用） |
| 诊断栏 **×** | 导航栏下方 | — | — （本地） |
| 日志表格、筛选、**刷新**（Refresh）、**加载更早的调用**（Load older calls）、标签 chip、**显示全部调用**（Show all calls） | `LayerFS › 日志` | op `logs.list` | `home log --detail` 加 `--call` / `--client` / `--tag` / `--by` / `--outcome` / `--cursor` (读取) |
| **重置…**（Reset…）→ **重置**（Reset） | 日志头部 | op `logs.reset` | `home clear-log`，以及保留的输出 |
| 调用详情输出、**重试**（Retry） | 日志 › 一行 | op `logs.output` | — （重新读取保留的输出；不会再次运行该调用） |
| **复制**（Copy）、**打开会话**（Open session）、上一个 / 下一个 | 日志 › 一行 | — | — |
| **此会话的调用 / 此检查点的调用**（Calls of this session / checkpoint） | 日志 › 一行 | op `logs.list` `{tag}` / `{by}` | `home log --tag` / `--by` (读取) |
