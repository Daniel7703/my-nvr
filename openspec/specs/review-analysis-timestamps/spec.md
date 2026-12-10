# review-analysis-timestamps Specification

## Purpose

定义 AI 分析摘要与快速行为研判结果的完成时间来源、持久化和本地化展示规则，帮助用户判断分析结果的新旧程度，并兼容缺少时间戳的历史数据。

## Requirements

### Requirement: AI 分析摘要记录服务端完成时间

当完整 Review 摘要成功生成并通过验证时，系统 SHALL 在 Review 元数据中写入服务端完成时间 `generated_at`，单位为 Unix 秒。该字段 MUST 由服务端在生成完成时填充，MUST NOT 来自模型输出或提示词响应。现有 `time` 字段 MUST 继续表示活动开始时间。历史摘要缺少 `generated_at` 时 MUST 保持可读取。

#### Scenario: 成功生成摘要写入完成时间

- **WHEN** 完整 Review 摘要成功生成并通过验证
- **THEN** 持久化的 Review 元数据 MUST 包含接近当前时间的 `generated_at`
- **AND** `generated_at` MUST 使用 Unix 秒

#### Scenario: 模型输出不能提供完成时间

- **WHEN** 模型返回的摘要内容包含 `generated_at` 或提示词 schema 请求该字段
- **THEN** 系统 MUST 忽略模型提供的值
- **AND** 系统 MUST 使用服务端生成完成时的时间

#### Scenario: 摘要生成失败

- **WHEN** 完整 Review 摘要在生成或验证阶段失败
- **THEN** 系统 MUST NOT 写入伪造的完成时间

#### Scenario: 历史摘要缺少完成时间

- **WHEN** 系统读取没有 `generated_at` 的历史 Review 摘要
- **THEN** 摘要 MUST 保持可读取
- **AND** 现有 `time` 字段 MUST 继续表示活动开始时间

### Requirement: AI 分析弹窗展示本地化完成时间

AI 分析弹窗 SHALL 在 Review 元数据包含有效的 `generated_at` 时展示分析完成时间。时间 MUST 按当前界面语言和浏览器本地时区格式化，MUST NOT 直接显示原始 Unix 秒值。字段缺失或值无效时 MUST 隐藏该字段，MUST NOT 影响其他摘要内容。

#### Scenario: 展示分析完成时间

- **WHEN** 用户打开包含有效 `generated_at` 的 AI 分析弹窗
- **THEN** 弹窗 MUST 展示本地化的分析完成时间
- **AND** 该时间 MUST 与 `generated_at` 对应的本地时间一致

#### Scenario: 历史数据隐藏完成时间

- **WHEN** 用户打开缺少 `generated_at` 的历史 AI 分析弹窗
- **THEN** 弹窗 MUST NOT 展示分析完成时间
- **AND** 标题、描述、分值和关注点 MUST 保持正常展示

#### Scenario: 无效时间值隐藏完成时间

- **WHEN** Review 元数据中的 `generated_at` 不是有限数值
- **THEN** 弹窗 MUST NOT 展示分析完成时间
- **AND** 页面 MUST NOT 抛出错误

### Requirement: 快速行为研判弹窗展示完成时间

快速行为研判弹窗 SHALL 在结果包含有效的 `generated_at` 时展示本地化的分析完成时间，覆盖成功和所有非成功终态结果。前端归一化 MUST 保留有限数值的 `generated_at`。字段缺失或值无效时 MUST 隐藏该字段，MUST NOT 影响状态、原因或其他字段。

#### Scenario: 成功结果展示完成时间

- **WHEN** 用户打开包含有效 `generated_at` 的成功快速研判结果
- **THEN** 弹窗 MUST 展示本地化的分析完成时间
- **AND** 标题、描述、分值和风险等级 MUST 保持正常展示

#### Scenario: 非成功终态展示完成时间

- **WHEN** 快速研判结果为失败、超时、不可用或跳过，且包含有效 `generated_at`
- **THEN** 弹窗 MUST 展示分析完成时间
- **AND** 状态和可读说明 MUST 保持正常展示

#### Scenario: 历史结果隐藏完成时间

- **WHEN** 用户打开缺少 `generated_at` 的历史快速研判结果
- **THEN** 弹窗 MUST NOT 展示分析完成时间
- **AND** 其他可用字段 MUST 保持正常展示

#### Scenario: 无效时间值隐藏完成时间

- **WHEN** 快速研判结果中的 `generated_at` 不是有限数值
- **THEN** 弹窗 MUST NOT 展示分析完成时间
- **AND** 页面 MUST NOT 抛出错误
