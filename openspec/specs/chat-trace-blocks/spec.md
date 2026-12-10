# chat-trace-blocks Specification

## Purpose

定义思考内容的分类块模型：块的结构与类型集合、层级关系、默认折叠行为、响应流中的新增 chunk、与模型调用和工具调用的对应关系，以及块的持久化与回看。

## Requirements

### Requirement: 思考块模型
思考内容 SHALL 表示为块。每个块 MUST 有 id、类型、状态与开始时间，并 MUST 支持可选的父块与标题。类型 MUST 取自固定集合：计划、步骤、思考、工具、观察、记忆、技能、验证、错误。

#### Scenario: 块具备必需字段
- **WHEN** 系统产生一个块
- **THEN** 该块 MUST 包含 id、类型、状态与开始时间

#### Scenario: 未知类型被忽略或降级
- **WHEN** 客户端收到不在固定集合内的块类型
- **THEN** 客户端 MUST 忽略该块或将其降级显示，MUST NOT 中断渲染

### Requirement: 块层级
块 SHALL 支持父子关系。父块折叠时其子树 MUST 不显示，展开后 MUST 显示。

#### Scenario: 折叠父块隐藏子块
- **WHEN** 用户折叠一个含子块的父块
- **THEN** 该父块的所有子块 MUST 不显示

#### Scenario: 展开父块显示子块
- **WHEN** 用户展开该父块
- **THEN** 其子块 MUST 显示

### Requirement: 块默认折叠
所有块 SHALL 默认折叠。进行中的块 MUST 自动展开，答案开始输出后 MUST 自动折叠，除非用户已手动操作过该块。

#### Scenario: 已完成块默认折叠
- **WHEN** 一条消息的块已全部完成
- **THEN** 这些块 MUST 以折叠状态显示

#### Scenario: 流式块自动展开后收起
- **WHEN** 块仍在输出且随后答案开始输出
- **THEN** 该块 MUST 先自动展开，再自动折叠

#### Scenario: 用户手动操作后不再自动收起
- **WHEN** 用户已手动展开某个块
- **THEN** 后续答案输出时该块 MUST NOT 被自动折叠

### Requirement: 响应流新增块相关 chunk
响应流 SHALL 新增三种 chunk 用于块的开始、增量与结束。现有 chunk 的语义 MUST 保持不变。客户端 MUST 忽略未知的 chunk 类型。

#### Scenario: 块通过新增 chunk 传输
- **WHEN** 系统向客户端输出一个块
- **THEN** 响应流 MUST 依次出现块的开始、增量与结束 chunk

#### Scenario: 未知 chunk 被忽略
- **WHEN** 客户端收到未识别的 chunk 类型
- **THEN** 客户端 MUST 忽略该 chunk 且 MUST NOT 中断当前渲染

### Requirement: 块与模型调用对齐
每轮模型调用的思考内容 SHALL 各自成块，MUST NOT 合并到同一个块。

#### Scenario: 两轮调用产生两个块
- **WHEN** 一次请求中发生两轮模型调用
- **THEN** 系统 MUST 为每轮调用各产生一个独立的思考块

### Requirement: 工具块包含状态与耗时
工具块 SHALL 显示运行中、完成、失败三种状态，并在完成后显示耗时。

#### Scenario: 运行中显示进行态
- **WHEN** 工具调用尚未返回
- **THEN** 对应工具块 MUST 显示运行中状态

#### Scenario: 完成后显示耗时
- **WHEN** 工具调用成功返回
- **THEN** 对应工具块 MUST 显示完成状态与耗时

#### Scenario: 失败显示错误
- **WHEN** 工具调用失败
- **THEN** 对应工具块 MUST 显示失败状态与可读的错误信息

### Requirement: 计划与步骤块的来源
当 agent 具备任务规划能力时，系统 SHALL 从规划工具调用与任务迭代边界生成计划块与步骤块。不具备规划能力的 run MUST NOT 产生空的计划块。

#### Scenario: 具备规划能力时产生计划块
- **WHEN** 使用具备任务规划能力的 agent 且智能体创建了任务计划
- **THEN** 系统 MUST 产生对应的计划块与步骤块

#### Scenario: 不具备规划能力时不产生空计划块
- **WHEN** 使用不具备任务规划能力的 agent
- **THEN** 系统 MUST NOT 产生空的计划块

### Requirement: 块持久化与回看
已完成的块 SHALL 随消息持久化。刷新页面或重新打开会话后，这些块 MUST 可回看。

#### Scenario: 刷新后块仍可展开
- **WHEN** 用户刷新页面后重新打开某会话
- **THEN** 已完成消息的块 MUST 仍然存在且可展开查看

### Requirement: 块内容不进入答案正文
块内容 MUST NOT 出现在答案正文里。

#### Scenario: 思考内容与答案分离
- **WHEN** 一次响应同时包含块与答案
- **THEN** 答案正文 MUST NOT 包含块内的思考内容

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
