# Spec Delta

## MODIFIED Requirements

### Requirement: 早期触发不等待 Review 结束

系统 SHALL 在 Review 的 new 或 update 阶段评估快速研判触发条件，不得等待 Review 的告警或检测 cutoff。触发条件 MUST 要求至少一个活跃的人物跟踪，并满足以下任一条件：配置的限制区域与 Review 区域相交，或同时存在至少两个人物跟踪。系统 MUST 在至少 4 张 preview 帧可用后发起尝试；等待窗口内帧数不足时 MUST 放弃本次尝试，并在仍有剩余尝试次数时按重试策略调度下一次尝试。

#### Scenario: 人物进入限制区域

- **WHEN** Review 中包含人物，且人物所在区域与配置的限制区域相交
- **THEN** 系统 SHALL 在 Review 尚未结束时评估快速研判
- **AND** MUST NOT 等待 Review 结束

#### Scenario: 两人同时出现

- **WHEN** Review 中同时存在至少两个人物跟踪
- **THEN** 系统 SHALL 把该 Review 视为可触发
- **AND** 两个人物跟踪作为两人互动的低成本近似，不要求额外的距离模型

#### Scenario: 帧数不足

- **WHEN** 触发条件满足但在等待窗口内不足 4 张 preview 帧
- **THEN** 系统 MUST 放弃本次尝试
- **AND** MUST 记录可读的状态，不得使用不足的帧发起请求
- **AND** 若仍有剩余尝试次数，MUST 按配置的重试间隔调度下一次尝试

#### Scenario: 没有人物或区域不匹配

- **WHEN** Review 中没有人物跟踪，或配置了限制区域但 Review 区域不相交
- **THEN** 系统 MUST NOT 发起快速研判

### Requirement: 快速研判时延上限

系统 SHALL 在后台执行快速研判，并按相机配置的单次总预算和模型超时结束；默认总预算 MUST 为 16 秒，默认模型超时 MUST 为 10 秒。系统 MUST 设置硬超时；超时后 MUST 记录超时状态并丢弃迟到的模型结果。快速研判 MUST NOT 延长 Review 生命周期或延迟完整摘要。

#### Scenario: 正常返回

- **WHEN** 模型在配置的模型超时内返回合法结果
- **THEN** 系统 MUST 保存快速研判结果
- **AND** 实际耗时 MUST 记录在结果中

#### Scenario: 模型超时

- **WHEN** 模型在配置的模型超时内没有返回结果
- **THEN** 系统 MUST 把状态记录为超时
- **AND** 迟到的响应 MUST NOT 覆盖该状态或触发通知

#### Scenario: 使用相机配置的预算

- **WHEN** 相机配置了自定义的模型超时和总预算
- **THEN** 系统 MUST 使用该相机的配置执行本次尝试
- **AND** 总预算 MUST 覆盖取帧和模型调用，且 MUST 大于模型超时

#### Scenario: 不阻塞 Review

- **WHEN** 快速研判正在等待帧或模型响应
- **THEN** Review 维护、结束和完整摘要 MUST 继续独立运行

### Requirement: 去重与冷却

系统 SHALL 保证同一相机同一时刻最多有一个在途快速研判请求。同一 Review 最多进行 `max_attempts` 次尝试（默认 5 次），首次尝试后按 `retry_interval`（默认 60 秒）周期重试，直到出现 `needs_review=true`、达到最大次数或 Review 结束。同一相机在冷却窗口内 MUST NOT 发起新请求；同一 Review 的行为通知 MUST 只发送一次，最新一次尝试的结果 MUST 覆盖旧结果。

#### Scenario: 相机已有在途请求

- **WHEN** 同一相机已有快速研判在等待帧或等待模型
- **THEN** 新的触发 MUST 被忽略或合并
- **AND** MUST NOT 启动第二个并发模型请求

#### Scenario: 周期重试

- **WHEN** 一次尝试以超时、失败、跳过或无行为结论结束，且仍有剩余尝试次数
- **THEN** 系统 MUST 在配置的重试间隔后再次评估该 Review
- **AND** 每次重试 MUST 使用最新的 Review 数据和当前相机配置

#### Scenario: 命中后停止

- **WHEN** 某次尝试返回 `needs_review=true`
- **THEN** 系统 MUST 停止为该 Review 调度新的尝试
- **AND** MUST 保留该次结果

#### Scenario: 达到最大次数

- **WHEN** 同一 Review 的尝试次数达到 `max_attempts`
- **THEN** 系统 MUST 停止重试
- **AND** MUST 保留最后一次结果和状态

#### Scenario: 冷却窗口内再次触发

- **WHEN** 同一相机在冷却窗口内再次满足触发条件
- **THEN** 系统 MUST NOT 发起新的快速研判
- **AND** 已有结果 MUST 保持可用

#### Scenario: 同一 Review 重复更新

- **WHEN** 同一 Review 因对象或区域变化收到多次 update
- **THEN** 系统 MUST 合并最新数据，且 MUST NOT 启动并发的第二请求
- **AND** 最终 MUST 只保留最新一次尝试的快速研判结果

#### Scenario: 重试后通知去重

- **WHEN** 同一 Review 的多次尝试中只有一次返回 `needs_review=true`
- **THEN** 系统 MUST 只发送一次快速研判通知
- **AND** 后续尝试 MUST NOT 重复通知

## ADDED Requirements

### Requirement: 快速研判请求级关闭 thinking

快速研判请求 MUST 显式以 `enable_thinking=false` 调用 descriptions 模型。OpenAI provider MUST 把该值合并到请求的 `extra_body`，并 MUST 保留运行时配置中的其他字段。该设置 MUST 只作用于快速研判，不得改变 chat 或完整 Review 描述的 thinking 行为。

#### Scenario: 快速研判请求携带关闭 thinking

- **WHEN** 系统发起快速研判模型请求
- **THEN** 请求 MUST 包含 `enable_thinking=false`
- **AND** 该值 MUST 通过 OpenAI 请求的 `extra_body` 发送

#### Scenario: 聊天与完整描述不受影响

- **WHEN** 系统发起 chat 或完整 Review 描述请求
- **THEN** 这些请求的 thinking 行为 MUST 保持原有配置或默认值
- **AND** MUST NOT 被快速研判的请求级设置强制覆盖

### Requirement: 快速研判禁用 SDK 自动重试

快速研判的模型调用 MUST 禁用 OpenAI SDK 的自动重试（`max_retries=0`），使一次尝试在自身超时后尽快释放 worker。除快速研判外的 GenAI 调用 MUST 保持现有重试策略。

#### Scenario: 快速研判超时后不重试

- **WHEN** 快速研判的模型请求超时
- **THEN** OpenAI SDK MUST NOT 自动重试
- **AND** 系统 MUST 尽快记录超时状态并释放该次尝试占用的 worker

#### Scenario: 其他调用保留重试

- **WHEN** 完整 Review 描述或 chat 请求超时
- **THEN** 这些调用 MUST 继续使用现有的 SDK 重试策略

### Requirement: 长时间 Review 周期性重新研判

系统 SHALL 在 Review 持续期间周期性重新评估快速研判，而不是只在首次 new 或 update 时尝试。每次重试 MUST 使用该 Review 的最新数据和当前相机配置；Review 结束后 MUST 停止调度，且 MUST NOT 为该 Review 启动新的尝试。

#### Scenario: 长时间 Review 后续出现行为

- **WHEN** 一条 Review 持续超过重试间隔，且后续帧出现可疑行为
- **THEN** 系统 MUST 在后续尝试中重新读取最新 preview 帧并研判
- **AND** 结果 MUST 写入该 Review 的快速研判数据

#### Scenario: Review 结束

- **WHEN** Review 进入结束状态
- **THEN** 系统 MUST 取消尚未触发的重试
- **AND** MUST NOT 为该 Review 启动新的尝试

#### Scenario: 配置变更

- **WHEN** 相机在 Review 期间修改了快速研判配置
- **THEN** 后续重试 MUST 使用当前的启用状态、重试间隔、最大次数、模型超时和总预算
- **AND** 关闭快速研判后 MUST 停止调度新尝试

#### Scenario: 新 update 到达

- **WHEN** 重试计划已存在时同一 Review 又收到 update
- **THEN** 系统 MUST 更新该 Review 的最新数据
- **AND** MUST NOT 启动并发的第二请求

### Requirement: 快速研判尝试结果一致性

每次快速研判尝试 MUST 使用唯一标识。只有当前尝试的结果可以写入 Review；旧尝试的迟到结果 MUST 被丢弃。新结果 MUST 覆盖同一 Review 的旧快速研判数据，同时 MUST 保留已有 `metadata`、对象、区域和其他 Review 数据。

#### Scenario: 旧尝试迟到

- **WHEN** 旧尝试在更新的一次尝试开始后才返回
- **THEN** 系统 MUST 丢弃旧尝试的结果
- **AND** MUST NOT 覆盖当前尝试的状态或结果

#### Scenario: 新结果覆盖旧结果

- **WHEN** 同一 Review 的后续尝试成功返回
- **THEN** 新的快速研判结果 MUST 覆盖旧结果
- **AND** MUST 更新状态、时间、耗时和行为数据

#### Scenario: 保留其他 Review 数据

- **WHEN** 系统写入新的快速研判结果
- **THEN** 已有完整摘要 `metadata`、对象、区域和其他 Review 数据 MUST 保持不变
