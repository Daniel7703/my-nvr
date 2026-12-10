# Spec Delta

## ADDED Requirements

### Requirement: 产物引用 chunk

响应流 SHALL 新增 `artifact` chunk 用于传达产物引用。chunk MUST 为 `{type: "artifact", artifact: {id, name, kind, status}}`，`message_id` 可选。新增 chunk MUST NOT 改变 `trace`、`trace_delta`、`trace_end` 与现有 chunk 的语义。客户端 MUST 忽略未知的 chunk 类型。产物引用 MUST NOT 作为思考块内容或答案正文的一部分。

#### Scenario: 产物通过独立 chunk 传输

- **WHEN** 工具创建了一个产物
- **THEN** 服务端在响应流中发出 `artifact` chunk，客户端据此在助手消息下渲染链接

#### Scenario: 旧客户端忽略新 chunk

- **WHEN** 客户端不认识 `artifact` chunk
- **THEN** 忽略该 chunk 并继续渲染其余内容，不报错也不中断流

#### Scenario: 产物不进入思考块与正文

- **WHEN** 一次回答同时包含思考块、正文与产物
- **THEN** 产物引用只出现在 `artifact` chunk 与持久化产物列表中，不出现在块内容或答案文本里
