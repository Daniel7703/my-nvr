# chat-agent-memory Specification

## Purpose

定义聊天助手的长期记忆：存储后端与向量维度约束、按用户与会话隔离、记忆工具的读写语义，以及记忆不改变 Frigate 状态与不泄露内容的要求。

## Requirements

### Requirement: 记忆存储后端与向量维度对齐
记忆 SHALL 使用项目既有的向量存储能力持久化。记忆表的向量维度 MUST 与当前配置的 embeddings 模型输出一致，维度不匹配时系统 MUST 在启动或迁移时报错，MUST NOT 静默写入。

#### Scenario: 维度一致时正常工作
- **WHEN** embeddings 模型输出维度与记忆表维度一致
- **THEN** 记忆的写入与检索 MUST 正常工作

#### Scenario: 维度不匹配时报错
- **WHEN** embeddings 模型输出维度与记忆表维度不一致
- **THEN** 系统 MUST 报错并拒绝使用记忆功能，MUST NOT 写入维度不匹配的数据

### Requirement: 记忆按用户与会话隔离
记忆 MUST 按用户与会话隔离。检索 MUST 只返回当前用户且属于当前会话的记忆，MUST NOT 跨用户或跨会话返回。

#### Scenario: 不返回其他用户的记忆
- **WHEN** 用户 A 检索记忆
- **THEN** 结果 MUST NOT 包含用户 B 的记忆

#### Scenario: 不返回其他会话的记忆
- **WHEN** 检索当前会话的记忆
- **THEN** 结果 MUST NOT 包含其他会话的记忆

### Requirement: recall_memory 工具语义
系统 SHALL 提供 recall_memory 工具，按查询返回相关记忆条目及其相似度。无匹配时 MUST 返回空结果，MUST NOT 返回错误。

#### Scenario: 有匹配时返回条目
- **WHEN** 智能体用与某条记忆相关的查询调用 recall_memory
- **THEN** 系统 MUST 返回该记忆条目及其相似度

#### Scenario: 无匹配时返回空结果
- **WHEN** 查询与任何记忆都不相关
- **THEN** 系统 MUST 返回空结果而不是错误

#### Scenario: 令牌无效时拒绝
- **WHEN** 调用未携带有效 run 令牌
- **THEN** 系统 MUST 拒绝该调用并返回可读错误

### Requirement: save_memory 工具语义
系统 SHALL 提供 save_memory 工具，把一条记忆写入当前用户与当前会话范围。写入后该记忆 MUST 立即可被检索。内容为空或超过长度上限时 MUST 返回可读错误。

#### Scenario: 写入后立即可检索
- **WHEN** 智能体调用 save_memory 写入一条记忆
- **THEN** 随后用相关查询调用 recall_memory MUST 能返回该记忆

#### Scenario: 空内容被拒绝
- **WHEN** 写入的记忆内容为空
- **THEN** 系统 MUST 返回可读错误且 MUST NOT 写入

#### Scenario: 超长内容被拒绝
- **WHEN** 写入的记忆内容超过长度上限
- **THEN** 系统 MUST 返回可读错误且 MUST NOT 写入

### Requirement: 记忆工具在两种权限模式下都可用
记忆工具 SHALL 在只读与完全权限两种模式下都暴露，因为它们不修改 Frigate 状态。

#### Scenario: 只读模式暴露记忆工具
- **WHEN** run 权限模式为只读
- **THEN** 工具列表 MUST 包含 recall_memory 与 save_memory

#### Scenario: 完全权限模式暴露记忆工具
- **WHEN** run 权限模式为完全权限
- **THEN** 工具列表 MUST 包含 recall_memory 与 save_memory

### Requirement: 记忆不改变 Frigate 状态
记忆的写入与删除 MUST NOT 修改任何摄像头、事件、导出或配置状态。

#### Scenario: 写入记忆不改动系统状态
- **WHEN** 智能体写入或删除一条记忆
- **THEN** 摄像头、事件、导出与配置状态 MUST 保持不变

### Requirement: 记忆内容不进入日志
系统 MUST NOT 在日志中记录记忆正文或 run 令牌。

#### Scenario: 写入记忆时日志不含正文
- **WHEN** 智能体写入一条记忆
- **THEN** 日志 MUST NOT 包含该记忆的正文

#### Scenario: 工具调用日志不含令牌
- **WHEN** 系统记录一次记忆工具调用
- **THEN** 日志 MUST NOT 包含 run 令牌

### Requirement: 记忆可删除
系统 SHALL 允许用户删除自己的记忆条目或清空当前会话的记忆。删除后该记忆 MUST NOT 再被检索到。

#### Scenario: 删除后不可检索
- **WHEN** 用户删除一条记忆
- **THEN** 之后用相关查询检索 MUST NOT 返回该记忆

#### Scenario: 不能删除他人的记忆
- **WHEN** 用户尝试删除不属于自己会话的记忆
- **THEN** 系统 MUST 拒绝该操作
