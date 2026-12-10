# chat-conversations Specification

## Purpose

定义会话、消息与思考块的服务端持久化：`conversation_id` 作为唯一权威来源、客户端只发送新消息的请求形态、会话管理端点、按创建者隔离访问、待决审批的可恢复性，以及数据库迁移要求。

## Requirements

### Requirement: 会话服务端持久化
系统 SHALL 在服务端持久化会话、消息与思考块。`conversation_id` MUST 是会话状态的唯一权威来源。

#### Scenario: 刷新后会话可恢复
- **WHEN** 用户刷新页面后重新打开某会话
- **THEN** 系统 MUST 从服务端恢复该会话的消息与思考块

#### Scenario: 服务端状态为准
- **WHEN** 客户端持有的会话内容与服务端不一致
- **THEN** 系统 MUST 以服务端状态为准

### Requirement: 客户端只发送新消息
聊天请求 SHALL 接受 `conversation_id` 与新消息。系统 MUST NOT 依赖客户端重发完整历史。缺少 `conversation_id` 时系统 MUST 新建会话。

#### Scenario: 只发新消息仍能续接上下文
- **WHEN** 客户端发送 `conversation_id` 与一条新消息
- **THEN** 系统 MUST 基于服务端历史续接上下文并完成本次响应

#### Scenario: 缺少 conversation_id 时新建会话
- **WHEN** 请求未携带 `conversation_id`
- **THEN** 系统 MUST 新建会话并在响应中返回其 `conversation_id`

### Requirement: 会话管理端点
系统 SHALL 提供会话的列表、读取、创建、改名与删除端点。删除会话 MUST 同时删除其消息与思考块。

#### Scenario: 列表只返回当前用户的会话
- **WHEN** 用户请求会话列表
- **THEN** 返回 MUST 只包含该用户创建的会话

#### Scenario: 删除会话连带删除消息与思考块
- **WHEN** 用户删除一个会话
- **THEN** 该会话的消息与思考块 MUST 一并删除且不可再读取

### Requirement: 会话访问控制
会话 MUST 绑定创建它的用户。其他用户 MUST NOT 读取、续接或删除该会话。

#### Scenario: 跨用户读取被拒绝
- **WHEN** 用户尝试读取他人的会话
- **THEN** 系统 MUST 拒绝该请求

#### Scenario: 跨用户续接被拒绝
- **WHEN** 用户用自己的请求携带他人的 `conversation_id` 发送新消息
- **THEN** 系统 MUST 拒绝该请求

### Requirement: 待决审批持久化
待决审批 SHALL 持久化到会话。刷新后客户端 MUST 仍能看到待决审批并提交决策。

#### Scenario: 刷新后待决审批仍可见
- **WHEN** 审批暂停期间用户刷新页面
- **THEN** 客户端 MUST 仍能看到该待决审批

#### Scenario: 刷新后仍可提交决策
- **WHEN** 用户在刷新后对该待决审批提交决策
- **THEN** 系统 MUST 按该决策恢复对应的 run

### Requirement: 会话内时间戳冻结
同一会话内系统提示词的时间戳 MUST 冻结，以保证提示词前缀稳定。

#### Scenario: 多次请求使用同一时间戳
- **WHEN** 同一会话发起多次请求
- **THEN** 系统提示词中的时间戳 MUST 保持不变

### Requirement: 会话相关表通过迁移创建
新增的会话、消息与思考块表 MUST 通过数据库迁移创建。迁移 MUST 可在既有数据库上重复执行且 MUST NOT 丢失既有数据。

#### Scenario: 既有库升级后聊天可用
- **WHEN** 在既有数据库上执行迁移
- **THEN** 新表 MUST 被创建且既有数据 MUST 保持完整

#### Scenario: 迁移可重复执行
- **WHEN** 同一迁移被重复执行
- **THEN** 系统 MUST 保持可用且 MUST NOT 破坏已有数据

### Requirement: 会话详情包含产物列表

`GET /chat/conversations/{id}` SHALL 在现有 `conversation`、`messages`、`trace_blocks`、`pending_approvals` 之外返回 `artifacts` 数组。数组 MUST 含该会话全部未过期产物的摘要，并 MUST 按创建时间升序。权限检查 MUST 与会话读取一致，非所有者且非 admin MUST 被拒绝。

#### Scenario: 恢复会话时带回产物

- **WHEN** 所有者读取一个包含产物的会话
- **THEN** 响应包含产物摘要数组，前端可据此恢复链接条

#### Scenario: 非所有者读取会话

- **WHEN** 非所有者且非 admin 请求该会话详情
- **THEN** 请求被拒绝，且不返回消息、思考块或产物

### Requirement: 删除会话级联删除产物

删除会话时系统 MUST 在同一个原子操作中删除该会话的产物登记行，并 MUST 在事务提交后移除对应文件。删除产物文件失败 MUST NOT 回滚会话删除，但 MUST 记录可定位的日志。

#### Scenario: 删除会话连带产物

- **WHEN** 所有者删除一个包含产物的会话
- **THEN** 会话、消息、思考块、待决审批与产物登记行都被删除，文件随后被移除

#### Scenario: 文件清理失败

- **WHEN** 会话删除成功但文件无法移除
- **THEN** 会话与登记行保持已删除，日志记录失败的产物 id 与原因
