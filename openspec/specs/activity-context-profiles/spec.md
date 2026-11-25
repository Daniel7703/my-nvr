# activity-context-profiles Specification

## Purpose

规定 GenAI review 分析所使用的活动上下文如何按场景命名、选择与解析，使同一套部署可以针对住宅室外、室内办公、室内家居、零售、停车场、仓库等不同场景使用各自贴合的活动判定口径，同时保留用自由文本覆盖的能力。

## Requirements

### Requirement: 活动上下文可按名字选择

系统 SHALL 提供一组内置场景模板，并允许配置用模板名选择其中之一，用于生成 review 分析的活动上下文。

#### Scenario: 选择内置模板

- **WHEN** 配置中把活动上下文设为某个内置模板名，例如 `indoor_office`
- **THEN** 该相机的 review 分析 MUST 使用室内办公模板的正文作为活动上下文
- **AND** 运行时配置接口返回的取值 MUST 是模板名而不是展开后的长文本

#### Scenario: 未选择模板

- **WHEN** 配置中没有设置活动上下文
- **THEN** 系统 MUST 使用住宅室外模板
- **AND** 注入 prompt 的正文 MUST 与引入模板库之前的默认文本完全一致

#### Scenario: 每个内置模板都可用

- **WHEN** 配置依次选用 `residential_exterior`、`indoor_office`、`indoor_home`、`retail`、`parking_lot`、`warehouse`、`generic`
- **THEN** 每次加载 MUST 成功
- **AND** 每个模板的正文 MUST 非空

### Requirement: 自由文本覆盖优先于模板

系统 SHALL 允许直接用自由文本指定活动上下文，并在两者同时存在时以自由文本为准。

#### Scenario: 同时配置模板与自由文本

- **WHEN** 活动上下文模板设为 `indoor_office`，同时提供了自由文本
- **THEN** review 分析 MUST 使用自由文本
- **AND** 模板取值 MUST 被忽略

#### Scenario: 仅提供自由文本

- **WHEN** 只提供了自由文本而没有选择模板
- **THEN** review 分析 MUST 使用该自由文本
- **AND** 系统 MUST NOT 回退到任何内置模板

### Requirement: 自定义模板可注册

系统 SHALL 允许在配置中定义自定义模板，并以与内置模板相同的方式按名字选用。

#### Scenario: 使用自定义模板

- **WHEN** 配置中定义了名为 `workshop` 的自定义模板，并把活动上下文设为 `workshop`
- **THEN** review 分析 MUST 使用该自定义模板的正文

#### Scenario: 自定义模板与内置模板重名

- **WHEN** 自定义模板使用了某个内置模板的名字
- **THEN** 内置模板 MUST 优先生效
- **AND** 该自定义模板 MUST NOT 覆盖内置内容

### Requirement: 无法解析的模板名在启动时报错

系统 SHALL 在配置加载阶段拒绝无法解析的活动上下文名字，并在错误信息中列出可用模板名。

#### Scenario: 拼错的模板名

- **WHEN** 活动上下文被设为 `indoor_offce` 且既不是内置模板也不是已注册的自定义模板
- **THEN** 配置加载 MUST 失败
- **AND** 错误信息 MUST 包含该名字与可用模板名列表

#### Scenario: 自由文本不受校验限制

- **WHEN** 活动上下文以自由文本提供
- **THEN** 系统 MUST NOT 对该文本做模板名校验
- **AND** 配置加载 MUST 成功

### Requirement: 模板默认关注点按需生效

系统 SHALL 为各场景模板提供默认关注点，并仅在用户未显式配置关注点时使用。

#### Scenario: 用户未配置关注点

- **WHEN** 选择的模板带有默认关注点且用户没有配置任何关注点
- **THEN** review 分析 MUST 使用该模板的默认关注点
- **AND** 结构化输出 MUST 包含用于报告这些关注点的字段

#### Scenario: 用户已配置关注点

- **WHEN** 用户显式配置了关注点
- **THEN** review 分析 MUST 只使用用户配置的关注点
- **AND** MUST NOT 追加模板的默认关注点

#### Scenario: 模板没有默认关注点

- **WHEN** 所选模板的默认关注点为空且用户也没有配置关注点
- **THEN** 结构化输出 MUST NOT 包含用于报告关注点的字段
- **AND** 其余分析字段 MUST 保持可用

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
