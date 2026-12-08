# review-risk-levels Specification

## Purpose

统一 Review 界面中快速行为研判、AI 分析和核查列表对风险等级的展示，使同一个风险等级在三个入口始终使用同一套简洁的中英文文案。

## Requirements

### Requirement: Review 风险等级文案统一

Review 界面 SHALL 使用同一套三级风险等级文案：0 为“无”，1 为“可疑”，2 为“严重”。快速行为研判弹窗的 `risk_level`、核查 AI 分析弹窗的 `potential_threat_level` 和核查列表的严重级别提示 MUST 使用该文案，并 MUST 在相同等级下显示相同文本。文案 MUST 按当前界面语言本地化；缺少对应本地化文案时 MAY 回退到英文。风险等级文案仅用于展示，MUST NOT 改变 Review 的严重级别、未核查计数、筛选结果或列表数量。

#### Scenario: 三个入口显示相同文案

- **WHEN** 同一个 Review 的风险等级为 0、1 或 2
- **THEN** 快速行为研判弹窗、核查 AI 分析弹窗和核查列表的严重级别提示 MUST 分别显示“无”“可疑”“严重”
- **AND** MUST 按当前界面语言显示对应本地化文案

#### Scenario: 快速研判无风险

- **WHEN** 快速研判结果的 `risk_level` 为 0
- **THEN** 快速研判弹窗 MUST 显示“无”
- **AND** MUST NOT 显示“可疑”或“严重”

#### Scenario: AI 分析有威胁等级

- **WHEN** 核查 AI 分析的 `potential_threat_level` 为 1 或 2
- **THEN** AI 分析弹窗 MUST 分别显示“可疑”或“严重”
- **AND** 核查列表的严重级别提示 MUST 使用相同文案

#### Scenario: 无风险数据

- **WHEN** Review 没有可用的威胁等级或快速研判结果
- **THEN** 相关风险等级字段 MUST 显示“无”
- **AND** MUST NOT 推断为“可疑”或“严重”

#### Scenario: 展示不改变状态

- **WHEN** 用户查看任一风险等级文案
- **THEN** Review 的严重级别、未核查计数和列表数量 MUST 保持不变
- **AND** MUST NOT 发送核查状态更新请求
