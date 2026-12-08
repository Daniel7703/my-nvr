# Tasks

## 1. 共享风险等级文案

- [x] 1.1 在 `web/public/locales/en/views/events.json` 和 `web/public/locales/zh-CN/views/events.json` 的 `riskLevel` 对象中新增 `none`、`suspicious`、`serious` 三个键，英文为 `None` / `Suspicious` / `Serious`，中文为 `无` / `可疑` / `严重`；用 `python3 -m json.tool` 验证两个文件可解析且三个键存在。
- [x] 1.2 将 `web/src/types/review.ts` 的 `THREAT_LEVEL_LABELS` 英文兜底文案改为 `None` / `Suspicious` / `Serious`；用 `rg -n 'Normal|Needs review|Security concern' web/src/types/review.ts` 确认旧文案不再出现在该映射中。

## 2. 三个入口统一读取共享文案

- [x] 2.1 修改 `web/src/components/overlay/chip/FastTriageChip.tsx` 的 `FastTriageRiskLevel`，对 0/1/2 分别读取 `t(\"riskLevel.none\", { ns: \"views/events\" })`、`t(\"riskLevel.suspicious\", { ns: \"views/events\" })`、`t(\"riskLevel.serious\", { ns: \"views/events\" })`；用 `rg -n 'risk\\.(noRisk|suspicious|serious)' web/src/components/overlay/chip/FastTriageChip.tsx` 确认旧键无残留。
- [x] 2.2 修改 `web/src/components/overlay/chip/GenAISummaryChip.tsx` 的 `aiThreatLevel`，0/1/2 全部读取 `riskLevel.*`，不再使用 `common.label.none`、`needsReview` 或 `securityConcern`；用 `rg -n 'needsReview|securityConcern|label\\.none' web/src/components/overlay/chip/GenAISummaryChip.tsx` 确认无残留。
- [x] 2.3 修改 `web/src/components/player/PreviewThumbnailPlayer.tsx` 的严重级别提示，1/2 分别读取 `riskLevel.suspicious` 和 `riskLevel.serious`；用 `rg -n 'needsReview|securityConcern' web/src/components/player/PreviewThumbnailPlayer.tsx` 确认旧键无残留。
- [x] 2.4 确认三个组件都使用显式 `ns: \"views/events\"`，避免依赖各自的主命名空间；用 `rg -n 'riskLevel' web/src/components/overlay/chip/FastTriageChip.tsx web/src/components/overlay/chip/GenAISummaryChip.tsx web/src/components/player/PreviewThumbnailPlayer.tsx` 核对每个分支均带命名空间。

## 3. 移除快速研判范围提示

- [x] 3.1 删除 `web/src/components/overlay/chip/FastTriageChip.tsx` 中渲染 `t(\"scopeNote\")` 的节点，保留帧数量信息；用 `rg -n 'scopeNote' web/src/components/overlay/chip/FastTriageChip.tsx` 确认无残留。
- [x] 3.2 从 `web/public/locales/en/views/review.json` 和 `web/public/locales/zh-CN/views/review.json` 删除 `scopeNote` 与不再使用的 `risk` 对象；用 `rg -n 'scopeNote|\"noRisk\"|\"suspicious\"|\"serious\"' web/public/locales/en/views/review.json web/public/locales/zh-CN/views/review.json` 确认无残留。
- [x] 3.3 用 `rg -n '早期提示|This is an early hint|scopeNote' web/src web/public/locales/en web/public/locales/zh-CN` 确认前端和 en/zh-CN 文案中不再存在该范围提示。

## 4. 测试、i18n 与文档

- [x] 4.1 更新 `web/e2e/specs/fast-triage.spec.ts`：删除范围提示可见断言，改为断言弹窗不包含该提示；中文风险等级断言改为“可疑”，并保留不出现“需要核查”的检查；运行该 spec 的相关用例并确认通过。
- [x] 4.2 更新 `docs/docs/configuration/genai/review_summaries.md`，把快速研判风险等级文案改为“无 / 可疑 / 严重”，并说明与核查 AI 分析弹窗、核查列表一致；用 `rg -n '无风险|可疑行为或现象|严重行为或现象' docs/docs/configuration/genai/review_summaries.md` 确认旧的长文案已替换。
- [x] 4.3 运行 `npm run i18n:extract` 同步 locale 键，再运行 `npm run i18n:extract:ci` 确认提取结果稳定；确认删除的 `risk` 和 `scopeNote` 不会被重新写回。

## 5. 集成验证

- [x] 5.1 在 `web/` 运行 `npm run lint`，确认无新增 lint 错误。
- [x] 5.2 在 `web/` 运行 `npm run build`，确认 TypeScript 检查和构建成功。
- [x] 5.3 在开发页面分别打开快速研判弹窗、核查 AI 分析弹窗和核查列表提示，确认 0/1/2 均显示“无 / 可疑 / 严重”，快速研判弹窗不再显示范围提示，且 Review 严重级别、未核查计数和列表数量未变化。

## Workflow follow-up

- 在项目评审通过后归档本变更。
- 未明确要求时不要提交或推送。
