# Proposal

## Why

核查页面的批量按钮会把当前列表中尚未结束的核查也提交为已核查，导致正在进行的告警被隐藏，用户刷新页面后误以为告警丢失。同时，悬停预览在播放进度超过阈值时会自动把已结束的核查标记为已核查，用户没有执行明确的核查动作，警报计数却会自行下降。需要让核查状态只由用户的明确操作改变，并且批量操作只作用于已经结束的核查。

## What Changes

- 批量标记为已核查时，只提交和更新 `end_time` 不为空的核查；仍在进行的核查 MUST 保持未核查状态并继续显示。
- 悬停预览不再因为播放进度、轮播进度或手动拖动进度条而自动标记核查。
- 保留用户明确操作触发的标记行为，例如点击核查卡片进入查看，以及点击批量标记按钮。
- 批量标记后的列表缓存、警报计数和接口请求 MUST 使用同一组已结束核查 ID，避免本地显示与后端状态不一致。
- 增加前端端到端测试，覆盖活动核查不会被批量标记，以及悬停预览不会改变核查状态。

## Capabilities

### New Capabilities

- `review-marking`: 规定核查状态的标记来源、批量标记的适用范围，以及悬停预览不得隐式改变核查状态。

### Modified Capabilities

无。

## Impact

- 前端代码：`web/src/pages/Events.tsx`、`web/src/views/events/EventView.tsx`、`web/src/components/player/PreviewThumbnailPlayer.tsx`、`web/src/components/preview/ScrubbablePreview.tsx`。
- 前端测试：`web/e2e/specs/review.spec.ts` 及必要的预览相关测试。
- API：继续使用现有 `POST /api/reviews/viewed`，不修改后端接口、数据库结构或权限。
- 行为：活动核查不再被批量标记；悬停预览不再隐式标记已结束核查。明确点击和批量按钮仍可标记已结束核查。
