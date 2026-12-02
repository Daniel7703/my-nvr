# Proposal

## Why

流量统计的每条计数线目前用逗号分隔的文本框编辑“目标标签”。用户很容易输入检测模型并不存在的标签（例如把 `car` 写成中文“汽车”），而计数代码按字符串精确匹配标签，结果计数永远为 0，界面却没有任何提示。同一套设置里，“目标 > 要追踪的目标”已经提供了带搜索、可翻译名称和已选数量摘要的开关列表，两处交互不一致，也增加了输错的机会。

## What Changes

- 把计数线编辑器中的“目标标签”文本框改为与“要追踪的目标”一致的开关列表：可折叠、带搜索、显示“已选择 N 个目标类型”摘要、标签名称使用界面语言翻译。
- 开关列表的候选标签包括：检测模型 labelmap 中的标签、全局与当前摄像头 `objects.track` 中的标签，以及任意计数线已经配置的标签。已有但不在模型中的标签仍显示为开关，方便用户发现并移除。
- 关闭某条计数线的全部开关时，保持后端既有语义：统计所有被跟踪标签，并在字段帮助文字中说明这一点。
- 抽取复用的标签开关列表组件与标签来源逻辑，让“目标”与“流量统计”共用同一套渲染和选择行为，避免两套 UI 分叉。
- 配置结构、后端计数算法、API 与数据库不变；现有 YAML 中的字符串或列表标签形式继续有效。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `flow-counting`: “计数线可在配置界面编辑并叠加显示”增加标签选择交互的要求，包括开关列表、候选标签来源、空集合语义与已有自定义标签的保留。

## Impact

- 前端：`web/src/components/config-form/theme/fields/FlowLinesField.tsx`、`web/src/components/config-form/theme/widgets/SwitchesWidget.tsx`、`web/src/components/config-form/theme/widgets/ObjectLabelSwitchesWidget.tsx`，可能新增共享组件。
- 文案：`web/public/locales/en/views/settings.json`、`web/public/locales/zh-CN/views/settings.json` 中的帮助文字与摘要。
- 文档：`docs/docs/configuration/flow_counting.md` 的界面操作步骤。
- 测试：`web/e2e/specs/settings/flow-counting.spec.ts` 增加开关列表交互与保存载荷断言。
- 无后端、API、数据库或配置 schema 变更。
