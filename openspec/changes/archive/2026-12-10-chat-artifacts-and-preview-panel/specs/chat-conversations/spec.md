# Spec Delta

## ADDED Requirements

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
