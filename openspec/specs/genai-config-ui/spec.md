# genai-config-ui Specification

## Purpose
TBD - created by archiving change genai-config-and-face-sample-ux. Update Purpose after archive.

## Requirements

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

### Requirement: 润色请求使用稳定的英文语言名

润色请求 SHALL 使用与 `preferred_language` 存储约定一致的英文语言名，而不是界面语言代码；未知语言 SHALL 回退到原始代码。

#### Scenario: 中文界面发送英文语言名

- **WHEN** 当前界面语言为 `zh-CN` 且用户点击润色
- **THEN** 请求体中的 `language` 为 `Simplified Chinese`
- **AND** 活动上下文与目标字幕两种润色使用相同的语言名规则

#### Scenario: 未知语言回退

- **WHEN** 当前界面语言不在受支持语言列表中
- **THEN** 请求体发送该语言的原始代码，不发送空值

### Requirement: 润色按钮反映 chat 角色的加载与失败状态

润色按钮 SHALL 区分 chat 角色加载中、请求失败和未配置三种状态，并在不可用时给出可读原因或重试入口，而不是只显示禁用按钮。

#### Scenario: chat 角色加载中

- **WHEN** `/genai/roles` 请求尚未完成
- **THEN** 润色按钮处于禁用状态，并向用户表明正在加载模型信息

#### Scenario: chat 角色请求失败

- **WHEN** `/genai/roles` 请求失败
- **THEN** 用户看到失败原因和可重试的操作
- **AND** 界面不误报为「未配置 chat 角色」

#### Scenario: 未配置 chat 角色

- **WHEN** 请求成功但没有 chat 角色
- **THEN** 继续显示现有的「请为 chat 角色分配模型」提示

### Requirement: 润色组件的 i18n 命名空间可配置

润色组件 SHALL 允许调用方通过 `ui:options` 指定文案命名空间，默认保持 `views/settings`，以便在设置页以外复用而不丢失文案。

#### Scenario: 使用默认命名空间

- **WHEN** 调用方未设置 `polishI18nNamespace`
- **THEN** 润色、预览、应用、取消和错误提示继续从 `views/settings` 读取

#### Scenario: 覆盖命名空间

- **WHEN** 调用方将 `polishI18nNamespace` 设置为其他命名空间
- **THEN** 组件从该命名空间读取全部润色文案，不再依赖 `views/settings`

### Requirement: 语言选项的稳定性与一致性校验

首选语言的英文名称 SHALL 由稳定的静态映射提供，跨浏览器保持一致；项目 SHALL 通过自动化检查验证语言列表、界面标签、语言切换器键和英文名映射互相对齐。

#### Scenario: 不同浏览器得到相同保存值

- **WHEN** 用户在任意受支持浏览器中选择同一个语言
- **THEN** 保存到 `preferred_language` 的英文名称相同，不随 `Intl.DisplayNames` 的实现差异变化

#### Scenario: 缺少语言标签或映射

- **WHEN** 新增受支持语言但未补齐 `views/settings` 标签、`menu.language` 键或英文名映射
- **THEN** 一致性检查失败并指出缺失的语言代码或键

#### Scenario: 列表外的已保存值

- **WHEN** 配置中存在不在受支持列表中的已保存语言
- **THEN** 该值仍作为额外选项保留，且不参与一致性校验的缺失判定

### Requirement: 润色结果与源文本保持一致

润色预览 SHALL 绑定生成该预览时的源文本。源文本被修改或用户发起新的润色后，旧预览 MUST 立即失效，且不得被应用到新文本上。

#### Scenario: 编辑文本后旧预览失效

- **WHEN** 用户润色提示词后继续修改文本框内容
- **THEN** 旧预览被清除或标记为已过期
- **AND** Apply 不可用，或应用前要求重新润色

#### Scenario: 发起新的润色

- **WHEN** 文本已经变化且用户再次点击润色
- **THEN** 之前的预览被清除，加载完成后只显示针对当前文本的新结果

#### Scenario: 预览与当前文本一致时应用

- **WHEN** 预览对应的源文本与文本框当前内容完全一致
- **THEN** 用户可以把预览应用到文本框

### Requirement: 润色请求的超时反馈

`POST /genai/polish` SHALL 在超过有界等待时间后以可读错误结束，不得无限占用请求线程。前端 SHALL 结束加载状态，显示超时原因，并允许用户重试。

#### Scenario: 润色请求超时

- **WHEN** 润色请求超过配置的等待上限仍未返回
- **THEN** 前端停止加载状态并显示超时提示
- **AND** 用户可以直接重试，不需要刷新页面

#### Scenario: 超时后不覆盖文本

- **WHEN** 超时发生且文本框内容在此期间被修改
- **THEN** 迟到的响应或错误不会覆盖用户当前文本

### Requirement: 快速行为研判配置字段与默认值

配置界面 SHALL 在 Review 的 GenAI 分区提供快速行为研判配置，写入 `review.genai.fast_triage`。字段 MUST 包含启用开关、限制区域、冷却秒数、复核通知开关、重试间隔、最大尝试次数、模型超时和总预算；默认值 MUST 分别为关闭、空列表、60 秒、关闭、60 秒、5 次、10 秒和 16 秒。重试间隔、模型超时和总预算以秒为单位；最大尝试次数包含首次尝试，1 表示不重试。相机级限制区域 MUST 以该相机已定义的区域作为多选项，空选择表示不限制区域。所有标签与帮助文案 MUST 使用现有 i18n 机制，不得硬编码在组件中。

#### Scenario: 显示默认配置

- **WHEN** 用户打开尚未配置快速行为研判的 Review GenAI 分区
- **THEN** 启用开关 MUST 处于关闭状态
- **AND** 限制区域 MUST 为空
- **AND** 冷却秒数 MUST 为 60
- **AND** 复核通知开关 MUST 处于关闭状态
- **AND** 重试间隔 MUST 为 60 秒
- **AND** 最大尝试次数 MUST 为 5
- **AND** 模型超时 MUST 为 10 秒
- **AND** 总预算 MUST 为 16 秒

#### Scenario: 选择限制区域

- **WHEN** 用户在相机配置中打开限制区域选择
- **THEN** 选项 MUST 来自该相机已定义的区域
- **AND** 选中的区域 MUST 以字符串列表写入 `review.genai.fast_triage.required_zones`

#### Scenario: 清空限制区域

- **WHEN** 用户取消选择全部限制区域
- **THEN** 系统 MUST 保存空列表
- **AND** 界面 MUST 说明空列表表示任何区域都可触发

#### Scenario: 修改重试参数

- **WHEN** 用户修改重试间隔、最大尝试次数、模型超时或总预算
- **THEN** 界面 MUST 说明重试间隔和超时以秒为单位
- **AND** MUST 说明最大尝试次数包含首次尝试，1 表示不重试
- **AND** MUST 说明总预算包含取帧和模型调用

#### Scenario: 保存配置

- **WHEN** 用户修改快速行为研判字段并保存
- **THEN** 启用状态、区域、冷却秒数、通知开关、重试间隔、最大尝试次数、模型超时和总预算 MUST 写入对应配置键
- **AND** 既有 Review GenAI 配置 MUST 保持不变

### Requirement: 快速行为研判配置校验与提示

配置界面 SHALL 校验快速行为研判配置：冷却秒数 MUST 为 0 到 3600 的整数；重试间隔 MUST 为 10 到 3600 的整数；最大尝试次数 MUST 为 1 到 20 的整数；模型超时 MUST 为 1 到 60 的整数；总预算 MUST 为 5 到 120 的整数，且 MUST 大于模型超时；限制区域 MUST 只接受非空字符串。启用快速行为研判但缺少 descriptions 模型时，界面 MUST 显示可读警告，但 MUST NOT 阻止用户保存其他配置。启用通知时，界面 MUST 说明通知只用于 alert 级别且需要复核的结果。

#### Scenario: 冷却秒数越界

- **WHEN** 用户输入负数、非整数或大于 3600 的冷却秒数
- **THEN** 界面 MUST 显示校验错误
- **AND** MUST NOT 保存该无效值

#### Scenario: 重试参数越界

- **WHEN** 用户输入不在允许范围内的重试间隔、最大尝试次数、模型超时或总预算
- **THEN** 界面 MUST 显示对应的校验错误
- **AND** MUST NOT 保存该无效值

#### Scenario: 总预算不大于模型超时

- **WHEN** 用户输入的总预算小于或等于模型超时
- **THEN** 界面 MUST 显示校验错误
- **AND** MUST NOT 保存该无效值

#### Scenario: 缺少 descriptions 模型

- **WHEN** 用户启用快速行为研判但没有配置 descriptions 模型
- **THEN** 界面 MUST 显示可读警告
- **AND** 用户仍 MUST 能保存配置

#### Scenario: 通知说明

- **WHEN** 用户查看复核通知开关
- **THEN** 界面 MUST 说明它只影响 alert 级别且 `needs_review` 为真的快速研判结果
- **AND** MUST 说明该通知不会创建新的告警

#### Scenario: 配置文案国际化

- **WHEN** 用户切换界面语言
- **THEN** 快速行为研判的字段标签、帮助文本、校验错误和警告 MUST 使用对应语言
- **AND** MUST NOT 回退为硬编码英文或原始配置键名
