# genai-description-resource-bounds Specification

## Purpose

为对象描述和完整 review 描述提供有界、可关闭的 GenAI 执行能力，限制队列、线程、图像体积和请求时长，避免慢请求或事件洪峰造成无界内存增长。

## Requirements

### Requirement: 描述任务使用固定大小 worker 池

系统 SHALL 使用固定大小的 worker 池执行对象描述和 review 描述，worker 数量 MUST 在 2 到 4 之间并在启动时确定。系统 MUST NOT 为每个 event 或 review 新建线程，也不得在池外执行完整描述任务。

#### Scenario: 事件洪峰

- **WHEN** 短时间内到达大量对象事件或 review 描述请求
- **THEN** 同时执行描述任务的 worker 数 MUST NOT 超过配置的上限
- **AND** 系统 MUST NOT 为每个 event 或 review 创建独立线程

#### Scenario: 重新生成描述

- **WHEN** 用户请求重新生成某个 event 或 review 的描述
- **THEN** 该任务 SHALL 进入同一个有界 worker 池
- **AND** MUST NOT 绕过池上限直接创建新线程

### Requirement: 待处理描述任务有硬上限

待处理描述任务 SHALL 有硬上限。队列满时，系统 MUST 合并同一 event 或 review 的任务，或丢弃最旧的待处理任务；MUST NOT 无限增长，并 MUST 记录合并或丢弃的数量和原因。

#### Scenario: 队列满且存在重复任务

- **WHEN** 待处理队列已达到上限，且新请求对应的 event 或 review 已有待处理任务
- **THEN** 系统 MUST 合并为一个待处理任务，保留最新请求
- **AND** MUST NOT 增加队列长度

#### Scenario: 队列满且任务各不相同

- **WHEN** 待处理队列已达到上限，且新请求对应的事件或 review 均不在队列中
- **THEN** 系统 MUST 丢弃最旧的待处理任务后接纳新任务，或拒绝新任务
- **AND** MUST 记录丢弃或拒绝的原因
- **AND** MUST NOT 让队列超过硬上限

### Requirement: 同一对象或 Review 最多一个进行中描述

同一 event 或 review SHALL 最多有一个待处理描述任务和一个进行中描述任务。新的 early、finalize 或 regeneration 请求 MUST 合并到该任务，不得并发调用模型处理同一对象。

#### Scenario: early 与 finalize 连续触发

- **WHEN** 同一 event 的 early 描述尚未执行完成，finalize 又请求描述
- **THEN** 系统 MUST 只保留一个待处理描述任务
- **AND** MUST NOT 并发调用模型处理同一 event

#### Scenario: 进行中再次请求

- **WHEN** 某个 event 或 review 的描述正在执行，又收到新的描述请求
- **THEN** 系统 SHALL 在当前任务完成后最多再执行一次最新请求
- **AND** MUST NOT 为每次请求各执行一次模型调用

### Requirement: 入队前压缩缩略图

描述缩略图 SHALL 在入队前缩放并压缩。单张缩略图高度 MUST NOT 超过 320 像素，JPEG quality MUST NOT 超过 85。队列 MUST 只保存压缩后的字节和必要元数据，MUST NOT 保存原始 YUV 帧或未压缩图像。

#### Scenario: 缩略图入队

- **WHEN** 对象或 review 描述任务进入队列
- **THEN** 队列中的缩略图高度 MUST 不超过 320 像素
- **AND** 编码质量 MUST 不超过 85
- **AND** 队列 MUST NOT 持有原始 YUV 帧

#### Scenario: 大尺寸帧

- **WHEN** 输入帧的分辨率高于描述所需尺寸
- **THEN** 系统 MUST 在入队前完成缩放
- **AND** MUST NOT 把原始尺寸的图像留在队列中

### Requirement: 描述请求使用有界图像快照

early request SHALL 使用当前 event 或 review 的有界缩略图快照，MUST NOT 复制完整的缩略图历史。每个 event 或 review 送交模型的图像数量 MUST 有固定上限。

#### Scenario: early request 不复制全部历史

- **WHEN** 某个 event 已累积多张缩略图并触发 early 描述
- **THEN** 系统 MUST 只使用当前有界快照
- **AND** MUST NOT 为 early request 深拷贝完整的缩略图列表

#### Scenario: 图像数量超过上限

- **WHEN** 可用的缩略图数量超过单个 event 或 review 的上限
- **THEN** 系统 MUST 按固定策略截断到上限
- **AND** MUST NOT 把全部图像送入模型请求

### Requirement: 对象描述使用明确超时和有限重试

对象描述请求 SHALL 使用 10 至 15 秒的明确超时，`max_retries` MUST 为 0 或 1。系统 MUST NOT 让对象描述继承 120 秒的客户端默认超时。review 描述和 fast triage MUST 保持各自的现有超时语义。

#### Scenario: 提供方响应缓慢

- **WHEN** 对象描述请求超过配置的短超时仍未完成
- **THEN** 系统 MUST 中止本次请求并释放 worker
- **AND** MUST 记录超时原因

#### Scenario: 不继承默认超时

- **WHEN** 对象描述开始执行
- **THEN** 请求 MUST 使用 10 至 15 秒的超时值
- **AND** MUST NOT 使用 120 秒的默认值

### Requirement: 对象描述连续失败后熔断

对象描述 SHALL 在连续 3 次失败后熔断 120 秒。熔断期间 MUST 跳过对象描述并记录原因。冷却结束后 SHALL 允许一次半开探测，成功则恢复，失败则重新冷却。熔断 MUST NOT 阻止 review 描述或 fast triage。

#### Scenario: 连续失败触发熔断

- **WHEN** 对象描述连续失败达到 3 次
- **THEN** 系统 MUST 进入熔断状态
- **AND** 在 120 秒冷却期内 MUST 跳过新的对象描述请求

#### Scenario: 半开探测成功

- **WHEN** 冷却期结束且对象描述请求成功
- **THEN** 系统 SHALL 关闭熔断并恢复正常描述

#### Scenario: 半开探测失败

- **WHEN** 冷却期结束后的探测请求失败
- **THEN** 系统 MUST 重新进入冷却期
- **AND** MUST NOT 立即继续尝试对象描述

#### Scenario: Review 描述不受影响

- **WHEN** 对象描述处于熔断状态
- **THEN** review 描述和 fast triage MUST 仍可正常执行
- **AND** MUST NOT 因对象描述熔断而被跳过

### Requirement: 描述 worker 可干净关闭

描述 worker 池 SHALL 支持关闭：停止接收新任务、取消待处理任务、在有限时间内等待进行中任务，并在超时后退出。关闭过程 MUST NOT 阻塞进程退出。

#### Scenario: 关闭时仍有待处理任务

- **WHEN** 服务停止时队列中仍有待处理描述任务
- **THEN** 系统 MUST 停止接收新任务
- **AND** MUST 取消待处理任务并记录数量

#### Scenario: 关闭时仍有进行中请求

- **WHEN** 服务停止时仍有 GenAI 请求正在执行
- **THEN** 系统 SHALL 在有限等待时间内等待其结束
- **AND** 超时后 MUST 继续退出，不得无限阻塞

### Requirement: 描述资源状态可观测

系统 SHALL 记录描述资源状态，包括队列深度、活跃 worker 数、合并或丢弃任务数、超时数和熔断状态。日志 MUST NOT 包含缩略图内容、提示词全文或凭据。

#### Scenario: 队列压力

- **WHEN** 队列达到上限并发生合并或丢弃
- **THEN** 系统 MUST 记录队列深度、合并或丢弃数量及原因

#### Scenario: 熔断状态变化

- **WHEN** 对象描述进入、探测或退出熔断状态
- **THEN** 系统 MUST 记录状态变化和连续失败次数
- **AND** MUST NOT 在日志中写入缩略图内容或凭据
