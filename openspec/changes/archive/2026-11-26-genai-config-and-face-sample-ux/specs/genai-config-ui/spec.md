## Purpose

规定 GenAI 配置界面的提示词编辑与生成选项呈现方式：让目标字幕提示复用活动上下文提示词已有的模型润色交互，并让首选语言、回复风格的选择项与界面语言设置保持一致的可读文案与取值。

## ADDED Requirements

### Requirement: 目标字幕提示支持模型润色

配置界面 SHALL 在 GenAI 对象配置的「字幕提示」（`objects.genai.prompt`）字段提供与「活动上下文提示词」一致的润色能力：字段标题行右端显示仅含图标的按钮并带可访问名称与悬停提示。点击后 MUST 调用已配置的 chat 角色模型，按当前界面语言把提示词改写为结构化 markdown，先把结果显示为只读预览，用户确认后才写入字段；空内容、未配置 chat 角色或请求失败时 MUST 给出可读提示。请求进行中 MUST 禁用按钮并防止重复提交。

#### Scenario: 润色按钮位置与状态

- **WHEN** 用户查看 GenAI 对象配置的「字幕提示」字段
- **THEN** 字段标题行右端 MUST 显示仅含图标的「润色」按钮
- **AND** 按钮 MUST 与标题垂直居中对齐，并提供可访问名称与悬停提示
- **AND** 请求进行中按钮 MUST 显示处理中状态且不可重复点击

#### Scenario: 生成并应用润色结果

- **WHEN** 用户点击「润色」且字幕提示内容非空
- **THEN** 系统 MUST 调用 chat 角色的模型，并按当前界面语言生成 markdown
- **AND** 结果 MUST 先以只读预览显示在文本框下方
- **AND** 用户选择应用后 MUST 用润色结果替换字幕提示内容，且不自动保存配置

#### Scenario: 取消润色结果

- **WHEN** 用户在预览中选择取消
- **THEN** 字幕提示内容 MUST 保持不变
- **AND** 预览 MUST 关闭

#### Scenario: 字幕提示为空

- **WHEN** 用户点击「润色」且字幕提示没有内容
- **THEN** 系统 MUST NOT 发送请求
- **AND** 界面 MUST 提示先填写提示词

#### Scenario: 未配置 chat 角色或请求失败

- **WHEN** 没有配置 chat 角色，或润色请求失败
- **THEN** 界面 MUST 显示可读的提示
- **AND** 字幕提示内容 MUST 保持不变

### Requirement: 首选语言以语言列表选择

配置界面 SHALL 把 review GenAI 的「首选语言」（`preferred_language`）呈现为下拉选择，选项 MUST 与界面语言设置使用同一份受支持语言集合，并按当前界面语言显示语言名称。选中值 MUST 以英文语言名写入配置，以保持 `Provide your answer in {preferred_language}` 提示词与既有 YAML 配置兼容；已保存但不在受支持列表中的值 MUST 继续出现在选项中且 MUST NOT 被静默改写。配置键与后端字符串类型 MUST 保持不变。

#### Scenario: 下拉列出受支持语言

- **WHEN** 用户打开 review 的 GenAI 配置分区
- **THEN** 「首选语言」MUST 以下拉列表呈现
- **AND** 选项 MUST 覆盖界面语言设置中可选的每一种语言
- **AND** 选项名称 MUST 按当前界面语言显示

#### Scenario: 按界面语言显示名称而不改变取值

- **WHEN** 用户把界面语言从中文切换为英文
- **THEN** 「首选语言」的选项名称 MUST 改为英文名称
- **AND** 已保存的 `preferred_language` 取值 MUST 保持不变

#### Scenario: 回显已保存的语言

- **WHEN** 已保存的 `preferred_language` 是受支持语言之一
- **THEN** 下拉 MUST 选中对应选项
- **AND** 表单 MUST NOT 静默改写该值

#### Scenario: 保留不在列表中的已保存值

- **WHEN** 已保存的 `preferred_language` 不在受支持语言列表中
- **THEN** 该值 MUST 作为一个额外选项保留并处于选中状态
- **AND** 用户 MUST 能继续保存该值

#### Scenario: 选择后写入英文语言名

- **WHEN** 用户在下拉中选择西班牙语
- **THEN** 写入表单的 `preferred_language` MUST 为英文语言名 `Spanish`
- **AND** 生成的 review 提示词 MUST 继续要求模型使用该语言回答

### Requirement: 回复风格选项随界面语言本地化

review GenAI 的「回复风格」下拉 SHALL 使用配置翻译文案显示 `default`、`natural`、`concise`、`detailed` 四个选项，MUST NOT 在中文界面显示原始枚举值。选择结果写入配置的枚举值 MUST 保持不变。

#### Scenario: 中文界面显示中文风格名称

- **WHEN** 界面语言为简体中文并打开「回复风格」下拉
- **THEN** 四个选项 MUST 显示对应的中文名称
- **AND** MUST NOT 显示 `default`、`natural`、`concise`、`detailed` 等原始值

#### Scenario: 英文界面显示英文风格名称

- **WHEN** 界面语言为英文并打开「回复风格」下拉
- **THEN** 四个选项 MUST 显示对应的英文名称

#### Scenario: 保存的枚举值不变

- **WHEN** 用户在「回复风格」中选择任一选项并保存
- **THEN** 配置中写入的值 MUST 仍是 `default`、`natural`、`concise` 或 `detailed` 之一
- **AND** 既有已保存的回复风格 MUST NOT 因文案改动而被改写
