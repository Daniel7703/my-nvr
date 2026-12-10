# chat-model-selection Specification

## Purpose

定义对话窗口底部的模型选择能力：模型列表来自生成式 AI 的 chat 角色 provider，默认使用该 provider 的配置模型，选择结果按浏览器保存，并由服务端在 harness 与内置回退循环中一致使用。

## Requirements

### Requirement: 对话窗口底部的模型选择器

对话窗口底部 SHALL 提供模型选择器。选择器 MUST 只在 chat 角色 provider 有可用模型时显示，选项 MUST 来自该 provider 的模型列表，默认 MUST 选中该 provider 配置的模型。用户选择 MUST 按浏览器持久化，并在后续消息中继续使用。

#### Scenario: 显示聊天模型选项

- **WHEN** 用户打开对话窗口且生成式 AI 的 chat 角色 provider 有可用模型
- **THEN** 页面 MUST 在输入区域显示模型选择器
- **AND** 选择器 MUST 列出该 provider 的模型

#### Scenario: 默认选中配置模型

- **WHEN** 用户没有保存过模型选择
- **THEN** 选择器 MUST 显示 chat provider 配置的默认模型

#### Scenario: 保存用户选择

- **WHEN** 用户选择一个不同的模型并重新加载页面
- **THEN** 选择器 MUST 保持该模型为选中状态

#### Scenario: 没有可用模型

- **WHEN** 生成式 AI 没有配置 chat 角色或该 provider 没有可用模型
- **THEN** 页面 MUST NOT 渲染模型选择器
- **AND** 页面 MUST NOT 因缺少模型选择器而阻止用户输入

### Requirement: 请求级模型选择

`POST /chat/completion` SHALL 接受可选的 `model` 字段。提供时，系统 MUST 使用该模型完成本次请求；未提供时，系统 MUST 使用 chat 角色 provider 配置的模型。选择 MUST 只影响本次请求，MUST NOT 修改生成式 AI 配置或其他浏览器的默认值。

#### Scenario: 请求携带模型

- **WHEN** 聊天请求包含 `model`
- **THEN** 内置工具循环 MUST 使用该模型处理请求
- **AND** 响应 MUST 正常返回

#### Scenario: 请求未携带模型

- **WHEN** 聊天请求未包含 `model`
- **THEN** 系统 MUST 使用 chat 角色 provider 配置的模型

#### Scenario: harness 回退时保持模型

- **WHEN** 请求携带 `model` 且 OpenJiuwen harness 不可达
- **THEN** 内置回退循环 MUST 使用同一个选中模型完成请求

#### Scenario: 无效模型

- **WHEN** provider 拒绝请求中的模型名
- **THEN** 系统 MUST 返回可读错误
- **AND** MUST NOT 改写生成式 AI 配置

### Requirement: 智能体 harness 使用选中模型

当 OpenJiuwen harness 启用且 chat provider 能提供 OpenAI 兼容端点时，Frigate SHALL 在 run 请求中下发选中模型、base URL 和凭据，harness MUST 在该 run 中使用该模型。模型选择 MUST NOT 写入配置、run 元数据或 checkpoint，密钥 MUST NOT 出现在日志、事件流或错误响应中。

#### Scenario: harness 使用选中模型

- **WHEN** harness 已启用且用户选择了模型
- **THEN** Frigate MUST 在 run 请求中携带该模型配置
- **AND** harness MUST 使用该模型完成 run

#### Scenario: 不同 run 的模型相互隔离

- **WHEN** 两个 run 选择不同模型
- **THEN** 每个 run MUST 使用各自选择的模型
- **AND** MUST NOT 因共享缓存把某个 run 的凭据或模型用于另一个 run

#### Scenario: provider 不兼容

- **WHEN** chat provider 无法提供 OpenAI 兼容端点
- **THEN** Frigate MUST NOT 下发无效的 run 级模型
- **AND** harness MUST 继续使用 sidecar 环境模型或默认值
- **AND** 系统 MUST 保持请求可用，不得因模型转发不可用而失败

### Requirement: 默认模型由 GenAI 模型目录提供

`GET /genai/models` SHALL 为每个 provider 返回其配置的默认模型名。系统 MUST 用承担 chat 角色的 provider 的默认模型和模型列表构建对话模型选择器，MUST NOT 依赖前端硬编码模型名。

#### Scenario: 模型目录包含默认模型

- **WHEN** 客户端请求 `GET /genai/models`
- **THEN** 每个 provider MUST 包含 `default_model`
- **AND** `default_model` MUST 等于该 provider 配置的模型名

#### Scenario: 识别 chat provider

- **WHEN** 前端读取模型目录
- **THEN** 前端 MUST 通过 `roles` 中的 `chat` 识别聊天 provider
- **AND** MUST 只展示该 provider 的模型
