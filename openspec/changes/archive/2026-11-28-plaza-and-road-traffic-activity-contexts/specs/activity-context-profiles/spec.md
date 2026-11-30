# Spec Delta

## Purpose

规定活动上下文模板库中的广场与公路车流场景：让户外公共空间与道路摄像头可以按名字选择贴合的风险判定口径，同时不改变其他场景的行为。

## ADDED Requirements

### Requirement: 广场场景模板可用

系统 SHALL 提供名为 `plaza` 的内置活动上下文模板，其正文与默认关注点覆盖开放广场的人流与公共安全风险。

#### Scenario: 选择广场模板

- **WHEN** 配置 `activity_context: plaza`
- **THEN** 注入 prompt 的正文 MUST 包含人群聚集、无人看管物品、翻越围栏或进入封闭区域、人群冲突等广场判定维度
- **AND** 运行时配置接口 MUST 返回模板名 `plaza` 而不是展开后的长文本

#### Scenario: 广场模板的默认关注点

- **WHEN** 该场景未配置 `additional_concerns`
- **THEN** 结构化输出 MUST 能够报告额外关注点
- **AND** 默认关注点 MUST 覆盖无人看管物品、翻越围栏或进入限制区域、人群冲突三类

### Requirement: 公路车流场景模板可用

系统 SHALL 提供名为 `road_traffic` 的内置活动上下文模板，其正文与默认关注点覆盖公路车流的交通与安全风险。

#### Scenario: 选择公路车流模板

- **WHEN** 配置 `activity_context: road_traffic`
- **THEN** 注入 prompt 的正文 MUST 包含持续车流、车辆长时间停在车道或路肩、行人走上公路、路面障碍或事故等判定维度
- **AND** 运行时配置接口 MUST 返回模板名 `road_traffic` 而不是展开后的长文本

#### Scenario: 公路车流模板的默认关注点

- **WHEN** 该场景未配置 `additional_concerns`
- **THEN** 结构化输出 MUST 能够报告额外关注点
- **AND** 默认关注点 MUST 覆盖车辆长时间停留、行人走上公路、路面障碍或事故三类

#### Scenario: 模板库包含全部场景

- **WHEN** 列举可用模板名
- **THEN** 结果 MUST 同时包含 `residential_exterior`、`indoor_office`、`indoor_home`、`retail`、`parking_lot`、`warehouse`、`subway_station`、`plaza`、`road_traffic`、`generic`

#### Scenario: 其他模板不受影响

- **WHEN** 未显式选择活动上下文
- **THEN** 系统 MUST 继续使用 `residential_exterior`
- **AND** 注入正文 MUST 与引入这两个模板之前完全一致
