# Spec Delta

## Purpose

为已配置的相机在事件早期提供有界、低帧数的行为研判，尽早提示可能发生的摔倒、打架或翻越围栏，并明确要求人工复核。该能力复用现有 GenAI 提供方和 preview 帧，不替代 Review 结束后的完整摘要。

## ADDED Requirements

### Requirement: 快速行为研判按相机启用

快速行为研判 SHALL 由相机级配置单独控制，默认关闭。只有配置启用且存在可用的 descriptions 模型时，系统才可以发起快速研判请求；启用快速研判 MUST NOT 依赖完整 Review 摘要开关，也不得在未配置模型时静默调用。

#### Scenario: 默认关闭

- **WHEN** 相机配置没有启用快速行为研判
- **THEN** 系统 MUST NOT 为该相机发起快速研判请求
- **AND** Review 和完整摘要行为 MUST 保持不变

#### Scenario: 启用且模型可用

- **WHEN** 相机启用快速行为研判且存在 descriptions 模型
- **THEN** 系统 SHALL 按触发条件评估该相机的 Review
- **AND** 即使完整 Review 摘要开关关闭，快速研判仍可独立运行

#### Scenario: 未配置模型

- **WHEN** 相机启用快速行为研判但没有可用的 descriptions 模型
- **THEN** 系统 MUST 把结果状态记录为不可用
- **AND** MUST NOT 发起模型请求或阻塞 Review

### Requirement: 早期触发不等待 Review 结束

系统 SHALL 在 Review 的 new 或 update 阶段评估快速研判触发条件，不得等待 Review 的告警或检测 cutoff。触发条件 MUST 要求至少一个活跃的人物跟踪，并满足以下任一条件：配置的限制区域与 Review 区域相交，或同时存在至少两个人物跟踪。系统 MUST 在至少 4 张 preview 帧可用后发起请求；在等待窗口内帧数不足时 MUST 放弃本次请求。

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
- **THEN** 系统 MUST 放弃本次快速研判
- **AND** MUST 记录可读的状态，不得使用不足的帧发起请求

#### Scenario: 没有人物或区域不匹配

- **WHEN** Review 中没有人物跟踪，或配置了限制区域但 Review 区域不相交
- **THEN** 系统 MUST NOT 发起快速研判

### Requirement: 有界 preview 帧输入

快速研判 SHALL 只读取 Review 开始时间到当前时间之间最近的 4 到 6 张 preview 帧，按时间顺序发送，帧高约 180p。系统 MUST NOT 为快速研判执行录像抽帧、读取 recordings 或触发 ffmpeg，也不得让帧读取阻塞 Review 维护循环。

#### Scenario: 使用最近 preview 帧

- **WHEN** 快速研判获得足够 preview 帧
- **THEN** 系统 MUST 只选择最近的 4 到 6 张
- **AND** 帧 MUST 按时间顺序排列

#### Scenario: 不读取录像

- **WHEN** 快速研判运行
- **THEN** 系统 MUST NOT 调用录像抽帧或读取 recordings
- **AND** MUST NOT 持有完整摘要使用的抽帧锁

#### Scenario: 没有 preview 帧

- **WHEN** 等待窗口结束时没有任何可用 preview 帧
- **THEN** 系统 MUST 跳过本次请求并记录状态
- **AND** MUST NOT 回退到录像抽帧

### Requirement: 快速研判时延上限

快速研判 SHALL 在后台执行，并在触发后 12 秒内以成功或超时状态结束。系统 MUST 设置硬超时；超时后 MUST 记录超时状态并丢弃迟到的模型结果。快速研判 MUST NOT 延长 Review 生命周期或延迟完整摘要。

#### Scenario: 正常返回

- **WHEN** 模型在 12 秒内返回合法结果
- **THEN** 系统 MUST 保存快速研判结果
- **AND** 实际耗时 MUST 记录在结果中

#### Scenario: 模型超时

- **WHEN** 模型在 12 秒内没有返回结果
- **THEN** 系统 MUST 把状态记录为超时
- **AND** 迟到的响应 MUST NOT 覆盖该状态或触发通知

#### Scenario: 不阻塞 Review

- **WHEN** 快速研判正在等待帧或模型响应
- **THEN** Review 维护、结束和完整摘要 MUST 继续独立运行

### Requirement: 行为输出语义

快速研判结果 SHALL 只包含 `possible_fall`、`possible_fight`、`possible_climb` 三类行为。每类行为 MUST 包含是否可能发生、0 到 1 的置信度和简短依据，并汇总 `needs_review`。所有展示和通知文案 MUST 表达“可能发生，需要人工复核”，MUST NOT 表述为已确认事件或已识别身份。

#### Scenario: 输出三类行为

- **WHEN** 模型返回合法 JSON
- **THEN** 结果 MUST 包含三类行为的状态、置信度和依据
- **AND** 任一行为成立时 `needs_review` MUST 为真

#### Scenario: 没有可疑行为

- **WHEN** 三类行为都没有达到模型判定的成立条件
- **THEN** `needs_review` MUST 为假
- **AND** 系统 MUST NOT 生成需要复核的通知

#### Scenario: 非法或矛盾输出

- **WHEN** 模型输出缺少必需字段、置信度越界或行为字段不合法
- **THEN** 系统 MUST 把本次结果记录为失败
- **AND** MUST NOT 展示部分行为结果

### Requirement: 快速结果独立于完整摘要

快速研判结果 SHALL 写入 Review 数据的独立字段，与完整摘要的 `metadata` 分离。写入快速结果时 MUST 保留已有 `metadata`、对象、区域和其他 Review 数据。快速研判 MUST NOT 修改 Review severity、增加告警标签、创建告警或替代完整摘要。

#### Scenario: 快速结果与完整摘要共存

- **WHEN** 同一 Review 先有快速结果，之后完整摘要完成
- **THEN** 两者 MUST 同时保留在 Review 数据中
- **AND** 完整摘要 MUST NOT 覆盖快速结果

#### Scenario: 不改变严重级别

- **WHEN** 快速研判发现可疑行为
- **THEN** Review 的 severity MUST 保持不变
- **AND** MUST NOT 新增告警标签或单独创建告警

#### Scenario: 快速研判结束后写入

- **WHEN** 快速研判结果在 Review 结束后才完成
- **THEN** 系统 MAY 把结果合并到该 Review 的数据
- **AND** MUST NOT 重新打开 Review 或改变其结束时间

### Requirement: 去重与冷却

系统 SHALL 保证同一相机同一时刻最多有一个在途快速研判请求，同一 Review 最多保存一个最终快速研判结果。同一相机在冷却窗口内 MUST NOT 重复发起请求；同一行为的复核通知 MUST 只发送一次。

#### Scenario: 相机已有在途请求

- **WHEN** 同一相机已有快速研判在等待帧或等待模型
- **THEN** 新的触发 MUST 被忽略或合并
- **AND** MUST NOT 启动第二个并发模型请求

#### Scenario: 冷却窗口内再次触发

- **WHEN** 同一相机在冷却窗口内再次满足触发条件
- **THEN** 系统 MUST NOT 发起新的快速研判
- **AND** 已有结果 MUST 保持可用

#### Scenario: 同一 Review 重复更新

- **WHEN** 同一 Review 因对象或区域变化收到多次 update
- **THEN** 系统 MUST 只保留一个最终快速研判结果
- **AND** MUST NOT 为同一行为重复发送通知

### Requirement: 失败隔离与状态

快速研判 SHALL 使用明确的状态区分成功、超时、失败、不可用和跳过。失败或超时 MUST NOT 返回部分候选或影响 Review 的其余处理；下一次符合条件且不在冷却窗口内的 Review MUST 可以重新尝试。

#### Scenario: 模型请求失败

- **WHEN** 模型请求返回错误或网络异常
- **THEN** 系统 MUST 把状态记录为失败
- **AND** MUST NOT 写入部分行为结果

#### Scenario: 后续 Review 重试

- **WHEN** 一次快速研判失败且冷却窗口已过
- **THEN** 后续满足触发条件的 Review MUST 可以发起新的请求

#### Scenario: 失败不影响完整摘要

- **WHEN** 快速研判失败或超时
- **THEN** Review 结束后的完整摘要路径 MUST 继续正常工作
- **AND** 不得因为快速研判失败而取消完整摘要

### Requirement: 快速结果展示与通知

系统 SHALL 在 Review 时间线和详情中展示快速研判状态与可疑行为，使用“可能发生，需要人工复核”的文案，并与已确认事件和完整摘要区分。通知 SHALL 为可选功能，仅在相机启用快速研判通知、Review severity 为 alert 且 `needs_review` 为真时发送；通知 MUST 复用现有通知渠道和冷却规则，不得创建新的告警。

#### Scenario: 时间线和详情展示

- **WHEN** Review 存在成功的快速研判结果
- **THEN** 时间线和详情 MUST 显示其状态和可疑行为
- **AND** 文案 MUST 明确为可能性并提示人工复核

#### Scenario: 需要复核时通知

- **WHEN** 相机启用快速研判通知，severity 为 alert 且 `needs_review` 为真
- **THEN** 系统 MUST 发送一次快速研判通知
- **AND** 通知 MUST 链接到对应 Review

#### Scenario: 不需要复核或未启用通知

- **WHEN** `needs_review` 为假、severity 不是 alert，或相机未启用快速研判通知
- **THEN** 系统 MUST NOT 发送快速研判通知

### Requirement: 完整 Review 摘要保留

快速行为研判 MUST NOT 替代、缩短或取消 Review 结束后的完整 GenAI 摘要。完整摘要 SHALL 继续使用现有的 recordings、annotated_frames、帧上限和配置开关，并在快速研判成功、失败或超时后都按原路径生成。

#### Scenario: 快速成功后仍生成完整摘要

- **WHEN** Review 结束且完整摘要已启用
- **THEN** 系统 MUST 继续生成完整摘要
- **AND** 完整摘要 MUST 保留原有的观察、场景和威胁等级字段

#### Scenario: 快速失败后仍生成完整摘要

- **WHEN** Review 结束且快速研判失败或超时
- **THEN** 系统 MUST 继续生成完整摘要
- **AND** 快速研判状态 MUST 单独保留
