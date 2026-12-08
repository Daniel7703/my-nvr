# Design

## Context

See `proposal.md` for motivation. 当前风险等级文案分散在三个位置：

- `FastTriageChip.tsx` 使用 `views/review` 的 `risk.noRisk`、`risk.suspicious`、`risk.serious`。
- `GenAISummaryChip.tsx` 对 0 使用 `common.label.none`，对 1/2 使用 `views/events` 的 `needsReview`、`securityConcern`。
- `PreviewThumbnailPlayer.tsx` 对 1/2 使用同一组 `views/events` 文案。

现有 `views/events` 的 `needsReview` 和 `securityConcern` 已在所有语言中翻译为“需要核查 / 安全隐患”等语义，直接改值会只在部分语言中产生新文案，其他语言仍保留旧文案。快速研判的 `risk.*` 仅存在于 en 和 zh-CN，其他语言已经回退到英文。

## Goals / Non-Goals

**Goals:**

- 三个入口对 0/1/2 显示同一套本地化文案：无 / 可疑 / 严重。
- 快速研判弹窗不再展示范围提示，保留其余字段和帧信息。
- 文案变更不影响 Review 严重级别、计数、筛选和数据结构。

**Non-Goals:**

- 不修改风险等级判定、模型输出、后端 API、数据库或 Review severity 语义。
- 不为所有语言新增人工翻译，仅维护 en 和 zh-CN；其他语言按项目现有约定回退到英文。
- 不重构三个组件的布局或弹窗结构。

## Decisions

### 使用新的共享 i18n 键，而不是改旧键的值

在 `views/events.json` 的 en 和 zh-CN 中新增：

```json
"riskLevel": {
  "none": "None",
  "suspicious": "Suspicious",
  "serious": "Serious"
}
```

中文对应“无 / 可疑 / 严重”。三个组件都通过 `t("riskLevel.none", { ns: "views/events" })` 等显式命名空间读取。

理由：

- 复用 `needsReview` / `securityConcern` 需要修改所有语言文件，否则同一等级在不同语言下会出现旧文案，无法保证一致性。
- 新键只在 en 和 zh-CN 提供，其他语言回退英文，与上一轮新增 `risk.*` 键的约定一致，改动范围可控。
- 放在 `views/events` 是因为现有 Review 威胁等级文案已经位于该命名空间，AI 分析弹窗和列表也已使用显式命名空间读取，不需要再引入新的命名空间。

替代方案：

- 复用 `common.label.none` 作为 0，1/2 使用旧 `views/events` 键。放弃，因为旧键在其他语言中是旧语义，且 0/1/2 没有统一来源。
- 把三级文案放入 `common`。放弃，因为这是 Review 专属词汇，放入通用命名空间会扩大影响面。

### 三个入口统一读取同一组键

- `FastTriageChip.tsx` 的 `FastTriageRiskLevel` 改为读取 `riskLevel.*`，同时把 `useTranslation` 的命名空间改为包含 `views/events`，或直接使用显式 `ns`。
- `GenAISummaryChip.tsx` 的 0/1/2 分支全部改为 `riskLevel.*`，不再分别使用 `common.label.none` 和旧事件键。
- `PreviewThumbnailPlayer.tsx` 的 1/2 分支改为 `riskLevel.*`。
- `web/src/types/review.ts` 的 `THREAT_LEVEL_LABELS` 英文回退值同步改为 `None` / `Suspicious` / `Serious`，仅用于未知等级的兜底。

### 移除范围提示

- 删除 `FastTriageChip.tsx` 弹窗中渲染 `t("scopeNote")` 的节点。
- 从 en 和 zh-CN 的 `views/review.json` 删除 `scopeNote`，并删除不再使用的 `risk` 对象。
- 保留“已分析 N 个预览画面帧”的帧信息，因为它不属于用户要求移除的范围提示。
- e2e 删除范围提示可见断言，改为断言弹窗不包含该文案；中文风险等级断言改为“可疑”，并保留不出现“需要核查”的检查。

### 文案与文档同步

- `docs/docs/configuration/genai/review_summaries.md` 中风险等级文案改为“无 / 可疑 / 严重”，并说明与 AI 分析弹窗、核查列表一致。
- 其他文档如果只描述 `risk_level` 数值语义，不改动。

## Risks / Trade-offs

- [其他语言缺少新键，显示英文] → 遵循项目现有 en/zh-CN 维护约定；后续翻译可只补 `riskLevel.*` 三个键。
- [旧 `needsReview` / `securityConcern` 键保留但不再使用] → 保留键本身以避免影响可能存在的其他引用；只移除本次迁移组件的使用。
- [浏览器缓存旧 locale 命名空间导致仍显示旧文案] → 发布说明中提示硬刷新；e2e 使用全新构建，不受旧缓存影响。
- [0 的文案从“无风险 / None”变为“无 / None”] → 这是用户明确要求的三级统一，语义仍然清晰。

## Migration Plan

1. 更新 en 和 zh-CN 的 `views/events.json`，新增 `riskLevel` 三个键。
2. 更新三个组件读取新键，删除快速研判弹窗范围提示。
3. 删除 `views/review.json` 中不再使用的 `risk` 和 `scopeNote` 键。
4. 更新 `THREAT_LEVEL_LABELS` 兜底文案、e2e 和文档。
5. 运行前端 lint、i18n 提取检查、e2e 相关用例。

回滚时恢复上述组件和 locale 文件即可，无后端或数据迁移。
