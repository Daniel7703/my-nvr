## ADDED Requirements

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
