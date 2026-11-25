# indoor-review-analysis Specification

## Purpose

规定室内办公部署下 GenAI Review 分析采用的活动口径、输出风格、关注点来源与告警范围，使分析结果贴合办公场景，并让关注点能够进入结构化输出与时间线复盘。

## Requirements

### Requirement: 室内办公口径生效

部署配置 SHALL 为全局 Review 分析选择室内办公场景模板。

#### Scenario: 默认解析为室内办公模板

- **WHEN** 读取运行中的全局 `review.genai` 配置
- **THEN** `activity_context` MUST 为 `indoor_office`
- **AND** 生成的描述 MUST NOT 出现 driveway、porch、包裹等住宅室外词汇

#### Scenario: 相机继承全局口径

- **WHEN** 某相机没有单独配置 `activity_context`
- **THEN** 该相机 MUST 使用全局的 `indoor_office` 模板

### Requirement: 时序信息可供描述引用

分析 SHALL 使用带帧号与动作标注的帧序列，使描述可以表达动作先后与次数。

#### Scenario: 描述包含时序

- **WHEN** 一个片段内人员先坐下后起身
- **THEN** 生成的描述 MUST 能表达这两次动作的先后顺序
- **AND** 相机配置中的 `frame_mode` MUST 为 `annotated_frames`

#### Scenario: 摘要保持简洁

- **WHEN** 生成 Review 摘要
- **THEN** 输出 MUST 使用简洁风格，不逐条否定与场景无关的行为
- **AND** `response_style` MUST 为 `concise`

### Requirement: 关注点可被报告与复盘

分析 SHALL 使用模板自带的关注点，使结构化输出包含关注点字段，时间线复盘可以筛选出值得关注的活动。

#### Scenario: 使用模板默认关注点

- **WHEN** 部署未配置 `additional_concerns`
- **THEN** MUST 使用 `indoor_office` 模板的默认关注点
- **AND** 结构化输出 MUST 包含用于报告关注点的字段

#### Scenario: 复盘不再恒为空

- **WHEN** 某时间段内出现非工作时间的未识别人员
- **THEN** 该片段 MUST 被关注点或威胁级别筛选命中
- **AND** 复盘接口 MUST NOT 一律返回没有发现关注点

### Requirement: 告警范围与场景一致

告警标签 SHALL 只包含场景中真实会出现且值得提醒的对象。

#### Scenario: 室内对象不触发告警

- **WHEN** 画面中出现杯子
- **THEN** 该检测 MUST NOT 生成 alert
- **AND** `review.alerts.labels` MUST 只包含 `person`

#### Scenario: 人员仍触发告警

- **WHEN** 画面中出现人员并满足告警条件
- **THEN** MUST 正常生成 alert

### Requirement: 提供者角色与实际能力一致

GenAI 提供者的角色声明 SHALL 与其实际支持的能力一致。

#### Scenario: 不支持向量化的提供者不声明该角色

- **WHEN** 读取 `genai.volce.roles`
- **THEN** MUST NOT 包含 `embeddings`
- **AND** 语义搜索 MUST 继续使用本地向量模型
