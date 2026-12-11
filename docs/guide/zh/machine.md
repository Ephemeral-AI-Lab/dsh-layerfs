<!-- source: 9e2945a197b1 -->
# 机器

> **位置：** `LayerFS › 主页 › 机器 › <machine>` · **打开方式：** 主页 › 机器 中的机器名（或它预览里的 **打开**（Open））、导航栏的面包屑切换器、跳转到（**机器**（Machines）分组）、Store 的位置链接、主机的 **在这里运行**（Running here）列表 · **源码：** 见文末

机器是 Sandbox 运行、SQLite Store 存放的地方：内置的 **docker** 机器（运行在 Docker 容器里的 LayerFS）、你创建的虚拟机（Lima、Apple Container），或者主机，也就是这台电脑本身（**这台 Mac**（This Mac），`macos-host`）。机器页回答“它在运行吗，满了多少，上面在跑什么”，所有机器操作也都在这里：启动、停止、强制停止、设置、查看日志和移除。

机器页有一个头部（名称、状态、资源、电源和 ⋯）和三个标签页：
**Workspace**（Workspaces，机器上的每个 Sandbox 及其中的 Workspace，见 [Sandbox](sandbox.md)）、
**Store**（Stores）和 **镜像**（Images）。主机的布局不一样：见
[主机](#host-machine)。

![docker 的机器页，带编号](../img/machine-page.png)

| # | 组件 | 说明 |
|---|---|---|
| 1 | 名称和状态 | 机器的图标、名称，以及用一个圆点加一个词表示的状态（**运行中**（Running）、**已停止**（Stopped）、**正在启动…**（Starting…）……） |
| 2 | 类型 | **Docker · Linux 命名空间**（Docker · Linux namespaces，平台及它的 Sandbox 怎么运行），然后是 ***n* 个 Sandbox**（*n* Sandboxes） |
| 3 | 资源 | 一行不显眼的信息：***n* 核**（*n* cores）；**内存**（Memory）附一个小表和 *已用* / *总量*；**磁盘**（Disk）附一个表和 **剩余 *free*，共 *total***（*free* free of *total*）。点磁盘数字会打开[磁盘空间对话框](#disk-space-dialog) |
| 4 | 电源 | 运行时是 **停止**（Stop），停止时是 **启动**（Start） |
| 5 | ⋯ **机器操作**（Machine actions） | [机器菜单](#machine-menu) |
| 6 | 标签栏 | **Workspace**（Workspaces）· **Store**（Stores）· **镜像**（Images）（镜像只出现在保存 Sandbox 镜像的机器上） |

头部上方是[导航栏](components.md#nav-bar)：`主页 › 机器 › docker`，最后一段面包屑可以切换到另一台机器。

## 布局

头部在每个标签页的最上方，所以机器的状态、资源、电源按钮和 ⋯ 菜单随时够得着。关于这台机器的提示在每个标签页的标签栏下方都会显示。机器停了时，会说明这对上面的东西意味着什么：**{machine} 已停止。上面的 {n} 个 Sandbox 暂时用不了，它们的文件都还在磁盘上。**（*machine* is stopped. Its *n* Sandboxes can’t be used until it starts; their files are still on disk.；上面没有 Sandbox 时是 **{machine} 已停止。启动后才能新建 Sandbox 或浏览上面的文件。**，*machine* is stopped. Start it to create Sandboxes or browse its files.），并附 **启动机器**（Start machine）。磁盘剩余不到 8 % 的机器会显示 **{machine} 仅剩 {free}。新建 Sandbox 或复制镜像可能失败；删除不需要的 Sandbox 或移除镜像可释放空间。**（*machine* has only *size* free. Creating Sandboxes or copying images may fail; delete Sandboxes or remove images you don’t need to free space.），并附一个通往它镜像标签页的按钮。页面会按机器记住标签页；第一个是 **Workspace**（Workspaces）。

### 提示（所有标签页）

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 启动进度 | **正在启动机器**（Starting machine）/ **正在创建机器**（Creating machine）、当前阶段、已用时间，以及完成的 **n 步**（n steps，可展开） | **n 步** → 已完成的阶段及其耗时 | —（正在运行的 `machine start` / `machine create` 发出的 `machine-progress` 事件） | **启动完成**（Startup completed）、**启动需要处理**（Startup needs attention，附 LayerFS 的拒绝信息和 **打开日志**（Open log）） |
| 此处未就绪 | **{machine} 现在无法在此运行：*原因***（*machine* can’t run here now: *reason*），只有引擎没开时还有 **启动会先打开 Docker，等引擎就绪后再启动这台机器。**（Start opens Docker and waits for its Engine before starting this machine.） | 修复步骤及可 **复制**（Copy）的命令、**重新检查**（Check again） | **重新检查**：`home get`、`machine list`、`machine get`、`sandbox list`、`store list` (读取，平台信息重新读取) | 电源按钮变成 **启动 Docker 和机器**（Start Docker and machine），或被隐藏 |
| 停机提示 | 状态文字（悬停显示 LayerFS 的消息） | LayerFS 没给出页面能运行的修复时，显示 **打开日志**（Open log） | `machine log` (读取，在日志对话框里) | 记录无法读取时显示 **LayerFS 无法读取此机器的记录。运行诊断以查看问题所在。**（LayerFS can’t read this machine’s record. Run diagnostics to see what is wrong.） |
| 使用中 | LayerFS 拒绝停止后，显示 **请先删除它的 Sandbox**（Delete its Sandbox first）/ **请先删除它的 *n* 个 Sandbox**（Delete its *n* Sandboxes first）及它们的名称 | **打开 Workspace**（Open Workspaces）→ Workspace 标签页 | — | 这些 Sandbox 没了以后消失 |
| 拒绝 | LayerFS 对上一次操作给出的代码和说明 | — | — | |

## 头部

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 名称和状态 | 图标、名称、状态圆点和文字 | — | `home get`、`machine list`、`machine get --with live`、`sandbox list`、`store list` (读取：机器视图，页面显示期间轮询) | **运行中**（Running）、**已停止**（Stopped）、**正在启动…**（Starting…）、**停止中…**（Stopping…）、**需要修复**（Needs repair）、**Docker 未运行**（Docker not running）、**不可用**（Unavailable） |
| 类型 | 平台 · Sandbox 的运行方式、***n* 个 Sandbox** | — | 机器视图 (读取) | |
| 资源 | 核数、内存已用/总量、磁盘剩余/总量 | 磁盘数字（提示 **查看磁盘占用**（What uses this disk））→ [磁盘空间对话框](#disk-space-dialog) | —（主机的指标采样器每 15 秒对每台机器读一次 `machine stats`） | LayerFS 没读到的值显示 **未报告**（Not reported）；第一次采样之前显示 **已分配 *size***（*size* allocated，记录里的大小） |
| 电源 | **停止**（Stop）/ **启动**（Start） | **停止** → **停止 *machine*？**（Stop *machine*?）→ **停止**；**启动** → 启动它，并显示启动进度 | `machine stop` / `machine start` | **启动 Docker 和机器**（Start Docker and machine，macOS 上 docker 的引擎没运行时：打开 Docker Desktop，等引擎就绪，再启动）；另一个电源操作运行时不可用 |
| ⋯ **机器操作**（Machine actions） | 见[机器菜单](#machine-menu) | | | |

### 磁盘空间对话框

![docker 的磁盘空间去向](../img/machine-space.png)

**{machine} 的磁盘空间去向**（Where the disk of *machine* goes）：文件系统及它是什么、读取时间；剩余与总量，一根按部分分段的条；LayerFS 的各部分（**Store**（Stores）、**Sandbox 文件**（Sandbox files）、**Sandbox 运行时**（Sandbox runtime）、**镜像缓存**（Image cache）、**日志和记录**（Logs and records），有的话还有 **Workspace 读写层**（Workspace write layer）），每一项都写明怎样释放；**非 LayerFS**（Not LayerFS）及查看它的命令（`docker system df`，附 **复制**（Copy））；**剩余**（Free）及何时开始提醒（**剩余空间低于 15% 或 5 GB 时提醒，低于 5% 或 2 GB 时提示即将写满。**（The machine warns below 15 % or 5 GB free, and calls it almost full below 5 % or 2 GB.））；然后是 **最大的 Store**（Largest Stores）和 **最大的 Sandbox**（Largest Sandboxes），链接到 **Store 页签**（Stores tab）和 **Workspace 页签**（Workspaces tab）。这里不会删除任何东西。

| 组件 | 操作 → 结果 | LayerFS 调用 |
|---|---|---|
| 对话框 | 打开 → 读取磁盘空间去向；打开期间每分钟再读一次 | `machine stats --with space` (读取，主机缓存结果 1 分钟) |
| **刷新**（Refresh） | 立即读取，不等主机的一分钟缓存 | `machine stats --with space` (读取，重新读取) |
| **Store 页签**（Stores tab）/ **Workspace 页签**（Workspaces tab） | 关闭对话框并切到那个标签页 | — |

已停止的机器不会被询问（**未读取：机器未运行。**（Not read: the machine is not running.））；读取被拒绝时会保留上一次的结果，并显示其时间和 LayerFS 的代码。

## Workspace

<a id="sandboxes"></a>机器上的每个 Sandbox 作为一个标题，下面是挂载在里面的 Workspace（来自任何项目），右边是所选 Workspace 的终端、改动和文件。挂载 Workspace、新建 Sandbox、删除 Sandbox 都在这里进行。整个标签页见 [Sandbox](sandbox.md#workspaces)。

还没有 Sandbox 的机器显示 **还没有 Sandbox**（No Sandboxes yet），附 **在此新建 Sandbox**（New Sandbox here；电源操作进行中时不可用，提示 **请等待机器启动或停止完成**（Wait until the machine finishes starting or stopping））。

<a id="new-sandbox-dialog"></a>**新建 Sandbox**（New Sandbox）可以从这些地方打开：**挂载 Workspace**（Mount a Workspace）里的 **新建 Sandbox…**（New Sandbox…）磁贴、空标签页上的 **在此新建 Sandbox**、镜像的 **用此镜像新建 Sandbox**（New Sandbox from this image），以及主页 › 机器 上的预览。对话框见
[Sandbox › 新建 Sandbox](sandbox.md#new-sandbox)。

## Store

这一台机器上的 Store，列成一个通向各 Store 自己页面的列表。先选种类（**SQLite** *n* **个 Store · *size***（Stores · *size*）/ **PostgreSQL** *n* **个 Store**（Stores））；每个 Store 一行：**名称**（Name）、**项目**（Projects）、**大小**（Size）和 **在 Store 页打开**（Open in Stores）。**移动 Store 到这里**（Move a Store here，SQLite）和 **挂接 Store**（Attach Store，PostgreSQL）留在标签页上。详见
[Store › 机器 › Store 标签页](store.md#machine--stores-tab)。

## 镜像

只出现在用自己保存的镜像副本启动 Sandbox 的机器上：docker、创建的虚拟机，以及 Linux 主机。macOS 主机没有 **镜像**（Images）标签页，因为它的 Sandbox 使用 Mac 自己的系统。

![docker › 镜像，带编号](../img/machine-images.png)

| # | 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|---|
| 1 | 镜像空间 | ***size* 镜像，位于 *machine***（*size* in images on *machine*）· **剩余 *size***（*size* free），附一个磁盘表 | — | `machine stats`（采样器）以及下面的镜像读取 | |
| 2 | **移除未使用的 · *size***（Remove unused · *size*） | 只在有镜像没人用时显示 | 按下 → [释放空间对话框](#free-space-dialog) | — | 机器停止时隐藏 |
| 3 | **从 Docker 添加**（Add from Docker） | | 按下 → [添加镜像对话框](#add-an-image-dialog) | — | 只在这台电脑装了 Docker 时 |
| 4 | 镜像行 | 徽标、名称和标签、**默认**（default，新 Sandbox 用来启动的镜像）或 **未使用**（unused）、**上次使用**（Last used）、**大小**（Size）；LayerFS 之前自带的镜像变暗显示 | —（这一行还会为屏幕阅读器说明它的来源和有多少 Sandbox 在用） | `machine get`、`machine images --with docker`、`sandbox list` (读取；创建、启动、复制之后以及窗口获得焦点时会再读) | **正在复制**（Copying）/ **Partly copied**，悬停显示 LayerFS 的修复 |
| 5 | 行的 ⋯ | 悬停时出现：**用此镜像新建 Sandbox**（New Sandbox from this image）、**移除**（Remove） | **用此镜像新建 Sandbox** → 选好这个镜像的[新建 Sandbox](sandbox.md#new-sandbox)；**移除** → 立即从机器上移除它（Docker 保留自己的副本） | `machine prune <machine> <image>` | **移除** 不可用时说明原因：有 Sandbox 在用，或 **LayerFS 自带的镜像会保留**（Images bundled with LayerFS are kept）；移除被拒绝时显示 **未移除**（Not removed），有 Sandbox 占用时附 **打开 Workspace**（Open Workspaces） |
| | 底部 | 停止时显示 **启动 {machine} 后才能移除镜像。**（Start *machine* to remove images.）；**{machine} 运行的是另一个 LayerFS 构建。用此构建启动它后才能使用镜像（这会关闭它的 Sandbox）。**（{machine} runs another LayerFS build. Start it with this build to use images (this closes its Sandboxes).），附 **用此构建启动**（Start with this build） | **用此构建启动** → 重启 worker，然后重新读取镜像 | `machine stop`，然后 `machine start` | |

![镜像行的菜单](../img/machine-image-menu.png)

### 添加镜像对话框

![向 docker 添加镜像](../img/machine-add-image.png)

**向 {machine} 添加镜像**（Add an image to *machine*）：这台电脑的 Docker 里、还不在这台机器上的镜像。
**{n} 个可在那里运行**（*n* can run there）、一个 **搜索**（Search）框（超过六个镜像时）和 **刷新**（Refresh）；提示
**用 `docker build -t my-image .` 构建自己的镜像，然后点“刷新”：它就会出现在这里。复制不会改动 Docker。**（Build your own with `docker build -t my-image .` then press Refresh: it shows up here. Copying never changes Docker.），附 **复制命令**（Copy command）；然后每个镜像一行：徽标、仓库、名称和标签、**需要 {size} 剩余空间**（needs *size* free；空间不够时琥珀色显示 **needs *size* free; not enough**）、它相对最大镜像的大小，以及 **复制**（Copy）。

| 组件 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|
| **复制**（Copy） | 在后台把镜像复制到机器上：显示进度条、当前阶段和百分比 | `machine load-image` | 复制失败时显示原因和 **忽略**（Dismiss）；机器停止或运行另一个构建时没有 **复制**；不能在这里运行的镜像变暗，并显示 **无法在此运行：*原因***（Can’t run here: *reason*） |
| **刷新**（Refresh） | 重新读取 Docker 的镜像 | `machine images --with docker` (读取) | |
| **关闭**（Close） | 关闭；复制继续进行 | — | |

### 释放空间对话框

![释放 docker 的空间](../img/machine-free-space.png)

**释放 {machine} 的空间**（Free space on *machine*）：**移除没有 Sandbox 使用的镜像。Docker 中的副本会保留。**（Remove images no Sandbox uses. Docker keeps its copies.）每个可移除的镜像一个复选框，没人用的默认勾选，正在使用的不可选（**{n} 个正在使用**（In use by *n*）），并显示所选内容能释放多少空间（从新建 Sandbox 打开时，会与创建所需的空间对比）。

| 组件 | 操作 → 结果 | LayerFS 调用 |
|---|---|---|
| 镜像复选框 | 勾选或取消勾选 | — |
| **移除 1 个镜像**（Remove 1 image）/ **移除 {n} 个镜像**（Remove *n* images） | 移除勾选的镜像；被拒绝的保留，并显示 **未移除**（Not removed） | 每个镜像一次 `machine prune <machine> <image>` |
| **取消**（Cancel） | 关闭 | — |

## 机器菜单

![docker 的机器菜单](../img/machine-menu.png)

头部的 ⋯ 是 **机器操作**（Machine actions）：**诊断**（Diagnose，运行这台机器的诊断，结果显示在[诊断栏](health.md#doctor-bar)里）、**查看机器日志**（View machine log）、**用此构建启动 (*machine*)**（Start with this build (*machine*)，它的 worker 运行的 LayerFS 构建和 dsh 的 CLI 不同时）、**强制停止**（Force stop）、**更新设置**（Update settings，docker）和 **移除机器**（Remove machine，内置机器上不可用，显示 **内置 · 无法移除**（Built in · can’t be removed））。停机的机器在这里还提供 **用此构建启动**（Start with this build）和 **停止（关闭虚拟机）**（Stop (shut down the VM)）。机器面板每行的菜单见 [组件 › 机器菜单](components.md#machine-menu)。

### 停止对话框

![停止 docker？](../img/machine-stop.png)

**停止 {machine}？**（Stop *machine*?）**上面运行中的 Sandbox 会一起停下，正在执行的命令会中断。未提交的改动留在磁盘上，机器再启动后还在。**（Its running Sandboxes stop with it and running commands are interrupted. Uncommitted changes stay on disk and are there when it starts again.）**停止**（Stop）运行 `machine stop`；**取消**（Cancel）关闭对话框。

### 强制停止对话框

![强制停止 docker？](../img/machine-force-stop.png)

**强制停止 {machine}？**（Force stop *machine*?）**{machine} 上正在运行的命令和 Sandbox 将停止。未提交的 Workspace 更改可能丢失。机器、Store 和已提交的项目历史会保留。**（Running commands and Sandboxes on *machine* will stop. Uncommitted Workspace changes may be lost. The machine, Stores and committed project history are kept.）
（主机有自己的说明文字）。**强制停止**（Force stop）运行 `machine stop --force`；**取消**（Cancel）关闭对话框。机器上有 Sandbox 时才显示这一项。

### 设置对话框

![更新 docker 的设置](../img/machine-settings.png)

docker 的 **更新 {machine} 的设置**（Update *machine* settings）：LayerFS 使用的 **Docker 套接字**（Docker socket）。可以选 **自动**（Automatic，LayerFS 在下次启动时选择：`DOCKER_HOST`、当前 Docker context，否则 `/var/run/docker.sock`），或 LayerFS 找到的某个套接字，每个都标出来源和是否有响应；当前用户无权打开的套接字会给出可复制的 docker 用户组修复命令。一条说明提醒你：换套接字后 docker 机器会重新开始。**保存**（Save）运行 `machine update docker --docker
<socket>`（留空则清除设置，恢复为自动）；WSL 发行版字段只在 Windows 主机上显示。

### 机器日志

<a id="log"></a>

![docker 的机器日志](../img/machine-log.png)

**查看机器日志**（View machine log）会在对话框里打开 **{machine} 的机器日志**（Machine log of *machine*），实时跟随。每个部分都是[日志窗格](components.md#log-pane)：**在已加载的行中查找**（Find in loaded lines）、状态（**正在跟随 · 已加载 *n* 行**（Following · *n* lines loaded））、**换行**（Wrap）、**复制**（Copy）、重新读取，以及日志行（`machine log --cursor
--limit`，显示期间每 2–10 秒读取一次）。已停止的机器会显示 **机器已停止，读不到它的日志。**（The machine is stopped, so its log can’t be read.）。只有固定版本的 CLI 有 `machine log`、且 LayerFS 表示这台机器有日志时，才有这一项。**关闭**（Close）关闭对话框。

### 用此构建启动

**用此构建启动 {machine}？**（Start *machine* with this build?）：如果机器上运行的是另一个 LayerFS 构建的 worker，这次启动会替换它，并关闭其上的 Sandbox（逐个列出名称），同时写明启动的是哪个构建。**用此构建启动**（Start with this build）运行 `machine start`。

### 移除对话框

用于创建的虚拟机（或 LayerFS 表示应移除其记录的内置机器）。
**移除 {name} 及其磁盘？**（Remove *name* and its disk?）如果机器上还有 Sandbox 或 Store，对话框会列出它们，要求 **输入 {name} 以确认**（Type *name* to confirm），然后 **全部移除**（Remove everything）依次运行：每个 Sandbox 一次 `sandbox remove --force`，每个 Store 一次 `store remove`，最后 `machine remove`。失败时显示 **停在：** *步骤*（Stopped at: *step*）。否则 **移除**（Remove）只运行 `machine remove`。此操作无法撤销。

## 主机

<a id="overview"></a>主机就是这台电脑（**这台 Mac**（This Mac），`macos-host`；Linux 上是 `linux-host`）。它的标签页是 **概览**（Overview）· **Workspace**（Workspaces）· **Store**（Stores）· **机器**（Machines）· **日志**（Logs）（Linux 上还有 **Sandbox**（Sandboxes）和 **镜像**（Images），因为它的 Sandbox 在那里是隔离的）。它的状态和 ⋯ 在标签栏右端；它没有电源按钮（它就是这台电脑）。

![这台 Mac 的概览，带编号](../img/machine-host.png)

| # | 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|---|
| 1 | 标签栏 | **概览**（Overview）、**Workspace**（Workspaces）、**Store**（Stores）*n*、**机器**（Machines）、**日志**（Logs）；右端是 **运行中**（Running）和 ⋯ | 点击 → 那个标签页 | — | 主机 Workspace 的环境存在后才有 **日志** |
| 2 | 头部 | **这台 Mac**（This Mac）、`macos-host` · **托管 *n* 台机器**（hosts *n* machines） | — | 机器视图 (读取) | |
| 3 | **用量**（Usage） | **主机 Workspace**（Host Workspaces，**已挂载 *n* 个 · 每个 Store 最多 16 个**（*n* mounted · up to 16 per Store）、***m* 个 Store 守护进程中 *n* 个运行**（*n* of *m* Store daemon running））、**内存**（Memory，已用 **/** 总量、**% used**）、**数据盘**（Data disk，剩余 **，共** 总量、一根分成 **LayerFS** 和 **非 LayerFS**（not LayerFS）两段的条），附 **空间去向**（Where it goes） | **空间去向** → [磁盘空间对话框](#disk-space-dialog) | `sandbox get host` 及各 Workspace 的活动 (读取)；采样器的 `machine stats`；`machine stats --with space` | 第一次挂载之前为 **未挂载**（None mounted）；macOS 上没有处理器一行 |
| 4 | **在这里运行**（Running here） | **主机 Workspace**（Host Workspaces：每个的名称、项目、未提交的文件、它所属 Store 的守护进程是否在运行；某个守护进程结束时多一行说明；**打开主机 Sandbox ›**（Open the host Sandbox ›））和 **它运行的机器**（Machines it runs：其他每台机器，附状态、类型、内存和 ***n* 个 Sandbox**；然后是每个能创建机器但还没有机器的平台：**可在这里运行 · 尚未创建**（Can run here · none created）） | **挂载 Workspace**（Mount a Workspace）→ 在这台电脑上挂载；**新建机器**（New machine）→ [添加机器对话框](#add-machine-dialog)；机器名 → 它的页面 | `workspace mount … --host`；机器视图、`home get --with platforms` (读取) | |
| | 详情 | **这台电脑**（This computer：**平台**（Platform）、**LayerFS**）、**主机 Workspace**（Host Workspaces：**运行身份**（Run as）、**文件访问方式**（Files reach them over）、**空闲守护进程结束于**（Idle daemons end after））、**Store 调用**（Store calls），附 **运行诊断**（Run diagnostics） | **运行诊断** → 运行这台机器的诊断，结果显示在[诊断栏](health.md#doctor-bar)里 | `machine doctor --detail --full --progress -- <machine>` | |

其他标签页：

- **Workspace**（Workspaces）：这台电脑上的 Sandbox（其中包括内置的 `host` 环境）及其 Workspace，和机器的
  [Workspace 标签页](sandbox.md#workspaces)是同样的列表和窗格；什么都没挂载时显示 **这台 Mac 上还没有 Workspace**（No Workspaces on This Mac
  yet），附 **挂载到这里**（Mount here）。
- **Store**（Stores）：和任何机器一样（[Store › 机器 › Store 标签页](store.md#machine--stores-tab)）。
- **机器**（Machines）：这台电脑运行的机器，以[机器面板](#machines-board)的行显示，
  附 **新建机器**（New machine）；没有时显示 **还没有其他机器**（No other machines yet）。
- **日志**（Logs）：**{machine} 上主机 Workspace 的守护进程日志**（Daemon log of the host Workspaces on *machine*），即读取主机环境日志的[日志窗格](components.md#log-pane)（`sandbox log host`）。

主机的 ⋯ 有 **诊断**（Diagnose）、**强制停止**（Force stop，上面有 Sandbox 时）和 **移除机器**（Remove machine，不可用：**内置 · 无法移除**（Built in · can’t be removed））。

## 机器面板

`LayerFS › 主页 › 机器`：所有机器列在一张表里，需要你处理的排在前面。按一行会在右侧打开这台机器的预览；点名称打开机器页。

![主页 › 机器，带编号](../img/machine-board.png)

| # | 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|---|
| 1 | **新建机器**（New machine） | 一直在标签栏右端；没有能创建机器的平台时不可用，原因在悬停提示里 | 按下 → [添加机器对话框](#add-machine-dialog) | — | |
| 2 | **诊断此主机**（Diagnose this host） | | → 运行主目录的诊断，结果显示在[诊断栏](health.md#doctor-bar)里 | `home doctor --detail --full --progress` | |
| 3 | 名称 | 图标、名称和 **类型 · 运行方式**（**主机 · 主机进程**（Host · Host processes）） | 点击 → 机器页；点击这一行 → 它的预览 | `home get`、`machine list`、`machine get --with live`、`sandbox list`、`store list` (读取) | |
| 4 | **状态**（State） | 用一个圆点加一个词表示的状态 | — | 同上 | **运行中**（Running）、**已停止**（Stopped）、**正在创建 · *阶段***（Creating · *stage*）、**需要修复**（Needs repair）、**Docker 未运行**（Docker not running）、**不可用**（Unavailable）…… |
| 5 | **内存**（Memory） | 一根条和 **% of total** | — | —（采样器的 `machine stats`） | 超过 75 % 显示琥珀色，超过 90 % 显示红色；没读到时以浅色显示 **已分配内存 *size***（*size* memory allocated） |
| 6 | **磁盘**（Disk） | 一根条和 ***size* LayerFS · 剩余 *size***（*size* LayerFS · *size* free） | — | `machine stats --with space` (读取，缓存 1 分钟) | 剩余不到 8 % 时为琥珀色；没读到时显示 **已分配磁盘 *size***（*size* disk allocated）；被阻塞的机器在这里改为显示原因 |
| 7 | **包含**（Holds） | ***n* 个 Store**（*n* Stores）/ ***n* 个 Sandbox**（*n* Sandboxes）（正在创建的也计入） | — | — | **没有 Store**（No Stores）、**没有 Sandbox**（No Sandboxes） |
| 8 | 电源 | 悬停时出现一个图标按钮：**启动**（Start）/ **停止**（Stop） | 按下 → 和机器页上一样（**停止** 会先问 **停止 *machine*？**） | `machine stop` / `machine start` | |
| 9 | ⋯ | 悬停时出现：[机器菜单](components.md#machine-menu) | | | |

### 机器预览

![主页 › 机器 上 docker 的预览](../img/machine-peek.png)

按一行会打开它的预览：名称、类型和状态；**内存**（Memory）、**磁盘**（Disk）、**Store**（Stores）和 **Sandbox**（Sandboxes）的数字；**详细信息**（Details：有记录时的核数和内存、**Sandbox 运行方式**（Sandboxes run as）、**镜像**（Image）、**工具**（Tool）、**LayerFS**、**PostgreSQL Sandbox**（PostgreSQL Sandboxes））；然后是 **Store** *n* 附 **添加 Store**（Add Store），以及 **Sandbox** *n* 附 **新建 Sandbox**（New Sandbox），每个 Sandbox 显示状态和挂载在里面的 Workspace（名称和项目），每一行都有自己的 ⋯。需要你处理的机器会先说明原因（附 **运行诊断**（Run diagnostics）），正在进行的启动会显示它的各个阶段。↑/↓ 切到下一台机器；× 关闭预览。

| 组件 | 操作 → 结果 | LayerFS 调用 |
|---|---|---|
| **新建 Sandbox**（New Sandbox） | 按下 → 选好这台机器的新建 Sandbox | `sandbox create` |
| **添加 Store**（Add Store） | 按下 → 存储的 **向 {machine} 添加 Store**（Add a Store to *machine*） | 见 [store.md](store.md#machine--stores-tab) |
| Store 或 Sandbox 行的 ⋯ | [Store 菜单](components.md#store-menu)；Sandbox 的 **打开**（Open）、**删除 Sandbox…**（Delete Sandbox…） | `sandbox remove` |

### 添加机器对话框

![添加机器](../img/machine-add.png)

**添加机器**（Add a machine）：每个平台一行，显示它当前的就绪程度。

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 内置机器行 | **这台 Mac**（This Mac，操作系统、架构、**无隔离运行**（runs unisolated））、**Docker**（**Docker 中的容器**（A container in Docker）及其版本）：**内置**（Built in）和机器的状态 | — | `home get --with platforms` (读取，随机器视图一起) | |
| 虚拟机行 | **Apple Container**、**Lima**，附简介和版本 | **创建**（Create）→ 在该行中打开它的表单 | — | |
| 未就绪行 | 一个标签（**需要安装**（Needs install）、**需要设置**（Needs setup）、**未运行**（Not running）、**需要运行时**（Needs runtime））和一个按钮（**安装**（Install）、**设置**（Set up）、**启动**（Start）、**在设置中修复**（Fix in setup）） | 按钮 → 该做什么、可复制的命令、**重新检查**（Check again） | **重新检查**：带最新平台信息的机器视图读取 | |
| **此电脑不可用（*n*）**（Not available on this computer (*n*)） | 这台电脑永远无法运行的平台，及原因 | 点击 → 展开 | — | 只在有这类平台时 |
| 虚拟机表单 | **名称**（Name，建议一个可用的）、**CPU 数**（CPUs）、**内存**（Memory）、**磁盘**（Disk），默认值来自 LayerFS；一行显示这台电脑的余量和其他虚拟机的用量（只给警告，绝不拒绝） | **更多**（More）› **使用原版镜像**（Use stock image） | 余量一行来自采样器的 `machine stats macos-host` | |
| **创建**（Create） | | 创建虚拟机并显示启动进度；创建期间对话框保持打开，完成后打开新机器的页面 | `home get`（它声明的选项），然后 `machine create <name> <platform> --cpus --memory --disk [--os-image stock]` | 失败时提供 **检查当前状态**（Inspect current state，`machine get`）和移除选项 |
| **取消**（Cancel） | | 关闭表单 | — | 创建期间不可用 |

## 变体

- **docker**：**更新设置**（Update settings）用来设置套接字；macOS 上 Docker 引擎没运行时，状态是 **Docker 未运行**（Docker not running），启动按钮变成 **启动 Docker 和机器**（Start Docker and machine）。除非 LayerFS 自己的修复要求移除它的记录，否则移除不可用。
- **创建的虚拟机**（Lima、Apple Container）：**启动**（Start）/ **停止**（Stop）（机器上的 LayerFS 没有响应时为 **停止（关闭虚拟机）**（Stop (shut down the VM)）），菜单里有 **移除机器**（Remove machine），没有设置。
- **主机**：见[主机](#host-machine)。
- **镜像**（Images）只在 CLI 支持 Sandbox 镜像副本、且机器从镜像启动 Sandbox 时出现；机器日志只在 CLI 有 `machine log`、且 LayerFS 表示这台机器有日志（`supports: log`）时出现。这些都不按平台名称判断。

## 从这里打开的对话框

| 对话框 | 打开方式 | 作用 | LayerFS 调用 | 撤销 |
|---|---|---|---|---|
| [磁盘空间](#disk-space-dialog) | 头部的磁盘数字、**空间去向**（Where it goes） | 显示数据盘的空间去向 | `machine stats --with space` (读取) | — |
| [添加镜像](#add-an-image-dialog) | **从 Docker 添加**（Add from Docker） | 把 Docker 镜像复制到机器上 | `machine load-image` | 移除这个镜像 |
| [释放空间](#free-space-dialog) | **移除未使用的**（Remove unused）、新建 Sandbox、空间不足的创建 | 移除没人用的镜像副本 | `machine prune` | 重新复制镜像 |
| [停止 *machine*？](#stop-dialog) | **停止**（Stop）、面板上的 **停止** | 停止机器及其上的 Sandbox | `machine stop` | 重新启动 |
| [强制停止](#force-stop-dialog) | ⋯ › **强制停止**（Force stop） | 停止机器及其上的一切 | `machine stop --force` | 重新启动；未提交的更改可能丢失 |
| [设置](#settings-dialog) | ⋯ › **更新设置**（Update settings） | 更改 docker 的套接字 | `machine update` | 保存原来的值 |
| [机器日志](#machine-log) | ⋯ › **查看机器日志**（View machine log）、**打开日志**（Open log） | 显示机器的日志 | `machine log` (读取) | — |
| [移除](#remove-dialog) | ⋯ › **移除机器**（Remove machine） | 删除虚拟机（以及它包含的内容） | `sandbox remove --force`、`store remove`、`machine remove` | 无 |
| [添加机器](#add-machine-dialog) | **新建机器**（New machine，主页 › 机器、主机的“在这里运行”和机器标签页）、**添加**（Add）› **新建机器** | 创建虚拟机 | `machine create` | 移除它 |

## 状态与信号

- **未报告**（Not reported）：LayerFS 没有读取这个值（机器已停止、机器上的 LayerFS 较旧、macOS 不报告这个值）。它绝不会显示成 0。
- **空间**：磁盘剩余不到 8 % 时，磁盘表会变成琥珀色，并有一条提示告诉你该释放什么。
- **请先删除它的 *n* 个 Sandbox**（Delete its *n* Sandboxes first）：有 Sandbox 在运行时，LayerFS 拒绝了停止。删除它们（或 **强制停止**（Force stop））后再试。
- 电源按钮刚变化后短时间内按了没反应，这是按压保护：如果按钮刚好在指针下方变了，这一下会被忽略。
- **Docker 未运行**（Docker not running）：Docker Desktop 已关闭；启动会先打开它。
- **不可用**（Unavailable）附原因：这个平台在这台电脑上还没就绪；按修复步骤操作，然后点 **重新检查**（Check again）。

## 下一步

- [Sandbox](sandbox.md)：Workspace 标签页，以及其中的 Sandbox 和 Workspace。
- [Store](store.md)：这台机器上的一个 Store，以及它的 [Store 标签页](store.md#machine--stores-tab)。
- [组件](components.md)：[机器菜单](components.md#machine-menu)、
  [日志窗格](components.md#log-pane)。

## 源码

`src/client/machines/`：`MachineDetail.tsx`、`machine-tabs.ts`、`MachineFacts.tsx`、
`Overview.tsx`、`HostOverview.tsx`、`HostTabs.tsx`、`Readiness.tsx`、`MachineStats.tsx`、
`SpaceDialog.tsx`、`SpaceViews.tsx`、`SandboxCards.tsx`、`MachineImages.tsx`、`ImageMenu.tsx`、
`images.ts`、`LogPane.tsx`、`parts.tsx`、`Board.tsx`、`Inventory.tsx`、`AddMachineDialog.tsx`、
`controller.ts`、`locale.ts`；Workspace 标签页：`src/client/storage/MachineWorkspaces.tsx`。
主机：`src/host/routes/machines.ts`、`metrics.ts`、`image-loads.ts`。
