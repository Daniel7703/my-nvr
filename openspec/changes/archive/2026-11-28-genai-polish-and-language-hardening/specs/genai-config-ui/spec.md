## ADDED Requirements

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
