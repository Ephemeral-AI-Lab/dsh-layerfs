<!-- source: 98d9942dab08 -->
# 诊断

> **位置：** 没有自己的页面。诊断从主页、机器页、Store 页和机器的 Workspace 标签页上的按钮和菜单项启动，结果显示在 Center 页面顶部的 **诊断栏** 里 · **源码：** 见文末

LayerFS 为它管理的每一类东西都准备了一个诊断：主目录、机器、Store 和 Sandbox。诊断会检查它负责的东西
以及其下的一切，然后说出它发现了什么。在这里，你按一下想检查的东西旁边的按钮，诊断运行期间你一直留在
那个页面上。诊断结束后，诊断栏显示 LayerFS 的结论：没有问题，或者用 LayerFS 自己的话逐条列出问题。
打开页面从不运行诊断，[主目录检查](#home-checks)里说的那次主目录检查除外。

![主目录诊断的启动位置：1 诊断此主机、2 刷新](../img/health-overview.png)

| # | 组件 | 说明 |
|---|---|---|
| 1 | **诊断此主机**（Diagnose this host） | 在 `LayerFS › 主页` 的机器标签页、标签栏右端：运行主目录的诊断 |
| 2 | 刷新 | 在头部卡片里：重新读取主页，并重新运行主目录的诊断 |

## 启动诊断

每个按钮经由主机运行一个诊断，只运行一次（`POST /api/doctor/runs`）。正在检查的东西不会被检查两次：
再按一次只会跟上已经在跑的那次。按钮运行期间显示一个旋转的圆点，结束前不可用。

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| **诊断此主机**（Diagnose this host） | 一个对勾和它的文字，在主页的机器标签页上（[主页 › 机器](home.md#machines)） | 按下 → 运行主目录的诊断；诊断栏先显示 **正在诊断 此主机…**（Diagnosing This host…），然后是结果 | `home doctor --detail --full --progress` | 运行期间显示一个旋转的圆点；按下被拒绝时，悬停提示写明原因 |
| 刷新 | 主页头部卡片里的一个环形箭头（[主页 › 头部卡片](home.md#head-card)） | 按下 → 主页重新读取它的 Store、项目和机器，并重新运行主目录的诊断；不显示诊断栏 | 主页的各项读取，以及 `home doctor --detail --full --progress` | 运行期间显示一个圆点和 **Home 检查正在运行**（Home checks are running）；悬停提示以 **检查于 *ago***（Checked *ago*）结尾 |
| **诊断**（Diagnose，机器） | 机器页 ⋯ 菜单里的一项（**机器操作**，Machine actions，[组件 › 机器菜单](components.md#machine-menu)）；主机这台机器的概览上、以及机器需要你处理时主页上它的预览里，是 **运行诊断**（Run diagnostics） | 按下 → 运行那台机器的诊断；诊断栏写明 **机器 *name***（Machine *name*） | `machine doctor --detail --full --progress -- <machine>` | 同上 |
| **检查完整性**（Check integrity） | Store 页头部 **健康状况**（Health）后面的一个链接（[Store](store.md)） | 按下 → 运行那个 Store 的诊断；诊断栏写明 **Store *name*** | `store doctor --detail --full --progress -- <store>` | 同上 |
| **诊断**（Diagnose，Sandbox） | Sandbox ⋯ 菜单里的一项（***sandbox* 的更多操作**，More for *sandbox*：**挂载 Workspace**（Mount a Workspace）、**诊断**（Diagnose）、**删除**（Delete）），在机器页的 Workspace 标签页上（[机器 › Workspace](machine.md#workspaces)） | 按下 → 运行那个 Sandbox 的诊断；诊断栏写明 **Sandbox *name*** | `sandbox doctor --detail --full --progress -- <sandbox>` | 同上 |
| **Diagnose *machine*** | 一个[修复按钮](components.md#fix-buttons)，出现在 LayerFS 给出的机器修复就是运行它的诊断时 | 按下 → 运行那台机器的诊断，和 **诊断** 一样 | `machine doctor --detail --full --progress -- <machine>` | — |

诊断只读取。它什么都不改，这里也没有任何东西会运行修复：LayerFS 给出修复时，显示这个问题的页面会带上它
（见[修复按钮](components.md#fix-buttons)）。

## 诊断栏

![Store 页上按 检查完整性（2）之后的诊断栏（1）](../img/health-store.png)

诊断栏位于每个 Center 页面的[导航栏](components.md#nav-bar)下方。它显示从这个窗口启动的最新一次诊断，
所以再按一次就会替换它；你在 Center 页面之间移动时它一直留着，直到你关掉它。

| 组件 | 显示内容 | 操作 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 1 诊断栏 | 一个圆点和一行字：**正在诊断 *what*…**（Diagnosing *what*…），然后是 ***what*：没有发现问题。**（*what*: no problems found.）、***what*：1 个问题。**（*what*: 1 problem.）或 ***what*：*n* 个问题。**（*what*: *n* problems.）。有计数时，下面每个问题一行：它涉及的节点（`store:lab`、`machine:docker`……）和 LayerFS 的消息 | — | 这次运行的 `doctor-run` 事件（自己不发调用） | 运行期间为灰色，带一个移动的圆点；没有问题为绿色；有问题为琥珀色；其中有错误时为红色 |
| ***what*：诊断没有结果（*reason*）。**（*what*: the doctor gave no answer (*reason*).） | 红色：诊断结束了但没有结果，并写明原因（超时、被停止，或 LayerFS 拒绝了） | 再按一次按钮即可重试 | — | — |
| × | **关闭**（Close） | 按下 → 诊断栏消失；这次运行的结果仍是主机为那个东西保存的最新结果 | —（本地） | — |
| 2 **检查完整性**（Check integrity） | 启动这次运行的按钮 | 见[启动诊断](#starting-a-doctor) | `store doctor` | — |

主目录的诊断里 *what* 是 **此主机**（This host），其他诊断里是种类加名称（**Store hostmode-demo**、
**机器 docker**（Machine docker）、**Sandbox box**）。

## 主目录检查

主页会自己运行一次主目录的诊断：在主机还没有它的结果时（主机启动后第一次打开主页），以及每次按头部卡片的
刷新时。这次运行不显示诊断栏：唯一的迹象是运行期间刷新按钮上的圆点，以及悬停提示里的 **检查于 *ago***
（Checked *ago*）。页面自己就能显示的问题（任务失败、机器无响应、Store 损坏），不管有没有跑过诊断，
都会出现在[头部卡片的状态行](home.md#head-card)上。

## 变体

- **诊断用时太长** 会被主机停止，并报告为没有结果，附原因。再按一次即可重试。
- **同时运行多个诊断。** 主机一次最多运行四个诊断调用；诊断栏跟随你最新启动的那一个。

## 在此打开的对话框

没有。诊断运行前什么都不问，诊断栏也不是对话框。

## 状态与信号

- **诊断按钮上有旋转的圆点**：它的诊断正在运行；结束前按钮不可用。
- **诊断栏为灰色**：正在运行。**绿色**：什么都没发现。**琥珀色** 或 **红色**：逐行读一下；
  如果 LayerFS 给出了修复，修复在那个东西自己的页面上。
- **刷新按钮带圆点**：主目录检查正在运行。

## 接下来

- [主页](home.md)：**诊断此主机** 和刷新。
- [机器](machine.md)：⋯ › **诊断**，以及 Workspace 标签页上的 Sandbox 菜单。
- [Store](store.md)：**检查完整性**。
- [日志](logs.md)：按下按钮后运行的诊断调用。

## 源码

`src/client/doctor/Doctor.tsx`（诊断按钮、诊断栏）、`use-doctor-count.ts`
（主目录检查）、`locale.ts`。按钮：`src/client/storage/HomeOverview.tsx`、
`StorePage.tsx`、`StoreSummary.tsx`、`MachineWorkspaces.tsx`、`src/client/machines/MachineDetail.tsx`、
`Board.tsx`。主机：`src/host/routes/doctor.ts`。共享：`src/shared/doctor.ts`。截图：
`tools/guide/shots/health.mjs`。
