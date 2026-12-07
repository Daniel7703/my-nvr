# Spec Delta

## ADDED Requirements

### Requirement: 快速行为研判配置字段与默认值

配置界面 SHALL 在 Review 的 GenAI 分区提供快速行为研判配置，写入 `review.genai.fast_triage`。字段 MUST 包含启用开关、限制区域、冷却秒数和复核通知开关；默认值 MUST 分别为关闭、空列表、60 秒和关闭。相机级限制区域 MUST 以该相机已定义的区域作为多选项，空选择表示不限制区域。所有标签与帮助文案 MUST 使用现有 i18n 机制，不得硬编码在组件中。

#### Scenario: 显示默认配置

- **WHEN** 用户打开尚未配置快速行为研判的 Review GenAI 分区
- **THEN** 启用开关 MUST 处于关闭状态
- **AND** 限制区域 MUST 为空
- **AND** 冷却秒数 MUST 为 60
- **AND** 复核通知开关 MUST 处于关闭状态

#### Scenario: 选择限制区域

- **WHEN** 用户在相机配置中打开限制区域选择
- **THEN** 选项 MUST 来自该相机已定义的区域
- **AND** 选中的区域 MUST 以字符串列表写入 `review.genai.fast_triage.required_zones`

#### Scenario: 清空限制区域

- **WHEN** 用户取消选择全部限制区域
- **THEN** 系统 MUST 保存空列表
- **AND** 界面 MUST 说明空列表表示任何区域都可触发

#### Scenario: 保存配置

- **WHEN** 用户修改快速行为研判字段并保存
- **THEN** 启用状态、区域、冷却秒数和通知开关 MUST 写入对应配置键
- **AND** 既有 Review GenAI 配置 MUST 保持不变

### Requirement: 快速行为研判配置校验与提示

配置界面 SHALL 校验快速行为研判配置：冷却秒数 MUST 为非负整数且不超过 3600；限制区域 MUST 只接受非空字符串。启用快速行为研判但缺少 descriptions 模型时，界面 MUST 显示可读警告，但 MUST NOT 阻止用户保存其他配置。启用通知时，界面 MUST 说明通知只用于 alert 级别且需要复核的结果。

#### Scenario: 冷却秒数越界

- **WHEN** 用户输入负数、非整数或大于 3600 的冷却秒数
- **THEN** 界面 MUST 显示校验错误
- **AND** MUST NOT 保存该无效值

#### Scenario: 缺少 descriptions 模型

- **WHEN** 用户启用快速行为研判但没有配置 descriptions 模型
- **THEN** 界面 MUST 显示可读警告
- **AND** 用户仍 MUST 能保存配置

#### Scenario: 通知说明

- **WHEN** 用户查看复核通知开关
- **THEN** 界面 MUST 说明它只影响 alert 级别且 `needs_review` 为真的快速研判结果
- **AND** MUST 说明该通知不会创建新的告警

#### Scenario: 配置文案国际化

- **WHEN** 用户切换界面语言
- **THEN** 快速行为研判的字段标签、帮助文本、校验错误和警告 MUST 使用对应语言
- **AND** MUST NOT 回退为硬编码英文或原始配置键名
