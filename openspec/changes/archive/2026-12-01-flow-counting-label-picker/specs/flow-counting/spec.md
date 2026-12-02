# Spec Delta

## ADDED Requirements

### Requirement: 计数线标签通过开关列表选择

系统 SHALL 在配置界面中使用与目标追踪一致的开关列表选择每条计数线的计数标签，候选标签来自检测模型与已跟踪标签，空集合表示统计所有跟踪标签。

#### Scenario: 开关列表呈现

- **WHEN** 用户展开某条计数线的标签选择器
- **THEN** 可用标签 MUST 以可折叠开关列表呈现
- **AND** 列表 MUST 显示已选数量摘要并支持按显示名称搜索
- **AND** 标签名称 MUST 使用界面语言显示
- **AND** 界面 MUST NOT 要求用户输入逗号分隔的标签文本

#### Scenario: 候选标签来源

- **WHEN** 标签选择器展开
- **THEN** 候选标签 MUST 包含检测模型 labelmap 中的标签
- **AND** 候选标签 MUST 包含全局与当前摄像头 `objects.track` 中的标签
- **AND** 候选标签 MUST 包含该摄像头任意计数线已配置的标签

#### Scenario: 保留既有标签

- **WHEN** 某条计数线配置了不在当前模型 labelmap 和 `objects.track` 中的标签
- **THEN** 该标签 MUST 仍以已开启的开关显示
- **AND** 用户 MUST 能通过关闭开关移除该标签
- **AND** 保存 MUST NOT 静默丢弃该标签

#### Scenario: 清空标签集合

- **WHEN** 用户关闭某条计数线的全部标签开关并保存
- **THEN** 该计数线 MUST 统计所有跟踪标签
- **AND** 界面 MUST 提示留空表示统计所有跟踪标签

#### Scenario: 保存标签选择

- **WHEN** 用户切换某条计数线的标签开关并保存
- **THEN** 配置 MUST 以标签数组持久化所选标签
- **AND** 运行时 MUST 只统计所选标签的跨越
