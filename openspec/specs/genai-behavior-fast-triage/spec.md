# genai-behavior-fast-triage Specification

## Purpose

为已配置的相机在事件早期提供有界、低帧数的行为研判，尽早提示可能发生的摔倒、打架或翻越围栏，并明确要求人工复核。该能力复用现有 GenAI 提供方和 preview 帧，不替代 Review 结束后的完整摘要。

## Requirements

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

### Requirement: 行为输出语义

快速研判结果 SHALL 包含 `possible_fall`、`possible_fight`、`possible_climb`、`possible_fare_evasion` 四类行为。每类行为 MUST 包含是否可能发生、0 到 1 的置信度和简短依据，并汇总 `needs_review`。所有展示和通知文案 MUST 表达“可能发生，需要人工复核”，MUST NOT 表述为已确认事件或已识别身份。

#### Scenario: 输出三类行为

- **WHEN** 模型返回合法 JSON
- **THEN** 结果 MUST 包含 `possible_fall`、`possible_fight`、`possible_climb` 三类行为的状态、置信度和依据
- **AND** 这三类行为的语义 MUST 与扩展前保持一致

#### Scenario: 输出逃票行为

- **WHEN** 模型返回合法 JSON
- **THEN** 结果 MUST 包含 `possible_fare_evasion` 的状态、置信度和依据
- **AND** 任一行为成立时 `needs_review` MUST 为真

#### Scenario: 没有可疑行为

- **WHEN** 四类行为都没有达到模型判定的成立条件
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

### Requirement: 逃票行为覆盖

快速研判 SHALL 把 `possible_fare_evasion` 定义为未支付或未验证票卡而通过闸机、护栏或收费区域的行为，包括尾随他人过闸、贴身通过宽闸机或无障碍闸机、冒用他人票卡，以及未刷卡或未投币直接通过。该行为 MUST 与攀爬翻越区分；没有收费或票卡验证设施的场景 MUST NOT 标记该行为。

#### Scenario: 尾随他人过闸

- **WHEN** 画面显示一人完成刷卡或验证后通过闸机，另一人紧贴其身后在未单独验证的情况下通过
- **THEN** 模型 MUST 把 `possible_fare_evasion` 标记为可能发生
- **AND** `needs_review` MUST 为真

#### Scenario: 通过宽闸机或无障碍闸机

- **WHEN** 行人从宽闸机或无障碍闸机通过，且画面中没有付款、刷卡或票卡验证动作
- **THEN** 模型 MUST 把 `possible_fare_evasion` 标记为可能发生
- **AND** 依据 MUST 描述可见的未验证通过特征

#### Scenario: 没有收费设施

- **WHEN** 画面中没有闸机、收费区域或票卡验证设施
- **THEN** `possible_fare_evasion` MUST 为未检测
- **AND** 其置信度 MUST 不高于 0.5

#### Scenario: 攀爬收费闸机

- **WHEN** 一人攀爬翻越收费闸机，且可见证据表明其目的是逃避付费
- **THEN** `possible_climb` MUST 为可能发生
- **AND** `possible_fare_evasion` MUST 一并标记为可能发生

### Requirement: 历史三类结果兼容展示

前端 SHALL 兼容已存储的只包含三类行为的快速研判结果。缺少 `possible_fare_evasion` 字段时，界面 MUST 继续展示已有三类行为，并 MUST NOT 因字段缺失而报错或推断该行为已经发生。

#### Scenario: 展示旧的三类结果

- **WHEN** Review 中的快速研判结果只有 `possible_fall`、`possible_fight`、`possible_climb`
- **THEN** 详情 MUST 正常展示这三类行为及其依据
- **AND** 缺失的 `possible_fare_evasion` MUST 按未知或未检测处理
- **AND** 页面 MUST NOT 抛出错误

#### Scenario: 新结果包含四类行为

- **WHEN** 快速研判成功并保存新结果
- **THEN** 结果 MUST 同时包含四类行为字段
- **AND** 前端 MUST 展示全部四类行为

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

### Requirement: 快速研判 worker 不阻塞进程关闭

快速研判的模型调用 SHALL 在固定 2 个后台 worker 中执行，worker MUST NOT 阻止进程退出。正常运行期间，快速研判的触发、取帧、超时、重试、冷却、单飞和输出语义 MUST 保持不变。进程关闭时，系统 MUST 停止接受新的快速研判任务、取消尚未开始的任务，并释放对应 Review 的 in-flight 状态；正在执行的模型调用 MUST 在既有模型超时或固定关闭等待时间后放弃等待。系统 MUST NOT 因为 provider 不响应超时而无限阻塞进程退出。

#### Scenario: 关闭时取消排队任务

- **WHEN** 维护进程开始关闭且 fast triage 队列中仍有待处理任务
- **THEN** 系统 MUST 取消这些任务并释放对应 Review 的 in-flight 状态
- **AND** MUST NOT 启动新的快速研判

#### Scenario: 关闭时已有模型调用

- **WHEN** 维护进程关闭时已有快速研判模型调用在执行且 provider 不响应超时
- **THEN** 系统 MUST 在固定关闭等待时间后停止等待
- **AND** 进程退出 MUST NOT 被该 worker 无限阻塞

#### Scenario: 正常运行

- **WHEN** 系统未关闭
- **THEN** 快速研判 MUST 继续使用固定的 2 个 worker
- **AND** 既有触发、重试、冷却、超时和输出行为 MUST 保持不变
