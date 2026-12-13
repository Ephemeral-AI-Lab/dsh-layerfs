<!-- source: 3810951384ee -->
# 存储桶

> **位置：** `LayerFS › 主页 › 存储桶 › <bucket>` · **打开方式：** [主页 › 存储桶](home.md#buckets) 中的存储桶名、导航栏的面包屑切换器、跳转到（**存储桶**（Buckets）分组） · **源码：** 见文末

存储桶是 SQLite Store 备份的地方：连接到这个 home 的 Cloudflare R2 或 S3 兼容（MinIO）存储桶。每份备份是桶里的一个文件，整个 Store 一个对象。存储桶页面回答“里面有什么、每个文件属于哪个 Store、有什么要处理”。它列出每个文件，包括这台电脑上没有任何 Store 使用的文件——这些在 Store 自己的[备份卡片](store.md#backups)里不会出现。

![minio 的存储桶页面，带编号](../img/bucket-page.png)

| # | 组件 | 是什么 |
|---|---|---|
| 1 | 标题 | 提供商标志、名称、**S3 兼容** 或 **Cloudflare R2**，以及 ***ago*检查** |
| 2 | **检查**（Check） | 重新列出存储桶；旁边的 ⋯ 里是 **断开**（Disconnect） |
| 3 | 数字 | **文件**、**大小**（所有文件合计）、**关联的 Store**、**待处理** |
| 4 | 筛选 | **全部** · **待处理** · **已关联** · **未关联**，各带数量 |
| 5 | 行 | 一个文件：名称、它的 Store、状态、大小和保存时间 |
| 6 | 按钮 | 这一行的状态给出的那一个操作 |
| 7 | 没有 Store 使用的文件 | Store 一栏为 **—**，状态为 **未关联**；**恢复为…** 在它的 ⋯ 里 |

标题上方是[导航栏](components.md#nav-bar)：`主页 › 存储桶 › minio`，最后一段可以切换到另一个存储桶。

## 布局

标题、四个数字，然后是一张 **文件**（Files）卡片，以表格列出每个文件。需要处理的行在最前，然后是关联到 Store 的文件，最后是没有 Store 使用的文件；每组内按文件名排序。筛选把表格缩小到其中一组；离开页面后不保留。

页面读取存储视图（`GET /api/storage`）和存储桶的文件（`GET /api/buckets/<bucket>/files`：`backup list --bucket <bucket> --detail`）。从未列出过的存储桶在页面第一次显示时列出一次；之后只有 **检查**、一次备份或一次恢复会再列出它。列出是页面对存储桶发出的唯一请求：大小、状态和历史提示都来自它。

## 标题和数字

| 组件 | 显示什么 | 交互 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 名称 | 提供商标志、名称、提供商、***ago*检查** | — | `home get --with tree`（读取） | 第一次列出前为 **未检查** |
| **检查** | | 按下 → 重新列出存储桶 | `backup list --bucket --detail` | 列出时显示转动的点；某一行的备份进行时不可用 |
| ⋯ | ***name* 的操作** | **断开** → **断开 *name*？**（文件留在存储桶里；关联的 Store 失去关联）→ **断开**，然后回到 主页 › 存储桶 | `backup disconnect` | — |
| **文件** | 存储桶里有多少文件 | — | 列出结果（读取） | 列出前为 **—** |
| **大小** | 所有文件合计 | — | 列出结果中每个文件的 `size` | 列出前为 **—** |
| **关联的 Store** | 这台电脑上有多少 Store 备份到这里 | — | 列出结果中每个文件的 `store` | 列出前为 **—** |
| **待处理** | Store 和副本不一致的已关联文件 | — | 列出结果的 `behind`、`changed`、`missing` | 大于 0 时图标为琥珀色警告，为 0 时为绿色对勾 |
| 无法列出 | 表格上方的 **无法列出** · LayerFS 的原话 | — | — | 只在列出失败后显示；上次的文件保留 |

## 文件

| 组件 | 显示什么 | 交互 → 结果 | LayerFS 调用 | 状态 |
|---|---|---|---|---|
| 筛选 | **全部 *n*** · **待处理 *n*** · **已关联 *n*** · **未关联 *n*** | 按下 → 表格只显示这一组 | — | 这一组为空时显示 **这里没有文件** |
| 文件 | 文件名；存储桶里另有文件的 Branch 头相同时，下方显示 **历史与 *file* 相同**（多个时为 **及另外 *n* 个**；提示里列出全部） | — | 列出结果的 `heads_sha256` | — |
| Store | 关联的 Store，是一个链接 | 按下 → 这个 Store 的页面 | — | 没有 Store 使用的文件为 **—** |
| 状态 | 一个箭头和一个词；含义在提示里 | — | 列出结果（见[状态](#statuses)） | — |
| 大小 | 文件的大小 | — | 列出结果的 `size` | LayerFS 没有给出时为 **—** |
| 保存于 | 文件写入存储桶的时间（提示里是日期） | — | 列出结果的 `modified_at` | — |
| 按钮 | 状态给出的那一个操作 | 见[状态](#statuses) | 同上 | Store 忙碌或另一行的备份进行时不可用，提示里是原因 |
| ⋯ | ***file* 的操作** | **打开 Store**（已关联的文件）、**立即备份**（已是最新的文件）、**恢复为…**（任何还在的文件） | `backup create`、`backup restore` | — |

## 状态

| 状态 | 含义 | 按钮 | LayerFS 调用 |
|---|---|---|---|
| **=** **已是最新**（绿） | 副本与它的 Store 一致 | 无；⋯ › **立即备份** | `backup create <store> <bucket> --file <file>`（作业） |
| **→** **Store 有改动**（蓝） | 这份副本之后 Store 有改动 | **备份** | `backup create <store> <bucket> --file <file>`（作业） |
| **←** **副本较新**（琥珀） | 副本比它的 Store 新 | **恢复** → **恢复 *store*？** → Store 变成这份副本 | `backup restore <bucket> <file> <store>`（作业） |
| **⇄** **两边都有改动**（红） | 上次备份后两边都有改动 | **两者都保留…** → [两者都保留](#modals-opened-here) | `backup create … --file <new>` 或 `backup restore … <new store>` |
| **→** **副本已不在**（红） | Store 关联的文件已从存储桶消失 | **备份…** → 新文件名 | `backup create … --file <new>` |
| **←** **未关联**（灰） | 这台电脑上没有 Store 使用这个文件 | 无；⋯ › **恢复为…** | `backup restore <bucket> <file> <new store>`（作业） |
| **- - -** **未检查**（灰） | LayerFS 无法判断（Store 一边没有读到） | **检查** | `backup list --bucket --detail` |

## 在这里打开的对话框

![恢复为…](../img/bucket-restore-as.png)

| 对话框 | 打开方式 | 询问什么 | LayerFS 调用 | 撤销 |
|---|---|---|---|---|
| 将 *file* 恢复为新的 Store | 行的 ⋯ › **恢复为…**、两者都保留的 **恢复为新的 Store** | **Store 名称**（取自文件名并避开已用名称：*file*-2，…；已用的名称会被拒绝：**已有名为 *name* 的 Store**）。“这台电脑上的一个 SQLite Store。副本留在存储桶里。” **恢复** 启动作业 | `backup restore <bucket> <file> <store>` | 移除新的 Store |
| 保留 *store* 和它的副本 | **两者都保留…** | 两个选择：**备份到新文件**（副本保留，Store 存到它旁边）→ [备份 *store*](store.md#modals-opened-here)，用新文件名；**恢复为新的 Store**（Store 保留，副本在这里成为新的 Store）→ 恢复为…。**继续** 打开下一个对话框 | —（下一个对话框的调用） | — |
| 恢复 *store*？ | **恢复** | 确认：“Store 变成 *bucket* 里的副本 *file*。” **恢复** 启动作业 | `backup restore <bucket> <file> <store>` | — |
| 备份 *store* | **备份…** | 见 [Store › 对话框](store.md#modals-opened-here) | `backup create` | — |
| 断开 *name*？ | ⋯ › **断开** | 文件留在存储桶里；关联它的 Store 会失去关联 | `backup disconnect` | 重新连接 |

![文件的 ⋯ 菜单](../img/bucket-file-menu.png)

## 接下来

- [主页 › 存储桶](home.md#buckets)：所有存储桶，连接存储桶。
- [Store › 备份](store.md#backups)：一个 Store 在每个存储桶里的副本。
- [组件](components.md)：[导航栏](components.md#nav-bar)、[作业卡片](components.md#job-card)。

## 源码

`src/client/storage/`：`BucketPage.tsx`、`backups.ts`（`PAIR`、`bucketRows`、`inFilter`、`sameHistory`）、`Backups.tsx`（`Arrow`）、`BucketDialogs.tsx`（`RestoreAsDialog`、`KeepBothDialog`、`BackUpDialog`）、`bucket-glyph.tsx`、`Backups.module.css`、`dialogs.tsx`、`StoragePage.tsx`（`bucket:` 页面）、`tabs.ts`、`locale.ts`。主机：`src/host/routes/storage.ts`（`listBucket`、`backup`、`restore`）、`router.ts`（`/api/buckets…`）。截图：`tools/guide/shots/bucket.mjs`。
