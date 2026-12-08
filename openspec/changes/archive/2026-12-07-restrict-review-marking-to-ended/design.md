# Design

## Context

核查状态按用户保存在后端。核查页面默认隐藏 `has_been_reviewed` 为真的项目，右上角的待核查数量按“总数减已核查数”计算。当前有两个入口会在用户没有明确核查意图时改变状态：

- 批量标记：`markItemsAsReviewed` 的普通按钮路径会过滤 `end_time`，但键盘 `r` 传入的 `selectedReviews` 没有过滤；同时本地缓存按 severity 批量写入，可能把未提交的活动核查也标记为已核查。
- 悬停预览：`PreviewThumbnailPlayer` 把 `setReviewed` 传给预览组件，`ScrubbablePreview` 在播放超过 50%、超过 100%、轮播到中点或最后一帧、手动拖动进度条时调用它，已结束的核查会被自动标记。

这会导致活动告警被隐藏，或者告警数量在用户没有操作的情况下自行减少。需要把“哪些核查可以批量标记”和“哪些交互可以改变核查状态”收敛为明确规则。

## Goals / Non-Goals

### Goals

- 批量标记只作用于已结束且尚未核查的项目，覆盖按钮、键盘和已选项目路径。
- API 请求、SWR 缓存更新和计数刷新使用同一组核查 ID。
- 悬停预览的播放进度、轮播进度和手动拖动进度条不再改变核查状态。
- 保留用户的明确操作：点击核查卡片、点击批量按钮、移动端左滑。
- 增加端到端测试覆盖批量标记范围和悬停预览不标记。

### Non-Goals

- 不改变单条核查点击后的标记语义。
- 不改变后端 `POST /api/reviews/viewed` 契约、数据库结构或按用户保存状态的机制。
- 不重新设计核查列表、严重级别或已核查筛选器。
- 不处理 `ReviewCard`、`ReviewActionGroup`、`AnimatedEventCard` 等其他组件的标记入口。

## Decisions

### 1. 在 `markItemsAsReviewed` 内统一计算可标记集合

候选项目取 `itemsToMarkReviewed`（键盘或已选项目路径）或 `currentItems`（普通批量按钮路径）。对候选项目统一过滤：

- `end_time` 必须为真；
- `has_been_reviewed` 必须为假；
- 按 `id` 去重。

如果没有符合条件的项目，函数直接返回，不发送请求，也不修改缓存。

这样把规则放在共享函数内，而不是只在按钮的显示条件里过滤，键盘 `r` 和任何后续批量入口都会自动受到保护。

备选方案是只在按钮点击处过滤 `currentItems`。该方案无法覆盖 `selectedReviews` 路径，因此不采用。

### 2. API 请求与缓存更新使用同一个 ID 集合

先构造唯一的 `reviewList`，再用它发送 `POST /api/reviews/viewed`。请求成功后再更新 SWR 缓存，且只更新 ID 在 `reviewList` 中的项目，不再按 severity 批量标记。

更新完成后保留现有的 `reloadData()`，并通过 `updateSegments()` 在存在日期范围时刷新列表。请求失败时不提前修改本地状态，避免界面显示与后端不一致。

备选方案是继续按 severity 更新缓存。该方案会误标记未提交的活动核查，因此不采用。

### 3. 预览组件移除自动标记能力

从 `PreviewContent`、`VideoPreview` 和 `InProgressPreview` 的 props 中移除 `setReviewed`，并删除以下自动调用：

- 播放进度超过 50%；
- 播放进度超过 100%；
- 轮播到最后一帧；
- 轮播到中点；
- 手动拖动进度条。

`PreviewThumbnailPlayer` 中的 `handleSetReviewed` 仅保留给移动端左滑这一明确手势，并继续要求 `end_time` 为真且尚未核查。

备选方案是保留 `setReviewed` prop，只在调用处加条件。该方案仍会把“播放进度”当成核查意图，后续容易重新引入隐式标记，因此不采用。

### 4. 端到端测试通过请求拦截验证行为

在 `web/e2e/specs/review.spec.ts` 增加混合数据场景：一个活动警报和两个已结束警报，拦截 `POST **/api/reviews/viewed`，点击批量按钮后断言请求体只包含两个已结束 ID，活动警报仍在列表中。

增加已选活动项目的键盘路径测试：通过 Ctrl 点击选中活动核查，按 `r`，断言没有发出 `reviews/viewed` 请求。

在预览相关测试中模拟预览帧和缩略图，悬停并等待播放进度变化，断言没有发出 `reviews/viewed` 请求。测试路由需要返回与请求后状态一致的数据，避免 `reloadData()` 把已标记项目重新带回列表。

## Risks / Trade-offs

- 保留移动端左滑标记。左滑是明确手势，但如果产品希望预览区域完全不改变状态，需要再单独移除。
- 缓存只在请求成功后更新，批量标记的视觉反馈会比当前乐观更新稍晚。该取舍避免请求失败时出现假已核查状态。
- `reloadData()` 会重新请求列表。端到端测试如果只返回静态数据，可能覆盖本地缓存更新结果，因此测试路由需要模拟已核查后的列表。
- 现有 `Events.tsx` 中处理 WebSocket `new`、`update`、`end` 的未提交改动必须保留，本变更只调整批量标记和预览标记逻辑。

## Migration Plan

无。该变更只涉及前端行为，不需要数据迁移或配置变更。

## Open Questions

无。
