# Spec Delta

## ADDED Requirements

### Requirement: 快速研判运行指标采集

系统 SHALL 在快速研判成功返回有效结果后采集该次模型请求的运行指标，并通过 `GET /api/stats` 的 `embeddings` 对象暴露 `fast_triage_speed`（毫秒）和 `fast_triage_events_per_second`（次/秒）。指标 MUST 只统计状态为 `success` 的结果，`timeout`、`failed`、`unavailable` 和 `skipped` MUST NOT 计入。平均耗时 MUST 只包含提交模型请求到返回有效结果的时长，MUST NOT 包含等待 preview 帧或加载帧的时间。指标 MUST 在首次成功样本前省略，MUST 在进程重启后从零开始，且 MUST NOT 改变快速研判结果、Review 数据或既有统计字段。

#### Scenario: 成功结果更新指标

- **WHEN** 一次快速研判成功返回有效结果
- **THEN** 系统 MUST 用本次模型请求耗时更新平均推理时间
- **AND** MUST 增加一次成功完成计数并更新每秒完成次数
- **AND** `GET /api/stats` MUST 返回 `embeddings.fast_triage_speed` 和 `embeddings.fast_triage_events_per_second`

#### Scenario: 非成功结果不计入

- **WHEN** 快速研判以 `timeout`、`failed`、`unavailable` 或 `skipped` 结束
- **THEN** 系统 MUST NOT 更新平均推理时间
- **AND** MUST NOT 增加每秒完成次数

#### Scenario: 耗时不含帧准备

- **WHEN** 快速研判等待 preview 帧或加载帧后才提交模型请求
- **THEN** 记录的平均推理时间 MUST 从提交模型请求时开始计算
- **AND** MUST NOT 包含等待或加载 preview 帧的耗时

#### Scenario: 首次成功前不输出指标

- **WHEN** 当前进程还没有任何成功的快速研判结果
- **THEN** `GET /api/stats` 的 `embeddings` 对象 MUST NOT 包含快速研判统计字段
- **AND** 既有增强功能统计字段 MUST 保持原有行为

### Requirement: 增强功能展示快速研判统计

“设置 -> 运行健康状况 -> 增强功能”统计区域 SHALL 在 `GET /api/stats` 返回快速研判指标后展示“快速行为分析”卡片。卡片 MUST 使用与“核查总结”和“目标描述”一致的两个维度：平均推理时间和每秒推理次数；平均推理时间 MUST 以毫秒数据换算为秒展示，每秒次数 MUST 以次/秒展示。卡片 MUST 复用现有增强功能卡片的阈值图、折线图、更新时间、布局和实时刷新行为。没有快速研判指标时 MUST NOT 显示零值占位卡片，且 MUST NOT 改变其他增强功能卡片或标签页的现有显示条件。

#### Scenario: 有指标时显示两张图

- **WHEN** `GET /api/stats` 返回 `embeddings.fast_triage_speed` 和 `embeddings.fast_triage_events_per_second`
- **THEN** 增强功能统计区域 MUST 显示“快速行为分析”卡片
- **AND** MUST 显示平均推理时间图，单位 MUST 为秒
- **AND** MUST 显示每秒推理次数图，单位 MUST 为次/秒

#### Scenario: 无指标时不显示

- **WHEN** `GET /api/stats` 没有返回快速研判统计字段
- **THEN** 增强功能统计区域 MUST NOT 显示“快速行为分析”卡片
- **AND** MUST NOT 显示零值占位图

#### Scenario: 指标随统计历史更新

- **WHEN** 统计历史或实时统计中出现新的快速研判样本
- **THEN** 卡片 MUST 按现有更新时间刷新两张图
- **AND** MUST 与其他增强功能卡片使用相同的刷新和阈值展示逻辑

#### Scenario: 本地化文案

- **WHEN** 界面语言为英文或简体中文
- **THEN** 卡片标题和两个指标名称 MUST 使用对应语言的本地化文案
- **AND** MUST NOT 显示未翻译的原始统计键名

#### Scenario: 不影响其他增强功能统计

- **WHEN** 快速研判统计卡片显示或隐藏
- **THEN** 语义搜索、人脸识别、车牌识别、核查总结和目标描述卡片 MUST 保持现有显示与数据行为
- **AND** 增强功能标签页的现有可见性条件 MUST 保持不变
