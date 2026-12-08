# Proposal

## Why

快速行为研判当前使用“无风险 / 可疑行为或现象 / 严重行为或现象”的较长文案，而核查 AI 分析弹窗和核查列表仍使用“正常 / 需要核查 / 安全隐患”，三处对同一风险等级的表达不一致。快速研判弹窗底部的范围提示还会重复说明早期提示和完整摘要的关系，增加阅读噪音。

## What Changes

- 统一 Review 界面的三级风险文案为：0 无、1 可疑、2 严重。
- 快速行为研判弹窗、核查 AI 分析弹窗、核查列表的严重级别提示统一使用同一套本地化文案。
- 移除快速行为研判弹窗中的范围提示：“这只是早期提示，并非已确认的事件。它不会改变警报严重级别，核查结束时仍会运行完整摘要。”
- 保留现有 Review severity、未核查计数、筛选、数据结构、接口和模型输出语义不变，仅调整展示文案与弹窗内容。
- 更新中英文文案、相关前端测试、e2e 断言和文档说明。

## Capabilities

### New Capabilities

- `review-risk-levels`: 定义 Review 界面统一的三级风险文案，以及快速研判、AI 分析和核查列表使用同一文案来源的展示约束。

### Modified Capabilities

- `genai-behavior-fast-triage`: 快速研判弹窗改为使用统一的三级风险文案，并移除底部范围提示。

## Impact

- 前端组件：`web/src/components/overlay/chip/FastTriageChip.tsx`、`web/src/components/overlay/chip/GenAISummaryChip.tsx`、`web/src/components/player/PreviewThumbnailPlayer.tsx`、`web/src/types/review.ts`。
- 本地化文件：`web/public/locales/en/views/review.json`、`web/public/locales/en/views/events.json`、`web/public/locales/zh-CN/views/review.json`、`web/public/locales/zh-CN/views/events.json`。
- 测试与文档：`web/e2e/specs/fast-triage.spec.ts`、`docs/docs/configuration/genai/review_summaries.md`。
- 不修改后端、API、数据库结构、模型提示词或风险等级判定逻辑。
