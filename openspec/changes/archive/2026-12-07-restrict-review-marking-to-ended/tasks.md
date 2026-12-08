# Tasks

## 1. 批量标记范围

- [x] 1.1 在 `web/src/pages/Events.tsx` 的 `markItemsAsReviewed` 中统一计算候选集合：从 `itemsToMarkReviewed ?? currentItems` 取项，过滤 `end_time` 为真且 `has_been_reviewed` 为假的项目，按 ID 去重；没有可标记项时提前返回。验证：`npx tsc --noEmit` 和 `npx eslint src/pages/Events.tsx` 通过。
- [x] 1.2 批量标记只使用 1.1 得到的 ID 集合发送 `POST /api/reviews/viewed`，请求成功后按 ID 更新 SWR 缓存，再调用现有的 `reloadData()` 和可选的 `updateSegments()`；请求失败时不修改缓存。验证：代码检查确认缓存更新不再按 severity 匹配，且 1.3 的请求体断言通过。
- [x] 1.3 在 `web/e2e/specs/review.spec.ts` 增加混合数据测试：一个活动警报和两个已结束警报，拦截 `POST **/api/reviews/viewed`，点击批量按钮后断言请求体只包含两个已结束 ID，活动警报仍显示在列表中。验证：`npm run e2e:build && npx playwright test --config e2e/playwright.config.ts e2e/specs/review.spec.ts --grep "bulk mark"` 通过。
- [x] 1.4 在 `web/e2e/specs/review.spec.ts` 增加已选活动核查的键盘路径测试：通过 Meta 点击选中活动核查，按 `r`，拦截 `reviews/viewed` 并断言没有发出请求。验证：`npm run e2e:build && npx playwright test --config e2e/playwright.config.ts e2e/specs/review.spec.ts --grep "active review bulk"` 通过。

## 2. 预览不再自动标记

- [x] 2.1 从 `web/src/components/player/PreviewThumbnailPlayer.tsx` 的 `PreviewContent` 和 `web/src/components/preview/ScrubbablePreview.tsx` 的 `VideoPreview`、`InProgressPreview` 中移除 `setReviewed` prop，并删除播放超过 50%、超过 100%、最后一帧、轮播中点和手动拖动进度条时的自动调用；保留移动端左滑这一明确手势。验证：`npx tsc --noEmit` 和 `npx eslint src/components/player/PreviewThumbnailPlayer.tsx src/components/preview/ScrubbablePreview.tsx` 通过。
- [x] 2.2 在 `web/e2e/specs/preview-rollover.spec.ts` 增加悬停预览测试：模拟预览帧和缩略图，悬停并等待进度变化，拦截 `reviews/viewed` 并断言没有发出请求，核查状态保持不变。验证：`npm run e2e:build && npx playwright test --config e2e/playwright.config.ts e2e/specs/preview-rollover.spec.ts` 通过。

## 3. 集成验证

- [x] 3.1 运行前端完整检查，确认批量标记和预览改动没有引入类型、lint 或构建问题。验证：`npm run build`、`npm run lint`、`npx tsc --noEmit` 均通过。
- [x] 3.2 运行核查和预览相关端到端测试，确认活动核查不会被批量标记，悬停预览不会发出 `reviews/viewed` 请求。验证：`npm run e2e:build && npx playwright test --config e2e/playwright.config.ts e2e/specs/review.spec.ts e2e/specs/preview-rollover.spec.ts` 通过。
