# Spec Delta

## Purpose

扩展聊天 agent harness 的 run 创建契约，使 Frigate 可以把管理界面配置的模型参数随 run 下发给 sidecar，同时保留 sidecar 环境变量作为缺省来源，并确保模型密钥不会进入日志、检查点或事件流。

## ADDED Requirements

### Requirement: run 级模型与运行参数由 Frigate 下发

Frigate SHALL 能在创建 run 时把模型配置和运行参数随请求下发给 harness。模型配置 MAY 包含 OpenAI 兼容的 base URL、模型名和 API Key；运行参数 MAY 包含 temperature、max tokens、超时和重试次数。harness MUST 在该 run 中使用请求提供的模型配置和运行参数；请求未提供时 MUST 使用 sidecar 环境变量或现有默认值。该扩展 MUST 保持向后兼容，旧 harness 或旧请求缺少这些字段时 MUST NOT 失败。

harness MUST NOT 在日志、事件流、错误响应、run 元数据或检查点中记录 API Key。不同 run 使用不同模型配置时 MUST 相互隔离，MUST NOT 因共享缓存把一个 run 的密钥或模型用于另一个 run。模型配置无效或无法构建时，系统 MUST 结束该 run 并返回可读错误；harness 不可达时的现有回退规则 MUST 继续适用。

#### Scenario: run 携带模型和运行参数

- **WHEN** Frigate 创建 run 并在请求中提供完整模型配置和运行参数
- **THEN** harness MUST 使用该配置构建或选择模型
- **AND** 该 run MUST 使用请求中的模型名、temperature、max tokens、超时和重试次数
- **AND** 其他 run MUST NOT 被隐式切换到这个模型

#### Scenario: run 未携带模型和运行参数

- **WHEN** Frigate 创建 run 且请求中没有模型配置或运行参数
- **THEN** harness MUST 使用 sidecar 环境变量或现有默认值
- **AND** run MUST 正常创建，不因缺少字段而失败

#### Scenario: 不同模型配置并发运行

- **WHEN** 两个并发 run 使用不同的 base URL、模型名或密钥
- **THEN** 每个 run MUST 使用自己的模型配置
- **AND** 一个 run 的密钥 MUST NOT 出现在另一个 run 的请求、日志或事件中

#### Scenario: 模型配置无效

- **WHEN** 请求中的模型地址不可达、模型名不受支持或密钥无效
- **THEN** harness MUST 结束该 run 并返回可读错误
- **AND** MUST NOT 继续执行该 run 的工具调用
- **AND** MUST NOT 在错误消息中回显 API Key

#### Scenario: API Key 不进入日志或检查点

- **WHEN** harness 记录 run 创建、模型构建、事件流或检查点
- **THEN** 记录中 MUST NOT 包含 API Key
- **AND** 事件流和 run 元数据 MUST NOT 返回 API Key
