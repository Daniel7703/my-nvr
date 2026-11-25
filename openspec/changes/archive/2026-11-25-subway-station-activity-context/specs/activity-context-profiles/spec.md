# Spec Delta

## Purpose

规定活动上下文模板库中的地铁站场景：让地铁站摄像头可以按名字选择贴合站台与轨道风险的口径，同时不改变其他场景的行为。

## ADDED Requirements

### Requirement: 地铁站场景模板可用

系统 SHALL 提供名为 `subway_station` 的内置活动上下文模板，其正文与默认关注点覆盖站台和轨道相关的风险维度。

#### Scenario: 选择地铁站模板

- **WHEN** 配置 `activity_context: subway_station`
- **THEN** 注入 prompt 的正文 MUST 包含站台候车、站台边缘或轨道侵入、闭站后滞留等地铁站判定维度
- **AND** 运行时配置接口 MUST 返回模板名 `subway_station` 而不是展开后的长文本

#### Scenario: 地铁站模板的默认关注点

- **WHEN** 该场景未配置 `additional_concerns`
- **THEN** 结构化输出 MUST 能够报告额外关注点
- **AND** 默认关注点 MUST 覆盖轨道侵入、闭站滞留、遗留物、进入限制区域四类

#### Scenario: 模板库包含全部场景

- **WHEN** 列举可用模板名
- **THEN** 结果 MUST 同时包含 `residential_exterior`、`indoor_office`、`indoor_home`、`retail`、`parking_lot`、`warehouse`、`subway_station`、`generic`

#### Scenario: 其他模板不受影响

- **WHEN** 未显式选择活动上下文
- **THEN** 系统 MUST 继续使用 `residential_exterior`
- **AND** 注入正文 MUST 与引入地铁站模板之前完全一致
